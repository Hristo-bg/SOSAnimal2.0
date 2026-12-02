import { LIMITS, aiResultSchema, type AiResult } from '@sos/shared';
import type { Config } from './config';
import { HttpError } from './http';

export type Scanner = (image: Buffer, mime: string) => Promise<{ result: AiResult; image: Buffer }>;

export function detectImageType(data: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** The provider was certainly not called. */
export const unbilled = (error: HttpError) => Object.assign(error, { unbilled: true });

export function remoteScanner(config: Config['scanner']): Scanner {
  return async (image, mime) => {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(image)], { type: mime }), 'photo');
    let response: Response;
    try {
      response = await fetch(`${config.url}/scan`, {
        method: 'POST',
        headers: { 'x-scanner-secret': config.secret },
        body: form,
        signal: AbortSignal.timeout(LIMITS.scanTimeoutMs - 2000)
      });
    } catch (error) {
      const failure = new HttpError(503, 'scanner_unavailable');
      // After a timeout the provider may already have been paid.
      throw (error as Error).name === 'TimeoutError' ? failure : unbilled(failure);
    }
    if (response.status === 400 || response.status === 415) throw unbilled(new HttpError(415, 'invalid_image'));
    if (response.status === 429) throw unbilled(new HttpError(429, 'budget_exceeded'));
    if (response.status === 503) throw unbilled(new HttpError(503, 'scanner_unavailable'));
    if (!response.ok) throw new HttpError(503, 'scanner_unavailable');
    const body = (await response.json()) as { result: unknown; image_base64: string };
    const result = aiResultSchema.safeParse(body.result);
    if (!result.success) throw new HttpError(503, 'scanner_unavailable');
    return { result: result.data, image: Buffer.from(body.image_base64, 'base64') };
  };
}
