# Verification

Status date: **2026-12-22** (0.4.0). Everything below was executed on this machine.
Anything not executed is labelled `◻ manual` and no claim is made about it.

Environment: macOS 27.0, Node v22.23.3, jsdom 29.1.1, Grok Build **3.35.11**
(`/Applications/Cursor.app`, bundle `com.todesktop.230313mzl4w4u92`, build
`/Applications/Cursor.app/Contents/Resources/app`).

Legend: ✅ executed here · ◻ manual (needs the GUI / a real account)

## 1. What was run

```sh
cd mesocosm/hosts/grok-cloud-plugin
npm test                 # 76 tests
npm run test:card        # 54 checks / 7 scenarios
npm run test:panel       # 46 checks / 5 scenarios (contract host in jsdom)
npm run test:loader      # 27 checks against Grok Build's own loader
npm run check-vendor     # 13 files byte-identical to dsh-cloud
npm run verify           # test + card + panel + loader
```

| Suite | Result | What it proves |
| :--- | :--- | :--- |
| `test/schema.test.mjs` | ✅ 6/6 | the six tools and their JSON Schemas (type mapping, hoisted `required`, enums) |
| `test/tools.test.mjs` | ✅ 14/14 | the six tools **plus `cloud_space_panel`** over **real HTTP** against a fake cloud: list, inspect (+ projection), read, dataQuery, page/service invoke, role-denied write, anchor edit, `FILE_CHANGED`, `EDIT_AMBIGUOUS`, `EDIT_NOT_FOUND`, compile + diagnostics, `SPACE_NOT_FOUND`, `AUTH_REQUIRED` with zero upstream calls, panel `state`/`select`/`clear`, no token in any result |
| `test/protocol.test.mjs` | ✅ 6/6 | the real stdio process: `initialize` negotiation (echoes `2025-11-25` / `2025-06-18`, downgrades `2026-01-26` and unknown versions to `2025-11-25`), `tools/list` (7), `resources/list` (3), `resources/read` (HTML + both JSON documents; size, CSP, no credential, marker replaced), `-32002` for unknown/traversal URIs, `-32601`, `-32700`, notifications produce no response, the process survives a tool-level failure, a signed-out session gets the loopback sign-in link |
| `test/ui-document.test.mjs` | ✅ 5/5 | three whitelisted resources, only `inspect`/`invoke` mount the card, self-contained document ≤ 400 KiB, CSP directives, both tool surfaces selected at runtime, no `fetch`/`XHR`/`localStorage`/cookie in the card |
| `test/credentials.test.mjs` | ✅ 6/6 | `0600` file, round-trip, 12 concurrent writers keep all updates, `undefined` keeps the record, backend selection |
| `test/skill.test.mjs` | ✅ 4/4 | all three skills' frontmatter matches their folders, they name exactly the six model-facing tools, no `mcl_*` advertised, the `space` skill carries `argument-hint` |
| `test/hook.test.mjs` | ✅ 7/7 | `/space` selector parsing, the shared block, etag dedupe, `SPACE_NOT_FOUND` / `AUTH_REQUIRED`, conversation binding, and the 0.4.0 rule that a prompt with no reference clears the conversation's `boundSpaceId` |
| `test/panel.test.mjs` | ✅ 8/8 | the panel surfaces over the real dispatch: `resources/list` advertises panel + state + references with `_meta`, the state document is a first paint with no tool call, signed-out state, `/` candidates and their `insert`, `cloud_space_panel` persistence, default Space per conversation, panel selection as last-resort default |
| `test/install.test.mjs` | ✅ 4/4 | the installer ships the right files, pins an absolute `node`, keeps `${CURSOR_PLUGIN_ROOT}`, and the **declared command line** starts a server that answers `initialize` + `tools/list` |
| `test/cli.test.mjs` | ✅ 5/5 | `doctor` (offline), `status`, unknown command exit 2, unreachable upstream → `UPSTREAM_*` with no password echo |
| `test/browser-login.test.mjs` | ✅ 4/4 | the loopback sign-in flow: authorize URL shape, state/port, one-time code exchange, timeout and cancel |
| `test/browser-login-e2e.test.mjs` | ✅ 2/2 | the full round trip against the fake cloud: card sign-in → browser callback → stored session → authenticated tool call |
| `test/package.test.mjs` | ✅ 5/5 | `latest.txt`/`SHA256SUMS`/both archives agree, tarball layout + exec bit, marketplace zip, `install.sh` into a temp root, corrupt download aborts |
| `test/host/card.mjs` | ✅ 54/54 | the **real** `resources/read` document mounted in jsdom against the **real** stdio server: handshake, overview, record preview, method form + invoke argument mapping, write acknowledgement + confirm/cancel + idempotency key, browser sign-in state, zh/dark live switch, capability gating, raw-payload fallback |
| `test/host/panel.mjs` | ✅ 46/46 | a **contract host** (jsdom) mounts the real document in panel mode: first paint from `resources/read`, Space list, select → overview → method → back, remount resumes, signed-out, `resources/read` fallback and inline↔panel context switch |
| `test/host/loader.mjs` | ✅ 27/27 | the application's `plugins-loader.cjs` reads this package as a user-local plugin: identifier, name/version/description/logo, **three** skills, the `beforeSubmitPrompt` hook, one stdio MCP server, `${CURSOR_PLUGIN_ROOT}` → install path, and it *tolerates* the undeclared `ui.panels` / `composerReferences` fields |
| `scripts/sync-vendor.mjs --check` | ✅ 13 files | the copied Host modules, `host/space-context.js` and the authoring skill are identical to `dsh-cloud` |

