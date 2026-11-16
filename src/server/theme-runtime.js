/**
 * Page-level theme runtime.
 *
 * The server renders the saved theme into <html data-theme> from the `mote-theme`
 * cookie (see themeFromRequest in server.js), so nothing here needs to run on load.
 *
 * theme-switch.webc only publishes a bubbling `theme:toggle` event. This script owns
 * the state change, so a page without this include renders correctly but cannot toggle.
 */

// Keep in sync with the theme-color metas in layout.webc.
const THEME_COLORS = { light: '#f7f7f5', dark: '#22262c' }
const COOKIE_NAME = 'mote-theme'
const COOKIE_PATTERN = /(?:^|;\s*)mote-theme=(light|dark)(?:;|$)/
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365
const TOGGLE_SELECTOR = '[data-theme-toggle]'

function currentTheme() {
  const saved = COOKIE_PATTERN.exec(document.cookie)
  if (saved) return saved[1]
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

function syncToggleState(theme) {
  document.querySelectorAll(TOGGLE_SELECTOR).forEach(button => {
    button.setAttribute('aria-pressed', String(theme === 'dark'))
  })
}

function updateTheme(theme) {
  const next = theme === 'dark' ? 'dark' : 'light'
  document.documentElement.dataset.theme = next
  document.cookie = `${COOKIE_NAME}=${next}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax`

  // The server renders one meta without a media attribute; keep it in step.
  const meta = document.querySelector('meta[name="theme-color"]:not([media])')
  if (meta) meta.setAttribute('content', THEME_COLORS[next])

  syncToggleState(next)
  // live-reload.js re-renders mermaid diagrams when the theme changes.
  document.dispatchEvent(new CustomEvent('mote:themechange', { detail: { theme: next } }))
}

document.addEventListener('theme:toggle', () => {
  updateTheme(currentTheme() === 'dark' ? 'light' : 'dark')
})

// A page restored from the back/forward cache keeps its old DOM.
window.addEventListener('pageshow', () => syncToggleState(currentTheme()))

syncToggleState(currentTheme())
