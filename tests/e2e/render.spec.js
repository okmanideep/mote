import { test, expect } from '@playwright/test'
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const cli = path.join(root, 'src/cli/index.js')
let directory
let output
let server
let baseUrl

async function render(input, destination) {
  await execFileAsync(process.execPath, [cli, 'render', input, '-o', destination], { cwd: root })
}

test.beforeAll(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mote-static-e2e-'))
  const input = path.join(directory, 'note.md')
  output = path.join(directory, 'note.html')
  await fs.writeFile(input, `---\ndraft: true\n---\n\n# Markdown Style Guide\n\nA paragraph with a [link](https://example.com).\n\n## Code\n\n\`\`\`js\nconst shared = true\n\`\`\`\n`)
  await render(input, output)

  server = http.createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname
    if (/^\/[^/]+\.html$/.test(pathname)) {
      response.setHeader('Content-Type', 'text/html; charset=utf-8')
      response.end(await fs.readFile(path.join(directory, path.basename(pathname))))
    } else {
      response.writeHead(404)
      response.end()
    }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

test.afterAll(async () => {
  if (server) await new Promise(resolve => server.close(resolve))
  if (directory) await fs.rm(directory, { recursive: true, force: true })
})

test('a static note works from file:// without server assets or APIs', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 })
  const errors = []
  const requests = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('request', request => requests.push(request.url()))

  await page.goto(pathToFileURL(output).href)
  await expect(page).toHaveTitle('Markdown Style Guide')
  await expect(page.locator('.content')).toHaveCSS('width', '750px')
  await expect(page.locator('.content p')).toHaveCSS('font-family', 'Inter, sans-serif')
  await expect(page.locator('h1')).toHaveCSS('font-family', 'Newsreader, serif')
  await expect(page.locator('h2')).toHaveCSS('font-family', 'Newsreader, serif')
  await expect(page.locator('pre code')).toHaveCSS('font-family', '"Source Code Pro", monospace')
  await expect(page.locator('.hljs-keyword')).toHaveCSS('color', 'rgb(198, 120, 221)')
  await expect(page.locator('[data-note-byline], [data-note-markdown], search, a[href="/"]')).toHaveCount(0)
  const scripts = (await page.locator('script').allTextContents()).join('\n')
  expect(scripts).not.toContain('/ws')
  expect(scripts).not.toContain('/api/search')

  const toggle = page.locator('[data-theme-toggle]')
  const toggleBox = await toggle.boundingBox()
  expect(toggleBox.x).toBeGreaterThan(900)
  await toggle.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#22262c')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => page.locator('body').evaluate(body => getComputedStyle(body).backgroundColor)).toBe('rgb(34, 38, 44)')

  expect(errors).toEqual([])
  expect(requests.filter(url => /^https?:/.test(url))).toEqual([])
})

test('the static theme choice survives an HTTP reload without a light-theme response', async ({ page }) => {
  const requests = []
  page.on('request', request => requests.push(request.url()))
  await page.goto(`${baseUrl}/note.html`)
  const toggle = page.locator('[data-theme-toggle]')
  await toggle.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#22262c')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => page.locator('body').evaluate(body => getComputedStyle(body).backgroundColor)).toBe('rgb(34, 38, 44)')

  const paths = requests.map(url => new URL(url).pathname)
  expect(paths.every(path => path === '/note.html' || path === '/favicon.png')).toBe(true)
})

