#! /usr/bin/env node

import { program } from 'commander'
import start from './start.js'
import stop from './stop.js'
import open from './open.js'
import link from './link.js'
import config from './config.js'
import source from './source.js'
import render from './render.js'

async function restart() {
  await stop()
  await start()
}

program
  .command('start')
  .description('Start the mote server if it\'s not already started')
  .action(start)

program
  .command('stop')
  .description('Stop the mote server if it is running')
  .action(stop)

program
  .command('restart')
  .description('Restart the mote server')
  .action(restart)

program
  .command('open')
  .description('Open a markdown file in browser')
  .argument('<path>', 'path of the markdown file')
  .action(open)

program
  .command('link')
  .description('Print localhost and available Tailscale links for a markdown file')
  .argument('<path>', 'path of the markdown file')
  .action(link)

program
  .command('config')
  .description('Setup the config file')
  .action(config)

program
  .command('source')
  .description('Add a directory to Mote\'s search and recently modified lists')
  .argument('[path]', 'path of the directory to add')
  .option('-l, --list', 'list source directories')
  .option('-r, --remove', 'remove a source directory')
  .action(source)

program
  .command('render')
  .description('Render a markdown file as one self-contained HTML file')
  .argument('<path>', 'path of the markdown file')
  .option('-o, --output <path>', 'output HTML path (defaults beside the markdown file)')
  .option('--mmdr', 'render Mermaid diagrams to SVG at build time')
  .action(render)

program.parse()
