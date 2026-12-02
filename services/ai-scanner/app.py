"""SOS Animal scanning service: validate, strip metadata, resize, triage."""

import base64
import hmac
import io
import logging
import os
import threading
from datetime import date

from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from PIL import Image, ImageOps

from providers import ADAPTERS, ProviderError

MAX_BYTES = 5 * 1024 * 1024
MAX_SIDE = 1024
Image.MAX_IMAGE_PIXELS = 40_000_000  # decompression bomb guard

log = logging.getLogger("scanner")
app = FastAPI(title="SOS Animal scanner", docs_url=None, redoc_url=None, openapi_url=None)


class DailyCaps:
    """Backstop in this process. The authoritative budget lives in the API's database."""

    def __init__(self):
        self.lock = threading.Lock()
        self.day, self.calls, self.tokens = date.today(), 0, 0

    def _roll(self):
        if self.day != date.today():
            self.day, self.calls, self.tokens = date.today(), 0, 0

    def reserve(self):
        with self.lock:
            self._roll()
            if self.calls >= int(os.getenv("SCANNER_DAILY_CALL_CAP", "500")) or self.tokens >= int(os.getenv("SCANNER_DAILY_TOKEN_CAP", "2000000")):
                raise HTTPException(429, "daily cap reached")
            self.calls += 1

    def add_tokens(self, count: int):
        with self.lock:
            self._roll()
            self.tokens += count


caps = DailyCaps()


def is_allowed_image(data: bytes) -> bool:
    return data.startswith(b"\xff\xd8\xff") or data.startswith(b"\x89PNG\r\n\x1a\n") or (data[:4] == b"RIFF" and data[8:12] == b"WEBP")


def sanitize(data: bytes) -> bytes:
    """Re-encode from pixels only. EXIF, GPS, XMP and anything appended to the file are left behind."""
    if not is_allowed_image(data):
        raise HTTPException(415, "only JPEG, PNG and WebP are accepted")
    try:
        with Image.open(io.BytesIO(data), formats=["JPEG", "PNG", "WEBP"]) as source:
            if source.width * source.height > Image.MAX_IMAGE_PIXELS:
                raise HTTPException(400, "image dimensions too large")
            upright = ImageOps.exif_transpose(source).convert("RGB")
    except HTTPException:
        raise
    except Exception as error:  # Pillow raises many types for broken files
        raise HTTPException(400, "unreadable image") from error
    upright.thumbnail((MAX_SIDE, MAX_SIDE))
    clean = Image.new("RGB", upright.size)
    clean.paste(upright)
    out = io.BytesIO()
    clean.save(out, "WEBP", quality=80)
    return out.getvalue()


def provider_settings() -> tuple[str, str, str]:
    name = os.getenv("AI_PROVIDER", "mock")
    key, model = os.getenv("AI_API_KEY", ""), os.getenv("AI_MODEL", "")
    if name not in ADAPTERS or (name != "mock" and not key) or (name in ("openai", "gemini") and not model):
        raise HTTPException(503, "AI provider is not configured")
    return name, key, model


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/ready")
def ready():
    name, _, _ = provider_settings()
    if not os.getenv("SCANNER_SHARED_SECRET"):
        raise HTTPException(503, "SCANNER_SHARED_SECRET is not set")
    return {"status": "ready", "provider": name}


# A plain `def` runs in a thread pool, so image work and the provider call do not block the event loop.
@app.post("/scan")
def scan(file: UploadFile = File(...), x_scanner_secret: str = Header(default="")):
    secret = os.getenv("SCANNER_SHARED_SECRET", "")
    if not secret or not hmac.compare_digest(x_scanner_secret.encode(), secret.encode()):
        raise HTTPException(401, "unauthorized")
    data = file.file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "file larger than 5 MB")
    image = sanitize(data)
    name, key, model = provider_settings()
    caps.reserve()
    try:
        triage, input_tokens, output_tokens = ADAPTERS[name](image, api_key=key, model=model)
    except ProviderError as error:
        log.error("provider %s failed: %s", name, error)
        raise HTTPException(502, "vision provider failed") from error
    caps.add_tokens(input_tokens + output_tokens)
    return {
        "result": triage.model_dump(),
        "image_base64": base64.b64encode(image).decode(),
        "usage": {"input_tokens": input_tokens, "output_tokens": output_tokens},
    }
