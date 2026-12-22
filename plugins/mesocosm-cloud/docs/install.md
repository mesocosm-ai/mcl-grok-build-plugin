# Install, upgrade and remove

Verified against Grok Build **3.35.11** (`/Applications/Cursor.app`, bundle id
`com.todesktop.230313mzl4w4u92`). The manifest contract itself is read by the
application's plugin loader — see `test/host/loader.mjs`, which runs that loader
in-process instead of guessing at it.

> **给客户**：直接用 [customer-install.md](customer-install.md) 里的一条命令或
> `.tgz` 安装。本页余下部分是开发者视角的机制说明（加载器读什么、环境变量如何
> 传递、为什么需要 `bin/launch`）。

## 1. Plugin root

Grok Build loads user-local plugins from one directory:

```
~/.cursor/plugins/local/<folder>/
```

The folder name is the plugin's identity for user-local installs (kebab-case,
`[a-z0-9.-]`). This package keeps its manifest inside `.cursor-plugin/`, so
copying the directory is enough — there is no build step and no npm install:

```sh
node <repo>/mesocosm/hosts/grok-cloud-plugin/scripts/install-local.mjs
```

The script copies the shipped files (never `test/` or `scripts/`) and makes
`bin/launch` executable. It does **not** rewrite `.mcp.json`: the declared
command is the launcher, which resolves a Node runtime at start.

Two host facts make this necessary (both verified on 3.35.11):

1. A Dock/Finder-launched app inherits the launchd `PATH`
   (`/usr/bin:/bin:/usr/sbin:/sbin`), where a Homebrew/`~/.local` Node usually is
   not present — `"command": "node"` fails with `ENOENT`.
2. The host **replaces** the child environment instead of extending it. It
   spawns with `{...manifestEnv, NODE_DISABLE_COMPILE_CACHE: '1'}`; with no
   declared `env` the child gets no `PATH` and no `HOME` at all. That is why
   `.mcp.json` forwards `PATH` and `HOME` explicitly, and why the Keychain
   backend calls `/usr/bin/security` by absolute path.

`MESOCOSM_NODE` overrides the interpreter; `--dest <path>` installs elsewhere.

Manual equivalent (if you prefer to copy by hand, remember the PATH problem):

```sh
mkdir -p ~/.cursor/plugins/local
rm -rf ~/.cursor/plugins/local/mesocosm-cloud
cp -R <repo>/mesocosm/hosts/grok-cloud-plugin ~/.cursor/plugins/local/mesocosm-cloud
```

What the loader reads (all verified by `test/host/loader.mjs`):

| Item | Value |
| :--- | :--- |
| Manifest candidates | `.cursor-plugin/plugin.json`, `.claude-plugin/plugin.json`, `plugin.json` |
| Name grammar | kebab-case, from `name` (`mesocosm-cloud`) |
| Skills | `skills/<dir>/SKILL.md`; the frontmatter `name` wins over the folder name |
| MCP declaration | `.mcp.json` then `mcp.json` (or `mcpServers` in the manifest) |
| Root expansion | `${CURSOR_PLUGIN_ROOT}` (and `${CLAUDE_PLUGIN_ROOT}`) → the install path |
| Skill content size | each file ≤ 10 MiB |

