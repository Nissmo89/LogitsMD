# Renderer 1.2

Renderer 1.2 is a frozen snapshot under `renderers/1.2/` that adds timeline-driven animation on
top of renderer 1.1. Existing 1.0 and 1.1 snapshots are unchanged, the registry default remains
`1.0`, and lessons opt in with:

```yaml
renderer: "1.2"
```

Its assets are emitted under `assets/v1.2/`. A 1.2 lesson can use every 1.1 component
(`matmul`, `dot`, `projection`, `transform`) plus the new `poll` component, `::animate`, and the
shared timeline helper.

## What changed in 1.2

### Timeline helper

`renderers/1.2/runtime.js` now provides one shared clock for all animations:

```js
timeline(watch, {duration, draw}) // -> {button, play, pause}
```

- `draw(t)` receives a normalized `t` from `0` to `1` and must depend only on `t`, so replay,
  pause, and reduced-motion rendering stay deterministic.
- The animation plays once when its element first scrolls into view (40% visibility threshold).
- A built-in button switches between **Play**, **Pause**, and **Replay**.
- `prefers-reduced-motion: reduce` skips motion and renders the final `t = 1` frame immediately.
- Pausing cancels the pending animation frame; playback uses `requestAnimationFrame`.
- Components receive the helper as the third argument to their client function:
  `window.LogitsComponents[name](props, {h, emit, timeline})`.

### `::animate` for KGJS scenes

`::animate` drives an existing KGJS parameter through an animated transition:

````markdown
:::playground
::animate{param="theta" from="0" to="6.28" duration="8"}

```kg
params:
  - {name: theta, value: 0.9, min: 0, max: 6.28, round: 0.01}
...
```
:::
````

- Attributes: `param` (required, must match a `kg` parameter), `from` (required), `to`
  (required), and `duration` (optional, default `2` seconds, must be greater than `0` and at
  most `60`).
- `from` and `to` must lie within the parameter's `min`/`max` range (KGJS defaults are `0` and
  `10` when a range is omitted).
- Multiple `::animate` steps in one playground run in source order, with smoothstep easing.
- `::animate` must be placed directly inside `:::playground`. It is a runtime directive, not a
  plugin component, so `animate` is also reserved as a component folder name.
- Timeline controls render below the graph. Touching or dragging the graph pauses playback so the
  learner can take over manually.

### `::poll` component

`renderers/1.2/components/poll/` adds a seeded, animated sampling demonstration:

```markdown
::poll{p="0.5" n="25" polls="30" seed="4"}
```

| Attribute | Type | Default | Constraints |
|---|---|---|---|
| `p` | number | `0.5` | `0` to `1` (true population share) |
| `n` | integer | `25` | `5` to `200` people per poll |
| `polls` | integer | `30` | `1` to `200` polls |
| `seed` | integer | `1` | `0` to `1000000` |

The component uses a seeded mulberry32 generator, so every learner sees the same samples and
replays are reproducible. As the timeline advances, sampled polls appear as dots on a dot plot
above an axis labeled from 0% to 100%, with a dashed truth line at `p`. Clicking a dot—or
focusing it and pressing Enter/Space—shows which people in that poll said yes, the sample
percentage, and how many polls have appeared. A slider changes the sample size from 5 to 200 in
steps of 5 and redraws all polls at once so spreads can be compared. When all polls are visible,
the status line reports the observed spread alongside the theoretical
`sqrt(p(1 - p) / n)` value. The status line uses `aria-live="polite"`.

### Theme and styling

- `renderers/1.2/theme.css` styles the shared timeline controls and compact button
  (`.timeline-controls`, `.timeline-btn`, `.btn-sm`).
- Playground caption paragraphs remain centered at a 56-character measure while the caption
  container can use the full available width.

### Standalone build helper

`bin/standalone.mjs` turns one built lesson page into a single offline HTML file:

```powershell
node bin/build.mjs --source-dir demo --out-dir .build-check/demo
node bin/standalone.mjs .build-check/demo/animation-demo.html .build-check/demo/animation-demo.standalone.html
```

It inlines every `<link rel="stylesheet">` and `<script src>` referenced by the built page,
embeds `.woff2` fonts as `data:font/woff2;base64,...` URLs, and escapes closing `</style` and
`</script` sequences. The standalone file works without a network connection and needs no
`assets/` directory. It is much larger than the normal page (about 3.7 MB for the demo versus
about 3 KB for the shared-asset build), so it is meant for sharing and offline demos rather than
for the Logits release feed. Do not commit generated standalone HTML; build it into an ignored
or temporary directory when needed.

### Demo lesson

`demo/animation-demo.md` is a renderer 1.2 example with two playgrounds:

1. **kg + `::animate`** — a vector rotates around another while the dot product updates, with no
   custom JavaScript.
2. **`::poll`** — 30 random polls drop onto a dot plot; clicking a dot inspects that sample, and
   the slider shows how sample size affects spread.

Only the Markdown source is checked in; build output stays ignored under `.build-check/` or
`dist/`.

### Tests and registry

- `renderers/registry.json` adds 1.2 with directory `1.2`, asset directory `assets/v1.2`, and
  status `stable`; the default stays `1.0`.
- Existing tests were updated for the version list `1.0, 1.1, 1.2`.
- `tests/renderer-1.2.test.mjs` runs the automatic component checks over all five components
  (`dot`, `matmul`, `poll`, `projection`, `transform`), checks matmul props and validation
  errors, and verifies `::animate` against KGJS parameter names, ranges, and duration limits.
- Full suite: **45 tests passing**. `npm run validate` still builds the default example with
  1.0; the demo lesson builds with 1.2 and emits `assets/v1.2/`.

## Authoring quick reference

- Pick the renderer in frontmatter: `renderer: "1.2"`.
- Keep top-level blocks in order: `concept`, `playground`, `example`, `practice`, `further`.
- Use `::animate` directly inside `playground` next to its `kg` block, or use a 1.2 component
  such as `::poll`.
- Use `prefers-reduced-motion` behavior as the accessibility baseline; timelines show the final
  state when motion is reduced.
- See [`KEYWORDS.md`](KEYWORDS.md) for the concise syntax reference and
  [`demo/animation-demo.md`](demo/animation-demo.md) for a complete working lesson.

## Verification

From the repository root:

```powershell
npm test
npm run validate
node bin/build.mjs --source-dir demo --out-dir .build-check/demo
node bin/standalone.mjs .build-check/demo/animation-demo.html .build-check/demo/animation-demo.standalone.html
```

The demo builds as one lesson and 40 files; the standalone output contains the inlined fonts,
runtime, `poll` component, and `animateGraph` timeline code with no remaining external
stylesheet or script tags.
