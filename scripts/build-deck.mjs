// docs/presentation/figma-slides-spec.json -> self-contained 16:9 HTML deck, ready for "Print to PDF".
import { readFileSync, writeFileSync } from 'node:fs';

const spec = JSON.parse(readFileSync('docs/presentation/figma-slides-spec.json', 'utf8'));
const { theme } = spec;
const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const font = (family, pkg, subset, weight) =>
  `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(
    `node_modules/@fontsource/${pkg}/files/${pkg}-${subset}-${weight}-normal.woff2`
  ).toString('base64')}) format('woff2');${subset === 'cyrillic' ? 'unicode-range:U+0400-052F;' : ''}}`;

const fonts = [
  ...['latin', 'cyrillic'].flatMap((subset) => [400, 500].map((w) => font('IBM Plex Sans', 'ibm-plex-sans', subset, w))),
  font('JetBrains Mono', 'jetbrains-mono', 'latin', 400)
].join('\n');

const slides = spec.slides
  .map(
    (s, i) => `<section class="slide${i === 0 || i === spec.slides.length - 1 ? ' edge' : ''}">
<h1>${escape(s.title)}</h1>
<p class="lead">${escape(s.lead)}</p>
<ul>${s.bullets.map((b) => `<li>${escape(b)}</li>`).join('')}</ul>
<footer>${escape(s.footer)}</footer>
</section>`
  )
  .join('\n');

writeFileSync(
  'docs/presentation/index.html',
  `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(spec.title)}</title>
<style>
${fonts}
@page{size:1280px 720px;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
body{background:${theme.panel};color:${theme.ink};font-family:'IBM Plex Sans',system-ui,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.slide{width:1280px;height:720px;margin:24px auto;padding:64px 96px;background:${theme.background};display:flex;flex-direction:column;overflow:hidden;break-after:page;border:1px solid rgb(17 19 18/8%)}
h1{font-size:40px;font-weight:500;line-height:1.2;max-width:880px;letter-spacing:-0.02em;color:${theme.primary}}
.lead{margin-top:16px;font-size:22px;line-height:1.4;color:${theme.muted};max-width:880px}
ul{margin-top:32px;list-style:none;max-width:960px}
li{font-size:20px;line-height:1.4;padding:12px 0;border-bottom:1px solid rgb(17 19 18/8%)}
footer{margin-top:auto;font-family:'JetBrains Mono',monospace;font-size:13px;color:${theme.muted}}
.edge{border-left:16px solid ${theme.primary}}
@media screen and (max-width:1300px){.slide{zoom:.6}}
@media print{body{background:${theme.background}}.slide{margin:0;border-top:0;border-bottom:0;border-right:0;zoom:1}}
</style></head><body>
${slides}
<script>
// Arrow keys, Page Up/Down, Space, Home and End move between slides.
const all = [...document.querySelectorAll('.slide')];
const current = () => all.reduce((best, s, i) => (Math.abs(s.getBoundingClientRect().top) < Math.abs(all[best].getBoundingClientRect().top) ? i : best), 0);
addEventListener('keydown', (e) => {
  const step = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ' ': 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }[e.key];
  const target = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : step ? current() + step : null;
  if (target === null) return;
  e.preventDefault();
  all[Math.max(0, Math.min(all.length - 1, target))].scrollIntoView({ block: 'center' });
});
</script>
</body></html>
`
);
console.log(`docs/presentation/index.html: ${spec.slides.length} slides`);
