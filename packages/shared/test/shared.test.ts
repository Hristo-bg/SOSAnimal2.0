import { describe, expect, it, vi } from 'vitest';
import { ApiError, OBLASTS, POLICIES, canonicalize, createApi, createSignalSchema, isInBulgaria, isValidEik, nearestOblast, registerSchema, t } from '../src';

describe('canonicalize', () => {
  it('folds compatibility forms', () => expect(canonicalize('  ＳＰＯＴＩＦＹ ')).toBe('spotify'));
  it.each(['ad​min', 'abc‮exe', 'pаypal', 'x\u0000y', '﻿<x>⁦'])('rejects %j', (v) => expect(canonicalize(v)).toBeNull());
  it('allows separate Latin and Cyrillic words', () => expect(canonicalize('Фондация SOS')).toBe('фондация sos'));
});

describe('schemas', () => {
  const base = { email: 'A@Example.org', password: 'correct horse battery', displayName: 'Иван', acceptPolicies: true, policyVersion: '1.0' };
  it('canonicalizes the email', () => expect(registerSchema.parse(base).email).toBe('a@example.org'));
  it('rejects unknown keys', () => expect(registerSchema.safeParse({ ...base, role: 'super_admin' }).success).toBe(false));
  it('bounds password bytes', () => {
    expect(registerSchema.safeParse({ ...base, password: 'short' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, password: 'я'.repeat(65) }).success).toBe(false);
  });
  it('rejects more than 3 photos', () => {
    const id = '2c5ea4c0-4067-11e9-8bad-9b1deb4d3b7d';
    expect(createSignalSchema.safeParse({ condition: 'dead', lat: 42, lng: 23, oblast: 'BG-22', scanIds: [id, id, id, id] }).success).toBe(false);
  });
});

describe('Bulgaria data', () => {
  it('has 28 oblasts', () => expect(new Set(OBLASTS.map((o) => o.code)).size).toBe(28));
  it('bounds', () => {
    expect(isInBulgaria(42.7, 23.32)).toBe(true);
    expect(isInBulgaria(48.85, 2.35)).toBe(false);
    expect(nearestOblast(42.15, 24.74)).toBe('BG-16');
  });
  it('checks EIK digits', () => {
    expect(isValidEik('831650349')).toBe(true);
    expect(isValidEik('831650348')).toBe(false);
  });
  it('has both languages', () => {
    expect(t('bg', 'login')).not.toBe(t('en', 'login'));
    expect(POLICIES.bg.documents.length).toBe(POLICIES.en.documents.length);
  });
});

describe('api client', () => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  it('retries a failed GET, never a POST without an idempotency key', async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => json(503, { error: 'x' }));
    const api = createApi({ baseUrl: 'http://api', fetchImpl, retryDelayMs: 1 });
    await expect(api.request('/a')).rejects.toBeInstanceOf(ApiError);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    fetchImpl.mockClear();
    await expect(api.request('/a', { method: 'POST', body: {} })).rejects.toBeInstanceOf(ApiError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('refreshes once on 401 and replays', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(401, { error: 'unauthorized' }))
      .mockResolvedValueOnce(json(200, { accessToken: 'new', refreshToken: 'r2' }))
      .mockResolvedValueOnce(json(200, { ok: 1 }));
    const api = createApi({ baseUrl: 'http://api', fetchImpl });
    api.setTokens({ accessToken: 'old', refreshToken: 'r1' });
    await expect(api.request('/a')).resolves.toEqual({ ok: 1 });
    expect(api.tokens()?.refreshToken).toBe('r2');
  });

  it('aborts on timeout', async () => {
    const fetchImpl = ((_: string, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof fetch;
    const api = createApi({ baseUrl: 'http://api', fetchImpl, retryDelayMs: 1 });
    await expect(api.request('/a', { timeoutMs: 5, retries: 0 })).rejects.toMatchObject({ code: 'network' });
  });
});
