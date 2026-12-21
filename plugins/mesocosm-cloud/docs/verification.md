# Verification

Status date: **2026-12-21**. Everything below was executed on this machine.
Anything not executed is labelled `◻ manual` and no claim is made about it.

Environment: macOS 27.0, Node v22.23.3, jsdom 29.1.1, Grok Build **3.35.11**
(`/Applications/Cursor.app`, bundle `com.todesktop.230313mzl4w4u92`, build
`/Applications/Cursor.app/Contents/Resources/app`).

Legend: ✅ executed here · ◻ manual (needs the GUI / a real account)

## 1. What was run

```sh
cd mesocosm/hosts/grok-cloud-plugin
npm test                 # 58 tests
npm run test:card        # 54 checks / 7 scenarios
npm run test:loader      # 18 checks against Grok Build's own loader
npm run check-vendor     # 12 files byte-identical to dsh-cloud
```

| Suite | Result | What it proves |
| :--- | :--- | :--- |
| `test/schema.test.mjs` | ✅ 6/6 | the six tools and their JSON Schemas (type mapping, hoisted `required`, enums) |
| `test/tools.test.mjs` | ✅ 13/13 | the six tools over **real HTTP** against a fake cloud: list, inspect (+ projection), read, dataQuery, page/service invoke, role-denied write, anchor edit, `FILE_CHANGED`, `EDIT_AMBIGUOUS`, `EDIT_NOT_FOUND`, compile + diagnostics, `SPACE_NOT_FOUND`, `AUTH_REQUIRED` with zero upstream calls, no token in any result |
| `test/protocol.test.mjs` | ✅ 5/5 | the real stdio process: `initialize` negotiation (echoes `2025-11-25` / `2025-06-18`, downgrades `2026-01-26` and unknown versions to `2025-11-25`), `tools/list`, `resources/list`, `resources/read` (size, CSP, no credential, marker replaced), `-32002` for unknown/traversal URIs, `-32601`, `-32700`, notifications produce no response, the process survives a tool-level failure |
| `test/ui-document.test.mjs` | ✅ 5/5 | one whitelisted resource, only `inspect`/`invoke` mount it, self-contained document ≤ 400 KiB, CSP directives, both tool surfaces selected at runtime, no `fetch`/`XHR`/`localStorage`/cookie in the card |
| `test/credentials.test.mjs` | ✅ 6/6 | `0600` file, round-trip, 12 concurrent writers keep all updates, `undefined` keeps the record, backend selection |
| `test/skill.test.mjs` | ✅ 3/3 | both skills' frontmatter matches their folders, they name exactly the six published tools, no `mcl_*` advertised, references present |
| `test/install.test.mjs` | ✅ 4/4 | the installer ships the right files, pins an absolute `node`, keeps `${CURSOR_PLUGIN_ROOT}`, and the **declared command line** starts a server that answers `initialize` + `tools/list` |
| `test/cli.test.mjs` | ✅ 5/5 | `doctor` (offline), `status`, unknown command exit 2, unreachable upstream → `UPSTREAM_*` with no password echo |
| `test/browser-login.test.mjs` | ✅ 4/4 | the loopback sign-in flow: authorize URL shape, state/port, one-time code exchange, timeout and cancel |
| `test/browser-login-e2e.test.mjs` | ✅ 2/2 | the full round trip against the fake cloud: card sign-in → browser callback → stored session → authenticated tool call |
| `test/package.test.mjs` | ✅ 5/5 | `latest.txt`/`SHA256SUMS`/both archives agree, tarball layout + exec bit, marketplace zip, `install.sh` into a temp root, corrupt download aborts |
| `test/host/card.mjs` | ✅ 54/54 | the **real** `resources/read` document mounted in jsdom against the **real** stdio server: handshake, overview, record preview, method form + invoke argument mapping, write acknowledgement + confirm/cancel + idempotency key, browser sign-in state, zh/dark live switch, capability gating, raw-payload fallback |
| `test/host/loader.mjs` | ✅ 18/18 | the application's `plugins-loader.cjs` reads this package as a user-local plugin: identifier, name/version/description/logo, **both** skills, one stdio MCP server, `${CURSOR_PLUGIN_ROOT}` → install path, no failure |
| `scripts/sync-vendor.mjs --check` | ✅ 12 files | the copied Host modules and the authoring skill are identical to `dsh-cloud` |

