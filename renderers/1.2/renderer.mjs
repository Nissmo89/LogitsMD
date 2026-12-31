// Renderer 1.2: 1.1 plus timeline animations (::animate, and timeline() for components).
//
// This directory is an immutable version snapshot. Do not edit its parsing,
// runtime, styling, or vendor files in place once released: create
// renderers/<new-version>/ with its own assetDir, and leave this one available for older lessons.
import fs from 'node:fs';
import path from 'node:path';
import {parseLesson} from './parse.mjs';
import {components, componentsDir} from './components.mjs';

export {parseLesson};

const rendererDir = import.meta.dirname;
const readLocal = file => fs.readFileSync(path.join(rendererDir, file), 'utf8');

// KGJS uses eval() as a fallback, and needs it only for its own palette strings.
// Swap it for a palette lookup so lesson text can never execute.
function kgjs() {
  const src = readLocal('vendor/kg.js');
  if (!src.includes('eval(name)')) throw new Error('KGJS changed: re-check the eval patch');
  return src.replace('eval(name)',
    '((m)=>m?d3[m[1]][+m[2]]:name)(/^d3\\.(scheme\\w+)\\[(\\d+)\\]$/.exec(name))');
}

function nodeModules(rootDir) {
  return path.join(rootDir, 'node_modules');
}

function bundle(rootDir) {
  const modules = nodeModules(rootDir);
  const katexDir = path.join(modules, 'katex', 'dist');
  const read = file => fs.readFileSync(file, 'utf8');
  const katexCss = () => read(path.join(katexDir, 'katex.min.css'))
    .replace(/src:url\((fonts\/[^)]+\.woff2)\)[^;}]*/g, 'src:url($1) format("woff2")');
  return {
    'core.css': () => `${katexCss()}\n${readLocal('theme.css')}`,
    // katex.min.js loads after kg-lib.js so that one KaTeX version matches the CSS.
    'core.js': () => `${read(path.join(katexDir, 'katex.min.js'))}\n${readLocal('runtime.js')}`,
    'graph.css': () => readLocal('vendor/kg.css'),
    'graph.js': () => `${readLocal('vendor/kg-lib.js')}\n${kgjs()}`
  };
}

// Returns Map<path relative to assetDir, Buffer>. The caller prefixes assetDir.
export function buildAssets({assetDir, deps = {}} = {}) {
  if (typeof assetDir !== 'string' || !assetDir) throw new Error('buildAssets needs an assetDir');
  const rootDir = deps.rootDir || path.resolve(rendererDir, '..', '..');
  const modules = nodeModules(rootDir);
  const katexDir = path.join(modules, 'katex', 'dist');
  const katexFonts = path.join(katexDir, 'fonts');
  const bundledFonts = {
    'inter-latin-wght-normal.woff2': path.join(modules, '@fontsource-variable', 'inter', 'files', 'inter-latin-wght-normal.woff2'),
    'jetbrains-mono-latin-wght-normal.woff2': path.join(modules, '@fontsource-variable', 'jetbrains-mono', 'files', 'jetbrains-mono-latin-wght-normal.woff2')
  };

  const out = new Map();
  for (const [name, make] of Object.entries(bundle(rootDir))) {
    out.set(name, Buffer.from(make(), 'utf8'));
  }
  for (const font of fs.readdirSync(katexFonts).filter(name => name.endsWith('.woff2')).sort()) {
    out.set(`fonts/${font}`, fs.readFileSync(path.join(katexFonts, font)));
  }
  for (const [name, source] of Object.entries(bundledFonts)) {
    out.set(`fonts/${name}`, fs.readFileSync(source));
  }
  for (const name of components.keys()) {
    out.set(`components/${name}.js`, fs.readFileSync(path.join(componentsDir, name, 'client.js')));
    out.set(`components/${name}.css`, fs.readFileSync(path.join(componentsDir, name, 'style.css')));
  }
  out.set('KGJS-LICENSE', fs.readFileSync(path.join(rendererDir, 'vendor', 'KGJS-LICENSE')));
  for (const [pkg, name] of [['inter', 'Inter-LICENSE.txt'], ['jetbrains-mono', 'JetBrainsMono-LICENSE.txt']]) {
    out.set(name, fs.readFileSync(path.join(modules, '@fontsource-variable', pkg, 'LICENSE')));
  }
  return out;
}

export function renderPage(lesson, {assetDir} = {}) {
  if (typeof assetDir !== 'string' || !assetDir) throw new Error('renderPage needs an assetDir');
  const base = assetDir.replace(/\/+$/, '');
  const graph = lesson.blocks.some(b => b.kg); // no kg block, no KGJS
  const used = [...new Set((lesson.components ?? []).map(c => c.name))].sort();
  const css = [graph && 'graph.css', 'core.css', ...used.map(n => `components/${n}.css`)].filter(Boolean);
  const js = [graph && 'graph.js', ...used.map(n => `components/${n}.js`), 'core.js'].filter(Boolean);
  const head = css.map(f => `<link rel="stylesheet" href="${base}/${f}">`).join('');
  const tail = js.map(f => `<script src="${base}/${f}"></script>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${head}</head><body><main id="app"></main>
<script type="application/json" id="lesson">${JSON.stringify(lesson).replace(/</g, '\\u003c')}</script>
${tail}</body></html>`;
}
