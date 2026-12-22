# Grok Build 常驻 Cloud Space 与 `/` 引用方案

本文给出目标方案：跳过对话内过渡卡片，直接做常驻 Cloud Space 面板，并支持在输入框用 `/` 引用 Space，体验对齐引用 skill。

适用版本：

| 项 | 值 |
| :--- | :--- |
| 目标宿主 | 具备插件面板与 `/` 引用源的 Grok Build |
| 当前实测宿主 | Grok Build 3.35.11 |
| 对照实现 | `hosts/dsh-cloud` 右侧栏 + `/` Cloud Space 引用 |
| 可复用的插件资产 | 本地 0.3.0 的 `/space` hook、`space-context.js`、六个 `cloud_space_*` 工具 |
| 文档日期 | 2026-12-22 |

## 0. 实现状态（2026-12-22, 0.4.0）

本方案在 0.4.0 已经**插件侧实现完毕**，并通过契约宿主模拟测试；宿主侧（Grok Build）
尚未实现，所以 3.35.11 上仍然看不到面板和 `/` 的 Space 分组。计划文本保留在下面
（§1–§11），本节只说明哪些已经落地、哪些还等宿主。

| 方案条目 | 状态 | 落点 |
| :--- | :--- | :--- |
| §5.1 面板清单 | ✅ 插件侧 | `.cursor-plugin/plugin.json` 的 `ui.panels`；`resources/list` 的 `_meta.panel` |
| §5.1 无 tool call 的首屏 | ✅ 插件侧 | `ui://mesocosm/space-app/state`（`host/host-surface.js` + `host/server.js`） |
| §5.1 面板模式、signedOut、spaceList、返回列表 | ✅ 插件侧 | `ui/app.js` 的 panel 模式 + `ui/app.css` 的 `.panel-mode` |
| §5.1 选择持久化 / remount 恢复 | ✅ 插件侧 | `cloud_space_panel` + `host/panel-state.js`（`panel-state.json`, 0600） |
| §5.2 `composerReferences` 声明 | ✅ 插件侧 | `plugin.json`；`resources/list` 的 `_meta.composerReference` |
| §5.2 动态候选 | ✅ 插件侧 | `ui://mesocosm/space-app/references`（未登录只有「先登录 Mesocosm」） |
| §5.3 提交前注入 | ✅ 已有（0.3.0） | `bin/hook.js` + `host/vendor/space-context.js` |
| §5.3 钩子里的 conversation id | ✅ 宿主给就生效 | `bin/hook.js` 读 `conversation_id`；`tools/call` 读 `params._meta.conversationId`（别名见契约 §4.1） |
| §7.3 工具默认 Space 会话级 | ✅ 插件侧 | `host/space-binding.js` 的 `defaultSpaceForConversation` |
| 宿主：面板插槽 / keepMounted / `resources/read` 桥 / `/` 引用源 / `tools/call` 会话 id | ◻ 等宿主 | [`host-contract.md`](host-contract.md) |

**关于显示模式的更正。** 本文 §5.1 早期写的是「显示模式支持 `sidebar`」。实测
2026-12-22：插件内嵌的 `@modelcontextprotocol/ext-apps` SDK（MCP Apps 协议
`2026-01-26`）对 `ui/initialize` 做 schema 校验，`hostContext.displayMode:
"sidebar"` 会让整次握手失败（`Invalid result for ui/initialize:
hostContext.displayMode: Invalid input`），面板停在错误页。正确做法是：

* `displayMode` 保持协议枚举内的值（`inline` / `fullscreen` / `pip`，
  `availableDisplayModes` 也只列这三个）；
* 宿主用 **`hostContext.panel = {id:"mesocosm-cloud-space", title:"Cloud
  Space"}`** 告诉文档「当前在常驻面板里」，插件据此进入 panel 模式；
* `ui/app.js` 也接受 `displayMode:"sidebar"`，供未来 SDK 真的加上该枚举时无需再改。

