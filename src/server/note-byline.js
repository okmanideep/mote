import fs from 'node:fs'
import mdRenderer from './md-renderer.js'
import { escapeHtml, formatAgo } from './format.js'
import { displayPath } from './sources.js'

// The byline belongs to the rendered note, not to the note page template, which is
// compiled once and cached. Live updates re-render the note the same way, so the
// byline and the copyable Markdown stay in step with the file on disk.
export function renderNote(file) {
  const note = mdRenderer.render(file)
  return withByline(file, note)
}

// Live updates and mmdr-enabled pages use the asynchronous Mermaid path; the
// byline stays identical to the sync render.
export async function renderNoteWithMermaid(file, renderBlock) {
  const note = await mdRenderer.renderWithMermaid(file, renderBlock)
  return withByline(file, note)
}

function withByline(file, note) {
  const byline = renderByline(file, note.markdown)
  return byline ? { ...note, content: insertByline(note.content, byline) } : note
}

const COPY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2.5"></rect><path d="M15 6V5.5A2.5 2.5 0 0 0 12.5 3H5.5A2.5 2.5 0 0 0 3 5.5v7A2.5 2.5 0 0 0 5.5 15H6"></path></svg>'
const PATH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.2a2 2 0 0 1 1.6.8l.9 1.2h7.3A2.5 2.5 0 0 1 21 9.5v7A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5z"></path></svg>'

function renderByline(file, markdown) {
  let modified
  try {
    modified = fs.statSync(file).mtimeMs
  } catch {
    return ''
  }

  // Escaped JSON in an attribute keeps the Markdown intact, including quotes and newlines.
  const source = escapeHtml(JSON.stringify(markdown))
  // The short path the homepage and search show, so `~` expands in a shell on paste.
  const notePath = escapeHtml(displayPath(file))
  return [
    `<div class="note-byline" data-note-byline data-note-markdown="${source}" data-note-path="${notePath}">`,
    `<span>Modified ${escapeHtml(formatAgo(modified))}</span>`,
    '<span class="note-copy-group">',
    copyButton('markdown', 'MD', 'Copy note as Markdown', COPY_ICON),
    copyButton('path', 'PATH', 'Copy note path', PATH_ICON, 'aria-keyshortcuts="Meta+P Control+P"'),
    '</span>',
    '</div>'
  ].join('')
}

function copyButton(value, label, description, icon, attributes = '') {
  return `<button class="note-copy" type="button" data-note-copy="${value}" aria-label="${description}" title="${description}"${attributes ? ` ${attributes}` : ''}>${icon}<span data-note-copy-label aria-live="polite">${label}</span></button>`
}

// A sticky bar above the note title: the dateline and the copy actions stay reachable
// while reading a long note.
function insertByline(content, byline) {
  return byline + content
}
