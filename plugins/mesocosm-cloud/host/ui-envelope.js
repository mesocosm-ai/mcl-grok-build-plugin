/**
 * UI projection for the shared MCP App card.
 *
 * The shared card (`ui/app.js`) was written for the hosted gateway's
 * `mcl_inspect_space` / `mcl_invoke_space` envelopes. The plugin keeps the DSH
 * tool results exactly as they are (text + `structuredContent` are what the
 * model reads), and adds a second, UI-only projection under
 * `result._meta.mesocosmUi` in the gateway's shape. `ui/app.js` prefers that
 * projection and falls back to the normal envelope, so the same document also
 * works against the gateway when a host mounts it for both servers.
 *
 * No token, user input or account secret is copied into the projection.
 */

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function asText(value) {
  return typeof value === 'string' ? value : ''
}

function nameMap(names) {
  const out = {}
  for (const item of Array.isArray(names) ? names : []) {
    if (typeof item === 'string' && item) out[item] = {}
    else if (isRecord(item) && typeof item.name === 'string' && item.name) out[item.name] = item
  }
  return out
}

/** Query results use `items` in the cloud API and `rows` in the card. */
function queryValues(query) {
  if (!isRecord(query)) return query
  if (Array.isArray(query.items)) return { rows: query.items, total: query.total, ...query }
  return query
}

/**
 * Token-free account summary shown in the card header.
 *
 * `signInUrl`, when present, is a loopback URL the plugin is already listening
 * on: the card opens it so the account can be signed in from the browser.
 */
export function accountGrant(session, signInUrl) {
  if (!session) {
    return {
      status: 'signed-out',
      scopes: [],
      writable: false,
      ...(signInUrl ? { sign_in_url: signInUrl } : {}),
    }
  }
  return {
    status: 'signed-in',
    email: asText(session.user?.email),
    display_name: asText(session.user?.displayName) || asText(session.user?.email),
    scopes: ['account'],
    expires_at: asText(session.expiresAt),
    refresh_expires_at: asText(session.refreshTokenExpiresAt),
    writable: true,
  }
}

function inspectResult(result) {
  const source = isRecord(result?.result) ? result.result : {}
  const data = isRecord(source.data) ? source.data : null
  const projected = {}
  if (isRecord(source.mcl)) {
    projected.mcl = {
      entry: asText(source.mcl.entry) || '/',
      pages: Array.isArray(source.mcl.pages) ? source.mcl.pages : [],
      page_methods: Array.isArray(source.mcl.page_methods) ? source.mcl.page_methods : [],
      runtime_snapshot_id: asText(source.mcl.runtime_snapshot_id),
    }
  }
  if (isRecord(source.mcs)) {
    projected.mcs = {
      methods: Array.isArray(source.mcs.methods) ? source.mcs.methods : [],
      runtime_snapshot_id: asText(source.mcs.runtime_snapshot_id),
    }
  }
  if (data) {
    projected.data = {
      schema: {
        collections: nameMap(data.collections),
        roots: nameMap(data.roots),
      },
      data_version: Number(data.data_version) || 0,
    }
    if (data.query !== undefined) projected.data.values = queryValues(data.query)
  }
  return projected
}

/**
 * Build the `_meta.mesocosmUi` value for one tool result.
 *
 * @param {{ toolName: string, args?: Record<string, unknown>, result: any, session?: any }} input
 * @returns {Record<string, unknown> | undefined}
 */
export function uiProjection({ toolName, args, result, session, signInUrl }) {
  if (toolName !== 'cloud_space_inspect' && toolName !== 'cloud_space_invoke') return undefined
  if (!isRecord(result)) return undefined
  const spaceId = asText(result.space?.id)
  const grant = accountGrant(session, signInUrl)
  const projection = {
    ok: result.ok !== false,
    tool: toolName,
    space_id: spaceId,
    grant,
  }
  if (result.ok === false) {
    projection.error = result.error
    projection.hint = result.hint
    return projection
  }
  if (toolName === 'cloud_space_inspect') {
    projection.returnData = {
      targets: Array.isArray(result.targets) ? result.targets : [],
      space_id: spaceId,
      result: inspectResult(result),
    }
    projection.diagnostics = Array.isArray(result.diagnostics) ? result.diagnostics : []
    projection.treeEtag = asText(result.treeEtag)
    return projection
  }
  projection.returnData = result.returnData ?? null
  projection.statePatch = isRecord(result.statePatch) ? result.statePatch : {}
  projection.dataPatch = isRecord(result.dataPatch) ? result.dataPatch : {}
  projection.idempotentReplay = result.idempotentReplay === true
  projection.queue_wait_ms = result.queueWaitMs
  projection.queue_tier = asText(result.queueTier)
  projection.diagnostics = []
  return projection
}

/** Attach the projection to an MCP tool result without touching its text. */
export function withUiProjection(mcpResult, projection) {
  if (!projection) return mcpResult
  return { ...mcpResult, _meta: { ...(mcpResult._meta || {}), mesocosmUi: projection } }
}
