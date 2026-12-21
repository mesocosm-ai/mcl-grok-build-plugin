/**
 * Plugin configuration.
 *
 * The plugin runs as a plain Node process started by Grok Build through
 * `.mcp.json`. There is no host settings service, so the same defaults are
 * used as the DeepSeek Harness plugin and every value can be overridden by an
 * environment variable in `.mcp.json`:
 *
 *   MESOCOSM_API_BASE      account + Cloud Space API (https only)
 *   MESOCOSM_WEB_ORIGIN    website origin used by "Open in Mesocosm"
 *   MESOCOSM_CLOUD_HOME    credential directory (default ~/.mesocosm-cloud)
 *   MESOCOSM_CLOUD_STORE   auto | keychain | file
 *   MESOCOSM_CLOUD_TIMEOUT request timeout in milliseconds
 */

export const DEFAULTS = Object.freeze({
  apiBase: 'https://api.mesocosm.im/api/cloud/v1',
  webOrigin: 'https://www.mesocosm.im',
  clientVersion: 'grok-cloud-plugin/0.2.1',
  timeoutMs: 30_000,
  credentialStore: 'auto',
  homeDir: '',
})

function isLoopback(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1'
}

function trimEnd(value) {
  return value.replace(/\/+$/, '')
}

function httpUrl(value, label) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${label} must be an http(s) URL: ${value}`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`${label} must be an http(s) URL: ${value}`)
  }
  if (url.username || url.password) throw new Error(`${label} must not embed credentials`)
  if (url.search || url.hash) throw new Error(`${label} must not contain a query or fragment`)
  if (url.protocol === 'http:' && !isLoopback(url.hostname)) {
    throw new Error(`${label} uses http for ${url.hostname}; use https or a loopback host`)
  }
  return url
}

/**
 * @param {Record<string, string | undefined>} [env]
 */
export function loadConfig(env = process.env) {
  const apiBase = trimEnd(String(env.MESOCOSM_API_BASE || DEFAULTS.apiBase).trim())
  httpUrl(apiBase, 'MESOCOSM_API_BASE')

  const webOrigin = trimEnd(String(env.MESOCOSM_WEB_ORIGIN || DEFAULTS.webOrigin).trim())
  httpUrl(webOrigin, 'MESOCOSM_WEB_ORIGIN')

  const timeoutRaw = env.MESOCOSM_CLOUD_TIMEOUT === undefined ? DEFAULTS.timeoutMs : Number(env.MESOCOSM_CLOUD_TIMEOUT)
  if (!Number.isFinite(timeoutRaw) || timeoutRaw < 1_000 || timeoutRaw > 300_000) {
    throw new Error('MESOCOSM_CLOUD_TIMEOUT must be a number between 1000 and 300000')
  }

  const storeRaw = String(env.MESOCOSM_CLOUD_STORE || DEFAULTS.credentialStore).trim().toLowerCase()
  if (!['auto', 'keychain', 'file'].includes(storeRaw)) {
    throw new Error('MESOCOSM_CLOUD_STORE must be auto, keychain or file')
  }

  return {
    apiBase,
    webOrigin,
    clientVersion: DEFAULTS.clientVersion,
    timeoutMs: timeoutRaw,
    credentialStore: storeRaw,
    homeDir: String(env.MESOCOSM_CLOUD_HOME || DEFAULTS.homeDir).trim(),
  }
}

/** The website URL for one Space, without query, fragment or token. */
export function spaceUrl(config, spaceId) {
  const origin = trimEnd(config.webOrigin)
  return origin + (spaceId ? '/spaces/' + encodeURIComponent(spaceId) : '/spaces')
}
