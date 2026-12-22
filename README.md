# Mesocosm Cloud Space — Grok Build plugin

Add hosted **Mesocosm Cloud Spaces** to Grok Build: seven tools over a bundled
stdio MCP server (the six model-facing `cloud_space_*` tools plus
`cloud_space_panel` for the resident panel), three MCP resources (the Space
card, the panel's first paint and the `/` reference candidates), three skills —
including `/space <name|slug|id>` to inject a Space's `SPACE.md` as trusted
context — and the plugin declaration for the resident **Cloud Space** panel and
the composer `/` **Cloud Space** reference group.

The repository is a **plugin marketplace** that hosts one plugin
(`plugins/mesocosm-cloud`), so Grok Build can index it from
*Add plugin source → From GitHub Repository*.

| | |
| :--- | :--- |
| Repository | `https://github.com/mesocosm-ai/mcl-grok-build-plugin` |
| Marketplace | `mesocosm` |
| Plugin | `mesocosm-cloud` |
| Version | `0.4.0` |
| Works with | Grok Build **3.35.11** and later — tools, card and `/space` hook work today; the sidebar panel and the `/` Space group need a host that implements [docs/host-contract.md](plugins/mesocosm-cloud/docs/host-contract.md) |
| Guide | <https://www.mesocosm.im/integrations/grok-build> |

## Install

### Option A — inside Grok Build (recommended)

1. **Customize → Plugins → Add plugin source**
2. Choose **From GitHub Repository**
3. Paste the **full URL** — Grok Build needs the scheme and host:

   ```text
   https://github.com/mesocosm-ai/mcl-grok-build-plugin
   ```

   > A bare `mesocosm-ai/mcl-grok-build-plugin` is parsed as a hostname and
   > fails with *Invalid URL format. Expected: github.com/owner/repo*.
4. Enable **Mesocosm Cloud Space**. The card then offers **Sign in to Mesocosm**:
   click it, approve in the browser, and press **Refresh** in the card.

### Option B — one command

```sh
curl -fsSL https://www.mesocosm.im/downloads/grok-cloud-plugin/install.sh | sh
```

### Option C — clone by hand

The plugin lives in a subdirectory, so clone and point the plugin root at it:

```sh
git clone https://github.com/mesocosm-ai/mcl-grok-build-plugin /tmp/mcl-grok-build
mkdir -p ~/.cursor/plugins/local
rm -rf ~/.cursor/plugins/local/mesocosm-cloud
cp -R /tmp/mcl-grok-build/plugins/mesocosm-cloud ~/.cursor/plugins/local/mesocosm-cloud
chmod +x ~/.cursor/plugins/local/mesocosm-cloud/bin/launch
```

Then sign in from the plugin card (browser authorization).

## Sign in

The MCP server runs in the background and cannot prompt, so the account signs in
once through the bundled CLI:

```sh
# Sign-in is in the card: Sign in to Mesocosm -> Open the browser to sign in.
~/.cursor/plugins/local/mesocosm-cloud/bin/launch --status  # account + expiry
~/.cursor/plugins/local/mesocosm-cloud/bin/launch --doctor  # config, 7 tools, 3 resources, leak check
```

Credentials go to the **macOS Keychain** (or a `0600` file where the Keychain is
unavailable). No token ever appears in a tool result, the card, the panel state,
the `/` candidates, the skills or the logs.

## What ships

**Tools** (`tools/list`, in this order):

```
cloud_space_list  cloud_space_inspect  cloud_space_create
cloud_space_write cloud_space_invoke   cloud_space_compile   ← the model's six
cloud_space_panel                                             ← the panel's tool
```

`inspect` and `invoke` also carry `_meta.ui.resourceUri =
ui://mesocosm/space-app/index.html`; the other five stay text-only.

`cloud_space_panel` (`action: state | select | clear`, optional `space`) exists
only for the resident panel: `state` is the same token-free document the panel
reads at first paint, `select`/`clear` persist the open Space to
`~/.mesocosm-cloud/panel-state.json` (`0600`, id/name/slug/role only). It is
annotated `readOnlyHint: false`, never mutates a Space and carries no
`_meta.ui`; the bundled skills tell the model not to call it from a turn. The
six model-facing tools are unchanged from 0.3.0.

**Resources** (`resources/list`, three, all token-free):

| URI | Kind | Purpose |
| :--- | :--- | :--- |
| `ui://mesocosm/space-app/index.html` | HTML (`text/html;profile=mcp-app`) | the MCP App card; carries `_meta.ui` and `_meta.panel` |
| `ui://mesocosm/space-app/state` | JSON | panel first paint: account, visible Spaces, selected Space, limits, `signInUrl`; readable signed-out too |
| `ui://mesocosm/space-app/references` | JSON | `/` candidates: signed in → one item per Space with `insert: "/cloud-space-<id>"`; signed out → the single `先登录 Mesocosm` entry |

The JSON resources advertise `_meta.panel` / `_meta.composerReference` so a host
can discover them without reading `plugin.json`.

**Panel and `/` references (0.4.0 contract, host-blocked today)**:
`.cursor-plugin/plugin.json` declares `ui.panels` (id `mesocosm-cloud-space`,
title `Cloud Space`, `location: sidebar`, `keepMounted: true`, state resource)
and `composerReferences` (id `cloud-space`, `trigger: "/"`, `insertPrefix:
"/cloud-space-"`, `maxReferences: 3`). The plugin side is complete:
`ui/app.js` enters panel mode on `hostContext.panel.id === "mesocosm-cloud-space"`,
paints from the state resource, reuses the card's overview/data/method/result
renderers, and resumes the last Space on remount.

What the installed host actually does — say it plainly:

| Surface | Plugin side (0.4.0) | Grok Build 3.35.11 |
| :--- | :--- | :--- |
| `Cloud Space` sidebar tab | declared + implemented, proven by `test/host/panel.mjs` (46 checks) | **not shown**: the loader ignores `ui`/`composerReferences`, there is no plugin panel slot |
| `/` group listing every Space | declared + implemented, same harness | **not shown**: the `/` menu has a fixed item set (skill/command/mode/subagent/action) and no dynamic provider |
| MCP App card | unchanged | **works**, inline on `cloud_space_inspect` / `cloud_space_invoke` |
| `/space` and `/cloud-space-<id>` injection | unchanged (plus the 0.4.0 binding fix) | **works** through the `beforeSubmitPrompt` hook |
| conversation-scoped default Space | implemented (`tools/call` → `params._meta.conversationId`) | **inactive**: the local `tools/call` carries no conversation id, so the default stays machine-level |

Do not read the declaration as "the panel exists on 3.35.11". It does not; the
host has to implement [docs/host-contract.md](plugins/mesocosm-cloud/docs/host-contract.md)
first, and the evidence for the gap is
[docs/host-capabilities-3.35.11.md](plugins/mesocosm-cloud/docs/host-capabilities-3.35.11.md).

**Skills**: `cloud-space-mcl-code-editor` (hosted MCL/MCS authoring),
`mesocosm-cloud` (day-to-day “look this up / record this” use), and `space`
(the `/space <name|slug|id>` reference). Installing the plugin installs all
three.

**`/space` reference (0.4.0)**: select the `space` skill from the `/` menu,
enter a Space name, slug or id, and send. A `beforeSubmitPrompt` hook
(`hooks/hooks.json`) reads the selector from the prompt, resolves the Space
through the account's existing Space list, reads its `SPACE.md` with the
existing file API and returns the same trusted context block the DSH plugin
appends. The block is capped at 8,192 characters, includes the etag and
“本会话引用的是 X”, and is deduped per conversation + Space + etag. The hook
also accepts the `/cloud-space-<id>` token the `/` menu inserts, and a prompt
with no reference now clears that conversation's binding (a deleted chip no
longer sends the next message to the Space). The default `space` for the six
`cloud_space_*` tools is conversation-scoped when the host passes
`params._meta.conversationId`; with no conversation id it stays the most recent
reference, then the panel's open Space, and an explicit `space` always wins.
The hook is `bin/launch hook` → `bin/hook.js`; the shared text lives in
`host/vendor/space-context.js`, byte-identical to the DSH plugin's module.
See [docs/space-reference.md](plugins/mesocosm-cloud/docs/space-reference.md).

