# logitsmd

Versioned Markdown lesson renderer for Logits.

A lesson is an authored Markdown file (frontmatter + concept/playground/example/practice/further
blocks). This project validates that Markdown and builds immutable static assets:

```text
dist/<lesson-id>.html          page shell with embedded Lesson IR JSON
dist/assets/<renderer>/...     shared CSS, JS, fonts, licenses for each used renderer version
dist/manifest.json             discovery manifest consumed by Logits
```

Logits never compiles Markdown or reads raw lesson sources. It downloads a published build
(`manifest.json` plus built files), verifies sizes/SHA-256, caches files locally, and serves the
pages. Lesson pages are standalone full-page documents designed to sit inside the Logits frame
under the host's top header.

## Repository layout

```text
renderers/
  registry.json                available versions, default version, unique asset directories
  1.0/                         frozen renderer snapshot
    renderer.mjs               parseLesson / buildAssets / renderPage exports
    parse.mjs                  Markdown -> Lesson IR (validation lives here)
    runtime.js                 browser runtime + Logits progress bridge
    theme.css                  design tokens and page styling
    vendor/                    KGJS build (MIT) shipped with renderer 1.0
  1.1/                         1.0 plus plug-in components (assetDir: assets/v1.1)
    components.mjs             discovers component folders
    attrs.mjs                  component attribute types + validation
    components/<name>/         index.mjs (props), client.js (DOM), style.css
    ...                        parse.mjs / renderer.mjs / runtime.js / theme.css / vendor/
  1.2/                         1.1 plus timeline animations and poll (assetDir: assets/v1.2)
    components/poll/           seeded random-poll dot plot with timeline playback
    ...                        parse.mjs / runtime.js / theme.css add ::animate + timeline helper
src/
  registry.mjs                 registry validation + versioned renderer loading
  build.mjs                    multi-version builder, manifest, release layout
  editor.mjs                   local web editor server: test/run API, previews, assets
  editor/                      editor page (index.html, editor.css, editor.js)
bin/build.mjs                  CLI entry point
bin/editor.mjs                 editor CLI entry point
bin/standalone.mjs             inline a built page into one offline HTML file
examples/vector-operations.md  working example lesson
demo/animation-demo.md         renderer 1.2 animation and poll demo lesson
tests/                         node:test suite
KEYWORDS.md                    concise authoring reference
renderer_1.2.md                renderer 1.2 feature and change summary
```

## Quick start

Requires Node.js 22+.

```powershell
npm ci
npm test
npm run validate
npm run editor
```

`npm run validate` builds `examples/` into `.build-check/` without touching `dist/`. To build
lesson sources from another directory:

```powershell
node bin/build.mjs --source-dir <path-to-markdown-dir> --out-dir dist
```

`npm run editor` starts the local lesson editor described below at `http://127.0.0.1:4173`.

## Web editor

The editor is a two-panel local web app for authoring lessons with the project's own renderer:

- **Markdown** panel — write the lesson source. It starts with `examples/vector-operations.md`
  and keeps a draft in `localStorage`; **Load example** restores the example lesson.
- **Preview** panel — the lesson rendered by the selected renderer version, exactly as the
  build pipeline renders it (KaTeX, KGJS playground, practice cards, and runtime).

Two toolbar buttons gate the workflow:

| Button | What it does |
|---|---|
| **Test** (`Ctrl+Enter`) | Runs the builder's validation pipeline on the current Markdown: frontmatter, quoted `renderer` selection, `parseLesson` rules (block order, TeX, http(s) links, KG expressions, practice answers/ids), and lesson `id`. |
| **Run** (`Ctrl+Shift+Enter`) | Enabled only after **Test** passes for the current text. It tests again on the server, then calls `renderPage()` and loads the rendered lesson into the Preview panel. Editing the source locks **Run** again until the next passing Test. |

Failed tests list every error with its line number; click an error to jump to that line in the
editor. The gate is enforced server-side too: `POST /api/run` returns `422` and stores no
preview when the source does not pass validation.

Nothing is written to disk. Rendered previews live in a small in-memory cache served at
`/preview?token=...`, renderer assets are served from `/assets/...` (built with each renderer's
`buildAssets()` at startup, including 1.1 and 1.2 component assets), and the editor UI is served
at `/`. A lesson using `renderer: "1.1"` or `"1.2"` previews its components and `::animate`
timelines directly in the Preview panel.