Card harness per scenario (from `docs/card-harness-run.txt`, report in
`docs/card-harness-report.json`):

| Scenario | Checks | Time | Result |
| :--- | ---: | ---: | :--- |
| `overview` | 13 | 428 ms | ✅ card renders methods, collections, root, account, and `ui/open-link`; record preview sends `dataQuery` |
| `read_invoke` | 12 | 395 ms | ✅ `kind:page`, plain `method`, `route`, `space`; no idempotency key on reads; `ui/message` sent when the host advertises `message`; `ui/request-display-mode` on fullscreen |
| `write_confirm` | 10 | 334 ms | ✅ disabled submit → acknowledgement → confirm dialog → `idempotencyKey`; cancel sends nothing |
| `errors` | 7 | 519 ms | ✅ `AUTH_REQUIRED` shows the browser sign-in and “credentials stay local”, and `ui/open-link` receives the authorize URL; `METHOD_NOT_ALLOWED` shows the code |
| `locale_theme` | 6 | 363 ms | ✅ `zh-CN` + dark first render, live switch back to `en` + light, no subresource |
| `no_capabilities` | 2 | 281 ms | ✅ “Continue in chat” and fullscreen hidden when the host does not advertise them |
| `raw_payload` | 4 | 270 ms | ✅ renders when the host drops `_meta`, and follow-up calls switch to `cloud_space_*` |

The stdio server was also started by the CLI (`bin/mesocosm-cloud.js doctor`)
with a temporary home — see `docs/doctor-run.txt`. It reports 6 tools, the UI
resource, `mcp protocol 2025-11-25`, a 351,551-byte document and `ui leaks none`.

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
| after (answers `2025-11-25`) | `connect()` resolves; `listTools()` → 6 tools, `listResources()` → 1 |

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
| `/skills` discovery and automatic triggering inside a real session | ◻ manual (loader discovers both skills with descriptions) |

To finish these, follow `docs/install.md` §1–3, then run one read and one
confirmed write, and capture: host version, account, the card at inline and
narrow width, the tool call arguments, and the error state after `logout`.

## 4. Release checklist

- [x] `npm test` green (58)
- [x] `npm run test:card` green (54 checks)
- [x] `npm run test:loader` green (18 checks)
- [x] `npm run check-vendor` clean
- [x] document ≤ 400 KiB, one whitelisted resource, `_meta.ui` on exactly two tools
- [x] no token/bearer in the document, the projection or the CLI output
- [x] `AUTH_REQUIRED` and quota/role errors carry a machine code and a next step
- [ ] real-host rows above moved from ◻ to ✅ with version + screenshot
- [ ] a live Mesocosm account run (production API), including one confirmed write

## 5. Customer packaging (2026-12-21)

Distribution mirrors the DSH plugin: a versioned tarball under the website's
`public/downloads/`, plus a pointer and checksum.

```sh
npm run pack            # dist/: tarball, latest.txt, SHA256SUMS, install.sh, marketplace/, README.txt
npm run pack:publish    # + website/public/downloads/grok-cloud-plugin/
```

| Artifact | Purpose |
| :--- | :--- |
| `mesocosm-grok-cloud-plugin-<v>.tgz` | npm-pack layout (`package/…`), 41 files, ~195 KB |
| `latest.txt` | current version, read by the installer |
| `SHA256SUMS` | integrity check for manual downloads |
| `install.sh` | one-line installer (`curl … | sh`) |
| `marketplace/` | unfolded copy + `.cursor-plugin/marketplace.json` for **Add local plugin repo** |

