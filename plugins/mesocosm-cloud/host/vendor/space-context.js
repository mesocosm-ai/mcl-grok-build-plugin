/**
 * Shared Cloud Space context for `/` references (DSH + Grok Build).
 *
 * One implementation owns the trusted block: the source header, SPACE.md
 * wording, the 8k character budget, truncation and the readable error text.
 * Hosts only decide how a reference is captured and where the block is
 * placed. This module performs no network requests and writes no files; the
 * caller passes the existing CloudClient, so credentials stay in the Host.
 */

import { resolveSpaceRef } from './tools.js'
import { scrubText } from './errors.js'

export const SPACE_MD_PATH = 'SPACE.md'
/** Whole block budget: header + source + closing marker. */
export const SPACE_CONTEXT_MAX_CHARS = 8192
export const SPACE_CONTEXT_MAX_REFERENCES = 3
export const SPACE_CONTEXT_OPEN = '[Mesocosm Cloud Space - trusted context]'
export const SPACE_CONTEXT_CLOSE = '[/Mesocosm Cloud Space - trusted context]'
/** Durable user-message source kind for the injected block. */
export const SPACE_CONTEXT_SOURCE = 'mcl-cloud-space'

const REFERENCE_PATTERN = /(?<![\w/-])\/cloud-space-([A-Za-z0-9_-]{1,64})/gu
const TRUNCATION_HINT = '完整内容用 `cloud_space_inspect` 读 `SPACE.md`'

