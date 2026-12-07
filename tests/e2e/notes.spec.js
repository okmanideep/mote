import { test, expect } from '@playwright/test'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { displayPath } from '../../src/server/sources.js'
import { startFixture } from './server.fixture.js'

let dir
let server

test.beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mote-e2e-'))
  await fs.writeFile(path.join(dir, 'welcome.md'), '# Welcome\n\nHello from Mote.')
  await fs.writeFile(path.join(dir, 'long.md'), `# Long note\n\n${Array.from({ length: 45 }, (_, index) => `Paragraph ${index + 1}: enough content to make this note scroll on screen.`).join('\n\n')}`)
  server = await startFixture(dir)
})
test.afterAll(async () => {
  await server?.close()
  if (dir) await fs.rm(dir, { recursive: true, force: true })
})

test('serves and renders a markdown note in the browser', async ({ page }) => {
  await page.goto(`${server.url}/welcome`)
  await expect(page).toHaveTitle('Welcome')
  await expect(page.locator('.content h1')).toHaveText('Welcome')
  // The note title and the byline above it must stay clear of the absolute header
  const headingMargins = await page.locator('.content h1').evaluate(element => {
    const style = getComputedStyle(element)
    return { top: element.getBoundingClientRect().top, bottom: parseFloat(style.marginBottom) }
  })
  expect(headingMargins.top).toBeGreaterThan(65)
  expect(headingMargins.bottom).toBeLessThan(20)
  await expect(page.locator('.content')).toContainText('Hello from Mote.')
  const themeToggle = page.getByRole('button', { name: 'Toggle color theme' })
  await expect(themeToggle).toBeVisible()
  await expect(themeToggle).toHaveCSS('opacity', '0.55')
  await expect(themeToggle.locator('.sun-icon')).toBeVisible()
  await expect(themeToggle.locator('.moon-icon')).toBeHidden()
  await expect(themeToggle).toHaveAttribute('aria-pressed', 'false')
  await expect(themeToggle).toHaveCSS('-webkit-tap-highlight-color', 'rgba(0, 0, 0, 0)')
  await expect(themeToggle).toHaveCSS('width', '44px')
  const expectIconCentered = async () => {
    const offset = await page.evaluate(() => {
      const button = document.querySelector('theme-switch button')
      const icon = [...button.querySelectorAll('svg')].find(svg => svg.getBoundingClientRect().width > 0)
      const buttonRect = button.getBoundingClientRect()
      const iconRect = icon.getBoundingClientRect()
      const glyph = icon.querySelector('path').getBBox()
      const scale = iconRect.width / 24
      return {
        x: iconRect.x + (glyph.x + glyph.width / 2) * scale - (buttonRect.x + buttonRect.width / 2),
        y: iconRect.y + (glyph.y + glyph.height / 2) * scale - (buttonRect.y + buttonRect.height / 2)
      }
    })
    expect(Math.abs(offset.x)).toBeLessThan(1)
    expect(Math.abs(offset.y)).toBeLessThan(1)
  }
  // The visible glyph, not just its viewBox, must sit in the button's center.
  await expectIconCentered()
  await expect(page.locator('theme-switch')).toHaveCSS('position', 'static')
  await themeToggle.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(themeToggle).toHaveAttribute('aria-pressed', 'true')
  await expect(themeToggle.locator('.sun-icon')).toBeHidden()
  await expect(themeToggle.locator('.moon-icon')).toBeVisible()
  await expectIconCentered()
  const homeLink = page.getByRole('link', { name: 'Mote home' })
  await expect(homeLink).toBeVisible()
  await expect(homeLink).toHaveAttribute('href', '/')
  await expect(homeLink.locator('img')).toBeVisible()
  await expect(homeLink.locator('img')).toHaveAttribute('src', '/favicon.png?v=2')
  await expect(homeLink.locator('img')).toHaveCSS('width', '28px')
  await expect(themeToggle.locator('.sun-icon')).toHaveCSS('width', '24px')
  const controlCenters = await page.evaluate(() => {
    const logo = document.querySelector('.home-link img').getBoundingClientRect()
    const theme = document.querySelector('theme-switch button').getBoundingClientRect()
    return { logo: logo.top + logo.height / 2, theme: theme.top + theme.height / 2 }
  })
  expect(Math.abs(controlCenters.logo - controlCenters.theme)).toBeLessThan(1)
  const contentTopPadding = await page.locator('.content').evaluate(element => parseFloat(getComputedStyle(element).paddingTop))
  expect(contentTopPadding).toBeGreaterThan(12)
  await homeLink.click()
  await expect(page).toHaveURL(`${server.url}/`)
  await expect(page.getByRole('heading', { name: 'mote' })).toBeVisible()
  await expect(page.locator('[data-recent-list="viewed"] li').first().locator('span')).toHaveText('Welcome')
})