Card harness per scenario (from `docs/card-harness-run.txt`, report in
`docs/card-harness-report.json`):

| Scenario | Checks | Time | Result |
| :--- | ---: | ---: | :--- |
| `overview` | 13 | 432 ms | ✅ card renders methods, collections, root, account, and `ui/open-link`; record preview sends `dataQuery` |
| `read_invoke` | 12 | 407 ms | ✅ `kind:page`, plain `method`, `route`, `space`; no idempotency key on reads; `ui/message` sent when the host advertises `message`; `ui/request-display-mode` on fullscreen |
| `write_confirm` | 10 | 365 ms | ✅ disabled submit → acknowledgement → confirm dialog → `idempotencyKey`; cancel sends nothing |
| `errors` | 7 | 521 ms | ✅ `AUTH_REQUIRED` shows the browser sign-in and “credentials stay local”, and `ui/open-link` receives the authorize URL; `METHOD_NOT_ALLOWED` shows the code |
| `locale_theme` | 6 | 358 ms | ✅ `zh-CN` + dark first render, live switch back to `en` + light, no subresource |
| `no_capabilities` | 2 | 278 ms | ✅ “Continue in chat” and fullscreen hidden when the host does not advertise them |
| `raw_payload` | 4 | 270 ms | ✅ renders when the host drops `_meta`, and follow-up calls switch to `cloud_space_*` |

The stdio server was also started by the CLI (`bin/mesocosm-cloud.js doctor`)
with a temporary home — see `docs/doctor-run.txt`. It reports **7 tools**, all
**3 resources** (`ui resource` / `panel state` / `references`), `mcp protocol
2025-11-25`, a 370,778-byte document and `ui leaks none`.

## 2. Host version matrix

Grok Build = the Cursor application bundle with the Grok Build brand. Two
bundles in this build contain a complete MCP Apps host:
`out/vs/workbench/workbench.desktop.main.js` (IDE workbench) and
`out/vs/workbench/workbench.glass.main.js` (the glass/Agents Window workbench).
`molten/dist/renderer` (the window chrome) contains no MCP Apps code.

