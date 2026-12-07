# Plan: Node package for server-side Mermaid

## Expected outcome

Build a small Node package around `../mermaid-rs-renderer.feat-font-file` that turns Mermaid
source into SVG on the server. Live notes, live reload, and `mote render` must all use it.

- Expose one asynchronous API, roughly `renderMermaid(source, options) → Promise<SVG>`.
- Distribute a small JS wrapper plus one package per OS/CPU (and Linux libc where needed).
  Select them with exact-version `optionalDependencies` and `os`/`cpu`/`libc` metadata; ship
  executable binaries and shared fonts, not every binary to every user.
- Require no compiler, system mmdr, lifecycle script, or postinstall/runtime binary download.
  Cached offline installs and `--ignore-scripts` must work. If an optional native package is omitted
  or unsupported, fail clearly with installation/deployment guidance—never silently use an
  unpinned binary from `PATH`.
- Run the resolved binary with asynchronous `spawn`/`execFile`, an argument array, and
  `shell: false`; pass diagram source over stdin. Never block Node's event loop.
- Always pass `--font-file` with pinned static TTFs matching `themeVariables.fontFamily`.
  Never depend on host fonts or enable approximate `fastText` metrics.
- Pin the fork revision, wrapper/platform package versions, binaries, themes, and font hashes.
  Identical inputs must produce byte-identical SVG on macOS and Linux. Verify release archive
  checksums and publish all packages from one release process.
- Return light and dark SVGs for instant theme switching without client rendering.
- Keep text selectable. mmdr does not embed fonts, so Mote must still serve the matching font
  to browsers; non-Latin glyph coverage remains a separate visual-fidelity requirement.
- Isolate failures: invalid/unsupported diagrams retain their source and never blank the note
  or neighboring diagrams.

## Progress

**Complete:** `../mmdr-node` now provides the ESM `renderMermaid()` API, type declarations,
JetBrains Mono font pinning, async process isolation, cache/limits, SVG safety checks, and
macOS-arm64/Linux-x64-gnu tarballs in `../mmdr-node/dist/`.

**Verified:** 24/24 tests and 3/3 consumer checks pass on both hosts; script-disabled and cached
offline installs work; tested light/dark fixtures are byte-identical across macOS and Linux.
See `../mmdr-node/HANDOFF.md` for hashes, measurements, and install commands.

**Integrated (opt-in):** `src/server/mermaid-svg.js` now backs both `?mmdr=true` on note pages
and `mote render --mmdr`. It emits light/dark SVGs per block, keeps failed diagrams as source,
and leaves the CDN path untouched when the flag is absent. Unit tests cover byte-identical
output between the note page and `mote render`; e2e tests cover flowchart, sequence, gantt,
failure isolation, theme switching, live updates, and the absence of CDN requests.

**Still open:** published-registry lockfile behavior, other platforms, browser visual parity,
and non-Latin glyph fidelity. External Mermaid `click` links currently reject as unsafe.

## Next step: integrate into Mote behind a disabled-by-default flag

1. Install the wrapper and appropriate platform tarball locally; do not require a registry for
   development. Add a small shared async `mermaid-svg.js` adapter rather than calling mmdr from
   page code directly.
2. Start with standalone `mote render`: render light/dark SVGs, preserve source on any block
   failure, and keep the existing CDN path as the flag-off/fallback behavior.
3. Add fixture, failure, determinism, and browser tests; compare real notes and measure SVG/HTML
   size and render latency. Decide the non-Latin fallback-font and external-link policies.
4. Once standalone is green, use the same adapter for live notes and reload, then dogfood both
   modes. Publish the package and verify registry lockfiles before release.
5. Enable by default only after the full matrix passes; then remove the browser Mermaid bundle,
   CDN loader, and diagram theme websocket.

## References

- [npm `package.json`: `os`, `cpu`, `libc`, and `optionalDependencies`](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/)
- [Sentry: How to publish binaries on npm](https://blog.sentry.io/publishing-binaries-on-npm/) —
  platform package layout, executable permissions, and missing-binary handling.
- [esbuild PR #1621](https://github.com/evanw/esbuild/pull/1621) — why optional packages are
  preferable to postinstall downloads for proxies, offline installs, and disabled scripts.
- [sharp: installation and cross-platform deployment](https://sharp.pixelplumbing.com/install/#cross-platform)
  — libc selection and the limits of cross-platform lockfiles/package managers.
- [Node.js `child_process`](https://nodejs.org/api/child_process.html) — asynchronous execution
  and shell-injection guidance.

## Done when

Converted notes need no diagram JavaScript or network requests, theme changes need no
re-render, deterministic/font/failure tests pass on both platforms, and real-note review shows
no unacceptable layout or glyph regressions.
