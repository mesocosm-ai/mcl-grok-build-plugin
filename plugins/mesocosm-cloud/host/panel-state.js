/**
 * Persisted state of the resident Cloud Space panel.
 *
 * The panel is mounted by the host, may be remounted after the MCP process
 * restarts, and has to remember the Space the user opened. One small `0600`
 * JSON file under the credential directory holds that selection — a Space id,
 * its name/slug for the first paint, and a timestamp. No token, no account
 * secret, no Space content.
 *
 * Written through the same directory-locked store the credentials use so two
 * processes (the panel and the `/` reference hook) cannot interleave.
 */

import { dirname } from 'node:path'
import { homedir } from 'node:os'
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

const FILE = 'panel-state.json'

function rootOf(config) {
  const configured = String(config?.homeDir || '').trim()
  return configured || join(homedir(), '.mesocosm-cloud')
}

export function panelStatePath(config) {
  return join(rootOf(config), FILE)
}

function cleanSelected(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const id = typeof value.id === 'string' ? value.id.trim() : ''
  if (id === '') return null
  return {
    id,
    name: typeof value.name === 'string' ? value.name : '',
    slug: typeof value.slug === 'string' ? value.slug : '',
    role: typeof value.role === 'string' ? value.role : '',
  }
}

/**
 * @returns {Promise<{selected: {id: string, name: string, slug: string, role: string} | null, updatedAt: number}>}
 */
export async function readPanelState(config) {
  try {
    const raw = await readFile(panelStatePath(config), 'utf8')
    const parsed = JSON.parse(raw)
    return {
      selected: cleanSelected(parsed?.selected),
      updatedAt: Number.isFinite(parsed?.updatedAt) ? parsed.updatedAt : 0,
    }
  } catch (error) {
    if (error?.code === 'ENOENT' || error instanceof SyntaxError) return { selected: null, updatedAt: 0 }
    throw error
  }
}

/** Remember the Space the panel is showing. Never throws on a bad selector. */
export async function writePanelSelection(config, space) {
  const selected = cleanSelected(space)
  const path = panelStatePath(config)
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(tmp, JSON.stringify({ selected, updatedAt: Date.now() }, null, 2), { mode: 0o600 })
  await rename(tmp, path)
  await chmod(path, 0o600).catch(() => undefined)
  return selected
}

/** "Back to the list": the panel shows the Space list again on next mount. */
export async function clearPanelSelection(config) {
  return writePanelSelection(config, null)
}

/** The panel's selected Space id, or '' — never throws. */
export async function panelSelectedSpaceId(config) {
  try {
    return (await readPanelState(config)).selected?.id || ''
  } catch {
    return ''
  }
}