| Item | 3.35.11 behaviour | Source |
| :--- | :--- | :--- |
| MCP Apps extension | advertised as `io.modelcontextprotocol/ui`, MIME `text/html;profile=mcp-app` | `plugin-mcp-host.cjs` |
| MCP Apps protocol version | `2026-01-26` | `VHh` / `iag` in both workbench bundles |
| MCP core protocol revisions | `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05`, `2024-10-07`; anything else aborts the handshake | `node_modules/@modelcontextprotocol/sdk/dist/esm/types.js` (`SUPPORTED_PROTOCOL_VERSIONS`), enforced in `…/esm/client/index.js` |
| Tool → UI binding | `tool.meta.ui.resourceUri` (nested `_meta.ui`, `ui://` only) | `o0o(t)` / `tGr(e)` |
| Resource read | one `resources/read`; MIME checked; HTML written into a webview with `allowScripts`; CSP rewritten from `_meta.ui.csp` | `load()` / `mountWebview()` |
| Handshake | `ui/initialize` → `protocolVersion`, `hostInfo`, `hostCapabilities`, `hostContext`; `ui/notifications/initialized` → tool input, tool result, host context, reveal | `handleMessage` |
| `hostCapabilities` | `openLinks`, `serverTools`, `serverResources`, `logging`, `sandbox` — **no `message`, no `displayMode`** | same |
| `hostContext` | `theme`, `displayMode:"inline"`, `availableDisplayModes:["inline"]`, `containerDimensions` (maxHeight 800), `locale`, `timeZone`, `platform:"desktop"`, `userAgent:"cursor"`, optional `toolInfo` | `hostContext()` |
| `ui/request-display-mode` | always answers `{displayMode:"inline"}` | `handleMessage` |
| `ui/open-link` | implemented | `handleOpenLink` |
| `ui/message` | **implemented** (submits a composer turn) but not advertised | `handleUiMessage` |
| `ui/update-model-context` | implemented | `handleUpdateModelContext` |
| Tool result to the view | parsed JSON of the tool result; large results warned at 1 MiB, hard cap 4 MiB | `Zp1()` / `qHh` / `zHh` |
| Plugin manifest | `.cursor-plugin/plugin.json` \| `.claude-plugin/plugin.json` \| `plugin.json`; `.mcp.json` \| `mcp.json`; `${CURSOR_PLUGIN_ROOT}` expanded | `plugins-loader.cjs` |
| Tool name in the model-facing call | the MCP tool name is passed through; the UI targets `providerIdentifier/toolName` | `plugin-mcp-host.cjs` |

**The handshake check, executed here.** `client/index.js` throws
`Server's protocol version is not supported: <v>` when the server answers
`initialize` with a revision outside that list. The plugin used to answer
`2026-01-26` (the MCP Apps version) to every client, so a host whose SDK ends at
`2025-11-25` dropped the connection before any tool ran. `host/server.js` now
negotiates the **core** revision on its own:

| Client asks for | Server answers |
| :--- | :--- |
| `2025-11-25` | `2025-11-25` |
| `2025-06-18`, `2025-03-26`, `2024-11-05`, `2024-10-07` | the same revision |
| `2026-01-26`, any unknown version, or nothing | `2025-11-25` |

The MCP Apps version is untouched and is negotiated separately in
`ui/initialize`; the card harness (54 checks) still passes, which shows the two
protocols no longer alias each other.

Reproduced with the host's own client — `new Client(...)` plus
`StdioClientTransport` from Grok Build's bundled SDK, not a hand-written probe:

| Server build | Result |
| :--- | :--- |
| before (answered `2026-01-26`) | `connect()` rejects with `Server's protocol version is not supported: 2026-01-26` — no `tools/list`, no card |
| after (answers `2025-11-25`) | `connect()` resolves; `listTools()` → 7 tools, `listResources()` → 3 |

Plugin surface on 3.35.11 (0.4.0 additions, from
[`host-capabilities-3.35.11.md`](host-capabilities-3.35.11.md)):

| Item | 3.35.11 behaviour | Source |
| :--- | :--- | :--- |
| Manifest `ui` / `ui.panels` / `composerReferences` | read but **ignored** — the loader schema has no such keys and zod strips unknown ones | `plugins-loader.cjs` schema |
| Plugin sidebar panel slot | **none**; the only MCP App UI is the transcript card mounted by a tool result | `plugin-mcp-host.cjs` |
| `/` dynamic candidates / Space group | **none**; item types are the fixed `skill / command / mode / subagent / action` set | `workbench.glass.main.js` |
| `tools/call` conversation id | **absent**; only `toolCallId`/`composerId` stay inside the host provider | `plugin-mcp-host.cjs` |
| MCP Apps `displayMode` enum | `inline` only; a non-enum value such as `"sidebar"` fails `ui/initialize` | bundled `@modelcontextprotocol/ext-apps` |

Consequences for this plugin, all handled:

- **Fullscreen is hidden**, because the host advertises only `inline`. Clicking
  it would harmlessly stay inline, so the button is not shown.
- **“Continue in chat” is hidden**, because `message` is not advertised. The
  host does implement `ui/message`; the button appears automatically on a build
  that advertises it (the card gates on the capability, not on a version list).