**Card**: overview, recent records, method forms, write acknowledgement and
confirmation, error recovery, “Open in Mesocosm”. Behaviour is unchanged in
0.4.0 (54/54 card checks).

**Docs for the panel work**: the plan
[docs/space-panel-ui.md](plugins/mesocosm-cloud/docs/space-panel-ui.md), the
contract [docs/host-contract.md](plugins/mesocosm-cloud/docs/host-contract.md),
and the host evidence
[docs/host-capabilities-3.35.11.md](plugins/mesocosm-cloud/docs/host-capabilities-3.35.11.md).

## Repository layout

```
.cursor-plugin/marketplace.json   marketplace manifest (name "mesocosm")
plugins/mesocosm-cloud/           the plugin
  ├── .cursor-plugin/plugin.json  manifest (tools, panel, composer references)
  ├── .mcp.json
  ├── bin/launch                  stdio launcher (resolves Node itself)
  ├── bin/hook.js                 beforeSubmitPrompt hook for `/space`
  ├── hooks/hooks.json            plugin hook declaration
  ├── host/…                      MCP server, panel surfaces, credential store
  ├── ui/…                        the MCP App card and the panel mode
  ├── skills/…                    three skills
  └── docs/…                      install, architecture, verification, limits, panel contract
```

The marketplace manifest must point at a folder **inside** the repository
(`source: "./plugins/mesocosm-cloud"`). Grok Build rejects a repo-root plugin
(`source: "."`) with *External-source plugins are not supported by local
indexing yet*.

