// Offline backup: fold dist/index.html and its CSS and JS into one self-contained HTML file.
// Browsers refuse to load a module script from a local file:// folder, so the normal dist/
// only works when served. This single file opens by double-click, with no server or network.
//
// Usage (after `vite build`): node scripts/inline_build.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = process.env.DIST_DIR || join(root, "dist");
let html = readFileSync(join(dist, 'index.html'), 'utf8');

html = html.replace(/<link rel="stylesheet"[^>]*href="\.\/(assets\/[^"]+\.css)"[^>]*>/g, (_, href) =>
  `<style>${readFileSync(join(dist, href), 'utf8')}</style>`);
html = html.replace(/<script type="module"[^>]*src="\.\/(assets\/[^"]+\.js)"[^>]*><\/script>/g, (_, src) => {
  const js = readFileSync(join(dist, src), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script type="module">${js}</script>`;
});
if (/src="\.\/assets|href="\.\/assets/.test(html)) throw new Error('an asset reference was not inlined');

const outDir = process.env.OUT_DIR || join(root, 'dist-offline');
mkdirSync(outDir, { recursive: true });
const out = join(outDir, 'OACT_SR99_Game_offline.html');
writeFileSync(out, html);
console.log(`wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
