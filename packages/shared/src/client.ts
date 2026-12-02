// One HTTP client for desktop, web and Android: timeout, backoff, single-flight token refresh.
import { LIMITS } from './constants';

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public details?: Record<string, unknown>
  ) {
    super(code);
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
  idempotencyKey?: string;
  timeoutMs?: number;
  retries?: number;
  as?: 'json' | 'blob';
}

export function createApi(options: {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  retryDelayMs?: number;
  onTokens?: (tokens: Tokens | null) => void;
}) {
  const doFetch: typeof fetch = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const base = options.baseUrl.replace(/\/$/, '');
  let current: Tokens | null = null;
  let refreshing: Promise<boolean> | null = null;

  const setTokens = (tokens: Tokens | null) => {
    current = tokens;
    options.onTokens?.(tokens);
  };

  async function send(path: string, o: RequestOptions): Promise<Response> {
    const method = o.method ?? 'GET';
    const isForm = typeof FormData !== 'undefined' && o.body instanceof FormData;
    // Only requests that are safe to repeat are retried.
    const retries = o.retries ?? (method === 'GET' || o.idempotencyKey ? 2 : 0);
    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), o.timeoutMs ?? LIMITS.requestTimeoutMs);
      try {
        const headers: Record<string, string> = {};
        if (o.body !== undefined && !isForm) headers['content-type'] = 'application/json';
        if (current) headers.authorization = `Bearer ${current.accessToken}`;
        if (o.idempotencyKey) headers['idempotency-key'] = o.idempotencyKey;
        const response = await doFetch(base + path, {
          method,
          headers,
          signal: controller.signal,
          body: o.body === undefined ? undefined : isForm ? (o.body as FormData) : JSON.stringify(o.body)
        });
        if (![502, 503, 504].includes(response.status) || attempt >= retries) return response;
      } catch {
        if (attempt >= retries) throw new ApiError(0, 'network');
      } finally {
        clearTimeout(timer);
      }
      await new Promise((resolve) => setTimeout(resolve, (options.retryDelayMs ?? 500) * 2 ** attempt));
    }
  }

  async function refresh(): Promise<boolean> {
    if (!current) return false;
    const response = await send('/auth/refresh', { method: 'POST', body: { refreshToken: current.refreshToken } });
    if (!response.ok) {
      if (response.status === 401) setTokens(null);
      return false;
    }
    const body = (await response.json()) as Tokens;
    setTokens({ accessToken: body.accessToken, refreshToken: body.refreshToken });
    return true;
  }

  async function request<T = unknown>(path: string, o: RequestOptions = {}): Promise<T> {
    let response = await send(path, o);
    if (response.status === 401 && current && !path.startsWith('/auth/login')) {
      refreshing ??= refresh().finally(() => (refreshing = null));
      if (await refreshing) response = await send(path, o);
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string } & Record<string, unknown>;
      throw new ApiError(response.status, body.error ?? 'internal', body);
    }
    return (o.as === 'blob' ? await response.blob() : await response.json()) as T;
  }

  return { request, setTokens, tokens: () => current };
}
