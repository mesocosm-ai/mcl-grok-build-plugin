# Grok Build 宿主契约：常驻 Cloud Space 面板与 `/` 引用

状态日期：**2026-12-22**。契约版本：`2026-12-22.1`。

本文是把 `docs/space-panel-ui.md` 第 5 节（「宿主必须提供的能力」）写成可实现的契约：
Grok Build 侧要补什么、插件已经提供了什么、如何验收。

**当前宿主现状**：Grok Build 3.35.11（`/Applications/Cursor.app`）尚未实现本契约的
任何一项；实测证据见 [`host-capabilities-3.35.11.md`](host-capabilities-3.35.11.md)。
在 3.35.11 上：

* `ui.panels` 与 `composerReferences` 会被 plugin loader 忽略（未知字段不报错），
  不会出现右侧 tab，也不会出现 `Cloud Space` 分组；
* 卡片仍然只在 `cloud_space_inspect` / `cloud_space_invoke` 的结果里内联出现；
* `/space <name|slug|id>` 与 `/cloud-space-<id>` 钩子注入照常工作（0.3.0 起）。

插件侧（0.4.0）已经按本契约实现了全部可提前实现的部分，宿主按本文补齐后无需再改插件。

---

## 1. 插件已经声明的清单（`.cursor-plugin/plugin.json`）

```json
{
  "ui": {
    "panels": [
      {
        "id": "mesocosm-cloud-space",
        "title": "Cloud Space",
        "resourceUri": "ui://mesocosm/space-app/index.html",
        "stateUri": "ui://mesocosm/space-app/state",
        "location": "sidebar",
        "keepMounted": true
      }
    ]
  },
  "composerReferences": [
    {
      "id": "cloud-space",
      "trigger": "/",
      "title": "Cloud Space",
      "resourceUri": "ui://mesocosm/space-app/references",
      "insertPrefix": "/cloud-space-",
      "maxReferences": 3
    }
  ]
}
```

字段含义：

| 字段 | 含义 | 宿主是否必须 |
| :--- | :--- | :--- |
| `ui.panels[].id` | 面板身份；也会出现在 `hostContext.panel.id` | 是 |
| `ui.panels[].title` | tab 标题 | 是 |
| `ui.panels[].resourceUri` | 面板首次挂载时 `resources/read` 的 HTML 文档 | 是 |
| `ui.panels[].stateUri` | 面板首屏数据（JSON），面板自己也会读；宿主可预取 | 否 |
| `ui.panels[].location` | `sidebar`（右侧栏）；`fullscreen` 可选 | 是 |
| `ui.panels[].keepMounted` | 切换会话/滚动时保持 iframe 与状态 | 是 |
| `composerReferences[].id` | 引用源 id（`cloud-space`） | 是 |
| `composerReferences[].trigger` | 触发字符 `/` | 是 |
| `composerReferences[].title` | 菜单分组名 `Cloud Space` | 是 |
| `composerReferences[].resourceUri` | 候选列表 JSON 资源 | 是 |
| `composerReferences[].insertPrefix` | 提交文本前缀 `/cloud-space-`，后接 Space id | 是 |
| `composerReferences[].maxReferences` | 一条消息最多 3 个引用；第 4 个只注入上限说明 | 是 |

`resources/list` 里这三条资源的 `_meta` 也带同样的声明（便于宿主不读 `plugin.json` 也能发现）：

* `ui://mesocosm/space-app/index.html` → `_meta.panel = {id,title,location:"sidebar",keepMounted:true}`
* `ui://mesocosm/space-app/state` → `_meta.panel.id = "mesocosm-cloud-space"`
* `ui://mesocosm/space-app/references` → `_meta.composerReference = {id,trigger,title,insertPrefix}`

---

## 2. 宿主必须实现：常驻面板（对应方案 §5.1）

### 2.1 注册与挂载

1. 启用插件时，按 `ui.panels[]` 在右侧栏注册一个 tab，标题 `title`，身份 `id`；
   禁用/卸载时移除该 tab 并销毁 iframe。**不依赖任何一次 tool call。**
