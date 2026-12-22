/**
 * Mesocosm Cloud Space MCP server (stdio).
 *
 * Grok Build starts this process from the plugin's `.mcp.json`. It speaks
 * newline-delimited JSON-RPC 2.0 on stdio and exposes exactly the six
 * `cloud_space_*` tools the DeepSeek Harness plugin registers, plus the one
 * whitelisted MCP Apps document (`ui://mesocosm/space-app/index.html`).
 *
 * The tool semantics are not re-implemented here: `host/vendor/tools.js` is the
 * DSH plugin's `createCloudTools()` copied verbatim (see `scripts/sync-vendor.mjs`),
 * so `tools/list` names, parameters and actions cannot drift from the baseline.
 *
 * Credentials live on this machine only. The account signs in from the plugin
 * card through the browser (a loopback callback; see host/browser-login.js), and
 * the session is stored here; no token is ever put in a tool result, a UI
 * resource, a log line or an error message.
 */

import { createInterface } from 'node:readline'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { beginBrowserLogin } from './browser-login.js'
import { loadConfig } from './config.js'
import { createCredentialStore } from './credentials.js'
import { CloudClient } from './vendor/cloud-client.js'
import { TokenStore } from './vendor/token-store.js'
import { CloudBridgeError } from './vendor/errors.js'
import { createCloudTools } from './vendor/tools.js'
import { defaultSpaceForConversation } from './space-binding.js'
import { readPanelState } from './panel-state.js'
import { createPanelTool } from './panel-tool.js'
import {
  JSON_MIME_TYPE,
  PANEL_STATE_URI,
  REFERENCES_URI,
  panelStateDocument,
  referencesDocument,
} from './host-surface.js'
import { toolDefinitions } from './schema.js'
import { uiProjection, withUiProjection } from './ui-envelope.js'
import {
  RESOURCE_SIZE_BUDGET_BYTES,
  UI_EXTENSION,
  UI_MIME_TYPE,
  isWhitelisted,
  listResources,
  readResource,
  toolUiMeta,
} from './ui-assets.js'

/**
 * MCP *core* protocol revisions this server speaks, newest first.
 *
 * The newest is `2025-11-25` on purpose: Grok Build's MCP client is
 * `@modelcontextprotocol/sdk` 1.x whose `SUPPORTED_PROTOCOL_VERSIONS` ends at
 * `2025-11-25`, and a host that is handed an unknown revision aborts the
 * handshake instead of falling back. `initialize` therefore negotiates: echo
 * the client's revision when it is in this list, otherwise name the newest one
 * here.
 *
 * `UI_PROTOCOL_VERSION` in `host/ui-assets.js` (`2026-01-26`) is the *MCP Apps*
 * version, negotiated separately in `ui/initialize`. It is not an MCP core
 * revision and must never be returned from `initialize` — doing that was the
 * bug that made Grok Build reject the connection.
 */
const MCP_PROTOCOL_VERSION = '2025-11-25'
const SUPPORTED_MCP_PROTOCOL_VERSIONS = Object.freeze([
  MCP_PROTOCOL_VERSION,
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
  '2024-10-07',
])

const SERVER_INFO = Object.freeze({ name: 'mesocosm-cloud', version: '0.4.0', title: 'Mesocosm Cloud Space' })

const INSTRUCTIONS =
  'Mesocosm Cloud Spaces. Call cloud_space_list first to resolve a Space, then cloud_space_inspect (inspect/render/read/grep), ' +
  'cloud_space_write (edit/write/delete), cloud_space_invoke and cloud_space_compile. ' +
  'cloud_space_create only when the user explicitly asks for a new Space. ' +
  'When the Cloud Space panel is open on a Space, cloud_space_* calls may omit `space`. ' +
  'The account signs in through the Mesocosm website: the plugin card offers a browser sign-in button (grant.sign_in_url). AUTH_REQUIRED means that has not happened yet or the session expired.'

function log(message) {
  // stderr only: stdout carries the JSON-RPC stream.
  try {
    process.stderr.write(`[mesocosm-cloud] ${message}\n`)
  } catch {
    // A closed stderr must never break the protocol loop.
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function jsonrpcError(code, message, data) {
  return { code, message, ...(data === undefined ? {} : { data }) }
}

/**
 * Conversation id of a `tools/call`, when the host passes one.
 *
 * Grok Build 3.35.11 forwards no conversation id (see
 * `docs/host-capabilities-3.35.11.md`), so this normally returns ''. A host
 * that implements `docs/host-contract.md` §4.1 attaches it as
 * `params._meta.conversationId`; the documented aliases are accepted so a host
 * that namespaces its metadata still binds per conversation.
 * @param {any} params
 */
export function conversationIdFromParams(params) {
  const meta = isRecord(params?._meta) ? params._meta : {}
  const candidates = [
    meta.conversationId,
    meta.conversation_id,
    meta['mesocosm/conversationId'],
    meta['cursor/conversationId'],
    meta['grok/conversationId'],
    params?.conversationId,
  ]
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() !== '') return candidate.trim()
  }
  return ''
}