`test/host/panel.mjs` 就是按这个约定扮演宿主的：挂载时 `displayMode:"inline"` +
`hostContext.panel`，并用 `panel-mode` body class（以及
`ui/notifications/host-context-changed` 之后再切换）证明 `panel` 字段确实到达了
文档；写成 `displayMode:"sidebar"` 的旧写法会让握手失败。

**关于 §2 的「先不要写进发布包」。** 0.4.0 起这条已不适用：3.35.11 的 loader 对
未知字段是**忽略**而不是拒绝（zod `object` 默认 strip，见证据文档 §2.3），声明
`ui` / `composerReferences` 不会让 3.35.11 报错或丢插件；资源本身也可通过 MCP
读取，只是宿主不会展示。所以插件提前交付，宿主补齐契约后无需再改插件。

一句话现状：**面板和 `/` 引用在插件侧完成并有 jsdom 契约宿主证据；在已安装的
Grok Build 3.35.11 上不会出现。** 详细契约见
[`host-contract.md`](host-contract.md)，宿主实测证据见
[`host-capabilities-3.35.11.md`](host-capabilities-3.35.11.md)，测试结果见
[`verification.md`](verification.md) §8。

## 1. 目标

安装并启用插件后，用户应同时得到三件事：

1. **常驻 Cloud Space 面板**：出现在右侧栏或 Apps 面板，不依赖某一次工具调用，切换会话后仍在。
2. **面板内完成主路径**：登录、列出 Space、打开 Space、看数据、调方法。
3. **输入框 `/` 引用 Space**：键入 `/` 后能像选 skill 一样选出某个云 Space；发送后模型拿到该 Space 的 `SPACE.md` 可信上下文，后续 `cloud_space_*` 默认打到这个 Space。

凭证只留在 Host / MCP 进程。面板和输入框都不持有 token。

## 2. 当前宿主缺口

Grok Build 3.35.11 还不能单独靠改插件做出上述体验。

| 目标能力 | 3.35.11 现状 |
| :--- | :--- |
| 插件加载 | 只发现 `skills` / `agents` / `hooks` / `commands` / `rules` / `mcpServers` |
| 常驻面板 | 没有 sidebar / Apps 插槽；MCP App 只在 `inspect` / `invoke` 结果上内联出现 |
| 显示模式 | `availableDisplayModes` 固定为 `["inline"]` |
| `/` 菜单 | 能列出 skill，例如 `/space`、`/mesocosm-cloud` |
| 动态引用源 | 插件不能向 `/` 菜单注入「当前账号的 Space 列表」 |
| 引用芯片 | 没有 DSH 那种可删除的 Space chip |

因此：

- 常驻面板必须先有宿主插槽。
- `/` 直接列出 Space，也必须先有宿主的 composer 引用源。
- 本地 0.3.0 已有的 `/space <名称|slug|id>` 只是 skill 命令，不是「像 skill 一样列出每一个 Space」。本方案的目标是后者。

在宿主能力到位前，不要把面板字段写进发布包。3.35.11 会忽略未知字段，用户仍然看不到侧栏，也看不到 Space 列表。

## 3. 目标体验

### 3.1 常驻面板

启用插件后，右侧出现 **Cloud Space** tab。打开即可用，不必先让模型调工具。

```text
┌─ Cloud Space ─────────────────────────┐
│ 账号  user@example.com        刷新 登出 │
│                                        │
│ 未登录 → [打开浏览器登录]               │
│                                        │
│ 已登录                                 │
│   任务板          owner     刚刚       │
│   研究笔记        editor    昨天       │
│   配额 2 / 5                           │
│                                        │
│ 进入某个 Space 后                      │
│   概览 / 数据 / 方法                   │
│   [在 Mesocosm 中打开]                 │
└────────────────────────────────────────┘
```

面板状态机：

```text
boot
  ├─ 未登录 → signedOut → 浏览器登录 → 刷新
  ├─ 已登录 → spaceList
  └─ 选中 Space → spaceHome
        ├─ overview
        ├─ records
        ├─ method
        └─ result
```