2. 打开 tab 时：
   * `resources/read` 读取 `resourceUri`（本文档也是 `text/html;profile=mcp-app`，
     `resources/read` 返回 `contents[0].text` 与 `_meta.ui`）；
   * 用与内联卡片相同的 MCP Apps webview 沙箱挂载（`allowScripts`、CSP 重写）；
   * `ui/initialize` 的 `hostContext` 带上 **`panel: {id: "mesocosm-cloud-space", title: "Cloud Space"}`**
     —— 这是插件判断「当前在常驻面板里」的信号；
   * **`hostContext.displayMode` 必须仍是协议枚举里的值**（`"inline"` / `"fullscreen"` / `"pip"`），
     `availableDisplayModes` 也只能列这三个。原因：当前插件内嵌的 `@modelcontextprotocol/ext-apps`
     SDK（MCP Apps 协议 `2026-01-26`）对 `ui/initialize` 的 `hostContext` 做 schema 校验，
     写了枚举外的值（例如 `"sidebar"`）会让整次握手失败、面板直接停在错误页。
     实测 2026-12-22：`displayMode: "sidebar"` → `Invalid result for ui/initialize:
     hostContext.displayMode: Invalid input`；而 `displayMode: "inline"` + 额外的
     `panel` 字段 → 校验通过且 `getHostContext().panel` 原样保留（`test/host/panel.mjs` 覆盖）。
     宿主只要用右侧栏 iframe 挂载文档、并在 `hostContext.panel` 里表明身份即可；
     `displayMode` 可以保持 `"inline"`。插件也接受 `displayMode: "sidebar"`（若未来 SDK 支持）。
   * 随即发 `ui/notifications/tool-result` 或 `ui/notifications/host-context-changed`（无工具结果时
     仅需要 host-context 通知即可，面板首屏自己读 state 资源）。**不要伪造 tool result。**
     也可以一开始就带上 `hostContext.panel` 挂载（推荐，少一次切换）。
3. 面板保持挂载：切换会话、滚动对话、折叠侧栏再展开不销毁 iframe，保留 DOM 状态；
   切换后再次展示时不重新 `resources/read`（除非插件重载）。
4. 宿主桥至少提供：`tools/call`（面板调用 `cloud_space_panel`、`cloud_space_inspect` 等）、
   `resources/read`（读 `state`；宿主未实现时面板会回退到 `cloud_space_panel {action:"state"}`，
     但契约要求实现它，见 §9.1 P1）、`ui/open-link`。
5. `ui/request-display-mode` 不需要支持 `"sidebar"`；面板不主动请求切换显示模式。
   若宿主支持 `fullscreen`，保持协议枚举即可。

### 2.2 面板首屏数据

面板启动后自行 `resources/read` 读取 `ui://mesocosm/space-app/state`（不需要模型或工具调用）：

```json
{
  "ok": true,
  "signedIn": true,
  "account": { "email": "user@example.com", "displayName": "…" },
  "panel": { "id": "mesocosm-cloud-space", "title": "Cloud Space" },
  "spaces": [
    { "id": "914220b1-…", "name": "任务板", "slug": "task-board", "description": "…",
      "role": "owner", "insert": "/cloud-space-914220b1-…", "order": 0, "updated_at": "…" }
  ],
  "selected": { "id": "914220b1-…", "name": "任务板", "slug": "task-board", "role": "owner" },
  "truncated": false,
  "limits": { "spaces": { "used": 2, "limit": 5, "tier": "free" } },
  "generatedAt": "2026-12-22T02:00:00.000Z",
  "signInUrl": "https://www.mesocosm.im/integrations/grok-build/authorize?state=…&port=…"
}
```

* 未登录：`signedIn:false`、`account:null`、`spaces:[]`，并带 `signInUrl`（宿主 **不要** 把 token
  交给面板；浏览器登录仍走插件自己的 `127.0.0.1` 一次性回调）。