```powershell
node bin/editor.mjs [--port 4173] [--host 127.0.0.1] [--renderer 1.0]
```

Programmatic API:

```js
import {validateLesson, renderLesson, createEditorServer, startEditorServer} from 'logitsmd/editor';

const test = await validateLesson(source);            // {ok, errors, summary?}
const run = await renderLesson(source);               // renders only when tests pass
const editor = await startEditorServer({port: 4173}); // {server, host, port, url}
```

The editor wraps the renderer snapshots; it never modifies `renderers/<version>/`, and its
previews are separate from `dist/` builds.

## Renderer versions

Renderer versions let the renderer keep improving without breaking older lessons:

- **Frozen snapshots.** Every version is a complete snapshot under `renderers/<version>/`.
  Never edit a released version directory in place. To add features, copy it to a new version
  directory (for example `renderers/2.0/`), make the change there, and add a registry entry.
  Adding a **new component folder** under `renderers/1.1/components/` is the one additive
  exception: existing pages only load the components they use, so new folders do not change
  published output. Changing a published component, attribute type, parser, runtime, theme, or
  other core file still requires a new renderer version. `renderers/1.0/` is always frozen.
- **Unique asset directories.** Each version declares its own `assetDir` under `assets/`
  (`1.0` uses `assets/v1`, `1.1` uses `assets/v1.1`, and `1.2` uses `assets/v1.2`). Never reuse
  or rename an existing assetDir; old lessons keep loading their old assets forever. Future
  versions can use the next directory, e.g. `assets/v1.3` or `assets/v2`.
- **Explicit lesson choice.** A lesson selects a renderer with frontmatter:

  ```yaml
  renderer: "1.0"
  ```

  The value must be quoted so YAML keeps it as a string. If omitted, the registry `default` is
  used. A lesson author can pin any registered older version if they prefer its rendering.
- **Build override.** `--renderer <version>` forces every lesson in a build to use that version
  (useful for testing an upgrade or a rollback).
- **Only used assets are emitted.** If all lessons in a build use `2.0`, `assets/v2/` is written
  and `assets/v1/` is not. If versions are mixed, every used version's assets are emitted.
- **Renderer 1.2** adds timeline animations: `::animate` for KGJS scenes, a shared `timeline()`
  helper for components, and the `::poll` component. See
  [`renderer_1.2.md`](renderer_1.2.md) for the full feature and change summary.

Renderer version (`renderer`) and lesson `version` are separate:

| Field | Meaning |
|---|---|
| `renderer: "1.0"` | Which renderer snapshot compiles/renders the lesson. |
| `version: 2` | Lesson content/revision integer injected into runtime metadata; bumping it resets learners' saved answers in Logits. |

`renderers/registry.json` is validated on load. Duplicate versions, duplicate asset directories,
invalid version strings, missing defaults, and unsafe paths fail before any build runs.

### Adding a new renderer version

1. Copy `renderers/1.0/` to `renderers/2.0/` (leave `1.0/` untouched).
2. Change the new snapshot's parsing, runtime, theme, or vendor files.
3. Add an entry to `renderers/registry.json` with a new `version`, `directory`, and unique
   `assetDir` (for example `assets/v2`). Keep the old entry available.
4. Add tests for the new behavior, run `npm test`, and build with `--renderer 2.0` or a lesson
   frontmatter `renderer: "2.0"`.
5. Update `KEYWORDS.md` / docs when the new version accepts new Markdown syntax or metadata.
   Keep `renderers/1.0/KEYWORDS` behavior documented so older lessons still make sense.

Dependency upgrades can also change old output. Prefer pinning shared package versions or
adding version-specific dependencies/tests when a dependency change must not alter a frozen
renderer's output.

### Components (renderer 1.1 and 1.2)

Renderer `1.1` adds plug-in UI components; `1.2` keeps them, adds `poll`, and passes a timeline
helper to components. Lesson authoring syntax is in [`KEYWORDS.md`](KEYWORDS.md).

A component is **one folder** under the renderer's `components/<name>/` (`lowercase letters, digits, -`; `readout` and `animate` are reserved). Adding one to a new renderer version needs no edits to its parser, runtime, renderer, registry, or theme:

```text
renderers/1.2/components/<name>/
  index.mjs    build time: attrs -> validated plain-JSON props
  client.js    browser: props -> DOM node (plain script, no import)
  style.css    styles scoped to .<name> (light-dark(), theme variables)
```

Flow: `::name{...}` → `attrs` check → `props()` → `lesson.components[i]` plus an empty `<div data-component="i">` placeholder → `window.LogitsComponents[name](props, {h, emit, timeline})` fills it (`timeline` is available in 1.2). `renderPage()` emits the JS and CSS assets only for components the lesson uses (`assets/<assetDir>/components/<name>.{js,css}`).

`index.mjs` default-exports `{summary, example, attrs, props}`:

```js
import {vector} from '../../attrs.mjs';

export default {
  summary: 'One line for the authoring table.',
  example: '::name{a="1 2 3"}',                 // built by the component tests
  attrs: {a: vector({max: 8})},                 // string, number, int, vector, matrix
  props({a}) { return {a}; }                    // cross-checks: throw new Error('...')
};
```

- Attribute types live in the renderer's `attrs.mjs`; pass `{default: x}` to make one optional. Add a type there only if none fits.
- `client.js` registers `window.LogitsComponents.name = (props, {h, emit, timeline}) => h(...)`; keep state inside the function so multiple copies on a page stay independent.
- `style.css` selectors must start with `.<name>`. Use `--surface`, `--text`, `--muted`, `--border-hover`, `--font-mono`, and `light-dark()`.
- Put all logic that can fail in `props()` so bad lessons fail the build with a line number. Props are plain JSON: never pass HTML or code strings, and set text with `text:`, never `html:`. No network requests, CDN links, or new dependencies.
- For animated components in 1.2, use the `timeline(watch, {duration, draw})` helper (`draw(t)` from 0 to 1) so play/pause, scroll-triggered start, and reduced motion stay consistent.

`tests/renderer-1.1.test.mjs` and `tests/renderer-1.2.test.mjs` discover every component folder automatically (example builds, client registers, CSS is scoped). After adding a component, add a row to the component table in `KEYWORDS.md`, run `npm test`, and check it in `npm run editor` in light, dark, and at 390 px wide. Components shipped in 1.1: `dot`, `matmul`, `projection`, and `transform`; 1.2 adds `poll`.

## Authoring lessons

See [`KEYWORDS.md`](KEYWORDS.md) for the concise reference,
[`examples/vector-operations.md`](examples/vector-operations.md) for a full 1.0 lesson, and
[`demo/animation-demo.md`](demo/animation-demo.md) for a renderer 1.2 lesson using `::animate` and
`::poll`. [`renderer_1.2.md`](renderer_1.2.md) summarizes everything added in renderer 1.2.

Frontmatter fields used by the build and manifest:

| Field | Required | Notes |
|---|---|---|
| `id` | Yes | Stable identifier (`^[\w-]+$`); output filename is `<id>.html`. |
| `title` | Yes | Display title. |
| `difficulty` | Yes | `easy`, `medium`, `hard`, or another value shown neutrally. |
| `renderer` | No | Quoted renderer version string, e.g. `"1.0"`. Defaults to registry `default`. |
| `version` | No | Positive integer lesson revision; defaults to `1`. Injected into runtime metadata. |
| `summary` | Recommended | Short learner-facing description. |
| `primary_category` | Recommended | Topic category; defaults to `math`. |
| `tags`, `skills` | No | YAML list or comma-separated string. |
| `estimated_minutes` | No | Positive integer; defaults to `5`. |
| `track` | No | Display grouping/learning track. |
| `backHref`, `backLabel`, `prereqHref`, `prereqLabel` | No | Optional `http(s)` header links. |

Top-level body blocks must appear in this order: `concept` → `playground` → `example` →
`practice` (repeatable) → `further`. `concept`, `example`, and `practice` are required.
Links and images must use `http(s)://` URLs, TeX is validated at build time, and KG expressions
are allow-listed. All lessons are parsed and validated before anything is written; a build
error reports the source file and line and leaves the previous output directory untouched.

## Build CLI

