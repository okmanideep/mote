import { createHash } from 'node:crypto'
import { renderMermaid } from 'mmdr-node'
import { escapeHtml } from './format.js'

// Keep these in sync with the browser runtime (standalone-mermaid-runtime.js and
// live-reload.js) so the server-rendered flag and the CDN path look the same.
// `background` is mmdr-only: Mermaid leaves its SVG transparent, while mmdr paints
// a full-bleed rect from this variable. The light copy stays transparent so it sits
// on the page background instead of a white box; dark matches the page colour.
export const MERMAID_THEME_VARIABLES = Object.freeze({
  light: Object.freeze({
    fontFamily: '"Jetbrains Mono", monospace',
    fontSize: '18px',
    background: 'transparent'
  }),
  dark: Object.freeze({
    fontFamily: '"JetBrains Mono", monospace',
    fontSize: '18px',
    background: '#22262C',
    mainBkg: '#282C34',
    primaryBorderColor: '#9AA2B1',
    actorBorder: '#9AA2B1',
    edgeLabelBackground: '#424856'
  })
})

const THEME_NAMES = Object.keys(MERMAID_THEME_VARIABLES)

// Identical diagrams in one note must not share SVG IDs, including the light and
// dark copies that are both present in the document. The occurrence index is part
// of the prefix so the same note still renders byte-identically on every path.
function idPrefix(source, index, theme) {
  const digest = createHash('sha256')
    .update(`${index}\u0000${source}`)
    .digest('hex')
    .slice(0, 12)
  return `mmdr-${digest}-${theme}`
}

/**
 * Render one fenced Mermaid block for both themes.
 *
 * The returned markup contains the light and dark SVGs together; mermaid.css
 * shows only the copy matching <html data-theme>, so switching themes needs no
 * JavaScript, network request, or re-render.
 *
 * @param {string} source Mermaid source without the fence.
 * @param {number} [index] Position of this block in the note, used for unique IDs.
 * @returns {Promise<string>}
 */
export async function renderMermaidBlock(source, index = 0) {
  try {
    const svgs = await Promise.all(THEME_NAMES.map(theme => renderMermaid(source, {
      theme,
      themeVariables: MERMAID_THEME_VARIABLES[theme],
      idPrefix: idPrefix(source, index, theme)
    })))

    const copies = THEME_NAMES.map((theme, i) =>
      `<div class="mmdr-${theme}">${svgs[i]}</div>`
    ).join('')
    return `<div class="mmdr-diagram" data-mermaid-renderer="mmdr">${copies}</div>`
  } catch (error) {
    // A bad diagram keeps its source and must not blank the note or its neighbours.
    console.error(`Could not render Mermaid diagram: ${error.code ?? error.message}`)
    return `<div class="mermaid">${escapeHtml(source)}</div>`
  }
}
