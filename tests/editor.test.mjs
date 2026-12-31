import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {EDITOR_HELP, parseEditorArgs, renderLesson, startEditorServer, validateLesson} from '../src/editor.mjs';
import {makeLesson, repoRoot, tempDir, writeFakeRenderer, writeRegistry} from './helpers.mjs';

const exampleSource = fs.readFileSync(path.join(repoRoot, 'examples', 'vector-operations.md'), 'utf8');

const minimalSource = `---
id: a
title: A
difficulty: easy
---
:::concept
x
:::
:::example
y
:::
::::practice{type=choice}
p
- [x] a
- [ ] b
::::
`;

function readLessonJson(html) {
  const match = /<script type="application\/json" id="lesson">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match, 'lesson JSON script is present');
  return JSON.parse(match[1]);
}

function postJson(url, payload) {
  return fetch(url, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: typeof payload === 'string' ? payload : JSON.stringify(payload)
  });
}

test('validateLesson accepts the example and reports a lesson summary', async () => {
  const result = await validateLesson(exampleSource);
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.summary.id, 'vector-operations');
  assert.equal(result.summary.title, 'Vector Operations');
  assert.equal(result.summary.rendererVersion, '1.0');
  assert.equal(result.summary.version, 1);
  assert.deepEqual(result.summary.blocks, ['concept', 'playground', 'example', 'practice', 'practice', 'practice', 'further']);
  assert.equal(result.summary.practices, 3);

  const versioned = await validateLesson(makeLesson({id: 'versioned', version: 4}));
  assert.equal(versioned.ok, true);
  assert.equal(versioned.summary.version, 4);
});

test('validateLesson rejects invalid lessons and renderLesson never renders them', async () => {
  const badTex = `---
id: sample
title: Sample
difficulty: easy
---

:::concept
Broken $\\frac{1}{$ here.
:::

:::example{title="Example"}
Text.
:::

::::practice{type=choice}
Pick.

- [x] Yes
- [ ] No
::::
`;
  const cases = [
    ['missing frontmatter', 'no frontmatter here', /missing frontmatter/],
    ['unquoted renderer', makeLesson({id: 'x', renderer: '1.0'}), /frontmatter renderer must be a quoted string/],
    ['unknown renderer', makeLesson({id: 'x', renderer: '"9.9"'}), /frontmatter renderer "9\.9" is not in renderers\/registry\.json \(available: 1\.0, 1\.1, 1\.2\)/],
    ['bad id', makeLesson({id: 'bad id'}), /id may use letters, digits, _ and - only/],
    ['missing required block', '---\nid: broken\ntitle: Broken\ndifficulty: easy\n---\n\n:::concept\nText\n:::\n', /missing :::example/],
    ['bad TeX', badTex, /bad TeX/],
    ['choice without one correct answer', makeLesson({id: 'choice'}).replace('- [x] Correct', '- [ ] Correct'), /choice needs exactly one \[x\]/],
    ['non-http link', makeLesson({id: 'link'}).replace('Explain the idea.', '[link](ftp://example.com)'), /only http\(s\) URLs: ftp:\/\/example\.com/],
    ['unsafe kg expression', `${minimalSource.replace(':::example', ':::playground\n```kg\nparams:\n  - {name: x, value: 1}\ncalcs:\n  bad: window.alert(1)\nlayout:\n  OneGraph: {}\n```\n:::\n:::example')}`, /unsafe expression at kg\.calcs\.bad/],
    ['unknown readout', minimalSource.replace(':::example', ':::playground\n```kg\nparams: []\ncalcs:\n  a: 1\nlayout:\n  OneGraph: {}\n```\n\n::readout{label="b" value="missing"}\n:::\n:::example'), /readout "missing" is not in calcs/],
    ['duplicate practice id', `${minimalSource.replace('::::practice{type=choice}', '::::practice{type=choice id=dup}')}::::practice{type=choice id=dup}\nq\n- [x] c\n- [ ] d\n::::\n`, /duplicate practice id: dup/]
  ];

  for (const [name, source, pattern] of cases) {
    const tested = await validateLesson(source);
    assert.equal(tested.ok, false, `${name}: validateLesson should fail`);
    assert.ok(tested.errors.length >= 1, `${name}: should report an error`);
    assert.match(tested.errors[0].message, pattern, `${name}: message`);
    assert.equal(tested.summary, undefined, `${name}: failed test has no summary`);

    const run = await renderLesson(source);
    assert.equal(run.ok, false, `${name}: renderLesson should refuse to run`);
    assert.equal(run.html, undefined, `${name}: no HTML is produced when tests fail`);
    assert.match(run.errors[0].message, pattern, `${name}: run reports the same error`);
  }

  const lineError = await validateLesson(badTex);
  assert.equal(lineError.ok, false);
  assert.equal(typeof lineError.errors[0].line, 'number');
  assert.ok(lineError.errors[0].line > 0);
});

