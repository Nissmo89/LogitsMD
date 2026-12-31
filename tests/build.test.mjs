import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {buildLessons, frontmatterRenderer, parseArgs, runCli} from '../src/build.mjs';
import {makeLesson, repoRoot, tempDir, writeFakeRenderer, writeLesson, writeRegistry} from './helpers.mjs';

const examplesDir = path.join(repoRoot, 'examples');

function readLessonJson(html) {
  const match = /<script type="application\/json" id="lesson">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match, 'lesson JSON script is present');
  return JSON.parse(match[1]);
}

function listFiles(dir, prefix = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(path.join(dir, entry.name), relative));
    else out.push(relative);
  }
  return out.sort();
}

test('frontmatterRenderer reads only renderer and requires a quoted string', () => {
  assert.equal(frontmatterRenderer('---\nid: a\n---\nbody'), null);
  assert.equal(frontmatterRenderer('no frontmatter'), null);
  assert.equal(frontmatterRenderer('---\nid: a\nrenderer: "1.0"\n---\n'), '1.0');
  assert.equal(frontmatterRenderer('---\r\nid: a\r\nrenderer: "1.1"\r\n---\r\n'), '1.1');
  assert.throws(() => frontmatterRenderer('---\nid: a\nrenderer: 1.0\n---\n'), /quoted string.*renderer: "1\.0"/);
  assert.throws(() => frontmatterRenderer('---\nid: a\nrenderer: ""\n---\n'), /quoted string/);
  assert.throws(() => frontmatterRenderer('---\nid: [\n---\n'), /bad frontmatter YAML/);
});

test('builds the example with renderer 1.0, shared assets, and manifest metadata', async (t) => {
  const outDir = path.join(tempDir(t), 'dist');
  const report = await buildLessons({
    sourceDir: examplesDir,
    outDir,
    sourceCommit: 'abc123',
    release: 'lessons-v9',
    repository: 'logits_math'
  });

  assert.deepEqual(report.rendererVersions, ['1.0']);
  assert.equal(report.lessons.length, 1);
  assert.equal(report.lessons[0].id, 'vector-operations');
  assert.equal(report.lessons[0].rendererVersion, '1.0');
  assert.equal(report.lessons[0].version, 1);

  const files = listFiles(outDir);
  assert.ok(files.includes('vector-operations.html'));
  assert.ok(files.includes('manifest.json'));
  for (const asset of ['assets/v1/core.css', 'assets/v1/core.js', 'assets/v1/graph.css', 'assets/v1/graph.js', 'assets/v1/KGJS-LICENSE', 'assets/v1/Inter-LICENSE.txt', 'assets/v1/JetBrainsMono-LICENSE.txt', 'assets/v1/fonts/inter-latin-wght-normal.woff2', 'assets/v1/fonts/jetbrains-mono-latin-wght-normal.woff2']) {
    assert.ok(files.includes(asset), `expected ${asset}`);
    assert.ok(fs.statSync(path.join(outDir, ...asset.split('/'))).size > 0, `${asset} is non-empty`);
  }
  assert.ok(files.some(file => /^assets\/v1\/fonts\/KaTeX_.*\.woff2$/.test(file)));

  const html = fs.readFileSync(path.join(outDir, 'vector-operations.html'), 'utf8');
  assert.match(html, /href="assets\/v1\/graph\.css"/);
  assert.match(html, /href="assets\/v1\/core\.css"/);
  assert.match(html, /src="assets\/v1\/graph\.js"/);
  assert.match(html, /src="assets\/v1\/core\.js"/);
  const lesson = readLessonJson(html);
  assert.equal(lesson.meta.id, 'vector-operations');
  assert.equal(lesson.meta.version, 1);
  assert.ok(lesson.blocks.some(block => block.kind === 'playground'));

  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.repository, 'logits_math');
  assert.equal(manifest.sourceCommit, 'abc123');
  assert.equal(manifest.release, 'lessons-v9');
  assert.equal(manifest.lessons.length, 1);
  assert.equal(manifest.lessons[0].rendererVersion, '1.0');
  assert.equal(manifest.lessons[0].entry, 'vector-operations.html');
  assert.equal(manifest.lessons[0].type, 'math');
  assert.equal(manifest.lessons[0].primaryCategory, 'math');
  assert.equal(manifest.lessons[0].estimatedMinutes, 5);
  assert.equal(manifest.lessons[0].track, 'Linear Algebra for Machine Learning');
  const entryBytes = fs.readFileSync(path.join(outDir, 'vector-operations.html'));
  assert.equal(manifest.lessons[0].size, entryBytes.length);
  assert.equal(manifest.lessons[0].sha256, report.lessons[0].sha256);
  assert.deepEqual(manifest.files.map(file => file.path), files.filter(file => file !== 'manifest.json'));
  for (const file of manifest.files) {
    assert.equal(file.url, file.path);
    const bytes = fs.readFileSync(path.join(outDir, ...file.path.split('/')));
    assert.equal(file.size, bytes.length);
  }
});

