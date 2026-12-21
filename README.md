# Mesocosm Cloud Space — Grok Build plugin

Add hosted **Mesocosm Cloud Spaces** to Grok Build: six `cloud_space_*` tools
over a bundled stdio MCP server, an interactive **MCP App** Space card, and two
skills.

The repository is a **plugin marketplace** that hosts one plugin
(`plugins/mesocosm-cloud`), so Grok Build can index it from
*Add plugin source → From GitHub Repository*.

| | |
| :--- | :--- |
| Repository | `https://github.com/mesocosm-ai/mcl-grok-build-plugin` |
| Marketplace | `mesocosm` |
| Plugin | `mesocosm-cloud` |
| Version | `0.1.0` |
| Works with | Grok Build **3.35.11** and later |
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
~/.cursor/plugins/local/mesocosm-cloud/bin/launch --doctor  # config, 6 tools, leak check
```

Credentials go to the **macOS Keychain** (or a `0600` file where the Keychain is
unavailable). No token ever appears in a tool result, the card, the skills or the
logs.

## What ships

**Tools** (`tools/list`, in order):

```
cloud_space_list  cloud_space_inspect  cloud_space_create
cloud_space_write cloud_space_invoke   cloud_space_compile
```

`inspect` and `invoke` also carry `_meta.ui.resourceUri =
ui://mesocosm/space-app/index.html`; the other four stay text-only.

**Skills**: `cloud-space-mcl-code-editor` (hosted MCL/MCS authoring) and
`mesocosm-cloud` (day-to-day “look this up / record this” use). Installing the
plugin installs both.

**Card**: overview, recent records, method forms, write acknowledgement and
confirmation, error recovery, “Open in Mesocosm”.

## Repository layout

```
.cursor-plugin/marketplace.json   marketplace manifest (name "mesocosm")
plugins/mesocosm-cloud/           the plugin
  ├── .cursor-plugin/plugin.json
  ├── .mcp.json
  ├── bin/launch                  stdio launcher (resolves Node itself)
  ├── host/…                      MCP server + credential store
  ├── ui/…                        the MCP Apps card
  └── skills/…                    two skills
```

The marketplace manifest must point at a folder **inside** the repository
(`source: "./plugins/mesocosm-cloud"`). Grok Build rejects a repo-root plugin
(`source: "."`) with *External-source plugins are not supported by local
indexing yet*.

## Configuration

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `MESOCOSM_API_BASE` | `https://api.mesocosm.im/api/cloud/v1` | account + Space API (https or loopback only) |
| `MESOCOSM_WEB_ORIGIN` | `https://www.mesocosm.im` | origin used by “Open in Mesocosm” |
| `MESOCOSM_CLOUD_TIMEOUT` | `30000` | per-request timeout, ms |
| `MESOCOSM_CLOUD_STORE` | `auto` | `keychain` / `file` / `auto` |
| `MESOCOSM_CLOUD_HOME` | `~/.mesocosm-cloud` | credential directory |
| `MESOCOSM_NODE` | — | explicit Node interpreter for `bin/launch` |

## Why `bin/launch`

A Dock-launched Grok Build inherits the launchd `PATH`, which usually has no
Node, and the host **replaces** the child environment instead of extending it. So
`.mcp.json` starts `bin/launch`, which resolves a runtime itself:
`MESOCOSM_NODE` → `PATH` → Homebrew / pkg / nvm / volta / asdf → the host's own
Electron binary in Node mode.

## Troubleshooting

| Symptom | Fix |
| :--- | :--- |
| `Invalid URL format` in the dialog | paste the full `https://github.com/owner/repo` URL |
| Imported, but no plugin appears | the marketplace must host the plugin in a subdirectory (`source: "./plugins/…"`), not `"."` |
| Plugin not listed after install | folder must be `~/.cursor/plugins/local/mesocosm-cloud/`; restart Grok Build |
| `AUTH_REQUIRED` | in the card: Sign in to Mesocosm → Open the browser to sign in |
| `no Node.js runtime found` | install Node 20+, or set `MESOCOSM_NODE` |
| Text result, no card | that host build does not render MCP Apps; the text result is complete |

## License

MIT. Third-party notices for the bundled MCP Apps SDK are in
[`plugins/mesocosm-cloud/ui/THIRD_PARTY_NOTICES.md`](plugins/mesocosm-cloud/ui/THIRD_PARTY_NOTICES.md).
