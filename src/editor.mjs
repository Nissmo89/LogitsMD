// Local web editor for authoring Markdown lessons.
//
// The editor has two panels: a Markdown textarea and a preview of the rendered
// lesson. "Test" validates the Markdown with the project's renderer pipeline
// (the same checks the builder runs: frontmatter, renderer selection, parseLesson
// rules, lesson id). "Run" renders the preview with renderPage() and refuses to
// run unless the source passes those tests first.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {frontmatterRenderer} from './build.mjs';
import {loadRegistry, loadRenderer, repoRoot as defaultRoot} from './registry.mjs';

const EDITOR_DIR = path.join(import.meta.dirname, 'editor');
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_PREVIEWS = 20;
const DEFAULT_PORT = 4173;
const DEFAULT_HOST = '127.0.0.1';
const ID_RE = /^[\w-]+$/;

function positiveInt(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

function splitError(message) {
  const match = /^line (\d+):\s*([\s\S]*)$/.exec(message);
  if (match) return {line: Number(match[1]), message: match[2]};
  const withoutLine = /^line \?: ([\s\S]*)$/.exec(message);
  return {line: null, message: withoutLine ? withoutLine[1] : message};
}

function summarize(lesson, rendererVersion) {
  const blocks = lesson.blocks.map(block => block.kind);
  return {
    id: String(lesson.meta.id),
    title: String(lesson.meta.title ?? ''),
    difficulty: String(lesson.meta.difficulty ?? ''),
    rendererVersion,
    version: lesson.meta.version,
    blocks,
    practices: blocks.filter(kind => kind === 'practice').length
  };
}

// Runs the builder's validation pipeline for a single source string without
// writing anything. Returns the normalized IR on success so callers can render.
async function prepareLesson(source, {rootDir = defaultRoot, renderer: override = null} = {}) {
  const failed = message => ({ok: false, errors: [splitError(message)]});
  if (typeof source !== 'string') return failed('source must be a string');

  const root = path.resolve(rootDir ?? defaultRoot);
  let registry;
  try {
    registry = loadRegistry({rootDir: root});
  } catch (error) {
    return failed(error?.message ?? String(error));
  }
  const available = registry.renderers.map(item => item.version).join(', ');

  try {
    const fmRenderer = frontmatterRenderer(source);
    const requested = override ?? fmRenderer ?? registry.default;
    if (!registry.renderers.some(item => item.version === requested)) {
      const origin = override ? '--renderer' : (fmRenderer ? 'frontmatter renderer' : 'default renderer');
      return failed(`${origin} "${requested}" is not in renderers/registry.json (available: ${available})`);
    }
    const renderer = await loadRenderer(requested, {rootDir: root, registry});
    const lesson = renderer.parseLesson(source);
    if (!lesson || typeof lesson !== 'object' || !lesson.meta || !Array.isArray(lesson.blocks)) {
      return failed(`renderer ${requested} returned an invalid lesson`);
    }
    const id = String(lesson.meta.id ?? '');
    if (!ID_RE.test(id)) return failed(`id may use letters, digits, _ and - only: ${id}`);
    // Same normalization as the builder: the runtime metadata version drives
    // learner progress resets, so the preview must receive it too.
    lesson.meta.version = positiveInt(lesson.meta.version, 1);
    return {
      ok: true,
      errors: [],
      lesson,
      renderer,
      summary: summarize(lesson, requested)
    };
  } catch (error) {
    return failed(error?.message ?? String(error));
  }
}

// "Test": validate only.
export async function validateLesson(source, options = {}) {
  const result = await prepareLesson(source, options);
  return result.ok
    ? {ok: true, errors: [], summary: result.summary}
    : {ok: false, errors: result.errors};
}

// "Run": validate first, and only render the preview when validation passes.
export async function renderLesson(source, options = {}) {
  const result = await prepareLesson(source, options);
  if (!result.ok) return {ok: false, errors: result.errors};
  try {
    let html = result.renderer.renderPage(result.lesson, {assetDir: result.renderer.assetDir});
    if (typeof html !== 'string') throw new Error(`renderer ${result.summary.rendererVersion} renderPage() must return a string`);
    // Editor-only touch: lesson links open in a new tab instead of navigating
    // the preview iframe away from the rendered lesson. The built dist pages
    // come straight from renderPage() and are unaffected.
    html = html.replace('<head>', '<head><base target="_blank">');
    return {ok: true, errors: [], summary: result.summary, html, assetDir: result.renderer.assetDir};
  } catch (error) {
    return {ok: false, errors: [splitError(error?.message ?? String(error))]};
  }
}

function contentTypeFor(filePath) {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
  if (lower.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (lower.endsWith('.woff2')) return 'font/woff2';
  if (lower.endsWith('.html')) return 'text/html; charset=utf-8';
  return 'text/plain; charset=utf-8';
}

function send(res, status, body, headers = {}) {
  const buffer = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': buffer.length,
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  res.end(buffer);
}

function sendJson(res, status, payload, headers = {}) {
  send(res, status, `${JSON.stringify(payload)}\n`, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers
  });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = error => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    req.on('data', chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        fail(Object.assign(new Error(`request body is larger than ${limit} bytes`), {status: 413}));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', fail);
  });
}