test('injects frontmatter version into the runtime lesson JSON and defaults to 1', async (t) => {
  const sourceDir = path.join(tempDir(t), 'source');
  const outDir = path.join(tempDir(t), 'dist');
  writeLesson(sourceDir, 'one.md', makeLesson({id: 'first', version: 2, renderer: '"1.0"'}));
  writeLesson(sourceDir, 'two.md', makeLesson({id: 'second', renderer: '"1.0"'}));
  const report = await buildLessons({sourceDir, outDir});
  assert.deepEqual(report.lessons.map(lesson => [lesson.id, lesson.version]), [['first', 2], ['second', 1]]);
  const first = readLessonJson(fs.readFileSync(path.join(outDir, 'first.html'), 'utf8'));
  const second = readLessonJson(fs.readFileSync(path.join(outDir, 'second.html'), 'utf8'));
  assert.equal(first.meta.version, 2);
  assert.equal(second.meta.version, 1);
});

test('selects renderer per lesson, emits only used assets, and supports a CLI override', async (t) => {
  const root = tempDir(t);
  writeFakeRenderer(root, '1.0', 'assets/v1');
  writeFakeRenderer(root, '2.0', 'assets/v2');
  writeRegistry(root, [
    {version: '1.0', directory: '1.0', assetDir: 'assets/v1', status: 'stable', description: 'v1'},
    {version: '2.0', directory: '2.0', assetDir: 'assets/v2', status: 'stable', description: 'v2'}
  ], '1.0');
  const sourceDir = path.join(root, 'source');
  const outDir = path.join(root, 'dist');
  writeLesson(sourceDir, 'a.md', makeLesson({id: 'alpha', renderer: '"2.0"'}));
  writeLesson(sourceDir, 'b.md', makeLesson({id: 'beta'}));

  const mixed = await buildLessons({rootDir: root, sourceDir, outDir});
  assert.deepEqual(mixed.rendererVersions, ['1.0', '2.0']);
  assert.equal(fs.readFileSync(path.join(outDir, 'assets', 'v2', 'marker.txt'), 'utf8'), 'renderer 2.0 at assets/v2');
  assert.equal(fs.readFileSync(path.join(outDir, 'assets', 'v1', 'marker.txt'), 'utf8'), 'renderer 1.0 at assets/v1');
  const alpha = fs.readFileSync(path.join(outDir, 'alpha.html'), 'utf8');
  const beta = fs.readFileSync(path.join(outDir, 'beta.html'), 'utf8');
  assert.match(alpha, /href="assets\/v2\/core\.css"/);
  assert.match(beta, /href="assets\/v1\/core\.css"/);
  assert.deepEqual(
    mixed.manifest.lessons.map(lesson => [lesson.id, lesson.rendererVersion]),
    [['alpha', '2.0'], ['beta', '1.0']]
  );
  assert.ok(mixed.manifest.files.some(file => file.path === 'assets/v2/marker.txt'));
  assert.ok(mixed.manifest.files.some(file => file.path === 'assets/v1/marker.txt'));

  // Only the used version's shared assets are emitted.
  writeLesson(sourceDir, 'b.md', makeLesson({id: 'beta', renderer: '"2.0"'}));
  const onlyV2 = await buildLessons({rootDir: root, sourceDir, outDir});
  assert.deepEqual(onlyV2.rendererVersions, ['2.0']);
  assert.ok(fs.existsSync(path.join(outDir, 'assets', 'v2', 'marker.txt')));
  assert.ok(!fs.existsSync(path.join(outDir, 'assets', 'v1')));

  // An explicit renderer option overrides every lesson.
  writeLesson(sourceDir, 'b.md', makeLesson({id: 'beta'}));
  const override = await buildLessons({rootDir: root, sourceDir, outDir, renderer: '2.0'});
  assert.deepEqual(override.rendererVersions, ['2.0']);
  assert.deepEqual(override.manifest.lessons.map(lesson => lesson.rendererVersion), ['2.0', '2.0']);
  assert.ok(!fs.existsSync(path.join(outDir, 'assets', 'v1')));
});

test('CLI builds an explicit source directory and renderer override', async (t) => {
  const outDir = path.join(tempDir(t), 'dist');
  let output = '';
  const report = await runCli(['--source-dir', examplesDir, '--out-dir', outDir, '--renderer', '1.0'], {
    stdout: text => { output += `${text}\n`; }
  });
  assert.equal(report.rendererVersions[0], '1.0');
  assert.equal(report.manifest.lessons[0].rendererVersion, '1.0');
  assert.ok(fs.existsSync(path.join(outDir, 'vector-operations.html')));
  assert.match(output, /ok .*vector-operations\.html/);
  assert.match(output, /manifest .*\(1 lesson, \d+ files\)/);
});

