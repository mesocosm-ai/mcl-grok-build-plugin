#!/usr/bin/env node
/**
 * Package the plugin for customers.
 *
 *   node scripts/pack.mjs                # build dist/ (tarball + index + checksums)
 *   node scripts/pack.mjs --publish      # also copy into website/public/downloads
 *
 * Output layout (mirrors how the DSH plugin is distributed):
 *
 *   dist/mesocosm-grok-cloud-plugin-<version>.tgz   npm-pack layout (package/…)
 *   dist/mesocosm-grok-marketplace-<version>.zip    unpacked marketplace folder
 *   dist/latest.txt                                 the current version
 *   dist/SHA256SUMS                                 integrity for both archives
 *   dist/install.sh                                 the one-line installer
 *   dist/marketplace/                               "Add plugin source → From Local Repository"
 *
 * `--publish` copies the artifacts into
 * `mesocosm/website/public/downloads/grok-cloud-plugin/`.
 */

import { chmod, cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { execFile } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const PLUGIN = resolve(HERE, '..', 'plugins', 'mesocosm-cloud')
/** Repository root: the marketplace that hosts the plugin. */
const REPO = resolve(HERE, '..')
const DIST = join(PLUGIN, 'dist')
/** `mesocosm/website/public/downloads/grok-cloud-plugin` */
const PUBLISH_DIR = resolve(REPO, '..', '..', 'website', 'public', 'downloads', 'grok-cloud-plugin')

/** Files a customer needs; tests and build tooling stay in the repo. */
const SHIPPED = [
  '.cursor-plugin',
  '.mcp.json',
  'host',
  'bin',
  'hooks',
  'ui',
  'skills',
  'docs',
  'icon.svg',
  'README.md',
  'package.json',
]

async function sha256(file) {
  const hash = createHash('sha256')
  await new Promise((ok, fail) => {
    createReadStream(file).on('data', chunk => hash.update(chunk)).on('end', ok).on('error', fail)
  })
  return hash.digest('hex')
}

async function main() {
  const publish = process.argv.includes('--publish')
  const pkg = JSON.parse(await readFile(join(PLUGIN, 'package.json'), 'utf8'))
  const version = pkg.version
  const file = `mesocosm-grok-cloud-plugin-${version}.tgz`
  const marketZip = `mesocosm-grok-marketplace-${version}.zip`

  await rm(DIST, { recursive: true, force: true })
  await mkdir(DIST, { recursive: true })

  // 1. tarball with the npm-pack layout (package/…) so `tar -xzf` is predictable.
  //    `bin/launch` is a shell script, so the archive must keep its mode; npm
  //    does that for files listed in `files`, and the installer re-chmods.
  await run('npm', [
    'pack',
    '--pack-destination', DIST,
    // A read-only ~/.npm (or a CI container) must not fail the release.
    '--cache', process.env.NPM_CONFIG_CACHE || join(DIST, '.npm-cache'),
    '--silent',
  ], { cwd: PLUGIN })
  const packed = join(DIST, `mcl-grok-cloud-plugin-${version}.tgz`)
  await cp(packed, join(DIST, file)).catch(async () => {
    const { stdout } = await run('ls', [DIST])
    const produced = stdout.split('\n').find(line => line.endsWith('.tgz'))
    if (!produced) throw new Error('npm pack produced no tarball')
    await cp(join(DIST, produced), join(DIST, file))
    await rm(join(DIST, produced), { force: true })
  })
  await rm(packed, { force: true })
  await rm(join(DIST, '.npm-cache'), { recursive: true, force: true })

  // A customer's host exec()s bin/launch; a tarball that lost the exec bit
  // would fail with EACCES, so check the packed mode and fail loudly.
  const listing = (await run('tar', ['-tvzf', join(DIST, file)])).stdout
  const launcherLine = listing.split('\n').find(line => line.includes('bin/launch'))
  if (!launcherLine) throw new Error('bin/launch is missing from the tarball')
  if (!/^-rwx/.test(launcherLine.trim())) {
    throw new Error(`bin/launch is not executable in the tarball: ${launcherLine.trim()}`)
  }

  // 2. unfolded copy + marketplace manifest for "Add local plugin repo"
  const marketplace = join(DIST, 'marketplace')
  const pluginDir = join(marketplace, 'plugins', 'mesocosm-cloud')
  await mkdir(dirname(pluginDir), { recursive: true })
  for (const entry of SHIPPED) {
    await cp(join(PLUGIN, entry), join(pluginDir, entry), { recursive: true })
  }
  await chmod(join(pluginDir, 'bin', 'launch'), 0o755)
  await mkdir(join(marketplace, '.cursor-plugin'), { recursive: true })
  // The marketplace manifest is source, not build output: the repository root
  // is the marketplace (source "."), and this copy only rewrites the entry to
  // the relative plugin folder so the unpacked folder imports the same way.
  // Same manifest as the repository root: the plugin already lives at
  // plugins/mesocosm-cloud, which is what Grok Build's local indexer requires
  // (a repo-root plugin is rejected as an external source).
  const manifest = JSON.parse(await readFile(join(REPO, '.cursor-plugin', 'marketplace.json'), 'utf8'))
  await writeFile(join(marketplace, '.cursor-plugin', 'marketplace.json'), JSON.stringify(manifest, null, 2) + '\n')

  // 3. the marketplace folder as a single download, for Customize → Plugins →
  //    Add plugin source → From Local Repository.
  //
  //    Two properties matter for that dialog:
  //      - it wants a FOLDER, so the archive has one unambiguous top-level
  //        directory with a distinctive name (customers otherwise pick the
  //        Downloads folder they saved the zip into and get
  //        "No marketplace manifest found in …/Downloads");
  //      - no __MACOSX resource-fork junk: it makes the archive look like it
  //        contains two folders.
  //    `zip -x` is used instead of `ditto --sequesterRsrc` for that reason.
  const staging = join(DIST, '.zip-staging')
  await rm(staging, { recursive: true, force: true })
  await mkdir(staging, { recursive: true })
  await cp(marketplace, join(staging, 'mesocosm-grok-marketplace'), { recursive: true })
  await run('zip', ['-qry', join(DIST, marketZip), 'mesocosm-grok-marketplace', '-x', '*.DS_Store'], { cwd: staging })
  await rm(staging, { recursive: true, force: true })

  // 4. integrity + version pointer (both archives, so a manual download can be
  //    verified whichever way the customer installs).
  const digest = await sha256(join(DIST, file))
  const marketDigest = await sha256(join(DIST, marketZip))
  const bytes = (await stat(join(DIST, file))).size
  const marketBytes = (await stat(join(DIST, marketZip))).size
  await writeFile(join(DIST, 'latest.txt'), version + '\n')
  await writeFile(join(DIST, 'SHA256SUMS'), [
    `${digest}  ${file}`,
    `${marketDigest}  ${marketZip}`,
    '',
  ].join('\n'))

  // 5. installer
  await cp(join(REPO, 'scripts', 'install.sh'), join(DIST, 'install.sh'))
  await chmod(join(DIST, 'install.sh'), 0o755)

  // 6. a short customer-facing readme next to the artifacts
  await writeFile(join(DIST, 'README.txt'), [
    'Mesocosm Cloud Space for Grok Build',
    '',
    `version   ${version}`,
    `tarball   ${file} (${bytes} bytes)`,
    `market    ${marketZip} (${marketBytes} bytes)`,
    `sha256    ${digest}`,
    `sha256    ${marketDigest}`,
    '',
    'Install (one line):',
    `  curl -fsSL https://www.mesocosm.im/downloads/grok-cloud-plugin/install.sh | sh`,
    '',
    'Install from this folder:',
    `  sh install.sh            # needs MESOCOSM_GROK_PLUGIN_BASE=file://${DIST}`,
    '',
    'Install by hand:',
    `  tar -xzf ${file} -C /tmp && cp -R /tmp/package ~/.cursor/plugins/local/mesocosm-cloud`,
    '',
    'Then sign in once:',
    `  ~/.cursor/plugins/local/mesocosm-cloud/bin/launch --login`,
    '',
    'Or add it as a local plugin repo inside Grok Build:',
    `  unzip ${marketZip}`,
    '  Customize → Plugins → Add plugin source → From Local Repository → choose marketplace/',
    '',
  ].join('\n'))

  process.stdout.write([
    `packed ${file} (${bytes} bytes)`,
    `  market   ${marketZip} (${marketBytes} bytes)`,
    `  sha256   ${digest}`,
    `  sha256   ${marketDigest}  (marketplace)`,
    `  version  ${version}`,
    `  dist     ${DIST}`,
  ].join('\n') + '\n')

  if (publish) {
    await mkdir(PUBLISH_DIR, { recursive: true })
    for (const name of [file, marketZip, 'latest.txt', 'SHA256SUMS', 'install.sh']) {
      await cp(join(DIST, name), join(PUBLISH_DIR, name))
    }
    await chmod(join(PUBLISH_DIR, 'install.sh'), 0o755)
    process.stdout.write(`published to ${PUBLISH_DIR}\n`)
  }
}

await main()
