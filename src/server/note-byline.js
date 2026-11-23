import fs from 'node:fs'
import mdRenderer from './md-renderer.js'
import { escapeHtml, formatAgo } from './format.js'

// The byline belongs to the rendered note, not to the note page template, which is
// compiled once and cached. Live updates re-render the note the same way, so the
// byline and the copyable Markdown stay in step with the file on disk.
export function renderNote(file) {
  const note = mdRenderer.render(file)
  const byline = renderByline(file, note.markdown)
  return byline ? { ...note, content: insertByline(note.content, byline) } : note
}

function renderByline(file, markdown) {
  let modified
  try {
    modified = fs.statSync(file).mtimeMs
  } catch {
    return ''
  }

  // Escaped JSON in an attribute keeps the Markdown intact, including quotes and newlines.
  const source = escapeHtml(JSON.stringify(markdown))
  return [
    `<div class="note-byline" data-note-source="${source}">`,
    `<span>Modified ${escapeHtml(formatAgo(modified))}</span>`,
    '<button class="note-copy" type="button" data-note-copy aria-label="Copy note as Markdown" title="Copy note as Markdown">',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2.5"></rect><path d="M15 6V5.5A2.5 2.5 0 0 0 12.5 3H5.5A2.5 2.5 0 0 0 3 5.5v7A2.5 2.5 0 0 0 5.5 15H6"></path></svg>',
    '<span data-note-copy-label>MD</span>',
    '</button>',
    '</div>'
  ].join('')
}

// A sticky bar above the note title: the dateline and the copy action stay reachable
// while reading a long note.
function insertByline(content, byline) {
  return byline + content
}
