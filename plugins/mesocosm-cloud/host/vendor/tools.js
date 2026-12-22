/**
 * Agent tools for hosted Mesocosm Cloud Spaces.
 *
 * These tools use the same Host `CloudClient` / `TokenStore` as the right
 * sidebar bridge. They never read cookies or tokens from the browser; the
 * Mesocosm session stays in `ctx.credentials` and is refreshed here when
 * needed. The operation names deliberately differ from the local `mcl_*` tools
 * so one Agent can use both local and cloud Spaces in the same session.
 */

import { normalizeRoute } from './cloud-client.js'
import { randomUUID } from 'node:crypto'
import {
  DEFAULT_READ_LINES,
  MAX_READ_LINES,
  SourceTextError,
  applyEdits,
  compileLanguageForPath,
  detectEol,
  diagnosticsFailed,
  globToRegExp,
  isTextPath,
  numberLines,
  splitLines,
} from './source-text.js'
import { renderPlainView } from './plain-view.js'

const TARGETS = Object.freeze(['mcl', 'mcs', 'data', 'files'])
const MODES = Object.freeze(['ACCESS', 'DEVELOPMENT'])
const KINDS = Object.freeze(['auto', 'mcs', 'page'])
const MAX_SOURCE_CHARS = 120_000
const MAX_GREP_FILES = 120
const MAX_GREP_BYTES = 6 * 1024 * 1024
const MAX_GREP_MATCHES = 500

const RESULT_SCHEMA = { type: 'object', additionalProperties: true }

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function asText(value) {
  return typeof value === 'string' ? value : ''
}

function toolFailure(code, message, details) {
  const error = new Error(message)
  error.code = code
  error.details = details
  return error
}

function errorResult(error) {
  const code = String(error?.code || error?.name || 'CLOUD_TOOL_ERROR')
  const payload = {
    ok: false,
    error: {
      code,
      message: String(error?.message || 'The Cloud Space operation failed.'),
    },
  }
  if (error?.status !== undefined) payload.error.status = error.status
  if (error?.retryable !== undefined) payload.error.retryable = error.retryable
  if (error?.details !== undefined) payload.error.details = error.details
  if (code === 'AUTH_REQUIRED') {
    payload.hint = 'Sign in from the Cloud Space tab first; these tools use the same Host session.'
  }
  if (code === 'QUOTA_EXHAUSTED') {
    const details = isRecord(error?.details) ? error.details : {}
    const limit = Number(details.limit)
    const used = Number(details.used)
    payload.quota = {
      limit: Number.isFinite(limit) ? limit : undefined,
      used: Number.isFinite(used) ? used : undefined,
      tier: asText(details.tier) || undefined,
      tierLabel: asText(details.tier_label) || undefined,
      upgrade: details.upgrade,
    }
    payload.hint = Number.isFinite(limit)
      ? `Cloud Space quota exhausted: ${Number.isFinite(used) ? used : '?'}/${limit} Spaces are in use. Delete a Space or upgrade the plan.`
      : 'Cloud Space quota exhausted. Delete a Space or upgrade the plan.'
  }
  return payload
}

function lossless(value) {
  if (value === undefined) return undefined
  if (value === null) return null
  if (Array.isArray(value)) {
    return value.map(lossless).filter(item => item !== undefined)
  }
  const type = typeof value
  if (type === 'string' || type === 'boolean') return value
  if (type === 'number') return Number.isFinite(value) ? value : null
  if (type === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) {
      const next = lossless(item)
      if (next !== undefined) out[key] = next
    }
    return out
  }
  return null
}

async function guarded(work) {
  try {
    return lossless(await work())
  } catch (error) {
    return lossless(errorResult(error))
  }
}

function spaceBrief(space) {
  if (!isRecord(space)) return {}
  const brief = {
    id: asText(space.id),
    name: asText(space.name),
    slug: asText(space.slug),
    description: asText(space.description),
    status: asText(space.status),
    runtime_mode: asText(space.runtime_mode),
    data_version: Number.isFinite(Number(space.data_version)) ? Number(space.data_version) : undefined,
    updated_at: asText(space.updated_at) || undefined,
  }
  if (space.role !== undefined) brief.role = space.role
  return Object.fromEntries(Object.entries(brief).filter(([, value]) => value !== undefined))
}

/**
 * Resolve a Space selector against a list already returned by `listSpaces()`.
 * Exported so the `/` context path uses exactly the same id / name / slug
 * rules and error codes as the six `cloud_space_*` tools.
 * @param {any[]} list
 * @param {string} ref
 */
export function resolveSpaceFromList(list, ref) {
  const needle = asText(ref).trim()
  if (!needle) throw toolFailure('SPACE_REQUIRED', 'A cloud Space id, name, or slug is required.')
  const rows = Array.isArray(list) ? list : []
  const byId = rows.find(space => asText(space?.id) === needle)
  if (byId) return byId
  const lower = needle.toLowerCase()
  const matches = rows.filter(space => asText(space?.name).toLowerCase() === lower || asText(space?.slug).toLowerCase() === lower)
  if (matches.length === 1) return matches[0]
  if (matches.length > 1) {
    throw toolFailure('SPACE_AMBIGUOUS', `More than one cloud Space matches "${needle}".`, {
      matches: matches.map(spaceBrief),
    })
  }
  throw toolFailure('SPACE_NOT_FOUND', `No cloud Space matches "${needle}".`, {
    spaces: rows.map(spaceBrief),
  })
}

/**
 * Resolve one Space selector through the account's visible Space list.
 * @param {any} client
 * @param {string} ref
 */
export async function resolveSpaceRef(client, ref) {
  const payload = await client.listSpaces()
  const list = Array.isArray(payload?.spaces) ? payload.spaces : []
  return resolveSpaceFromList(list, ref)
}

function normalizeTargets(input) {
  const raw = input === undefined ? ['mcl', 'mcs'] : input
  if (!Array.isArray(raw) || raw.length === 0) {
    throw toolFailure('TARGETS_REQUIRED', 'targets must be a non-empty array.')
  }
  const targets = []
  for (const item of raw) {
    const target = String(item || '').trim().toLowerCase()
    if (!TARGETS.includes(target)) {
      throw toolFailure('TARGET_UNSUPPORTED', `Unsupported target: ${item}. Use ${TARGETS.join(', ')}.`)
    }
    if (!targets.includes(target)) targets.push(target)
  }
  return targets
}

function normalizeMode(input) {
  const mode = String(input || 'ACCESS').trim().toUpperCase()
  if (!MODES.includes(mode)) throw toolFailure('INVALID_MODE', 'mode must be ACCESS or DEVELOPMENT.')
  return mode
}

