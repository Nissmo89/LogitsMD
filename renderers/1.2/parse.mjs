// .md -> Lesson IR (plain JSON). The IR is the contract; renderers only see this.
import {unified} from 'unified';
import remarkParse from 'remark-parse';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMath from 'remark-math';
import remarkDirective from 'remark-directive';
import remarkRehype from 'remark-rehype';
import katex from 'katex';
import rehypeStringify from 'rehype-stringify';
import YAML from 'yaml';
import {components} from './components.mjs';
import {readAttrs, string, number} from './attrs.mjs';

const md = unified().use(remarkParse).use(remarkFrontmatter).use(remarkMath).use(remarkDirective);
const toHtml = unified().use(remarkRehype).use(rehypeStringify);
function check(n) {
  if (['link', 'image', 'definition'].includes(n.type) && !/^https?:/i.test(n.url)) throw new LessonError(n, `only http(s) URLs: ${n.url}`);
  // TeX is stored as source and typeset in the browser, so reject bad TeX here
  if (n.type === 'math' || n.type === 'inlineMath') {
    try { katex.renderToString(n.value, {throwOnError: true}); }
    catch (e) { throw new LessonError(n, `bad TeX: ${e.message}`); }
  }
  n.children?.forEach(check);
  return n;
}
const html = nodes => toHtml.stringify(toHtml.runSync({type: 'root', children: structuredClone(nodes)}));
const inline = s => html(check(md.parse(s)).children).replace(/^<p>|<\/p>$/g, '');

const ORDER = ['concept', 'playground', 'example', 'practice', 'further'];
const REQUIRED = ['concept', 'example', 'practice'];
const KG_KEYS = ['params', 'calcs', 'layout', 'colors', 'aspectRatio'];

export class LessonError extends Error {
  constructor(node, msg) { super(`line ${node?.position?.start.line ?? '?'}: ${msg}`); }
}
const fail = (n, m) => { throw new LessonError(n, m); };

// KGJS falls back to eval() on expressions it cannot parse, so agent input is allow-listed.
function checkExpr(node, v, path) {
  if (Array.isArray(v)) return v.forEach((x, i) => checkExpr(node, x, `${path}[${i}]`));
  if (v && typeof v === 'object') return Object.entries(v).forEach(([k, x]) => checkExpr(node, x, `${path}.${k}`));
  if (typeof v === 'string' && (/<[a-z\/!]/i.test(v) || !/^[\w\s.+\-*/^(),?:<>=!]*$/.test(v) || /\b(window|document|eval|Function|constructor|fetch|globalThis|import)\b|__/.test(v)))
    fail(node, `unsafe expression at ${path}: ${v}`);
}

function kgBlock(node) {
  let def;
  try { def = YAML.parse(node.value); } catch (e) { fail(node, `bad YAML: ${e.message}`); }
  const bad = Object.keys(def).filter(k => !KG_KEYS.includes(k));
  if (bad.length) fail(node, `kg key not allowed: ${bad}`);
  checkExpr(node, def, 'kg');
  return def;
}

// ::animate{param="t" from="0" to="1" duration="2"} moves one kg param. Steps play in order.
const ANIMATE = {param: string(), from: number(), to: number(), duration: number({default: 2})};
function animateStep(node, kg) {
  let step;
  try { step = readAttrs(ANIMATE, node.attributes); }
  catch (e) { fail(node, `::animate: ${e.message}`); }
  const param = (kg?.params ?? []).find(p => p.name === step.param) ?? fail(node, `::animate: "${step.param}" is not a kg param`);
  const min = param.min ?? 0, max = param.max ?? 10;   // KGJS defaults
  for (const k of ['from', 'to'])
    if (step[k] < min || step[k] > max) fail(node, `::animate: ${k}=${step[k]} is outside ${param.name}'s range ${min} to ${max}`);
  if (!(step.duration > 0 && step.duration <= 60)) fail(node, '::animate: duration must be above 0 and at most 60 seconds');
  return step;
}
const RUNTIME_DIRECTIVES = ['readout', 'animate'];   // not components

