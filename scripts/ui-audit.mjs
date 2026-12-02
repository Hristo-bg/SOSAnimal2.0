// Mechanical part of the anti-slop rules. Layout rules (one primary button, left alignment) need a screenshot.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOTS = ['apps/web/src', 'apps/desktop/src', 'apps/mobile/src', 'apps/mobile/App.tsx', 'apps/mobile/app.json', 'packages/shared/theme.css', 'packages/shared/map.css', 'packages/shared/src', 'docs/presentation'];

const files = (path) => {
  try {
    return statSync(path).isDirectory() ? readdirSync(path).flatMap((name) => files(join(path, name))) : [path];
  } catch {
    return [];
  }
};

const RULES = [
  ['1 gradient', /gradient\(|bg-gradient-|bg-linear|bg-radial|LinearGradient/i],
  ['1 purple', /purple|violet|indigo|fuchsia/i],
  ['2 gradient text', /bg-clip-text|background-clip:\s*text/i],
  ['3 glow or shadow', /box-shadow(?!: none)|text-shadow|drop-shadow|\bshadow(-\w+)?\b(?=[ "'])|shadowColor/],
  ['4 blobs', /blur-(2xl|3xl)|\borbs?\b|\bblobs?\b(?=.*(class|style))/i],
  ['5 emoji', /(?![©®])\p{Extended_Pictographic}/u],
  ['8 hype word', /supercharge|seamless|\bunlock|revolutioni[sz]e/i],
  ['13 pill corners', /rounded-full|9999/],
  ['14 Inter font', /['"]Inter['"]|fontsource\/inter\b/],
  ['16 all caps', /\buppercase\b|textTransform/],
  ['19 autonomous motion', /animate-|@keyframes|Animated\.loop|ActivityIndicator/]
];

// A purple by any other name: saturated hex colours with a hue between 250 and 330 degrees.
function isPurple(hex) {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!max || d / max < 0.25) return false;
  const hue = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  return hue >= 250 && hue <= 330;
}

const SPACING_CLASS = /(?<![\w-])-?(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y)-(\d+(?:\.\d+)?)(?![\w-])/g;
const SPACING_STYLE = /\b(?:padding|margin|gap)\w*:\s*(\d+)/g;
const STEPS = new Set([0, 1, 2, 3, 4, 6, 8, 12, 16, 24]);
const PIXELS = new Set([0, 4, 8, 12, 16, 24, 32, 48, 64, 96]);

const problems = [];
for (const file of ROOTS.flatMap(files).filter((f) => /\.(tsx?|css|html|json)$/.test(f))) {
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      const report = (rule) => problems.push(`${file}:${i + 1}  rule ${rule}: ${line.trim().slice(0, 100)}`);
      for (const [rule, pattern] of RULES) if (pattern.test(line)) report(rule);
      for (const m of line.matchAll(/#([0-9a-f]{6})\b/gi)) if (isPurple(m[1])) report('1 purple hex');
      if (file.endsWith('.tsx')) for (const m of line.matchAll(SPACING_CLASS)) if (!STEPS.has(Number(m[1]))) report('12 spacing');
      if (/\.(tsx?|css)$/.test(file)) for (const m of line.matchAll(SPACING_STYLE)) if (!PIXELS.has(Number(m[1]))) report('12 spacing');
      // Interface copy: no exclamation marks inside quoted strings.
      if (/(i18n|policies)\.ts$/.test(file) && /['’][^'’]*![^'’=]*['’]/.test(line)) report('8 exclamation mark');
    });
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('UI audit: no findings.');