test('a file:// Mermaid flowchart loads from the CDN and follows the theme', async ({ page }) => {
  const input = path.join(directory, 'diagram.md')
  const diagramOutput = path.join(directory, 'diagram.html')
  await fs.writeFile(input, '# Flowchart\n\nBefore the diagram.\n\n```mermaid\nflowchart TD\n  A[Start] --> B[Middle]\n  B --> C[End]\n```\n\nAfter the diagram.\n')
  await render(input, diagramOutput)
  const errors = []
  const requests = []
  const cdnResponses = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => requests.push(request.url()))
  page.on('response', response => {
    if (response.url().startsWith('https://cdn.jsdelivr.net/')) cdnResponses.push(response)
  })
  await page.goto(pathToFileURL(diagramOutput).href)
  await expect(page.locator('.mermaid svg')).toHaveCount(1)
  await expect(page.locator('.mermaid svg .node')).toHaveCount(3)
  await expect(page.locator('.content')).toContainText('Before the diagram.')
  await expect(page.locator('.content')).toContainText('After the diagram.')
  await page.locator('[data-theme-toggle]').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('.mermaid svg .node')).toHaveCount(3)
  expect(errors).toEqual([])

  const externalRequests = requests.filter(url => /^https?:/.test(url))
  expect(externalRequests.length).toBeGreaterThan(0)
  expect(externalRequests.every(url => url.startsWith('https://cdn.jsdelivr.net/npm/mermaid@12.3.0/dist/'))).toBe(true)
  expect(cdnResponses.length).toBeGreaterThan(0)
  expect(cdnResponses.every(response => response.status() < 400)).toBe(true)
  expect(cdnResponses.some(response => response.url().includes('/dist/chunks/'))).toBe(true)
})

test('an HTTP Mermaid flowchart renders the same three nodes', async ({ page }) => {
  const input = path.join(directory, 'http-diagram.md')
  const diagramOutput = path.join(directory, 'http-diagram.html')
  await fs.writeFile(input, '# HTTP Flowchart\n\n```mermaid\nflowchart TD\n  A[Start] --> B[Middle]\n  B --> C[End]\n```\n')
  await render(input, diagramOutput)
  await page.goto(`${baseUrl}/http-diagram.html`)
  await expect(page.locator('.mermaid svg')).toHaveCount(1)
  await expect(page.locator('.mermaid svg .node')).toHaveCount(3)
  await expect(page).toHaveTitle('HTTP Flowchart')
})

test('a sequence diagram loads its relative Mermaid chunks over HTTPS', async ({ page }) => {
  const input = path.join(directory, 'sequence.md')
  const diagramOutput = path.join(directory, 'sequence.html')
  await fs.writeFile(input, '# Sequence\n\n```mermaid\nsequenceDiagram\n  Alice->>Bob: Hello\n  Bob-->>Alice: Hi\n```\n')
  await render(input, diagramOutput)
  const cdnResponses = []
  page.on('response', response => {
    if (response.url().startsWith('https://cdn.jsdelivr.net/')) cdnResponses.push(response)
  })
  await page.goto(pathToFileURL(diagramOutput).href)
  await expect(page.locator('.mermaid svg')).toHaveCount(1)
  await expect(page.locator('.mermaid')).toContainText('Alice')
  await expect(page.locator('.mermaid')).toContainText('Bob')
  expect(cdnResponses.length).toBeGreaterThan(0)
  expect(cdnResponses.every(response => response.url().startsWith('https://cdn.jsdelivr.net/npm/mermaid@12.3.0/dist/'))).toBe(true)
  expect(cdnResponses.every(response => response.status() < 400)).toBe(true)
  expect(cdnResponses.some(response => response.url().includes('/dist/chunks/'))).toBe(true)
})

test('a CDN failure leaves the fenced source and the rest of the note usable', async ({ page }) => {
  const input = path.join(directory, 'offline-diagram.md')
  const diagramOutput = path.join(directory, 'offline-diagram.html')
  await fs.writeFile(input, '# Offline Diagram\n\nThis paragraph must remain.\n\n```mermaid\nflowchart TD; A-->B\n```\n')
  await render(input, diagramOutput)
  await page.route('https://cdn.jsdelivr.net/**', route => route.abort())
  const errors = []
  const warnings = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'warning') warnings.push(message.text())
  })
  await page.goto(pathToFileURL(diagramOutput).href)
  await expect(page.locator('.content')).toContainText('This paragraph must remain.')
  await expect(page.locator('.mermaid')).toContainText('flowchart TD; A-->B')
  await expect(page.locator('.mermaid svg')).toHaveCount(0)
  await expect.poll(() => warnings.some(text => text.includes('Mermaid could not be loaded'))).toBe(true)
  await page.locator('[data-theme-toggle]').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(errors).toEqual([])
})

