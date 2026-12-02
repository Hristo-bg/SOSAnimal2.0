import base64
import io
import json
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

import app as scanner
from providers import SCHEMA, ProviderError, Triage, anthropic_adapter, gemini_adapter, mock, openai_adapter

client = TestClient(scanner.app)
HEADERS = {"x-scanner-secret": "s3cret"}


@pytest.fixture(autouse=True)
def env(monkeypatch):
    monkeypatch.setenv("SCANNER_SHARED_SECRET", "s3cret")
    monkeypatch.setenv("AI_PROVIDER", "mock")
    scanner.caps.calls = scanner.caps.tokens = 0


def photo(size=(2000, 1500), color=(120, 90, 60), fmt="JPEG", exif=False) -> bytes:
    out = io.BytesIO()
    extra = {}
    if exif:
        tags = Image.Exif()
        tags[0x010F] = "SecretPhoneMaker"
        tags[0x8825] = {1: "N", 2: (42.0, 41.0, 0.0)}
        extra["exif"] = tags.tobytes()
    Image.new("RGB", size, color).save(out, fmt, **extra)
    return out.getvalue()


def post(data: bytes, headers=HEADERS, name="a.jpg"):
    return client.post("/scan", files={"file": (name, data, "image/jpeg")}, headers=headers)


def test_strips_metadata_resizes_and_returns_webp():
    source = photo(exif=True)
    assert b"SecretPhoneMaker" in source
    body = post(source).json()
    image_bytes = base64.b64decode(body["image_base64"])
    assert b"SecretPhoneMaker" not in image_bytes
    image = Image.open(io.BytesIO(image_bytes))
    assert image.format == "WEBP" and max(image.size) == 1024
    assert not image.getexif() and "exif" not in image.info
    Triage.model_validate(body["result"])
    assert body["result"]["condition"] in ("wounded", "dead", "distressed")


def test_mock_is_deterministic():
    assert mock(b"abc")[0] == mock(b"abc")[0]
    assert {mock(bytes([i]))[0].condition for i in range(40)} == {"wounded", "dead", "distressed"}


@pytest.mark.parametrize("fmt", ["PNG", "WEBP"])
def test_accepts_png_and_webp(fmt):
    assert post(photo((50, 50), fmt=fmt)).status_code == 200


@pytest.mark.parametrize(
    "data",
    [b'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY y SYSTEM "file:///etc/passwd">]><svg>&y;</svg>', b"GIF89a" + b"0" * 20, b"MZ\x90\x00"],
)
def test_rejects_other_types(data):
    assert post(data).status_code == 415


def test_rejects_broken_oversized_and_unauthenticated():
    assert post(b"\xff\xd8\xff" + b"garbage").status_code == 400
    assert post(b"\xff\xd8\xff" + b"0" * scanner.MAX_BYTES).status_code == 413
    assert post(photo(), headers={}).status_code == 401
    assert post(photo(), headers={"x-scanner-secret": "wrong"}).status_code == 401


def test_daily_cap(monkeypatch):
    monkeypatch.setenv("SCANNER_DAILY_CALL_CAP", "1")
    assert post(photo()).status_code == 200
    assert post(photo()).status_code == 429


def test_unconfigured_provider(monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "anthropic")
    monkeypatch.delenv("AI_API_KEY", raising=False)
    assert post(photo()).status_code == 503
    assert client.get("/ready").status_code == 503
    assert client.get("/health").status_code == 200


ANSWER = mock(b"x")[0].model_dump_json()


def fake_http(payload):
    return httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(200, json=payload)))


def test_openai_and_gemini_adapters_parse_responses():
    openai = {"choices": [{"message": {"content": ANSWER}}], "usage": {"prompt_tokens": 10, "completion_tokens": 5}}
    assert openai_adapter(b"img", api_key="k", model="m", client=fake_http(openai))[1:] == (10, 5)
    gemini = {"candidates": [{"content": {"parts": [{"text": ANSWER}]}}]}
    assert gemini_adapter(b"img", api_key="k", model="m", client=fake_http(gemini))[0].is_animal
    with pytest.raises(ProviderError):
        openai_adapter(b"img", api_key="k", model="m", client=fake_http({"nope": 1}))


def test_anthropic_adapter_request_and_refusal():
    sent = {}

    def create(stop):
        def inner(**kwargs):
            sent.update(kwargs)
            return SimpleNamespace(stop_reason=stop, content=[SimpleNamespace(type="text", text=ANSWER)], usage=SimpleNamespace(input_tokens=7, output_tokens=3))

        return inner

    def fake(stop="end_turn"):
        messages = SimpleNamespace(create=create(stop))
        return SimpleNamespace(messages=messages, beta=SimpleNamespace(messages=messages))

    assert anthropic_adapter(b"img", api_key="k", model="", client=fake())[1:] == (7, 3)
    assert sent["model"] == "claude-opus-5-5" and sent["fallbacks"] == "default"
    assert sent["output_config"]["format"]["schema"] == SCHEMA
    json.dumps(sent["messages"])
    with pytest.raises(ProviderError):
        anthropic_adapter(b"img", api_key="k", model="", client=fake("refusal"))
