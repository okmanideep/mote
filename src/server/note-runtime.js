// Copy a note's Markdown source or its path to the clipboard, for pasting elsewhere.

const RESET_MS = 1500

const VALUES = {
  markdown: byline => parseMarkdown(byline.dataset.noteMarkdown),
  path: byline => byline.dataset.notePath || null
}

const resetTimers = new WeakMap()

// Delegated: a live update replaces the note's markup, so listeners on the buttons
// themselves would be thrown away with it.
document.addEventListener('click', async event => {
  const button = event.target?.closest?.('[data-note-copy]')
  if (!button) return

  const byline = button.closest('[data-note-byline]')
  const read = VALUES[button.dataset.noteCopy]
  const value = byline && read ? read(byline) : null
  const copied = typeof value === 'string' && await copyText(value)
  showResult(button, copied ? 'Copied' : 'Failed')
})

// Only the label changes, so the icon and the tap target stay put
function showResult(button, text) {
  const label = button.querySelector('[data-note-copy-label]')
  if (!label) return
  label.dataset.idleLabel ??= label.textContent
  label.textContent = text
  clearTimeout(resetTimers.get(button))
  resetTimers.set(button, setTimeout(() => { label.textContent = label.dataset.idleLabel }, RESET_MS))
}

function parseMarkdown(value) {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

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