test('mote render --mmdr embeds flowchart, sequence and gantt SVGs for both themes', async ({ page }) => {
  const input = path.join(directory, 'mmdr-diagrams.md')
  const diagramOutput = path.join(directory, 'mmdr-diagrams.html')
  await fs.writeFile(input, [
    '# Server Rendered Diagrams',
    '',
    'Before the diagrams.',
    '',
    '```mermaid',
    'flowchart TD',
    '  A[Start] --> B[Middle]',
    '  B --> C[End]',
    '```',
    '',
    '```mermaid',
    'sequenceDiagram',
    '  Alice->>Bob: Hello',
    '  Bob-->>Alice: Hi',
    '```',
    '',
    '```mermaid',
    'gantt',
    '  title A Gantt Chart',
    '  dateFormat YYYY-MM-DD',
    '  section Section',
    '  A task :a1, 2024-01-01, 30d',
    '  Another task :after a1, 20d',
    '```',
    '',
    '```mermaid',
    'this is not a mermaid diagram',
    '```',
    '',
    'After the diagrams.'
  ].join('\n'))

  await execFileAsync(process.execPath, [cli, 'render', input, '-o', diagramOutput, '--mmdr'], { cwd: root })
  const html = await fs.readFile(diagramOutput, 'utf8')

  expect(html).not.toContain('cdn.jsdelivr.net/npm/mermaid')
  expect(html).not.toContain('mermaid.initialize')
  expect(html.match(/class="mmdr-diagram"/g)?.length).toBe(3)
  expect(html.match(/class="mmdr-light"/g)?.length).toBe(3)
  expect(html.match(/class="mmdr-dark"/g)?.length).toBe(3)
  expect(html).toContain('this is not a mermaid diagram')

  const requests = []
  const errors = []
  page.on('request', request => requests.push(request.url()))
  page.on('pageerror', error => errors.push(error.message))

  await page.goto(pathToFileURL(diagramOutput).href)
  await expect(page).toHaveTitle('Server Rendered Diagrams')
  await expect(page.locator('.mmdr-diagram')).toHaveCount(3)
  await expect(page.locator('.mmdr-light svg')).toHaveCount(3)
  await expect(page.locator('.mmdr-dark svg')).toHaveCount(3)

  const lightText = await page.locator('.mmdr-light').evaluateAll(nodes => nodes.map(node => node.textContent).join(' '))
  for (const label of ['Start', 'Middle', 'End', 'Alice', 'Bob', 'Hello', 'A Gantt Chart', 'A task', 'Another task']) {
    expect(lightText).toContain(label)
  }
  await expect(page.locator('.content')).toContainText('Before the diagrams.')
  await expect(page.locator('.content')).toContainText('After the diagrams.')
  await expect(page.locator('.mermaid')).toContainText('this is not a mermaid diagram')

  await expect(page.locator('.mmdr-diagram .mmdr-dark').first()).toHaveCSS('display', 'none')
  expect(await page.locator('.mmdr-dark svg rect').first().getAttribute('fill')).toBe('#22262C')
  await page.getByRole('button', { name: 'Toggle color theme' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('.mmdr-diagram .mmdr-dark').first()).toHaveCSS('display', 'block')
  await expect(page.locator('.mmdr-diagram .mmdr-light').first()).toHaveCSS('display', 'none')

  expect(requests.filter(url => /^https?:/.test(url))).toEqual([])
  expect(errors).toEqual([])
})