/** A result the model always receives as text + structuredContent. */
function toolResult(payload, { toolName, args, session, signInUrl }) {
  const text = JSON.stringify(payload, undefined, 2)
  const failed = isRecord(payload) && payload.ok === false
  const projection = uiProjection({ toolName, args, result: payload, session, signInUrl })
  const result = {
    content: [{ type: 'text', text: typeof text === 'string' ? text : String(payload) }],
    structuredContent: payload,
    ...(failed ? { isError: true } : {}),
  }
  return withUiProjection(result, projection)
}

export function createServer({ config = loadConfig(), store, now = () => Date.now() } = {}) {
  const credentials = store || createCredentialStore({ store: config.credentialStore, homeDir: config.homeDir })
  const tokens = new TokenStore({ credentials, apiBase: config.apiBase, now })
  const client = new CloudClient({
    apiBase: config.apiBase,
    clientVersion: config.clientVersion,
    timeoutMs: config.timeoutMs,
    tokens,
  })

  /**
   * Conversation id of the `tools/call` currently executing. The shared
   * `createCloudTools()` receives a zero-argument callback, so the id is read
   * from this per-dispatch slot; the stdio loop answers one message at a time.
   */
  let activeConversationId = ''
  // With no conversation id (Grok Build 3.35.11) the default is the most
  // recent `/space` or `/cloud-space-<id>` reference, else the Space open in
  // the panel. An explicit `space` argument always wins.
  const tools = createCloudTools({ client, defaultSpaceFor: () => defaultSpaceForConversation(config, activeConversationId) })

  /**
   * Token-free Space list for the panel and the reference source. The panel
   * first paint must not depend on a model tool call, so this is built here
   * rather than through `cloud_space_list`.
   */
  async function readSpaces() {
    const payload = await client.listSpaces()
    return {
      spaces: Array.isArray(payload?.spaces) ? payload.spaces : [],
      limits: isRecord(payload?.limits) ? payload.limits : undefined,
    }
  }

  const panelTool = createPanelTool({
    config,
    client,
    buildStateDocument: async selected => buildPanelStateDocument(selected),
  })
  const allTools = [...tools, panelTool]
  const byName = new Map(allTools.map(tool => [tool.name, tool]))
  const definitions = toolDefinitions(allTools)

  /**
   * A pending browser sign-in, so the card can offer a link instead of a
   * terminal command. Only one flow is live at a time; it is started when a
   * tool call finds no session and lives for ten minutes.
   */
  let pendingSignIn = null

  function signInUrl() {
    if (pendingSignIn === null) return undefined
    return pendingSignIn.url
  }

  async function ensureSignIn() {
    if (pendingSignIn !== null) return pendingSignIn
    const flow = await beginBrowserLogin({
      webOrigin: config.webOrigin,
      onCode: async code => {
        // Exchange the one-time code for a real session and store it exactly
        // the way the CLI does, so the next tool call is authenticated.
        const payload = await client.request('/auth/website-bridge/exchange', {
          method: 'POST',
          body: { bridge_token: code },
        })
        const { sessionFromAuth } = await import('./vendor/token-store.js')
        await tokens.save(sessionFromAuth(payload, config.apiBase))
        pendingSignIn = null
      },
    })
    pendingSignIn = flow
    flow.completed.catch(() => {
      if (pendingSignIn === flow) pendingSignIn = null
    })
    return flow
  }

  /** Token-free account summary for the card header (never a token). */
  async function sessionSummary() {
    try {
      return await tokens.read()
    } catch {
      return null
    }
  }

  /**
   * `ui://mesocosm/space-app/state` — what the panel paints first. A signed-out
   * account still gets a document (with the browser sign-in URL), never an
   * error, so the panel can render its signed-out state without a failed call.
   */
  async function buildPanelStateDocument(selectedOverride) {
    const session = await sessionSummary()
    const selected = selectedOverride ?? (await readPanelState(config).catch(() => ({ selected: null }))).selected
    if (session === null) {
      await ensureSignIn().catch(() => undefined)
      return panelStateDocument({ session: null, selected: null, signInUrl: signInUrl() })
    }
    try {
      const { spaces, limits } = await readSpaces()
      return panelStateDocument({ session, spaces, limits, selected, signInUrl: signInUrl() })
    } catch (error) {
      if (error?.code === 'AUTH_REQUIRED') {
        await ensureSignIn().catch(() => undefined)
        return panelStateDocument({ session: null, selected: null, signInUrl: signInUrl() })
      }
      return panelStateDocument({
        session,
        selected,
        error: { code: String(error?.code || 'PANEL_STATE_FAILED'), message: String(error?.message || '') },
      })
    }
  }

  /**
   * `ui://mesocosm/space-app/references` — the `/` menu candidates. Same source
   * as the panel list (`client.listSpaces()`), so the two cannot disagree
   * (plan §7.2).
   */
  async function buildReferencesDocument() {
    const session = await sessionSummary()
    if (session === null) {
      await ensureSignIn().catch(() => undefined)
      return referencesDocument({ signedIn: false, signInUrl: signInUrl() })
    }
    try {
      const { spaces } = await readSpaces()
      return referencesDocument({ signedIn: true, spaces, signInUrl: signInUrl() })
    } catch (error) {
      if (error?.code === 'AUTH_REQUIRED') {
        await ensureSignIn().catch(() => undefined)
        return referencesDocument({ signedIn: false, signInUrl: signInUrl() })
      }
      return referencesDocument({
        signedIn: true,
        spaces: [],
        error: { code: String(error?.code || 'REFERENCE_SOURCE_FAILED'), message: String(error?.message || '') },
      })
    }
  }

  async function handleToolsCall(params) {
    const name = typeof params?.name === 'string' ? params.name : ''
    const args = isRecord(params?.arguments) ? params.arguments : {}
    const tool = byName.get(name)
    if (!tool) {
      const error = new CloudBridgeError('METHOD_NOT_FOUND', `Unknown tool "${name}". Available: ${[...byName.keys()].join(', ')}.`, {
        status: 404,
        retryable: false,
      })
      throw error
    }
    let payload
    const previousConversationId = activeConversationId
    activeConversationId = conversationIdFromParams(params)
    try {
      payload = await tool.execute(args, {})
    } catch (error) {
      // A signed-out account still gets a card with a working sign-in link.
      const session = await sessionSummary()
      if (session === null) await ensureSignIn().catch(() => undefined)
      throw error
    } finally {
      activeConversationId = previousConversationId
    }
    const session = await sessionSummary()
    if (session === null) await ensureSignIn().catch(() => undefined)
    return toolResult(payload, { toolName: name, args, session, signInUrl: signInUrl() })
  }

  async function dispatch(method, params) {
    switch (method) {
      case 'initialize': {
        const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion : ''
        const protocolVersion = SUPPORTED_MCP_PROTOCOL_VERSIONS.includes(requested) ? requested : MCP_PROTOCOL_VERSION
        return {
          protocolVersion,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            logging: {},
            extensions: { [UI_EXTENSION]: { mimeTypes: [UI_MIME_TYPE] } },
          },
          serverInfo: SERVER_INFO,
          instructions: INSTRUCTIONS,
        }
      }
      case 'ping':
        return {}
      case 'tools/list':
        return {
          tools: definitions.map(({ tool, name, description, inputSchema }) => {
            const meta = toolUiMeta(name)
            const annotations = isRecord(tool?.annotations)
              ? tool.annotations
              : { readOnlyHint: name === 'cloud_space_list' || name === 'cloud_space_inspect' || name === 'cloud_space_compile' }
            return {
              name,
              title: name,
              description,
              inputSchema,
              annotations,
              ...(Object.keys(meta).length > 0 ? { _meta: meta } : {}),
            }
          }),
        }
      case 'tools/call':
        return handleToolsCall(params)
      case 'resources/list':
        return { resources: listResources() }
      case 'resources/templates/list':
        return { resourceTemplates: [] }
      case 'resources/read': {
        const uri = typeof params?.uri === 'string' ? params.uri : ''
        if (!isWhitelisted(uri)) {
          throw jsonrpcError(-32002, `Resource not found: ${uri}`, { uri })
        }
        if (uri === PANEL_STATE_URI || uri === REFERENCES_URI) {
          const document = uri === PANEL_STATE_URI ? await buildPanelStateDocument() : await buildReferencesDocument()
          return {
            contents: [
              {
                uri,
                mimeType: JSON_MIME_TYPE,
                text: JSON.stringify(document, undefined, 2),
                _meta: uri === PANEL_STATE_URI
                  ? { panel: document.panel ?? null }
                  : { composerReference: document.source ?? null },
              },
            ],
          }
        }
        const content = readResource(uri, { webOrigin: config.webOrigin })
        const bytes = Buffer.byteLength(content.contents[0].text, 'utf8')
        if (bytes > RESOURCE_SIZE_BUDGET_BYTES) {
          throw jsonrpcError(-32603, `The UI document is ${bytes} bytes, over the ${RESOURCE_SIZE_BUDGET_BYTES} byte budget.`)
        }
        return content
      }
      case 'completion/complete':
        return { completion: { values: [], total: 0, hasMore: false } }
      case 'logging/setLevel':
        return {}
      case 'shutdown':
        return {}
      default:
        throw jsonrpcError(-32601, `Method not found: ${method}`)
    }
  }

  /**
   * One JSON-RPC message in, one response out (or none for notifications).
   * @param {any} message
   */
  async function handleMessage(message) {
    if (!isRecord(message) || message.jsonrpc !== '2.0') {
      return { jsonrpc: '2.0', id: null, error: jsonrpcError(-32600, 'Invalid JSON-RPC request.') }
    }
    const hasId = message.id !== undefined && message.id !== null
    const method = typeof message.method === 'string' ? message.method : ''
    if (!hasId) {
      // Notifications (initialized, cancelled, roots/list_changed, …) need no answer.
      return null
    }
    try {
      const result = await dispatch(method, message.params)
      return { jsonrpc: '2.0', id: message.id, result }
    } catch (error) {
      if (isRecord(error) && typeof error.code === 'number' && typeof error.message === 'string') {
        return { jsonrpc: '2.0', id: message.id, error }
      }
      const code = typeof error?.code === 'string' ? error.code : 'INTERNAL_ERROR'
      const payload = {
        code,
        message: String(error?.message || 'The tool call failed.'),
        ...(error?.retryable === undefined ? {} : { retryable: error.retryable === true }),
        ...(error?.status === undefined ? {} : { status: error.status }),
        ...(error?.details === undefined ? {} : { details: error.details }),
      }
      // Tool-level failures stay inside the MCP result so the model still sees
      // structuredContent; only protocol failures become JSON-RPC errors.
      return {
        jsonrpc: '2.0',
        id: message.id,
        result: {
          content: [{ type: 'text', text: JSON.stringify({ ok: false, error: payload }, undefined, 2) }],
          structuredContent: { ok: false, error: payload },
          isError: true,
        },
      }
    }
  }

  return {
    handleMessage,
    dispatch,
    client,
    tokens,
    tools: allTools,
    panelTool,
    definitions,
    config,
    credentials,
    panelState: () => buildPanelStateDocument(),
    references: () => buildReferencesDocument(),
  }
}

