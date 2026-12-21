# Mesocosm Cloud Space — Grok Build plugin

Sign in to a Mesocosm account once on this machine, then work with hosted
**Cloud Spaces** from Grok Build with the same six `cloud_space_*` tools the
DeepSeek Harness plugin registers — plus an interactive Space card rendered as
an **MCP App** in the Agents Window.

- **Tools**: `cloud_space_list`, `cloud_space_inspect`, `cloud_space_write`,
  `cloud_space_invoke`, `cloud_space_compile`, `cloud_space_create`.
  Semantics are the DSH plugin's (`host/vendor/` is a byte-identical copy — see
  [docs/architecture.md](docs/architecture.md#source-of-truth)).
- **Skills**: `cloud-space-mcl-code-editor` (hosted MCL/MCS authoring) and
  `mesocosm-cloud` (day-to-day “look this up / record this” usage). Installing
  the plugin installs both.
- **Space card**: `cloud_space_inspect` and `cloud_space_invoke` point at
  `ui://mesocosm/space-app/index.html`; the other four stay text-only.
- **Account**: stays in the macOS Keychain (or a `0600` file). Nothing is sent
  to the plugin's files, the card, the skills or the logs.

## 安装给客户

**方式一 · 在应用里从 GitHub 导入**（推荐）：

Grok Build → **Customize → Plugins → Add plugin source → From GitHub Repository**，
粘贴：

```text
mesocosm-ai/mcl-grok-build-plugin
```

仓库根既是插件，也是一份单插件市场清单（`.cursor-plugin/marketplace.json`，
`source: "."`），所以导入后直接能看到「Mesocosm Cloud Space」。
仓库地址：<https://github.com/mesocosm-ai/mcl-grok-build-plugin>

**方式二 · 一条命令**：

```sh
curl -fsSL https://www.mesocosm.im/downloads/grok-cloud-plugin/install.sh | sh
```

**方式三 · 直接复制到本地插件目录**：

```sh
git clone --depth 1 https://github.com/mesocosm-ai/mcl-grok-build-plugin /tmp/mcl-grok-build
mkdir -p ~/.cursor/plugins/local
cp -R /tmp/mcl-grok-build/plugins/mesocosm-cloud ~/.cursor/plugins/local/mesocosm-cloud
chmod +x ~/.cursor/plugins/local/mesocosm-cloud/bin/launch
```

> 「From Local Repository」要求所选目录本身是 git 仓库（宿主先用 `git ls-remote`
> 解析 HEAD），zip 解压出来的文件夹必然报 `does not appear to be a git repository`。

任一方式装完，登录一次：

```sh
# Sign-in is in the card: Sign in to Mesocosm -> Open the browser to sign in.
```

完整客户安装说明（三种方式、登录、排错、更新/回退）见
**[docs/customer-install.md](docs/customer-install.md)**。

为什么需要 `bin/launch`：Dock 启动的 app 继承 launchd 的 `PATH`，通常没有 Node，
而且 Grok Build 会**整体替换**子进程环境（不合并 `process.env`）。启动器按
`MESOCOSM_NODE` → `PATH` → 常见安装位置 → 宿主自带 Electron 的顺序找运行时，
所以同一份包在任何客户机器上都能起来。

## 开发者安装

```sh
node scripts/install-local.mjs                 # 装到 ~/.cursor/plugins/local/mesocosm-cloud
npm run pack                                   # 生成 dist/（tarball + latest.txt + SHA256SUMS + install.sh + marketplace/）
npm run pack:publish                           # 同时发布到 website/public/downloads/grok-cloud-plugin/
```

## Use

Ask in plain language:

- “List my Cloud Spaces.” → `cloud_space_list`
- “What does the task Space show right now?” → `cloud_space_inspect` (`render`
  returns plain text; the card shows the interactive view)
- “Record this in the board.” → `cloud_space_invoke` (with confirmation for
  writes)
- “Rename that heading and check it compiles.” → `cloud_space_write` `edit` with
  `expected_etag`, then read `verify.diagnostics`

`cloud_space_create` only runs when a new Space is explicitly requested.

## Verify locally

```sh
cd mesocosm/hosts/grok-cloud-plugin
npm test                 # 42 unit + protocol + end-to-end tool tests (fake cloud, real HTTP)
npm run test:card        # 55 checks: real document mounted in jsdom against the real server
npm run test:loader      # 16 checks: Grok Build's own plugin loader reads this package
npm run check-vendor     # fails if the copied Host modules/skill drift from dsh-cloud
```

What each result means, the host-version matrix and the evidence:
[docs/verification.md](docs/verification.md). Known limits:
[docs/limitations.md](docs/limitations.md).

## Layout

```
.cursor-plugin/plugin.json   Grok Build / Agent Plugins manifest
.mcp.json                    stdio server declaration (${CURSOR_PLUGIN_ROOT})
host/server.js               MCP server: initialize, tools, resources
host/config.js               defaults + env overrides (no secrets)
host/credentials.js          Keychain / 0600-file credential store
host/schema.js               DSH parameter descriptions → JSON Schema
host/ui-assets.js            the one whitelisted ui:// document
host/ui-envelope.js          UI-only projection added to two tool results
host/vendor/                 verbatim copy of the DSH plugin's Host modules
bin/mesocosm-cloud.js        login / status / logout / doctor / serve
skills/                      two bundled skills
ui/                          the card (adapted from the shared MCP Apps UI)
test/                        unit, protocol, loader and card-harness suites
docs/                        install, architecture, verification, limits
```
