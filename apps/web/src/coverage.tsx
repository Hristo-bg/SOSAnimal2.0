// Loaded on demand: the map library is much larger than the rest of the site.
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../../../packages/shared/map.css';
import { useEffect, useRef } from 'react';
import { OBLASTS, t, type Locale } from '@sos/shared';

maplibregl.setWorkerUrl(workerUrl);

/** `counts` is null while unknown, so an unreachable API never reads as "no organisations". */
export default function CoverageMap({ locale, counts }: { locale: Locale; counts: Map<string, number> | null }) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);

  useEffect(() => {
    const instance = new maplibregl.Map({
      container: element.current!,
      style: 'https://tiles.openfreemap.org/styles/positron',
      bounds: [
        [22.3, 41.2],
        [28.7, 44.25]
      ],
      fitBoundsOptions: { padding: 16 },
      attributionControl: { compact: true },
      // The page must keep scrolling when the pointer crosses the map.
      cooperativeGestures: true,
      dragRotate: false
    });
    instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.current = instance;
    return () => {
      instance.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const markers = OBLASTS.map((o) => {
      const count = counts?.get(o.code) ?? 0;
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = count ? 'region region-covered' : 'region';
      const label = counts ? `${o[locale]}: ${count ? count : t(locale, 'notCovered')}` : o[locale];
      dot.setAttribute('aria-label', label);
      const popup = new maplibregl.Popup({ closeButton: false, offset: 12 }).setText(label);
      const show = () => popup.setLngLat([o.lng, o.lat]).addTo(instance);
      dot.addEventListener('mouseenter', show);
      dot.addEventListener('focus', show);
      dot.addEventListener('click', show);
      dot.addEventListener('mouseleave', () => popup.remove());
      dot.addEventListener('blur', () => popup.remove());
      const marker = new maplibregl.Marker({ element: dot }).setLngLat([o.lng, o.lat]).addTo(instance);
      return () => {
        popup.remove();
        marker.remove();
      };
    });
    return () => markers.forEach((remove) => remove());
  }, [counts, locale]);

  return <div ref={element} className="border-line h-[480px] overflow-hidden rounded-[16px] border" />;
}