```text
node bin/build.mjs [options]

--source-dir <dir>      Markdown lesson directory (default: examples)
--out-dir <dir>         Output directory, recreated on build (default: dist)
--renderer <version>    Override the renderer version for every lesson
--source-commit <sha>   Record source commit in manifest (default: GITHUB_SHA or local)
--release <tag>         Record release tag in manifest (default: local)
--release-base <url>    Also write flat release files under <out-dir>/release/ and point
                        manifest file URLs at <url>
--repository <name>     Repository name in manifest (default: basename of project root)
-h, --help              Show help
```

Paths given to `--source-dir` / `--out-dir` are resolved relative to this project root unless
absolute. Relative paths inside the output use `/`; `--release-base` flattens each path by
replacing every character outside `[A-Za-z0-9._-]` with `__` (for example
`assets/v1/core.js` → `assets__v1__core.js`) because GitHub Releases requires flat asset names.

`manifest.json` keeps the same schema as the existing Logits lesson feed:

- Top level: `schemaVersion` (`1`), `repository`, `assetType` (`math`), `sourceCommit`,
  `release`, `generatedAt`, `lessons[]`, `files[]`.
- `lessons[]`: `id`, `type`, `title`, `summary`, `difficulty`, `primaryCategory`, `tags`,
  `skills`, `estimatedMinutes`, `version`, `entry`, `size`, `sha256`, `contentHash`, `track`,
  plus additive `rendererVersion`.
- `files[]`: `path` (logical cache path), `url` (relative local path or immutable release URL),
  `size`, `sha256`.

### Standalone HTML

`bin/standalone.mjs` turns one built lesson page into a single offline HTML file by inlining its
stylesheets, scripts, and `.woff2` fonts:

```powershell
node bin/build.mjs --source-dir demo --out-dir .build-check/demo
node bin/standalone.mjs .build-check/demo/animation-demo.html .build-check/demo/animation-demo.standalone.html
```

The standalone file is self-contained and works without the `assets/` directory. It is much
larger than the normal shared-asset page (about 3.7 MB for the demo versus about 3 KB), so it is
for offline sharing and demos, not the Logits release feed. Do not commit generated HTML; build it
into an ignored directory such as `.build-check/` or `dist/`.

## Programmatic API

```js
import {buildLessons} from 'logitsmd/build';
import {loadRegistry, loadRenderer, validateRegistry} from 'logitsmd/registry';

const report = await buildLessons({
  rootDir: process.cwd(),
  sourceDir: 'Content/source',
  outDir: 'dist',
  renderer: undefined,             // optional global override
  sourceCommit: 'abc123',
  release: 'lessons-v1',
  releaseBase: 'https://github.com/OWNER/REPO/releases/download/lessons-v1'
});

report.rendererVersions;           // e.g. ['1.0', '2.0'] used by this build
report.manifest;                   // manifest object written to manifest.json
```

`rootDir` must contain `renderers/registry.json` and `node_modules` (the project root for this
repo). Relative `sourceDir` / `outDir` values resolve against `rootDir`.

### Renderer version contract

Every `renderers/<version>/renderer.mjs` must export:

```js
parseLesson(source)                     // Markdown string -> Lesson IR JSON object
buildAssets({assetDir, deps})           // Map<relativePath, Buffer|string> for that assetDir
renderPage(lesson, {assetDir})          // Lesson IR -> complete HTML page string
```

- `deps.rootDir` points at the project root whose `node_modules` supplies KaTeX/font dependencies.
- `buildAssets` returns paths relative to `assetDir`; the builder prefixes the registry's
  `assetDir`. Paths cannot escape the output directory.
- `renderPage` must reference shared files under `${assetDir}/...`; it receives the IR after the
  builder injects the normalized lesson `meta.version`.
- The Lesson IR is plain JSON: `{version: 1, meta, blocks}` where blocks are `concept`,
  `playground`, `example`, `practice`, `further` objects. Keep the IR contract compatible within
  a renderer version; if you change the contract, create a new renderer version and assetDir.

## Host bridge and progress

Renderer 1.0's `runtime.js` dispatches `CustomEvent`s on the lesson window, mirrors each event to
`window.parent` with `postMessage({source: 'logitsmd', type, detail}, '*')`, and keeps no durable
storage of its own. A host may also inject:

```js
window.Logits = {
  getState(meta),        // returns saved state or a Promise of it
  submit(submission),    // called after "Check answer"
  reset(meta)            // called after "Reset progress"
};
```

