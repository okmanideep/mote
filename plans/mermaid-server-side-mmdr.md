# Plan: server-side Mermaid with mmdr in every mode

Goal: replace client-side Mermaid in **live note pages, live reload, and `mote render`** with
one asynchronous server-side renderer that converts every supported ```mermaid fence to inline
SVG before HTML reaches the browser. Fully converted documents need no runtime JavaScript for
diagrams, no CDN dependency, work offline in standalone output, and produce deterministic
bytes. Unsupported blocks degrade visibly and independently.

This is a plan only. Do not implement mmdr as part of this change. The live server must keep
working until each rollout step is complete.

## 1. Why

Today the live page ships Mermaid even when the note has no diagram. The measured
`publishing-flow.md` response at `/p/...` is **12,263,511 bytes**, including a
**12,237,099-byte script**, although that document has no Mermaid block. Standalone output no
longer bundles Mermaid, but its CDN loader still gives a supposedly self-contained document a
third-party runtime dependency.

Server-rendered SVG removes the bundle and the browser-only update/theme machinery:

- no 12.2 MB inline bundle on ordinary live pages;
- no client initialize/render pass after initial load or live replacement;
- no asynchronous code→SVG height change and associated scroll repair;
- no websocket round-trip to recolor diagrams;
- no CDN outage, version drift, CSP, content-blocker, or offline failure for converted SVG;
- one implementation and one compatibility matrix for live and standalone output.

## 2. Browser hacks this design removes

These are current behaviors, not hypothetical cleanup. Each removal is falsifiable with the
tests in section 11 and the checklist in section 10.

### 2.1 Unconditional 12.2 MB Mermaid bundle

`src/server/live-reload.js` starts with:

```js
import mermaid from 'mermaid'
```

`note-page.webc` includes that module through esbuild for every note, so the resulting bundle
is present even without a Mermaid fence.

**Disappears because:** `md-renderer.js` emits final SVG on the server. The browser live-reload
module retains only websocket/markup behavior and has no Mermaid import, initialization code,
or Mermaid chunks to bundle.

### 2.2 Reinitialize and rerun after every content update

The same file currently does this after fresh markup arrives:

```js
// re processes all mermaid code blocks; the freshly fetched markup has no
// `data-processed` attribute, so every diagram is rendered again
_initialize(false)
await mermaid.run({ querySelector: '.mermaid' })
```

Freshly fetched markup has no browser-assigned `data-processed`, so every diagram is parsed and
laid out again in the reader's browser.

**Disappears because:** the fetched markup already contains final SVG. Inserting
`contentDiv.innerHTML = payload.data.content` is the complete update; there is no client render
pass, `data-processed` state, `_initialize()`, or `_onContentChange()`.

### 2.3 Scroll restoration around asynchronous code→SVG swaps

The `update` handler saves `scrollTop`/`scrollHeight`, computes `isAtEnd`, and later says:

```js
// normally we don't have to do this, but since the mermaid diagrams
// are processed and swapped(code -> svg) on the browser, there is
// that occurs after scrolling past one or more diagrams
setTimeout(() => {
  document.documentElement.scrollTop = document.documentElement.scrollHeight - windowHeight
})
```

It also restores the previous scroll position for readers who were not at the end.

**Disappears because:** inline SVG has its final dimensions when the markup is inserted. There
is no later diagram layout pass that changes document height, so this diagram-specific scroll
dance and timer are deleted rather than moved. Ordinary Markdown edits can still change content
height naturally, but Mermaid no longer causes a second, asynchronous height change.

### 2.4 Full-note websocket re-render just to change theme

The client currently contains:

```js
/*
* Refetching markdown content to re-render mermaid diagrams in the new theme
* Hacky, but works 🤷
*/
ws.send(JSON.stringify({type: 'theme-changed'}))
```

`src/server/live-updates.js` answers with:

```js
if (JSON.parse(message.toString()).type === 'theme-changed') sendUpdate(true)
```

That forces Markdown and every diagram through a full server render merely to recolor an SVG.

**Disappears because:** both theme variants are already in the DOM and `[data-theme]` CSS alone
selects one. Toggling the theme sends no websocket message and fetches no replacement note.

## 3. One renderer and one integration path for all modes

Add `src/server/mermaid-svg.js` as the only module that knows how to turn Mermaid source into
themed SVG. It owns:

- mmdr invocation and version/configuration pinning;
- validation/sanitization and size/time limits;
- source/version/theme cache entries and in-flight request coalescing;
- light/dark wrapper markup or adaptive SVG output;
- a structured unsupported/error result so `md-renderer.js` can preserve the source.

Move the duplicated `THEME_VARIABLES` currently in `live-reload.js` and
`standalone-mermaid-runtime.js` into this module (or a single configuration imported only by
it). There must be no separate live and standalone theme maps.

`src/server/md-renderer.js` is the single consumer used by both modes:

```text
initial live request ─┐
live file update ─────┼─> mdRenderer.render(file) ─> mermaid-svg.js ─> final note HTML
standalone render ────┘                                      ├─> note-byline.js / live layout
                                                             └─> renderStandalone()