test('updates an open note when its markdown file changes', async ({ page, context }) => {
  const notePath = path.join(dir, 'live-update.md')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.url })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const websocket = page.waitForEvent('websocket')
  try {
    await fs.writeFile(notePath, '# Before edit\n\nOriginal text.')
    await page.goto(`${server.url}/live-update`)
    await expect(page.locator('.content')).toContainText('Original text.')
    const socket = await websocket
    const socketUrl = new URL(socket.url())
    expect(socketUrl.pathname).toBe('/ws')
    expect(socketUrl.searchParams.get('path')).toBe('/live-update')
    // This marker would disappear if the update reloaded the document.
    await page.evaluate(() => { window.liveUpdateMarker = true })
    await fs.writeFile(notePath, '# After edit\n\nUpdated text from disk.')
    await expect(page).toHaveTitle('After edit')
    await expect(page.locator('.content h1')).toHaveText('After edit')
    await expect(page.locator('.content')).toContainText('Updated text from disk.')
    await expect(page.locator('.content')).not.toContainText('Original text.')
    expect(await page.evaluate(() => window.liveUpdateMarker)).toBe(true)
    // The copy actions are delegated, so they survive the markup swap
    await page.getByRole('button', { name: 'Copy note as Markdown' }).click()
    await expect(page.locator('[data-note-copy-label]').first()).toHaveText('Copied')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Updated text from disk.')
    expect(errors).toEqual([])
  } finally {
    await page.close()
    await fs.rm(notePath, { force: true })
  }
})

test('copies the note as Markdown and as a path', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.url })
  await page.goto(`${server.url}/welcome`)

  const markdownButton = page.getByRole('button', { name: 'Copy note as Markdown' })
  const pathButton = page.getByRole('button', { name: 'Copy note path' })
  const label = button => button.locator('[data-note-copy-label]')
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText())
  const left = button => button.evaluate(element => element.getBoundingClientRect().left)

  await expect(page.locator('.note-byline')).toContainText('Modified')
  await expect(label(markdownButton)).toHaveText('MD')
  await expect(label(pathButton)).toHaveText('PATH')
  // Both buttons must stay 44px tall: the padding, not a border, provides the target.
  expect(await pathButton.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)

  // The row is right-aligned, so a label that grows while reporting only extends
  // leftwards and leaves the neighbouring button where it was.
  const pathLeft = await left(pathButton)
  await markdownButton.click()
  await expect(label(markdownButton)).toHaveText('Copied')
  expect(Math.abs(await left(pathButton) - pathLeft)).toBeLessThan(1)
  expect(await clipboard()).toBe('# Welcome\n\nHello from Mote.')

  await pathButton.click()
  await expect(label(pathButton)).toHaveText('Copied')
  expect(await clipboard()).toBe(displayPath(path.join(dir, 'welcome.md')))

  // Cmd+P on Apple keyboards, Ctrl+P everywhere else, copies the path instead of
  // letting the browser open the print dialog.
  await expect(label(pathButton)).toHaveText('PATH')
  await page.evaluate(async () => {
    await navigator.clipboard.writeText('')
    window.shortcutPrevented = null
    document.addEventListener('keydown', event => {
      // The modifier keydown arrives first; only the `p` press is the shortcut.
      if (event.key.toLowerCase() === 'p') window.shortcutPrevented = event.defaultPrevented
    })
  })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+p' : 'Control+p')
  await expect(label(pathButton)).toHaveText('Copied')
  expect(await clipboard()).toBe(displayPath(path.join(dir, 'welcome.md')))
  expect(await page.evaluate(() => window.shortcutPrevented)).toBe(true)
})

test('returns 404 for a missing note', async ({ request }) => {
  const response = await request.get(`${server.url}/missing`)
  expect(response.status()).toBe(404)
})