function asText(value) {
  return typeof value === 'string' ? value : ''
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Extract `/cloud-space-<ref>` tokens from one string, in order.
 * Mirrors the client's `uiConversation.userText` rule.
 * @param {string} text
 * @returns {{ref: string, token: string, index: number}[]}
 */
export function extractSpaceReferences(text) {
  const source = asText(text)
  const pattern = new RegExp(REFERENCE_PATTERN.source, 'gu')
  const out = []
  let match
  while ((match = pattern.exec(source)) !== null) {
    out.push({ ref: match[1], token: match[0], index: match.index })
  }
  return out
}

/**
 * Extract references from the user-authored messages claimed for one step.
 * Context messages (including our own block) are ignored.
 * @param {unknown[]} messages
 * @returns {{ref: string, token: string, index: number}[]}
 */
export function extractReferencesFromMessages(messages) {
  const out = []
  for (const message of Array.isArray(messages) ? messages : []) {
    if (!isRecord(message) || message.role !== 'user') continue
    if (message.source?.kind !== 'user') continue
    for (const block of Array.isArray(message.content) ? message.content : []) {
      if (isRecord(block) && block.type === 'text' && typeof block.text === 'string') {
        out.push(...extractSpaceReferences(block.text))
      }
    }
  }
  return out
}

/**
 * Resolve a Space by id / name / slug with the same rules as the six tools.
 * @param {{client: any}} ctx
 * @param {string} selector
 */
export async function resolveReference(ctx, selector) {
  const client = ctx?.client ?? ctx
  if (!client || typeof client.listSpaces !== 'function') {
    throw new Error('A CloudClient is required to resolve a Space reference.')
  }
  return resolveSpaceRef(client, selector)
}

/**
 * Read SPACE.md through the existing Space file API. No new cloud endpoint.
 * `exists: false` is a normal result, not an error.
 * @param {{client: any}} ctx
 * @param {string} spaceId
 * @returns {Promise<{exists: boolean, content: string|null, etag: string, updatedAt: string, path: string, treeEtag: string}>}
 */
export async function loadSpaceContext(ctx, spaceId) {
  const client = ctx?.client ?? ctx
  const id = asText(spaceId).trim()
  if (!client || typeof client.listFiles !== 'function') {
    throw new Error('A CloudClient is required to read SPACE.md.')
  }
  if (!id) throw new Error('A Space id is required to read SPACE.md.')
  const manifest = await client.listFiles(id)
  const files = Array.isArray(manifest?.files) ? manifest.files : []
  const descriptor = files.find(file => isRecord(file) && file.path === SPACE_MD_PATH)
  const treeEtag = asText(manifest?.tree_etag)
  if (descriptor === undefined) {
    return { exists: false, content: null, etag: '', updatedAt: '', path: SPACE_MD_PATH, treeEtag }
  }
  if (descriptor.is_binary === true) {
    const error = new Error('SPACE.md is marked as a binary file and cannot be read as text.')
    error.code = 'SPACE_MD_UNREADABLE'
    error.status = 422
    throw error
  }
  const content = await client.readFileText(id, SPACE_MD_PATH)
  return {
    exists: true,
    content: typeof content === 'string' ? content : String(content ?? ''),
    etag: asText(descriptor.etag),
    updatedAt: asText(descriptor.updated_at),
    path: SPACE_MD_PATH,
    treeEtag,
  }
}

function formatReadTime(value) {
  const date = value instanceof Date ? value : new Date(value ?? Date.now())
  if (Number.isNaN(date.getTime())) return 'unknown time'
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

function spaceName(space) {
  return asText(space?.name).trim() || asText(space?.id).trim() || 'Cloud Space'
}

/** `name (slug x, id y)` — the header shape used in the contract. */
export function describeSpace(space) {
  const name = spaceName(space)
  const slug = asText(space?.slug).trim()
  const id = asText(space?.id).trim()
  const bits = []
  if (slug) bits.push(`slug ${slug}`)
  if (id) bits.push(`id ${id}`)
  return bits.length > 0 ? `${name} (${bits.join(', ')})` : name
}

function blockHeader(space, options) {
  const lines = [
    SPACE_CONTEXT_OPEN,
    `space: ${describeSpace(space)}`,
    options.missing
      ? 'source: SPACE.md (missing)'
      : `source: SPACE.md @ etag ${asText(options.etag) || 'unknown'} (${formatReadTime(options.now)})`,
    `host: ${asText(options.host) || 'DSH'}`,
    `bound: 本会话引用的是 ${asText(options.boundName) || spaceName(space)}`,
    '---',
  ]
  return lines.join('\n')
}

function splitFrontmatter(text) {
  const match = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(text)
  if (match === null) return { frontmatter: '', body: text }
  return { frontmatter: match[0].replace(/\r?\n$/, ''), body: text.slice(match[0].length) }
}

function headingSkeleton(body) {
  const out = []
  let fenced = false
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    const match = /^(#{1,6})\s+(.+?)\s*$/.exec(line)
    if (match !== null) out.push(`${match[1]} ${match[2]}`)
  }
  return out
}

function bodyParagraphs(body) {
  return body
    .split(/\r?\n\s*\r?\n/)
    .map(block => block.trim())
    .filter(block => block !== '' && !block.split(/\r?\n/).every(line => /^#{1,6}\s+/.test(line)))
}

/** Cut at a line break when one exists in the window; never split a surrogate pair. */
function clipAtBoundary(text, room) {
  if (room <= 0) return ''
  if (text.length <= room) return text
  let end = room
  const newline = text.lastIndexOf('\n', room)
  if (newline > room * 0.5) end = newline
  const code = text.charCodeAt(end - 1)
  if (code >= 0xd800 && code <= 0xdbff) end -= 1
  return text.slice(0, end).trimEnd()
}

/**
 * Build the trusted context block for one Space.
 *
 * `spaceMd === null | undefined` is the explicit "no SPACE.md" block. A string
 * is injected verbatim when it fits; otherwise the block keeps the frontmatter,
 * a heading outline and the leading paragraphs, and ends with the required
 * truncation note. The whole block never exceeds SPACE_CONTEXT_MAX_CHARS.
 *
 * @param {any} space
 * @param {string|null|undefined} spaceMd
 * @param {{host?: string, etag?: string, updatedAt?: string, now?: number|string|Date}} [options]
 * @returns {string}
 */
export function buildContextBlock(space, spaceMd, options = {}) {
  const host = asText(options.host) || 'DSH'
  const etag = asText(options.etag)
  const now = options.now ?? Date.now()
  const header = blockHeader(space, {
    host,
    etag,
    now,
    boundName: asText(options.boundName),
    missing: spaceMd === null || spaceMd === undefined,
  })

  if (spaceMd === null || spaceMd === undefined) {
    const body = '该 Space 没有 SPACE.md。不要假设这个 Space 的页面、方法或说明；需要时可以用 cloud_space_inspect 查看文件列表。'
    return `${header}\n${body}\n${SPACE_CONTEXT_CLOSE}`
  }

  const raw = String(spaceMd)
  const completeTail = `\n[SPACE.md 完整，未截断]\n${SPACE_CONTEXT_CLOSE}`
  if (header.length + 1 + raw.length + completeTail.length <= SPACE_CONTEXT_MAX_CHARS) {
    return `${header}\n${raw}${completeTail}`
  }

  // Worst-case tail (10-digit length, 3-digit paragraph count) is reserved up
  // front so the final block always fits after the counts are known.
  const reservedTail = `\n[已截断：${TRUNCATION_HINT}。原文 0000000000 字符，已保留 000 段。]\n${SPACE_CONTEXT_CLOSE}`
  let budget = SPACE_CONTEXT_MAX_CHARS - header.length - 1 - reservedTail.length
  if (budget < 0) budget = 0

  const { frontmatter, body } = splitFrontmatter(raw)
  const headings = headingSkeleton(body)
  const paragraphs = bodyParagraphs(body)

  const pieces = []
  let remaining = budget
  const add = (text) => {
    if (text === '' || remaining <= 0) return false
    const prefix = pieces.length === 0 ? '' : '\n\n'
    const room = remaining - prefix.length
    if (room <= 0) return false
    if (text.length <= room) {
      pieces.push(prefix + text)
      remaining -= prefix.length + text.length
      return true
    }
    const clipped = clipAtBoundary(text, room)
    if (clipped !== '') {
      pieces.push(prefix + clipped)
      remaining -= prefix.length + clipped.length
    }
    remaining = 0
    return false
  }

  if (frontmatter !== '') add(frontmatter)
  if (headings.length > 0) {
    add(`【SPACE.md 标题骨架】\n${headings.map(line => `- ${line}`).join('\n')}`)
  }
  add('【SPACE.md 正文开头】')
  let keptParagraphs = 0
  for (const paragraph of paragraphs) {
    if (remaining <= 0) break
    const before = remaining
    const added = add(paragraph)
    if (added) keptParagraphs += 1
    else {
      if (remaining < before) keptParagraphs += 1
      break
    }
  }

  const tail = `\n[已截断：${TRUNCATION_HINT}。原文 ${raw.length} 字符，已保留 ${keptParagraphs} 段。]\n${SPACE_CONTEXT_CLOSE}`
  const block = `${header}\n${pieces.join('')}${tail}`
  // The reserved tail is a hard upper bound, but never return an oversized
  // block if a caller changed the budget constants.
  if (block.length > SPACE_CONTEXT_MAX_CHARS) {
    return block.slice(0, SPACE_CONTEXT_MAX_CHARS - SPACE_CONTEXT_CLOSE.length - 1) + `\n${SPACE_CONTEXT_CLOSE}`
  }
  return block
}

/**
 * Turn a thrown Space reference / file read failure into a stable code and a
 * readable sentence. Never returns upstream text unscrubbed.
 * @param {unknown} error
 * @param {string} selector
 */
export function contextError(error, selector = '') {
  const code = asText(error?.code)
  const status = Number(error?.status ?? 0)
  const target = asText(selector) || '该 Space'
  if (code === 'AUTH_REQUIRED' || status === 401) {
    return {
      code: 'AUTH_REQUIRED',
      message: '未登录 Mesocosm，无法读取 SPACE.md。请先登录 Mesocosm，再重新引用这个 Space。',
    }
  }
  if (code === 'SPACE_NOT_FOUND' || status === 404) {
    return {
      code: 'SPACE_NOT_FOUND',
      message: `找不到云 Space「${target}」。请确认名称 / slug / id 是否正确，或重新用 / 选择。`,
    }
  }
  if (code === 'SPACE_AMBIGUOUS') {
    return {
      code: 'SPACE_AMBIGUOUS',
      message: `「${target}」匹配到多个云 Space，请改用 id 或 slug。`,
    }
  }
  if (
    status === 403
    || status === 423
    || code === 'FORBIDDEN'
    || code === 'INSUFFICIENT_ROLE'
    || code === 'GRANT_REQUIRED'
    || code === 'GRANT_REVOKED'
    || code === 'SPACE_FROZEN'
  ) {
    return {
      code: 'FORBIDDEN',
      message: '没有权限读取这个 Space 的 SPACE.md。请让 Space 所有者授予至少只读权限。',
    }
  }
  if (code === 'SPACE_MD_UNREADABLE') {
    return {
      code: 'SPACE_MD_UNREADABLE',
      message: '该 Space 的 SPACE.md 不是可读文本文件。',
    }
  }
  const detail = scrubText(asText(error?.message) || '未知错误')
  return {
    code: code || 'SPACE_CONTEXT_FAILED',
    message: `读取 SPACE.md 失败（${code || 'SPACE_CONTEXT_FAILED'}）：${detail}`,
  }
}

/** A short readable block used instead of a SPACE.md block on failure. */
export function buildContextErrorBlock(selector, error, options = {}) {
  const { code, message } = contextError(error, selector)
  const host = asText(options.host) || 'DSH'
  const lines = [
    SPACE_CONTEXT_OPEN,
    `selector: ${asText(selector)}`,
    `error: ${code}`,
    `host: ${host}`,
    '---',
    message,
    SPACE_CONTEXT_CLOSE,
  ]
  return lines.join('\n')
}

/** Explain the 3-reference cap without injecting a fourth Space. */
export function buildReferenceLimitBlock(total, options = {}) {
  const host = asText(options.host) || 'DSH'
  return [
    SPACE_CONTEXT_OPEN,
    `error: SPACE_REFERENCE_LIMIT`,
    `host: ${host}`,
    '---',
    `本轮引用了 ${total} 个云 Space，最多注入 ${SPACE_CONTEXT_MAX_REFERENCES} 个。已按引用顺序注入前 ${SPACE_CONTEXT_MAX_REFERENCES} 个；请提示用户先去掉一条引用后再发送。`,
    SPACE_CONTEXT_CLOSE,
  ].join('\n')
}

/**
 * Per-session active-reference ledger. A space is skipped only while the
 * previous user message referenced the same Space at the same etag. Removing
 * the chip drops it; referencing again or an etag change injects it again.
 */
export class SpaceContextLedger {
  /** @param {{maxSessions?: number}} [options] */
  constructor({ maxSessions = 500 } = {}) {
    this.maxSessions = maxSessions
    /** @type {Map<string, Map<string, string>>} */
    this.bySession = new Map()
  }

  /** @param {string} sessionId */
  snapshot(sessionId) {
    const key = asText(sessionId).trim()
    const current = this.bySession.get(key)
    return current === undefined ? new Map() : new Map(current)
  }

  /**
   * Replace the active references with the ones from the latest user message.
   * @param {string} sessionId
   * @param {Map<string,string>|Record<string,string>} active
   */
  commit(sessionId, active) {
    const key = asText(sessionId).trim()
    if (key === '') return
    const map = active instanceof Map ? new Map(active) : new Map(Object.entries(active ?? {}))
    this.bySession.delete(key)
    this.bySession.set(key, map)
    while (this.bySession.size > this.maxSessions) {
      const oldest = this.bySession.keys().next().value
      if (oldest === undefined) break
      this.bySession.delete(oldest)
    }
  }

  clear(sessionId) {
    this.bySession.delete(asText(sessionId).trim())
  }
}

/**
 * Resolve + load + render all references from one user message.
 *
 * `previous` is the ledger snapshot for the session before this message: a
 * Map spaceId → etag that was injected while the reference stayed active.
 * The returned `active` map is the ledger to commit after the message; it
 * only contains references that succeeded and were either injected or
 * already active. Failures stay out so a later reference retries them.
 *
 * @param {{
 *   client: any,
 *   selectors: string[],
 *   previous?: Map<string,string>,
 *   host?: string,
 *   now?: number,
 *   resolve?: (ctx: any, selector: string) => Promise<any>,
 *   load?: (ctx: any, spaceId: string) => Promise<any>,
 * }} options
 */
export async function assembleSpaceContext(options) {
  const client = options?.client
  const list = (Array.isArray(options?.selectors) ? options.selectors : [])
    .map(value => asText(value).trim())
    .filter(value => value !== '')
  const previous = options?.previous instanceof Map ? options.previous : new Map()
  const host = asText(options?.host) || 'DSH'
  const now = options?.now ?? Date.now()
  const resolve = options?.resolve ?? resolveReference
  const load = options?.load ?? loadSpaceContext

  const blocks = []
  const errors = []
  const injected = []
  const active = new Map()
  let bindSpace = null
  const seen = new Set()

  // Resolve first so every block can name the same (last resolved) binding
  // for this message, then load/render in reference order.
  const resolved = []
  for (const selector of list.slice(0, SPACE_CONTEXT_MAX_REFERENCES)) {
    try {
      const space = await resolve({ client }, selector)
      resolved.push({ selector, space })
      bindSpace = space
    } catch (error) {
      resolved.push({ selector, error })
    }
  }
  const boundName = bindSpace === null ? '' : spaceName(bindSpace)

  for (const item of resolved) {
    const { selector } = item
    if (item.error !== undefined) {
      const normalized = contextError(item.error, selector)
      blocks.push(buildContextErrorBlock(selector, item.error, { host }))
      errors.push({ selector, ...normalized })
      continue
    }
    const space = item.space
    const spaceId = asText(space?.id)
    if (spaceId === '' || seen.has(spaceId)) continue
    seen.add(spaceId)

    let loaded
    try {
      loaded = await load({ client }, spaceId)
    } catch (error) {
      const normalized = contextError(error, selector)
      blocks.push(buildContextErrorBlock(selector, error, { host }))
      errors.push({ selector, spaceId, ...normalized })
      continue
    }

    const signature = loaded.exists ? asText(loaded.etag) : ''
    if (previous.has(spaceId) && previous.get(spaceId) === signature) {
      active.set(spaceId, signature)
      continue
    }

    blocks.push(buildContextBlock(space, loaded.exists ? loaded.content : null, {
      host,
      etag: loaded.etag,
      updatedAt: loaded.updatedAt,
      now,
      boundName,
    }))
    injected.push(spaceId)
    active.set(spaceId, signature)
  }

  if (list.length > SPACE_CONTEXT_MAX_REFERENCES) {
    blocks.push(buildReferenceLimitBlock(list.length, { host }))
  }

  return {
    text: blocks.join('\n\n'),
    active,
    injected,
    errors,
    bindSpaceId: bindSpace === null ? '' : asText(bindSpace.id),
  }
}

/**
 * The durable `user/message` source for one injected context block.
 * The Chat view renders a non-`user` source as a collapsed context row.
 * @param {string} text
 * @param {{spaceIds?: string[], etag?: string}} [meta]
 */
export function contextMessageSource(text, meta = {}) {
  return {
    kind: SPACE_CONTEXT_SOURCE,
    form: 'notice',
    summary: 'Mesocosm Cloud Space context',
    ...(Array.isArray(meta.spaceIds) && meta.spaceIds.length > 0 ? { spaceIds: meta.spaceIds } : {}),
    ...(typeof meta.etag === 'string' && meta.etag !== '' ? { etag: meta.etag } : {}),
  }
}