```

In particular:

- `note-byline.js` / `renderNote()` uses the same async `mdRenderer.render()` for initial live
  pages and every live update, then adds the existing byline; it does not invoke mmdr itself.
- `page-renderer-webc.js` awaits `renderNote()` for live pages and awaits the same Markdown
  renderer in `renderStandalone()`. Only layout and included assets differ by mode.
- `server.js` awaits the renderer when it reads a note title for recent-file bookkeeping; it
  must not retain a separate synchronous Mermaid path.
- No mode gets its own Mermaid theme, parser, cache, or fallback markup.

MarkdownIt's highlight callback is synchronous, while the recommended mmdr adapter is async.
Use a two-pass render inside `md-renderer.js`: `_highlight()` records each Mermaid source and
returns a unique, non-rendering placeholder; after `md.render()`, await the bounded adapter for
all unique blocks and replace placeholders with dual-theme SVG or visible source fallback.
Then return `{ content, title, markdown }` as today. Never mutate shared renderer state between
files; pass the collected blocks through the individual render invocation.

## 4. What mmdr is, and what is verified

[mmdr / `mermaid-rs-renderer`](https://github.com/1jehuang/mermaid-rs-renderer) is a native
Rust Mermaid parser, layout engine, and SVG/PNG renderer. Its CLI can read a diagram from
stdin and write SVG to stdout (`mmdr -i - -e svg`), so rendering does not require Chromium,
Node, or Puppeteer inside mmdr.

The following is based on the upstream README and source inspected for this plan. mmdr was
not installed or executed for this research; claims not directly present in those sources are
marked unverified.

- **Diagram types:** the [upstream support table](https://github.com/1jehuang/mermaid-rs-renderer#diagram-types)
  advertises 23 types: flowchart, sequence, class, state, ER, pie, XY chart, quadrant,
  Sankey, gantt, timeline, journey, kanban, C4, block, architecture, requirement, mindmap,
  git graph, ZenUML, packet, radar, and treemap. Compare this with the canonical
  [Mermaid.js syntax reference](https://mermaid.js.org/intro/syntax-reference.html).
  Coverage of all Mermaid.js 12.3.0 types, dialect details, directives, plugins, and click
  handlers is **unverified** and must not be inferred from the count. Upstream explicitly
  warns that visual output may not yet match mermaid-cli in all cases.
- **Themes:** [`src/theme.rs`](https://github.com/1jehuang/mermaid-rs-renderer/blob/master/src/theme.rs)
  implements default/base, dark, forest, neutral, and modern presets; the README documents
  Mermaid-like `themeVariables` configuration. Compatibility with every Mote theme variable
  and every diagram type is **unverified** until the fixture matrix passes.
- **Text wrapping:** [`src/layout/text.rs`](https://github.com/1jehuang/mermaid-rs-renderer/blob/master/src/layout/text.rs)
  contains width-based wrapping and tests for long labels, oversized tokens, and Unicode
  boundaries. This verifies that wrapping code exists, not that wrapping matches Mermaid.js
  across diagram types. Font-dependent line breaks remain a compatibility test item. The
  optional `fastText` path uses approximate ASCII metrics and should not be enabled without
  visual tests, especially for non-latin labels.
- **CSS-driven SVG theming:** documented `currentColor` or CSS-custom-property output was not
  found. Whether emitted SVG can safely be rewritten to one theme-adaptive SVG is
  **unverified**; the decision in section 7 therefore uses two themed SVGs.
- **Distribution:** the README documents cargo, Homebrew, Scoop, AUR, and Nix installation.
  Prebuilt binary availability, checksums, supported architectures, and the exact release to
  pin are **unverified**. Official napi-rs or WASM packaging was also not verified.

A rollout gate is a compatibility matrix built from notes Mote actually renders, not just
upstream's list. Pin the mmdr release after that evaluation.

## 5. Integration options and decision

### 5a. Async `mmdr` subprocess — recommended first implementation

Use `execFile`/`spawn` without a shell, pass one block on stdin, and read SVG from stdout. This
is the smallest integration and needs no Rust build toolchain when a compatible binary is
already installed. It requires `mmdr` on `PATH`, a pinned version, verified platform packages
or checksum-verified installation instructions, and a clear missing-binary fallback.

**Decision: asynchronous spawn, not `spawnSync`.** A synchronous subprocess per diagram would
block Node's event loop during initial live requests and file-watch updates, delaying every
other reader. Async rendering does not block unrelated requests and permits bounded parallel
light/dark renders. Set per-process timeout, stdout/stderr caps, and a small global concurrency
limit; never execute diagram text as shell input.

### 5b. napi-rs in-process binding — profile-driven alternative

A [napi-rs](https://napi.rs/) addon could remove process startup and IPC. Use its async worker
API rather than moving blocking work onto Node's main thread. It adds a Rust/Node ABI, native
compilation, and per-platform prebuild distribution. Switch only if measured uncached P95
latency or process overhead justifies that complexity; the cache/API in `mermaid-svg.js` should
hide the backend change from both modes.

### 5c. WASM — research spike only

A Rust/WASM backend could avoid native executables while retaining server-side rendering.
However, an official supported WASM package was not verified. Target support, font loading and
metrics, package size, async integration, and Node compatibility would be new engineering.
Do not choose it before the binary adapter validates fidelity and performance.

## 6. Latency, async call sites, and caching

An uncached diagram requires one subprocess per theme (two for the chosen dual-SVG design).
Each live response or update must wait for those processes before it can return final SVG; the
cost is process startup plus mmdr parse/layout/render time. Do not treat upstream library
benchmarks as CLI request-time measurements. Record uncached/cached P50 and P95 for one and
many diagrams, cap concurrent processes, and keep unrelated requests responsive.

Avoid that cost on every request with a **bounded cache** in `mermaid-svg.js`:

- Key successful SVG by a hash of **diagram source + mmdr version + theme**. Include the Mote
  theme-config/font fingerprint as part of the renderer configuration version so a config
  change cannot reuse stale geometry or colors.
- Cache light and dark independently, coalesce identical in-flight promises, and bound both
  entry count and total SVG bytes. Do not permanently cache transient spawn/CDN-like failures;
  deterministic unsupported syntax may have a short bounded negative-cache entry.
- For live reload, invalidate the per-file rendered-note memo when the file's `mtimeMs` changes.
  The next render reparses the Markdown; unchanged diagram sources still hit the global
  source/version/theme cache, while edited sources naturally produce new keys. Do not key only
  on path+mtime, which would miss cross-file reuse.

`renderNote()` and `mdRenderer.render()` become async. `page-renderer-webc.js` already has
async page methods and simply awaits them. `attachLiveUpdates()` must await `renderNote()` and
serialize/coalesce file-watch notifications so overlapping renders cannot send an older result
after a newer one; close/error handling stays intact. The `force` parameter and
`theme-changed` message branch disappear with hack #4. Standalone rendering remains async and
uses the same cache API.

## 7. Theming without a round-trip

Emit **two SVGs per supported diagram**, one rendered with Mote's light variables and one with
its dark variables, inside stable wrappers:

```html
<div class="mermaid mermaid-static">
  <div class="mermaid-light">…light SVG…</div>
  <div class="mermaid-dark">…dark SVG…</div>
