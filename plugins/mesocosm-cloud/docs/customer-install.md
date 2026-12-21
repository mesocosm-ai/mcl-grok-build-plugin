# 安装（客户版）

本页面向**最终用户**：装好 Grok Build（原 Cursor 桌面端）、拿到 Mesocosm 账号、几分钟内用上云 Space。开发者看源码与测试见 [../README.md](../README.md)。

## 前置条件

| 项 | 要求 |
| :--- | :--- |
| 应用 | Grok Build **3.35.11 及以上**（`/Applications/Grok Build.app`，或仍名为 `Cursor.app` 的同版本包） |
| 账号 | 一个 Mesocosm 账号（邮箱 + 密码）。没有就先在官网注册 |
| 系统 | macOS。插件本身不需要你安装 Node —— 启动器会自己找运行时 |

## 方式一：在应用里从 GitHub 导入（推荐）

Grok Build → **Customize → Plugins → Add plugin source → From GitHub Repository**，
在对话框里粘贴仓库地址：

```text
mesocosm-ai/mcl-grok-build-plugin
```

也可以填 `https://github.com/mesocosm-ai/mcl-grok-build-plugin`。

- 仓库根既是插件，也是一份单插件市场清单（`.cursor-plugin/marketplace.json`，`source: "."`），
  所以导入后列表里直接出现「Mesocosm Cloud Space」。
- 升级：再次导入该仓库即可拉取最新提交；或直接 `git pull` 已克隆的目录。
- 本地导入要求同一份清单存在；指到子目录或别的仓库会报
  `No marketplace manifest found`。

## 方式二：一条命令

```sh
curl -fsSL https://www.mesocosm.im/downloads/grok-cloud-plugin/install.sh | sh
```

脚本会：

1. 读取 `latest.txt` 拿到当前版本，下载 `mesocosm-grok-cloud-plugin-<版本>.tgz`；
2. 解包到 `~/.cursor/plugins/local/mesocosm-cloud`（已有旧版会先备份成 `.bak.<时间戳>`）；
3. 打印登录命令，并询问是否现在就登录。

装完打开 Grok Build → **Customize → Plugins** → 启用 **Mesocosm Cloud Space**（或直接重启应用）。

## 方式三：下载压缩包手动安装

从 [下载页](https://www.mesocosm.im/downloads/grok-cloud-plugin/) 取最新 `.tgz`（`latest.txt` 里是版本号，`SHA256SUMS` 是校验值），然后：

```sh
# 校验（可选但建议）
shasum -a 256 -c SHA256SUMS

# 解包并放到插件目录
tar -xzf mesocosm-grok-cloud-plugin-0.1.0.tgz -C /tmp
mkdir -p ~/.cursor/plugins/local
rm -rf ~/.cursor/plugins/local/mesocosm-cloud
cp -R /tmp/package ~/.cursor/plugins/local/mesocosm-cloud
chmod +x ~/.cursor/plugins/local/mesocosm-cloud/bin/launch
```

## 方式四：本地市场包（离线）

下载市场包并解压：

```sh
curl -O https://www.mesocosm.im/downloads/grok-cloud-plugin/mesocosm-grok-marketplace-0.1.0.zip
unzip mesocosm-grok-marketplace-0.1.0.zip
```

然后：Grok Build → **Customize → Plugins → Add plugin source → From Local Repository** →
在文件对话框里选中解压出来的 `marketplace` 目录（对话框标题是 *Select a local plugin repo*）。

> 版本号以 `latest.txt` 为准；`dist/marketplace/` 是同一份内容的本地副本。

目录结构必须是：

```
marketplace/
├── .cursor-plugin/marketplace.json     # {"name":"mesocosm","plugins":[{"name":"mesocosm-cloud","source":"./plugins/mesocosm-cloud"}]}
└── plugins/mesocosm-cloud/…            # 插件本体（含 .cursor-plugin/plugin.json）
```

> 直接选插件本体目录（只有 `plugin.json`、没有 `marketplace.json`）会报
> `No marketplace manifest found`。这是宿主的要求：本地导入走的是「市场」入口，
> 只有 `~/.cursor/plugins/local/<名字>/` 这条路径才接受单个插件目录。

## 登录（只需一次）

MCP 服务在后台跑，没法弹登录框，所以账号由随包 CLI 在本机登录：

```sh
~/.cursor/plugins/local/mesocosm-cloud/bin/launch --login
```

输入邮箱和密码（密码不显示、不进 shell 历史）。凭据存进 **macOS 钥匙串**；
非 macOS 或钥匙串不可用时退回 `~/.mesocosm-cloud/records.json`（权限 `0600`）。

检查状态：

```sh
~/.cursor/plugins/local/mesocosm-cloud/bin/launch --status --spaces
~/.cursor/plugins/local/mesocosm-cloud/bin/launch --doctor
```

`--doctor` 会打印 API 地址、凭据后端、6 个工具名、卡片文档大小、是否泄漏 token、
当前账号，以及一次 `tools/list`。**没有任何一项要你填 token 或路径。**

## 开始使用

在 Grok Build 里直接说人话：

- 「列出我的云 Space」→ `cloud_space_list`
- 「任务板现在长什么样」→ `cloud_space_inspect`（卡片可交互；`render` 返回纯文本）
- 「把这条记到看板」→ `cloud_space_invoke`（写操作会先确认）
- 「改一下那个标题，然后检查能不能编译」→ `cloud_space_write` + `verify`

`cloud_space_create` 只在你明确说要新建 Space 时才会调用。

## 常见问题

| 现象 | 处理 |
| :--- | :--- |
| Customize 里看不到插件 | 确认目录是 `~/.cursor/plugins/local/mesocosm-cloud/`（小写、连字符），然后重启应用 |
| 工具报 `AUTH_REQUIRED` | 还没登录或会话失效：跑一次 `bin/launch --login` |
| 报 `no Node.js runtime found` | 装 Node 20+（[nodejs.org](https://nodejs.org)），或设 `MESOCOSM_NODE=/path/to/node`；启动器也会尝试 Homebrew、nvm、volta、asdf 的常见位置，最后兜底用 Grok Build 自带的 Electron |
| 报 `UPSTREAM_UNAVAILABLE` | 网络/VPN/代理问题，插件不会自动重试 |
| 卡片只有文字、没有界面 | 该版本宿主未启用 MCP Apps，文本结果仍然完整可用 |
| 想卸载 | 删掉 `~/.cursor/plugins/local/mesocosm-cloud`，再跑一次 `logout` 撤销会话 |

## 更新

```sh
curl -fsSL https://www.mesocosm.im/downloads/grok-cloud-plugin/install.sh | sh
```

重跑即覆盖安装（旧版自动备份），然后重启 Grok Build。回退：把备份目录改回 `mesocosm-cloud`。

---

维护者：打包与发布用 `npm run pack` / `npm run pack:publish`，详见 [verification.md](verification.md)。