test('validates every lesson before writing and rejects bad renderer selections', async (t) => {
  const root = tempDir(t);
  const sourceDir = path.join(root, 'source');
  const outDir = path.join(root, 'dist');
  fs.mkdirSync(outDir, {recursive: true});
  fs.writeFileSync(path.join(outDir, 'sentinel.txt'), 'keep me', 'utf8');

  writeLesson(sourceDir, 'good.md', makeLesson({id: 'good', renderer: '"1.0"'}));
  writeLesson(sourceDir, 'unquoted.md', makeLesson({id: 'unquoted', renderer: '1.0'}));
  await assert.rejects(
    () => buildLessons({rootDir: repoRoot, sourceDir, outDir}),
    /unquoted\.md: frontmatter renderer must be a quoted string/
  );
  assert.equal(fs.readFileSync(path.join(outDir, 'sentinel.txt'), 'utf8'), 'keep me');
  assert.ok(!fs.existsSync(path.join(outDir, 'good.html')));

  fs.rmSync(sourceDir, {recursive: true, force: true});
  writeLesson(sourceDir, 'unknown.md', makeLesson({id: 'unknown', renderer: '"9.9"'}));
  await assert.rejects(
    () => buildLessons({rootDir: repoRoot, sourceDir, outDir}),
    /unknown\.md: frontmatter renderer "9\.9" is not in renderers\/registry\.json \(available: 1\.0, 1\.1, 1\.2\)/
  );
  await assert.rejects(
    () => buildLessons({rootDir: repoRoot, sourceDir, outDir, renderer: '9.9'}),
    /--renderer "9\.9" is not in renderers\/registry\.json/
  );

  fs.rmSync(sourceDir, {recursive: true, force: true});
  writeLesson(sourceDir, 'a.md', makeLesson({id: 'same', renderer: '"1.0"'}));
  writeLesson(sourceDir, 'b.md', makeLesson({id: 'same', renderer: '"1.0"'}));
  await assert.rejects(
    () => buildLessons({rootDir: repoRoot, sourceDir, outDir}),
    /b\.md: duplicate lesson id: same/
  );
  assert.equal(fs.readFileSync(path.join(outDir, 'sentinel.txt'), 'utf8'), 'keep me');

  const emptyDir = path.join(root, 'empty');
  fs.mkdirSync(emptyDir);
  await assert.rejects(
    () => buildLessons({rootDir: repoRoot, sourceDir: emptyDir, outDir}),
    /No Markdown lessons found/
  );
  assert.equal(fs.readFileSync(path.join(outDir, 'sentinel.txt'), 'utf8'), 'keep me');
});

test('writes flat release copies and immutable URLs when --release-base is set', async (t) => {
  const outDir = path.join(tempDir(t), 'dist');
  const base = 'https://example.test/releases/download/lessons-v9';
  const report = await buildLessons({
    sourceDir: examplesDir,
    outDir,
    release: 'lessons-v9',
    releaseBase: `${base}/`
  });
  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
  assert.ok(report.manifest.files.length > 10);
  for (const file of manifest.files) {
    assert.ok(file.url.startsWith(`${base}/`), `${file.path} has release URL`);
    const flat = file.path.replace(/[^A-Za-z0-9._-]/g, '__');
    assert.equal(file.url, `${base}/${encodeURIComponent(flat)}`);
    const releaseFile = path.join(outDir, 'release', flat);
    assert.ok(fs.existsSync(releaseFile), `release file ${flat} exists`);
    assert.equal(fs.readFileSync(releaseFile).length, file.size);
  }
  assert.ok(fs.existsSync(path.join(outDir, 'release', 'manifest.json')) === false);
  assert.ok(fs.existsSync(path.join(outDir, 'assets', 'v1', 'core.css')));
});

test('rejects unsafe output directories and unknown CLI options', async () => {
  await assert.rejects(() => runCli(['--bogus'], {stdout: () => {}}), /unknown option: --bogus/);
  await assert.rejects(() => runCli(['--out-dir'], {stdout: () => {}}), /--out-dir needs a value/);
  await assert.rejects(() => runCli(['--out-dir', '.'], {stdout: () => {}}), /--out-dir must not be the source directory/);
  await assert.rejects(() => runCli(['--out-dir', repoRoot], {stdout: () => {}}), /--out-dir/);
  await assert.rejects(
    () => buildLessons({sourceDir: examplesDir, outDir: examplesDir}),
    /--out-dir must not be the source directory/
  );
  const help = parseArgs(['--help']);
  assert.equal(help.help, true);
  let printed = '';
  const result = await runCli(['--help'], {stdout: text => { printed += text; }});
  assert.equal(result, null);
  assert.match(printed, /^Usage: node bin\/build\.mjs/);
  assert.match(printed, /--renderer <version>/);
});