- **`_meta` may not reach the view.** The card therefore also renders from the
  raw plugin payload; `raw_payload` proves it.

## 3. Real-host acceptance (still manual)

These steps need the GUI and a real Mesocosm account, so they are **not**
claimed:

| Step | State |
| :--- | :--- |
| Install via Customize → Plugins / the folder, and see the entry | ◻ manual (loader proves the package is accepted; UI listing not inspected) |
| Sign in with a real account and `cloud_space_list` returns real Spaces | ◻ manual (tests use a fake cloud; the CLI/login path is exercised against an unreachable upstream only) |
| `cloud_space_inspect` / `invoke` card visible in the Agents Window | ◻ manual (bundle inspection + jsdom harness; no screenshot from the real webview) |
| One confirmed write from the card, and one `cloud_space_write` edit with `verify` | ◻ manual in the GUI; ✅ protocol-level against the fake cloud |
| Revoke the session and see the card's sign-in state | ◻ manual in the GUI; ✅ `AUTH_REQUIRED` path in tests and harness |
| iframe sandbox enforcement, native fonts/theme, pixel layout | ◻ manual (jsdom has no layout engine and does not enforce `sandbox`) |
| `/skills` discovery and automatic triggering inside a real session | ◻ manual (loader discovers all three skills with descriptions) |
| `Cloud Space` sidebar tab appears without a message | ◻ manual — **no host implements the contract yet**; `test/host/panel.mjs` plays a host in jsdom |
| `/` offers a `Cloud Space` group with the account's Spaces | ◻ manual — 3.35.11 has no dynamic `/` provider |
| Panel `keepMounted` across conversation switches, invisible re-mount | ◻ manual (jsdom cannot test host window lifecycle) |
| Real `resources/read` bridge from the panel (not the tool fallback) | ◻ manual; ✅ the fallback path in `test/host/panel.mjs` `resource_fallback` |

To finish these, follow `docs/install.md` §1–3, then run one read and one
confirmed write, and capture: host version, account, the card at inline and
narrow width, the tool call arguments, and the error state after `logout`.

## 4. Release checklist

- [x] `npm test` green (76)
- [x] `npm run test:card` green (54 checks)
- [x] `npm run test:panel` green (46 checks)
- [x] `npm run test:loader` green (27 checks)
- [x] `npm run check-vendor` clean
- [x] document ≤ 400 KiB, three whitelisted resources, `_meta.ui` on exactly two tools
- [x] `_meta.panel` on the HTML + state resources, `_meta.composerReference` on the references resource
- [x] both JSON resources and the panel tool are token-free (tests assert it)
- [x] no token/bearer in the document, the projection or the CLI output
- [x] `AUTH_REQUIRED` and quota/role errors carry a machine code and a next step
- [ ] real-host rows above moved from ◻ to ✅ with version + screenshot
- [ ] a live Mesocosm account run (production API), including one confirmed write

## 5. Customer packaging (2026-12-22, 0.4.0)

Distribution mirrors the DSH plugin: a versioned tarball under the website's
`public/downloads/`, plus a pointer and checksum.

```sh
npm run pack            # dist/: tarball, latest.txt, SHA256SUMS, install.sh, marketplace/, README.txt
npm run pack:publish    # + website/public/downloads/grok-cloud-plugin/
```

| Artifact | Purpose |
| :--- | :--- |
| `mesocosm-grok-cloud-plugin-<v>.tgz` | npm-pack layout (`package/…`), 54 files, ≈262 KB at 0.4.0 |
| `latest.txt` | current version, read by the installer |
| `SHA256SUMS` | integrity check for manual downloads |
| `install.sh` | one-line installer (`curl … \| sh`) |
| `marketplace/` | unfolded copy + `.cursor-plugin/marketplace.json` for **Add local plugin repo** |

Executed:

