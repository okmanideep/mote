// Copy a note's Markdown source or its path to the clipboard, for pasting elsewhere.

const RESET_MS = 1500
const PATH_BUTTON = '[data-note-copy="path"]'
const APPLE = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent)

const VALUES = {
  markdown: byline => parseMarkdown(byline.dataset.noteMarkdown),
  path: byline => byline.dataset.notePath || null
}

const resetTimers = new WeakMap()

// Delegated: a live update replaces the note's markup, so listeners on the buttons
// themselves would be thrown away with it.
document.addEventListener('click', event => {
  const button = event.target?.closest?.('[data-note-copy]')
  if (button) copyFrom(button)
})

// Cmd+P / Ctrl+P opens the print dialog, which is useless for a note, so it copies
// the path. The button carries `aria-keyshortcuts` for both keys, because the
// markup is re-rendered by live updates and cannot hold a per-platform hint.
document.addEventListener('keydown', event => {
  if (!isCopyPathShortcut(event)) return
  event.preventDefault()
  const button = document.querySelector(PATH_BUTTON)
  if (button) copyFrom(button)
})

function isCopyPathShortcut(event) {
  if (event.altKey || event.shiftKey) return false
  if (event.key?.toLowerCase() !== 'p') return false
  // Cmd on Apple keyboards, Ctrl everywhere else, and never the other platform's key.
  return APPLE ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}

async function copyFrom(button) {
  const byline = button.closest('[data-note-byline]')
  const read = VALUES[button.dataset.noteCopy]
  const value = byline && read ? read(byline) : null
  const copied = typeof value === 'string' && await copyText(value)
  showResult(button, copied ? 'Copied' : 'Failed')
}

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
