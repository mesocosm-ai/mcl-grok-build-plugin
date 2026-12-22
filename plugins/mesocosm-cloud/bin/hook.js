#!/usr/bin/env node
/**
 * Grok Build `beforeSubmitPrompt` hook for `/space <name|slug|id>`.
 *
 * Grok Build's plugin hook API passes the prompt on stdin and accepts
 * `additional_context` in the JSON response. The hook uses the shared
 * `host/vendor/space-context.js` (byte-identical to DSH's module) to resolve
 * the Space, read SPACE.md and produce exactly the same trusted block the
 * DSH plugin appends. It also records the reference so the MCP server can
 * use the most recent Space as the default for `cloud_space_*`.
 *
 * No token, bearer or absolute path is written to stdout or to the binding
 * files. Everything printed on stdout must be the hook's JSON response.
 */

import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../host/config.js'
import { createCredentialStore } from '../host/credentials.js'
import { CloudClient } from '../host/vendor/cloud-client.js'
import { TokenStore } from '../host/vendor/token-store.js'
import {
  assembleSpaceContext,
  buildContextErrorBlock,
  extractSpaceReferences,
} from '../host/vendor/space-context.js'
import { resolveSpaceFromList } from '../host/vendor/tools.js'
import {
  readConversationBinding,
  writeConversationBinding,
  writeLatestBinding,
} from '../host/space-binding.js'

export const HOST_NAME = 'Grok Build'

function stripQuotes(value) {
  const text = String(value || '').trim()
  if (text.length >= 2) {
    const first = text[0]
    const last = text[text.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) return text.slice(1, -1).trim()
  }
  return text
}

/**
 * Candidate selectors for the text after one `/space` token. A quoted selector
 * wins; otherwise the whole rest of the line, then progressively shorter
 * whitespace prefixes, so a name containing spaces still resolves when the
 * user adds a question after it.
 * @param {string} rest
 * @returns {string[]}
 */
function candidatesFromRest(rest) {
  const text = String(rest || '')
  const leading = text.length - text.replace(/^[\s\u3000]+/, '').length
  const body = text.slice(leading)
  if (body === '') return []
  if (body[0] === '"' || body[0] === "'") {
    const quote = body[0]
    const end = body.indexOf(quote, 1)
    if (end > 1) return [body.slice(1, end).trim()].filter(Boolean)
  }
  const line = body.split(/\r?\n/)[0].trim()
  if (line === '') return []
  const out = []
  const add = (value) => { if (value !== '' && !out.includes(value)) out.push(value) }
  add(line)
  const tokens = line.split(/\s+/)
  for (let count = tokens.length - 1; count >= 1; count -= 1) add(tokens.slice(0, count).join(' '))
  add(tokens[0])
  return out
}

/**
 * All `/space` invocations plus the DSH-compatible `/cloud-space-<id>` token.
 * @param {string} prompt
 * @returns {{selector: string, candidates: string[]}[]}
 */
export function extractPromptInvocations(prompt) {
  const text = String(prompt ?? '')
  const invocations = []
  for (const line of text.split(/\r?\n/)) {
    // `/space` or the collision-safe qualified form `/<plugin>:space`.
    const pattern = /(^|[\s\u3000])\/(?:[A-Za-z0-9_-]+:)?space(?=[\s\u3000]|$)/gu
    let match
    while ((match = pattern.exec(line)) !== null) {
      const rest = line.slice(match.index + match[0].length)
      const candidates = candidatesFromRest(rest)
      if (candidates.length > 0) invocations.push({ selector: candidates[0], candidates })
    }
  }
  for (const reference of extractSpaceReferences(text)) {
    invocations.push({ selector: reference.ref, candidates: [reference.ref] })
  }
  return invocations
}

/**
 * Primary selector of each invocation, in prompt order.
 * @param {string} prompt
 * @returns {string[]}
 */
export function extractPromptSelectors(prompt) {
  const out = []
  for (const invocation of extractPromptInvocations(prompt)) {
    if (!out.includes(invocation.selector)) out.push(invocation.selector)
  }
  return out
}