| Check | Result |
| :--- | :--- |
| `npm run pack` on this machine | ✅ 0.4.0 tarball ≈262 KB, marketplace zip ≈297 KB; `dist/README.txt` and `dist/SHA256SUMS` carry this build's exact sizes and digests |
| tarball layout | ✅ `package/.mcp.json`, `package/bin/launch` (**`-rwx`**), `host/server.js`, `host/host-surface.js`, `host/panel-tool.js`, `host/panel-state.js`, `ui/mcp-apps.bundle.js`, all three skills, `docs/` (incl. `docs/panel-harness-run.txt`); no `test/`, no `scripts/` |
| `install.sh` from a local base | ✅ installs to a temp root, chmods the launcher, prints the sign-in command |
| installed copy under an empty env | ✅ `bin/launch --doctor` reports 7 tools and 3 resources; `tools/list` answers through the protocol |
| Grok Build loader on the installed copy | ✅ 27/27 (`bin/launch` expanded to the install path, executable, `HOME`/`PATH` forwarded) |
| corrupt download | ✅ installer aborts instead of installing a broken plugin (`test/package.test.mjs`) |
| interactive `--login` prompt | ◻ manual (needs a real terminal + account) |

Publishing the 0.4.0 artifacts to the website (`npm run pack:publish` →
`website/public/downloads/grok-cloud-plugin/`) is a release step, not part of the
docs change; `dist/` on this machine is 0.4.0 and the website copy still needs
that run.

## 6. Findings fixed during verification

| ID | Finding | Fix |
| :--- | :--- | :--- |
| F1 | The document builder used `String.replace` with a string replacement; the SDK bundle contains `` $& ``/`` $` `` sequences, which expanded and duplicated the template (497 KiB, over the 400 KiB budget, and `resources/read` refused it). | Replacement functions (`() => inline…`), so `$` stays literal. Document is 370,778 B at 0.4.0 (351,551 B at 0.2.1; the panel mode added bytes); the budget test and the protocol test both guard it. |
| F2 | The card showed the full-screen button when the host advertised no display-mode capability, even though it could only stay inline. | Gate on `hostCapabilities.displayMode.fullscreen !== false` **and** `hostContext.availableDisplayModes` containing `fullscreen`; the harness covers the no-capability host. |
| F3 | The card assumed `_meta.mesocosmUi` always reaches the view; Grok Build forwards the parsed tool result, so the projection can be dropped. | `adaptPluginPayload()` renders the plugin payload directly, and the `raw_payload` scenario proves rendering and follow-up tool names. |
| F4 | A realpath-based direct-invocation guard made the server exit silently when installed under a symlinked path (macOS `/var` → `/private/var`). Found by `test/install.test.mjs`. | Compare `realpathSync` of both sides. |
| F5 | `login` without a TTY would hang on the hidden password prompt. | Fail fast with the `--password -` / inline hint. |
| F6 | `"command": "node"` cannot start on a Dock-launched app, and the host **replaces** the child env (`{...manifestEnv, NODE_DISABLE_COMPILE_CACHE}` — no `PATH`, no `HOME`). Confirmed by spawning with `env -i`. | `bin/launch` resolves Node itself (override → `PATH` → Homebrew/pkg/nvm/volta/asdf → the host's own Electron in Node mode); `.mcp.json` forwards `HOME` and `PATH`; Keychain uses `/usr/bin/security` absolutely. |
| F7 | `npm pack` dropped `bin/launch`, so a shipped package would fail with EACCES/ENOENT. | `files: ["bin/*"]` + the packer asserts the tarball entry is `-rwx` before reporting success. |
| F8 | `install.sh` rejected any `file://` base whose path contains a space (`curl: (3) URL rejected`). | Percent-encode spaces for `file://` bases; covered by `test/package.test.mjs`. |
| F9 | `initialize` answered every client with `2026-01-26` — the MCP **Apps** version — while Grok Build's MCP SDK accepts revisions only up to `2025-11-25`; the host threw `Server's protocol version is not supported: 2026-01-26` and never listed the tools. | `host/server.js` negotiates the core revision (`MCP_PROTOCOL_VERSION = '2025-11-25'` plus the older supported list): echo the client's revision when known, otherwise answer `2025-11-25`. `UI_PROTOCOL_VERSION` stays `2026-01-26` for `ui/initialize`. Guarded by `test/protocol.test.mjs` and `test/tools.test.mjs`. |
| F10 | The plan asked the host to advertise `displayMode:"sidebar"`, but the bundled MCP Apps SDK validates `ui/initialize` against the enum `inline \| fullscreen \| pip`; the panel error-pages before rendering (`Invalid result for ui/initialize: hostContext.displayMode: Invalid input`). | Panel signalling moved to `hostContext.panel = {id:"mesocosm-cloud-space", title:"Cloud Space"}` with `displayMode` left at a valid enum value; `test/host/panel.mjs` mounts exactly that way and `docs/host-contract.md` §2.1 records it (see §8.3). |

## 7. 0.3.0 — `/space` context injection (2026-12-22)

Executed on the same Grok Build 3.35.11 bundle. `npm test` → **66 tests**;
`npm run test:card` → **54/54**; `npm run test:loader` → **20/20** (the loader
now also reports `plugin.hooks = {config, sourcePath}` and expands
`${CURSOR_PLUGIN_ROOT}` in `hooks/hooks.json`); `npm run check-vendor` → **13
files** (adds `host/space-context.js`).

| Check | Result |
| --- | --- |
| `test/hook.test.mjs` (7) | selector parsing (`/space alpha`, `/space "Alpha cloud Space"`, unquoted multi-word prefix, `/cloud-space-<id>`), shared block and `host: Grok Build`, etag dedupe, etag change, removal/re-reference, missing SPACE.md, `SPACE_NOT_FOUND`, `AUTH_REQUIRED`, MCP `defaultSpaceFor` binding, `hooks.json` declaration, real `bin/launch hook` stdin/stdout |
| Block parity | `runHook(...).additional_context` equals `buildContextBlock(space, SPACE.md, {host:'Grok Build', etag, now})` byte-for-byte; replacing that host line equals the DSH block |
| Loader | `plugin.hooks.config.hooks.beforeSubmitPrompt[0].command === <install>/bin/launch hook`, `timeout: 30`; skill list is `cloud-space-mcl-code-editor, mesocosm-cloud, space` |
| Card | unchanged, 54/54 |

### Capability findings (Grok Build 3.35.11)

* **Skills as slash commands with arguments**: a user-invocable skill appears
  as `/<skill-name>` and SKILL.md supports `argument-hint`. The plugin ships
  `skills/space/SKILL.md` (`name: space`, `argument-hint: "<Space name |
  slug | id>"`, `user-invocable: true`). The slash picker inserts a
  `cursor_skill` mention; trailing text remains in the prompt.
