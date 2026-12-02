// Formatting shared by all three apps. No Intl.RelativeTimeFormat: Hermes does not ship it.
import type { Locale } from './constants';
import { t } from './i18n';

export const formatCoords = (lat: number, lng: number) =>
  `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lng).toFixed(4)}° ${lng >= 0 ? 'E' : 'W'}`;

export function relativeTime(iso: string, locale: Locale, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return t(locale, 'now');
  if (minutes < 60) return `${minutes} ${t(locale, 'minShort')}`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)} ${t(locale, 'hourShort')}`;
  return `${Math.floor(minutes / (60 * 24))} ${t(locale, 'dayShort')}`;
}

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export const formatBytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Replaces {name} placeholders in a translated string. */
export const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));