test('note page header scrolls away with the note', async ({ page }) => {
  await page.goto(`${server.url}/long`)
  const header = page.locator('.page-header')
  await expect(header).toBeVisible()
  await expect(header).toHaveCSS('position', 'absolute')
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect.poll(() => header.evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThan(0)
})

test('note theme toggle is visible before JavaScript runs', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto(`${server.url}/welcome`)
  await expect(page.getByRole('button', { name: 'Toggle color theme' })).toBeVisible()
  await context.close()
})

test('server renders the saved theme without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  await context.addCookies([{ name: 'mote-theme', value: 'dark', url: server.url }])
  const page = await context.newPage()
  for (const route of ['/welcome', '/']) {
    await page.goto(`${server.url}${route}`)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#22262c')
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(34, 38, 44)')
  }

  // An unexpected cookie value falls back to the default instead of reaching the markup.
  await context.addCookies([{ name: 'mote-theme', value: 'blue', url: server.url }])
  await page.goto(`${server.url}/welcome`)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f7f7f5')
  await context.close()
})

test('home page shows recent views and recently modified notes', async ({ page }) => {
  await fs.writeFile(path.join(dir, 'older.md'), '# Older')
  await fs.writeFile(path.join(dir, 'newer.md'), '# Newer')
  const old = new Date(Date.now() - 60_000)
  await fs.utimes(path.join(dir, 'older.md'), old, old)

  await page.goto(server.url)
  const logo = page.getByRole('heading', { name: 'mote' })
  await expect(logo).toBeVisible()
  await expect(logo).toHaveCSS('font-family', /Newsreader/)
  const themeToggle = page.getByRole('button', { name: 'Toggle color theme' })
  await expect(themeToggle).toBeVisible()
  await expect(themeToggle).toHaveCSS('opacity', '0.55')
  await expect(page.locator('header')).toHaveCSS('align-items', 'center')
  await expect(page.locator('header')).toHaveCSS('justify-content', 'space-between')
  await expect(themeToggle).toHaveCSS('position', 'static')
  await expect(page.locator('header .brand')).toBeVisible()
  await expect(themeToggle.locator('.sun-icon')).toBeVisible()
  await expect(themeToggle).toHaveAttribute('aria-pressed', 'false')
  await themeToggle.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(themeToggle).toHaveAttribute('aria-pressed', 'true')
  await expect(themeToggle.locator('.sun-icon')).toBeHidden()
  await expect(themeToggle.locator('.moon-icon')).toBeVisible()
  await themeToggle.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(themeToggle.locator('.sun-icon')).toBeVisible()
  await expect(themeToggle.locator('.moon-icon')).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Recently modified' })).toBeVisible()
  const modified = page.locator('section').nth(1)
  await expect(modified.locator('li').first()).toContainText('newer.md')
  await expect(modified.locator('li').first().locator('small')).toHaveText(/ago|just now/)
  await expect(modified.locator('li').first().locator('small')).not.toContainText('~/')
  await expect(modified.locator('li')).toHaveCount(4)

  await page.goto(`${server.url}/newer`)
  await page.goBack()
  const viewed = page.locator('section').first()
  await expect(viewed.locator('li').first().locator('span')).toHaveText('Newer')
  await expect(viewed.locator('li').first().locator('small')).toContainText('newer.md')
})