</div>
```

CSS keyed on `[data-theme]` displays exactly one variant. Hidden SVG must not affect layout;
the visible variant has final dimensions at insertion. Initial server-rendered theme,
pre-paint standalone restoration, and later theme toggles therefore require no diagram
JavaScript and no websocket message.

The tradeoff is approximately **2× SVG bytes per diagram**, but each simple SVG should be only
a few KB. That is preferable to client re-rendering and negligible beside the removed 12.2 MB
bundle. Revisit one adaptive SVG only if a spike proves mmdr preserves safe `currentColor`/CSS
custom properties for text, edges, backgrounds, and every required diagram type.

## 8. Per-block fallback and SVG safety

Fallback is independent for every block **in both modes**. Unsupported syntax, a missing
binary, timeout, non-zero exit, malformed/unsafe SVG, or an output-limit breach must never
blank the note or other diagrams. Keep that block's fenced Mermaid source visible in a bounded
`<pre><code>` presentation and log a diagnostic. Successfully converted neighbors remain SVG.

Default fallback requires no browser Mermaid. During migration, an explicit opt-in may load the
pinned `https://cdn.jsdelivr.net/npm/mermaid@12.3.0/dist/mermaid.esm.min.mjs` URL for only the
unsupported block, including in the live page. Such a loader must use a runtime variable
`import()`, be near-viewport/on-demand, and never become a module-scope import or inline
bundle. Its theme re-render, if enabled, is local to that block and must not use the deleted
`theme-changed` websocket protocol. Failure leaves the source visible without an unhandled
rejection. Fully supported notes contain no fallback loader.