test('renderLesson injects the normalized version and renders the project page', async () => {
  const result = await renderLesson(makeLesson({id: 'versioned', version: 3}));
  assert.equal(result.ok, true);
  assert.equal(result.summary.version, 3);
  assert.match(result.html, /href="assets\/v1\/core\.css"/);
  assert.match(result.html, /src="assets\/v1\/core\.js"/);
  assert.ok(!result.html.includes('graph.'), 'no KGJS assets without a playground');
  const lesson = readLessonJson(result.html);
  assert.equal(lesson.meta.id, 'versioned');
  assert.equal(lesson.meta.version, 3);

  const example = await renderLesson(exampleSource);
  assert.equal(example.ok, true);
  assert.match(example.html, /href="assets\/v1\/graph\.css"/);
  assert.match(example.html, /src="assets\/v1\/graph\.js"/);
  assert.equal(readLessonJson(example.html).meta.version, 1);
});

test('validateLesson selects renderer from frontmatter, registry default, and override', async (t) => {
  const root = tempDir(t);
  writeFakeRenderer(root, '1.0', 'assets/v1');
  writeFakeRenderer(root, '2.0', 'assets/v2');
  writeRegistry(root, [
    {version: '1.0', directory: '1.0', assetDir: 'assets/v1'},
    {version: '2.0', directory: '2.0', assetDir: 'assets/v2'}
  ], '2.0');

  const byDefault = await validateLesson(makeLesson({id: 'defaulted'}), {rootDir: root});
  assert.equal(byDefault.ok, true);
  assert.equal(byDefault.summary.rendererVersion, '2.0');

  const pinned = makeLesson({id: 'pinned', renderer: '"1.0"'});
  assert.equal((await validateLesson(pinned, {rootDir: root})).summary.rendererVersion, '1.0');
  assert.equal((await validateLesson(pinned, {rootDir: root, renderer: '2.0'})).summary.rendererVersion, '2.0');

  const missing = await validateLesson(pinned, {rootDir: root, renderer: '9.9'});
  assert.equal(missing.ok, false);
  assert.match(missing.errors[0].message, /--renderer "9\.9" is not in renderers\/registry\.json \(available: 1\.0, 2\.0\)/);
});