const block = {
  concept: n => ({html: html(n.children)}),
  example: n => ({title: inline(n.attributes.title || 'Worked example'), html: html(n.children)}),
  playground(n) {
    let kg, readouts = [];
    const steps = [];
    const prose = n.children.filter(c => {
      if (c.type === 'code' && c.lang === 'kg') { kg = kgBlock(c); return false; }
      if (c.type === 'leafDirective' && c.name === 'animate') { steps.push(c); return false; }
      if (c.type === 'leafDirective' && c.name === 'readout') {
        const a = c.attributes;
        readouts.push({label: a.label, value: a.value, digits: +(a.digits ?? 2)}); return false;
      }
      return true;
    });
    const widget = n.children.some(c => c.type === 'leafDirective' && !RUNTIME_DIRECTIVES.includes(c.name));
    if (!kg && !widget) fail(n, 'playground needs a ```kg block or a component such as ::matmul');
    for (const r of readouts) if (!(r.value in (kg?.calcs || {}))) fail(n, `readout "${r.value}" is not in calcs`);
    const animate = steps.map(node => animateStep(node, kg));
    return {html: html(prose), ...(kg && {kg}), readouts, ...(animate.length && {animate})};
  },
  practice(n) {
    const {type, answer, tolerance, id} = n.attributes;
    let hint = '', choices;
    const prompt = n.children.filter(c => {
      if (c.type === 'containerDirective' && c.name === 'hint') { hint = html(c.children); return false; }
      if (c.type === 'list' && c.children.some(li => li.checked != null || /^\[[ x]\]/.test(li.children[0]?.children?.[0]?.value))) {
        choices = c.children.map(li => {
          const p = structuredClone(li.children[0]);
          const m = /^\[([ x])\]\s*/.exec(p.children[0].value || '');
          if (!m) fail(li, 'choice must start with [ ] or [x]');
          p.children[0].value = p.children[0].value.slice(m[0].length);
          return {html: html(p.children), correct: m[1] === 'x'};
        });
        return false;
      }
      return true;
    });
    let out;
    if (type === 'choice') {
      if (!choices || choices.filter(c => c.correct).length !== 1) fail(n, 'choice needs exactly one [x]');
      out = {type, html: html(prompt), hint, choices};
    } else if (type === 'numeric') {
      if (!Number.isFinite(+answer)) fail(n, 'numeric needs answer=<number>');
      out = {type, html: html(prompt), hint, answer: +answer, tolerance: +(tolerance ?? 1e-6)};
    } else {
      fail(n, `unknown practice type: ${type}`);
    }
    if (id != null && String(id).trim() !== '') {
      const pid = String(id).trim();
      if (!/^[\w-]+$/.test(pid)) fail(n, `practice id may use letters, digits, _ and - only: ${pid}`);
      out.id = pid;
    }
    return out;
  },
  further(n) {
    const items = n.children.find(c => c.type === 'list')?.children ?? fail(n, 'further needs a list');
    return {links: items.map(li => {
      const [a, ...rest] = li.children[0].children;
      if (a.type !== 'link' || !/^https?:/.test(a.url)) fail(li, 'item must start with an http(s) link');
      return {url: a.url, title: a.children.map(c => c.value).join(''), note: rest.map(c => c.value ?? '').join('').trim()};
    })};
  }
};

// Any other ::name{...} is a component. Its node becomes an empty <div data-component="i">
// that the runtime fills, and its validated props go into the IR.
function useComponents(tree) {
  const used = [];
  const walk = n => {
    if (n.type === 'leafDirective' && !RUNTIME_DIRECTIVES.includes(n.name)) {
      const component = components.get(n.name) ?? fail(n, `unknown component ::${n.name} (available: ${[...components.keys()].join(', ')})`);
      let props;
      try { props = component.props(readAttrs(component.attrs, n.attributes)); }
      catch (e) { fail(n, `::${n.name}: ${e.message}`); }
      n.data = {hName: 'div', hProperties: {'data-component': String(used.length)}};
      n.children = [];
      used.push({name: n.name, props});
    }
    n.children?.forEach(walk);
  };
  walk(tree);
  return used;
}

export function parseLesson(source) {
  const tree = md.parse(source);
  check(tree);
  const fm = tree.children.find(n => n.type === 'yaml') ?? fail(tree, 'missing frontmatter');
  const meta = YAML.parse(fm.value);
  for (const k of ['id', 'title', 'difficulty']) if (!meta[k]) fail(fm, `frontmatter needs ${k}`);
  const used = useComponents(tree);
  const misplaced = (n, parent) => {
    if (n.type === 'leafDirective' && n.name === 'animate' && parent?.name !== 'playground') fail(n, '::animate goes directly inside :::playground');
    n.children?.forEach(c => misplaced(c, n));
  };
  misplaced(tree);
  let last = 0;
  const practiceIds = new Set();
  const blocks = tree.children.filter(n => n !== fm).map((n, blockIndex) => {
    if (n.type !== 'containerDirective' || !ORDER.includes(n.name)) fail(n, `top level allows only :::${ORDER.join(', :::')}`);
    const i = ORDER.indexOf(n.name);
    if (i < last) fail(n, `:::${n.name} is out of order`);
    last = i;
    const out = {kind: n.name, ...block[n.name](n)};
    if (out.kind === 'practice') {
      out.id = out.id || `practice-${blockIndex}`;
      if (practiceIds.has(out.id)) fail(n, `duplicate practice id: ${out.id}`);
      practiceIds.add(out.id);
    }
    return out;
  });
  for (const k of REQUIRED) if (!blocks.some(b => b.kind === k)) fail(tree, `missing :::${k}`);
  return {version: 1, meta, blocks, components: used};
}
