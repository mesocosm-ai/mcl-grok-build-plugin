# Architecture

The plugin is one Node process, one HTML document and two small JSON documents.
Grok Build starts the process from `.mcp.json`; the process registers seven
tools (six for the model, one for the resident panel) and answers
`resources/read` with the card, the panel's first paint or the `/` candidates.
There is no daemon, no database and no second permission system.

```
Grok Build (Agents Window)
├── plugin loader ── .cursor-plugin/plugin.json ─┬─ skills/  (3 skills, discovered at load)
│                                                ├─ ui.panels/ + composerReferences (declared; 3.35.11 ignores)
│                                                └─ .mcp.json → node host/server.js
├── plugin hooks ─── hooks/hooks.json ──────────── beforeSubmitPrompt → bin/launch hook → bin/hook.js
├── MCP client (stdio JSON-RPC)
│   └── host/server.js
│       ├── tools/list     6 × cloud_space_* + cloud_space_panel
│       ├── tools/call     → host/vendor/tools.js → CloudClient → Mesocosm API
│       └── resources/read → ui://mesocosm/space-app/{index.html,state,references}
├── MCP App webview (inline)  ← tools/call via the host bridge
├── resident panel (contract host only) ← resources/read state, cloud_space_panel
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
| `space-context.js` | the shared `/` context module: resolver, SPACE.md reader, 8,192-char block builder, error text, ledger, `assembleSpaceContext` (no network or file I/O itself) |

`skills/cloud-space-mcl-code-editor/` and `host/space-context.js` are copied the same way. `scripts/sync-vendor.mjs`
copies and `--check` fails the build when the copy drifts, so a fix made for
DSH cannot silently miss Grok Build (and vice versa: fix the baseline first).

The plugin adds only what a different host needs:

| Module | Responsibility |
| :--- | :--- |
| `host/config.js` | defaults + env parsing; https/loopback only, no embedded credentials |
| `host/credentials.js` | Keychain (`security`) or a `0600` file with a directory lock; same `readRecord`/`modifyRecord`/`deleteRecord` interface DSH's `TokenStore` expects |
| `host/schema.js` | DSH's `{type, required, enum, description}` parameter descriptions → JSON Schema for `tools/list` |
| `host/server.js` | stdio JSON-RPC framing, `initialize`/`tools/*`/`resources/*`, the panel and `/` documents, conversation-id extraction, error mapping |
| `host/ui-assets.js` | the whitelisted `ui://` documents, their `_meta.ui` / `_meta.panel` / `_meta.composerReference` and the size budget |
| `host/ui-envelope.js` | the UI-only projection described below |
| `host/host-surface.js` | the two token-free JSON documents: panel first paint (`state`) and `/` candidates (`references`) |
| `host/panel-tool.js` | the seventh tool `cloud_space_panel` (`state` / `select` / `clear`); never mutates a Space |
| `host/panel-state.js` | `panel-state.json` (0600): the panel's open Space (id/name/slug/role) so it resumes |
| `host/space-binding.js` | 0600 files under `context-bindings/`: per-conversation ledger, `last.json`, and `defaultSpaceForConversation`; Space ids/etags only, no token |
| `bin/mesocosm-cloud.js` | the terminal sign-in and diagnostics |
| `bin/hook.js` | the `beforeSubmitPrompt` hook: `/space <selector>` and `/cloud-space-<id>` parsing, shared `space-context.js` block, dedupe + binding (cleared when a prompt drops the reference) |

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
`cloud_space_inspect` and `cloud_space_invoke`. The seventh tool,
`cloud_space_panel`, is annotated `readOnlyHint: false` (it writes local panel
state), carries **no** `_meta.ui`, and has the smallest schema of the seven:
`action: state | select | clear` plus an optional `space`.

`resources/list` advertises three resources (`host/ui-assets.js`):

| URI | Type | Content |
| :--- | :--- | :--- |
| `ui://mesocosm/space-app/index.html` | `text/html;profile=mcp-app` | the card document; `_meta.ui` + `_meta.panel` |
| `ui://mesocosm/space-app/state` | `application/json` | panel first paint (account, Spaces, selected, limits, `signInUrl`); `_meta.panel.id` |
| `ui://mesocosm/space-app/references` | `application/json` | `/` candidates with `insert: "/cloud-space-<id>"`; `_meta.composerReference` |

`resources/read` builds the two JSON documents in `host/server.js` from the
account session (`host/host-surface.js` shapes them); it never returns a token,
a Space's content or a file, and a signed-out account still gets a document
with `signedIn:false` and the browser sign-in URL instead of an error.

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

## The resident panel and `/` references (0.4.0)

The card document also runs as the host's right-sidebar **Cloud Space** panel.
The panel is declared in `.cursor-plugin/plugin.json` (`ui.panels`) and in
`resources/list` (`_meta.panel`); `host-contract.md` is the host-side contract.

The one protocol subtlety worth spelling out: **`displayMode` must stay inside
the MCP Apps enum.** The bundled `@modelcontextprotocol/ext-apps` SDK
(protocol `2026-01-26`) validates `ui/initialize`, so a host that writes
`displayMode:"sidebar"` fails the handshake. The host therefore keeps
`displayMode:"inline"` and identifies the panel with
`hostContext.panel = {id:"mesocosm-cloud-space", title:"Cloud Space"}`.
`ui/app.js` enters panel mode on `hostContext.panel.id` (and also accepts
`displayMode:"sidebar"` so a future SDK that adds the enum works unchanged).

Panel mode (`ui/app.js`):

1. First paint: `readServerResource({uri: PANEL_STATE_URI})` — no tool call. A
   host bridge without resource reads falls back to
   `cloud_space_panel {action:"state"}`, which returns the same document.
2. States: `signedOut` (browser sign-in, no password field) → `spaceList`
   (Spaces, role, quota, “Open Space”) → `spaceHome`, which reuses the card's
   own overview / data / method / result renderers, write confirmation and
   error recovery.
3. Opening a Space calls `cloud_space_panel {action:"select", space:id}` (writes
   `panel-state.json`) then `cloud_space_inspect`, so a remount resumes the same
   Space without a new selection call.
4. “← All Spaces” calls `cloud_space_panel {action:"clear"}` and repaints the
   list. `ui/app.css` `body.panel-mode` is the narrow sidebar layout.

Inline card behaviour is unchanged: the panel branch is only entered when the
host says it is a panel, so an `inspect`/`invoke` card in the transcript never
shows the list or the back control.

On Grok Build 3.35.11 none of this is mounted: the plugin loader ignores `ui`
and `composerReferences`, there is no panel slot and the `/` menu has no dynamic
provider, so the resources are advertised and readable but never displayed.
`test/host/panel.mjs` plays a contract host in jsdom to prove the plugin side.

## Security boundaries

- The account session lives in the OS credential store or a `0600` file. It is
  read by `TokenStore`, attached by `CloudClient`, and appears in **no** tool
  result, UI resource, log line or error message. Tests assert this on the
  document, the projection and the CLI output.
- The HTML document is server-owned: one whitelisted URI, no interpolation except
  the website origin (as a JS string literal), CSP
  `default-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'`,
  and no token or user input.
- The two JSON resources are pure projections: a Space entry carries only
  `id / name / slug / description / role / insert / order (/ updated_at /
  status)`, never `SPACE.md`, files, data or a token. The panel's persisted
  selection (`panel-state.json`, 0600) stores the same identity fields.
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

## `/space` context injection (0.3.0, extended in 0.4.0)

Grok Build 3.35.11 has no plugin-side “message submitted” event in the MCP
server; the stdio process is not given the conversation id. The supported
extension point is the plugin **`beforeSubmitPrompt` hook**:

1. `hooks/hooks.json` declares `beforeSubmitPrompt` with
   `${CURSOR_PLUGIN_ROOT}/bin/launch hook` (the loader expands the plugin root
   and the host replaces the plugin env; `bin/launch` resolves Node itself).
2. The hook reads the prompt JSON on stdin. `extractPromptInvocations()`
   accepts the `/space <selector>` skill invocation (quoted names and
   whitespace prefixes are candidates, so “`/space Alpha cloud Space what is
   it?`” works) and the DSH-compatible `/cloud-space-<id>` token.
3. It resolves the selector with the same `resolveSpaceFromList` rules as the
   tools, calls `assembleSpaceContext()` from `host/vendor/space-context.js`
   (the same file DSH imports), and returns
   `{continue: true, additional_context: "<block>"}`. The host inserts that as
   a `<system_reminder>` in the model request.
4. The per-conversation `active: {spaceId: etag}` ledger lives in
   `~/.mesocosm-cloud/context-bindings/conversation-<hash>.json` (0600). Same
   etag while the reference stays in the prompt → no new block; an etag change
   or a re-reference after removal → a fresh block. When a later prompt has no
   reference the hook clears the ledger **and** the conversation's
   `boundSpaceId` (0.4.0, plan §9.2.6) — deleting a reminder chip means the next
   message no longer targets that Space. `last.json` (machine-level) is kept
   for hosts that forward no conversation id.
5. `last.json` holds the most recent resolved Space. `createServer()` passes
   `defaultSpaceFor: () => defaultSpaceForConversation(config, conversationId)`
   to `createCloudTools`, where the conversation id comes from
   `params._meta` (`conversationId`, `conversation_id`,
   `mesocosm/conversationId`, `cursor/conversationId`,
   `grok/conversationId`). Resolution order: this conversation's
   `boundSpaceId` → (only when the host sent no conversation id) `last.json` →
   the panel's open Space. A conversation the host identified but that has no
   reference of its own gets **no** default (`SPACE_REQUIRED`), so two chats
   cannot share one. An explicit `space` argument always wins.
6. `skills/space/SKILL.md` and `skills/mesocosm-cloud/SKILL.md` (updated in
   0.4.0) tell the model the same rules from the other side: the `/` group
   inserts `/cloud-space-<id>`, one message carries at most three references
   (the fourth only gets `SPACE_REFERENCE_LIMIT`), a prompt that drops the
   reference clears the conversation binding, and `cloud_space_panel` is
   panel-internal — do not call it from a turn.

The block text, 8,192-char budget, truncation, missing-file wording and error
codes are the shared module's, not a Grok-specific copy. The only difference
is the `host: Grok Build` line.

### Grok 3.35.11 capability findings

| Question | Finding |
| --- | --- |
| Are skills `/` commands with arguments? | Yes. A user-invocable skill appears as `/<skill-name>` (`skills` docs; `user-invocable: true`), and the SKILL.md frontmatter supports `argument-hint`. The slash picker inserts a `cursor_skill` mention and the remaining text is the prompt; the plugin's `/space` skill sets `argument-hint: "<Space name \| slug \| id>"`. |
| Is there a plugin hook injection point? | Yes. `hooks/hooks.json` is read by the plugin loader (`plugin.hooks = {config, sourcePath}`) and the `beforeSubmitPrompt` hook response accepts `additional_context`. Grok Build wraps it in a `<system_reminder>` and appends it to the request (not to the visible user bubble). |
| Does a local MCP `tools/call` carry the conversation id? | No. The local provider passes only `toolCallId`/`composerId` to its own `runCommand`; the stdio server receives no conversation or composer id. The plugin accepts `params._meta.conversationId` (and aliases) when a host sends it, but 3.35.11 never does, so binding falls back to the **most recent** reference (machine-level) and then the panel's open Space. A parallel conversation with no reference can inherit it; pass `space` explicitly for strict targeting. |
| Can a plugin register a sidebar panel or `/` candidates? | No. `ui`, `ui.panels`, `composerReferences`, `displayModes` and `apps` are absent from the loader schema (unknown keys are stripped, not rejected), and the `/` menu item types are a fixed set with no dynamic provider. Evidence: `docs/host-capabilities-3.35.11.md`. |