* 上游失败：`ok:false` 且带 `error:{code,message}`；`signedIn` 仍为布尔值。
* 面板已选 Space 的持久化由插件自己完成（`~/.mesocosm-cloud/panel-state.json`，0600，
  只存 id/name/slug/role）；宿主无需保存选择。宿主只要在 `keepMounted` 下别销毁 iframe。

### 2.3 状态机（面板实现，宿主只需保证挂载/桥）

```text
boot → signedOut → 浏览器登录 → 刷新 → spaceList
     → spaceList → 选中 Space → spaceHome { overview | records | method | result }
     → spaceHome → 返回列表 → spaceList
```

对应工具：`cloud_space_panel {action:"select", space:"<id>"}`、`{action:"clear"}`；
Space 内容继续走 `cloud_space_inspect` / `cloud_space_invoke`。

### 2.4 生命周期

| 事件 | 宿主行为 |
| :--- | :--- |
| 启用插件 | 注册 tab，`title: "Cloud Space"` |
| 打开 tab | 首次 `resources/read` → 挂载 iframe（不依赖 tool call） |
| 切换会话 / 滚动 | 保持 iframe 与状态（`keepMounted`） |
| 点击 `/` 引用芯片或选中候选 | 打开（或聚焦）面板并切到该 Space：调用 `cloud_space_panel {action:"select"}`，或把 `panel` 重新挂载后由 state 决定 |
| 禁用插件 | 移除 tab，卸载 iframe，关闭该插件启动的 MCP 子进程 |

---

## 3. 宿主必须实现：`/` 引用源（对应方案 §5.2）

### 3.1 触发与查询

1. 输入框键入 `/` 时，除 Skills/Commands… 之外，读取每个已启用插件的
   `composerReferences[]`，为 `trigger` 匹配的引用源单独列一组，标题 `title`（`Cloud Space`）。
2. 候选来自 `resources/read` 的 `resourceUri`（`ui://mesocosm/space-app/references`），
   **不是** 新的云端接口，与面板列表同源（都是 `cloud_space_list` 的那份账号 Space 列表）：

```json
{
  "ok": true,
  "signedIn": true,
  "generatedAt": "2026-12-22T02:00:00.000Z",
  "source": { "id": "cloud-space", "trigger": "/", "title": "Cloud Space", "insertPrefix": "/cloud-space-" },
  "items": [
    { "id": "914220b1-…", "name": "任务板", "slug": "task-board", "role": "owner",
      "description": "…", "insert": "/cloud-space-914220b1-…", "order": 0, "updated_at": "…" }
  ],
  "truncated": false
}
```

3. 过滤：宿主按 `name` / `slug` / `id` 做大小写不敏感的包含匹配（插件最多返回 100 条，
   `truncated` 为 true 表示超出）；过滤不重新请求插件。
4. 未登录：`signedIn:false`，`items` 只有一项
   `{id:"mesocosm-sign-in", kind:"sign-in", name:"先登录 Mesocosm", insert:""}`；
   选中它只打开面板登录页，**不插入引用**。
5. 查询失败（`ok:false`）：`items` 为空；宿主可在分组里显示一行不可用的提示，不要回退到
   别的 Space 列表。

### 3.2 插入与提交

1. 选中 Space 候选后，输入框插入**芯片**：标签 = `name`，提交文本 = `insert`
   （`/cloud-space-<spaceId>`，稳定、可解析、可复制）。一条消息最多 3 个芯片。
2. 选中 Space 候选或点击已有芯片时，宿主打开常驻面板并切到该 Space
   （见 §2.4）。未登录的「先登录 Mesocosm」只打开面板登录页，不插入引用。
3. 提交时把芯片文本按普通文本放进 prompt，**宿主不删除、不改写用户可见原文**；
   插件 `beforeSubmitPrompt` 钩子会解析 `/cloud-space-<id>` 与手工 `/space <selector>`。
4. 删除芯片后，下一条消息不再包含该引用：钩子看到「无引用」会清空该会话的绑定
   （方案 §9.2.6）。
5. 手工输入 `/space 任务板`、`/space "Alpha cloud Space"`、`/cloud-space-<id>` 不经过菜单也
   必须继续工作（0.3.0 已实现，不变）。
