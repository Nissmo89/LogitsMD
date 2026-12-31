# Lesson authoring reference (give this file to the agent)

Frontmatter (required): `id`, `title`, `difficulty`. Optional: `renderer`, `version`, `track`,
`summary`, `primary_category`, `tags`, `skills`, `estimated_minutes`, and header links.

- `renderer: "1.0"` selects the renderer version (must be a quoted string). Omit it to use the
  renderer registry's current default. Available versions live under `renderers/` and are listed
  in `renderers/registry.json`. A lesson can stay pinned to an older version if it prefers how
  that version rendered.
- `version` is the lesson revision (positive integer, default `1`). It is separate from
  `renderer`; bump `version` when practice questions/answers change so Logits resets saved
  answers for that lesson.
- `difficulty` is shown as a pill; `easy`, `medium` and `hard` get green, amber and red
  accents, any other value uses the neutral pill. `track` adds a second pill next to it.
- Optional header links: `backHref` + `backLabel` (default "All math problems") add a back link
  above the pills, and `prereqHref` + `prereqLabel` (default "What do I need first?") add a small
  button beside the pills. Only `http(s)` URLs are rendered; anything else is ignored.
- The "Reset progress" button, the "Practice N of M" kickers and the completion check next to the
  title are generated automatically; there is no markup to add for them.

Top level holds only these blocks, in this order:

| Block | Required | Body |
|---|---|---|
| `:::concept` | yes | markdown, `$math$`, `$$math$$` |
| `:::playground` | no | prose, one ` ```kg ` block, `::readout` lines |
| `:::example{title="..."}` | yes | the worked solution |
| `::::practice{type=choice}` | yes, repeatable | prompt, `- [x]` / `- [ ]` list with exactly one `[x]`, optional `:::hint` |
| `::::practice{type=choice id=sum}` | | optional `id` (letters, digits, `_`, `-`) gives a stable progress key; must be unique in the lesson |
| `::::practice{type=numeric answer=2 tolerance=0.01}` | | prompt, optional `:::hint`; supports the same optional `id` |
| `:::further` | no | list of `[title](https://...) note` |

Practice IDs are reported to the host in `logitsinit` metadata and in `logits` submissions. When
omitted, an ID is derived from the block position (`practice-<block index>`); give explicit IDs if
you expect to insert or reorder practice blocks later and want saved progress to survive.

A block that contains another block uses one more colon than its child (`::::practice` around `:::hint`).

Renderer 1.1 and 1.2 also have components: a `::name{...}` line in a playground (instead of or
beside `kg`), concept or example. Attribute values are quoted strings.

| Component | Example |
|---|---|
| `matmul`: clickable A x B = C grid, at most 4x4, rows split by `;` | `::matmul{a="1 2 0; 0 1 -1" b="2 0; 1 1; 0 2"}` |
| `dot`: dot product, one pair at a time, at most 8 numbers | `::dot{a="1 2 3" b="4 -1 2"}` |
| `projection`: project `b` onto the line of `a` (2D vectors) | `::projection{a="3 1" b="2 3"}` |
| `transform`: editable 2x2 matrix warping the plane; optional vector `v` | `::transform{a="2 1; 1 1"}` |
| `poll` (1.2): seeded sample dots with interactive sample-size slider | `::poll{p="0.5" n="25" polls="30" seed="4"}` |

`kg` block keys: `params`, `calcs`, `layout`, `colors`, `aspectRatio` (KGJS YAML).
Expressions use `params.a`, `calcs.b`, numbers, operators and math functions. Quotes, backslashes,
brackets and underscores are rejected, so write `^` for powers and keep axis titles plain.

`::readout{label="u · v" value="dot" digits=2}`: `value` names a key in `calcs`.

After writing, put the Markdown under a source directory (for example `examples/`) and run
`node bin/build.mjs --source-dir <dir>` from this repository. Fix the reported line and run again
until it prints `ok`.

## Renderer 1.2 animations and poll

Renderer 1.2 adds timeline animations. Select it with `renderer: "1.2"`; its assets live under
`assets/v1.2`. Existing 1.0 and 1.1 output is unchanged.

- `::animate{param="t" from="0" to="1" duration="2"}` moves an existing `kg` parameter from
  `from` to `to` over `duration` seconds (default `2`, must be `> 0` and at most `60`). Place it
  directly inside `:::playground` beside the `kg` block. `param` must be a declared `kg` param,
  and `from`/`to` must stay inside its `min`/`max` range (KGJS defaults `0` to `10`). Multiple
  `::animate` lines play in order with smoothstep easing. The graph gets Play/Pause/Replay and
  starts once when scrolled into view; touching or dragging the graph pauses it. It is a runtime
  directive, not a component, and `animate` is a reserved component name.
- `::poll{p="0.5" n="25" polls="30" seed="4"}` shows repeated seeded polls: `p` is the true
  share (`0` to `1`, default `0.5`), `n` people per poll (`5` to `200`, default `25`), `polls`
  (`1` to `200`, default `30`), and `seed` (`0` to `1000000`, default `1`). Results appear on a
  dot plot with a truth line; click or keyboard-select a dot to inspect that poll, and drag the
  slider to compare sample sizes. Replays use the same seed.
- Component authors in 1.2 receive `timeline(watch, {duration, draw})` as part of the third
  argument: `draw(t)` runs with `t` from `0` to `1`, and the returned `{button, play, pause}`
  handles scroll-triggered start, Play/Pause/Replay, and `prefers-reduced-motion` (renders the
  final frame without motion). See `renderer_1.2.md` for the full summary and
  `demo/animation-demo.md` for a working lesson.