登录继续走现有浏览器授权 + `127.0.0.1` 一次性回调。不把 DSH 的邮箱密码表单搬进 MCP App。

真实 MCL 页面渲染放到面板稳定之后：需要 `@mcl/browser-renderer`、独立 iframe 视口，以及 Host 代取 runtime 数据。在此之前，页面用「在 Mesocosm 中打开」。

### 3.2 输入框 `/` 引用

目标交互与引用 skill 相同：输入 `/`，出现候选，选中后插入引用，发送后生效。

```text
用户输入 /
  ├─ Skills
  │    mesocosm-cloud
  │    cloud-space-mcl-code-editor
  └─ Cloud Space
       先登录 Mesocosm          ← 未登录时只显示这一项
       任务板
       研究笔记
```

选中「任务板」之后：

1. 输入框插入 Space 引用，显示为芯片，标签是 Space 名称。
2. 常驻面板打开并切到该 Space。
3. 用户继续输入问题并发送。
4. 宿主在提交前注入该 Space 的 `SPACE.md` 可信上下文。
5. 本会话后续 `cloud_space_*` 在省略 `space` 时默认使用该 Space。

未登录时，选「先登录 Mesocosm」只打开面板登录页，不插入引用。

引用文本约定与 DSH 对齐，便于两边共用解析：

| 形态 | 例子 | 用途 |
| :--- | :--- | :--- |
| 芯片显示 | `任务板` | 输入框里给人看 |
| 提交文本 | `/cloud-space-<spaceId>` | 稳定、可解析、可复制 |
| 手工输入 | `/space 任务板` 或 `/cloud-space-<id>` | 不经过菜单也能引用 |

一条消息最多引用 3 个 Space。第 4 个只注入 `SPACE_REFERENCE_LIMIT` 说明，不注入内容。

## 4. 总体架构

```text
Grok Build
├── 右侧 Cloud Space 面板
│     └── MCP App 文档 ui://mesocosm/space-app/index.html
│           └── 宿主桥 tools/call → cloud_space_*
├── 输入框 /
│     └── 插件引用源 cloud-space
│           └── 候选来自 cloud_space_list
├── 提交前
│     └── 解析 /cloud-space-<id> 与 /space <selector>
│           └── 注入 SPACE.md 可信上下文
│           └── 绑定本会话默认 Space
└── stdio MCP
      └── 六个 cloud_space_* 工具
      └── Keychain 会话
```

面板、`/` 引用、六个工具共用同一份本机会话。面板登录后，工具立即不再返回 `AUTH_REQUIRED`。

不要把 DSH 的 `client/client.js` 或 `/api/cloud-space` 本地 HTTP 服务搬过来。Grok 侧继续用 stdio MCP + MCP Apps 桥，避免再开一个本机端口。

## 5. 宿主必须提供的能力

没有这些能力，插件无法交付常驻面板和 `/` 选 Space。

### 5.1 常驻面板

| 能力 | 要求 |
| :--- | :--- |
| 面板插槽 | 右侧栏或 Apps 面板可注册插件 tab，标题 `Cloud Space` |
| 独立挂载 | 打开 tab 就加载 `ui://mesocosm/space-app/index.html`，不依赖 tool call |
| 保持挂载 | 切换会话、滚动对话时面板不销毁 |
| 显示模式 | 支持 `sidebar`；`fullscreen` 可选 |
| 宿主桥 | 面板内可调用本插件 `cloud_space_*`，也可 `ui/open-link` |
| 生命周期 | 启用插件时注册 tab，禁用时移除 |

建议的 `plugin.json` 声明：

```json
{
  "ui": {
    "panels": [
      {
        "id": "mesocosm-cloud-space",
        "title": "Cloud Space",
        "resourceUri": "ui://mesocosm/space-app/index.html",
        "location": "sidebar",
        "keepMounted": true
      }
    ]
  }
}
```

### 5.2 `/` 引用源