Treat mmdr output as untrusted: reject scripts, event handlers, external resource references,
and unexpected markup; namespace IDs to prevent collisions between inline SVGs. Preserve the
original source until a complete validated result exists.

## 9. Determinism and size budget

Pin mmdr, theme configuration, and a mmdr-supported font/metrics setup. System-font discovery
can change line breaks and geometry between hosts. Cross-machine determinism with Mote's woff2
assets is **unverified** and is a rollout blocker; do not silently enable approximate
`fastText` metrics to hide it.

Measure flowchart, sequence, and gantt fixtures before rollout. Targets:

- Live `publishing-flow.md` (no diagram): from **12,263,511 bytes** to ordinary document size,
  with a regression budget of **<100 KiB** for the current small fixture.
- Standalone non-diagram baseline: approximately **648 KiB** with inlined latin fonts.
- Each supported diagram: baseline plus two small SVGs, normally a few KB each and tens of KB
  at most for simple fixtures, with zero diagram network requests.

Keep defensive renderer output caps and record actual SVG, live HTML, and standalone HTML
sizes in the implementation PR.

## 10. Removal checklist

Complete these only after the shared renderer and fixture matrix are green:

- [ ] Delete the module-scope `mermaid` import, browser `THEME_VARIABLES`, `_initialize()`,
  `_onContentChange()`, and all `mermaid.run()` calls from `src/server/live-reload.js`.
- [ ] Remove the scrollTop/scrollHeight/isAtEnd/setTimeout restoration block from the live
  `update` handler; verify diagram edits have no post-insertion SVG layout pass.
- [ ] Delete the client `mote:themechange` → `{type:'theme-changed'}` websocket send and the
  `theme-changed` / forced `sendUpdate(true)` branch in `src/server/live-updates.js`.
- [ ] Delete `src/server/standalone-mermaid-runtime.js` and its path/cache/conditional append
  logic in `page-renderer-webc.js` once the opt-in migration loader is retired.
