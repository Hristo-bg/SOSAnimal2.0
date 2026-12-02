// The single source of SOS Animal colour, type and shape. Android imports this file; web and desktop use
// theme.css, and tokens.test.ts fails if the two drift apart or a colour pair drops below WCAG AA.
/** Buttons and primary actions. Text on `base` and `hover` is white. */
export const BRAND = { base: '#1B6B42', hover: '#145333', on: '#FFFFFF' } as const;
/** The one bright moment: dots, focus rings, selection bars. Never behind or as small text (4.3:1 on white). */
export const BRIGHT = '#228B54';

export const PALETTE = {
  light: { paper: '#F3F7F4', surface: '#FFFFFF', stone: '#E6EFE8', ink: '#122118', muted: '#4B6355', line: 'rgba(18, 33, 24, 0.10)', 'brand-ink': '#1B6B42', 'brand-tint': '#DCF0E4' },
  dark: { paper: '#0E1712', surface: '#15221B', stone: '#1C2E24', ink: '#F1F6F3', muted: '#9CB3A5', line: 'rgba(220, 242, 228, 0.10)', 'brand-ink': '#7FD1A3', 'brand-tint': '#1B3A29' }
} as const;

export const TONES = {
  light: {
    wounded: { ink: '#C0382A', tint: '#FDECE9' },
    distressed: { ink: '#B45309', tint: '#FEF3C7' },
    dead: { ink: '#475467', tint: '#F1F5F9' },
    resolved: { ink: '#15693F', tint: '#DCFCE7' }
  },
  dark: {
    wounded: { ink: '#F4A093', tint: '#3A1F1B' },
    distressed: { ink: '#F0BE5A', tint: '#33270F' },
    dead: { ink: '#B8C4D4', tint: '#232B33' },
    resolved: { ink: '#86E0AE', tint: '#12361F' }
  }
} as const;

export type Tone = keyof (typeof TONES)['light'];
export type Scheme = keyof typeof PALETTE;

export const toneFor = (condition: string): Tone =>
  condition === 'wounded' || condition === 'distressed' || condition === 'dead' ? condition : condition === 'healthy' ? 'resolved' : 'dead';

export const RADIUS = { tag: 6, control: 8, card: 12, sheet: 16 } as const;
export const SPACE = [4, 8, 12, 16, 24, 32, 48, 64, 96] as const;
export const MOTION = { press: 150, enter: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' } as const;