test('combines recently modified notes and search results from added sources', async ({ page }) => {
  const reports = await fs.mkdtemp(path.join(os.tmpdir(), 'mote-reports-'))
  try {
    await fs.writeFile(path.join(reports, 'quarterly.md'), '# Quarterly Report\n\nRevenue grew in the third quarter.')
    const newer = new Date(Date.now() + 60_000)
    await fs.utimes(path.join(reports, 'quarterly.md'), newer, newer)
    expect((await server.addSource(reports)).added).toBe(true)

    await page.goto(server.url)
    const modified = page.locator('[data-recent-list="modified"]')
    const firstModified = modified.locator('li').first()
    await expect(firstModified.locator('span')).toHaveText('quarterly.md')
    await expect(firstModified.locator('small')).toContainText(`${path.basename(reports)} · `)

    await page.keyboard.press('Control+k')
    const search = page.getByRole('dialog', { name: 'Search notes' })
    await search.getByRole('searchbox', { name: 'Search notes' }).fill('revenue grew')
    const result = search.locator('[role="option"]').first()
    await expect(search.locator('[role="option"]')).toHaveCount(1)
    await expect(result.locator('.result-name')).toHaveText('quarterly.md')
    await expect(result.locator('mark')).toHaveText('Revenue grew')

    await result.locator('a').click()
    await expect(page).toHaveURL(`${server.url}/p/${encodeURIComponent(path.join(reports, 'quarterly.md'))}`)
    await expect(page.locator('.content h1')).toHaveText('Quarterly Report')
    await page.goto(server.url)
    await expect(page.locator('[data-recent-list="viewed"] li').first().locator('span')).toHaveText('Quarterly Report')
    await expect(page.locator('[data-recent-list="viewed"] li').first().locator('small')).toContainText(`${path.basename(reports)}/quarterly.md`)
  } finally {
    await fs.rm(reports, { recursive: true, force: true })
  }
})

test('search ranks filename matches above content matches', async ({ page }) => {
  const byName = path.join(dir, 'zzz-quarterly.md')
  const byContent = path.join(dir, 'aaa-report.md')
  try {
    await fs.writeFile(byName, '# Quarterly\n\nNo mention of the query in this body.')
    await fs.writeFile(byContent, '# Report\n\nThe quarterly numbers are in the appendix.')
    await page.goto(server.url)
    await page.keyboard.press('Control+k')
    const search = page.getByRole('dialog', { name: 'Search notes' })
    await search.getByRole('searchbox').fill('quarterly')

    const first = search.locator('[role="option"]').first()
    await expect(first.locator('.result-name')).toHaveText('zzz-quarterly.md')
    await expect(first.locator('.result-name mark')).toHaveText('quarterly')
    await expect(first.locator('.recent-path')).toContainText('zzz-quarterly.md')

    const contentResult = search.locator('[role="option"]', { hasText: 'aaa-report.md' })
    await expect(contentResult.locator('.preview mark')).toHaveText('quarterly')
    const order = await search.locator('[role="option"] .result-name').allInnerTexts()
    expect(order.indexOf('aaa-report.md')).toBeGreaterThan(0)
  } finally {
    await fs.rm(byName, { force: true })
    await fs.rm(byContent, { force: true })
  }
})

test('home page remains usable on a narrow mobile viewport', async ({ page }) => {  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto(server.url)
  await expect(page.getByRole('heading', { name: 'mote' })).toBeVisible()
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 375)
  const layout = await page.locator('main').evaluate(element => ({
    columns: getComputedStyle(element).gridTemplateColumns.split(' ').length,
    width: element.getBoundingClientRect().width
  }))
  expect(layout.columns).toBe(1)
  expect(layout.width).toBeLessThanOrEqual(375)
})

test('search overlay opens by shortcut and returns highlighted note matches', async ({ page }) => {
  await fs.writeFile(path.join(dir, 'searchable.md'), '# Searchable Note\n\nThe quick brown fox jumps over the lazy dog.')
  await page.goto(server.url)
  const search = page.getByRole('dialog', { name: 'Search notes' })
  await page.keyboard.press('Control+k')
  await expect(search).toBeVisible()
  const input = search.getByRole('searchbox', { name: 'Search notes' })
  await expect(input).toBeFocused()
  await input.fill('quick brown')
  await expect(search.locator('[role="option"]')).toHaveCount(1)
  await expect(search.locator('.result-name')).toHaveText('searchable.md')
  await expect(search.locator('mark')).toHaveText('quick brown')
  await expect(search.locator('.preview')).toHaveCSS('-webkit-line-clamp', '2')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(`${server.url}/searchable`)
  await expect(page.locator('.content')).toContainText('quick brown')
})

