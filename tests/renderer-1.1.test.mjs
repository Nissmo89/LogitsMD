import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {parseLesson, renderPage, buildAssets} from '../renderers/1.1/renderer.mjs';
import {components, componentsDir} from '../renderers/1.1/components.mjs';

const lesson = body => `---
id: m
title: M
difficulty: easy
---

:::concept
x
:::

:::playground
${body}
:::

:::example
y
:::

::::practice{type=numeric answer=1}
z
::::
`;

// runs for every folder in components/, so a new component is covered without a new test
for (const [name, component] of components) {
  test(`component ${name}: example builds, client registers, CSS is scoped`, () => {
    const ir = parseLesson(lesson(component.example));
    assert.equal(ir.components[0].name, name);
    assert.match(ir.blocks[1].html, /data-component="0"/);

    const page = renderPage(ir, {assetDir: 'assets/v1.1'});
    assert.ok(page.includes(`components/${name}.js`) && page.includes(`components/${name}.css`));
    assert.ok(!page.includes('graph.js'));

    const assets = buildAssets({assetDir: 'assets/v1.1'});
    const window = {};
    vm.runInNewContext(String(assets.get(`components/${name}.js`)), {window});
    assert.equal(typeof window.LogitsComponents[name], 'function');

    const css = fs.readFileSync(path.join(componentsDir, name, 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, selector] of css.matchAll(/([^{}]+)\{/g)) {
      if (selector.trim().startsWith('@')) continue;
      for (const part of selector.split(','))
        assert.match(part.trim(), new RegExp(`(^|\\s|button)\\.${name}(?![a-z0-9])`), `unscoped selector: ${part}`);
    }
  });
}

test('matmul computes the product', () => {
  const ir = parseLesson(lesson(components.get('matmul').example));
  assert.deepEqual(ir.components[0].props.c, [[4, 2], [1, -1]]);
});

test('bad component input fails with a line number', () => {
  assert.throws(() => parseLesson(lesson('::matmul{a="1 2" b="1 2"}')), /line \d+: ::matmul: shapes/);
  assert.throws(() => parseLesson(lesson('::matmul{a="1 x" b="1; 2"}')), /not a number/);
  assert.throws(() => parseLesson(lesson('::dot{a="1" b="2" c="3"}')), /unknown attribute "c"/);
  assert.throws(() => parseLesson(lesson('::nope')), /unknown component ::nope \(available: dot, matmul\)/);
});
