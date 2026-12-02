import AsyncStorage from '@react-native-async-storage/async-storage';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { LIMITS, createApi, type AiResult, type Me, type Tokens } from '@sos/shared';
import { createDraftQueue, type Draft } from './drafts';
import { appendPhoto, persistPhoto, removePhoto, secure } from './platform';

export const API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:3000';
const TOKENS = 'sos.tokens';
const ME = 'sos.me';

let signedOut = () => {};
export const onSignedOut = (handler: () => void) => (signedOut = handler);

export const api = createApi({
  baseUrl: API_URL,
  onTokens: (tokens) => {
    if (tokens) void secure.set(TOKENS, JSON.stringify(tokens));
    else {
      void secure.remove(TOKENS);
      void AsyncStorage.removeItem(ME);
      signedOut();
    }
  }
});

export const rememberMe = (me: Me) => AsyncStorage.setItem(ME, JSON.stringify(me));

/** Restores the session. Offline, the cached profile lets the user keep drafting signals. */
export async function restoreSession(): Promise<Me | null> {
  const stored = await secure.get(TOKENS);
  if (!stored) return null;
  api.setTokens(JSON.parse(stored) as Tokens);
  try {
    const me = await api.request<Me>('/auth/me');
    await rememberMe(me);
    return me;
  } catch {
    if (!api.tokens()) return null;
    const cached = await AsyncStorage.getItem(ME);
    return cached ? (JSON.parse(cached) as Me) : null;
  }
}

/** Resize and convert to WebP on the phone, then copy somewhere the system will not purge. */
export async function preparePhoto(uri: string, width: number, name: string): Promise<string> {
  const context = ImageManipulator.manipulate(uri);
  if (width > 1600) context.resize({ width: 1600 });
  const saved = await (await context.renderAsync()).saveAsync({ format: SaveFormat.WEBP, compress: 0.8 });
  return persistPhoto(saved.uri, name);
}

export { removePhoto };

export async function scanPhoto(uri: string): Promise<{ scanId: string; result: AiResult }> {
  const form = new FormData();
  await appendPhoto(form, uri);
  return api.request('/ai/scan', { method: 'POST', body: form, timeoutMs: LIMITS.scanTimeoutMs });
}

/** Scan results by photo, so the queue does not scan again what the screen already previewed. */
export const scanCache = new Map<string, string>();

export function draftQueueFor(userId: string) {
  const key = `sos.drafts.${userId}`;
  return createDraftQueue({
    read: async () => JSON.parse((await AsyncStorage.getItem(key)) ?? '[]') as Draft[],
    write: (drafts) => AsyncStorage.setItem(key, JSON.stringify(drafts)),
    scan: async (uri) => scanCache.get(uri) ?? (await scanPhoto(uri)).scanId,
    submit: async (body, idempotencyKey) => (await api.request<{ id: string }>('/signals', { method: 'POST', body, idempotencyKey })).id,
    removePhoto
  });
}

export type DraftQueue = ReturnType<typeof draftQueueFor>;
