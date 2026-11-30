import fs from 'node:fs/promises'
import path from 'node:path'
import PageRenderer from '../server/page-renderer-webc.js'
import ensureFonts from '../server/font-downloader.js'

export default async function renderFile(file, options = {}) {
  const inputPath = path.resolve(file)
  const outputPath = options.output
    ? path.resolve(options.output)
    : path.join(path.dirname(inputPath), `${path.parse(inputPath).name}.html`)

  try {
    const input = await fs.stat(inputPath)
    if (!input.isFile()) throw new Error(`${inputPath} is not a file`)
    await ensureFonts()
    const html = await new PageRenderer().renderStandalone(inputPath)
    await fs.writeFile(outputPath, html)
    console.log(outputPath)
  } catch (error) {
    console.error(`Could not render ${inputPath}: ${error.message}`)
    process.exitCode = 1
  }
}