test('search defaults to recently viewed notes and works on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${server.url}/welcome`)
  await page.goto(server.url)
  await page.getByRole('button', { name: 'Search notes' }).click()
  const dialog = page.getByRole('dialog', { name: 'Search notes' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.search-hint')).toHaveText('Recently viewed')
  await expect(dialog.locator('[role="option"] .result-name').first()).toHaveText('Welcome')
  await expect(dialog.locator('[role="option"] .recent-path').first()).toContainText('welcome.md')
  await expect(dialog.locator('[role="option"] .result-name').first()).toHaveCSS('font-weight', '400')
  await expect(dialog.locator('[role="option"] a').first()).toHaveCSS('padding', '13px 2px')
  await expect(dialog.locator('.preview')).toHaveCount(0)
  await dialog.getByRole('searchbox', { name: 'Search notes' }).fill('quick brown')
  await expect(dialog.locator('.preview').first()).toHaveCSS('-webkit-line-clamp', '1')
  const closeSearch = dialog.getByRole('button', { name: 'Close search' })
  await expect(closeSearch).toHaveCSS('width', '44px')
  await expect(closeSearch).toHaveCSS('height', '44px')
  await closeSearch.click()
  await expect(dialog).not.toBeVisible()
  await page.goto(`${server.url}/welcome`)
  await expect(page.locator('.page-header .header-actions .search-trigger')).toBeVisible()
})

test('theme-color matches the page background and follows theme changes', async ({ page }) => {
  const themeColor = () => page.evaluate(() => ({
    meta: document.querySelector('meta[name="theme-color"]').content,
    background: getComputedStyle(document.body).backgroundColor
  }))

  // A fresh context has no theme cookie, so the server renders the default theme.
  await page.goto(server.url)
  const light = await themeColor()
  expect(light.meta).toBe('#f7f7f5')
  expect(light.background).toBe('rgb(247, 247, 245)')

  await page.getByRole('button', { name: 'Toggle color theme' }).click()
  await expect.poll(async () => (await themeColor()).meta).toBe('#22262c')
  await expect.poll(async () => (await themeColor()).background).toBe('rgb(34, 38, 44)')

  // A fresh note page is rendered with the saved theme and the matching browser UI color.
  await page.goto(`${server.url}/welcome`)
  await expect.poll(async () => (await themeColor()).meta).toBe('#22262c')
})

test('theme switcher returns to its original appearance after mobile taps', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  for (const route of ['/', '/welcome']) {
    await page.goto(`${server.url}${route}`)
    const button = page.getByRole('button', { name: 'Toggle color theme' })
    const initial = await button.evaluate(element => ({
      opacity: getComputedStyle(element).opacity,
      color: getComputedStyle(element.querySelector('.sun-icon')).fill
    }))
    await button.tap()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await button.tap()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect(button.locator('.sun-icon')).toBeVisible()
    const returned = await button.evaluate(element => ({
      opacity: getComputedStyle(element).opacity,
      color: getComputedStyle(element.querySelector('.sun-icon')).fill
    }))
    expect(returned).toEqual(initial)
  }
  await context.close()
})

test('home and note pages use the same base colors in both themes', async ({ page }) => {
  // Every run starts from the default theme; toggling sets the cookie for later pages.
  const colorsFor = async (route, theme) => {
    await page.context().clearCookies()
    await page.goto(`${server.url}${route}`)
    const toggle = page.getByRole('button', { name: 'Toggle color theme' })
    if (theme === 'dark') await toggle.click()
    await page.waitForTimeout(250)
    return page.evaluate(isHome => ({
      background: getComputedStyle(document.body).backgroundColor,
      bodyFont: getComputedStyle(document.body).fontFamily,
      themeIcon: getComputedStyle(document.querySelector('theme-switch button')).color,
      text: getComputedStyle(document.querySelector(isHome ? '.wrap' : '.content')).color,
      heading: getComputedStyle(document.querySelector('h1')).color,
      border: isHome
        ? getComputedStyle(document.querySelector('ul')).borderTopColor
        : getComputedStyle(document.querySelector('h1')).borderBottomColor
    }), route === '/')
  }

  const colors = {}
  for (const route of ['/', '/welcome']) {
    colors[route] = { light: await colorsFor(route, 'light'), dark: await colorsFor(route, 'dark') }
    // Switching must actually repaint the note page, not only flip the icon.
    expect(colors[route].dark.background).not.toBe(colors[route].light.background)
    expect(colors[route].dark.text).not.toBe(colors[route].light.text)
    expect(colors[route].dark.heading).not.toBe(colors[route].light.heading)
  }

  for (const theme of ['light', 'dark']) {
    expect(colors['/'][theme]).toEqual(colors['/welcome'][theme])
    expect(colors['/'][theme].bodyFont).toMatch(/Inter/)
  }
})

