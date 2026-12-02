import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createApi, t, type Locale, type Me, type TKey, type Tokens } from '@sos/shared';

export const API_URL: string = import.meta.env.VITE_API_URL || 'http://localhost:3000';

let onSignedOut = () => {};
export const setSignedOutHandler = (handler: () => void) => (onSignedOut = handler);

// Photos fetched with this session's token. Dropped on sign-out so the next operator cannot see them.
const photos = new Map<string, Promise<string>>();
export function photoUrl(signalId: string, photoId: string): Promise<string> {
  let url = photos.get(photoId);
  if (!url) {
    url = api.request<Blob>(`/signals/${signalId}/photos/${photoId}`, { as: 'blob' }).then((blob) => URL.createObjectURL(blob));
    url.catch(() => photos.delete(photoId));
    photos.set(photoId, url);
  }
  return url;
}
function dropPhotos() {
  for (const url of photos.values()) url.then(URL.revokeObjectURL, () => {});
  photos.clear();
}

// Tokens live in memory only, so nothing is left on a shared dispatch PC after closing the window.
export const api = createApi({
  baseUrl: API_URL,
  onTokens: (tokens: Tokens | null) => {
    if (tokens !== null) return;
    dropPhotos();
    onSignedOut();
  }
});

export interface AppState {
  locale: Locale;
  me: Me;
  /** Bumped on every live event; lists and details refetch when it changes. */
  version: number;
  bump: () => void;
  live: boolean;
  dark: boolean;
}

export const Session = createContext<AppState>(null!);
export function useApp() {
  const state = useContext(Session);
  return { ...state, tr: (key: TKey) => t(state.locale, key) };
}

/** Live signal events. Every (re)connect gets a fresh single-use ticket. */
export function useLiveSignals(onEvent: (type: string, id?: string) => void) {
  const [live, setLive] = useState(false);
  const handler = useRef(onEvent);
  handler.current = onEvent;
  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | undefined;
    let timer: number | undefined;
    let delay = 1000;
    const retry = () => {
      if (stopped) return;
      timer = window.setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30_000);
    };
    async function connect() {
      try {
        const { ticket } = await api.request<{ ticket: string }>('/auth/ws-ticket', { method: 'POST', body: {} });
        if (stopped) return;
        socket = new WebSocket(`${API_URL.replace(/^http/, 'ws')}/ws?ticket=${ticket}`);
        socket.onopen = () => {
          delay = 1000;
          setLive(true);
          handler.current('connected'); // catch up on anything missed while offline
        };
        socket.onmessage = (event) => {
          const message = JSON.parse(event.data) as { type: string; id?: string };
          handler.current(message.type, message.id);
        };
        socket.onclose = () => {
          setLive(false);
          retry();
        };
      } catch {
        retry();
      }
    }
    void connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, []);
  return live;
}