function readJsonBody(req, res, limit) {
  return readBody(req, limit).then(raw => {
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      sendJson(res, 400, {ok: false, errors: [{line: null, message: 'request body must be valid JSON'}]});
      return null;
    }
    if (!body || typeof body !== 'object' || typeof body.source !== 'string') {
      sendJson(res, 400, {ok: false, errors: [{line: null, message: 'request body must be {"source": "<markdown>"}'}]});
      return null;
    }
    return body;
  }, error => {
    const status = error?.status ?? 400;
    sendJson(res, status, {ok: false, errors: [{line: null, message: error?.message ?? 'could not read request body'}]});
    return null;
  });
}

// Serves the editor UI, the test/run API, built renderer assets, and rendered
// preview pages. Assets for every registered renderer are built once at startup.
export async function createEditorServer({
  rootDir = defaultRoot,
  renderer: rendererOverride = null,
  maxBodyBytes = MAX_BODY_BYTES,
  maxPreviews = MAX_PREVIEWS
} = {}) {
  const root = path.resolve(rootDir);
  const registry = loadRegistry({rootDir: root});
  const override = rendererOverride == null ? null : String(rendererOverride).trim();
  if (rendererOverride != null) {
    if (!override) throw new Error('--renderer needs a value');
    const available = registry.renderers.map(item => item.version).join(', ');
    if (!registry.renderers.some(item => item.version === override)) {
      throw new Error(`--renderer "${override}" is not in renderers/registry.json (available: ${available})`);
    }
  }

  const assets = new Map();
  for (const entry of registry.renderers) {
    const renderer = await loadRenderer(entry.version, {rootDir: root, registry});
    let built;
    try {
      built = renderer.buildAssets({assetDir: renderer.assetDir, deps: {rootDir: root}});
    } catch (error) {
      throw new Error(`renderer ${entry.version} assets: ${error.message}`);
    }
    const entries = built instanceof Map ? [...built.entries()] : Object.entries(built ?? {});
    for (const [name, content] of entries) {
      const relative = String(name).replace(/\\/g, '/').replace(/^\/+/, '');
      const key = `${renderer.assetDir}/${relative}`;
      assets.set(key, {
        body: Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8'),
        type: contentTypeFor(relative)
      });
    }
  }

  const staticFiles = new Map();
  for (const [urlPath, file] of [['/', 'index.html'], ['/index.html', 'index.html'], ['/editor.css', 'editor.css'], ['/editor.js', 'editor.js']]) {
    staticFiles.set(urlPath, {
      body: fs.readFileSync(path.join(EDITOR_DIR, file)),
      type: file.endsWith('.html') ? 'text/html; charset=utf-8' : contentTypeFor(file)
    });
  }

  let example = {filename: '', source: ''};
  const examplePath = path.join(root, 'examples', 'vector-operations.md');
  if (fs.existsSync(examplePath)) {
    example = {filename: 'vector-operations.md', source: fs.readFileSync(examplePath, 'utf8')};
  }

  const previews = new Map();
  const rememberPreview = html => {
    const token = crypto.randomUUID();
    previews.set(token, html);
    while (previews.size > maxPreviews) {
      const oldest = previews.keys().next().value;
      previews.delete(oldest);
    }
    return token;
  };

  async function handle(req, res) {
    const method = (req.method || 'GET').toUpperCase();
    const url = new URL(req.url || '/', 'http://editor.local');
    const pathname = url.pathname;

    if (method === 'GET' && staticFiles.has(pathname)) {
      const entry = staticFiles.get(pathname);
      send(res, 200, entry.body, {'Content-Type': entry.type, 'Cache-Control': 'no-store'});
      return;
    }

    if (pathname === '/api/meta') {
      if (method !== 'GET') {
        sendJson(res, 405, {ok: false, errors: [{line: null, message: 'method not allowed'}]}, {Allow: 'GET'});
        return;
      }
      sendJson(res, 200, {
        default: registry.default,
        renderers: registry.renderers.map(entry => ({
          version: entry.version,
          assetDir: entry.assetDir,
          status: entry.status,
          description: entry.description
        })),
        example
      });
      return;
    }

    if (pathname === '/api/test' || pathname === '/api/run') {
      if (method !== 'POST') {
        sendJson(res, 405, {ok: false, errors: [{line: null, message: 'method not allowed'}]}, {Allow: 'POST'});
        return;
      }
      const body = await readJsonBody(req, res, maxBodyBytes);
      if (!body) return;
      const testOptions = {rootDir: root, renderer: override};

      if (pathname === '/api/test') {
        const result = await validateLesson(body.source, testOptions);
        sendJson(res, 200, result);
        return;
      }

      // Run always tests first: invalid lessons are rejected with 422 and no
      // preview is stored.
      const result = await renderLesson(body.source, testOptions);
      if (!result.ok) {
        sendJson(res, 422, {ok: false, errors: result.errors});
        return;
      }
      const token = rememberPreview(result.html);
      sendJson(res, 200, {
        ok: true,
        errors: [],
        summary: result.summary,
        previewUrl: `/preview?token=${encodeURIComponent(token)}`
      });
      return;
    }

    if (pathname === '/preview') {
      if (method !== 'GET') {
        send(res, 405, 'Method not allowed', {Allow: 'GET'});
        return;
      }
      const html = previews.get(url.searchParams.get('token') ?? '');
      if (html == null) {
        send(res, 404, 'Preview not found. Run the lesson again to render a fresh preview.', {'Cache-Control': 'no-store'});
        return;
      }
      // Served at /preview so the page's relative assets/v.../ URLs resolve to /assets/...
      send(res, 200, html, {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'});
      return;
    }

    if (pathname.startsWith('/assets/')) {
      if (method !== 'GET') {
        send(res, 405, 'Method not allowed', {Allow: 'GET'});
        return;
      }
      let key;
      try {
        key = decodeURIComponent(pathname.slice('/assets/'.length));
      } catch {
        key = null;
      }
      const asset = key != null ? assets.get(`assets/${key}`) : null;
      if (!asset) {
        send(res, 404, 'Asset not found', {'Cache-Control': 'no-store'});
        return;
      }
      send(res, 200, asset.body, {'Content-Type': asset.type, 'Cache-Control': 'no-cache'});
      return;
    }

    send(res, 404, 'Not found');
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch(error => {
      if (!res.headersSent) {
        sendJson(res, 500, {ok: false, errors: [{line: null, message: `editor server error: ${error?.message ?? error}`}]});
      } else {
        res.destroy();
      }
    });
  });
  server.editor = {rootDir: root, registry, assets};
  return server;
}

export async function startEditorServer({port = DEFAULT_PORT, host = DEFAULT_HOST, ...options} = {}) {
  const server = await createEditorServer(options);
  await new Promise((resolve, reject) => {
    const onError = error => reject(error);
    server.once('error', onError);
    server.listen(port, host, () => {
      server.off('error', onError);
      resolve();
    });
  });
  const address = server.address();
  const urlHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  const displayHost = urlHost.includes(':') ? `[${urlHost}]` : urlHost;
  return {server, host, port: address.port, url: `http://${displayHost}:${address.port}`};
}

export const EDITOR_HELP = `Usage: node bin/editor.mjs [options]

Options:
  --port <n>             Port to listen on (default: ${DEFAULT_PORT}; 0 picks a free port)
  --host <address>       Address to bind (default: ${DEFAULT_HOST})
  --renderer <version>   Force tests and previews to use this renderer version
  -h, --help             Show this help
`;

export function parseEditorArgs(argv = []) {
  const options = {port: DEFAULT_PORT, host: DEFAULT_HOST, renderer: null, help: false};
  const valued = new Map([['--port', 'port'], ['--host', 'host'], ['--renderer', 'renderer']]);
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

  const portText = String(options.port).trim();
  if (!/^\d+$/.test(portText) || Number(portText) > 65535) {
    throw new Error('--port must be an integer between 0 and 65535');
  }
  options.port = Number(portText);
  options.host = String(options.host).trim();
  if (!options.host) throw new Error('--host needs a value');
  if (options.renderer != null) {
    options.renderer = String(options.renderer).trim();
    if (!options.renderer) throw new Error('--renderer needs a value');
  }
  return options;
}
