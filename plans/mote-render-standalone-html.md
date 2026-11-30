# Plan: `mote render <path>` → standalone HTML

Goal: `mote render note.md` writes a single self-contained `.html` file that opens from
`file://` (or any static host) with Mote's note styling, syntax highlighting, mermaid
diagrams and theme switching. The byline stays, **minus its copy actions** — the
"Modified …" dateline is kept above the title, the MD/PATH copy buttons are not.

## Output shape

One `<html>` document: inlined reset/theme/notes/hljs/mermaid CSS, inline `theme-runtime`,
the sticky "Modified …" byline, theme-switch button, and server-rendered light/dark Mermaid
SVG from the shared renderer in [the mmdr plan](mermaid-server-side-mmdr.md). Fonts from
Google Fonts CSS2 (currently self-hosted woff2, ~1.4 MB — too big to inline).

No server, no `conf.get()`, no `ensureFonts()`, no `/ws` live reload, **no search at all**,
no home link, no copy buttons.

## 0. Design: one `static` flag, not per-feature options

A single `static` boolean travels in the render context (`renderNote(file, ctx)`,
`layout.webc` data) and gates every difference: byline copy actions, search, live reload,
copy runtime, fonts source, favicon, theme storage. Mermaid is deliberately absent from this
mode flag: live and standalone both use the same server-side SVG renderer.

- **Why one flag**: the static page is a *mode*, not a set of unrelated tweaks; without it
  each future server-only feature needs another option threaded through the same three call
  sites, and it becomes easy to half-enable one.
- **Where it lives**: WebC `$data` (merged into every `compile()` from one `data()` helper
  on a mode-bound renderer instance) plus one `ctx` argument for the byline, which is plain
  JS. **Never** a `process.env` read at a leaf, and no prop drilling — components see
  `$data.static` regardless of depth.
- **What stays separate**: `theme` (a value, not a mode), and `--theme/--output/--stdout`
  CLI options. Genuinely orthogonal future knobs (e.g. `--embed-images`) get their own
  option and must not be smuggled into `static`.
- **Cost**: `webc:if` is evaluated at compile time and WebC has no instance-level data, so
  each mode owns its own renderer instance and compiled bundle (compiled once, lazily).
- **Guard**: unit tests assert both directions (section 8) — the flag must never leak into
  the served pages.

## 1. CLI — `src/cli/render.js` (+ register in `src/cli/index.js`)

```
mote render <path>            # → <path-without-.md>.html next to the note
  -o, --output <file>         # explicit output path
      --theme <light|dark>    # initial data-theme (default: light)
      --stdout                # write to stdout instead of a file
```

- Resolve `path` like `src/cli/open.js` does (cwd-relative, `~` expansion, `.md` appended
  if missing) and fail with a clear message if the file is missing.
- Do **not** touch config or start/require the server.
- Print the written path (so it can be piped to `open`/`pbcopy`). `--open` can come later.

## 2. Renderer — `src/server/page-renderer-webc.js` (needs a small refactor)

### 2.0 Does WebC have a global data/ctx?

Yes — **`$data`**, but it is set per compile, not on the instance. Verified in the installed
`@11ty/webc` 0.11.4: there is no `webc.setData()`, no
`setGlobalComponentAttributes()` and no equivalent instance-level data setter.
`webc.compile({ data })` calls `dataCascade.setGlobalData(data)`
(`node_modules/@11ty/webc/webc.js:229`), and `DataCascade.getData()` exposes it as:

- **top-level variables** in page/layout templates (`static`, like `theme` in `layout.webc`)
- **`$data`** in any component at any depth (`$data.static`), which is exactly the
  "global ctx" we want — no attribute threading through `<search>` or `<theme-switch>`

So the flag is *not* passed down the component tree; it is merged into the data of every
`compile()` call, in one place.

### 2.1 Refactor: one renderer per mode

Today `WebCPageRenderer` owns three WebC instances and caches one compiled note page with no
data at all (`note-pageC.compile()`), while `layoutC` receives data. Fits poorly with a mode
that changes the *page bundle*:

- Turn the renderer into a **mode-bound instance**: `new PageRenderer({ static = false })`
  (plus `createPageRenderer({ static })` for the CLI). The mode is frozen at construction,
  so each instance keeps its own compiled `note-page` bundle + cache and no cache keying or
  invalidation is needed. Server keeps one instance, the CLI makes another.
- Add a single private `data(extra)` helper on the instance: `{ static: this.static, ...extra }`,
  and route **every** `compile({ data })` call through it — `note-pageC.compile({ data })`
  now gets data for the first time, and `layoutC` keeps `{ html, css, js, content, title,
  theme }` merged on top.
- `render(path, theme = 'light')` stays the server-facing signature; the mode lives on the
  instance, so the many call sites in `src/server/server.js` don't change shape.