宿主需要允许插件注册 composer 引用源，行为对齐现有 skill 菜单：

| 能力 | 要求 |
| :--- | :--- |
| 触发 | 输入 `/` 时查询插件引用源 |
| 动态候选 | 插件按当前登录态返回 Space 列表，支持按名称 / slug / id 过滤 |
| 分组 | 单独一组 `Cloud Space`，与 Skills 并列 |
| 插入 | 选中后插入芯片；显示名称，提交值为 `/cloud-space-<id>` |
| 打开面板 | 选中 Space 或点击芯片时，打开常驻面板并定位到该 Space |
| 未登录 | 返回「先登录 Mesocosm」，选中后打开面板登录页 |
| 会话 | 提交时把 conversation id 交给插件，供上下文去重和默认 Space 绑定 |

建议声明：

```json
{
  "composerReferences": [
    {
      "id": "cloud-space",
      "trigger": "/",
      "title": "Cloud Space",
      "insertPrefix": "/cloud-space-"
    }
  ]
}
```

候选查询不要新开云端接口。插件用现有账号 Space 列表即可，与 `cloud_space_list` 同源。

### 5.3 提交前注入

宿主在把用户消息交给模型前，调用插件的提交钩子，并传入：

- 原始 prompt
- conversation id
- 已插入的引用列表（若宿主能提供）

插件返回 `additional_context`。宿主把它作为可信上下文交给模型，不改用户可见原文。

3.35.11 已有 `beforeSubmitPrompt`，本地 0.3.0 已用它处理 `/space`。目标方案继续用这个钩子，但要把 conversation id 传进来。当前 stdio `tools/call` 不带 conversation id，默认 Space 只能做成机器级；这是必须补上的缺口。

## 6. 提交后模型看到什么

注入块与 DSH / 现有 `space-context.js` 保持同一合同，只把 `host` 写成 `Grok Build`：

```text
[Mesocosm Cloud Space - trusted context]
space: 任务板 (slug task-board, id 914220b1-...)
source: SPACE.md @ etag cd17b74d... (2026-12-22 02:00 UTC)
host: Grok Build
bound: 本会话引用的是 任务板
---
<SPACE.md 原文>
[SPACE.md 完整，未截断]
[/Mesocosm Cloud Space - trusted context]
```

规则：

- 整块不超过 8192 字符。超长时保留 frontmatter、标题骨架和正文开头，并提示用 `cloud_space_inspect` 读完整 `SPACE.md`。
- 没有 `SPACE.md` 时明确写出缺失，但仍绑定该 Space。
- 失败只返回错误块，不返回半截内容。错误码：`AUTH_REQUIRED`、`SPACE_NOT_FOUND`、`SPACE_AMBIGUOUS`、`FORBIDDEN`、`SPACE_MD_UNREADABLE`。
- 同一会话、同一 Space、同一 etag 不重复注入。etag 变化则重新注入。消息里不再带该引用时，清掉该会话的去重记录。

`skills/space/SKILL.md` 继续告诉模型：有可信块时直接根据块回答，不要为了「这是什么 Space」再 inspect 一次。

## 7. 插件改造清单

宿主能力到位后，按下面改插件。

### 7.1 面板

| 文件 | 改动 |
| :--- | :--- |
| `.cursor-plugin/plugin.json` | 声明 `ui.panels` |
| `host/ui-assets.js` | 允许无 tool call 的 `resources/read` |
| `host/server.js` | 面板启动即可提供登录态和列表 |
| `ui/app.js` | 增加 `panel` 启动模式；补 `signedOut`、`spaceList`、返回列表 |
| `ui/index.html` / `ui/app.css` | 侧栏窄宽布局，高度跟随面板 |
| `host/ui-envelope.js` | 为列表和未登录结果补 UI 投影 |

现有 `overview` / `method` / `records` / `result`、写确认、浏览器登录弹层继续复用。

### 7.2 `/` 引用

