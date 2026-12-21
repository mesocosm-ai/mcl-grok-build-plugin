/**
 * Account credential storage on top of the DSH credentials service.
 *
 * A single grant record holds the Mesocosm account session:
 *
 *   key:     `mcl-cloud-space/account`
 *   record:  { kind: 'grant', payload: { version, apiBase, accessToken,
 *              refreshToken, expiresAt, refreshTokenExpiresAt, user, scope } }
 *
 * The record lives in whatever durable store `ctx.credentials` is backed by, so
 * it survives DSH restarts. Nothing is written to a plugin directory, and no
 * token is ever included in a response, log line, or thrown message.
 */

import { CloudBridgeError, authRequired } from './errors.js'

export const CREDENTIAL_KEY = 'mcl-cloud-space/account'
export const SESSION_VERSION = 1
const MIN_VALIDITY_MS = 60_000

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function text(value) {
  return typeof value === 'string' ? value : ''
}

export function normalizeUser(input) {
  const raw = isRecord(input) ? input : {}
  return {
    userId: text(raw.user_id) || text(raw.userId) || text(raw.id),
    email: text(raw.email),
    displayName: text(raw.display_name) || text(raw.displayName) || text(raw.email),
    preferredLanguage: text(raw.preferred_language) || text(raw.preferredLanguage) || '',
  }
}

/** Build the stored session from an auth session response. */
export function sessionFromAuth(payload, apiBase, previous = null) {
  const raw = isRecord(payload) ? payload : {}
  const accessToken = text(raw.access_token)
  if (!accessToken) {
    throw new CloudBridgeError('INVALID_AUTH_RESPONSE', 'The cloud API returned no access token.', {
      status: 502,
      retryable: true,
    })
  }
  return {
    version: SESSION_VERSION,
    apiBase,
    accessToken,
    refreshToken: text(raw.refresh_token) || (previous ? previous.refreshToken : ''),
    expiresAt: text(raw.expires_at),
    refreshTokenExpiresAt: text(raw.refresh_token_expires_at),
    scope: Array.isArray(raw.scope) ? raw.scope.filter(item => typeof item === 'string') : [],
    user: raw.user_info ? normalizeUser(raw.user_info) : (previous ? previous.user : normalizeUser({})),
    sessionId: text(raw.session_id) || (previous ? previous.sessionId || '' : ''),
  }
}

/** Validate a record payload read from storage; malformed data is treated as absent. */
export function parseSession(payload) {
  if (!isRecord(payload)) return null
  const accessToken = text(payload.accessToken)
  if (!accessToken) return null
  return {
    version: SESSION_VERSION,
    apiBase: text(payload.apiBase),
    accessToken,
    refreshToken: text(payload.refreshToken),
    expiresAt: text(payload.expiresAt),
    refreshTokenExpiresAt: text(payload.refreshTokenExpiresAt),
    scope: Array.isArray(payload.scope) ? payload.scope.filter(item => typeof item === 'string') : [],
    user: normalizeUser(payload.user),
    sessionId: text(payload.sessionId),
  }
}

function expiryMs(iso) {
  if (!iso) return Number.NaN
  return Date.parse(iso)
}

/** True when the session has a refresh token and its access token is (nearly) due. */
export function needsRefresh(session, now = Date.now()) {
  if (!session) return true
  const expiresAt = expiryMs(session.expiresAt)
  if (!Number.isFinite(expiresAt)) return false // unknown expiry: rely on 401-triggered refresh
  return expiresAt - MIN_VALIDITY_MS <= now
}

/** Public, token-free view of a session for `/auth/status` and login responses. */
export function publicSession(session) {
  if (!session) return { authenticated: false, user: null, expiresAt: '', refreshTokenExpiresAt: '' }
  return {
    authenticated: true,
    user: {
      id: session.user.userId,
      email: session.user.email,
      displayName: session.user.displayName,
      preferredLanguage: session.user.preferredLanguage,
    },
    expiresAt: session.expiresAt || '',
    refreshTokenExpiresAt: session.refreshTokenExpiresAt || '',
    hasRefreshToken: Boolean(session.refreshToken),
  }
}

export class TokenStore {
  /**
   * @param {{ credentials: any, apiBase: string, now?: () => number }} options
   */
  constructor({ credentials, apiBase, now = () => Date.now() }) {
    this.credentials = credentials
    this.apiBase = apiBase
    this.now = now
    this.refreshPromise = undefined
    /** Set by the CloudClient: (session) => Promise<nextSession>. */
    this.exchangeRefresh = undefined
  }

