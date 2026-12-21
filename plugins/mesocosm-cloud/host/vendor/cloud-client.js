/**
 * Cloud Space API client (Host side only).
 *
 * Every request goes to the one configured `apiBase`; paths are assembled from
 * fixed segments and validated identifiers, so this module can never be turned
 * into an open proxy. Bearer tokens are attached here and nowhere else.
 *
 * Retry policy:
 *   - 401 → refresh once with the stored refresh token, replay once.
 *   - GETs → one retry on a transport error or 502/503/504.
 *   - Writes (state/invoke) → never retried except the 401 replay above; a 5xx
 *     or timeout has an ambiguous outcome and must surface to the user.
 * Redirects are refused so a bearer token is never followed to another origin.
 */

import {
  CloudBridgeError,
  authRequired,
  mapUpstreamError,
  readDetail,
} from './errors.js'
import { normalizeUser, publicSession, needsRefresh, sessionFromAuth } from './token-store.js'
import { createHash } from 'node:crypto'

const SPACE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const TRANSIENT_STATUS = new Set([502, 503, 504])

/**
 * The cloud account API expects the client-side SHA-256 hex digest of the
 * password in its `password` / `new_password` fields (the website proxy and
 * both desktop frontends send the same digest). Hashing here keeps the
 * plaintext inside the local Host and keeps every login/register/reset call on
 * one contract.
 */
export function passwordDigest(password) {
  return createHash('sha256').update(String(password), 'utf8').digest('hex')
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function isSpaceId(value) {
  return typeof value === 'string' && SPACE_ID_PATTERN.test(value)
}

export function assertSpaceId(value) {
  if (!isSpaceId(value)) {
    throw new CloudBridgeError('INVALID_SPACE_ID', 'The Space id is not valid.', {
      status: 400,
      reason: 'BAD_REQUEST',
      retryable: false,
    })
  }
  return value
}

const AGENT_CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/
const AGENT_TURN_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/

export function assertAgentClientId(value) {
  if (typeof value !== 'string' || !AGENT_CLIENT_ID_PATTERN.test(value)) {
    throw new CloudBridgeError('INVALID_AGENT_CLIENT_ID', 'The DSH client id is not valid.', {
      status: 400,
      reason: 'BAD_REQUEST',
      retryable: false,
    })
  }
  return value
}

function assertAgentTurnId(value) {
  if (typeof value !== 'string' || !AGENT_TURN_ID_PATTERN.test(value)) {
    throw new CloudBridgeError('INVALID_AGENT_TURN_ID', 'The Agent turn id is not valid.', {
      status: 400,
      reason: 'BAD_REQUEST',
      retryable: false,
    })
  }
  return value
}

function agentSecretHeaders(secret) {
  return typeof secret === 'string' && secret ? { 'x-mesocosm-agent-secret': secret } : {}
}

/** Validate a page route coming from the browser. It is only ever a query value. */
export function normalizeRoute(value) {
  let route = typeof value === 'string' ? value.trim() : ''
  if (route === '') route = '/'
  if (route.length > 512 || /[\u0000-\u001f\u007f\\]/.test(route)) {
    throw invalidRoute()
  }
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(route) || route.startsWith('//')) {
    throw invalidRoute()
  }
  if (!route.startsWith('/')) route = `/${route}`
  const path = route.split('?')[0]
  if (path.split('/').some(segment => segment === '..')) throw invalidRoute()
  return route
}

