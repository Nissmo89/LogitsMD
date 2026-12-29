// Build Markdown lessons with their selected renderer version:
//
//   dist/<lesson-id>.html          self-contained page shell (loads shared assets)
//   dist/assets/v<...>/...         shared CSS, JS, fonts, and licenses per used renderer
//   dist/manifest.json             discovery file consumed by Logits
//
// Each lesson picks a renderer with frontmatter `renderer: "1.0"` (default:
// renderers/registry.json `default`). `--renderer <version>` overrides every
// lesson. Only assets for versions actually used by this build are emitted.
//
// Usage:
//   node bin/build.mjs
//   node bin/build.mjs --source-dir Content/source --out-dir dist
//   node bin/build.mjs --renderer 1.0 --release lessons-v1 --release-base https://github.com/OWNER/REPO/releases/download/lessons-v1
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import YAML from 'yaml';
import {loadRegistry, loadRenderer, repoRoot as defaultRoot} from './registry.mjs';

const FM_RE = /^(?:\uFEFF)?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

const HELP = `Usage: node bin/build.mjs [options]

Options:
  --source-dir <dir>      Markdown lesson directory (default: examples)
  --out-dir <dir>         Output directory, recreated on build (default: dist)
  --renderer <version>    Override the renderer version for every lesson
  --source-commit <sha>   Record the source commit in manifest.json (default: GITHUB_SHA or local)
  --release <tag>         Record the release tag in manifest.json (default: local)
  --release-base <url>    Also write flat release files under <out-dir>/release/ and point manifest URLs at <url>
  --repository <name>     Repository name recorded in manifest.json (default: basename of project root)
  -h, --help              Show this help
`;

function normalizeForCompare(value) {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function resolveFromRoot(rootDir, value) {
  return path.isAbsolute(value) ? value : path.join(rootDir, value);
}

function isInsideOrEqual(child, parent) {
  const c = normalizeForCompare(child);
  const p = normalizeForCompare(parent);
  return c === p || c.startsWith(`${p}${path.sep}`);
}

export function parseArgs(argv = [], {rootDir = defaultRoot} = {}) {
  const options = {
    rootDir,
    sourceDir: null,
    outDir: null,
    renderer: null,
    sourceCommit: process.env.GITHUB_SHA || 'local',
    release: 'local',
    releaseBase: '',
    repository: null,
    help: false
  };
  const valued = new Map([
    ['--source-dir', 'sourceDir'],
    ['--out-dir', 'outDir'],
    ['--renderer', 'renderer'],
    ['--source-commit', 'sourceCommit'],
    ['--release', 'release'],
    ['--release-base', 'releaseBase'],
    ['--repository', 'repository']
  ]);

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    let name = arg;
    let value;
    const equals = arg.startsWith('--') ? arg.indexOf('=') : -1;
    if (equals !== -1) {
      name = arg.slice(0, equals);
      value = arg.slice(equals + 1);
    }
    const key = valued.get(name);
    if (!key) throw new Error(`unknown option: ${arg}`);
    if (value === undefined) {
      value = argv[++i];
      if (value === undefined || value.startsWith('--')) throw new Error(`${name} needs a value`);
    }
    options[key] = value;
  }

  if (options.help) return options;

  options.sourceDir = resolveFromRoot(rootDir, options.sourceDir ?? 'examples');
  options.outDir = resolveFromRoot(rootDir, options.outDir ?? 'dist');
  options.releaseBase = String(options.releaseBase ?? '').replace(/\/+$/, '');
  options.repository = options.repository ?? path.basename(rootDir);
  // Never let the clean output step delete sources or the project itself.
  if (isInsideOrEqual(options.sourceDir, options.outDir)) {
    throw new Error('--out-dir must not be the source directory or one of its parents');
  }
  if (normalizeForCompare(options.outDir) === normalizeForCompare(rootDir)) {
    throw new Error('--out-dir must not be the project root');
  }
  return options;
}

// Read just enough frontmatter to pick a renderer. Full validation stays in
// the selected renderer's parseLesson().
export function frontmatterRenderer(source) {
  const match = FM_RE.exec(source);
  if (!match) return null;
  let meta;
  try {
    meta = YAML.parse(match[1]);
  } catch (error) {
    throw new Error(`bad frontmatter YAML: ${error.message}`);
  }
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  if (!Object.prototype.hasOwnProperty.call(meta, 'renderer')) return null;
  if (typeof meta.renderer !== 'string' || !meta.renderer.trim()) {
    throw new Error('frontmatter renderer must be a quoted string, e.g. renderer: "1.0"');
  }
  return meta.renderer.trim();
}

function walkMarkdown(dir) {
  const files = [];
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkMarkdown(full));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) files.push(full);
  }
  return files;
}

