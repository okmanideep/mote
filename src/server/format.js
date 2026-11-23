// Shared formatting for note metadata shown on the homepage, in search and in note bylines.

const RELATIVE_TIME_UNITS = [
  { duration: 365 * 24 * 60 * 60 * 1000, suffix: 'y' },
  { duration: 30 * 24 * 60 * 60 * 1000, suffix: 'mo' },
  { duration: 7 * 24 * 60 * 60 * 1000, suffix: 'w' },
  { duration: 24 * 60 * 60 * 1000, suffix: 'd' },
  { duration: 60 * 60 * 1000, suffix: 'h' },
  { duration: 60 * 1000, suffix: 'm' }
]

export function formatAgo(timestamp) {
  const elapsed = Math.max(0, Date.now() - timestamp)
  const unit = RELATIVE_TIME_UNITS.find(candidate => elapsed >= candidate.duration)
  return unit ? `${Math.floor(elapsed / unit.duration)}${unit.suffix} ago` : 'just now'
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character])
}