test('the editor HTTP server serves the UI, tests, and gated previews', async (t) => {
  const editor = await startEditorServer({port: 0});
  t.after(() => new Promise(resolve => editor.server.close(resolve)));
  const base = editor.url;

  await t.test('serves the two-panel editor page and its assets', async () => {
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    const html = await page.text();
    assert.match(html, /class="panel editor-panel"/);
    assert.match(html, /class="panel preview-panel"/);
    assert.match(html, /id="source"/);
    assert.match(html, /id="preview-frame"/);
    assert.match(html, /id="test-btn"/);
    assert.match(html, /id="run-btn"[^>]*disabled/);
    assert.match(html, /href="\/editor\.css"/);
    assert.match(html, /src="\/editor\.js"/);

    const css = await fetch(`${base}/editor.css`);
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type'), /text\/css/);
    assert.match(await css.text(), /grid-template-columns/);

    const js = await fetch(`${base}/editor.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /javascript/);
    const script = await js.text();
    assert.ok(script.includes('/api/test'));
    assert.ok(script.includes('/api/run'));
  });

  await t.test('reports registry metadata and the example lesson', async () => {
    const response = await fetch(`${base}/api/meta`);
    assert.equal(response.status, 200);
    const meta = await response.json();
    assert.equal(meta.default, '1.0');
    assert.ok(meta.renderers.some(entry => entry.version === '1.0' && entry.assetDir === 'assets/v1'));
    assert.equal(meta.example.filename, 'vector-operations.md');
    assert.ok(meta.example.source.includes(':::concept'));
  });

  await t.test('POST /api/test validates without rendering', async () => {
    const passed = await postJson(`${base}/api/test`, {source: exampleSource});
    assert.equal(passed.status, 200);
    const passedBody = await passed.json();
    assert.equal(passedBody.ok, true);
    assert.deepEqual(passedBody.errors, []);
    assert.equal(passedBody.summary.id, 'vector-operations');
    assert.equal(passedBody.html, undefined);

    const failed = await postJson(`${base}/api/test`, {source: '---\nid: broken\ntitle: Broken\ndifficulty: easy\n---\n'});
    assert.equal(failed.status, 200);
    const failedBody = await failed.json();
    assert.equal(failedBody.ok, false);
    assert.match(failedBody.errors[0].message, /missing :::concept/);
  });

  await t.test('POST /api/run tests first and rejects invalid lessons with no preview', async () => {
    const rejected = await postJson(`${base}/api/run`, {source: '---\nid: broken\ntitle: Broken\ndifficulty: easy\n---\n'});
    assert.equal(rejected.status, 422);
    const body = await rejected.json();
    assert.equal(body.ok, false);
    assert.equal(body.previewUrl, undefined);
    assert.match(body.errors[0].message, /missing :::concept/);
  });

  await t.test('POST /api/run renders a valid lesson whose preview and assets load', async () => {
    const response = await postJson(`${base}/api/run`, {source: exampleSource});
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.summary.id, 'vector-operations');
    assert.match(body.previewUrl, /^\/preview\?token=/);

    const preview = await fetch(`${base}${body.previewUrl}`);
    assert.equal(preview.status, 200);
    assert.match(preview.headers.get('content-type'), /text\/html/);
    const html = await preview.text();
    // Relative asset links resolve from /preview to /assets/... in the iframe.
    assert.match(html, /href="assets\/v1\/graph\.css"/);
    assert.match(html, /href="assets\/v1\/core\.css"/);
    assert.match(html, /src="assets\/v1\/core\.js"/);
    assert.equal(readLessonJson(html).meta.id, 'vector-operations');

    const coreCss = await fetch(`${base}/assets/v1/core.css`);
    assert.equal(coreCss.status, 200);
    assert.match(coreCss.headers.get('content-type'), /text\/css/);
    const cssText = await coreCss.text();
    assert.ok(cssText.includes('.katex'));
    assert.ok(cssText.includes('--font-sans'));

    const coreJs = await fetch(`${base}/assets/v1/core.js`);
    assert.equal(coreJs.status, 200);
    assert.match(coreJs.headers.get('content-type'), /javascript/);
    assert.ok((await coreJs.text()).includes('logitsinit'));

    const font = await fetch(`${base}/assets/v1/fonts/inter-latin-wght-normal.woff2`);
    assert.equal(font.status, 200);
    assert.equal(font.headers.get('content-type'), 'font/woff2');
    assert.ok((await font.arrayBuffer()).byteLength > 1000);
  });

  await t.test('rejects unknown previews, assets, routes, and methods', async () => {
    assert.equal((await fetch(`${base}/preview`)).status, 404);
    assert.equal((await fetch(`${base}/preview?token=missing`)).status, 404);
    assert.equal((await fetch(`${base}/assets/v1/nope.txt`)).status, 404);
    assert.equal((await fetch(`${base}/assets/v1/%2e%2e/%2e%2e/package.json`)).status, 404);
    assert.equal((await fetch(`${base}/no-such-route`)).status, 404);

    const wrongMethod = await fetch(`${base}/api/test`);
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.get('allow'), 'POST');
    assert.equal((await postJson(`${base}/api/meta`, {source: 'x'})).status, 405);

    const badJson = await postJson(`${base}/api/test`, '{not json');
    assert.equal(badJson.status, 400);
    assert.match((await badJson.json()).errors[0].message, /valid JSON/);

    const wrongShape = await postJson(`${base}/api/test`, {source: 42});
    assert.equal(wrongShape.status, 400);
    assert.match((await wrongShape.json()).errors[0].message, /\{"source": "<markdown>"\}/);
  });

  await t.test('rejects an unknown renderer override', async () => {
    await assert.rejects(
      () => startEditorServer({port: 0, renderer: '9.9'}),
      /--renderer "9\.9" is not in renderers\/registry\.json \(available: 1\.0, 1\.1, 1\.2\)/
    );
  });
});

test('the editor server enforces body limits and keeps a bounded preview cache', async (t) => {
  const editor = await startEditorServer({port: 0, maxBodyBytes: 512, maxPreviews: 1});
  t.after(() => new Promise(resolve => editor.server.close(resolve)));
  const base = editor.url;

  const tooLarge = await postJson(`${base}/api/test`, {source: 'x'.repeat(600)});
  assert.equal(tooLarge.status, 413);
  assert.equal((await tooLarge.json()).ok, false);

  const first = await (await postJson(`${base}/api/run`, {source: minimalSource})).json();
  assert.equal(first.ok, true);
  const second = await (await postJson(`${base}/api/run`, {source: minimalSource})).json();
  assert.equal(second.ok, true);
  assert.notEqual(first.previewUrl, second.previewUrl);

  assert.equal((await fetch(`${base}${first.previewUrl}`)).status, 404);
  assert.equal((await fetch(`${base}${second.previewUrl}`)).status, 200);
});

test('parseEditorArgs validates CLI options', () => {
  assert.deepEqual(parseEditorArgs([]), {port: 4173, host: '127.0.0.1', renderer: null, help: false});
  assert.deepEqual(parseEditorArgs(['--port', '0', '--host=0.0.0.0', '--renderer', '1.0']), {
    port: 0,
    host: '0.0.0.0',
    renderer: '1.0',
    help: false
  });
  assert.equal(parseEditorArgs(['--help']).help, true);
  assert.match(EDITOR_HELP, /^Usage: node bin\/editor\.mjs/);

  assert.throws(() => parseEditorArgs(['--bogus']), /unknown option: --bogus/);
  assert.throws(() => parseEditorArgs(['--port']), /--port needs a value/);
  assert.throws(() => parseEditorArgs(['--port', 'abc']), /--port must be an integer between 0 and 65535/);
  assert.throws(() => parseEditorArgs(['--port', '70000']), /--port must be an integer/);
  assert.throws(() => parseEditorArgs(['--port', '-1']), /--port must be an integer/);
  assert.throws(() => parseEditorArgs(['--host', '   ']), /--host needs a value/);
  assert.throws(() => parseEditorArgs(['--renderer']), /--renderer needs a value/);
});

test('the editor CLI prints help and reports bad options', () => {
  const bin = path.join(repoRoot, 'bin', 'editor.mjs');
  const help = spawnSync(process.execPath, [bin, '--help'], {encoding: 'utf8'});
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: node bin\/editor\.mjs/);
  assert.match(help.stdout, /--port <n>/);

  const bad = spawnSync(process.execPath, [bin, '--port', 'nope'], {encoding: 'utf8'});
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /--port must be an integer/);
});