* **Plugin hooks**: the loader reads `hooks/hooks.json` and returns
  `plugin.hooks`; the host's `beforeSubmitPrompt` response accepts
  `additional_context` and wraps it in a `<system_reminder>` for the request.
  The hook is `bin/launch hook` → `bin/hook.js` and uses only the shared
  `space-context.js` for the block.
* **No conversation id in local MCP `tools/call`**: the local provider passes
  only `toolCallId`/`composerId` to its own `runCommand`; the stdio server
  receives neither. Binding is the most recent `/space` reference (machine
  level, `last.json`); the context ledger is per conversation. Documented in
  `docs/limitations.md` and `docs/space-reference.md`.

### Not run

The real Grok Build Agents Window GUI was not driven for `/space` (no screenshot
of the slash picker or the injected `<system_reminder>`). The hook path is
proven through the real plugin loader and a spawned `bin/launch hook`; the
slash-skill and hook-dispatch behaviour is read from the 3.35.11 application
bundle (`workbench.glass.main.js`, `plugins-loader.cjs`). The real-host row
remains ◻ manual until a GUI run captures the prompt and model request.

## 8. 0.4.0 — resident panel and `/` references (2026-12-22)

The plugin side of [`space-panel-ui.md`](space-panel-ui.md) §5 /
[`host-contract.md`](host-contract.md) is implemented and tested here. The host
side is not: Grok Build 3.35.11 was only inspected statically
([`host-capabilities-3.35.11.md`](host-capabilities-3.35.11.md)), never modified.

### 8.1 What was run

```sh
cd mesocosm/hosts/grok-cloud-plugin
npm test                 # 76/76
npm run test:card        # 54/54 (7 scenarios)
npm run test:panel       # 46/46 (5 scenarios)
npm run test:loader      # 27/27
npm run check-vendor     # 13 files in sync
npm run verify           # test + card + panel + loader
```

Raw output: `docs/card-harness-run.txt`, `docs/card-harness-report.json`,
`docs/panel-harness-run.txt`, `docs/loader-run.txt`, `docs/doctor-run.txt`.

### 8.2 Panel harness (`test/host/panel.mjs`)

