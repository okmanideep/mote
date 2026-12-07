// Load Mermaid only for notes that contain a diagram, and only when one approaches
// the viewport. The variable specifier keeps this runtime URL out of esbuild's bundle.
const MERMAID_URL = 'https://cdn.jsdelivr.net/npm/mermaid@12.3.0/dist/mermaid.esm.min.mjs'
const THEME_VARIABLES = {
  dark: {
    fontFamily: '"Jetbrains Mono", monospace',
    fontSize: '18px',
    background: '#22262C',
    mainBkg: '#282C34',
    primaryBorderColor: '#9AA2B1',
    actorBorder: '#9AA2B1',
    edgeLabelBackground: '#424856'
  },
  light: {
    fontFamily: '"Jetbrains Mono", monospace',
    fontSize: '18px'
  }
}

const diagrams = [...document.querySelectorAll('.mermaid')]
const sources = new WeakMap(diagrams.map(diagram => [diagram, diagram.textContent]))
let mermaidModule
let hasRendered = false

async function renderDiagrams() {
  hasRendered = true
  let mermaid
  try {
    const module = await (mermaidModule ||= import(MERMAID_URL))
    mermaid = module.default
  } catch (error) {
    // A rejected dynamic import otherwise becomes an unhandled rejection. Keep the
    // fenced source visible and allow a later theme change to retry the download.
    mermaidModule = null
    console.warn('Mermaid could not be loaded; leaving the diagram source unchanged.', error)
    return
  }

  const theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  try {
    mermaid.initialize({ startOnLoad: false, theme, themeVariables: THEME_VARIABLES[theme] })
    await mermaid.run({ querySelector: '.mermaid:not([data-processed])' })
  } catch (error) {
    console.error('Mermaid failed to render', error)
  }
}

if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return
    observer.disconnect()
    renderDiagrams()
  }, { rootMargin: '300px' })
  diagrams.forEach(diagram => observer.observe(diagram))
} else {
  renderDiagrams()
}

document.addEventListener('mote:themechange', () => {
  if (!hasRendered) return
  diagrams.forEach(diagram => {
    diagram.removeAttribute('data-processed')
    diagram.textContent = sources.get(diagram)
  })
  renderDiagrams()
})
