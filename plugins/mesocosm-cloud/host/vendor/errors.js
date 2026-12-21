/**
 * Error types shared by the Host half.
 *
 * Everything the browser sees is a small, stable JSON envelope. Upstream
 * `detail` objects are normalized, secrets are scrubbed, and HTTP status codes
 * keep their meaning so the client can tell "sign in again" (401) from "this
 * plan does not include that Space" (402/403) or "slow down" (429).
 */

/** HTTP status → stable reason, used when upstream gives no code of its own. */
const STATUS_REASON = {
  400: 'BAD_REQUEST',
  401: 'AUTH_REQUIRED',
  402: 'PLAN_REQUIRED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT',
  422: 'INVALID_BODY',
  423: 'SPACE_LOCKED',
  429: 'RATE_LIMITED',
  500: 'UPSTREAM_ERROR',
  502: 'UPSTREAM_UNAVAILABLE',
  503: 'UPSTREAM_UNAVAILABLE',
  504: 'UPSTREAM_TIMEOUT',
}

export function reasonForStatus(status) {
  return STATUS_REASON[status] ?? 'CLOUD_REQUEST_FAILED'
}

export class CloudBridgeError extends Error {
  /**
   * @param {string} code stable machine code shown to the client
   * @param {string} message human message (never contains credentials)
   * @param {{status?: number, reason?: string, retryable?: boolean, retryAfter?: number|null,
   *          actions?: string[], requestId?: string, details?: unknown, upstreamCode?: string}} [meta]
   */
  constructor(code, message, meta = {}) {
    super(message)
    this.name = 'CloudBridgeError'
    this.code = code
    this.status = meta.status ?? 502
    this.reason = meta.reason ?? reasonForStatus(this.status)
    this.retryable = meta.retryable === true
    this.retryAfter = Number.isFinite(meta.retryAfter) ? meta.retryAfter : null
    this.actions = Array.isArray(meta.actions) ? meta.actions.filter(item => typeof item === 'string') : []
    this.requestId = typeof meta.requestId === 'string' ? meta.requestId : ''
    this.details = meta.details
    this.upstreamCode = typeof meta.upstreamCode === 'string' ? meta.upstreamCode : ''
  }

  /** Response body sent to the browser. Contains no request/response headers. */
  toPayload() {
    const payload = {
      code: this.code,
      message: this.message,
      reason: this.reason,
      status: this.status,
      retryable: this.retryable,
      retryAfter: this.retryAfter,
      actions: this.actions,
      requestId: this.requestId,
    }
    if (this.upstreamCode && this.upstreamCode !== this.code) payload.upstreamCode = this.upstreamCode
    if (this.details !== undefined) payload.details = this.details
    return payload
  }
}

export function authRequired(message = 'Sign in to Mesocosm to continue.') {
  return new CloudBridgeError('AUTH_REQUIRED', message, {
    status: 401,
    reason: 'AUTH_REQUIRED',
    retryable: false,
    actions: ['reauthenticate'],
  })
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function asString(value, fallback = '') {
  return typeof value === 'string' ? value : fallback
}

function asStringList(value) {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string') : []
}

function asFiniteNumber(value) {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/** Pull the cloud error envelope `{detail:{code,message,retryable,actions,request_id}}` apart. */
export function readDetail(payload) {
  const body = isRecord(payload) ? payload : {}
  const raw = body.detail !== undefined ? body.detail : body
  if (typeof raw === 'string') {
    return { code: '', message: raw, retryable: null, actions: [], requestId: '', details: undefined }
  }
  const detail = isRecord(raw) ? raw : {}
  return {
    code: asString(detail.code),
    message: asString(detail.message) || asString(body.message),
    retryable: typeof detail.retryable === 'boolean' ? detail.retryable : null,
    actions: asStringList(detail.actions),
    requestId: asString(detail.request_id) || asString(detail.requestId),
    details: detail.details,
  }
}

/**
 * Convert a non-2xx upstream response into a CloudBridgeError.
 * @param {number} status
 * @param {unknown} payload parsed JSON body (or plain text)
 * @param {{retryAfter?: string|null, requestId?: string}} [headers]
 */
export function mapUpstreamError(status, payload, headers = {}) {
  const detail = readDetail(payload)
  const retryAfterHeader = asFiniteNumber(headers.retryAfter)
  const retryable = detail.retryable ?? [429, 502, 503, 504].includes(status)
  const upstreamCode = detail.code
  const code = upstreamCode && upstreamCode !== 'NOT_AUTHENTICATED'
    ? upstreamCode
    : reasonForStatus(status)
  return new CloudBridgeError(code, detail.message || `Cloud request failed (${status}).`, {
    status,
    reason: reasonForStatus(status),
    retryable,
    retryAfter: retryAfterHeader,
    actions: detail.actions,
    requestId: detail.requestId || asString(headers.requestId),
    details: detail.details,
    upstreamCode,
  })
}

const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi

/** Remove anything that looks like a bearer token from free text. */
export function scrubText(text, secrets = []) {
  let out = String(text ?? '')
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 8) out = out.split(secret).join('[redacted]')
  }
  return out
    .replace(JWT_PATTERN, '[redacted-token]')
    .replace(BEARER_PATTERN, 'Bearer [redacted]')
}

/** Deep-scrub structured details forwarded from upstream (bounded). */
export function scrubValue(value, secrets = [], depth = 0) {
  if (depth > 6) return undefined
  if (typeof value === 'string') return scrubText(value, secrets)
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value
  if (Array.isArray(value)) return value.slice(0, 200).map(item => scrubValue(item, secrets, depth + 1))
  if (isRecord(value)) {
    const out = {}
    let count = 0
    for (const [key, item] of Object.entries(value)) {
      if (++count > 200) break
      if (/token|secret|password|authorization/i.test(key)) {
        out[key] = '[redacted]'
        continue
      }
      const scrubbed = scrubValue(item, secrets, depth + 1)
      if (scrubbed !== undefined) out[key] = scrubbed
    }
    return out
  }
  return undefined
}
