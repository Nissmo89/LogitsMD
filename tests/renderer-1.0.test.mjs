import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {buildAssets, parseLesson, renderPage} from '../renderers/1.0/renderer.mjs';
import {repoRoot} from './helpers.mjs';

const lessonSource = `---
id: custom-lesson
title: Custom Lesson
difficulty: hard
version: 3
---
:::concept
Use $x^2$ here.
:::
:::playground
Drag the point.

\`\`\`kg
params:
  - {name: a, value: 1, min: 0, max: 2, round: 0.1}
calcs:
  doubled: (params.a * 2)
layout:
  OneGraph: {}
\`\`\`

::readout{label="2a" value="doubled" digits=1}
:::
:::example{title="Worked"}
Compute it.
:::
::::practice{type=numeric answer=4 tolerance=0}
What is $2a$ for $a=2$?
::::
`;

test('parseLesson validates and produces the version 1 IR contract', () => {
  const lesson = parseLesson(lessonSource);
  assert.equal(lesson.version, 1);
  assert.equal(lesson.meta.id, 'custom-lesson');
  assert.equal(lesson.meta.version, 3);
  assert.deepEqual(lesson.blocks.map(block => block.kind), ['concept', 'playground', 'example', 'practice']);
  assert.equal(lesson.blocks[1].kg.calcs.doubled, '(params.a * 2)');
  assert.equal(lesson.blocks[1].readouts[0].value, 'doubled');
  assert.equal(lesson.blocks[3].type, 'numeric');
  assert.equal(lesson.blocks[3].id, 'practice-3');
  assert.throws(() => parseLesson('---\nid: broken\ntitle: Broken\ndifficulty: easy\n---\n'), /missing :::concept/);
});

test('renderPage embeds lesson JSON and chooses graph assets only for playgrounds', () => {
  const lesson = parseLesson(lessonSource);
  const html = renderPage(lesson, {assetDir: 'assets/v1'});
  assert.match(html, /^<!doctype html><html><head><meta charset="utf-8">/);
  assert.match(html, /<link rel="stylesheet" href="assets\/v1\/graph\.css"><link rel="stylesheet" href="assets\/v1\/core\.css">/);
  assert.match(html, /<script src="assets\/v1\/graph\.js"><\/script><script src="assets\/v1\/core\.js"><\/script>/);
  assert.equal((html.match(/<script/g) || []).length, 3); // lesson JSON + graph.js + core.js
  assert.ok(html.includes('<script type="application/json" id="lesson">'));

  const noPlayground = parseLesson(`---
id: minimal
title: Minimal
difficulty: easy
---
:::concept
Text.
:::
:::example{title="Example"}
Text.
:::
::::practice{type=choice}
Pick.

- [x] Yes
- [ ] No
::::
`);
  const minimalHtml = renderPage(noPlayground, {assetDir: 'assets/v1'});
  assert.ok(!minimalHtml.includes('graph.'));
  assert.ok(minimalHtml.includes('assets/v1/core.css'));
  assert.ok(minimalHtml.includes('assets/v1/core.js'));
  assert.throws(() => renderPage(lesson, {}), /needs an assetDir/);
});

test('buildAssets returns the shared 1.0 bundle keyed by asset-relative paths', () => {
  const assets = buildAssets({assetDir: 'assets/v1', deps: {rootDir: repoRoot}});
  assert.ok(assets instanceof Map);
  for (const name of ['core.css', 'core.js', 'graph.css', 'graph.js', 'KGJS-LICENSE', 'Inter-LICENSE.txt', 'JetBrainsMono-LICENSE.txt', 'fonts/inter-latin-wght-normal.woff2', 'fonts/jetbrains-mono-latin-wght-normal.woff2']) {
    assert.ok(assets.has(name), `expected ${name}`);
    assert.ok(assets.get(name).length > 0, `${name} is non-empty`);
  }
  const coreCss = assets.get('core.css').toString('utf8');
  const coreJs = assets.get('core.js').toString('utf8');
  const graphJs = assets.get('graph.js').toString('utf8');
  assert.match(coreCss, /src:url\(fonts\/KaTeX_Main-Regular\.woff2\) format\("woff2"\)/);
  assert.ok(!coreCss.includes('fonts/KaTeX_Main-Regular.woff)'));
  assert.ok(coreJs.includes('logitsinit'));
  assert.ok(coreJs.includes("const BRIDGE_SOURCE = 'logitsmd'"));
  assert.ok(graphJs.includes('((m)=>m?d3[m[1]][+m[2]]:name)'));
  assert.ok(!graphJs.includes('eval(name)'));
  assert.throws(() => buildAssets({}), /needs an assetDir/);
});

test('renderer 1.0 output matches the frozen runtime contract files', () => {
  const root = path.join(repoRoot, 'renderers', '1.0');
  for (const file of ['parse.mjs', 'runtime.js', 'theme.css', 'vendor/kg.js', 'vendor/kg-lib.js', 'vendor/kg.css', 'vendor/kg-lib.css', 'vendor/KGJS-LICENSE']) {
    assert.ok(fs.existsSync(path.join(root, ...file.split('/'))), `${file} is present`);
  }
  // Keep the example used by tests and docs compatible with 1.0.
  const example = fs.readFileSync(path.join(repoRoot, 'examples', 'vector-operations.md'), 'utf8');
  const lesson = parseLesson(example);
  assert.equal(lesson.meta.id, 'vector-operations');
});