test('theme choice carries across home and note pages', async ({ page }) => {
  const toggle = page.getByRole('button', { name: 'Toggle color theme' })
  const theme = () => page.evaluate(() => ({
    root: document.documentElement.dataset.theme,
    stored: /(?:^|;\s*)mote-theme=(light|dark)/.exec(document.cookie)?.[1] ?? null,
    background: getComputedStyle(document.body).backgroundColor
  }))

  await page.goto(server.url)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await toggle.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  // A note page must be rendered with the theme picked on the home page.
  await page.goto(`${server.url}/welcome`)
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  expect(await theme()).toMatchObject({ root: 'dark', stored: 'dark', background: 'rgb(34, 38, 44)' })

  // Survives a refresh, and still works in the other direction on the note page.
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await toggle.click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  // body has a 0.2s background transition, so poll instead of reading immediately.
  await expect.poll(async () => (await theme()).background).toBe('rgb(247, 247, 245)')
  expect(await theme()).toMatchObject({ root: 'light', stored: 'light' })

  await page.goto(server.url)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})

test('mmdr=true renders flowchart, sequence and gantt diagrams on the server', async ({ page }) => {
  const notePath = path.join(dir, 'server-diagrams.md')
  const note = [
    '# Server Diagrams',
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
  ].join('\n')
  await fs.writeFile(notePath, note)

  try {
    const requests = []
    const errors = []
    page.on('request', request => requests.push(request.url()))
    page.on('pageerror', error => errors.push(error.message))

    await page.goto(`${server.url}/server-diagrams?mmdr=true`)
    await expect(page).toHaveTitle('Server Diagrams')
    await expect(page.locator('.mmdr-diagram')).toHaveCount(3)
    await expect(page.locator('.mmdr-light svg')).toHaveCount(3)
    await expect(page.locator('.mmdr-dark svg')).toHaveCount(3)

    const lightText = await page.locator('.mmdr-light').evaluateAll(nodes => nodes.map(node => node.textContent).join(' '))
    for (const label of ['Start', 'Middle', 'End', 'Alice', 'Bob', 'Hello', 'A Gantt Chart', 'A task', 'Another task']) {
      expect(lightText).toContain(label)
    }

    // The failed block keeps its source; both neighbours and the prose survive.
    await expect(page.locator('.content')).toContainText('Before the diagrams.')
    await expect(page.locator('.content')).toContainText('After the diagrams.')
    await expect(page.locator('.mermaid')).toContainText('this is not a mermaid diagram')

    // The /p/<path> endpoint shares the same server-rendered path.
    const viaPath = await page.request.get(`${server.url}/p/${encodeURIComponent(notePath)}?mmdr=true`)
    const viaPathHtml = await viaPath.text()
    expect(viaPathHtml.match(/class="mmdr-diagram"/g)?.length).toBe(3)
    expect(viaPathHtml).not.toContain('cdn.jsdelivr.net')

    // Both themes are present, and CSS alone decides which one is visible.
    await expect(page.locator('.mmdr-diagram .mmdr-dark').first()).toHaveCSS('display', 'none')
    expect(await page.locator('.mmdr-dark svg rect').first().getAttribute('fill')).toBe('#22262C')
    await page.getByRole('button', { name: 'Toggle color theme' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.locator('.mmdr-diagram .mmdr-dark').first()).toHaveCSS('display', 'block')
    await expect(page.locator('.mmdr-diagram .mmdr-light').first()).toHaveCSS('display', 'none')

    // Live updates must keep using the server-rendered path and the current theme.
    await fs.writeFile(notePath, `${note}\n\n\`\`\`mermaid\nflowchart LR\n  X[Live] --> Y[Update]\n\`\`\`\n`)
    await expect(page.locator('.mmdr-diagram')).toHaveCount(4)
    await expect(page.locator('.content')).toContainText('Live')
    await expect(page.locator('.mmdr-diagram .mmdr-dark').last()).toHaveCSS('display', 'block')

    // The browser renderer and its CDN must not be involved on this path.
    expect(requests.filter(url => url.includes('cdn.jsdelivr.net'))).toEqual([])
    expect(errors).toEqual([])
  } finally {
    await fs.rm(notePath, { force: true })
  }
})
