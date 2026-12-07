import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { renderMermaidBlock } from '../../src/server/mermaid-svg.js'
import mdRenderer from '../../src/server/md-renderer.js'
import PageRenderer from '../../src/server/page-renderer-webc.js'

const DIAGRAMS = {
  flowchart: 'flowchart TD\n  A[Start] --> B[Middle]\n  B --> C[End]',
  sequence: 'sequenceDiagram\n  Alice->>Bob: Hello\n  Bob-->>Alice: Hi',
  gantt: 'gantt\n  title A Gantt Chart\n  dateFormat YYYY-MM-DD\n  section Section\n  A task :a1, 2024-01-01, 30d\n  Another task :after a1, 20d'
}

const LABELS = {
  flowchart: ['Start', 'Middle', 'End'],
  sequence: ['Alice', 'Bob', 'Hello'],
  gantt: ['A Gantt Chart', 'A task', 'Another task']
}

let directory

before(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mote-mmdr-'))
})

after(async () => {
  if (directory) await fs.rm(directory, { recursive: true, force: true })
})

function copies(html, theme) {
  const pattern = new RegExp(`class="mmdr-${theme}">(<svg[\\s\\S]*?</svg>)`, 'g')
  return [...html.matchAll(pattern)].map(match => match[1])
}

function ids(svg) {
  return [...svg.matchAll(/ id="([^"]+)"/g)].map(match => match[1])
}

async function withoutErrorLog(callback) {
  const original = console.error
  console.error = () => {}
  try {
    return await callback()
  } finally {
    console.error = original
  }
}

test('renders flowchart, sequence and gantt diagrams for both themes', async () => {
  for (const [name, source] of Object.entries(DIAGRAMS)) {
    const html = await renderMermaidBlock(source, 0)
    assert.match(html, /data-mermaid-renderer="mmdr"/)

    const light = copies(html, 'light')
    const dark = copies(html, 'dark')
    assert.equal(light.length, 1, name)
    assert.equal(dark.length, 1, name)
    // mmdr paints its own full-bleed rect from themeVariables.background; the light
    // copy must stay transparent so the page background shows through.
    assert.match(light[0], /<rect[^>]+fill="transparent"/)
    assert.match(dark[0], /<rect[^>]+fill="#22262C"/)

    for (const label of LABELS[name]) {
      assert.ok(light[0].includes(label), `${name} light diagram is missing ${label}`)
      assert.ok(dark[0].includes(label), `${name} dark diagram is missing ${label}`)
    }

    // Both copies live in one document, so their IDs must not collide.
    const lightIds = ids(light[0])
    assert.ok(lightIds.length > 0)
    assert.ok(lightIds.every(id => !ids(dark[0]).includes(id)))
  }
})

test('repeated renders are byte-identical', async () => {
  const first = await renderMermaidBlock(DIAGRAMS.flowchart, 1)
  const second = await renderMermaidBlock(DIAGRAMS.flowchart, 1)
  assert.equal(first, second)
})

test('the same diagram at two positions gets distinct SVG ids', async () => {
  const first = await renderMermaidBlock(DIAGRAMS.sequence, 0)
  const second = await renderMermaidBlock(DIAGRAMS.sequence, 1)
  assert.equal(ids(copies(first, 'light')[0]).some(id => ids(copies(second, 'light')[0]).includes(id)), false)
})

test('a failed block keeps its escaped source and neighbours still render', async () => {
  const file = path.join(directory, 'mixed.md')
  await fs.writeFile(file, [
    '# Mixed diagrams',
    '',
    'Before the diagrams.',
    '',
    '```mermaid',
    DIAGRAMS.flowchart,
    '```',
    '',
    '```mermaid',
    'this is not mermaid <script>alert(1)</script>',
    '```',
    '',
    '```mermaid',
    DIAGRAMS.gantt,
    '```',
    '',
    'After the diagrams.'
  ].join('\n'))

  const { content } = await withoutErrorLog(() => mdRenderer.renderWithMermaid(file, renderMermaidBlock))

  assert.equal((content.match(/data-mermaid-renderer="mmdr"/g) ?? []).length, 2)
  assert.match(content, /<div class="mermaid">this is not mermaid &lt;script&gt;alert\(1\)&lt;\/script&gt;\n<\/div>/)
  assert.ok(content.includes('Before the diagrams.'))
  assert.ok(content.includes('Start'))
  assert.ok(content.includes('A task'))
  assert.ok(content.includes('After the diagrams.'))
})

test('the note page and mote render embed byte-identical SVGs', async () => {
  const file = path.join(directory, 'shared.md')
  await fs.writeFile(file, [
    '# Shared Diagrams',
    '',
    ...Object.values(DIAGRAMS).flatMap(source => ['```mermaid', source, '```', ''])
  ].join('\n'))

  const renderer = new PageRenderer()
  const notePage = await renderer.render(file, 'light', { mmdr: true })
  const standalone = await renderer.renderStandalone(file, { mmdr: true })

  for (const theme of ['light', 'dark']) {
    assert.equal(copies(notePage, theme).length, 3)
    assert.deepEqual(copies(standalone, theme), copies(notePage, theme))
  }

  assert.doesNotMatch(standalone, /cdn\.jsdelivr\.net\/npm\/mermaid/)
  assert.doesNotMatch(standalone, /mermaid\.initialize/)
})
