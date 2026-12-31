import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {loadRegistry, loadRenderer, validateRegistry} from '../src/registry.mjs';
import {tempDir, writeRegistry} from './helpers.mjs';

const entry = (version, assetDir, directory = version) => ({
  version,
  directory,
  assetDir,
  status: 'stable',
  description: ''
});

test('repository registry selects 1.0 with assets/v1', () => {
  const registry = loadRegistry();
  assert.equal(registry.default, '1.0');
  assert.deepEqual(registry.renderers.map(item => item.version), ['1.0', '1.1', '1.2']);
  assert.equal(registry.renderers[0].assetDir, 'assets/v1');
  assert.equal(registry.renderers[0].directory, '1.0');
});

test('validateRegistry enforces versions, default, and unique asset directories', () => {
  assert.throws(() => validateRegistry(null), /JSON object/);
  assert.throws(() => validateRegistry({schemaVersion: 2, default: '1.0', renderers: []}), /schemaVersion/);
  assert.throws(() => validateRegistry({schemaVersion: 1, default: '1.0', renderers: []}), /non-empty array/);
  assert.throws(() => validateRegistry({schemaVersion: 1, default: '1.0', renderers: [entry('1', 'assets/v1')]}), /invalid renderer version/);
  assert.throws(() => validateRegistry({schemaVersion: 1, default: '9.9', renderers: [entry('1.0', 'assets/v1')]}), /default renderer is not registered/);
  assert.throws(() => validateRegistry({schemaVersion: 1, default: '1.0', renderers: [entry('1.0', 'assets/v1'), entry('1.0', 'assets/v2')]}), /duplicate renderer version/);
  assert.throws(() => validateRegistry({schemaVersion: 1, default: '1.0', renderers: [entry('1.0', 'assets/v1'), entry('1.1', 'assets/v1')]}), /reuses assetDir/);
  assert.throws(() => validateRegistry({schemaVersion: 1, default: '1.0', renderers: [entry('1.0', 'elsewhere/v1')]}), /must be under assets\//);
  assert.throws(() => validateRegistry({schemaVersion: 1, default: '1.0', renderers: [entry('1.0', 'assets/../v1')]}), /safe relative path/);
  assert.throws(() => validateRegistry({schemaVersion: 1, default: '1.0', renderers: [entry('1.0', 'assets/v1', '../outside')]}), /safe relative path/);

  const ok = validateRegistry({schemaVersion: 1, default: '1.0', renderers: [entry('1.0', 'assets/v1'), entry('1.1', 'assets/v1.1')]});
  assert.equal(ok.renderers.length, 2);
  assert.ok(Object.isFrozen(ok));
  assert.ok(Object.isFrozen(ok.renderers[0]));
});

test('loadRegistry reads from a custom root and rejects malformed JSON', (t) => {
  const root = tempDir(t);
  writeRegistry(root, [entry('2.0', 'assets/v2')], '2.0');
  const registry = loadRegistry({rootDir: root});
  assert.equal(registry.default, '2.0');
  assert.equal(registry.renderers[0].assetDir, 'assets/v2');

  fs.writeFileSync(path.join(root, 'renderers', 'registry.json'), '{not json', 'utf8');
  assert.throws(() => loadRegistry({rootDir: root}), /could not read renderer registry/);
});

test('loadRenderer validates the version and the renderer module exports', async (t) => {
  const registry = loadRegistry();
  const renderer = await loadRenderer('1.0', {registry});
  assert.equal(typeof renderer.parseLesson, 'function');
  assert.equal(typeof renderer.buildAssets, 'function');
  assert.equal(typeof renderer.renderPage, 'function');
  await assert.rejects(() => loadRenderer('9.9', {registry}), /unknown renderer version "9\.9"/);

  const root = tempDir(t);
  writeRegistry(root, [entry('1.0', 'assets/v1')], '1.0');
  const dir = path.join(root, 'renderers', '1.0');
  fs.mkdirSync(dir, {recursive: true});
  await assert.rejects(() => loadRenderer('1.0', {rootDir: root}), /is missing renderers\/1\.0\/renderer\.mjs/);
  fs.writeFileSync(path.join(dir, 'renderer.mjs'), 'export const parseLesson = () => ({});\n', 'utf8');
  await assert.rejects(() => loadRenderer('1.0', {rootDir: root}), /must export buildAssets\(\)/);

  // Use a fresh root so the ESM module cache does not reuse the partial module.
  const okRoot = tempDir(t);
  writeRegistry(okRoot, [entry('1.0', 'assets/v1')], '1.0');
  const okDir = path.join(okRoot, 'renderers', '1.0');
  fs.mkdirSync(okDir, {recursive: true});
  fs.writeFileSync(path.join(okDir, 'renderer.mjs'), 'export const parseLesson = () => ({}); export const buildAssets = () => new Map(); export const renderPage = () => "";\n', 'utf8');
  const custom = await loadRenderer('1.0', {rootDir: okRoot});
  assert.equal(typeof custom.renderPage, 'function');
});
