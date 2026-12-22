/**
 * `cloud_space_panel` — the one tool the panel itself drives.
 *
 * The other six tools are the model's surface and are byte-identical to the
 * DSH plugin (`host/vendor/tools.js`). This seventh tool exists because a panel
 * mounted by the host (contract `docs/host-contract.md` §2) needs three
 * things the model's tools do not offer: a first paint that does not depend on
 * a previous tool call, a way to open one Space, and a way to go back to the
 * list.
 *
 * It never touches the cloud except to read the Space list for `select`
 * (`state` reuses the document the host may also read as
 * `ui://mesocosm/space-app/state`), never mutates a Space, and never returns a
 * token. `select`/`clear` only write the local 0600 panel-state file.
 */

import { resolveSpaceFromList } from './vendor/tools.js'
import { PANEL_ID, PANEL_TITLE } from './host-surface.js'
import { clearPanelSelection, readPanelState, writePanelSelection } from './panel-state.js'

export const PANEL_TOOL_NAME = 'cloud_space_panel'

export const PANEL_TOOL_DESCRIPTION =
  'Read or change the state of the resident Cloud Space panel (the right-sidebar Cloud Space tab). ' +
  'Normally called by the panel UI, not by the model. action=state returns the account, the visible Spaces and the ' +
  'selected Space; action=select opens one Space (id, name or slug); action=clear goes back to the Space list. ' +
  'No Space content is modified.'

export const PANEL_TOOL_PARAMETERS = Object.freeze({
  action: {
    type: 'string',
    enum: ['state', 'select', 'clear'],
    description: 'state: read the panel state. select: open `space`. clear: back to the Space list.',
    default: 'state',
  },
  space: {
    type: 'string',
    description: 'Space id, name or slug. Required for action=select; ignored otherwise.',
  },
})

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function asText(value) {
  return typeof value === 'string' ? value : ''
}

function selectedFromSpace(space) {
  if (!isRecord(space)) return null
  return {
    id: asText(space.id),
    name: asText(space.name),
    slug: asText(space.slug),
    role: asText(space.role),
  }
}

function failure(error) {
  const code = typeof error?.code === 'string' ? error.code : 'PANEL_STATE_FAILED'
  const payload = {
    ok: false,
    tool: PANEL_TOOL_NAME,
    error: {
      code,
      message: String(error?.message || 'The panel state could not be read.'),
      ...(error?.retryable === undefined ? {} : { retryable: error.retryable === true }),
      ...(error?.details === undefined ? {} : { details: error.details }),
    },
  }
  return payload
}

/**
 * @param {{config: any, client: any, buildStateDocument: (selected?: any) => Promise<any>}} options
 */
export function createPanelTool({ config, client, buildStateDocument }) {
  async function state() {
    const document = await buildStateDocument()
    return { action: 'state', ...document }
  }

  async function select(selector) {
    const needle = asText(selector).trim()
    if (needle === '') {
      return {
        ok: false,
        action: 'select',
        error: { code: 'SPACE_REQUIRED', message: 'action=select needs a Space id, name or slug in `space`.' },
      }
    }
    const payload = await client.listSpaces()
    const list = Array.isArray(payload?.spaces) ? payload.spaces : []
    const space = resolveSpaceFromList(list, needle)
    const selected = await writePanelSelection(config, selectedFromSpace(space))
    return {
      ok: true,
      action: 'select',
      panel: { id: PANEL_ID, title: PANEL_TITLE },
      selected,
    }
  }

  async function clear() {
    await clearPanelSelection(config)
    return { ok: true, action: 'clear', selected: null }
  }

  return {
    name: PANEL_TOOL_NAME,
    description: PANEL_TOOL_DESCRIPTION,
    parameters: PANEL_TOOL_PARAMETERS,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    async execute(args = {}) {
      const action = asText(args.action) || 'state'
      try {
        if (action === 'state') return await state()
        if (action === 'select') return await select(args.space)
        if (action === 'clear') return await clear()
        return {
          ok: false,
          action,
          error: { code: 'INVALID_ACTION', message: `Unknown panel action "${action}". Use state, select or clear.` },
        }
      } catch (error) {
        return { ...failure(error), action }
      }
    },
    /** The persisted selection without any cloud call; used by tests and doctor. */
    async readSelected() {
      return (await readPanelState(config)).selected
    },
  }
}