  requireCredentials() {
    if (!this.credentials || typeof this.credentials.readRecord !== 'function') {
      throw new CloudBridgeError('CREDENTIALS_UNAVAILABLE', 'The DSH credentials service is unavailable.', {
        status: 501,
        reason: 'CREDENTIALS_UNAVAILABLE',
        retryable: false,
      })
    }
    return this.credentials
  }

  /** Stored session for this deployment, or null (only grant records are accepted). */
  async read() {
    const credentials = this.requireCredentials()
    const record = await credentials.readRecord(CREDENTIAL_KEY)
    if (!isRecord(record) || record.kind !== 'grant') return null
    const session = parseSession(record.payload)
    if (!session) return null
    // Credentials are bound to the configured API base: changing apiBase must
    // not silently send an old deployment's bearer token to a new one.
    if (session.apiBase && session.apiBase !== this.apiBase) return null
    return session
  }

  async save(session) {
    const credentials = this.requireCredentials()
    const payload = { ...session, apiBase: this.apiBase, version: SESSION_VERSION }
    await credentials.modifyRecord(CREDENTIAL_KEY, async () => ({ kind: 'grant', payload }))
    return payload
  }

  async clear() {
    const credentials = this.requireCredentials()
    await credentials.deleteRecord(CREDENTIAL_KEY)
  }

  /** Valid access token; refreshes first when the recorded expiry is near. */
  async accessToken() {
    const session = await this.read()
    if (!session) throw authRequired()
    if (!needsRefresh(session, this.now())) return session.accessToken
    const refreshed = await this.forceRefresh(session.accessToken)
    return refreshed.accessToken
  }

  /**
   * Refresh once, serialized in-process and through ctx.credentials.modifyRecord
   * (which serializes across DSH processes). A rejected refresh token clears
   * the stored record and surfaces AUTH_REQUIRED; transport failures keep it so
   * a temporary outage does not log the user out.
   */
  async forceRefresh(staleToken) {
    const inFlight = this.refreshPromise
    if (inFlight) {
      try {
        const result = await inFlight
        if (!staleToken || result.accessToken !== staleToken) return result
      } catch (error) {
        throw error
      }
    }
    const run = this.performRefresh(staleToken)
    const wrapped = run.finally(() => {
      if (this.refreshPromise === wrapped) this.refreshPromise = undefined
    })
    this.refreshPromise = wrapped
    try {
      return await wrapped
    } catch (error) {
      if (error instanceof CloudBridgeError && error.code === 'AUTH_REQUIRED') {
        await this.clear().catch(() => undefined)
      }
      throw error
    }
  }

  async performRefresh(staleToken) {
    const credentials = this.requireCredentials()
    if (typeof this.exchangeRefresh !== 'function') {
      throw authRequired('Session refresh is unavailable.')
    }
    let exchanged = null
    let rejected = null
    let next = null
    try {
      next = await credentials.modifyRecord(CREDENTIAL_KEY, async current => {
        const existing = isRecord(current) && current.kind === 'grant' ? parseSession(current.payload) : null
        if (!existing) return undefined
        if (existing.apiBase && existing.apiBase !== this.apiBase) return undefined
        // Another process may have rotated the token while this call waited for
        // the record lock; keep its result instead of issuing a second refresh.
        // A forced refresh (after a 401) only skips when the stored token is a
        // different, still-valid token — the stale token itself must be replaced.
        if (staleToken !== undefined
          && existing.accessToken !== staleToken
          && !needsRefresh(existing, this.now())) {
          exchanged = existing
          return undefined
        }
        if (!existing.refreshToken) {
          rejected = new CloudBridgeError('AUTH_REQUIRED', 'The stored account has no refresh token. Sign in again.', {
            status: 401,
            reason: 'AUTH_REQUIRED',
            actions: ['reauthenticate'],
          })
          throw rejected
        }
        try {
          exchanged = await this.exchangeRefresh(existing)
        } catch (error) {
          if (error instanceof CloudBridgeError && error.code === 'AUTH_REQUIRED') rejected = error
          throw error
        }
        return { kind: 'grant', payload: { ...exchanged, apiBase: this.apiBase, version: SESSION_VERSION } }
      })
    } catch (error) {
      if (rejected) throw rejected
      throw error
    }
    const stored = isRecord(next) && next.kind === 'grant' ? parseSession(next.payload) : null
    const result = stored ?? exchanged
    if (!result) {
      // The record vanished (logout elsewhere); do not invent a session.
      throw authRequired()
    }
    if (needsRefresh(result, this.now())) {
      throw authRequired('The Mesocosm session could not be refreshed. Sign in again.')
    }
    return result
  }
}