function stringList(value) {
  if (Array.isArray(value)) {
    return value.map(item => String(item ?? '').trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value.split(',').map(item => item.trim()).filter(Boolean);
  }
  return [];
}

function positiveInt(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function flatAssetName(filePath) {
  return filePath.replace(/[^A-Za-z0-9._-]/g, '__');
}

function safeOutputPath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath) return false;
  if (relativePath.includes('\\') || relativePath.startsWith('/')) return false;
  return !relativePath.split('/').some(part => !part || part === '.' || part === '..');
}

export async function buildLessons(options = {}) {
  const rootDir = path.resolve(options.rootDir ?? defaultRoot);
  const sourceDir = resolveFromRoot(rootDir, options.sourceDir ?? 'examples');
  const outDir = resolveFromRoot(rootDir, options.outDir ?? 'dist');
  const logger = options.logger ?? (() => {});
  const override = options.renderer ? String(options.renderer).trim() : null;
  if (options.renderer != null && !override) throw new Error('--renderer needs a value');

  if (isInsideOrEqual(sourceDir, outDir)) {
    throw new Error('--out-dir must not be the source directory or one of its parents');
  }
  if (normalizeForCompare(outDir) === normalizeForCompare(rootDir)) {
    throw new Error('--out-dir must not be the project root');
  }

  const registry = loadRegistry({rootDir});
  const available = registry.renderers.map(item => item.version).join(', ');
  if (override && !registry.renderers.some(item => item.version === override)) {
    throw new Error(`--renderer "${override}" is not in renderers/registry.json (available: ${available})`);
  }

  const sourceFiles = walkMarkdown(sourceDir).sort();
  if (!sourceFiles.length) {
    throw new Error(`No Markdown lessons found under ${sourceDir}. Add <lesson>.md first.`);
  }

  const renderers = new Map();
  async function getRenderer(version) {
    if (!renderers.has(version)) {
      renderers.set(version, await loadRenderer(version, {rootDir, registry}));
    }
    return renderers.get(version);
  }

  // Parse and validate every lesson before writing anything.
  const parsed = [];
  const failures = [];
  const seen = new Set();
  for (const file of sourceFiles) {
    const relative = path.relative(rootDir, file).replace(/\\/g, '/');
    try {
      const source = fs.readFileSync(file, 'utf8');
      const fmRenderer = frontmatterRenderer(source);
      const requested = override ?? fmRenderer ?? registry.default;
      if (!registry.renderers.some(item => item.version === requested)) {
        const origin = override ? '--renderer' : (fmRenderer ? 'frontmatter renderer' : 'default renderer');
        throw new Error(`${origin} "${requested}" is not in renderers/registry.json (available: ${available})`);
      }
      const renderer = await getRenderer(requested);
      const lesson = renderer.parseLesson(source);
      if (!lesson || typeof lesson !== 'object' || !lesson.meta || !Array.isArray(lesson.blocks)) {
        throw new Error(`renderer ${requested} returned an invalid lesson`);
      }
      const id = String(lesson.meta.id ?? '');
      if (!/^[\w-]+$/.test(id)) throw new Error(`id may use letters, digits, _ and - only: ${id}`);
      if (seen.has(id)) throw new Error(`duplicate lesson id: ${id}`);
      seen.add(id);
      const version = positiveInt(lesson.meta.version, 1);
      // Runtime state is versioned so changing this value resets learner progress.
      lesson.meta.version = version;
      parsed.push({file: relative, id, version, rendererVersion: requested, lesson});
    } catch (error) {
      failures.push(`${relative}: ${error.message}`);
    }
  }
  if (failures.length) {
    const error = new Error(failures.join('\n'));
    error.failures = failures;
    throw error;
  }
  parsed.sort((a, b) => a.id.localeCompare(b.id));

  const files = new Map();
  function addBytes(relativePath, content) {
    if (!safeOutputPath(relativePath)) throw new Error(`unsafe output path: ${relativePath}`);
    if (files.has(relativePath)) throw new Error(`duplicate output file: ${relativePath}`);
    files.set(relativePath, Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8'));
  }

  const usedVersions = [...new Set(parsed.map(item => item.rendererVersion))].sort();
  for (const version of usedVersions) {
    const renderer = await getRenderer(version);
    let assets;
    try {
      assets = renderer.buildAssets({assetDir: renderer.assetDir, deps: {rootDir}});
    } catch (error) {
      throw new Error(`renderer ${version} assets: ${error.message}`);
    }
    const entries = assets instanceof Map
      ? [...assets.entries()]
      : (assets && typeof assets === 'object' ? Object.entries(assets) : []);
    if (!entries.length) throw new Error(`renderer ${version} produced no assets`);
    for (const [name, content] of entries) {
      const relative = String(name).replace(/\\/g, '/').replace(/^\/+/, '');
      if (!safeOutputPath(relative)) throw new Error(`renderer ${version} produced unsafe asset path: ${name}`);
      addBytes(`${renderer.assetDir}/${relative}`, content);
    }
  }

  const lessons = [];
  for (const item of parsed) {
    const {id, version, lesson} = item;
    const renderer = await getRenderer(item.rendererVersion);
    let html;
    try {
      html = renderer.renderPage(lesson, {assetDir: renderer.assetDir});
    } catch (error) {
      throw new Error(`renderer ${item.rendererVersion} page: ${error.message}`);
    }
    if (typeof html !== 'string') throw new Error(`renderer ${item.rendererVersion} renderPage() must return a string`);
    const meta = lesson.meta;
    const entry = `${id}.html`;
    addBytes(entry, html);
    const entryBytes = files.get(entry);
    const contentHash = sha256(entryBytes);
    const assetType = String(meta.asset_type || meta.assetType || meta.type || 'math').trim() || 'math';
    const primaryCategory = String(meta.primary_category || meta.primaryCategory || meta.category || 'math').trim().toLowerCase() || 'math';
    const difficulty = String(meta.difficulty || 'easy').trim().toLowerCase() || 'easy';
    const summary = String(meta.summary || meta.description || '').trim();
    lessons.push({
      id,
      type: assetType,
      title: String(meta.title),
      summary,
      difficulty,
      primaryCategory,
      tags: stringList(meta.tags),
      skills: stringList(meta.skills),
      estimatedMinutes: positiveInt(meta.estimated_minutes ?? meta.estimatedMinutes, 5),
      version,
      entry,
      size: entryBytes.length,
      sha256: contentHash,
      contentHash,
      track: meta.track == null ? null : String(meta.track),
      rendererVersion: item.rendererVersion
    });
    logger(`ok ${path.relative(rootDir, path.join(outDir, entry))} (${(entryBytes.length / 1024).toFixed(1)} KB)`);
  }

  const sortedPaths = [...files.keys()].sort();
  const releaseBase = String(options.releaseBase ?? '').replace(/\/+$/, '');
  const releaseNames = new Map();
  const releaseFiles = [];
  const manifestFiles = sortedPaths.map(filePath => {
    const bytes = files.get(filePath);
    const checksum = sha256(bytes);
    let url = filePath;
    if (releaseBase) {
      const flat = flatAssetName(filePath);
      if (releaseNames.has(flat)) {
        throw new Error(`release asset name collision: ${flat} (${releaseNames.get(flat)} and ${filePath})`);
      }
      releaseNames.set(flat, filePath);
      releaseFiles.push([flat, bytes]);
      url = `${releaseBase}/${encodeURIComponent(flat)}`;
    }
    return {path: filePath, url, size: bytes.length, sha256: checksum};
  });

  fs.rmSync(outDir, {recursive: true, force: true});
  fs.mkdirSync(outDir, {recursive: true});
  for (const filePath of sortedPaths) {
    const target = path.join(outDir, ...filePath.split('/'));
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.writeFileSync(target, files.get(filePath));
  }
  if (releaseBase) {
    const releaseDir = path.join(outDir, 'release');
    fs.mkdirSync(releaseDir, {recursive: true});
    for (const [flat, bytes] of releaseFiles) {
      fs.writeFileSync(path.join(releaseDir, flat), bytes);
    }
  }

  const manifest = {
    schemaVersion: 1,
    repository: options.repository ?? path.basename(rootDir),
    assetType: 'math',
    sourceCommit: options.sourceCommit ?? process.env.GITHUB_SHA ?? 'local',
    release: options.release ?? 'local',
    generatedAt: new Date().toISOString(),
    lessons,
    files: manifestFiles
  };
  const manifestPath = path.join(outDir, 'manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  logger(`manifest ${path.relative(rootDir, manifestPath)} (${lessons.length} lesson${lessons.length === 1 ? '' : 's'}, ${manifestFiles.length} files)`);

  return {
    outDir,
    manifest,
    lessons,
    files: manifestFiles,
    rendererVersions: usedVersions
  };
}

export async function runCli(argv = process.argv.slice(2), {stdout = console.log} = {}) {
  const options = parseArgs(argv);
  if (options.help) {
    stdout(HELP);
    return null;
  }
  return buildLessons({...options, logger: stdout});
}

const isDirect = process.argv[1] && normalizeForCompare(process.argv[1]) === normalizeForCompare(fileURLToPath(import.meta.url));
if (isDirect) {
  runCli(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