## Configuration

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `MESOCOSM_API_BASE` | `https://api.mesocosm.im/api/cloud/v1` | account + Space API (https or loopback only) |
| `MESOCOSM_WEB_ORIGIN` | `https://www.mesocosm.im` | origin used by “Open in Mesocosm” and the browser sign-in |
| `MESOCOSM_CLOUD_TIMEOUT` | `30000` | per-request timeout, ms |
| `MESOCOSM_CLOUD_STORE` | `auto` | `keychain` / `file` / `auto` |
| `MESOCOSM_CLOUD_HOME` | `~/.mesocosm-cloud` | credential + binding + panel-state directory |
| `MESOCOSM_NODE` | — | explicit Node interpreter for `bin/launch` |

## Why `bin/launch`

A Dock-launched Grok Build inherits the launchd `PATH`, which usually has no
Node, and the host **replaces** the child environment instead of extending it. So
`.mcp.json` starts `bin/launch`, which resolves a runtime itself:
`MESOCOSM_NODE` → `PATH` → Homebrew / pkg / nvm / volta / asdf → the host's own
Electron binary in Node mode.

## Verify locally

```sh
cd mesocosm/hosts/grok-cloud-plugin
npm test                 # 76 unit + protocol + end-to-end tool tests (fake cloud, real HTTP)
npm run test:card        # 54 checks: real document mounted in jsdom against the real server
npm run test:panel       # 46 checks: contract host (jsdom) mounts the panel; list/select/resume/signed-out
npm run test:loader      # 27 checks: Grok Build's own plugin loader reads this package
npm run check-vendor     # 13 files byte-identical to dsh-cloud
npm run verify           # test + card + panel + loader
```

What each result means, the host-version matrix and the evidence:
[docs/verification.md](plugins/mesocosm-cloud/docs/verification.md). Known
limits, including what 3.35.11 cannot mount:
[docs/limitations.md](plugins/mesocosm-cloud/docs/limitations.md).

## Troubleshooting

| Symptom | Fix |
| :--- | :--- |
| `Invalid URL format` in the dialog | paste the full `https://github.com/owner/repo` URL |
| Imported, but no plugin appears | the marketplace must host the plugin in a subdirectory (`source: "./plugins/…"`), not `"."` |
| Plugin not listed after install | folder must be `~/.cursor/plugins/local/mesocosm-cloud/`; restart Grok Build |
| `AUTH_REQUIRED` | in the card: Sign in to Mesocosm → Open the browser to sign in |
| `no Node.js runtime found` | install Node 20+, or set `MESOCOSM_NODE` |
| Text result, no card | that host build does not render MCP Apps; the text result is complete |
| No `Cloud Space` sidebar tab, no `/` Space group | expected on Grok Build 3.35.11: the host does not implement the panel/reference contract yet. Use the card, `/space` or `/cloud-space-<id>`; see [docs/host-contract.md](plugins/mesocosm-cloud/docs/host-contract.md) |
| `--doctor` reports 7 tools, the model sees 6 | intended: `cloud_space_panel` is the panel's tool, not a model tool |

## License

MIT. Third-party notices for the bundled MCP Apps SDK are in
[`plugins/mesocosm-cloud/ui/THIRD_PARTY_NOTICES.md`](plugins/mesocosm-cloud/ui/THIRD_PARTY_NOTICES.md).