/** Optional `action` selector; unknown values fail with the allowed list. */
function normalizeAction(input, allowed = ['inspect', 'read', 'grep']) {
  const value = asText(input).trim().toLowerCase()
  if (!value) return allowed[0]
  if (!allowed.includes(value)) {
    throw toolFailure('INVALID_ACTION', `Unsupported action: ${input}. Use ${allowed.join(', ')}.`)
  }
  return value
}

function normalizeKind(input) {
  const kind = String(input || 'auto').trim().toLowerCase()
  if (!KINDS.includes(kind)) throw toolFailure('INVALID_KIND', 'kind must be auto, mcs, or page.')
  return kind
}

function methodRows(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter(isRecord)
    .map(row => ({
      name: asText(row.name),
      key: asText(row.key),
      route: asText(row.route),
      namespace: asText(row.namespace),
      description: asText(row.description),
      access: asText(row.access) || 'read',
      input: isRecord(row.input) ? row.input : {},
      input_schema: row.input_schema,
      return: isRecord(row.return) ? row.return : {},
      execution_mode: asText(row.execution_mode),
    }))
    .filter(row => row.name)
}

function filesPayload(payload) {
  return {
    treeEtag: asText(payload?.tree_etag),
    files: (Array.isArray(payload?.files) ? payload.files : [])
      .filter(isRecord)
      .map(file => ({
        path: asText(file.path),
        size_bytes: Number.isFinite(Number(file.size_bytes)) ? Number(file.size_bytes) : undefined,
        content_type: asText(file.content_type) || undefined,
        is_binary: file.is_binary === true,
        etag: asText(file.etag) || undefined,
        updated_at: asText(file.updated_at) || undefined,
      }))
      .filter(file => file.path),
  }
}

function contentTypeForPath(path) {
  const lower = String(path || '').toLowerCase()
  if (lower.endsWith('.md')) return 'text/markdown; charset=utf-8'
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8'
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8'
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'text/javascript; charset=utf-8'
  if (lower.endsWith('.svg')) return 'image/svg+xml'
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html; charset=utf-8'
  return 'text/plain; charset=utf-8'
}

function clampInt(value, fallback, minimum, maximum) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(maximum, Math.max(minimum, Math.trunc(number)))
}

/** Render one edit preview as `line mark text` rows the model can read directly. */
function formatPreview(rows) {
  return rows.map(row => `${String(row.line).padStart(5, ' ')} ${row.type} ${row.text}`)
}

/**
 * Accept either a single `old_string`/`new_string` pair or an `edits` array and
 * return one normalised list. Callers may mix both only by accident; a pair
 * plus an array is rejected rather than silently ordered.
 */
function normalizeEdits(args) {
  const hasPair = typeof args.old_string === 'string'
  const hasList = Array.isArray(args.edits)
  if (hasPair && hasList) {
    throw toolFailure('INVALID_EDITS', 'Pass either old_string/new_string or edits, not both.')
  }
  if (hasList) {
    if (args.edits.length === 0) throw toolFailure('INVALID_EDITS', 'edits must not be empty.')
    return args.edits.map((edit, index) => {
      if (!isRecord(edit)) throw toolFailure('INVALID_EDITS', `Edit ${index + 1} must be an object.`)
      if (typeof edit.old_string !== 'string') {
        throw toolFailure('INVALID_EDITS', `Edit ${index + 1} needs old_string.`)
      }
      if (edit.new_string !== undefined && typeof edit.new_string !== 'string') {
        throw toolFailure('INVALID_EDITS', `Edit ${index + 1} new_string must be a string.`)
      }
      return {
        oldString: edit.old_string,
        newString: typeof edit.new_string === 'string' ? edit.new_string : '',
        replaceAll: edit.replace_all === true || edit.replaceAll === true,
      }
    })
  }
  if (!hasPair) {
    throw toolFailure('EDIT_OLD_STRING_REQUIRED', 'Provide old_string/new_string or an edits array.')
  }
  if (args.new_string !== undefined && typeof args.new_string !== 'string') {
    throw toolFailure('INVALID_EDITS', 'new_string must be a string.')
  }
  return [{
    oldString: args.old_string,
    newString: typeof args.new_string === 'string' ? args.new_string : '',
    replaceAll: args.replace_all === true || args.replaceAll === true,
  }]
}

function editFailure(error) {
  if (error instanceof SourceTextError) return toolFailure(error.code, error.message, error.details)
  return error
}

