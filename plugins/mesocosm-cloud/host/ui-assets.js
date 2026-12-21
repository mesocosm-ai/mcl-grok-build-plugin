/**
 * The one MCP Apps document this server owns.
 *
 * `resources/read` returns a self-contained HTML page: the card styles, the
 * official `@modelcontextprotocol/ext-apps` SDK (bundled, MIT) and the card
 * script are inlined so the host never fetches a subresource. The only value
 * interpolated is the website origin used by "Open in Mesocosm", and it is
 * encoded as a JavaScript string literal.
 *
 * The document holds no token, no account data and no user input.
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const UI_DIR = join(HERE, '..', 'ui')

export const UI_APP_URI = 'ui://mesocosm/space-app/index.html'
export const UI_MIME_TYPE = 'text/html;profile=mcp-app'
export const UI_EXTENSION = 'io.modelcontextprotocol/ui'
export const UI_PROTOCOL_VERSION = '2026-01-26'

/** Hosts hold the document in memory; keep the first render bounded. */
export const RESOURCE_SIZE_BUDGET_BYTES = 400 * 1024

let cached = null

function parts() {
  if (cached) return cached
  cached = {
    template: readFileSync(join(UI_DIR, 'index.html'), 'utf8'),
    style: readFileSync(join(UI_DIR, 'app.css'), 'utf8'),
    script: readFileSync(join(UI_DIR, 'app.js'), 'utf8'),
    sdk: readFileSync(join(UI_DIR, 'mcp-apps.bundle.js'), 'utf8'),
  }
  return cached
}

// An inline <script>/<style> ends at the first closing tag; escaping the slash
// keeps JavaScript/CSS byte-identical while making early termination
// impossible.
function inlineScript(source) {
  return source.replace(/<\/script/gi, '<\\/script')
}

function inlineStyle(source) {
  return source.replace(/<\/style/gi, '<\\/style')
}

/**
 * @param {{ webOrigin: string }} options
 */
export function buildDocument({ webOrigin }) {
  const source = parts()
  const origin = JSON.stringify(String(webOrigin || 'https://www.mesocosm.im').replace(/\/+$/, ''))
  const script = source.script.replace(/__MESOCOSM_WEB_ORIGIN__/g, origin)
  // Replacement *functions* keep `$&`, `$'` and `` $` `` literal: the SDK and
  // the card contain those sequences and `String.replace` would otherwise
  // expand them and duplicate the template.
  return source.template
    .replace('/*__APP_STYLE__*/', () => inlineStyle(source.style))
    .replace('/*__MCP_APPS_SDK__*/', () => inlineScript(source.sdk))
    .replace('/*__APP_SCRIPT__*/', () => inlineScript(script))
}

export function resourceMeta() {
  return {
    csp: { connectDomains: [], resourceDomains: [] },
    prefersBorder: true,
    availableDisplayModes: ['inline', 'fullscreen'],
  }
}

export function listResources() {
  return [
    {
      uri: UI_APP_URI,
      name: 'Mesocosm Space',
      description:
        'Interactive Space summary, data preview, method list, method form, write confirmation and error recovery for the Mesocosm Cloud Space.',
      mimeType: UI_MIME_TYPE,
      _meta: { ui: resourceMeta() },
    },
  ]
}

export function isWhitelisted(uri) {
  return uri === UI_APP_URI
}

export function readResource(uri, { webOrigin }) {
  if (!isWhitelisted(uri)) return null
  return {
    contents: [
      {
        uri,
        mimeType: UI_MIME_TYPE,
        text: buildDocument({ webOrigin }),
        _meta: { ui: resourceMeta() },
      },
    ],
  }
}

/** Tools that produce a Space view; the other tools stay plain text. */
export const UI_TOOL_NAMES = Object.freeze(['cloud_space_inspect', 'cloud_space_invoke'])

export function toolUiMeta(toolName) {
  return UI_TOOL_NAMES.includes(toolName) ? { ui: { resourceUri: UI_APP_URI } } : {}
}
