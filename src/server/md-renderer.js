import MarkdownIt from 'markdown-it'
import MarkdownItChechbox from 'markdown-it-checkbox'
import MarkdownItAnchor from 'markdown-it-anchor'
import hljs from 'highlight.js'
import fs from 'node:fs'
import zigHighlight from './zig-hightlight.js'
import { escapeHtml } from './format.js'

hljs.registerAliases("proto", { languageName: 'protobuf' })
hljs.registerLanguage("zig", zigHighlight)

// Matches only the placeholder emitted by _highlight for a collected Mermaid block.
const MERMAID_SLOT_PATTERN = /<div class="mermaid" data-mermaid-slot="(\d+)"><\/div>/g

function renderer() {
  const md = createMarkdownIt()

  return {
    render: (file) => _renderHTML(md, file),
    renderWithMermaid: (file, renderBlock) => _renderHTMLWithMermaid(file, renderBlock)
  }
}

function createMarkdownIt(mermaidSources = null) {
  let md
  let highlight = (str, lang) => _highlight(md, str, lang, mermaidSources)

  const options = {
    html: true,
    breaks: true,
    linkify: true,
    highlight: highlight
  }

  md = MarkdownIt(options)
    .use(MarkdownItChechbox)
    .use(MarkdownItAnchor)

  return md
}

function _renderHTML(md, file) {
  const markdown = _stripFrontMatter(fs.readFileSync(file).toString())
  const title = _firstHeading(markdown)
  return { content: md.render(markdown), title: title ? title : "Notes", markdown }
}

// Render the Markdown synchronously, then await one Mermaid replacement per
// block. The placeholders keep arbitrary diagram source out of HTML parsing and
// let a single failed block fall back without affecting its neighbours.
async function _renderHTMLWithMermaid(file, renderBlock) {
  const mermaidSources = []
  const md = createMarkdownIt(mermaidSources)
  const markdown = _stripFrontMatter(fs.readFileSync(file).toString())
  const title = _firstHeading(markdown)
  let content = md.render(markdown)

  const blocks = await Promise.all(mermaidSources.map(async (source, index) => {
    try {
      return await renderBlock(source, index)
    } catch (error) {
      console.error(`Could not render Mermaid diagram: ${error.code ?? error.message}`)
      return `<div class="mermaid">${escapeHtml(source)}</div>`
    }
  }))

  content = content.replace(MERMAID_SLOT_PATTERN, (placeholder, index) =>
    blocks[Number(index)] ?? placeholder
  )

  return { content, title: title ? title : "Notes", markdown }
}

function _stripFrontMatter(markdown) {
  // Front matter is only valid when its opening delimiter is the first line.
  // Do not use multiline anchors here: they also match horizontal rules later
  // in an ordinary Markdown document.
  const text = markdown.replace(/^\uFEFF/, '')
  const lines = text.split(/\r?\n/)
  if (!/^---[\t ]*$/.test(lines[0] ?? '')) return markdown

  const closingLine = lines.findIndex((line, index) =>
    index > 0 && /^(?:---|\.\.\.)[\t ]*$/.test(line)
  )
  if (closingLine === -1) return markdown

  return lines.slice(closingLine + 1).join('\n')
}

function _firstHeading(markdown) {
  // get from first line that starts with #
  const lines = markdown.split('\n')
  const headingLine = lines.find(line => line.startsWith('#'))
  if (headingLine) {
    return headingLine.replace(/^#+\s*/, '').trim()
  }

  return null
}

function _highlight(md, str, lang, mermaidSources) {
  if (lang === "mermaid") {
    if (mermaidSources) {
      mermaidSources.push(str)
      return `<div class="mermaid" data-mermaid-slot="${mermaidSources.length - 1}"></div>`
    }
    // browser javascript will replace this with diagram
    return '<div class="mermaid">' + str + '</div>'
  }

  if (lang && hljs.getLanguage(lang)) {
    try {
      return '<pre class="hljs"><code>' +
        hljs.highlight(str, { language: lang, ignoreIllegals: true }).value +
        '</code></pre>';
    } catch (__) { }
  }

  return '<pre class="hljs"><code>' + md.utils.escapeHtml(str) + '</code></pre>';
}

export default renderer()
