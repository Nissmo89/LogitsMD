#!/usr/bin/env node
// Inlines a built page's CSS, JS and fonts into one file: node bin/standalone.mjs dist/<id>.html out.html
import fs from 'node:fs';
import path from 'node:path';

const [page, out] = process.argv.slice(2);
if (!page || !out) { console.error('usage: standalone.mjs <built page.html> <out.html>'); process.exit(1); }
const read = file => fs.readFileSync(file, 'utf8');
const inlineFonts = file => read(file).replace(/url\((fonts\/[^)"']+\.woff2)\)/g,
  (_, font) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(path.dirname(file), font)).toString('base64')})`);
const local = ref => path.join(path.dirname(page), ref);

fs.writeFileSync(out, read(page)
  .replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, ref) => `<style>${inlineFonts(local(ref)).replace(/<\/style/gi, '<\\/style')}</style>`)
  .replace(/<script src="([^"]+)"><\/script>/g, (_, ref) => `<script>${read(local(ref)).replace(/<\/script/gi, '<\\/script')}</script>`));
