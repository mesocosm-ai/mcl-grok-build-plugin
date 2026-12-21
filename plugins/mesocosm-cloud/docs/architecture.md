# Architecture

The plugin is one Node process plus one HTML document. Grok Build starts the
process from `.mcp.json`; the process registers six tools and answers
`resources/read` with the card. There is no daemon, no database and no second
permission system.

```
Grok Build (Agents Window)
├── plugin loader ── .cursor-plugin/plugin.json ─┬─ skills/  (2 skills, discovered at load)
│                                                └─ .mcp.json → node host/server.js
├── MCP client (stdio JSON-RPC)
│   └── host/server.js
│       ├── tools/list     6 × cloud_space_*
│       ├── tools/call     → host/vendor/tools.js → CloudClient → Mesocosm API
│       └── resources/read → ui://mesocosm/space-app/index.html
├── MCP App webview (inline)  ← tools/call via the host bridge
└── ~/.cursor/…  (nothing)     ~/.mesocosm-cloud or Keychain (session only)
```

## Source of truth

`host/vendor/` is a **byte-identical copy** of the DeepSeek Harness plugin's
Host modules:

| Copied | Why |
| :--- | :--- |
| `tools.js` | `createCloudTools()` defines the six tools: names, parameters, actions, error codes, result shapes |
| `cloud-client.js` | one HTTP client for the account + runtime API, retry policy, no redirects |
| `token-store.js` | refresh/rotation rules for the account session |
| `errors.js` | `CloudBridgeError` codes and upstream error mapping |
| `source-text.js` | line numbering, anchor edits, edit ambiguity detection |
| `plain-view.js` | the optional `render` action (jsdom + browser renderer) |

`skills/cloud-space-mcl-code-editor/` is copied the same way. `scripts/sync-vendor.mjs`
copies and `--check` fails the build when the copy drifts, so a fix made for
DSH cannot silently miss Grok Build (and vice versa: fix the baseline first).

The plugin adds only what a different host needs:

| Module | Responsibility |
| :--- | :--- |
| `host/config.js` | defaults + env parsing; https/loopback only, no embedded credentials |
| `host/credentials.js` | Keychain (`security`) or a `0600` file with a directory lock; same `readRecord`/`modifyRecord`/`deleteRecord` interface DSH's `TokenStore` expects |
| `host/schema.js` | DSH's `{type, required, enum, description}` parameter descriptions → JSON Schema for `tools/list` |
| `host/server.js` | stdio JSON-RPC framing, `initialize`/`tools/*`/`resources/*`, error mapping |
| `host/ui-assets.js` | the whitelisted `ui://` document and its `_meta.ui` |
| `host/ui-envelope.js` | the UI-only projection described below |
| `bin/mesocosm-cloud.js` | the terminal sign-in and diagnostics |

## The MCP surface

`initialize` advertises:

```json
{
  "protocolVersion": "2025-11-25",
  "capabilities": {
    "tools": { "listChanged": false },
    "resources": { "subscribe": false, "listChanged": false },
    "logging": {},
    "extensions": { "io.modelcontextprotocol/ui": { "mimeTypes": ["text/html;profile=mcp-app"] } }
  }
}
```

`initialize` negotiates the **MCP core** revision (`host/server.js`):

| Client asks for | Answer |
| :--- | :--- |
| `2025-11-25` (Grok Build's newest) | `2025-11-25` |
| `2025-06-18`, `2025-03-26`, `2024-11-05`, `2024-10-07` | the same revision back |
| anything else (including `2026-01-26`) | `2025-11-25` |

The newest revision is deliberately `2025-11-25`, because Grok Build's MCP
client is `@modelcontextprotocol/sdk` 1.x and its `SUPPORTED_PROTOCOL_VERSIONS`
ends there; naming a newer or unknown revision makes the host drop the
connection. `2026-01-26` is the separate **MCP Apps** version
(`UI_PROTOCOL_VERSION` in `host/ui-assets.js`, negotiated in `ui/initialize`)
and is never an answer to `initialize`.

Every tool answers with **both** `content[0].text` (pretty JSON) and
`structuredContent` (the same object). A host that only forwards text still
works; a host that renders structured output gets the same data. Failures are
*not* JSON-RPC errors: `isError: true` with `{ok:false, error:{code,…}}`, so the
model always sees the code (`AUTH_REQUIRED`, `SPACE_NOT_FOUND`,
`EDIT_AMBIGUOUS`, `FILE_CHANGED`, `METHOD_NOT_FOUND`, `QUOTA_EXHAUSTED`, …).
Only protocol problems (unknown method, unreadable resource) become JSON-RPC
errors.

`tools/list` marks read-only tools with `annotations.readOnlyHint`
(`list`/`inspect`/`compile`) and puts `_meta.ui.resourceUri` on exactly
`cloud_space_inspect` and `cloud_space_invoke`.

## The card and `_meta.mesocosmUi`

The shared card was written against the **hosted gateway's** envelopes
(`mcl_inspect_space` / `mcl_invoke_space`, `dataOptions`, `methodOrEvent`). The
plugin cannot change its own result shape — that would fork the tool contract —
so the server attaches a *UI-only* projection under the MCP result's `_meta`:

```
result._meta.mesocosmUi = {
  ok, tool, space_id, grant:{status,email,scopes,writable},
  returnData:{…gateway-shaped inspect/invoke result…},
  diagnostics, statePatch, dataPatch, …
}
```

`ui/app.js` prefers that projection and otherwise adapts the plugin payload
itself (`adaptPluginPayload`), because some host builds hand the view only the
parsed tool result and drop `_meta`. Both paths are exercised by the card
harness (`raw_payload` scenario).

Tool names are selected at runtime (`selectToolNames`): against the gateway the
card calls `mcl_*`; against this server it calls `cloud_space_*` and maps
arguments (`dataQuery`, `method` + `kind`, `idempotencyKey`). One document, two
servers, no `mcl_*` aliases in `tools/list`.

## Security boundaries

- The account session lives in the OS credential store or a `0600` file. It is
  read by `TokenStore`, attached by `CloudClient`, and appears in **no** tool
  result, UI resource, log line or error message. Tests assert this on the
  document, the projection and the CLI output.
- The UI document is server-owned: one whitelisted URI, no interpolation except
  the website origin (as a JS string literal), CSP
  `default-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'`,
  and no token or user input.
- Writes only happen through `cloud_space_write` / `cloud_space_invoke`; the
  card adds an acknowledgement + confirmation dialog on top, but the real gate
  is the account's role and the Space's permissions (the card is a UI
  affordance, not a security boundary for model-initiated calls).
- `idempotencyKey` is generated per confirmed write and reused only when the
  user confirms that same write again.
- Errors never contain request headers, and the client refuses redirects so a
  bearer token cannot be forwarded to another origin.

## Agent sessions (not in this version)

The DSH plugin can carry a plugin-level `agent_client` so a Cloud Space can
start a DSH session (`trigger_agent_session`). That needs a host API to create
or resume a *host* session from a background process, plus a stable client
identity and lease. Grok Build 3.35.11 exposes neither to a stdio MCP server, so
this version deliberately ships the in-conversation path instead: the card's
“Continue in chat” (`ui/message`) when the host advertises it, plus the six
tools driven by the ordinary agent turn. See `docs/limitations.md` for the
precise gap and what a future version would need.
