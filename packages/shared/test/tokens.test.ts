import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BRAND, BRIGHT, PALETTE, TONES, type Scheme } from '../src/tokens';

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe.each(['light', 'dark'] as Scheme[])('%s palette', (scheme) => {
  const p = PALETTE[scheme];
  it('body and secondary text reach AA on every surface', () => {
    for (const background of [p.paper, p.surface, p.stone]) {
      for (const text of [p.ink, p.muted]) expect(contrast(text, background), `${text} on ${background}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('condition tags reach AA on their tint and on cards', () => {
    for (const [name, tone] of Object.entries(TONES[scheme])) {
      expect(contrast(tone.ink, tone.tint), `${name} tint`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tone.ink, p.surface), `${name} surface`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

it('green buttons reach AA at rest and on hover', () => {
  expect(contrast(BRAND.on, BRAND.base)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(BRAND.on, BRAND.hover)).toBeGreaterThanOrEqual(4.5);
});

it('brand text and the bright accent are legible where they are used', () => {
  for (const scheme of ['light', 'dark'] as Scheme[]) {
    const p = PALETTE[scheme];
    for (const background of [p.paper, p.surface, p['brand-tint']]) expect(contrast(p['brand-ink'], background), `${scheme} ${background}`).toBeGreaterThanOrEqual(4.5);
    // Non-text marks (dots, focus ring) need 3:1.
    expect(contrast(BRIGHT, p.surface)).toBeGreaterThanOrEqual(3);
  }
});

it('theme.css carries exactly these values', () => {
  const css = readFileSync(new URL('../theme.css', import.meta.url), 'utf8').toLowerCase();
  const block = (start: string) => css.slice(css.indexOf(start), css.indexOf('}', css.indexOf(start)));
  for (const [scheme, selector] of [['light', ':root {'], ['dark', ":root[data-theme='dark'] {"]] as const) {
    const rules = block(selector);
    for (const [name, value] of Object.entries(PALETTE[scheme])) expect(rules).toContain(`--${name}: ${value.toLowerCase()};`);
    for (const [name, tone] of Object.entries(TONES[scheme])) {
      expect(rules).toContain(`--${name}: ${tone.ink.toLowerCase()};`);
      expect(rules).toContain(`--${name}-tint: ${tone.tint.toLowerCase()};`);
    }
  }
  for (const value of [BRAND.base, BRAND.hover, BRIGHT]) expect(css).toContain(value.toLowerCase());
});