function invalidRoute() {
  return new CloudBridgeError('INVALID_ROUTE', 'The page route is not valid.', {
    status: 400,
    reason: 'BAD_REQUEST',
    retryable: false,
  })
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function encodeFilePath(value) {
  const path = String(value || '').replace(/\\/g, '/').replace(/^\/+/, '')
  if (!path || path.length > 512 || /[\u0000-\u001f\u007f]/.test(path)) {
    throw new CloudBridgeError('INVALID_FILE_PATH', 'The Space file path is not valid.', {
      status: 400,
      reason: 'BAD_REQUEST',
      retryable: false,
    })
  }
  const segments = path.split('/')
  if (segments.some(segment => segment === '' || segment === '.' || segment === '..')) {
    throw new CloudBridgeError('INVALID_FILE_PATH', 'The Space file path is not valid.', {
      status: 400,
      reason: 'BAD_REQUEST',
      retryable: false,
    })
  }
  return segments.map(segment => encodeURIComponent(segment)).join('/')
}

export class CloudClient {
  /**
   * @param {{ apiBase: string, clientVersion: string, timeoutMs: number, tokens: any,
   *           fetchImpl?: typeof fetch, now?: () => number }} options
   */
  constructor({ apiBase, clientVersion, timeoutMs, tokens, fetchImpl, now, agentAuthProvider }) {
    this.apiBase = apiBase.replace(/\/+$/, '')
    this.clientVersion = clientVersion
    this.timeoutMs = timeoutMs
    this.tokens = tokens
    this.fetchImpl = fetchImpl ?? globalThis.fetch
    this.now = now ?? (() => Date.now())
    this.agentAuthProvider = agentAuthProvider
    if (tokens && typeof tokens === 'object') {
      tokens.exchangeRefresh = session => this.refreshSession(session)
    }
  }

  buildUrl(path, query) {
    if (typeof path !== 'string' || !path.startsWith('/') || path.includes('//') || /[\s]/.test(path)) {
      throw new CloudBridgeError('INVALID_UPSTREAM_PATH', 'Internal: invalid cloud API path.', { status: 500 })
    }
    const url = new URL(`${this.apiBase}${path}`)
    if (query !== undefined && query !== null) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null) continue
        url.searchParams.set(key, String(value))
      }
    }
    return url
  }

  async send({ method = 'GET', path, query, body, rawBody, contentType, headers = {}, timeoutMs }) {
    const url = this.buildUrl(path, query)
    const requestHeaders = {
      accept: 'application/json',
      'x-mesocosm-client-version': this.clientVersion,
      ...headers,
    }
    let serialized
    if (rawBody !== undefined) {
      serialized = rawBody
      requestHeaders['content-type'] = contentType || 'application/octet-stream'
    } else if (body !== undefined) {
      serialized = JSON.stringify(body)
      requestHeaders['content-type'] = 'application/json'
    }
    const limit = Number.isFinite(timeoutMs) ? timeoutMs : this.timeoutMs
    let response
    try {
      response = await this.fetchImpl(url, {
        method,
        headers: requestHeaders,
        body: serialized,
        redirect: 'error',
        signal: AbortSignal.timeout(limit),
      })
    } catch (error) {
      const name = error && typeof error === 'object' ? error.name : ''
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new CloudBridgeError('UPSTREAM_TIMEOUT', 'The Mesocosm cloud API did not respond in time.', {
          status: 504,
          reason: 'UPSTREAM_TIMEOUT',
          retryable: true,
        })
      }
      throw new CloudBridgeError('UPSTREAM_UNAVAILABLE', 'The Mesocosm cloud API is unreachable.', {
        status: 502,
        reason: 'UPSTREAM_UNAVAILABLE',
        retryable: true,
      })
    }
    const text = await response.text().catch(() => '')
    let payload = null
    if (text) {
      try {
        payload = JSON.parse(text)
      } catch {
        payload = text
      }
    }
    return {
      ok: response.ok,
      status: response.status,
      // Kept so a text read can return the exact bytes: a `.json` asset parsed
      // and re-serialised would lose key order, indentation and number form.
      text,
      headers: {
        retryAfter: response.headers.get('retry-after'),
        requestId: response.headers.get('x-request-id') ?? '',
      },
      payload,
    }
  }

  /**
   * Send a request, optionally authenticated, with the retry policy described
   * at the top of this file.
   */
  async request(path, options = {}) {
    const { method = 'GET', query, body, rawBody, contentType, headers = {}, authorized = false, idempotencyKey, text = false, timeoutMs } = options
    const merged = { ...headers }
    if (idempotencyKey) merged['idempotency-key'] = idempotencyKey
    let token = ''
    if (authorized) {
      const session = await this.tokens.read()
      if (!session) throw authRequired()
      token = await this.tokens.accessToken()
      merged.authorization = `Bearer ${token}`
    }

    let response
    try {
      response = await this.send({ method, path, query, body, rawBody, contentType, headers: merged, timeoutMs })
    } catch (error) {
      if (method === 'GET' && error instanceof CloudBridgeError && error.retryable) {
        await delay(150)
        response = await this.send({ method, path, query, body, rawBody, contentType, headers: merged, timeoutMs })
      } else {
        throw error
      }
    }

    if (response.status === 401 && authorized) {
      const refreshed = await this.tokens.forceRefresh(token)
      merged.authorization = `Bearer ${refreshed.accessToken}`
      response = await this.send({ method, path, query, body, rawBody, contentType, headers: merged, timeoutMs })
      if (response.status === 401) {
        await this.tokens.clear()
        throw authRequired('The Mesocosm session is no longer valid. Sign in again.')
      }
    }

    if (method === 'GET' && TRANSIENT_STATUS.has(response.status)) {
      await delay(150)
      response = await this.send({ method, path, query, body, rawBody, contentType, headers: merged, timeoutMs })
    }

    if (!response.ok) throw mapUpstreamError(response.status, response.payload, response.headers)
    return text === true ? String(response.text ?? '') : response.payload
  }

  async refreshSession(session) {
    const result = await this.send({
      method: 'POST',
      path: '/auth/refresh',
      body: { refresh_token: session.refreshToken },
    })
    if (!result.ok) {
      if ([400, 401, 403].includes(result.status)) {
        const detail = readDetail(result.payload)
        throw new CloudBridgeError(
          'AUTH_REQUIRED',
          detail.message || 'The Mesocosm session could not be refreshed. Sign in again.',
          {
            status: 401,
            reason: 'AUTH_REQUIRED',
            actions: ['reauthenticate'],
            upstreamCode: detail.code,
          },
        )
      }
      throw mapUpstreamError(result.status, result.payload, result.headers)
    }
    return { ...sessionFromAuth(result.payload, this.apiBase, session), apiBase: this.apiBase }
  }

  async login(email, password) {
    const result = await this.send({
      method: 'POST',
      path: '/auth/login/password',
      body: { email, password: passwordDigest(password) },
    })
    if (!result.ok) {
      const error = mapUpstreamError(result.status, result.payload, result.headers)
      // A failed password is not an expired session; keep the form code.
      throw error
    }
    const session = sessionFromAuth(result.payload, this.apiBase)
    return this.tokens.save(session)
  }

  /** Send a verification code for register / reset_password. */
  async sendCode(email, purpose, language) {
    const result = await this.send({
      method: 'POST',
      path: '/auth/send-code',
      body: { email, purpose, language },
    })
    if (!result.ok) throw mapUpstreamError(result.status, result.payload, result.headers)
    return isRecord(result.payload) ? result.payload : {}
  }

  /** Register an account and adopt the returned session immediately. */
  async register(email, code, password) {
    const result = await this.send({
      method: 'POST',
      path: '/auth/register',
      body: { email, code, password: passwordDigest(password) },
    })
    if (!result.ok) throw mapUpstreamError(result.status, result.payload, result.headers)
    const session = sessionFromAuth(result.payload, this.apiBase)
    return this.tokens.save(session)
  }

  /** Reset a password through a verification code (no session is issued). */
  async resetPassword(email, code, newPassword) {
    const result = await this.send({
      method: 'POST',
      path: '/auth/reset-password',
      body: { email, code, new_password: passwordDigest(newPassword) },
    })
    if (!result.ok) throw mapUpstreamError(result.status, result.payload, result.headers)
    return isRecord(result.payload) ? result.payload : {}
  }

  /** Advanced path: adopt a token pasted by the user after checking /auth/me. */
  async loginWithToken(accessToken) {
    const me = await this.send({
      method: 'GET',
      path: '/auth/me',
      headers: { authorization: `Bearer ${accessToken}` },
    })
    if (!me.ok) {
      if (me.status === 401 || me.status === 403) {
        const detail = readDetail(me.payload)
        throw new CloudBridgeError('AUTH_REQUIRED', detail.message || 'The access token was rejected.', {
          status: 401,
          reason: 'AUTH_REQUIRED',
          retryable: false,
          actions: ['reauthenticate'],
          upstreamCode: detail.code,
        })
      }
      throw mapUpstreamError(me.status, me.payload, me.headers)
    }
    const user = isRecord(me.payload) ? normalizeUser(me.payload.user_info) : normalizeUser({})
    const session = {
      version: 1,
      apiBase: this.apiBase,
      accessToken,
      refreshToken: '',
      expiresAt: '',
      refreshTokenExpiresAt: '',
      scope: [],
      user,
      sessionId: '',
    }
    return this.tokens.save(session)
  }

  async logout() {
    let session = null
    try {
      session = await this.tokens.read()
    } catch {
      session = null
    }
    let cloudLogout = 'skipped'
    if (session?.refreshToken) {
      try {
        const result = await this.send({
          method: 'POST',
          path: '/auth/logout',
          body: { refresh_token: session.refreshToken },
          timeoutMs: Math.min(this.timeoutMs, 5_000),
        })
        cloudLogout = result.ok ? 'ok' : 'failed'
      } catch {
        cloudLogout = 'failed'
      }
    }
    await this.tokens.clear()
    return { cloudLogout }
  }

  async status() {
    let session
    try {
      session = await this.tokens.read()
    } catch (error) {
      if (error instanceof CloudBridgeError && error.code === 'CREDENTIALS_UNAVAILABLE') {
        session = null
      } else {
        throw error
      }
    }
    if (!session) return { ...publicSession(null), refreshError: null }
    let refreshError = null
    if (needsRefresh(session, this.now())) {
      if (!session.refreshToken) {
        return { ...publicSession(null), refreshError: null }
      }
      try {
        session = await this.tokens.forceRefresh(session.accessToken)
      } catch (error) {
        if (error instanceof CloudBridgeError && error.code === 'AUTH_REQUIRED') {
          return { ...publicSession(null), refreshError: null }
        }
        refreshError = {
          code: error instanceof CloudBridgeError ? error.code : 'REFRESH_FAILED',
          message: error instanceof Error ? error.message : String(error),
          retryable: error instanceof CloudBridgeError ? error.retryable : false,
        }
      }
    }
    return { ...publicSession(session), refreshError }
  }

  async listSpaces(options = {}) {
    const query = options.includeDeleted === true ? { include_deleted: 'true' } : undefined
    return this.request('/spaces', { authorized: true, query })
  }

  async getSpace(spaceId) {
    assertSpaceId(spaceId)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}`, { authorized: true })
  }

  async runtimeStart(spaceId, route) {
    assertSpaceId(spaceId)
    const target = normalizeRoute(route)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/runtime/start`, {
      authorized: true,
      query: { route: target },
    })
  }

  async runtimePage(spaceId, route) {
    assertSpaceId(spaceId)
    const target = normalizeRoute(route)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/runtime/page`, {
      authorized: true,
      query: { route: target },
    })
  }

  async runtimeInspect(spaceId) {
    assertSpaceId(spaceId)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/runtime/inspect`, {
      authorized: true,
    })
  }

  async runtimeCompile(spaceId, input = {}) {
    assertSpaceId(spaceId)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/runtime/compile`, {
      method: 'POST',
      authorized: true,
      body: {
        language: String(input.language || ''),
        source: String(input.source || ''),
        path: String(input.path || ''),
      },
    })
  }

  async runtimeDiagnostics(spaceId, snapshotId = '') {
    assertSpaceId(spaceId)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/runtime/diagnostics`, {
      authorized: true,
      query: snapshotId ? { snapshotId } : undefined,
    })
  }

  async listFiles(spaceId) {
    assertSpaceId(spaceId)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/files`, {
      authorized: true,
    })
  }

  async readFile(spaceId, path) {
    assertSpaceId(spaceId)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/files/${encodeFilePath(path)}`, {
      authorized: true,
    })
  }

  /** Read one file as exact UTF-8 text (no JSON parse / re-serialise). */
  async readFileText(spaceId, path) {
    assertSpaceId(spaceId)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/files/${encodeFilePath(path)}`, {
      authorized: true,
      text: true,
    })
  }

  async dataCollections(spaceId) {
    assertSpaceId(spaceId)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/data/collections`, {
      authorized: true,
    })
  }

  async dataQuery(spaceId, query = {}) {
    assertSpaceId(spaceId)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/data/query`, {
      method: 'POST',
      authorized: true,
      body: {
        collection: String(query.collection || ''),
        root: typeof query.root === 'string' ? query.root : '',
        path: typeof query.path === 'string' ? query.path : '',
        where: isRecord(query.where) ? query.where : {},
        fields: Array.isArray(query.fields) ? query.fields : undefined,
        order: Array.isArray(query.order) ? query.order : [],
        limit: Number.isFinite(Number(query.limit)) ? Number(query.limit) : 50,
        cursor: typeof query.cursor === 'string' ? query.cursor : undefined,
      },
    })
  }

  async runtimeState(spaceId, input) {
    assertSpaceId(spaceId)
    const body = {
      route: normalizeRoute(input?.route),
      state: isRecord(input?.state) ? input.state : {},
    }
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/runtime/state`, {
      method: 'POST',
      authorized: true,
      body,
    })
  }

  async createSpace(input = {}, idempotencyKey) {
    const body = {
      name: String(input.name || ''),
      description: String(input.description || ''),
      slug: String(input.slug || ''),
      runtime_mode: String(input.runtimeMode || 'compat'),
      files: isRecord(input.files) ? input.files : {},
      data: isRecord(input.data) ? input.data : {},
    }
    if (input.templateId !== undefined && input.templateId !== null && String(input.templateId).trim()) {
      body.template_id = String(input.templateId).trim()
    }
    return this.request('/spaces', {
      method: 'POST',
      authorized: true,
      body,
      idempotencyKey,
    })
  }

  async writeFile(spaceId, path, content, contentType = 'text/plain; charset=utf-8') {
    assertSpaceId(spaceId)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/files/${encodeFilePath(path)}`, {
      method: 'PUT',
      authorized: true,
      rawBody: Buffer.from(String(content ?? ''), 'utf8'),
      contentType,
    })
  }

  async deleteFile(spaceId, path) {
    assertSpaceId(spaceId)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/files/${encodeFilePath(path)}`, {
      method: 'DELETE',
      authorized: true,
    })
  }

  async runtimeInvoke(spaceId, input, idempotencyKey) {
    assertSpaceId(spaceId)
    const method = typeof input?.method === 'string' ? input.method.trim() : ''
    if (!method || method.length > 200 || /[\u0000-\u001f\u007f]/.test(method)) {
      throw new CloudBridgeError('INVALID_METHOD', 'An invocation needs a method name.', {
        status: 400,
        reason: 'BAD_REQUEST',
        retryable: false,
      })
    }
    const body = {
      method,
      args: isRecord(input?.args) ? input.args : {},
      route: normalizeRoute(input?.route),
      state: isRecord(input?.state) ? input.state : {},
    }
    // Opaque initiating DSH session id (workspace inheritance only; never an
    // authorization input). Accept both spellings from the route layer.
    const initiator = typeof input?.initiator_session_id === 'string'
      ? input.initiator_session_id
      : (typeof input?.initiatorSessionId === 'string' ? input.initiatorSessionId : '')
    const safeInitiator = initiator.trim()
    if (safeInitiator && safeInitiator.length <= 160 && !/[\u0000-\u001f\u007f]/.test(safeInitiator)) {
      body.initiator_session_id = safeInitiator
    }
    // The Host's own plugin-level client proof is attached only here, next to
    // the Host-owned session credentials. The browser never sees these headers.
    const auth = typeof this.agentAuthProvider === 'function' ? this.agentAuthProvider() : null
    const headers = {}
    if (isRecord(auth) && typeof auth.clientId === 'string' && typeof auth.secret === 'string' && auth.clientId && auth.secret) {
      headers['x-mesocosm-agent-client'] = auth.clientId
      headers['x-mesocosm-agent-secret'] = auth.secret
    }
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/runtime/invoke`, {
      method: 'POST',
      authorized: true,
      body,
      headers,
      idempotencyKey,
    })
  }

  // -- plugin-level DSH client + Agent turn inbox -------------------------
  async agentRegister(payload, secret) {
    return this.request('/agent-clients/presence', {
      method: 'POST',
      authorized: true,
      body: isRecord(payload) ? payload : {},
      headers: agentSecretHeaders(secret),
    })
  }

  async agentHeartbeat(clientId, secret, payload = {}) {
    assertAgentClientId(clientId)
    return this.request(`/agent-clients/${encodeURIComponent(clientId)}/heartbeat`, {
      method: 'POST',
      authorized: true,
      body: isRecord(payload) ? payload : {},
      headers: agentSecretHeaders(secret),
    })
  }

  async agentDisconnect(clientId, secret) {
    assertAgentClientId(clientId)
    return this.request(`/agent-clients/${encodeURIComponent(clientId)}/disconnect`, {
      method: 'POST',
      authorized: true,
      headers: agentSecretHeaders(secret),
    })
  }

  async agentClaim(clientId, secret, waitMs = 0) {
    assertAgentClientId(clientId)
    const wait = Math.max(0, Math.min(25_000, Number(waitMs) || 0))
    return this.request(`/agent-clients/${encodeURIComponent(clientId)}/claim`, {
      method: 'POST',
      authorized: true,
      body: { wait_ms: wait },
      headers: agentSecretHeaders(secret),
      timeoutMs: this.timeoutMs + wait + 5_000,
    })
  }

  async agentStartTurn(clientId, secret, turnId, dshSessionId) {
    assertAgentClientId(clientId)
    assertAgentTurnId(turnId)
    return this.request(`/agent-clients/${encodeURIComponent(clientId)}/turns/${encodeURIComponent(turnId)}/start`, {
      method: 'POST',
      authorized: true,
      body: { dsh_session_id: String(dshSessionId || '') },
      headers: agentSecretHeaders(secret),
    })
  }

  async agentCompleteTurn(clientId, secret, turnId, result = {}) {
    assertAgentClientId(clientId)
    assertAgentTurnId(turnId)
    return this.request(`/agent-clients/${encodeURIComponent(clientId)}/turns/${encodeURIComponent(turnId)}/complete`, {
      method: 'POST',
      authorized: true,
      body: {
        status: String(result?.status || 'failed'),
        assistant_message: typeof result?.assistant_message === 'string' ? result.assistant_message : '',
        error_code: typeof result?.error_code === 'string' ? result.error_code : '',
        error_message: typeof result?.error_message === 'string' ? result.error_message : '',
      },
      headers: agentSecretHeaders(secret),
    })
  }

  async listAgentClients() {
    return this.request('/agent-clients', { authorized: true })
  }

  async createWebAgentTask(spaceId, input = {}) {
    assertSpaceId(spaceId)
    const body = {
      agent_client_id: String(input.agent_client_id || ''),
      user_prompt: String(input.user_prompt || ''),
    }
    if (typeof input.session_id === 'string' && input.session_id.trim()) body.session_id = input.session_id.trim()
    if (typeof input.route === 'string' && input.route.trim()) body.route = normalizeRoute(input.route)
    if (typeof input.client_request_id === 'string' && input.client_request_id.trim()) {
      body.client_request_id = input.client_request_id.trim()
    }
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/web-agent-tasks`, {
      method: 'POST',
      authorized: true,
      body,
      idempotencyKey: typeof input.client_request_id === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(input.client_request_id.trim())
        ? input.client_request_id.trim()
        : undefined,
    })
  }

  async listWebAgentTasks(spaceId, limit = 30) {
    assertSpaceId(spaceId)
    const safe = Math.max(1, Math.min(100, Number(limit) || 30))
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/web-agent-tasks`, {
      authorized: true,
      query: { limit: safe },
    })
  }

  async getWebAgentTask(spaceId, taskId) {
    assertSpaceId(spaceId)
    assertAgentTurnId(taskId)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/web-agent-tasks/${encodeURIComponent(taskId)}`, {
      authorized: true,
    })
  }

  async cancelWebAgentTask(spaceId, taskId) {
    assertSpaceId(spaceId)
    assertAgentTurnId(taskId)
    return this.request(`/spaces/${encodeURIComponent(spaceId)}/web-agent-tasks/${encodeURIComponent(taskId)}/cancel`, {
      method: 'POST',
      authorized: true,
    })
  }
}