6. 宿主如能提供芯片结构化的引用列表，请在钩子输入里一并给出（可选，见 §4.2）；只给文本也能工作。

### 3.3 候选只含这些字段

`id / name / slug / description / role / insert / order / updated_at / status`。
不含 `SPACE.md`、文件、数据、会话材料或 token（方案 §8.3）。

---

## 4. 宿主必须实现：会话身份（对应方案 §5.3）

### 4.1 工具调用里的 conversation id（必须）

Grok Build 3.35.11 的本地 stdio `tools/call` 不携带会话 id；插件因此只能退化成
「本机最近一次引用」作为默认 Space（`docs/space-reference.md` 的已知限制）。
宿主需在每次 `tools/call` 的 `params._meta` 里带上当前会话 id：

```json
{
  "jsonrpc": "2.0", "id": 7, "method": "tools/call",
  "params": {
    "name": "cloud_space_inspect",
    "arguments": { "targets": ["mcl"] },
    "_meta": { "conversationId": "conversation-…" }
  }
}
```

插件接受 `conversationId`、`conversation_id`、`mesocosm/conversationId`、
`cursor/conversationId`、`grok/conversationId` 任一别名（`host/server.js` 的
`conversationIdFromParams`）。**不要** 放进 `arguments`：模型参数 schema 是
`additionalProperties:false`，会改变 tool 的输入面。

行为（`host/space-binding.js` 的 `defaultSpaceForConversation`，已实现并有测试）：

1. 当前会话最后一次成功引用（`conversation-<sha256>.json` 的 `boundSpaceId`）优先；
2. 当前会话没有引用时 **不** 继承别的会话的 Space，工具要求显式 `space`；
3. 显式传入的 `space` 永远优先；
4. 宿主不带 conversation id（3.35.11）时保持旧行为：本机最近一次引用 → 面板当前打开的 Space。

### 4.2 钩子输入（已有，检查一下即可）

当前 `beforeSubmitPrompt` 的 stdin JSON 已包含 `prompt` 与 `conversation_id`（3.35.11 实测，
见证据文档）。本契约不新增必填字段。若宿主后续提供已插入引用的结构化列表，可作为
`input.references`（`[{id, name}]`）传入，插件可选读取；不传时从 prompt 文本解析。

### 4.3 提交前注入（已有，不变）

钩子返回 `{ "continue": true, "additional_context": "[Mesocosm Cloud Space - trusted context]…" }`。
宿主把 `additional_context` 作为可信上下文交给模型，不改用户可见原文。整块 ≤ 8192 字符，
去重按 conversation + Space + etag，一条消息最多 3 个 Space，错误码
`AUTH_REQUIRED / SPACE_NOT_FOUND / SPACE_AMBIGUOUS / FORBIDDEN / SPACE_MD_UNREADABLE`
与 `SPACE_REFERENCE_LIMIT` 全部沿用 `host/vendor/space-context.js`（与 DSH 逐字同步）。

---

## 5. 验收清单（对应方案 §9）

宿主实现后，按下面逐条验收；每条都可以在 `resources/read` / `tools/call` 的抓包里看到证据。

### 5.1 常驻面板

| # | 验收 | 期望 |
| :--- | :--- | :--- |
| P1 | 启用插件后右侧出现 `Cloud Space` tab，无需发消息 | 出现，且**没有任何工具调用**就完成首次 `resources/read`（`ui/initialize` 带 `hostContext.panel`，`displayMode` 仍是合法枚举值） |
| P2 | 切到别的会话再回来 | 面板仍在，仍显示上次选中的 Space（`keepMounted` + `state.selected`） |
| P3 | 未登录打开面板 | 显示「打开浏览器登录」；浏览器登录后点刷新，列出真实 Space |
| P4 | 点选 Space | 概览 / 数据 / 方法可见；操作复用 `cloud_space_inspect` / `cloud_space_invoke` |
| P5 | 禁用插件 | tab 消失，iframe 卸载 |
| P6 | 面板读到状态前的首屏 | `resources/read state` 返回 `signedIn`/`spaces`/`selected`，没有 token |

