---
name: ui-unslop-bulgaria
description: Visual and copy rules for SOS Animal web, desktop and Android. Use when writing or reviewing any UI or UI text.
---
Tokens: `packages/shared/src/tokens.ts` is the source (Android imports it). `packages/shared/theme.css` mirrors it for web and desktop;
`tokens.test.ts` fails if they differ or any text pair drops below WCAG AA. Change both together.

1. No purple, no gradients. 2. No gradient text. 3. No coloured glows. 4. No blobs or orbs.
5. No emoji; icons are `lucide-react` / `lucide-react-native`, imported one per file (`.../icons/name`).
6. No pill or eyebrow above headlines. 7. Headline: "Report injured or endangered animals in Bulgaria. Connect signals to local rescue teams."
8. No hype words, no exclamation marks. 9. Left-aligned editorial grid on web; list-detail panes on desktop.
10. One primary button per view. 11. No fake reviews or numbers; example data is labelled as example.
12. Spacing only 4, 8, 12, 16, 24, 32, 48, 64, 96. 13. Cards 12–16px, controls 8–10px, status tags 6px, never 9999px.
14. IBM Plex Sans, headings 500 with -0.02em; JetBrains Mono for coordinates, times, checksums, IDs.
15. No vanity stat banners. 16. No ALL CAPS labels. 17. No icon-box grids. 18. Cards carry real domain content.
19. Motion only after interaction: 150ms press, 360ms enter (`.enter`), no looping, no spinners; honour reduced motion.
20. Rescue forest. Primary green `BRAND` #1B6B42 (hover #145333, white text); bright #228B54 only for dots, focus and
    selection bars. Light #F3F7F4 / #FFFFFF / #E6EFE8; dark #0E1712 / #15221B / #1C2E24. Headings and active nav use
    `brand-ink` / `brand-tint`. Condition colours come from `TONES` (wounded is #C0382A: #C93B2B failed AA on its tint).
    Amber marks pending and cautions, red marks errors; green never means "needs attention".

Components: Radix primitives wrapped in `apps/desktop/src/ui.tsx`; motion via `motion/react` only after interaction or first
scroll into view (180–300 ms, same easing, `MotionConfig reducedMotion="user"`). Photos are local files in
`apps/web/public/images` with credits in `apps/web/src/credits.json`; never hotlink. Maps are `maplibre-gl` with OpenFreeMap.
CSP: a library that injects `<style>` works in the desktop app only through `public/nonce.js`; the website allows none.

States: static skeletons shaped like content; empty views with one next step; errors as `.banner` / `Banner` with retry.
Check long Bulgarian strings at 360px (Android, web) and 1280px (desktop).

Mechanical scan: `node scripts/ui-audit.mjs` (part of `pnpm check`). Layout rules need screenshots.
