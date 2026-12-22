/**
 * The persistent-panel and `/` reference surfaces of the plugin.
 *
 * Both surfaces exist so a host that implements the contract in
 * `docs/host-contract.md` can mount the Cloud Space panel without any tool call
 * and list the account's Spaces in its composer `/` menu. They are pure
 * projections: no token, no cookie, no account secret ever enters these
 * documents, and no cloud call is made here (the caller passes the Space list
 * it already fetched for `cloud_space_list`).
 *
 * On Grok Build 3.35.11 neither surface is mounted (the host has no plugin
 * panel slot and no dynamic composer reference source), so these resources are
 * advertised and readable but never displayed. The card keeps working inline.
 */

/** The panel identity declared in `.cursor-plugin/plugin.json` (`ui.panels[0].id`). */
export const PANEL_ID = 'mesocosm-cloud-space'
export const PANEL_TITLE = 'Cloud Space'

/** The composer reference source declared in `composerReferences[0]`. */
export const REFERENCE_SOURCE = Object.freeze({
  id: 'cloud-space',
  trigger: '/',
  title: 'Cloud Space',
  insertPrefix: '/cloud-space-',
})

/** `resources/read` URIs. The HTML document lives in `host/ui-assets.js`. */
export const PANEL_STATE_URI = 'ui://mesocosm/space-app/state'
export const REFERENCES_URI = 'ui://mesocosm/space-app/references'
export const JSON_MIME_TYPE = 'application/json'

/** One `/` menu is a list, not an export: cap it so a huge account stays fast. */
export const REFERENCE_ITEM_LIMIT = 100

/** The stable submit text for one Space reference (shared with DSH). */
export function referenceInsert(spaceId) {
  const id = String(spaceId || '')
  return id === '' ? '' : `${REFERENCE_SOURCE.insertPrefix}${id}`
}

function asText(value) {
  return typeof value === 'string' ? value : ''
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * The only Space fields either surface may expose (plan §8.3): identity and the
 * caller's role. Everything else in the cloud row stays out.
 * @param {any} space
 */
export function spaceReferenceEntry(space, index = 0) {
  if (!isRecord(space)) return null
  const id = asText(space.id)
  const name = asText(space.name)
  if (id === '' || name === '') return null
  const entry = {
    id,
    name,
    slug: asText(space.slug),
    description: asText(space.description),
    role: asText(space.role),
    insert: referenceInsert(id),
    order: index,
  }
  const updatedAt = asText(space.updated_at)
  if (updatedAt !== '') entry.updated_at = updatedAt
  const status = asText(space.status)
  if (status !== '') entry.status = status
  return entry
}

/**
 * Candidate list for the host's `/` menu.
 *
 * `signedIn: false` returns the single sign-in entry the plan asks for; the
 * host opens the panel instead of inserting a reference.
 *
 * @param {{signedIn: boolean, spaces?: any[], signIn?: boolean}} input
 */
export function referenceItems({ signedIn, spaces, signIn = false }) {
  if (!signedIn) {
    return [
      {
        id: 'mesocosm-sign-in',
        kind: 'sign-in',
        name: '先登录 Mesocosm',
        description: '打开 Cloud Space 面板，在浏览器里完成登录后再引用。',
        insert: '',
        signIn: signIn === true,
      },
    ]
  }
  const rows = Array.isArray(spaces) ? spaces : []
  const items = []
  for (const [index, row] of rows.entries()) {
    const entry = spaceReferenceEntry(row, index)
    if (entry !== null) items.push(entry)
    if (items.length >= REFERENCE_ITEM_LIMIT) break
  }
  return items
}

/**
 * `ui://mesocosm/space-app/references`
 *
 * @param {{signedIn: boolean, spaces?: any[], signInUrl?: string, signIn?: boolean,
 *          error?: {code: string, message: string} | null}} input
 */
export function referencesDocument({ signedIn, spaces, signInUrl, signIn = false, error = null }) {
  const items = referenceItems({ signedIn, spaces, signIn })
  const document = {
    ok: error === null,
    signedIn: signedIn === true,
    generatedAt: new Date().toISOString(),
    source: { ...REFERENCE_SOURCE },
    items,
    truncated: signedIn === true && Array.isArray(spaces) && spaces.length > REFERENCE_ITEM_LIMIT,
  }
  if (error !== null) document.error = error
  if (typeof signInUrl === 'string' && signInUrl !== '') document.signInUrl = signInUrl
  return document
}

/**
 * Token-free account line. `account` is `null` when the session is missing or
 * unreadable; the panel then renders its signed-out state.
 * @param {any} session
 */
export function accountSummary(session) {
  if (!isRecord(session)) return null
  const email = asText(session.user?.email)
  const displayName = asText(session.user?.displayName) || email
  if (email === '' && displayName === '') return null
  const account = { email, displayName }
  const expiresAt = asText(session.expiresAt)
  if (expiresAt !== '') account.expiresAt = expiresAt
  return account
}

/**
 * `ui://mesocosm/space-app/state` — the panel's first paint, obtainable with no
 * tool call: is the account signed in, which Spaces are visible, which one was
 * selected last.
 *
 * @param {{session: any, spaces?: any[], selected?: any, limits?: any,
 *          signInUrl?: string, signIn?: boolean,
 *          error?: {code: string, message: string} | null}} input
 */
export function panelStateDocument({ session, spaces, selected, limits, signInUrl, signIn = false, error = null }) {
  const account = accountSummary(session)
  const signedIn = account !== null
  const rows = signedIn && Array.isArray(spaces) ? spaces : []
  const list = []
  for (const [index, row] of rows.entries()) {
    const entry = spaceReferenceEntry(row, index)
    if (entry !== null) list.push(entry)
    if (list.length >= REFERENCE_ITEM_LIMIT) break
  }
  // A selection for a Space the account can no longer see (deleted, revoked,
  // different account) is stale: fall back to the list instead of opening it.
  let selectedEntry = signedIn ? spaceReferenceEntry(selected, -1) : null
  if (selectedEntry !== null && !list.some(entry => entry.id === selectedEntry.id)) selectedEntry = null
  const document = {
    ok: error === null,
    signedIn,
    account,
    panel: { id: PANEL_ID, title: PANEL_TITLE },
    spaces: list,
    selected: selectedEntry === null ? null : { id: selectedEntry.id, name: selectedEntry.name, slug: selectedEntry.slug, role: selectedEntry.role },
    truncated: signedIn && Array.isArray(spaces) && spaces.length > REFERENCE_ITEM_LIMIT,
    generatedAt: new Date().toISOString(),
  }
  if (signedIn && isRecord(limits)) document.limits = limits
  if (error !== null) document.error = error
  if (typeof signInUrl === 'string' && signInUrl !== '') document.signInUrl = signInUrl
  return document
}

/** `_meta` for the panel document, read by a contract-implementing host. */
export function panelResourceMeta() {
  return {
    panel: { id: PANEL_ID, title: PANEL_TITLE, location: 'sidebar', keepMounted: true },
  }
}

/** `_meta` for the references resource, read by a contract-implementing host. */
export function referenceResourceMeta() {
  return { composerReference: { ...REFERENCE_SOURCE } }
}
