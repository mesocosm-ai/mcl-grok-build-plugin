#!/usr/bin/env node
/**
 * Install this plugin into Grok Build's user-local plugin root.
 *
 *   node scripts/install-local.mjs                  # ~/.cursor/plugins/local/mesocosm-cloud
 *   node scripts/install-local.mjs --dest <path>    # any root (tests, alt profile)
 *
 * Nothing is rewritten: `.mcp.json` starts `bin/launch`, and that script finds a
 * Node runtime itself (PATH, common install locations, then the host's own
 * Electron binary in Node mode). That is why the same folder works on a
 * customer machine without knowing where their Node lives.
 */

import { chmod, cp, mkdir, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PLUGIN = resolve(HERE, '..', 'plugins', 'mesocosm-cloud')

const SHIPPED = ['.cursor-plugin', '.mcp.json', 'host', 'bin', 'hooks', 'ui', 'skills', 'docs', 'icon.svg', 'README.md', 'package.json']

function parseArgs(argv) {
  const out = { dest: '' }
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--dest') {
      out.dest = argv[index + 1] || ''
      index += 1
    }
  }
  return out
}

async function main() {
  const { dest } = parseArgs(process.argv.slice(2))
  const target = dest ? resolve(dest) : join(homedir(), '.cursor', 'plugins', 'local', 'mesocosm-cloud')

  await mkdir(dirname(target), { recursive: true })
  await rm(target, { recursive: true, force: true })
  await mkdir(target, { recursive: true })
  for (const entry of SHIPPED) {
    await cp(join(PLUGIN, entry), join(target, entry), { recursive: true })
  }
  // `cp` preserves the mode, but an unzipped or case-insensitive volume can
  // lose it; the host exec()s this file directly.
  await chmod(join(target, 'bin', 'launch'), 0o755)
  await chmod(join(target, 'bin', 'mesocosm-cloud.js'), 0o755)

  process.stdout.write(`installed → ${target}\n`)
  process.stdout.write('  server     bin/launch (resolves Node at start)\n')
  process.stdout.write('\nnext:\n')
  process.stdout.write(`  1. ${join(target, 'bin', 'launch')} --login\n`)
  process.stdout.write(`  2. ${join(target, 'bin', 'launch')} --doctor\n`)
  process.stdout.write('  3. Grok Build → Customize → Plugins → enable "Mesocosm Cloud Space" (or restart the app)\n')
}

await main()
