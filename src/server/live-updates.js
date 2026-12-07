import fs from 'node:fs'
import { renderNote, renderNoteWithMermaid } from './note-byline.js'
import { renderMermaidBlock } from './mermaid-svg.js'

export function attachLiveUpdates(server, resolveFile) {
  server.on('connection', (socket, request) => {
    const url = new URL(request.url, 'http://localhost')
    const pagePath = url.searchParams.get('path')
    if (!pagePath) {
      socket.send(JSON.stringify({ type: 'error', data: { message: 'Missing path query parameter' } }))
      return
    }

    const file = resolveFile(pagePath)
    if (!fs.existsSync(file)) {
      socket.send(JSON.stringify({ type: 'error', data: { message: `Couldn't find ${file}` } }))
      return
    }

    // The page's own flag decides how live updates re-render diagrams.
    const render = url.searchParams.get('mmdr') === 'true'
      ? () => renderNoteWithMermaid(file, renderMermaidBlock)
      : () => renderNote(file)

    let previousContent = ''
    // Serialize renders so a slow older update cannot overwrite a newer one.
    let updates = Promise.resolve()
    const sendUpdate = (force = false) => {
      updates = updates.then(async () => {
        try {
          const { content, title } = await render()
          if (force || content !== previousContent) {
            socket.send(JSON.stringify({ type: 'update', data: { content, title } }))
            previousContent = content
          }
        } catch (error) {
          console.error(`Error watching file: ${file}`, error)
        }
      })
    }
    const onChange = () => sendUpdate()
    fs.watchFile(file, { persistent: true, interval: 300 }, onChange)
    socket.on('close', () => fs.unwatchFile(file, onChange))
    socket.on('message', message => {
      if (JSON.parse(message.toString()).type === 'theme-changed') sendUpdate(true)
    })
  })
}