It plays the host the contract asks for: reads the real HTML document and the
real `state` resource from the real stdio server, mounts the document in jsdom
with `hostContext.panel = {id:"mesocosm-cloud-space"}` (and `displayMode:
"inline"` — see 8.3), and answers `resources/read` and `tools/call`. Then it
drives the panel like a user and asserts the JSON-RPC traffic.

| Scenario | Checks | Covers |
| :--- | ---: | :--- |
| `list_and_select` | 26 | panel-mode body class; first paint from `resources/read` with **no tool call**; account email; quota `2 / 5 · free`; Space rows with role; select sends `{action:"select", space}`; overview loads via `cloud_space_inspect` for that Space; method view + back-to-list inside the panel; `panel-state.json` persisted and cleared; a stray host `ui/notifications/tool-result` cannot replace the panel view |
| `resume` | 6 | remount resumes the last selected Space without re-select/re-clear, inspects it, paints without waiting for a tool-result notification |
| `signed_out` | 8 | signed-out panel paints with no tool call: browser sign-in button, authorize URL with loopback port, “credentials stay on this machine”, no password field |
| `resource_fallback` | 3 | a bridge without `resources/read` falls back to `cloud_space_panel {action:"state"}` and still paints the list in panel mode |
| `context_switch` | 3 | an inline context does **not** enter panel mode; a later `ui/notifications/host-context-changed` carrying `panel` does; the switched panel reads the Space list |
| **total** | **46** | |

`test/panel.test.mjs` (8 tests, in `npm test`) covers the server side over the
real dispatch: `resources/list` advertises the panel, state and references
resources with their `_meta`; the state document is a token-free first paint
(readable signed-out, with `signInUrl`); the references document returns one
item per Space with `insert: "/cloud-space-<id>"` or the single `先登录
Mesocosm` entry; `cloud_space_panel` persists `state`/`select`/`clear`;
`defaultSpaceForConversation` picks the conversation binding, refuses to
inherit another conversation's Space when a conversation id is present, and
falls back to the panel selection last.

### 8.3 The `displayMode:"sidebar"` correction, with the failure text

The plan (§5.1) originally asked the host to advertise
`displayMode:"sidebar"`. That is not a valid MCP Apps value and breaks the
handshake of the bundled SDK. Measured on 2026-12-22:

| `ui/initialize` hostContext | Result |
| :--- | :--- |
| `displayMode:"sidebar"` | `Invalid result for ui/initialize: hostContext.displayMode: Invalid input` — the document stops on its error page |
| `displayMode:"inline"` + `panel:{id:"mesocosm-cloud-space", title:"Cloud Space"}` | handshake succeeds; the `panel` field reaches the document and `ui/app.js` enters panel mode (the harness asserts the `panel-mode` body class) |

Therefore [`host-contract.md`](host-contract.md) §2.1 requires `displayMode` to
stay in `inline | fullscreen | pip` and uses `hostContext.panel.id` as the panel
signal. `ui/app.js` also accepts `displayMode:"sidebar"` so a future SDK that
adds the enum needs no plugin change. This is the only correction to the
original plan text; `space-panel-ui.md` §0 records it next to the plan.

### 8.4 What is **not** proven

| Claim | Status |
| :--- | :--- |
| A real hosted Grok Build mounts the panel | ◻ not proven — no installed host implements the contract; the harness is the only host |
| The real `/` menu lists the Space group | ◻ not proven — 3.35.11 has no dynamic provider; the references JSON is proven over MCP, not in a menu |
| `keepMounted` (survives conversation switches / sidebar collapse) | ◻ not proven — that is host window lifecycle; jsdom cannot test it |
| Real `resources/read` bridge from the panel (vs. the tool fallback) | ◻ not proven — both paths are simulated; the fallback is tested, the bridge is the contract requirement |
| Sidebar pixel layout, native fonts/theme, iframe sandbox | ◻ not proven — jsdom has no layout engine and no `sandbox` |
| A real Mesocosm account driving the panel (sign-in, list, open, back) | ◻ manual — all cloud calls in the harness go to the fake cloud |
| `tools/call params._meta.conversationId` end-to-end from a host | ◻ not proven — the server unit test injects it; no host sends it yet |
| `npm run pack:publish` for 0.4.0 | ◻ not run in this change — `dist/` is 0.4.0, the website copy is still the previous release |

Everything above that says ✅ was executed on this machine; nothing here claims
the panel or the `/` group is visible on Grok Build 3.35.11.
