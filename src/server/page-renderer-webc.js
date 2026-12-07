import { WebC } from '@11ty/webc'
import cssmin from 'cssmin'
import path from 'node:path'
import esbuild from 'esbuild'
import os from 'node:os'
import * as url from 'url'
import fs from 'node:fs/promises'
import normalizePath from 'normalize-path'
import { renderNote, renderNoteWithMermaid } from './note-byline.js'
import { renderMermaidBlock } from './mermaid-svg.js'
import mdRenderer from './md-renderer.js'

const __dirname = url.fileURLToPath(new URL('.', import.meta.url));

function nodeModulesPaths() {
  return [
    path.resolve(__dirname, '..', '..', 'node_modules')
  ]
}

function notePageInputPath() {
  return path.resolve(__dirname, 'note-page.webc')
}

function homePageInputPath() {
  return path.resolve(__dirname, 'home-page.webc')
}

function layoutInputPath() {
  return path.resolve(__dirname, 'layout.webc')
}

function standalonePageInputPath() {
  return path.resolve(__dirname, 'standalone-page.webc')
}

function standaloneLayoutInputPath() {
  return path.resolve(__dirname, 'standalone.webc')
}

function standaloneMermaidRuntimePath() {
  return path.resolve(__dirname, 'standalone-mermaid-runtime.js')
}

function componentsPath() {
  return path.resolve(__dirname, 'components', '**.webc')
}

// Static output keeps only the latin subsets used by shared documents. Every
// remaining font URL is replaced with bytes from Mote's local font cache.
export async function inlineLatinFonts(css) {
  const fontFacePattern = /@font-face\s*\{[^{}]*\}/gi
  const latinRangePattern = /unicode-range\s*:[^;]*\bU\+0000-00FF\b/i
  const fontUrlPattern = /url\(\s*(['"]?)(\/fonts\/[^)'"\s]+)\1\s*\)/i
  let output = ''
  let previousIndex = 0

  for (const match of css.matchAll(fontFacePattern)) {
    output += css.slice(previousIndex, match.index)
    previousIndex = match.index + match[0].length
    if (!latinRangePattern.test(match[0])) continue

    const fontUrl = fontUrlPattern.exec(match[0])
    if (!fontUrl) throw new Error('A latin @font-face block has no local woff2 source')
    const filename = path.basename(fontUrl[2])
    const bytes = await fs.readFile(path.resolve(__dirname, 'assets', 'fonts', filename))
    const dataUrl = `data:font/woff2;base64,${bytes.toString('base64')}`
    output += match[0].replace(fontUrl[0], `url(${dataUrl})`)
  }

  return output + css.slice(previousIndex)
}

class WebCPageRenderer {
  constructor() {
    this.notePageC = new WebC()
    this.notePageC.setBundlerMode(true)
    this.esbuildTransform = this.esbuildTransform.bind(this)
    this.notePageC.setTransform("esbuild", this.esbuildTransform)
    // https://github.com/11ty/webc/issues/92
    // normalized path is required for path provided to `defineComponents`
    this.notePageC.defineComponents(normalizePath(componentsPath()))
    this.notePageC.setInputPath(notePageInputPath())
    this.homePageC = new WebC()
    this.homePageC.setBundlerMode(true)
    this.homePageC.setTransform("esbuild", this.esbuildTransform)
    this.homePageC.defineComponents(normalizePath(componentsPath()))
    this.homePageC.setInputPath(homePageInputPath())
    this.layoutC = new WebC()
    this.layoutC.setInputPath(layoutInputPath())

    this.standalonePageC = new WebC()
    this.standalonePageC.setBundlerMode(true)
    this.standalonePageC.setTransform("esbuild", this.esbuildTransform)
    this.standalonePageC.defineComponents(normalizePath(componentsPath()))
    this.standalonePageC.setInputPath(standalonePageInputPath())
    this.standaloneLayoutC = new WebC()
    this.standaloneLayoutC.setInputPath(standaloneLayoutInputPath())
  }

  async esbuildTransform(content) {
    let tmpDir
    let finalJs
    try {
      tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mote'))
      let jsPath = path.join(tmpDir, 'input.js')
      await fs.writeFile(jsPath, content)
      let buildOutput = esbuild.buildSync({
        entryPoints: [jsPath],
        write: false,
        bundle: true,
        platform: 'browser',
        nodePaths: nodeModulesPaths(),
        format: 'iife',
        outdir: 'out',
      })
      finalJs = buildOutput.outputFiles[0].text
    } catch (e) {
      console.error(e)
    } finally {
      fs.rm(tmpDir, { recursive: true })
    }

    return finalJs
  }

  async getCompiledNotePage() {
    if (this.compiled) {
      return this.compiled
    }

    let { html, css, js } = await this.notePageC.compile()

    let finalCss = cssmin(css.join("\n"))
    let finalJs = [...js].join("\n;\n")


    this.compiled = {
      html,
      css: finalCss,
      js: finalJs
    }

    return this.compiled
  }

  // `theme` is rendered into the layout only: the page bundles are cached and must stay
  // theme-agnostic. `options.mmdr` renders diagrams on the server; the default keeps
  // the existing browser/CDN Mermaid path.
  async render(path, theme = 'light', options = {}) {
    const { content, title } = options.mmdr
      ? await renderNoteWithMermaid(path, renderMermaidBlock)
      : renderNote(path)
    let { html, css, js } = await this.getCompiledNotePage()

    let { html: finalHtml } = await this.layoutC.compile({
      data: { html, css, js, content: `<div class="content">${content}</div>`, title, theme }
    })

    return finalHtml
  }

  async renderStandalone(file, options = {}) {
    const { content, title } = options.mmdr
      ? await mdRenderer.renderWithMermaid(file, renderMermaidBlock)
      : mdRenderer.render(file)
    const { html, css, js } = await this.getCompiledStandalonePage()
    const mermaidJs = !options.mmdr && content.includes('<div class="mermaid">')
      ? await this.getStandaloneMermaidRuntime()
      : ''
    const { html: finalHtml } = await this.standaloneLayoutC.compile({
      data: {
        html,
        css,
        js: [js, mermaidJs].filter(Boolean).join('\n;\n'),
        content: `<div class="content">${content}</div>`,
        title
      }
    })
    return finalHtml
  }

  async getCompiledStandalonePage() {
    if (this.standaloneCompiled) return this.standaloneCompiled

    const { html, css, js } = await this.standalonePageC.compile()
    this.standaloneCompiled = {
      html,
      css: await inlineLatinFonts(cssmin(css.join('\n'))),
      js: [...js].join('\n;\n')
    }
    return this.standaloneCompiled
  }

  async getStandaloneMermaidRuntime() {
    if (!this.standaloneMermaidJs) {
      const source = await fs.readFile(standaloneMermaidRuntimePath(), 'utf8')
      this.standaloneMermaidJs = await this.esbuildTransform(source)
    }
    return this.standaloneMermaidJs
  }

  async renderHome(lists, theme = 'light') {
    const { html, css, js } = await this.homePageC.compile({ data: lists })
    const { html: finalHtml } = await this.layoutC.compile({
      data: { html, css: cssmin(css.join("\n")), js: [...js].join("\n;\n"), content: '', title: 'Mote', theme }
    })
    return finalHtml
  }
}

export default WebCPageRenderer