Executed:

| Check | Result |
| :--- | :--- |
| `npm run pack` on this machine | ✅ 0.2.1 tarball ≈195 KB, marketplace zip ≈223 KB; `dist/README.txt` and `dist/SHA256SUMS` carry this build's exact sizes and digests |
| tarball layout | ✅ `package/.mcp.json`, `package/bin/launch` (**`-rwx`**), `host/server.js`, `ui/mcp-apps.bundle.js`, both skills; no `test/`, no `scripts/` |
| `install.sh` from a local base | ✅ installs to a temp root, chmods the launcher, prints the sign-in command |
| installed copy under an empty env | ✅ `bin/launch --doctor` reports 6 tools; `tools/list` answers through the protocol |
| Grok Build loader on the installed copy | ✅ 18/18 (`bin/launch` expanded to the install path, executable, `HOME`/`PATH` forwarded) |
| corrupt download | ✅ installer aborts instead of installing a broken plugin (`test/package.test.mjs`) |
| interactive `--login` prompt | ◻ manual (needs a real terminal + account) |

## 6. Findings fixed during verification

| ID | Finding | Fix |
| :--- | :--- | :--- |
| F1 | The document builder used `String.replace` with a string replacement; the SDK bundle contains `` $& ``/`` $` `` sequences, which expanded and duplicated the template (497 KiB, over the 400 KiB budget, and `resources/read` refused it). | Replacement functions (`() => inline…`), so `$` stays literal. Document is 351,551 B; the budget test and the protocol test both guard it. |
| F2 | The card showed the full-screen button when the host advertised no display-mode capability, even though it could only stay inline. | Gate on `hostCapabilities.displayMode.fullscreen !== false` **and** `hostContext.availableDisplayModes` containing `fullscreen`; the harness covers the no-capability host. |
| F3 | The card assumed `_meta.mesocosmUi` always reaches the view; Grok Build forwards the parsed tool result, so the projection can be dropped. | `adaptPluginPayload()` renders the plugin payload directly, and the `raw_payload` scenario proves rendering and follow-up tool names. |
| F4 | A realpath-based direct-invocation guard made the server exit silently when installed under a symlinked path (macOS `/var` → `/private/var`). Found by `test/install.test.mjs`. | Compare `realpathSync` of both sides. |
| F5 | `login` without a TTY would hang on the hidden password prompt. | Fail fast with the `--password -` / inline hint. |
| F6 | `"command": "node"` cannot start on a Dock-launched app, and the host **replaces** the child env (`{...manifestEnv, NODE_DISABLE_COMPILE_CACHE}` — no `PATH`, no `HOME`). Confirmed by spawning with `env -i`. | `bin/launch` resolves Node itself (override → `PATH` → Homebrew/pkg/nvm/volta/asdf → the host's own Electron in Node mode); `.mcp.json` forwards `HOME` and `PATH`; Keychain uses `/usr/bin/security` absolutely. |
| F7 | `npm pack` dropped `bin/launch`, so a shipped package would fail with EACCES/ENOENT. | `files: ["bin/*"]` + the packer asserts the tarball entry is `-rwx` before reporting success. |
| F8 | `install.sh` rejected any `file://` base whose path contains a space (`curl: (3) URL rejected`). | Percent-encode spaces for `file://` bases; covered by `test/package.test.mjs`. |
| F9 | `initialize` answered every client with `2026-01-26` — the MCP **Apps** version — while Grok Build's MCP SDK accepts revisions only up to `2025-11-25`; the host threw `Server's protocol version is not supported: 2026-01-26` and never listed the tools. | `host/server.js` negotiates the core revision (`MCP_PROTOCOL_VERSION = '2025-11-25'` plus the older supported list): echo the client's revision when known, otherwise answer `2025-11-25`. `UI_PROTOCOL_VERSION` stays `2026-01-26` for `ui/initialize`. Guarded by `test/protocol.test.mjs` and `test/tools.test.mjs`. |
