/**
 * Local state for `/space` references in Grok Build.
 *
 * The beforeSubmitPrompt hook runs in its own process, so the ledger and the
 * "most recent reference" default have to survive between hook runs and the
 * long-lived MCP server. Two small JSON files under the credential directory
 * hold only Space ids and etags — never a token.
 *
 * Grok Build 3.35.11's local stdio MCP `tools/call` carries no conversation
 * id (the workbench's local provider forwards only the tool call id), so on
 * that host the server can only use the most recent reference as its default.
 * A host that implements the documented contract (`docs/host-contract.md`
 * §4.1) passes `_meta.conversationId` on every `tools/call`; the server then
 * resolves the default strictly per conversation, so two chats referencing
 * different Spaces never share one (plan §9.3.3).
 */

import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

import { panelSelectedSpaceId } from './panel-state.js'

const DIR = 'context-bindings'
const EMPTY_ACTIVE = Object.freeze({})

function rootOf(config) {
  const configured = String(config?.homeDir || '').trim()
  return configured || join(homedir(), '.mesocosm-cloud')
}

function conversationKey(conversationId) {
  return createHash('sha256').update(String(conversationId)).digest('hex').slice(0, 32)
}

export function conversationBindingPath(config, conversationId) {
  return join(rootOf(config), DIR, `conversation-${conversationKey(conversationId)}.json`)
}

export function latestBindingPath(config) {
  return join(rootOf(config), DIR, 'last.json')
}

async function readJson(path) {
  try {
    const raw = await readFile(path, 'utf8')
    const parsed = JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined
  } catch (error) {
    if (error?.code === 'ENOENT' || error instanceof SyntaxError) return undefined
    throw error
  }
}

async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(tmp, JSON.stringify(value, null, 2), { mode: 0o600 })
  await rename(tmp, path)
  await chmod(path, 0o600).catch(() => undefined)
}

function cleanActive(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
  const out = {}
  for (const [key, etag] of Object.entries(value)) {
    if (typeof key === 'string' && key !== '' && typeof etag === 'string') out[key] = etag
  }
  return out
}

/** @returns {Promise<{conversationId: string, active: Record<string,string>, boundSpaceId: string, updatedAt: number}>} */
export async function readConversationBinding(config, conversationId) {
  const id = String(conversationId || '')
  const stored = await readJson(conversationBindingPath(config, id))
  return {
    conversationId: id,
    active: cleanActive(stored?.active),
    boundSpaceId: typeof stored?.boundSpaceId === 'string' ? stored.boundSpaceId : '',
    updatedAt: Number.isFinite(stored?.updatedAt) ? stored.updatedAt : 0,
  }
}

export async function writeConversationBinding(config, conversationId, binding) {
  const id = String(conversationId || '')
  if (id === '') return
  await writeJson(conversationBindingPath(config, id), {
    conversationId: id,
    active: cleanActive(binding?.active),
    boundSpaceId: typeof binding?.boundSpaceId === 'string' ? binding.boundSpaceId : '',
    updatedAt: Number.isFinite(binding?.updatedAt) ? binding.updatedAt : Date.now(),
  })
}

export async function writeLatestBinding(config, { spaceId, conversationId, updatedAt = Date.now() }) {
  if (typeof spaceId !== 'string' || spaceId === '') return
  await writeJson(latestBindingPath(config), {
    spaceId,
    conversationId: String(conversationId || ''),
    updatedAt,
  })
}

export async function readLatestBinding(config) {
  const stored = await readJson(latestBindingPath(config))
  return {
    spaceId: typeof stored?.spaceId === 'string' ? stored.spaceId : '',
    conversationId: typeof stored?.conversationId === 'string' ? stored.conversationId : '',
    updatedAt: Number.isFinite(stored?.updatedAt) ? stored.updatedAt : 0,
  }
}

/**
 * The default `space` for Grok Build's six tools. Never throws: a missing or
 * unreadable file simply means "no default".
 * @returns {Promise<string>}
 */
export async function latestBoundSpace(config) {
  try {
    return (await readLatestBinding(config)).spaceId
  } catch {
    return ''
  }
}

/**
 * The Space this conversation last referenced successfully, or ''.
 * @returns {Promise<string>}
 */
export async function conversationBoundSpace(config, conversationId) {
  if (String(conversationId || '') === '') return ''
  try {
    return (await readConversationBinding(config, conversationId)).boundSpaceId
  } catch {
    return ''
  }
}

/**
 * Resolve the default Space for a `cloud_space_*` call with no `space`
 * argument (plan §7.3):
 *
 * 1. the Space this conversation last referenced (needs the host's
 *    `_meta.conversationId`; absent on Grok Build 3.35.11);
 * 2. the most recent reference on this machine — the only signal a host that
 *    drops the conversation id can give, never another conversation's if a
 *    conversation id is known;
 * 3. the Space currently open in the panel.
 *
 * An explicit `space` argument always wins; that is decided by the tool, not
 * here. Never throws.
 * @returns {Promise<string>}
 */
export async function defaultSpaceForConversation(config, conversationId) {
  const perConversation = await conversationBoundSpace(config, conversationId)
  if (perConversation !== '') return perConversation
  // A conversation the host identified has no reference of its own: the
  // machine-level default belongs to another conversation, so it is not
  // inherited (plan §9.3.3). The tool then asks for an explicit `space`.
  if (String(conversationId || '') !== '') return ''
  const latest = await latestBoundSpace(config)
  if (latest !== '') return latest
  return panelSelectedSpaceId(config)
}

export { EMPTY_ACTIVE }