function makeClient(config) {
  const credentials = createCredentialStore({ store: config.credentialStore, homeDir: config.homeDir })
  const tokens = new TokenStore({ credentials, apiBase: config.apiBase })
  return new CloudClient({
    apiBase: config.apiBase,
    clientVersion: config.clientVersion,
    timeoutMs: Math.min(Number(config.timeoutMs) || 30_000, 15_000),
    tokens,
  })
}

/**
 * Compute the hook response for one payload.
 * @param {{prompt?: string, conversation_id?: string}} input
 * @param {{config?: any, client?: any}} [options]
 * @returns {Promise<{continue: boolean, additional_context?: string}>}
 */
export async function runHook(input, options = {}) {
  const config = options.config ?? loadConfig()
  const conversationId = typeof input?.conversation_id === 'string' ? input.conversation_id : ''
  const invocations = extractPromptInvocations(input?.prompt)

  if (invocations.length === 0) {
    // The reference is no longer in the prompt: drop the active ledger so a
    // later reference injects again, and clear the conversation's binding so a
    // message without the chip is not silently sent to that Space
    // (plan §9.2.6). The machine-level "most recent" file is kept: hosts that
    // forward no conversation id rely on it.
    if (conversationId !== '') {
      const binding = await readConversationBinding(config, conversationId)
      if (Object.keys(binding.active).length > 0 || binding.boundSpaceId !== '') {
        await writeConversationBinding(config, conversationId, { active: {}, boundSpaceId: '', updatedAt: Date.now() })
      }
    }
    return { continue: true }
  }

  const client = options.client ?? makeClient(config)
  const binding = await readConversationBinding(config, conversationId)
  const previous = new Map(Object.entries(binding.active))
  const now = typeof options.now === 'function' ? options.now() : (Number.isFinite(options.now) ? options.now : Date.now())
  let selectors = [...new Set(invocations.map(invocation => invocation.selector))]
  let resolve
  try {
    // Resolve the candidate prefixes against one Space list, then hand the
    // resolved ids to the shared assembler (which resolves them again through
    // this same cached list, so no extra network round-trip).
    const payload = await client.listSpaces()
    const list = Array.isArray(payload?.spaces) ? payload.spaces : []
    resolve = async (_ctx, selector) => resolveSpaceFromList(list, selector)
    selectors = []
    for (const invocation of invocations) {
      let resolved = ''
      for (const candidate of invocation.candidates) {
        try {
          resolved = resolveSpaceFromList(list, candidate).id
          break
        } catch {
          // try the next, shorter candidate
        }
      }
      const selector = resolved || invocation.selector
      if (!selectors.includes(selector)) selectors.push(selector)
    }
  } catch {
    // listSpaces itself failed (AUTH_REQUIRED, network…): let the shared
    // assembler map that error to the same readable block DSH would inject.
  }
  try {
    const result = await assembleSpaceContext({
      client,
      selectors,
      previous,
      host: HOST_NAME,
      now,
      ...(resolve === undefined ? {} : { resolve }),
    })
    await writeConversationBinding(config, conversationId, {
      active: Object.fromEntries(result.active),
      boundSpaceId: result.bindSpaceId || binding.boundSpaceId,
      updatedAt: Date.now(),
    })
    if (result.bindSpaceId !== '') {
      await writeLatestBinding(config, {
        spaceId: result.bindSpaceId,
        conversationId,
        updatedAt: Date.now(),
      })
    }
    if (result.text === '') return { continue: true }
    return { continue: true, additional_context: result.text }
  } catch (error) {
    // The shared error wording is readable for the model; never echo a token.
    const block = buildContextErrorBlock(selectors[0] || '', error, { host: HOST_NAME })
    return { continue: true, additional_context: block }
  }
}

async function readStdin() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

async function main() {
  let input = {}
  try {
    const raw = await readStdin()
    if (raw.trim() !== '') input = JSON.parse(raw)
  } catch {
    // A malformed hook payload must not block the prompt.
    process.stdout.write(JSON.stringify({ continue: true }) + '\n')
    return
  }
  try {
    const result = await runHook(input)
    process.stdout.write(JSON.stringify(result) + '\n')
  } catch (error) {
    process.stderr.write(`[mesocosm-cloud hook] ${error instanceof Error ? error.message : String(error)}\n`)
    process.stdout.write(JSON.stringify({ continue: true }) + '\n')
  }
}

function isMainModule() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isMainModule()) await main()
