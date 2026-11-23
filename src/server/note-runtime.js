// Copy the note's Markdown source to the clipboard for pasting into another tool.

const button = document.querySelector('[data-note-copy]')
const label = button?.querySelector('[data-note-copy-label]')
const source = document.querySelector('[data-note-source]')
const IDLE_LABEL = label?.textContent || 'MD'
let resetTimer

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Tailnet links are served over plain http, where the clipboard API is unavailable
    return legacyCopy(text)
  }
}

function legacyCopy(text) {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '-1000px'
  document.body.append(area)
  area.select()
  let copied = false
  try {
    copied = document.execCommand('copy')
  } catch {
    copied = false
  }
  area.remove()
  return copied
}

function markdownSource() {
  try {
    return JSON.parse(source.dataset.noteSource)
  } catch {
    return null
  }
}

button?.addEventListener('click', async () => {
  const markdown = source ? markdownSource() : null
  const copied = typeof markdown === 'string' && await copyText(markdown)

  // Only the label changes, so the icon and the tap target stay put
  if (label) label.textContent = copied ? 'Copied' : 'Failed'
  clearTimeout(resetTimer)
  resetTimer = setTimeout(() => { if (label) label.textContent = IDLE_LABEL }, 1500)
})