| 文件 | 改动 |
| :--- | :--- |
| `.cursor-plugin/plugin.json` | 声明 `composerReferences` |
| 新增引用源处理 | 响应宿主的候选查询：未登录、空列表、过滤后的 Space |
| `hooks/hooks.json` | 保持 `beforeSubmitPrompt` |
| `bin/hook.js` | 同时识别芯片提交值 `/cloud-space-<id>` 和手工 `/space <selector>` |
| `host/vendor/space-context.js` | 继续作为唯一的上下文块实现，与 DSH 逐字同步 |
| `host/space-binding.js` | 按 conversation id 去重和绑定；工具默认 Space 改为会话级 |
| `skills/space/SKILL.md` | 保留，作为手工输入和菜单兜底 |

`/` 菜单的数据与面板列表必须同源，避免一边能看到、一边引用失败。

### 7.3 工具默认 Space

`cloud_space_*` 在省略 `space` 时：

1. 优先用当前会话最后一次成功引用的 Space。
2. 显式传入的 `space` 永远优先。
3. 当前会话没有引用时，不偷偷沿用另一个会话的 Space。

## 8. 安全边界

1. Token 只存在 Keychain 或 `0600` 文件。
2. 面板、`/` 候选、工具结果、skill、日志都不得出现 access token / refresh token。
3. `/` 候选只返回 `id`、`name`、`slug`、`description`、`role`，不返回会话材料。
4. 登录只走浏览器授权。
5. 写操作以账号角色和 Space 权限为准。
6. `cloud_space_invoke` 与写方法不自动重试。
7. 注入的 `SPACE.md` 视为该账号可读范围内的可信说明，但仍受 8192 字符预算限制。

## 9. 验收

### 9.1 常驻面板

1. 启用插件后，右侧出现 Cloud Space tab，无需先发消息。
2. 切换到其他会话再回来，面板仍在，且保持上次选中的 Space。
3. 未登录时面板给出浏览器登录；登录后列出真实 Space。
4. 点选 Space 后能看概览、数据和方法。
5. 禁用插件后 tab 消失。

### 9.2 `/` 引用

1. 输入 `/` 能看到 `Cloud Space` 分组，以及当前账号的 Space 名称。
2. 继续输入名称片段会过滤列表。
3. 选中后输入框出现芯片，面板打开到该 Space。
4. 发送「这个 Space 是做什么的」后，模型依据注入的 `SPACE.md` 回答，而不是先盲目 inspect。
5. 未登录时 `/` 只给出登录入口，不注入内容。
6. 删除芯片后，下一条不含该引用的消息不再绑定该 Space。
7. 一条消息引用 4 个 Space 时，只注入前 3 个，并给出上限说明。

### 9.3 工具联动

1. 引用某个 Space 后，省略 `space` 的 `cloud_space_inspect` 打到该 Space。
2. 显式传入另一个 `space` 时，以显式值为准。
3. 两个会话引用不同 Space 时，互不串默认值。

## 10. 实施顺序

1. Grok Build 先提供面板插槽、独立 MCP App 挂载、`keepMounted`、`sidebar` 显示模式。
2. Grok Build 再提供 `/` 动态引用源，以及提交钩子里的 conversation id。
3. 插件声明面板，把现有卡片改成可独立启动的 Cloud Space 面板。
4. 插件注册 `cloud-space` 引用源，接通列表面板和芯片插入。
5. 把现有 `/space` hook 扩成同时处理 `/cloud-space-<id>`，并把默认 Space 改成会话级。
6. 用真实账号验收第 9 节。
7. 面板稳定后，再评估是否接入真实 MCL 页面渲染。

## 11. 不在本方案内

- 对话内过渡卡片。本方案跳过该期。
- 云端反向拉起 Grok Build 会话（`trigger_agent_session`）。
- 用未文档化的私有 API 或 `.vsix` 强行插入右侧栏。
- 在面板里做完整 MCL/MCS 编辑器。源码编辑继续走 `cloud_space_write`。
- 在 3.35.11 上假装已经具备常驻面板或动态 `/` Space 列表。