`plugin.json` here points at both explicitly, so neither convention is guessed:

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
  "name": "mesocosm-cloud",
  "skills": "skills/",
  "mcpServers": ".mcp.json"
}
```

> The loader expands `${CURSOR_PLUGIN_ROOT}` in `command`, `args`, `env` and
> `cwd` *after* reading the config, so the stdio server path is always absolute
> in the running process. A manifest that hard-codes `~` or a relative path
> would not work: those strings are passed to the child process untouched.

0.4.0 also declares `ui.panels` (the resident `Cloud Space` panel) and
`composerReferences` (the `/` Cloud Space group) for a host that implements
[`docs/host-contract.md`](host-contract.md). Grok Build 3.35.11's loader does
**not** know those keys but strips unknown fields instead of rejecting the
manifest, so the plugin still loads normally; on 3.35.11 the panel and the `/`
group simply do not appear. The plugin side (resources, panel mode, panel tool)
is shipped and readable over MCP either way.

## 2. Enable it

Grok Build discovers plugins on start. After copying, either restart the app or
open **Customize → Plugins** and enable **Mesocosm Cloud Space**. The plugin
appears with the name, version, description and `icon.svg` from the manifest.

Once enabled, the first agent turn that needs a tool starts the server:

```sh
~/.cursor/plugins/local/mesocosm-cloud/bin/launch
```

(Grok Build runs exactly that: `command = ${CURSOR_PLUGIN_ROOT}/bin/launch`, with
`MESOCOSM_CLOUD_PLUGIN=grok-build`, `HOME` and `PATH` in `env`.) The process talks
newline-delimited JSON-RPC on stdio and exits when the host closes stdin, so no
daemon is left behind.

## 3. Sign in (one time)

The MCP server is a background process: it cannot show a login form. The
account is signed in by the bundled CLI, which writes the same credential store
the server reads:

```sh
node ~/.cursor/plugins/local/mesocosm-cloud/bin/mesocosm-cloud.js login
```

- Email + password (hidden input), or `--token` to paste an access token, or
  `--password -` to read the password from stdin (CI/scripted use).
- `register` and `reset` cover the emailed verification-code flows.
- On macOS the session goes to the login Keychain (`security add-generic-password`,
  password piped on stdin, never in `argv`); elsewhere it is
  `~/.mesocosm-cloud/records.json` with mode `0600`.
- `MESOCOSM_CLOUD_STORE=file|keychain|auto` overrides the backend,
  `MESOCOSM_CLOUD_HOME` moves the directory.

Then confirm from a terminal:

```sh
… bin/mesocosm-cloud.js status          # account + expiry
… bin/mesocosm-cloud.js status --spaces # ids, slugs, names, limits
… bin/mesocosm-cloud.js doctor          # tools, UI document size, leak check
```

`AUTH_REQUIRED` in a tool result means this step has not happened (or the
session was revoked); the card offers the same command.

## 4. Configuration (optional)

Set these in `.mcp.json` `env` (or the shell that starts Grok Build). All are
optional; defaults point at production.

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `MESOCOSM_API_BASE` | `https://api.mesocosm.im/api/cloud/v1` | account + Space API; https (or loopback) only |
| `MESOCOSM_WEB_ORIGIN` | `https://www.mesocosm.im` | origin used by “Open in Mesocosm” |
| `MESOCOSM_CLOUD_TIMEOUT` | `30000` | per-request timeout (1000–300000 ms) |
| `MESOCOSM_CLOUD_STORE` | `auto` | `keychain` / `file` / `auto` |
| `MESOCOSM_CLOUD_HOME` | `~/.mesocosm-cloud` | credential directory |

## 5. Manual MCP variant (no plugin)

The same server can be added by hand if a build does not load plugins. The
tools and the card work identically; only the skills are missing.

```json
{
  "mcpServers": {
    "mesocosm-cloud": {
      "command": "/absolute/path/to/grok-cloud-plugin/bin/launch",
      "args": [],
      "env": { "HOME": "${env:HOME}", "PATH": "${env:PATH}" }
    }
  }
}
```

Keep the launcher and the two forwarded variables: a hand-written
`"command": "node"` breaks on a GUI-launched app (no `PATH`) and loses `HOME`
(the Keychain lookup and `~/.mesocosm-cloud` both need it).

The remote `https://mcp.mesocosm.im/mcp` endpoint (`mcl_*` tools, OAuth) stays
a separate, generic Agent integration. This plugin does not merge or rename it.

## 6. Upgrade and rollback

- **Upgrade**: replace the folder, then restart Grok Build (the loader caches
  per process). `npm run check-vendor` proves the copied Host modules still
  match the DSH baseline you upgraded from.
- **Rollback**: keep the previous folder (e.g. `mesocosm-cloud-0.0.x`) and copy
  it back, or re-copy the older tarball/directory. No migration is involved:
  the plugin ships no database, no schema and no background service.
- **Remove**: delete `~/.cursor/plugins/local/mesocosm-cloud`, then
  `… bin/mesocosm-cloud.js logout` to revoke the session and clear the local
  record. Removing the folder without logging out leaves a valid session on the
  machine; revoke it from the Mesocosm account page or re-run `logout` from a
  copy of the CLI.

## 7. Troubleshooting

| Symptom | Cause / action |
| :--- | :--- |
| Plugin not listed | folder not under `~/.cursor/plugins/local/`, name not kebab-case, or the app was not restarted |
| Server never starts | `node` not on the app's `PATH`; use an absolute `command` in `.mcp.json` |
| `AUTH_REQUIRED` | run `login`; check `status` |
| `CREDENTIALS_UNAVAILABLE` / Keychain error | Keychain access denied for the host process; set `MESOCOSM_CLOUD_STORE=file` |
| `UPSTREAM_UNAVAILABLE` | API unreachable (network, VPN, proxy); the CLI prints the same code |
| Card shows text, no UI | host build without MCP Apps, or the tool result was truncated; the text result is complete |
| No `Cloud Space` sidebar tab / no `/` Space group | expected on 3.35.11: the loader ignores `ui.panels`/`composerReferences`, there is no panel slot and no dynamic `/` provider. Use the card, `/space <name>` or `/cloud-space-<id>`; the panel appears once a host implements [`docs/host-contract.md`](host-contract.md) |
| “Continue in chat” missing | this build does not advertise the `message` capability (see `docs/limitations.md`) |
| Spaces missing | sign in with the account that owns them; `status --spaces` lists what the token can see |
