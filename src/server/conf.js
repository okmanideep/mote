/**
* Mote Config file for different operating systems
* Windows: ~/AppData/Local/mote/config.json
* Linux, MacOs: ~/.config/mote/config.json
*
* Server will fail to start if the config file is not found
* or accessible
*/

/*
Example configuration 
{
  "site_port": 3000, // http://localhost:<site_port>/file_name serves the HTML
  "motes_dir": "~/Dropbox/notes/" // live reload is served on site_port at /ws
}
*/

import path from "node:path"
import envPaths from "env-paths"
import fs from "node:fs/promises"
import prompt from 'prompt'
import os from 'node:os'

async function getConfig() {
  const configFilePath = _configFilePath()
  return JSON.parse(await fs.readFile(configFilePath))
}

async function doesValidConfigExists() {
  let config
  try {
    config = await getConfig()
  } catch(e) {
    return false
  }

  const motesDirPath = path.join(config['motes_dir'], '.')
  let motesDirExists = false
  try {
    await fs.access(motesDirPath)
    motesDirExists = true
  } catch(e) {
    motesDirExists = false
  }

  return typeof config['site_port'] === 'number' && 
    config['site_port'] > 1023 &&
    motesDirExists
}

async function writeConfig({sitePort, motesDir }) {
  const paths = envPaths('mote', { suffix: '' })
  // make sure the directory exists
  try {
    await fs.mkdir(paths.config, { recursive: true })
  } catch (e) {
    if (e.code !== 'EEXIST') {
      throw e
    }
  }

  let configFilePath = path.join(paths.config, "config.json")

  const configAsJsonString = JSON.stringify({
    "site_port": sitePort,
    "motes_dir": motesDir
  })

  await fs.writeFile(configFilePath, configAsJsonString, 'utf8')
}

async function setupConfig() {
  prompt.start()
  let current = {sitePort: 3000, motesDir: '~/Documents/notes/'}
  try {
	  const currentConfig = await getConfig()
    current = {
      sitePort: currentConfig.site_port,
      motesDir: currentConfig.motes_dir
    }
	} catch (e) {
    // do nothing
  }
  const { sitePort, motesDir } = await prompt.get({
    properties: {
      sitePort: {
        description: 'Website Port',
        required: true,
        default: current.sitePort,
        type: 'number',
        conform: (value) => {
          return value > 1023
        }
      },
      motesDir: {
        description: 'Notes Directory',
        type: 'string',
        required: true,
        default: current.motesDir,
        before: (value) => {
          return value.replace('~', os.homedir())
        }
      }
    }
  })

  await writeConfig({ sitePort, motesDir })
}

function _configFilePath() {
  const paths = envPaths('mote', { suffix: '' })
  return path.join(paths.config, "config.json")
}

export default {
  get: getConfig,
  exists: doesValidConfigExists,
  setup: setupConfig
}
