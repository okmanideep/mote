# WebC best practices

Mote uses `@11ty/webc` 0.11.4. Keep components reusable by colocating their markup, scoped styles, and browser behavior in `.webc` files.

## Mote file names

This is Mote’s naming convention; WebC does not require these suffixes.

- `*-page.webc` holds one page’s content and page-specific components, styles, and scripts. For example, `home-page.webc` builds the homepage content.
- `layout.webc` is the shared outer HTML document. It inserts page markup, optional Markdown content, and the CSS and JavaScript bundles produced by WebC.
- `components/*.webc` holds reusable pieces shared by pages, such as `theme-switch.webc` and `file-list.webc`.

The renderer compiles a page template first, then puts its output into `layout.webc`.

## Where browser behavior belongs

Split component behavior from page behavior. A component that only reports a user action stays dumb and reusable; anything shared or stateful belongs to the page.

- Keep component `<script>`s local: wire listeners with `addEventListener` (never inline handlers such as `onclick`) and only touch the component's own markup.
- Hoist shared or stateful behavior into a page-level runtime script next to the page templates, and include it once per page with `<script webc:type="esbuild" src="./runtime.js"></script>`.
- Let components publish intent as a bubbling `CustomEvent` on the element, and let the page runtime perform the state change. `theme-switch.webc` dispatches `theme:toggle`; `theme-runtime.js` owns the theme state, cookie, `<html data-theme>`, the `theme-color` meta, and `aria-pressed` syncing.
- Prefer server-rendered state over client restoration: the server reads the theme cookie (`themeFromRequest` in `server.js`) and renders `<html data-theme>` in the layout, so no pre-paint script is needed.
- Give wired-up elements a `data-*` hook (for example `data-theme-toggle`) instead of depending on another component's tag structure.
- A script with `webc:type="esbuild"` is bundled as its own IIFE, so relative imports need the transform's resolve dir and shared modules are duplicated per importing script. Keep page runtimes self-contained.

## Other conventions

- Use `<style webc:scoped>` for component styles. WebC rewrites `:host` to the component’s generated class.
- Pass content through component attributes and slots. Use `@text` for escaped text; reserve `@raw` for trusted HTML that is intentionally emitted without escaping or WebC processing.
- In bundler mode, WebC collects component `<script>`, `<style>`, and local stylesheet links into page bundles. Keep the layout bundle outlets marked `webc:keep`.
- In child components, read global data through `$data`; WebC 0.11.0 stopped exposing it as top-level variables to prevent global data from leaking into component data.
- Check the installed WebC version before using newer directives. `webc:setup`, `@attributes`, and dynamic attributes require WebC 0.9.0 or newer; `webc:for`, `webc:elseif`, and `webc:else` require WebC 0.10.0 or newer.

References: [WebC documentation](https://www.11ty.dev/docs/languages/webc/), especially [scoped CSS](https://www.11ty.dev/docs/languages/webc/#webcscoped), [slots](https://www.11ty.dev/docs/languages/webc/#slots), and [bundled CSS and JS](https://www.11ty.dev/docs/languages/webc/#css-and-js-bundler-mode).