export function createCloudTools({ client, defaultSpaceFor, sdkDir = '' }) {
  const spaces = async () => {
    const payload = await client.listSpaces()
    return {
      list: Array.isArray(payload?.spaces) ? payload.spaces : [],
      limits: isRecord(payload?.limits) ? payload.limits : undefined,
      notice: payload?.entitlement_notice ?? undefined,
    }
  }

  const resolveSpace = async (ref, exec) => {
    let needle = asText(ref).trim()
    if (!needle && typeof defaultSpaceFor === 'function') {
      // A session bound from a cloud-triggered turn, a `/` reference or (in
      // Grok Build) the most recent `/space` reference supplies the default;
      // an explicit `space` argument always wins. Hosts without a session id
      // still call the resolver with '' so their own default can apply.
      const sessionId = exec?.agent?.id === undefined ? '' : String(exec.agent.id)
      try {
        needle = asText(await defaultSpaceFor(sessionId)).trim()
      } catch {
        needle = ''
      }
    }
    if (!needle) throw toolFailure('SPACE_REQUIRED', 'A cloud Space id, name, or slug is required.')
    const { list } = await spaces()
    return resolveSpaceFromList(list, needle)
  }

  /**
   * File manifest + exact text of one path. Binary files are refused here so
   * every source tool shares one message instead of returning mojibake.
   */
  const readSource = async (space, path, knownManifest) => {
    const manifest = knownManifest ?? await client.listFiles(space.id)
    const files = (Array.isArray(manifest?.files) ? manifest.files : []).filter(isRecord)
    const descriptor = files.find(file => asText(file.path) === path)
    if (!descriptor) {
      throw toolFailure('FILE_NOT_FOUND', `The Space has no file at ${path}.`, {
        files: files.map(file => asText(file.path)).filter(Boolean),
      })
    }
    if (descriptor.is_binary === true) {
      throw toolFailure('BINARY_FILE', 'Only text source files can be read by this tool.', {
        path,
        content_type: asText(descriptor.content_type),
      })
    }
    const content = await client.readFileText(space.id, path)
    return {
      descriptor,
      content: typeof content === 'string' ? content : String(content ?? ''),
      treeEtag: asText(manifest?.tree_etag),
      files,
    }
  }

  /**
   * The page artifact the sidebar would mount: runtime/start carries the entry
   * page, subpages come from runtime/page. `notFound` lets callers distinguish
   * a missing route from a transport failure.
   */
  const pageArtifact = async (space, route) => {
    const targetRoute = String(route || '/').trim() || '/'
    const start = await client.runtimeStart(space.id, targetRoute)
    const settings = isRecord(start?.runtime) ? start.runtime : {}
    if (targetRoute === '/' && isRecord(start?.entry_page) && isRecord(start.entry_page.ir)) {
      return {
        artifact: start.entry_page,
        settings,
        dataVersion: Number(start.data_version ?? 0),
        start,
      }
    }
    try {
      const artifact = await client.runtimePage(space.id, targetRoute)
      return { artifact: isRecord(artifact) ? artifact : null, settings, dataVersion: Number(start?.data_version ?? 0), start }
    } catch (error) {
      if (error?.status === 404 || error?.code === 'PAGE_NOT_FOUND') {
        return { artifact: null, settings, dataVersion: Number(start?.data_version ?? 0), start, notFound: true }
      }
      throw error
    }
  }

  /** Compile one stored source file and shape the diagnostics consistently. */
  const verifySource = async (space, path) => {
    const language = compileLanguageForPath(path)
    if (!language) return { checked: false, reason: 'not-a-compilable-source-file' }
    const result = await client.runtimeCompile(space.id, { language, source: '', path })
    const diagnostics = Array.isArray(result?.diagnostics) ? result.diagnostics : []
    return {
      checked: true,
      language,
      ok: !diagnosticsFailed(diagnostics),
      snapshotId: asText(result?.snapshotId),
      currentSnapshotId: asText(result?.currentSnapshotId),
      diagnostics,
    }
  }

  /**
   * Search the stored text sources with a JavaScript RegExp. The manifest is
   * the whitelist: binary files and non-text extensions are never read, the
   * glob narrows by path, and the scan stops at explicit limits.
   */
  const grepSources = async (space, { pattern, include, ignoreCase, contextLines, maxMatches }) => {
    if (!pattern) throw toolFailure('PATTERN_REQUIRED', 'A regular expression pattern is required.')
    let regex
    try {
      regex = new RegExp(pattern, ignoreCase === true ? 'i' : '')
    } catch (error) {
      throw toolFailure('INVALID_PATTERN', `The regular expression is invalid: ${error.message}`)
    }
    const includeText = asText(include).trim()
    let glob = null
    try {
      glob = globToRegExp(includeText)
    } catch (error) {
      throw toolFailure('INVALID_INCLUDE', `The include glob is invalid: ${error.message}`)
    }
    const context = clampInt(contextLines, 0, 0, 3)
    const limit = clampInt(maxMatches, 100, 1, MAX_GREP_MATCHES)
    const manifest = await client.listFiles(space.id)
    const all = (Array.isArray(manifest?.files) ? manifest.files : []).filter(isRecord)
    const candidates = all.filter(file => (
      file.is_binary !== true
      && isTextPath(file.path)
      && (glob === null || glob.test(asText(file.path)))
    ))
    const selected = candidates.slice(0, MAX_GREP_FILES)
    let filesScanned = 0
    let filesSkipped = 0
    let bytesRead = 0
    let truncated = candidates.length > selected.length
    const matches = []
    for (const file of selected) {
      if (matches.length >= limit) {
        truncated = true
        break
      }
      const path = asText(file.path)
      let content
      try {
        content = await client.readFileText(space.id, path)
      } catch {
        filesSkipped += 1
        continue
      }
      if (typeof content !== 'string') {
        filesSkipped += 1
        continue
      }
      bytesRead += content.length
      if (bytesRead > MAX_GREP_BYTES) {
        truncated = true
        break
      }
      filesScanned += 1
      const lines = splitLines(content)
      for (let index = 0; index < lines.length; index += 1) {
        if (!regex.test(lines[index])) continue
        const match = {
          path,
          line: index + 1,
          text: lines[index].slice(0, 400),
        }
        const column = lines[index].search(regex)
        if (column >= 0) match.column = column + 1
        if (context > 0) {
          match.context = []
          const from = Math.max(0, index - context)
          const to = Math.min(lines.length - 1, index + context)
          for (let cursor = from; cursor <= to; cursor += 1) {
            match.context.push({
              line: cursor + 1,
              text: lines[cursor].slice(0, 400),
              match: cursor === index,
            })
          }
        }
        matches.push(match)
        if (matches.length >= limit) {
          truncated = true
          break
        }
      }
    }
    return {
      pattern,
      include: includeText || undefined,
      treeEtag: asText(manifest?.tree_etag) || undefined,
      filesScanned,
      filesSkipped,
      matchCount: matches.length,
      matches,
      truncated,
    }
  }

  const listTool = {
    name: 'cloud_space_list',
    description:
      'List Mesocosm Cloud Spaces for the signed-in account. Returns spaces[] (id, name, slug, description, status, runtime_mode, data_version, updated_at, role), limits and an optional entitlement notice. Call this first when a Cloud Space id is unknown; every other cloud_space_* tool takes space as an id, display name or slug. The Cloud Space sidebar must be signed in first (AUTH_REQUIRED otherwise, without any upstream request).',
    parameters: {},
    output: {
      schema: RESULT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, undefined, 2) }],
    },
    async execute() {
      return guarded(async () => {
        const payload = await spaces()
        return {
          ok: true,
          spaces: payload.list.map(spaceBrief),
          limits: payload.limits,
          notice: payload.notice,
        }
      })
    },
  }

  /**
   * One read/search entry point for a cloud Space. `action` is optional: with
   * none, the tool inspects (and reads `path` when given); `grep` searches the
   * stored text sources; `read` returns a numbered, paged file.
   */
  const inspectTool = {
    name: 'cloud_space_inspect',
    description:
      'Inspect or view a Mesocosm Cloud Space by id, name or slug. One read/search entry point: no action inspects the Space; choose an action to view the rendered page, read one source file, or search the stored sources. Never writes files. The Cloud Space sidebar must be signed in first.',
    parameters: {
      space: {
        type: 'string',
        description: 'Optional in a session bound to a Cloud Space by a DSH cloud trigger; otherwise the Cloud Space id, display name, or slug.',
      },
      action: {
        type: 'string',
        enum: ['inspect', 'render', 'read', 'grep'],
        description: 'inspect (default): Space summary, pages and page script methods, MCS methods, diagnostics, file metadata, optional data query. read: one source file with "N→" line numbers, paging and etag. grep: regex over stored text sources, returns path/line/column hits. render: mounts the page at route with the MCL renderer under jsdom, runs its init, and returns plain text only — headings, buttons, inputs, conditions, loops, open dialogs; no stylesheet, style, class, layout or colour. Requires the renderer and jsdom on the Host; if unavailable returns render.available=false with a reason. init may fail: view still returned with render.initError.',
      },
      targets: {
        type: 'array',
        items: { type: 'string', enum: TARGETS },
        description: 'inspect: sections to return. mcl = pages/routes/page script methods; mcs = service methods; data = collections/roots (+dataQuery); files = file metadata. Defaults to [mcl, mcs]. Unknown target → TARGET_UNSUPPORTED.',
      },
      mode: {
        type: 'string',
        enum: MODES,
        description: 'ACCESS hides source; DEVELOPMENT allows path source reads. Defaults to ACCESS for inspect, DEVELOPMENT for read and grep. inspect with path and ACCESS → SOURCE_REQUIRES_DEVELOPMENT.',
      },
      route: {
        type: 'string',
        description: 'render: page route to view, default "/"; missing page → PAGE_NOT_FOUND. inspect: optional page route to include the raw page artifact (ir, style_text, initial_state, script_methods) as result.mcl.page.',
      },
      path: {
        type: 'string',
        description: 'read: Space-relative UTF-8 source path (e.g. main.mcl, sub_pages/kb.mcl); binary → BINARY_FILE, absent → FILE_NOT_FOUND with the accessible paths. inspect + DEVELOPMENT: the whole file as result.source (capped at 120k chars, truncated flag).',
      },
      offset: {
        type: 'integer',
        description: 'read: 1-based first line to return. Defaults to 1; past the end returns an empty page with totalLines.',
      },
      limit: {
        type: 'integer',
        description: `read: maximum lines to return (1-${MAX_READ_LINES}, clamped). Defaults to ${DEFAULT_READ_LINES}.`,
      },
      raw: {
        type: 'boolean',
        description: 'read: return the exact text of the range without "N→" line-number prefixes (the numbered form is display only).',
      },
      pattern: {
        type: 'string',
        description: 'grep: JavaScript regular expression, e.g. "onClick.*save" or "def save_". Invalid → INVALID_PATTERN. Binary files are never searched.',
      },
      include: {
        type: 'string',
        description: 'grep: optional glob filter such as "*.mcl", "sub_pages/**", or "main.mcs". A pattern without / matches basenames at any depth.',
      },
      ignoreCase: {
        type: 'boolean',
        description: 'grep: case-insensitive match. Defaults to false.',
      },
      contextLines: {
        type: 'integer',
        description: 'grep: context lines around each match (0-3, clamped; each hit gains context: [{line, text, match}]). Defaults to 0.',
      },
      maxMatches: {
        type: 'integer',
        description: `grep: stop after this many matches (1-${MAX_GREP_MATCHES}, clamped). Defaults to 100. Also capped at 120 files / 6 MiB; truncated: true says a limit stopped the scan.`,
      },
      dataQuery: {
        type: 'json',
        description: 'inspect: optional data query object and implies target data. Use {collection,where,fields,order,limit,cursor} for a db collection, or {root,path,fields,limit} for a self.data root. collection and root are mutually exclusive; path is a dot path inside the root. Lists return rows/total; other values return value.',
      },
    },
    output: {
      schema: RESULT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, undefined, 2) }],
    },
    async execute(args, exec) {
      return guarded(async () => {
        const action = normalizeAction(args.action, ['inspect', 'render', 'read', 'grep'])
        const space = await resolveSpace(args.space, exec)

        if (action === 'render') {
          const route = normalizeRoute(args.route)
          const page = await pageArtifact(space, route)
          if (!page.artifact || !isRecord(page.artifact.ir)) {
            throw toolFailure(page.notFound ? 'PAGE_NOT_FOUND' : 'RENDER_UNAVAILABLE',
              page.notFound
                ? `No page is defined for route ${route}.`
                : `The runtime returned no page artifact for ${route}.`)
          }
          // The same service mapping the sidebar bridge uses: page methods get
          // `self.`, everything else keeps its name (MCS). No retries, no ids:
          // init is a read of page state, and what the page renders is returned.
          const dispatch = async (input) => {
            try {
              const response = await client.runtimeInvoke(space.id, { method: input.method, args: input.args, route: input.route, state: input.state })
              const merged = {
                ...(isRecord(response?.state_patch) ? response.state_patch : {}),
                ...(isRecord(response?.space_data_patch) ? response.space_data_patch : {}),
              }
              const removed = [
                ...(Array.isArray(response?.state_removed_keys) ? response.state_removed_keys : []),
                ...(Array.isArray(response?.removed_roots) ? response.removed_roots : []),
              ].filter(item => typeof item === 'string')
              for (const key of removed) delete merged[key]
              return {
                isSuccess: true,
                returnData: merged,
                statePatch: merged,
                stateRemovedKeys: removed,
                methodReturnData: response?.method_return_data,
              }
            } catch (error) {
              return {
                isSuccess: false,
                structuredError: {
                  code: String(error?.code || 'REQUEST_FAILED'),
                  message: String(error?.message || 'The page init did not run.'),
                  isRetryable: error?.retryable === true,
                },
                fallbackActionList: [],
              }
            }
          }
          // The cloud runtime filters its compile diagnostics to the user's
          // layer; run the same layer as the sidebar so diagnostics and
          // rendered warnings match it.
          let layerDiagnostics = []
          const runtimeSettings = { ...page.settings }
          try {
            const meta = await client.runtimeInspect(space.id)
            layerDiagnostics = Array.isArray(meta?.diagnostics) ? meta.diagnostics : []
            if (!runtimeSettings.contract_version && meta?.runtime?.contract_version) {
              runtimeSettings.contract_version = meta.runtime.contract_version
            }
          } catch {
            // Diagnostics are informative; a render that already has its
            // artifact should not fail because the metadata read did.
          }
          const view = await renderPlainView({
            spaceId: space.id,
            route,
            artifact: { ...page.artifact, runtime: runtimeSettings },
            dispatch,
            diagnostics: layerDiagnostics,
            sdkDir,
          })
          const result = {
            ok: true,
            space: spaceBrief(space),
            action,
            route,
            treeEtag: asText(page.start?.tree_etag) || undefined,
            render: view,
          }
          if (view.available !== true) {
            result.hint = 'Plain rendering is unavailable here; use action "inspect" with route for the raw page artifact, or action "read" for source. The page itself was not changed.'
          }
          return result
        }

        if (action === 'grep') {
          const result = await grepSources(space, {
            pattern: asText(args.pattern),
            include: args.include,
            ignoreCase: args.ignoreCase,
            contextLines: args.contextLines,
            maxMatches: args.maxMatches,
          })
          return {
            ok: true,
            space: spaceBrief(space),
            action,
            ...result,
            hint: result.truncated
              ? 'Results stopped at the match/file/byte limit. Narrow include or the pattern.'
              : 'Read a hit with action "read" before editing it.',
          }
        }

        if (action === 'read') {
          const path = asText(args.path).trim()
          if (!path) throw toolFailure('FILE_PATH_REQUIRED', 'action "read" needs a Space-relative path.')
          const source = await readSource(space, path)
          const allLines = splitLines(source.content)
          const totalLines = allLines.length
          const offset = clampInt(args.offset, 1, 1, Math.max(1, totalLines + 1))
          const limit = clampInt(args.limit, DEFAULT_READ_LINES, 1, MAX_READ_LINES)
          const start = offset - 1
          const slice = allLines.slice(start, start + limit)
          const truncated = start + slice.length < totalLines
          const raw = args.raw === true
          const body = raw ? slice.join(detectEol(source.content)) : numberLines(slice, offset)
          return {
            ok: true,
            space: spaceBrief(space),
            action,
            path,
            etag: asText(source.descriptor.etag) || undefined,
            content_type: asText(source.descriptor.content_type) || undefined,
            size_bytes: Number.isFinite(Number(source.descriptor.size_bytes)) ? Number(source.descriptor.size_bytes) : undefined,
            totalLines,
            offset,
            returnedLines: slice.length,
            truncated,
            nextOffset: truncated ? offset + slice.length : undefined,
            treeEtag: source.treeEtag || undefined,
            numbered: !raw,
            content: body,
            hint: raw
              ? undefined
              : 'Each line is prefixed "N→" for reference only; the file has no such prefix. Read the whole file before rewriting it, or edit it by anchor with cloud_space_write action "edit".',
          }
        }

        const mode = normalizeMode(args.mode)
        const targets = normalizeTargets(args.targets)
        if (args.dataQuery !== undefined) {
          if (!isRecord(args.dataQuery)) throw toolFailure('INVALID_DATA_QUERY', 'dataQuery must be an object.')
          if (!targets.includes('data')) targets.push('data')
        }
        if (args.route !== undefined && asText(args.route).trim() && !targets.includes('mcl')) targets.push('mcl')
        const path = asText(args.path).trim()
        if (path && mode !== 'DEVELOPMENT') {
          throw toolFailure('SOURCE_REQUIRES_DEVELOPMENT', 'Reading a source file requires mode DEVELOPMENT.')
        }
        const meta = await client.runtimeInspect(space.id)
        const result = {}
        if (targets.includes('mcl')) {
          const pageMethods = methodRows(meta.page_methods)
          const pages = (Array.isArray(meta.pages) ? meta.pages : []).map(page => {
            const route = asText(page.route) || '/'
            const own = pageMethods.filter(method => (method.route || '/') === route)
            return {
              route,
              source_path: asText(page.source_path),
              title: asText(page.title),
              size_bytes: Number.isFinite(Number(page.size_bytes)) ? Number(page.size_bytes) : undefined,
              is_entry: page.is_entry === true,
              script_methods: own.map(method => method.name),
              methods: own,
            }
          })
          result.mcl = {
            entry: '/',
            pages,
            page_methods: pageMethods,
            runtime_snapshot_id: asText(meta.tree_etag),
          }
          if (asText(args.route).trim()) {
            result.mcl.page = await client.runtimePage(space.id, args.route)
          }
        }
        if (targets.includes('mcs')) {
          result.mcs = {
            methods: methodRows(meta.service_methods),
            runtime_snapshot_id: asText(meta.tree_etag),
          }
        }
        if (targets.includes('data')) {
          const collections = await client.dataCollections(space.id)
          result.data = {
            collections: Array.isArray(collections?.collections) ? collections.collections : [],
            roots: Array.isArray(collections?.roots) ? collections.roots : [],
            data_version: Number(collections?.data_version) || 0,
          }
          if (args.dataQuery !== undefined) {
            const query = args.dataQuery
            const collection = asText(query.collection).trim()
            const root = asText(query.root).trim()
            if (!collection && !root) {
              throw toolFailure('INVALID_DATA_QUERY', 'dataQuery.collection or dataQuery.root is required.')
            }
            if (collection && root) {
              throw toolFailure('INVALID_DATA_QUERY', 'dataQuery accepts collection or root, not both.')
            }
            result.data.query = await client.dataQuery(space.id, query)
          }
        }
        let manifest = null
        if (targets.includes('files') || path) {
          manifest = await client.listFiles(space.id)
          if (targets.includes('files')) result.files = filesPayload(manifest).files
        }
        if (path) {
          const { descriptor, content } = await readSource(space, path, manifest)
          const truncated = content.length > MAX_SOURCE_CHARS
          result.source = {
            path,
            size_bytes: descriptor.size_bytes,
            content_type: descriptor.content_type,
            etag: asText(descriptor.etag) || undefined,
            lines: splitLines(content).length,
            content: truncated ? content.slice(0, MAX_SOURCE_CHARS) : content,
            truncated,
            hint: 'Prefer action "read" for line numbers, paging and the etag to edit against; this whole-file read has no line range.',
          }
        }
        return {
          ok: true,
          space: spaceBrief(space),
          action,
          mode,
          targets,
          treeEtag: asText(meta.tree_etag),
          dataVersion: Number(meta.data_version) || 0,
          diagnostics: Array.isArray(meta.diagnostics) ? meta.diagnostics : [],
          result,
        }
      })
    },
  }

  const createTool = {
    name: 'cloud_space_create',
    description:
      'Create a Mesocosm Cloud Space and return its id. Fails with QUOTA_EXHAUSTED (and the current limit/used values) when the account has no Space quota left. Initial source files can be supplied as a path→content map; otherwise the platform template is used. The Cloud Space sidebar must be signed in first.',
    parameters: {
      name: {
        type: 'string',
        required: true,
        description: 'Space name, up to 120 characters.',
      },
      description: {
        type: 'string',
        description: 'Optional description.',
      },
      slug: {
        type: 'string',
        description: 'Optional slug; the server derives a unique one when omitted.',
      },
      templateId: {
        type: 'string',
        description: 'Optional platform template id.',
      },
      files: {
        type: 'json',
        description: 'Optional initial files as a {path: text} object; overrides the platform template; each value is one complete UTF-8 file.',
      },
      data: {
        type: 'json',
        description: 'Optional initial self.data roots as a {root: value} object.',
      },
      runtimeMode: {
        type: 'string',
        enum: ['compat', 'legacy', 'strict'],
        description: 'Runtime mode: strict (structured subset only, nearest dispatch), compat (default; structured where supported, bubble dispatch), legacy (rollback only).',
      },
      idempotencyKey: {
        type: 'string',
        description: 'Optional create idempotency key; generated when omitted. A full plan returns QUOTA_EXHAUSTED with limit/used/tier and creates nothing.',
      },
    },
    output: {
      schema: RESULT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, undefined, 2) }],
    },
    async execute(args, exec) {
      return guarded(async () => {
        const name = asText(args.name).trim()
        if (!name) throw toolFailure('SPACE_NAME_REQUIRED', 'A Space name is required.')
        if (args.files !== undefined && !isRecord(args.files)) {
          throw toolFailure('INVALID_FILES', 'files must be a {path: text} object.')
        }
        if (args.files !== undefined) {
          for (const [path, content] of Object.entries(args.files)) {
            if (!asText(path).trim() || typeof content !== 'string') {
              throw toolFailure('INVALID_FILES', 'Each files entry needs a non-empty path and a string value.')
            }
          }
        }
        if (args.data !== undefined && !isRecord(args.data)) {
          throw toolFailure('INVALID_DATA', 'data must be an object.')
        }
        const idempotencyKey = asText(args.idempotencyKey).trim() || randomUUID()
        const payload = await client.createSpace({
          name,
          description: asText(args.description),
          slug: asText(args.slug),
          templateId: asText(args.templateId),
          files: args.files,
          data: args.data,
          runtimeMode: asText(args.runtimeMode),
        }, idempotencyKey)
        const created = isRecord(payload?.space) ? payload.space : payload
        if (!isRecord(created) || !asText(created.id)) {
          throw toolFailure('CREATE_FAILED', 'The cloud API did not return the created Space.')
        }
        return {
          ok: true,
          space: spaceBrief(created),
          idempotencyKey,
        }
      })
    },
  }

  /**
   * One mutation entry point for the source tree. `action` selects the
   * operation: "edit" (anchored replacement, the normal change), "write"
   * (create or replace a whole file) or "delete". Every branch shares the same
   * etag guard and compile-after-write verification.
   */
  const writeTool = {
    name: 'cloud_space_write',
    description:
      'Change the source tree of a Mesocosm Cloud Space. One mutation entry point: no action edits by anchor; choose write to create or fully replace a file, or delete to remove it. All actions accept expected_etag (from cloud_space_inspect action "read") and fail FILE_CHANGED with current_etag on a stale base. The Cloud Space sidebar must be signed in first.',
    parameters: {
      space: {
        type: 'string',
        description: 'Optional in a session bound to a Cloud Space by a DSH cloud trigger; otherwise the Cloud Space id, display name, or slug.',
      },
      action: {
        type: 'string',
        enum: ['edit', 'write', 'delete'],
        description: 'edit (default): replace anchored text in an existing file — supply old_string + new_string, or an ordered edits[] list; each old_string must match exactly once unless replace_all (zero → EDIT_NOT_FOUND with nearby-line hints, several → EDIT_AMBIGUOUS with line numbers). edits apply in order to one in-memory copy and are written with a single PUT, so a failing later edit leaves the cloud file untouched; no-op edits write nothing (changed=false). Returns changed, replaced, per-edit startLine/preview, new etag, verify.diagnostics. write: create or fully replace a UTF-8 file from content (new file, asset or deliberate rewrite); returns etag, bytes, lines, verify. delete: remove one file, never the Space; returns deleted (accepts expected_etag).',
      },
      path: {
        type: 'string',
        required: true,
        description: 'Space-relative file path, such as main.mcl, main.mcs, or sub_pages/kb.mcl.',
      },
      old_string: {
        type: 'string',
        description: 'edit: exact text to replace, copied verbatim from a read (including indentation). A pasted "N→" line-number block is tolerated (matchMode "line-numbers-stripped") but copy bare lines. Required unless edits is used. Not used by action write/delete.'
      },
      new_string: {
        type: 'string',
        description: 'edit: replacement text; empty string deletes the matched text. Requires old_string or an edits[] entry.',
      },
      replace_all: {
        type: 'boolean',
        description: 'edit: replace every occurrence instead of failing EDIT_AMBIGUOUS when the anchor appears several times.',
      },
      edits: {
        type: 'json',
        description: 'edit: ordered list of {old_string, new_string, replace_all} applied to the same file against the evolving text; entries also accept replaceAll. A failing entry reports its index; nothing is written.',
      },
      content: {
        type: 'string',
        description: 'write: complete UTF-8 file content; the file is replaced. Missing on action write → CONTENT_REQUIRED.',
      },
      contentType: {
        type: 'string',
        description: 'write: optional MIME type; inferred from the extension (.mcl/.mcs/.md/.json/.css/.js/.svg/.html …).',
      },
      expected_etag: {
        type: 'string',
        description: 'Optional etag from a previous read/write/compile. A mismatch fails FILE_CHANGED with current_etag. The guard is a read-then-write check (the cloud API has no conditional PUT): it narrows, but does not remove, a concurrent-write race. Re-read and redo rather than forcing.'
      },
      verify: {
        type: 'boolean',
        description: 'edit/write: compile the file after writing. Default true: .mcl/.mcs are compiled and the diagnostics come back in verify.{checked,language,ok,diagnostics}; a compile failure does not undo the write (warning is set). false skips it. Assets/Markdown report verify.reason "not-a-compilable-source-file".',
      },
    },
    output: {
      schema: RESULT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, undefined, 2) }],
    },
    async execute(args, exec) {
      return guarded(async () => {
        const action = normalizeAction(args.action, ['edit', 'write', 'delete'])
        const space = await resolveSpace(args.space, exec)
        const path = asText(args.path).trim()
        if (!path) throw toolFailure('FILE_PATH_REQUIRED', 'A Space-relative file path is required.')
        const expectedEtag = asText(args.expected_etag).trim()

        if (action === 'delete') {
          if (expectedEtag) {
            const manifest = await client.listFiles(space.id)
            const files = (Array.isArray(manifest?.files) ? manifest.files : []).filter(isRecord)
            const descriptor = files.find(file => asText(file.path) === path)
            const currentEtag = asText(descriptor?.etag)
            if (!descriptor || (currentEtag && currentEtag !== expectedEtag)) {
              throw toolFailure('FILE_CHANGED', `${path} is not at the expected version; re-read it before deleting.`, {
                path,
                expected_etag: expectedEtag,
                current_etag: currentEtag || undefined,
                exists: Boolean(descriptor),
              })
            }
          }
          const result = await client.deleteFile(space.id, path)
          return {
            ok: true,
            action,
            space: spaceBrief(space),
            path,
            deleted: result?.deleted === true,
          }
        }

        if (action === 'write') {
          if (typeof args.content !== 'string') {
            throw toolFailure('CONTENT_REQUIRED', 'action "write" needs content as a string.')
          }
          if (expectedEtag) {
            const manifest = await client.listFiles(space.id)
            const files = (Array.isArray(manifest?.files) ? manifest.files : []).filter(isRecord)
            const descriptor = files.find(file => asText(file.path) === path)
            const currentEtag = asText(descriptor?.etag)
            if (!descriptor || (currentEtag && currentEtag !== expectedEtag)) {
              throw toolFailure('FILE_CHANGED', `${path} is not at the expected version; re-read it before writing.`, {
                path,
                expected_etag: expectedEtag,
                current_etag: currentEtag || undefined,
                exists: Boolean(descriptor),
              })
            }
          }
          const contentType = asText(args.contentType).trim() || contentTypeForPath(path)
          const file = await client.writeFile(space.id, path, args.content, contentType)
          const verify = args.verify === false
            ? { checked: false, reason: 'disabled' }
            : await verifySource(space, path)
          const result = {
            ok: true,
            action,
            space: spaceBrief(space),
            path,
            changed: true,
            contentType,
            etag: asText(file?.etag) || undefined,
            bytes: Buffer.byteLength(args.content, 'utf8'),
            lines: splitLines(args.content).length,
            file: isRecord(file) ? file : {},
            verify,
          }
          if (verify.checked === true && verify.ok !== true) {
            result.warning = 'The file was written, but compiling it reported errors. Fix them before invoking the page or method.'
          }
          return result
        }

        // action === 'edit'
        const edits = normalizeEdits(args)
        const source = await readSource(space, path)
        const currentEtag = asText(source.descriptor.etag)
        if (expectedEtag && currentEtag && expectedEtag !== currentEtag) {
          throw toolFailure('FILE_CHANGED', `${path} changed since it was read; re-read it before editing.`, {
            path,
            expected_etag: expectedEtag,
            current_etag: currentEtag,
          })
        }
        let outcome
        try {
          outcome = applyEdits(source.content, edits)
        } catch (error) {
          throw editFailure(error)
        }
        if (!outcome.changed) {
          return {
            ok: true,
            action,
            space: spaceBrief(space),
            path,
            changed: false,
            etag: currentEtag || undefined,
            lines: outcome.linesAfter,
            hint: 'No edit changed the file; nothing was written.',
          }
        }
        const contentType = contentTypeForPath(path)
        const file = await client.writeFile(space.id, path, outcome.text, contentType)
        const verify = args.verify === false
          ? { checked: false, reason: 'disabled' }
          : await verifySource(space, path)
        const result = {
          ok: true,
          action,
          space: spaceBrief(space),
          path,
          changed: true,
          contentType,
          etag: asText(file?.etag) || undefined,
          bytes: Buffer.byteLength(outcome.text, 'utf8'),
          linesBefore: outcome.linesBefore,
          linesAfter: outcome.linesAfter,
          replaced: outcome.applied.reduce((total, edit) => total + edit.occurrences, 0),
          edits: outcome.applied.map(edit => ({
            index: edit.index,
            occurrences: edit.occurrences,
            matchMode: edit.matchMode,
            startLine: edit.startLine || undefined,
            preview: edit.preview ? formatPreview(edit.preview.rows) : undefined,
            previewTruncated: edit.preview?.truncated === true ? true : undefined,
          })),
          verify,
        }
        if (verify.checked === true && verify.ok !== true) {
          result.warning = 'The file was written, but compiling it reported errors. Fix them before invoking the page or method.'
        }
        return result
      })
    },
  }

  const invokeTool = {
    name: 'cloud_space_invoke',
    description:
      'Invoke an MCS service method or an MCL page script method on a Mesocosm Cloud Space. For a page method pass its route; auto mode resolves service methods first, then page methods on the route (prefixing self.). Methods may write data, so a write method changes the hosted Space; the Host never retries invoke. Use cloud_space_inspect first to discover method names. The Cloud Space sidebar must be signed in first.',
    parameters: {
      space: {
        type: 'string',
        description: 'Optional in a session bound to a Cloud Space by a DSH cloud trigger; otherwise the Cloud Space id, display name, or slug.',
      },
      method: {
        type: 'string',
        required: true,
        description: 'MCS service method name or page script method name; self.<name> always means the page method. Unknown → METHOD_NOT_FOUND listing service_methods and the page_methods on that route.',
      },
      args: {
        type: 'json',
        description: 'Method argument object matching the method @input; defaults to {} → INVALID_ARGS if not an object.',
      },
      route: {
        type: 'string',
        description: 'Page route for page methods; defaults to /. Ignored for MCS methods.',
      },
      state: {
        type: 'json',
        description: 'Optional page state seed for page methods (object, defaults {}); inspect route for the initial state shape.',
      },
      kind: {
        type: 'string',
        enum: KINDS,
        description: 'auto (default): service method first, then a page method on the route (prefixes self.). mcs: force a service method. page: force a page method (prefixes self. if missing). A page method should be reached with kind page when a service method of the same name exists (MCL-DISPATCH-001).',
      },
      idempotencyKey: {
        type: 'string',
        description: 'Optional idempotency key for safe user-driven retries; the same key executes once and idempotentReplay is true when replayed. Never retried automatically by the Host.',
      },
    },
    output: {
      schema: RESULT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, undefined, 2) }],
    },
    async execute(args, exec) {
      return guarded(async () => {
        const space = await resolveSpace(args.space, exec)
        const inputMethod = asText(args.method).trim()
        if (!inputMethod) throw toolFailure('METHOD_REQUIRED', 'A method name is required.')
        if (args.args !== undefined && !isRecord(args.args)) throw toolFailure('INVALID_ARGS', 'args must be an object.')
        if (args.state !== undefined && !isRecord(args.state)) throw toolFailure('INVALID_ARGS', 'state must be an object.')
        const route = normalizeRoute(args.route)
        const kind = normalizeKind(args.kind)
        let method = inputMethod
        let resolvedKind = method.startsWith('self.') ? 'page' : 'mcs'
        let meta = null
        if (kind === 'page') {
          resolvedKind = 'page'
          if (!method.startsWith('self.')) method = `self.${method}`
        } else if (kind === 'mcs') {
          resolvedKind = 'mcs'
        } else if (!method.startsWith('self.')) {
          meta = await client.runtimeInspect(space.id)
          const service = methodRows(meta.service_methods).find(item => item.name === method)
          if (service) {
            resolvedKind = 'mcs'
          } else {
            const page = methodRows(meta.page_methods).find(item => item.name === method && (item.route || '/') === route)
            if (!page) {
              throw toolFailure('METHOD_NOT_FOUND', `No service or page method "${method}" was found on ${route}.`, {
                service_methods: methodRows(meta.service_methods).map(item => item.name),
                page_methods: methodRows(meta.page_methods)
                  .filter(item => (item.route || '/') === route)
                  .map(item => item.name),
              })
            }
            resolvedKind = 'page'
            method = `self.${method}`
          }
        }
        const result = await client.runtimeInvoke(
          space.id,
          { method, args: args.args ?? {}, route, state: args.state ?? {} },
          asText(args.idempotencyKey).trim() || undefined,
        )
        return {
          ok: true,
          space: spaceBrief(space),
          method,
          kind: resolvedKind,
          route,
          treeEtag: meta ? asText(meta.tree_etag) : asText(result?.tree_etag),
          returnData: result?.method_return_data ?? null,
          statePatch: isRecord(result?.state_patch) ? result.state_patch : {},
          stateRemovedKeys: Array.isArray(result?.state_removed_keys) ? result.state_removed_keys : [],
          dataPatch: {
            spaceData: isRecord(result?.space_data_patch) ? result.space_data_patch : {},
            records: Array.isArray(result?.record_changes) ? result.record_changes : [],
            removedRoots: Array.isArray(result?.removed_roots) ? result.removed_roots : [],
          },
          clientActionList: Array.isArray(result?.client_action_list)
            ? result.client_action_list
            : Array.isArray(result?.client_actions)
              ? result.client_actions
              : [],
          executionId: asText(result?.execution_id) || undefined,
          dataVersion: Number.isFinite(Number(result?.data_version)) ? Number(result.data_version) : undefined,
          queueTier: asText(result?.queue_tier) || undefined,
          queueWaitMs: Number.isFinite(Number(result?.queue_wait_ms)) ? Number(result.queue_wait_ms) : undefined,
          durationMs: Number.isFinite(Number(result?.duration_ms)) ? Number(result.duration_ms) : undefined,
          idempotentReplay: result?.idempotent_replay === true,
        }
      })
    },
  }

  const compileTool = {
    name: 'cloud_space_compile',
    description:
      'Compile or check a Mesocosm Cloud Space without writing files or publishing a snapshot. No action compiles MCL/MCS source (inline source or a stored path) and returns diagnostics plus the tree etag; action "diagnostics" returns whole-tree diagnostics and optionally verifies a tree etag. The Cloud Space sidebar must be signed in first.',
    parameters: {
      space: {
        type: 'string',
        description: 'Optional in a session bound to a Cloud Space by a DSH cloud trigger; otherwise the Cloud Space id, display name, or slug.',
      },
      action: {
        type: 'string',
        enum: ['compile', 'diagnostics'],
        description: 'compile (default): validate MCL/MCS source — inline source or a stored path — and return diagnostics, route, sourcePath and snapshotId (the Space tree etag, not a compile revision), ok=false when a diagnostic is error/fatal or its code starts with MCS-FLOW- (MCS-FLOW-* is informational in compat; judge by diagnostics, not by ok alone). diagnostics: whole-tree diagnostics for the current Space; with snapshotId (a tree etag from an earlier read/write/compile) it returns error SNAPSHOT_NOT_CURRENT when the tree moved, otherwise the current diagnostics.',
      },
      language: {
        type: 'string',
        enum: ['MCL', 'MCS'],
        description: 'compile: source language. Optional when path is a .mcl/.mcs file (inferred from the extension); otherwise required → INVALID_LANGUAGE.',
      },
      source: {
        type: 'string',
        description: 'compile: inline source text. Omit when path is set; neither source nor path → SOURCE_REQUIRED.',
      },
      path: {
        type: 'string',
        description: 'compile: Space-relative source path such as main.mcl, main.mcs, or sub_pages/kb.mcl; compiles the stored file.',
      },
      snapshotId: {
        type: 'string',
        description: 'diagnostics: optional tree etag to verify; omit for the current Space. Stale → error SNAPSHOT_NOT_CURRENT with currentSnapshotId.',
      },
    },
    output: {
      schema: RESULT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, undefined, 2) }],
    },
    async execute(args, exec) {
      return guarded(async () => {
        const action = normalizeAction(args.action, ['compile', 'diagnostics'])
        const space = await resolveSpace(args.space, exec)

        if (action === 'diagnostics') {
          const result = await client.runtimeDiagnostics(space.id, asText(args.snapshotId).trim())
          const error = asText(result?.error)
          return {
            ok: !error,
            action,
            space: spaceBrief(space),
            snapshotId: asText(result?.snapshotId),
            currentSnapshotId: asText(result?.currentSnapshotId),
            diagnostics: Array.isArray(result?.diagnostics) ? result.diagnostics : [],
            error,
          }
        }

        const source = asText(args.source)
        const path = asText(args.path).trim()
        if (!source && !path) throw toolFailure('SOURCE_REQUIRED', 'cloud_space_compile needs source or path.')
        const requested = asText(args.language).trim().toUpperCase()
        const language = requested || (path ? compileLanguageForPath(path) : '')
        if (!['MCL', 'MCS'].includes(language)) {
          throw toolFailure('INVALID_LANGUAGE', 'language must be MCL or MCS (or use a .mcl/.mcs path).')
        }
        const result = await client.runtimeCompile(space.id, { language, source, path })
        const diagnostics = Array.isArray(result?.diagnostics) ? result.diagnostics : []
        const failed = diagnosticsFailed(diagnostics)
        const inline = Boolean(source)
        return {
          ok: !failed,
          action,
          space: spaceBrief(space),
          language,
          inline,
          snapshotId: asText(result?.snapshotId),
          currentSnapshotId: asText(result?.currentSnapshotId),
          // The runtime compiles inline source against a synthetic default
          // route/path so it can run the same compiler. Never report those
          // defaults as if the stored main.mcl / main.mcs was compiled.
          route: inline ? null : asText(result?.route),
          sourcePath: inline ? null : asText(result?.source_path),
          diagnostics,
          error: failed ? 'COMPILE_FAILED' : '',
        }
      })
    },
  }

  return [listTool, inspectTool, createTool, writeTool, invokeTool, compileTool]
}
