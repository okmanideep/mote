import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const cli = path.join(root, 'src/cli/index.js')
let directory
let output
let html
let stdout

before(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mote-render-test-'))
  const input = path.join(directory, 'showcase.md')
  output = path.join(directory, 'published.html')
  await fs.writeFile(input, `---\ndraft: true\n---\n\n# Static & Shared\n\nA paragraph with **bold** text.\n\n\`\`\`js\nconst shared = true\n\`\`\`\n`)
  const result = await execFileAsync(process.execPath, [cli, 'render', input, '-o', output], { cwd: root })
  stdout = result.stdout
  html = await fs.readFile(output, 'utf8')
})

after(async () => {
  if (directory) await fs.rm(directory, { recursive: true, force: true })
})

test('render command writes the requested file and prints its absolute path', () => {
  assert.equal(stdout, `${output}\n`)
  assert.match(html, /^<!doctype html>/)
  assert.match(html, /<title>Static &amp; Shared<\/title>/)
  assert.ok(html.includes('<h1 id="static-%26-shared" tabindex="-1">Static &amp; Shared</h1>'))
  assert.doesNotMatch(html, /draft: true/)
})

// WebC only bundles <link>/<script> sources inside process.cwd(), so a render that inherited
// the caller's directory used to fail unless it was the checkout (or one of its parents).
test('render works from a working directory outside the Mote checkout', async () => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'mote-render-outside-'))
  try {
    await fs.writeFile(path.join(cwd, 'outside.md'), '# Outside\n')
    const { stdout: printed } = await execFileAsync(process.execPath, [cli, 'render', 'outside.md'], { cwd })
    const expected = path.join(await fs.realpath(cwd), 'outside.html')
    assert.equal(printed, `${expected}\n`)
    const outsideHtml = await fs.readFile(expected, 'utf8')
    assert.match(outsideHtml, /<h1 id="outside" tabindex="-1">Outside<\/h1>/)
    assert.equal(outsideHtml.match(/data:font\/woff2;base64,/g)?.length, 6)
  } finally {
    await fs.rm(cwd, { recursive: true, force: true })
  }
})

test('standalone output inlines six latin fonts and stays below the size budget', () => {
  assert.equal(html.match(/@font-face/g)?.length, 6)
  assert.equal(html.match(/data:font\/woff2;base64,/g)?.length, 6)
  assert.equal(html.match(/<style[ >]/g)?.length, 1)
  assert.doesNotMatch(html, /url\(\/fonts\//)
  assert.ok(Buffer.byteLength(html) < 700 * 1024)
})

test('standalone output omits the server shell and Mermaid by default', () => {
  assert.doesNotMatch(html, /data-note-byline|data-note-markdown|<search[ >]/)
  assert.doesNotMatch(html, /href="\/"|\/api\/search|new WebSocket/)
  assert.doesNotMatch(html, /mermaid\.initialize|cdn\.jsdelivr\.net\/npm\/mermaid/)
  assert.match(html, /<link rel="icon" type="image\/png" href="\/favicon\.png\?v=2">/)
  assert.match(html, /theme:toggle/)
  assert.match(html, /prefers-color-scheme: dark/)
})

test('a Mermaid block adds only the pinned CDN loader, not the Mermaid bundle', async () => {
  const input = path.join(directory, 'diagram.md')
  const diagramOutput = path.join(directory, 'diagram.html')
  await fs.writeFile(input, '# Diagram\n\n```mermaid\ngraph TD; A-->B\n```\n')
  await execFileAsync(process.execPath, [cli, 'render', input, '-o', diagramOutput], { cwd: root })
  const diagramHtml = await fs.readFile(diagramOutput, 'utf8')
  assert.ok(diagramHtml.includes('<div class="mermaid">graph TD; A-->B\n</div>'))
  assert.ok(diagramHtml.includes('MERMAID_URL = "https://cdn.jsdelivr.net/npm/mermaid@12.3.0/dist/mermaid.esm.min.mjs"'))
  assert.match(diagramHtml, /import\(MERMAID_URL\)/)
  assert.match(diagramHtml, /mermaid\.initialize/)
  assert.doesNotMatch(diagramHtml, /node_modules\/mermaid|init_chunk_/)
  assert.ok(Buffer.byteLength(diagramHtml) < 700 * 1024)
  assert.ok(Math.abs(Buffer.byteLength(diagramHtml) - Buffer.byteLength(html)) < 20 * 1024)
})
