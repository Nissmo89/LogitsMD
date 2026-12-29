// Renderer registry loader. Every version is an immutable snapshot under
// renderers/<version>/ and is selected through renderers/registry.json.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export const repoRoot = path.resolve(import.meta.dirname, '..');

const VERSION_RE = /^\d+\.\d+$/;

function normalizeRelativePath(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} must be a non-empty string`);
  const normalized = value.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const parts = normalized.split('/');
  if (!normalized || parts.some(part => !part || part === '.' || part === '..')) {
    throw new Error(`${label} must be a safe relative path: ${value}`);
  }
  return normalized;
}

export function validateRegistry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('renderers/registry.json must contain a JSON object');
  }
  if (raw.schemaVersion !== 1) {
    throw new Error(`unsupported registry schemaVersion: ${raw.schemaVersion}`);
  }
  if (typeof raw.default !== 'string' || !raw.default.trim()) {
    throw new Error('registry needs a default renderer version');
  }
  if (!Array.isArray(raw.renderers) || raw.renderers.length === 0) {
    throw new Error('registry.renderers must be a non-empty array');
  }

  const byVersion = new Map();
  const assetDirs = new Map();
  for (const entry of raw.renderers) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('each registry renderer entry must be an object');
    }
    if (typeof entry.version !== 'string' || !VERSION_RE.test(entry.version)) {
      throw new Error(`invalid renderer version "${entry.version}" (expected major.minor, e.g. 1.0)`);
    }
    const version = entry.version;
    if (byVersion.has(version)) throw new Error(`duplicate renderer version: ${version}`);

    const directory = normalizeRelativePath(entry.directory ?? version, `renderer ${version} directory`);
    const assetDir = normalizeRelativePath(entry.assetDir, `renderer ${version} assetDir`);
    if (!assetDir.startsWith('assets/')) {
      throw new Error(`renderer ${version} assetDir must be under assets/: ${assetDir}`);
    }
    const previous = assetDirs.get(assetDir);
    if (previous) {
      throw new Error(`renderer ${version} reuses assetDir ${assetDir} already owned by renderer ${previous}`);
    }
    assetDirs.set(assetDir, version);

    byVersion.set(version, Object.freeze({
      version,
      directory,
      assetDir,
      status: entry.status == null ? 'stable' : String(entry.status),
      description: entry.description == null ? '' : String(entry.description)
    }));
  }

  if (!byVersion.has(raw.default)) {
    throw new Error(`registry default renderer is not registered: ${raw.default}`);
  }
  return Object.freeze({
    schemaVersion: 1,
    default: raw.default,
    renderers: Object.freeze([...byVersion.values()])
  });
}

export function loadRegistry({rootDir = repoRoot} = {}) {
  const registryPath = path.join(rootDir, 'renderers', 'registry.json');
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  } catch (error) {
    throw new Error(`could not read renderer registry at ${registryPath}: ${error.message}`);
  }
  return validateRegistry(raw);
}

export async function loadRenderer(version, {rootDir = repoRoot, registry = loadRegistry({rootDir})} = {}) {
  const entry = registry.renderers.find(item => item.version === version);
  if (!entry) {
    const available = registry.renderers.map(item => item.version).join(', ');
    throw new Error(`unknown renderer version "${version}" (available: ${available})`);
  }
  const directory = path.join(rootDir, 'renderers', ...entry.directory.split('/'));
  const rendererPath = path.join(directory, 'renderer.mjs');
  if (!fs.existsSync(rendererPath)) {
    const shown = path.relative(rootDir, rendererPath).replace(/\\/g, '/');
    throw new Error(`renderer ${version} is missing ${shown}`);
  }
  const module = await import(pathToFileURL(rendererPath).href);
  for (const name of ['parseLesson', 'buildAssets', 'renderPage']) {
    if (typeof module[name] !== 'function') {
      throw new Error(`renderer ${version} must export ${name}()`);
    }
  }
  return {
    ...entry,
    directory,
    rendererPath,
    parseLesson: module.parseLesson,
    buildAssets: module.buildAssets,
    renderPage: module.renderPage
  };
}
