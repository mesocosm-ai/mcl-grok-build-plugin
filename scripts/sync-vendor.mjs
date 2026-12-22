#!/usr/bin/env node
/**
 * Keep the plugin's copied Host modules and skill byte-identical to the
 * DeepSeek Harness Cloud plugin, which is the single source of truth for the
 * six `cloud_space_*` tools and the hosted authoring instructions.
 *
 *   node scripts/sync-vendor.mjs           copy from ../dsh-cloud (and skill)
 *   node scripts/sync-vendor.mjs --check   exit 1 when anything drifted
 *
 * Baseline location
 * -----------------
 * The baseline is `mesocosm/hosts/dsh-cloud`, deliberately **not** under
 * `mcl_sdk/`. `mcl_sdk/` is a mirror of the upstream SDK repository and
 * `local/scripts/sync_mcl_sdk.mjs` prunes every entry the upstream tree does
 * not contain, so a plugin kept there is deleted on the next SDK sync.
 * Neither the plugin nor its baseline lives in that mirror.
 *
 * `--check` is what the release checklist runs: it fails when somebody edits
 * the vendored copy instead of the baseline, which would silently fork tool
 * semantics between the two hosts.
 */

import { copyFile, mkdir, readFile, readdir, stat } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PLUGIN = resolve(HERE, '..', 'plugins', 'mesocosm-cloud')
const HOSTS = resolve(PLUGIN, '..', '..', '..')
/** `mesocosm/hosts/dsh-cloud` — the DSH Cloud plugin, outside the SDK mirror. */
const BASELINE = process.env.MCL_DSH_CLOUD_BASELINE?.trim()
  ? resolve(process.env.MCL_DSH_CLOUD_BASELINE)
  : join(HOSTS, 'dsh-cloud')

/** Files copied verbatim from the DSH plugin. */
const FILES = [
  ['host/cloud-client.js', 'host/vendor/cloud-client.js'],
  ['host/token-store.js', 'host/vendor/token-store.js'],
  ['host/errors.js', 'host/vendor/errors.js'],
  ['host/tools.js', 'host/vendor/tools.js'],
  ['host/source-text.js', 'host/vendor/source-text.js'],
  ['host/plain-view.js', 'host/vendor/plain-view.js'],
  ['host/space-context.js', 'host/vendor/space-context.js'],
]

/** Directories copied verbatim (recursive). */
const TREES = [
  ['skills/cloud-space-mcl-code-editor', 'skills/cloud-space-mcl-code-editor'],
]

async function walk(root, base = root) {
  const out = []
  const entries = await readdir(root, { withFileTypes: true })
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(root, entry.name)
    if (entry.isDirectory()) out.push(...await walk(full, base))
    else if (entry.isFile()) out.push(relative(base, full))
  }
  return out
}

async function plan() {
  const items = []
  for (const [from, to] of FILES) {
    items.push({ from: join(BASELINE, from), to: join(PLUGIN, to) })
  }
  for (const [from, to] of TREES) {
    for (const rel of await walk(join(BASELINE, from))) {
      items.push({ from: join(BASELINE, from, rel), to: join(PLUGIN, to, rel) })
    }
  }
  return items
}

async function exists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function main() {
  const check = process.argv.includes('--check')
  if (!await exists(BASELINE)) {
    console.error(`Baseline not found: ${BASELINE}`)
    console.error('Restore it from the published tarball:')
    console.error('  tar -xzf website/public/downloads/mcl-dsh-cloud-plugin-0.9.0.tgz -C hosts/dsh-cloud --strip-components=1')
    process.exitCode = 2
    return
  }
  const items = await plan()
  const drifted = []
  let copied = 0
  for (const item of items) {
    const source = await readFile(item.from)
    const hasTarget = await exists(item.to)
    if (hasTarget) {
      const target = await readFile(item.to)
      if (source.equals(target)) continue
      drifted.push(relative(PLUGIN, item.to))
    } else {
      drifted.push(relative(PLUGIN, item.to) + ' (missing)')
    }
    if (!check) {
      await mkdir(dirname(item.to), { recursive: true })
      await copyFile(item.from, item.to)
      copied += 1
    }
  }
  if (check) {
    if (drifted.length > 0) {
      console.error(`Vendored files differ from ${BASELINE}:`)
      for (const path of drifted) console.error(`  ${path}`)
      console.error('Run `node scripts/sync-vendor.mjs`; fix the baseline first if the change belongs there.')
      process.exitCode = 1
      return
    }
    console.log(`vendor in sync (${items.length} files)`)
    return
  }
  console.log(copied === 0 ? `vendor already in sync (${items.length} files)` : `copied ${copied}/${items.length} files`)
}

await main()
