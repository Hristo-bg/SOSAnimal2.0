import * as maplibregl from 'maplibre-gl';
// Bundled as a same-origin module worker, so `worker-src 'self'` is enough (no blob: workers).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef } from 'react';
import type { SignalSummary } from '@sos/shared';
import { useApp } from './app';

maplibregl.setWorkerUrl(workerUrl);

export type MapSignal = Pick<SignalSummary, 'id' | 'lat' | 'lng' | 'status' | 'condition' | 'city' | 'species'>;

const BULGARIA: [number, number] = [25.35, 42.73];
const styleUrl = (dark: boolean) => `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'positron'}`;

// Claimed cases turn green; otherwise the colour is the condition.
const colour = (s: MapSignal) =>
  s.status !== 'PENDING' ? '#228B54' : s.condition === 'wounded' ? '#C0382A' : s.condition === 'distressed' ? '#B45309' : '#64748B';

function pin(signal: MapSignal): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'pin';
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 28 36');
  svg.setAttribute('width', '28');
  svg.setAttribute('height', '36');
  const body = document.createElementNS(ns, 'path');
  body.setAttribute('d', 'M14 1C6.8 1 1 6.7 1 13.8 1 23 14 35 14 35s13-12 13-21.2C27 6.7 21.2 1 14 1z');
  body.setAttribute('fill', colour(signal));
  body.setAttribute('stroke', '#ffffff');
  body.setAttribute('stroke-width', '2');
  const dot = document.createElementNS(ns, 'circle');
  dot.setAttribute('cx', '14');
  dot.setAttribute('cy', '14');
  dot.setAttribute('r', '5');
  dot.setAttribute('fill', '#ffffff');
  svg.append(body, dot);
  button.append(svg);
  return button;
}

export function SignalMap({
  items,
  selected,
  onSelect,
  focus,
  className
}: {
  items: MapSignal[];
  selected?: string | null;
  onSelect?: (id: string) => void;
  focus?: { lat: number; lng: number; zoom: number };
  className: string;
}) {
  const { dark, tr } = useApp();
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);

  useEffect(() => {
    const instance = new maplibregl.Map({
      container: element.current!,
      style: styleUrl(dark),
      center: focus ? [focus.lng, focus.lat] : BULGARIA,
      zoom: focus?.zoom ?? 5.8,
      attributionControl: { compact: true },
      dragRotate: false
    });
    instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.current = instance;
    return () => {
      instance.remove();
      map.current = null;
    };
  }, [dark]);

  // Markers are DOM elements, independent of the style, so they survive a theme change.
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const markers = items.map((signal) => {
      const marker = pin(signal);
      const label = [tr(`condition_${signal.condition}`), signal.species, signal.city].filter(Boolean).join(' · ');
      marker.setAttribute('aria-label', label);
      marker.setAttribute('aria-pressed', String(signal.id === selected));
      const popup = new maplibregl.Popup({ closeButton: false, offset: 36 }).setText(label);
      marker.addEventListener('mouseenter', () => popup.setLngLat([signal.lng, signal.lat]).addTo(instance));
      marker.addEventListener('mouseleave', () => popup.remove());
      if (onSelect) marker.addEventListener('click', () => onSelect(signal.id));
      const placed = new maplibregl.Marker({ element: marker, anchor: 'bottom' }).setLngLat([signal.lng, signal.lat]).addTo(instance);
      return () => {
        popup.remove();
        placed.remove();
      };
    });
    return () => markers.forEach((remove) => remove());
  }, [items, selected, onSelect, dark]);

  // Fly to what the operator picked; jump when they prefer less motion.
  const target = focus ?? (selected ? items.find((s) => s.id === selected) : undefined);
  useEffect(() => {
    if (!target || !map.current) return;
    const camera = { center: [target.lng, target.lat] as [number, number], zoom: focus?.zoom ?? 11 };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) map.current.jumpTo(camera);
    else map.current.flyTo({ ...camera, duration: 900 });
  }, [target?.lat, target?.lng, focus?.zoom]);

  return <div ref={element} className={`border-line overflow-hidden rounded-[12px] border ${className}`} />;
}
