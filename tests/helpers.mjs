import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {repoRoot} from '../src/registry.mjs';

export {repoRoot};

export function tempDir(t, prefix = 'logitsmd-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  return dir;
}

export function makeLesson({id, title = 'Test Lesson', difficulty = 'easy', version, renderer}) {
  const lines = ['---', `id: ${id}`, `title: ${title}`, `difficulty: ${difficulty}`];
  if (version != null) lines.push(`version: ${version}`);
  if (renderer !== undefined) lines.push(`renderer: ${renderer}`);
  lines.push(
    '---',
    '',
    ':::concept',
    'Explain the idea.',
    ':::',
    '',
    ':::example{title="Example"}',
    'Show the steps.',
    ':::',
    '',
    '::::practice{type=choice}',
    'Pick one.',
    '',
    '- [x] Correct',
    '- [ ] Wrong',
    '::::',
    ''
  );
  return lines.join('\n');
}

export function writeLesson(dir, filename, source) {
  fs.mkdirSync(dir, {recursive: true});
  const file = path.join(dir, filename);
  fs.writeFileSync(file, source, 'utf8');
  return file;
}

export function writeFakeRenderer(root, version, assetDir, marker = version) {
  const dir = path.join(root, 'renderers', version);
  fs.mkdirSync(dir, {recursive: true});
  const real = pathToFileURL(path.join(repoRoot, 'renderers', '1.0', 'renderer.mjs')).href;
  const source = `import {parseLesson, renderPage} from ${JSON.stringify(real)};
export {parseLesson, renderPage};
export function buildAssets({assetDir}) {
  return new Map([
    ['marker.txt', ${JSON.stringify(`renderer ${version} at ${assetDir}`)}],
    ['data.txt', ${JSON.stringify(marker)}]
  ]);
}
`;
  fs.writeFileSync(path.join(dir, 'renderer.mjs'), source, 'utf8');
}

export function writeRegistry(root, entries, defaultVersion) {
  fs.mkdirSync(path.join(root, 'renderers'), {recursive: true});
  fs.writeFileSync(
    path.join(root, 'renderers', 'registry.json'),
    `${JSON.stringify({schemaVersion: 1, default: defaultVersion, renderers: entries}, null, 2)}\n`,
    'utf8'
  );
}