- [ ] Drop the `mermaid` npm dependency after the live import is gone. An external-URL opt-in
  fallback does not need the npm package; keep it only if the explicitly retained fallback
  implementation actually imports it.
- [ ] Confirm live HTML and standalone HTML contain no `node_modules/mermaid` or `init_chunk_`
  markers, no 12.2 MB script, and no theme websocket traffic.

## 11. Tests

### Shared renderer and unit coverage

- Test successful async stdout conversion, concurrency limits, in-flight coalescing, cache key
  separation by source/renderer version/theme/config, bounded eviction, and mtime invalidation
  of the per-file live memo.
- Cover missing binary, non-zero exit, timeout, malformed/unsafe SVG, output limits, and one
  failed block beside a successful block. Render twice in the pinned environment to check
  deterministic output.
- Add flowchart, sequence, and gantt fixtures with structural assertions and visual review;
  include long and non-latin labels to exercise text wrapping.

### Live mode

- Assert the no-diagram live fixture is **<100 KiB** and contains no Mermaid bundle/chunk
  markers. A supported diagram adds only document/SVG bytes, not a megabyte-scale script.
- In the live-reload browser test, edit a Mermaid fence and assert the inline SVG updates after
  the ordinary update message. Assert no `mermaid.initialize`/`mermaid.run` client pass and no
  diagram-specific `setTimeout` scroll restoration.
- Toggle light/dark and assert the other pre-rendered SVG becomes visible. Instrument websocket
  sends and note requests to prove there is no `theme-changed` message, forced note update, or
  theme round-trip.
- Verify scrolling around a diagram edit without the removed repair timer.

### Standalone mode

- Render flowchart, sequence, and gantt notes; assert inline SVG exists at load from `file://`
  and HTTP with the browser offline and **zero diagram network requests**. Theme toggling only
  changes CSS visibility.
- Confirm no `standalone-mermaid-runtime.js` script or CDN request remains after migration.

### Fallback in both modes

- Include two blocks where only one is supported. Its SVG must remain intact while the other
  keeps visible fenced source. Choose the real unsupported fixture from the pinned support
  matrix; the exact type is currently **unverified**, so also force adapter failure in unit
  tests to keep fallback coverage as mmdr gains types.
- If opt-in CDN fallback is enabled, assert that only the unsupported block loads the pinned
  HTTPS module, no inline Mermaid bundle returns, and CDN failure causes no unhandled rejection.
- Run the complete existing unit/live/render browser suites after each rollout stage.

## 12. Rollout

1. **Spike and pin:** select a candidate mmdr release; verify real-note type coverage, visual
   fidelity, wrapping, fonts/determinism, SVG safety, themes, binary distribution, and async
   uncached latency. Record unsupported dialects explicitly.
2. **Shared opt-in backend:** introduce `mermaid-svg.js` behind one common
   `MOTE_MERMAID_RENDERER=mmdr` setting read at process entry for both server and CLI. Pass it
   explicitly to the shared Markdown renderer; do not fork behavior by live/static mode.
3. **Delete live hacks:** after live fixtures pass, remove the bundle, browser render pass,
   scroll repair, and theme websocket protocol in the same rollout stage. This proves the new
   architecture rather than retaining the old hacks as a permanent second pipeline.
4. **Migrate standalone:** switch standalone to the same async Markdown result and dual-theme
   SVG. Retain the current CDN loader temporarily only as an explicit per-block migration
   fallback, never for successfully converted blocks.
5. **Dogfood and make default:** compare actual notes, cached/uncached latency, deterministic
   bytes, and sizes. Make mmdr the common default only when required types and distribution
   are ready; keep visible-source fallback at every stage.
6. **Remove legacy:** delete `standalone-mermaid-runtime.js` and the `mermaid` dependency when
   coverage permits. Retain only a deliberately opt-in pinned-URL fallback if product policy
   requires it; otherwise remove client Mermaid entirely.