- Expose the inlined assets for the CLI via `getAssets()` → `{ css, js }` (reusing
  `getCompiledNotePage()`), so `mote render` never needs a server or `express`.
- `renderHome` stays on the server instance only; a static home page is out of scope.
- Keep `renderNote(file, ctx)` on the byline path (2a) — it is not a template, so the WebC
  data flag cannot reach it.

## 2a. `static` in the note render context — `src/server/note-byline.js`

The byline is the one place where the flag changes markup, not just a template branch:

- `renderNote(file, ctx = {})` → `renderByline(file, ctx)`; treat `ctx.static` as falsy by
  default so `server.js` and `live-updates.js` keep passing no context. The renderer passes
  `{ static: this.static }` here, so the flag has exactly two entry points (WebC data, this
  ctx) rather than one per feature. The shared mmdr migration separately makes these callers
  await the same async renderer; it adds no static Mermaid branch.
- `ctx.static === true`: emit `<div class="note-byline" data-note-byline><span>Modified
  …</span></div>` — keep the dateline, drop the `.note-copy-group` markup, and skip the
  `data-note-markdown` / `data-note-path` attributes (they exist only to feed the clipboard).
- No other module gains a flag: search, live reload, and fonts are template-level
  `webc:if` decisions driven by the same `static` value. Mermaid has no static/live branch;
  both modes receive SVG from `md-renderer.js`.

## 3. Template — one `note-page.webc`, no fork

Do **not** add a `standalone-note.webc` copy: a forked template drifts from `note-page.webc`
and we would have to port every future change twice. Branch inside the existing files:

- Page and layout templates read data as top-level variables (like `theme` in
  `layout.webc`), so use `webc:if="!static"` / `webc:if="static"` there; only reusable
  components need `$data.static`. `note-pageC.compile()` must receive `{ static }` too —
  today only `layoutC` gets data.
- `note-page.webc`: wrap the static-hostile bits in `webc:if="!static"` — the
  `<search>` component, the `<script webc:type="esbuild" src="./live-reload.js">` and
  `<script ... src="./note-runtime.js">` tags, and the `.home-link` anchor. Keep
  `theme-switch` and `theme-runtime.js` unconditionally.
- Do not add a Mermaid browser script in either mode. The shared Markdown renderer emits
  final light/dark SVG before WebC compilation; see section 5.
- Split the inline `<style>` block: the `.note-byline` / sticky / `.note-byline + h1` rules
  stay unconditional; the `.note-copy`, `.note-copy-group` and `.note-copy svg` rules go in
  their own `<style webc:if="!static">` element (WebC conditions the element, not the
  CSS inside it).
- Verify `webc:if` behaves on a component tag (`<search webc:if="!static">`) against the
  installed WebC (0.11.4 per `package.json`, despite `Agents.md` saying 0.8.0); if it does
  not, wrap the tag in a `<template>` or branch in a page-level `webc:setup` instead of
  duplicating the template.
- Header spacing: `.content { padding-top: 4.2rem }` exists for the absolutely positioned
  header; keep the header (theme toggle) and only adjust padding if the search/home-link
  removal leaves it visibly airy — a `webc:if`-selected value is fine, an unconditional
  tweak is preferred.

Remaining drop list for static mode only: `live-reload.js` (needs `/ws`), `note-runtime.js`
(copy buttons + Cmd/Ctrl+P), the whole `<search>` component, and the `.note-copy*` rules.

## 3a. Search must be entirely absent

All of Mote's search lives in `src/server/components/search.webc`: the trigger button, the
modal `<dialog>` markup, the Cmd/Ctrl+K handler, the inline `<script>` that fetches
`/api/search?q=…`, and the scoped CSS with the result-list rendering. Not rendering the
`<search>` tag removes every bit of it, but the plan pins this down because the static page
comes from the same template and a stray `webc:if` would otherwise ship a dead modal that
404s on `file://`:

- In `note-page.webc`, `<search>` keeps its **own** `webc:if="!static"` wrapper so the
  server page cannot lose it and the static page cannot gain it.
- No `/api/search` or `/api/recent-files` URL appears anywhere in the output; nothing in the
  standalone page fetches from the server.
- `defineComponents()` still globs all of `components/**.webc`; that is fine, WebC only
  compiles the components a template actually uses.
- No search shortcuts: `search.webc` owns the only Cmd/Ctrl+K binding and `note-runtime.js`
  (omitted with the copy actions) owns Cmd/Ctrl+P, so the standalone page reserves no key
  bindings.

## 4. Fonts — no `fonts.css` in the standalone page

Emit a Google Fonts link instead of the 30+ self-hosted `@font-face` blocks:

```html
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,100..900;1,100..900&family=Newsreader:ital,wght@0,200..800;1,200..800&family=Source+Code+Pro:ital,wght@0,200..900;1,200..900&display=swap">
```

Families/axes must match what `css/fonts.css` declares (Inter, Newsreader, Source Code
Pro; italic + roman, variable weights). `theme.css`/`notes.css` already fall back to
generic `sans-serif`/`serif`, so an offline render degrades acceptably. In `layout.webc`,
render the CDN tags with `webc:if="static"` and the self-hosted `fonts.css` link (or
its inlined `@font-face` block) with `webc:if="!static"`, so the server path is
unchanged. Same `static` flag as everywhere else — no separate `fonts` flag.

## 5. Server-side Mermaid in every mode

Client-side Mermaid is superseded by [the shared mmdr plan](mermaid-server-side-mmdr.md).
Do not extract theme variables into another browser module and do not add `mermaid-cdn.js`.

- `src/server/mermaid-svg.js` is the single renderer and home for Mote's Mermaid theme
  variables. `md-renderer.js` awaits it for initial live pages, live updates, and standalone
  rendering, so the modes cannot drift.
- Supported fences become inline light/dark SVG before initial layout or websocket markup is
  sent. CSS keyed on `[data-theme]` selects one variant; there is no browser initialize/run
  pass and no `theme-changed` websocket round-trip.
- `live-reload.js` drops its module-scope Mermaid import, diagram processing, and associated
  scroll restoration rather than retaining a second live-only rendering pipeline.
- Converted diagrams make no network request. An unsupported block keeps its fenced source
  visible; any explicitly enabled migration fallback is per block and uses the pinned external
  URL, never the old 12.2 MB inline bundle.

## 6. Theme switching on `file://`

`theme-runtime.js` persists via the `mote-theme` cookie, which `file://` cannot use. Add a
storage shim in that module:

- read: cookie → `localStorage` → `<html data-theme>` (server-rendered `--theme`)
- write: cookie **and** `localStorage`, both wrapped in `try/catch`

`theme:themechange`, `theme-color` meta sync and `aria-pressed` sync stay as-is, so the
existing toggle component works unchanged. This shim is not behind `static`: it is a
no-op on the server (the cookie path wins) and keeps one runtime for both modes.

## 7. Layout tweaks for a file on disk

- `favicon.png` (`/favicon.png?v=2`, 16 KB) — inline as a base64 data URI under
  `webc:if="static"`, keep the `/favicon.png` link otherwise.
- Add `<meta name="generator" content="mote">` (both modes) and keep the note title as
  `<title>`.
- Relative image refs in the note (`![](img.png)`) will break once the HTML moves; document
  this and keep `--embed-images` (base64 data URIs for local images, size-capped) as a
  follow-up option rather than part of this change.

## 8. Tests / docs

- `tests/unit/render.test.js` (node:test, like `md-renderer.test.js`): render a fixture note
  into a temp dir with `{ static: true }` and assert — output **has** `data-note-byline` with
  `Modified ` and the note `<h1>` right below it, and **has no** `data-note-copy` /
  `.note-copy` markup, no `data-note-markdown` / `data-note-path`, no `live-reload` or `/ws`,
  **no `search-dialog` / `search-trigger` / `/api/search`**, has `data-theme-toggle`,
  inlined `--main-bg-color`, `data-theme` from `--theme`, the CDN font URL, inline light/dark
  Mermaid SVG with no Mermaid runtime URL, and a highlighted `<pre class="hljs">`.
- Same test file: render the same file with default context and assert the mirror image
  (copy buttons present, `<search>` present, `live-reload` present, self-hosted font URLs,
  the same server-rendered SVG, and no font/Mermaid CDN URLs) so the single flag cannot
  silently regress the server pages.
- Playwright (`tests/e2e/notes.spec.js`) optional: open the `file://` page, assert toggling
  flips `data-theme` and persists after reload.
- README: add a `## Standalone HTML` section under "Opening a file" with the command and the
  offline/font/image caveats.

## Acceptance criteria

1. `mote render path/to/note.md` writes `path/to/note.html` and prints the path; no server
   running, no config file needed.
2. Opening that file from `file://` shows the note with the same typography/colors as Mote,
   including the sticky "Modified …" line above the title, highlighted code, a working
   light/dark toggle that survives reload, and a rendered mermaid diagram when the note has
   one.
3. The "Modified …" dateline is present; the MD and PATH copy buttons are not, no
   `data-note-copy` / `data-note-markdown` / `data-note-path` attributes are emitted, and
   there is no search UI, search script or `/api/*` request anywhere in the output.
4. Existing server pages are unchanged: same self-hosted fonts, `<search>`, live reload and
   copy buttons — i.e. `static` never leaks into the served output.