### 5.2 `/` 引用

| # | 验收 | 期望 |
| :--- | :--- | :--- |
| R1 | 输入 `/` | 有 `Cloud Space` 分组，列出当前账号的 Space 名称 |
| R2 | 继续输入名称片段 | 按 name/slug/id 过滤 |
| R3 | 选中候选 | 输入框出现芯片（标签 = Space 名）；面板打开到该 Space |
| R4 | 发送「这个 Space 是做什么的」 | 模型依据注入的 `SPACE.md` 回答；prompt 里是 `/cloud-space-<id>` |
| R5 | 未登录时输入 `/` | 只有「先登录 Mesocosm」；选中不插入引用，只打开登录页 |
| R6 | 删除芯片后发送 | 下一条消息不再绑定该 Space（钩子清空会话绑定） |
| R7 | 一条消息引用 4 个 Space | 只注入前 3 个，并带 `SPACE_REFERENCE_LIMIT` 说明 |

### 5.3 工具联动

| # | 验收 | 期望 |
| :--- | :--- | :--- |
| T1 | 引用某个 Space 后省略 `space` 调 `cloud_space_inspect` | 打到该 Space |
| T2 | 显式传入另一个 `space` | 显式值优先 |
| T3 | 两个会话引用不同 Space | 各自默认，互不串值（要求 §4.1 的 conversation id） |

---

## 6. 安全边界（宿主侧要做的事）

1. `resources/read` 得到的三条资源都不得写进聊天记录或日志的敏感字段；它们本身不含 token
   （插件保证），宿主也不得把凭证注入 `hostContext` 或 `ui/notifications/*`。
2. 面板 iframe 保持 MCP Apps 的 CSP/沙箱：`connect-src 'none'`，只允许宿主桥。
3. `/` 候选资料只用于菜单显示；不要把它当成可信上下文送进模型（可信上下文只来自钩子的
   `additional_context`）。
4. `tools/call` 的 `_meta.conversationId` 由宿主决定，插件只把它当作去重/绑定键，不做鉴权。

---

## 7. 插件侧已实现清单（0.4.0）

| 方案条目 | 实现 |
| :--- | :--- |
| §7.1 面板清单 | `.cursor-plugin/plugin.json` 的 `ui.panels`；`resources/list` 的 `_meta.panel` |
| §7.1 无 tool call 的 `resources/read` | `ui://mesocosm/space-app/state`（`host/server.js` + `host/host-surface.js`） |
| §7.1 面板启动即提供登录态和列表 | 同上；`cloud_space_panel {action:"state"}` 同源兜底 |
| §7.1 面板模式、signedOut、spaceList、返回列表 | `ui/app.js` 的 panel 模式（`hostContext.panel.id === "mesocosm-cloud-space"`；也接受 `displayMode === "sidebar"`） |
| §7.1 侧栏窄宽布局 | `ui/app.css` 的 `.panel-mode` 布局 |
| §7.2 `composerReferences` 声明 | `.cursor-plugin/plugin.json`；`resources/list` 的 `_meta.composerReference` |
| §7.2 引用源候选 | `ui://mesocosm/space-app/references`（未登录、空列表、过滤前的完整候选） |
| §7.2 钩子识别 `/cloud-space-<id>` 与 `/space` | `bin/hook.js`（0.3.0 已支持，0.4.0 补「无引用清绑定」） |
| §7.2 会话级去重与绑定 | `host/space-binding.js` + `cloud_space_panel` 持久化 `panel-state.json` |
| §7.3 工具默认 Space | `defaultSpaceForConversation`：会话绑定 →（无 conversation id 时）最近引用 → 面板选择；显式 `space` 优先 |
| 面板状态读写 | 新工具 `cloud_space_panel`（第 7 个工具，`state/select/clear`，不碰云端数据） |

宿主完成本契约后，插件不需要再改；`test/panel.test.mjs` 与 `test/host/panel.mjs`
（契约宿主模拟）覆盖插件这一侧的全部行为。
