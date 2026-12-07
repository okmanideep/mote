import fs from 'node:fs/promises'
import path from 'node:path'
import * as url from 'url'
import PageRenderer from '../server/page-renderer-webc.js'
import ensureFonts from '../server/font-downloader.js'

const __dirname = url.fileURLToPath(new URL('.', import.meta.url))
const packageRoot = path.resolve(__dirname, '..', '..')

// WebC's bundler refuses to read a bundled <link> or <script> source outside
// process.cwd() (fsCache.isFileInProjectDirectory), and Mote's templates and CSS live in
// this package, not in the caller's directory. Render from the package root the way the
// server does (src/cli/start.js), so `mote render` works from any directory.
async function fromPackageRoot(callback) {
  const cwd = process.cwd()
  process.chdir(packageRoot)
  try {
    return await callback()
  } finally {
    process.chdir(cwd)
  }
}

export default async function renderFile(file, options = {}) {
  const inputPath = path.resolve(file)
  const outputPath = options.output
    ? path.resolve(options.output)
    : path.join(path.dirname(inputPath), `${path.parse(inputPath).name}.html`)

  try {
    const input = await fs.stat(inputPath)
    if (!input.isFile()) throw new Error(`${inputPath} is not a file`)
    await ensureFonts()
    const html = await fromPackageRoot(() =>
      new PageRenderer().renderStandalone(inputPath, { mmdr: options.mmdr === true })
    )
    await fs.writeFile(outputPath, html)
    console.log(outputPath)
  } catch (error) {
    console.error(`Could not render ${inputPath}: ${error.message}`)
    process.exitCode = 1
  }
}