When present, adapter calls run in addition to events; returned state is hydrated and errors are
reported as a `logitserror` event. Logits persists submissions per `(lessonId, practiceId)` and
restores them when the lesson is reopened. When the lesson is rebuilt with a higher frontmatter
`version`, the runtime metadata version changes and the host resets saved answers for that lesson.

### Lesson metadata (`logitsinit`)

At boot the runtime emits `logitsinit` (and passes the envelope to `Logits.getState`):

```json
{
  "schema": 1,
  "lesson": {
    "id": "vector-operations",
    "title": "Vector Operations",
    "difficulty": "easy",
    "track": "Linear Algebra for Machine Learning",
    "version": 1
  },
  "practices": [
    {"id": "practice-7", "index": 0, "type": "choice"},
    {"id": "practice-8", "index": 1, "type": "numeric"},
    {"id": "practice-9", "index": 2, "type": "choice"}
  ]
}
```

Practice IDs come from the optional `id` attribute on `:::practice`; when omitted they fall back
to `practice-<top-level block index>`. IDs are unique per lesson.

### Saved state (`logitsstate`)

To restore progress, the host dispatches a `logitsstate` event on the page's `window` or posts
`{type: 'logitsstate', detail: state}` to an embedded iframe. The runtime also accepts
`{state: ...}` and `Logits.getState(meta)` resolving to state. `lessonVersion` must match the
current lesson version or the state is ignored as stale.

```json
{
  "schema": 1,
  "lessonId": "vector-operations",
  "lessonVersion": 1,
  "revision": 7,
  "questions": {
    "practice-7": {"status": "solved", "selected": 0, "attempts": 1},
    "practice-8": {"status": "attempted", "answer": "5", "attempts": 2},
    "practice-9": {"status": "seen", "selected": 2, "attempts": 0}
  }
}
```

- `solved` restores the locked green card when the saved answer is still consistent with the key.
- `attempted` restores the answer and the red "Not quite. Try again." state with **Check answer**
  enabled.
- `seen` restores a draft selection/answer in the neutral state.
- Cards already touched locally before hydration arrives are not overwritten.

### Bridge events

| Event | Direction | `detail` | When |
|---|---|---|---|
| `logitsinit` | page → host | lesson metadata envelope above | Page finishes booting |
| `logitsstate` | host → page | state object above | Host restores saved progress |
| `logits` | page → host | `{lesson, block, correct, lessonMeta, practiceId, practiceIndex, type, selected, answer, attempt, progress: {solved, total}}` | **Check answer** is pressed (or Enter in a numeric answer); `block` is the 0-based top-level block index; `selected` is a choice index (`null` for numeric) and `answer` is the raw numeric string (`null` for choice) |
| `logitsreset` | page → host | `{lesson, lessonMeta}` | Learner activates **Reset progress** |
| `logitserror` | page → host | `{lesson, message}` | `window.Logits` adapter call rejected |

## UI and assets (renderer 1.0)

`renderers/1.0/theme.css` defines zinc surfaces, green success state, Inter for UI/prose, and
JetBrains Mono for labels/numbers via CSS custom properties. Pages follow the OS
`prefers-color-scheme`; `class="dark"` / `class="light"` or `data-theme="dark|light"` on `<html>`
forces a theme. Icons are inline Lucide-style SVG paths in `runtime.js`; nothing is fetched from
a CDN at runtime.

Lesson header: difficulty pill (tinted for `easy`/`medium`/`hard`), optional track pill, optional
back/prerequisite links, a **Reset progress** button enabled after interaction, and a completion
check next to the title when all practice blocks are solved. Practice cards require **Check
answer** (or Enter for numeric answers) before grading; correct answers lock the card.

Shared assets per version include `core.css`, `core.js`, `graph.css`/`graph.js` (only loaded by
pages with a playground), KaTeX fonts, Inter and JetBrains Mono variable latin fonts, and license
files. KGJS is vendored under `renderers/1.0/vendor/` (MIT, built from
github.com/cmakler/kgjs at `adf925d`) with its `eval(name)` fallback replaced by a palette lookup.

## CI

`.github/workflows/ci.yml` runs on pushes and pull requests to `main`: installs with `npm ci`,
runs the test suite, runs `npm run validate`, and checks the generated manifest/report.