export async function runStdio(options = {}) {
  const server = createServer(options)
  const rl = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY })
  let queue = Promise.resolve()

  rl.on('line', line => {
    const text = line.trim()
    if (!text) return
    queue = queue.then(async () => {
      let message
      try {
        message = JSON.parse(text)
      } catch {
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: jsonrpcError(-32700, 'Parse error.') }) + '\n')
        return
      }
      let response
      try {
        response = await server.handleMessage(message)
      } catch (error) {
        log(`unhandled failure: ${error?.message || String(error)}`)
        response = { jsonrpc: '2.0', id: message?.id ?? null, error: jsonrpcError(-32603, 'Internal error.') }
      }
      if (response) process.stdout.write(JSON.stringify(response) + '\n')
    })
  })

  await new Promise(resolve => {
    rl.on('close', resolve)
    process.stdin.on('end', resolve)
  })
  await queue.catch(() => undefined)
}

// `node host/server.js` starts the stdio loop; importing the module does not.
// Compare real paths, not URLs: Node realpaths the module file, so a symlinked
// install root (or macOS `/var` → `/private/var`) would otherwise look like an
// import and the process would exit silently.
const invokedDirectly = (() => {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
})()

if (invokedDirectly) {
  const config = loadConfig()
  log(`starting (api ${config.apiBase}, web ${config.webOrigin}, store ${config.credentialStore})`)
  runStdio({ config }).catch(error => {
    log(`fatal: ${error?.message || String(error)}`)
    process.exitCode = 1
  })
}
