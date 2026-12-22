# Grok Build 3.35.11 宿主插件能力报告（证据版）

本文回答一个问题：**已安装的 Grok Build 3.35.11 对第三方插件（Claude Code 风格 `.cursor-plugin/plugin.json` 插件）究竟支持什么**。全部结论来自对已安装 bundle 的静态读取，未修改 `/Applications` 下任何文件、未启动应用。

## 0. 取证范围与方法

| 项 | 值 |
| :--- | :--- |
| 应用 | `/Applications/Cursor.app`（Grok Build），`CFBundleShortVersionString = 3.35.11` |
| 插件加载器 | `/Applications/Cursor.app/Contents/Resources/app/molten/dist/engine/plugins-loader.cjs`（556,615 bytes，141 行，单行压缩） |
| 插件 MCP 宿主 | `…/molten/dist/engine/plugin-mcp-host.cjs`（662,717 bytes） |
| MCP SDK 运行时 | `…/molten/dist/engine/mcp-sdk-runtime.cjs`（383,273 bytes） |
| Apps gate / board / 本地市场 | `…/molten/dist/engine/apps-gate-loader.cjs`、`board-loader.cjs`、`local-marketplace.cjs` |
| Workbench（MCP Apps 宿主、hook 执行、`/` 菜单） | `/Applications/Cursor.app/Contents/Resources/app/out/vs/workbench/workbench.glass.main.js`（40,302,791 bytes）、`workbench.desktop.main.js`（33,284,960 bytes） |
| Renderer（右侧栏面板、UI） | `…/molten/dist/renderer/assets/*.js`（981 个 chunk，38 MB） |

方法：`grep -a -o -b -F` 定位 + Python 按字节切片读取上下文。文中 `@字节 N` 是对**上述已安装文件**做字节偏移（`grep -b` 语义）得到的位置，用于复核；压缩文件里同一符号可能只有一处定义，偏移通常唯一。

约定：

- **已证实**＝代码里能指出构造/消费点。
- **未证实**＝读不到证据、或只有间接迹象；不做推测性断言。
- 「宿主承诺」与「宿主碰巧实现了」严格区分：`hostCapabilities` 里没广告的方法即使有实现，也不算支持。

---

## 1. 结论摘要

| 能力 | 3.35.11 支持? | 证据 |
| :--- | :--- | :--- |
| 清单读取 `skills` / `commands` / `agents` / `rules` / `hooks` / `mcpServers` | **是** | `plugins-loader.cjs` schema `LN` @字节 182396；消费点 `Dw` @468657；发现函数 @459300–460000 |
| 清单 metadata：`name`、`displayName`、`description`、`version`、`author`、`logo`、`variables`、`capabilities` | **是**（其中 `keywords` 只进 marketplace 条目，运行时路径不读） | `Dw` @468657（`l.displayName`/`l.description`/`l.author?.name`/`Lz({installPath,logo})`/`Lw(l)`） |
| `capabilities` 字段 | **是，但枚举只有 `"canvas"`**；非法值会让整个 manifest 失效 | `fN=br(["canvas"])`、`Cd=De(fN)` @172623 |
| 清单字段 `ui` / `panels` / `composerReferences` / `apps` / `displayModes` | **否**（加载器里 0 次出现；写了也会被静默丢弃） | `plugins-loader.cjs` 全文计数：`panels`=0、`composerReferences`=0、`displayModes`=0、`"ui"`=0、`webview`=0 |
| 未知字段被拒绝? | **否，被忽略**（zod `object` 默认 strip，无 `.strict()`） | `function ct(e,t){…type:"object",shape:e??{}…}` @166783；`LN=ct({…})` @182396 |
| 插件注册右侧栏 tab / Apps 面板条目 / 独立 webview view | **否** | manifest 无此类字段；loader 只返回 6 类组件；唯一 MCP-App UI 是 transcript 内联卡片（§2） |
| 不依赖工具调用、常驻渲染 MCP App 资源 | **否** | 挂载条件要求工具 `_meta.ui.resourceUri` 且该工具被调用（`o0o`/`listing`，§2.3） |
| MCP Apps `displayMode` 非 `inline`（fullscreen / pip） | **否** | `availableDisplayModes:["inline"]` 硬编码；`ui/request-display-mode` 恒答 `{displayMode:"inline"}`（§2.4） |
| `/` 菜单出现插件提供的 skill / command | **是**（Skills / Commands 分组，带 `pluginAttribution`） | `composerSlashMenuUtils.ts` @7,024,400 起；skill 构造器 `type:"skill"` @8,727,834 |
| `/` 菜单运行时动态候选（注入账号下的 Space 列表 / MCP prompt 等） | **否**（未找到任何注册点） | item 类型集合固定 `["skill","command","mode","subagent","action"]`（§3.2） |
| `beforeSubmitPrompt` hook stdin 携带 `conversation_id`、`prompt`、`workspace_roots`、`transcript_path` | **是** | 调用点 @9,796,009；payload 组装 @32,529,736（§4.1） |
| 本地 stdio MCP `tools/call` 携带 conversation / session id | **否** | `plugin-mcp-host.cjs` `sendToolCall`/`runMetaOf` @584829/@584203（§4.2） |
| MCP Apps `hostCapabilities` / `hostContext`（§5） | **是**（`openLinks`/`serverTools`/`serverResources`/`logging`/`sandbox`；`displayMode:"inline"`；`theme`/`locale`/`timeZone`/`containerDimensions`） | `ui/initialize` 响应 @18,093,872 |
| `ui/message`、`ui/open-link`、`ui/update-model-context` | **实现了，但未在 `hostCapabilities` 广告**；属未承诺接口 | `handleMessage` switch @18,095,948 |

---

## 2. 问题 1：插件清单——加载器实际读哪些字段

### 2.1 清单文件发现顺序

`plugins-loader.cjs` @字节 177905：

```js
var Ni=10*1024*1024,qy=/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/,
    yo=[".cursor-plugin/plugin.json",".claude-plugin/plugin.json","plugin.json"],
    Xy=[".cursor-plugin",".claude-plugin"],
    On=[".cursor-plugin/marketplace.json",".claude-plugin/marketplace.json"]
```

- 单插件清单候选路径：`.cursor-plugin/plugin.json` → `.claude-plugin/plugin.json` → `plugin.json`。`Dw` @468657 按顺序逐个尝试（`for(let o of yo)`），采用第一个解析成功且**带组件或元数据**的清单；无内容的分支只做 `fields` 合并。另一处 `Uw(e)` @469976 则直接返回第一个解析成功的 `o.data`。
- 市场清单：`.cursor-plugin/marketplace.json` / `.claude-plugin/marketplace.json`。
- 清单体积上限 `Ni = 10 MiB`（`So` @187933 第一条判断）。
- 插件名必须是 kebab-case：`qy = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/`。

### 2.2 单插件 manifest 的解析 schema（逐字段）

`plugins-loader.cjs` @字节 182396（`So()` 使用的 zod schema `LN`）：

```js
LN=ct({name:z().min(1).regex(qy,"Name must be kebab-case (lowercase alphanumeric with hyphens and periods)"),
 displayName:z().optional(), description:z().optional(), version:z().optional(),
 author:IN.optional(), publisher:z().min(1).optional(),
 homepage:z().url().optional(), repository:z().url().optional(), license:z().optional(),
 logo:z().optional(), keywords:De(z()).optional(),
 capabilities:Cd.optional(), minClientVersions:Jy.optional(),
 commands:At([z(),De(z())]).optional(), agents:At([z(),De(z())]).optional(),
 skills:At([z(),De(z())]).optional(), rules:At([z(),De(z())]).optional(),
 hooks:At([z(),Pn(z(),bn())]).optional(), variables:MN.optional(),
 mcpServers:At([z(),Pn(z(),bn()),De(At([z(),Pn(z(),bn())]))]).optional()})
```

即**恰好这 20 个键**被 schema 认可：

| 键 | 类型/约束 | 运行时是否被消费 |
| :--- | :--- | :--- |
| `name` | 必填，kebab-case | 是（插件标识、技能/命令命名空间） |
| `displayName` | string | 是（`Dw`：`typeof l.displayName=="string"`） |
| `description` | string | 是 |
| `version` | string | 是（市场/更新链，`version:Te(...)`） |
| `author` | `{name, email?}`（`IN`） | 是（`l.author?.name`） |
| `publisher` | string | 仅 marketplace 条目（`KN` @186567） |
| `homepage` / `repository` | **必须是合法 URL** | 市场/展示链 |
| `license` | string | 仅 marketplace 条目 |
| `logo` | string | 是（`Lz({installPath:e,logo:l.logo})` 解析成图标） |
| `keywords` | string[] | 仅 marketplace 条目（运行时路径未读） |
| `capabilities` | `("canvas")[]`，去重排序 | 是（`Dw` 里取 `w=l.capabilities` 参与「这个 manifest 是否有内容」判定） |
| `minClientVersions` | `{cursor?,sand?,sandMobile?}`，值为 semver 或 `"never"` | 是（条目协商，`Qy()`） |
| `commands` / `agents` / `skills` / `rules` | string 或 string[]（路径列表） | 是（决定从哪些路径发现组件） |
| `hooks` | string / object / 由这些组成的数组 | 是（`discoverHooksFromManifest`） |
| `variables` | `{type:"object"}` 的 JSON Schema | 是（`zN`/`Lw`，插件变量） |
| `mcpServers` | string / record / array（内联定义或 `.mcp.json` 引用） | 是（`discoverMcpServers`） |

### 2.3 未知字段：被忽略，不是被拒绝

`ct` 就是 zod 的 `object` 构造器，**没有** `.strict()` 也没有 `.passthrough()`（`plugins-loader.cjs` @166783）：

```js
function ct(e,t){let n={type:"object",shape:e??{},...Q.normalizeParams(t)};return new zx(n)}
```

`So()`（@187933）用 `LN.safeParse(t)` 解析后直接返回 `r.data`：

```js
let n=$a(Ii(t)),r=LN.safeParse(t);
return r.success?{success:!0,data:r.data,...n.kind==="unsupported"&&{unrecognizedSchemaId:n.id}}
              :{success:!1,error:`Invalid plugin manifest: ${…}`}
```

结论（已证实）：

1. **未知顶层字段 → 被 strip，静默忽略**，既不报错也不产生任何行为。写 `ui`/`panels`/`composerReferences`/`apps`/`displayModes` 只会得到「什么都没发生」。
2. **已知字段但值非法 → 整个 manifest 解析失败 → 插件不加载**（只在 debug 日志里出现 `Invalid plugin manifest: …`）。所以 `homepage:"foo"`、`capabilities:["panel"]`、`mcpServers: 42` 这类写法会静默杀死插件。
3. `$schema` 只用于识别「schema id 是否认识」，不认识时打一条 debug 并**照常加载**：`declares an unrecognized $schema, loading anyway`（@≈204100，`.mcp.json`/`plugin.json` 两处同款）。

### 2.4 加载器真正消费字段的位置

`plugins-loader.cjs` @468657（函数 `Dw`，插件加载主路径）：

```js
let a=So(s);if(!a.success)continue;let l=a.data,
    c=l.commands,d=l.agents,p=l.skills,g=l.rules,h=l.hooks,_=l.mcpServers,
    y=c!==void 0||d!==void 0||p!==void 0||g!==void 0||h!==void 0||_!==void 0,
    S=typeof l.displayName=="string"?l.displayName:void 0, A=…, v=l.author?.name,
    P=await Lz({installPath:e,logo:l.logo}), H=Lw(l), U=l.variables, w=l.capabilities, …
```

→ 组件发现（@≈459,300–460,000）：

```js
[l&&o?.skills===void 0?this.discoverRootSkill(r):…,
 o?.skills!==void 0?this.discoverFromManifestPaths(r,o.skills,!0,Sr)
   : s.has("skills")?this.discoverSkills(`${r}skills`):…,
 o?.agents!==void 0?…: s.has("agents")?this.discoverMarkdownComponents(`${r}agents`,Sr):…,
 o?.hooks!==void 0?this.discoverHooksFromManifest(r,o.hooks)
   : s.has("hooks")?this.discoverHooksFromJson(`${r}hooks/hooks.json`):…,
 o?.commands!==void 0?…: s.has("commands")?this.discoverMarkdownComponents(`${r}commands`,yw):…,
 o?.rules!==void 0?…: s.has("rules")?this.discoverMarkdownComponents(`${r}rules`,Sr):…,
 this.discoverMcpServers(r,o?.mcpServers,a)]
…
return{skills:Xc(S),agents:Xc(p),hooks:g,commands:Xc(h),rules:Xc(_),
       mcpServers:y.servers,mcpVariables:y.variables,mcpConfigs:y.configs}
```

即磁盘约定与清单字段一一对应：`skills/`（或根 `SKILL.md`）、`agents/`、`commands/`、`rules/`、`hooks/hooks.json`、`.mcp.json`。返回对象里**只有这 6 类 + 变量 + MCP 配置**，没有任何 UI 类产物。

MCP server 定义的内联 schema（@172104）：

```js
pN=ct({command:z().optional(),args:De(z()).optional(),env:Pn(z(),z()).optional(),
 url:z().optional(),headers:Pn(z(),z()).optional(),cwd:z().optional(),envFile:z().optional(),
 auth:ct({CLIENT_ID:z(),CLIENT_SECRET:z().optional(),scopes:…,redirectUris:…}).optional(),
 enabledTools:De(z()).optional(),placement:br(["server","client"]).optional(),
 connectFrom:ho("worker").optional(),tls:ct({caBundle:…}).optional()}),
kd=ct({mcpServers:Pn(z(),pN).optional()})   // .mcp.json 的 schema
```

`${CURSOR_PLUGIN_ROOT}` / `${CLAUDE_PLUGIN_ROOT}` 在加载期展开（@177064/177107 的替换表）。

模块对外只导出组件级 API（@73906）：

```js
{hostGitPluginFolder,hostGitPlugins,loadPlugins,packInstalledSkillPlugin,packSkillPlugin,
 reloadPlugin,removeLocalPlugin,removePluginVersions,resolveClaudePlugins,
 restoreSkillsFromPlugin,rootsAddPlugins}
```

### 2.5 `ui` / `panels` / `composerReferences` / `apps` / `displayModes` 的确认

对 `plugins-loader.cjs` 全文做定长字符串计数：

| 串 | 次数 | 出现的上下文 |
| :--- | :--- | :--- |
| `panels` | 0 | — |
| `composerReferences` | 0 | — |
| `displayModes` | 0 | — |
| `"ui"` / `'ui'` / `webview` | 0 / 0 / 0 | — |
| `sidebar`（10 次） | 干扰项 | 全部在 analytics 事件枚举里，如 `area:["sidebar","composer",…]`、`carryover:[…,"sidebar",…]` |
| `panel`（8 次） | 干扰项 | 同上，如 `display:["modal","toast","sidebar"]`、`rhs:apps-panel` |
| `App`（9 次） | 干扰项 | analytics/其他业务串 |

→ **加载器不能、也不会读任何 UI/面板字段**。这是硬结论（0 次出现，而不是「没找到用法」）。

---

## 3. 问题 2：常驻面板（右侧栏 tab / Apps 面板 / 无工具调用的 webview）

### 3.1 三个候选 loader 都不是 UI 扩展点

| 文件 | 实际职责 | 关键证据 |
| :--- | :--- | :--- |
| `apps-gate-loader.cjs`（133,904 B） | Cursor **云端 Apps** 的准入票据 + protobuf 类型，只有 1 个导出 | @≈1,900：`module.exports=si(Ho)`，`Ho={createAppsGateTicket:()=>Ko}`；类型：`GetAppsEligibilityResponse|1 apps_enabled 8`、`ListAppsResponse|1 apps #0*|2 repo_scoped 8`、`AppDisabledByCursor|1 reason 9|2 disabled_at_ms 3`；全文 `plugin` 出现 **0 次** |
| `board-loader.cjs`（620,707 B） | 「board/canvas」渲染与打包 worker（vite/esbuild、frame runtime、CSS 收集） | 19 处 `plugin` 全是 **构建插件**：`plugins:[inlinePortals,…]`、`"board-inline-portals"`、`build plugin` 注释；`webview`=0、`panelView`=0、`contributes`=0 |
| `local-marketplace.cjs`（236,066 B） | 本地市场：列插件、安装/更新、Git 拉取 | 73 处 `plugin`、4 处 `plugin.json`，全部是市场/安装逻辑；`sidebar`=0、`panel`=0、`webview`=0、`displayMode`=0 |

「Apps 面板」里的条目来自云端接口（`ListAppsResponse.apps`、`ProjectRunPublishState.apps`），**不是**插件清单声明的。

### 3.2 唯一的 MCP-App UI：transcript 内联卡片

`workbench.glass.main.js` @≈18,077,417 起是 `mcpAppController.js` 模块。挂载 webview 的位置（@≈18,089,378）：

```js
mountWebview(){…
  const n=this.services.webviewService.createWebviewElement({
    title:"MCP App", providedViewType:"mcpApp",
    options:{disableServiceWorker:!0},
    contentOptions:{allowScripts:!0,allowForms:!0,allowMultipleAPIAcquire:!0},
    extension:void 0});
  this.webview=n,n.mountTo(t,Hi(t)),n.setHtml(sGh(e,this.resourceMeta?.csp)); …}
```

注意 `mountTo(t, …)` 的 `t` 是卡片组件传进来的 DOM 容器 —— 这个 webview **不注册成 workbench view**，只挂在某个气泡里。

卡片渲染（@≈18,103,146，模块 `ComposerMcpAppTranscriptCard.react.js`）：

```js
spe(BA.Root,{dataAttributes:{"data-mcp-app-card":!0,"data-mcp-app-state":G?"ready":"loading",…},
  children:f0o("div",{className:"mcp-app-view",…,children:[…spe(sm1,{composerId:e,frameKey:I,…,
  resourceUri:h.resourceUri,serverIdentifier:h.serverIdentifier,services:r,tool:h.tool,toolMeta:u},I),…]})})
```

### 3.3 挂载条件：必须有一次工具调用，且该工具有 `ui://` 资源

`o0o()`（`mcpAppController.js`，@≈18,079,900）：

```js
function o0o(t){const e=t?.meta?.ui?.resourceUri??t?.meta?.["ui/resourceUri"];
  return typeof e=="string"&&e.startsWith("ui://")?e:void 0}
```

`listing()`（`composerTranscriptMcpApps.js`，@≈18,585,667）：

```js
listing(t){return ss(()=>{const{tool:e}=a0o(this.mcpService,t);
  return e===void 0?"unlisted":o0o(e)!==void 0?"app":"notApp"})}
```

→ 判定链：**工具存在于 `toolsCache` → 工具 `_meta.ui.resourceUri` 以 `ui://` 开头 → 该工具被调用 → 结果气泡里渲染卡片**。没有任何「清单声明 → 面板」的旁路。

资源本身还有格式要求（同上模块）：

```js
ZHh=t=>{const e=t.toLowerCase();return e.startsWith("text/html")&&e.includes("profile=mcp-app")}
```
即 `resources/read` 返回的 `mimeType` 必须是 `text/html;profile=mcp-app`，内容取 `contents[0].text`（或 base64 blob）。

### 3.4 右侧栏（`data-apps-panel`）是闭集

Renderer（`…/molten/dist/renderer/assets/render-CrsDZ88i.js`，`data-apps-panel` 首现 @≈118,927）里，右侧栏是一个 tab 容器：

- DOM 标记：`data-apps-panel`、`data-apps-split`、`data-component='apps-tab-strip'`、`editor-panel`、`data-perf-id="glass-editor-pane"`。
- tab 容器按 `cJ[e.kind]` 映射到组件（静态表），`tabs` 来自内部 store `IO()`；`kind` 是内置枚举（`project-worker` / `browser` / `file` / `terminal` / `changes` / `search` / `output` / `color-reference` / `side-chat` / `canvas` / `board` / `late` 等）。
- 面板插槽只有 `(0,Q.jsx)(Xe.Slot,{name:'rhs'})` —— 这是应用自身 slot 系统，**不对外开放**。

`workbench.glass.main.js` 里 `apps-panel` / `appsPanel` / `AppsPanel` 均 **0 次**（`workbench.anysphere-ui.js`、`workbench.desktop.main.js` 亦为 0）。`apps-panel` 在 workbench 侧只作为遥测路由名出现在 analytics 枚举 `rhs:apps-panel`,`rhs:board`,`rhs:canvas`,`rhs:changes-tab`,…（`plugins-loader.cjs` @519922 亦可看到同一枚举）；真正带 `data-apps-panel` 标记的右侧栏在 renderer chunk 里（见上）。

**结论（已证实）**：3.35.11 不为插件提供任何右侧栏 / Apps 面板 / 独立 webview view 的注册入口。`apps-gate-loader.cjs`、`board-loader.cjs`、`local-marketplace.cjs` 均不是 UI 扩展点。

---

## 4. 问题 3：Composer `/` 菜单

### 4.1 分组与顺序（glass 变体）

`workbench.glass.main.js` @7,024,509 起（模块 `composerSlashMenuUtils.ts`）：

```js
function Lkd(t,e={}){if(e.variant==="glass"){const s=new Map;
  for(const a of t){const l=a.sectionTitle?.trim()||qCr[a.type],c=s.get(l)??[];c.push(a),s.set(l,c)}
  const r=["Skills","Commands","Modes","Subagents","Models","Projects","Open","Actions","Mentions","Other"],
        o=new Map(r.map((a,l)=>[a,l]));
  return […s.entries()].sort(…).map(([a,l])=>{const c=Nkd[a];
    return{title:Dkd(a,e.copy),items:l,...c!==void 0?{visibleItemsCount:c}:{}}})}
 const n=["skill","command","mode","subagent","action"],…}
```

排序权重（@≈7,024,600）：

```js
GCr={skill:0,command:1,mode:2,subagent:3,action:4,mention:5,heading:99,divider:99},
Nkd={Modes:Lfn+1}, Lfn=3   // Modes 默认只显示 4 条
```

→ 分组标题就是题面那串 `Skills / Commands / Modes / Subagents / Models / Projects / Open / Actions / Mentions / Other`；**分组由 item 自带的 `sectionTitle` 或 `item.type` 决定**，`Models`/`Projects`/`Open` 这些标题对应其它 item 源（非 skill/command）。

### 4.2 能出现的 item 类型（固定集合）

交互路径（`t.type` 只有这些）固定为 `["skill","command","mode","subagent","action"]`；渲染层面的 kind 还有 `mention`、`heading`、`divider`。item 类型决定 `selectItem` 的分派，**没有对外注入类型**。

### 4.3 插件能贡献什么：只有 skill / command（来自磁盘文件）

`type:"skill"` 构造器（@8,727,834）——这就是插件技能进入 `/` 菜单的路径：

```js
const Y=QDr(V),X=Hut(V.frontmatter??"").frontmatter,
      ue=V.plugin!==void 0||V.pluginId!==void 0,
      oe=ue?oOv({cache:j,pluginId:V.pluginId,pluginName:V.plugin}):void 0,
      ce=sOv(oe?.attribution,t.resolvePluginBrandIcon,oe?.pluginId),
      fe=te?"builtin":ue?"plugin":ee?"workspace":"user";
q.push(P({id:`skill-${V.filename}`,name:ve,commandName:Y,type:"skill",slashSubject:ye,
  pluginAttribution:ce,…,payload:{case:"cursor_skill",filename:V.filename,displayName:Y},
  onSelect:()=>r(re,ye)}))
```

即：扫描到 `SKILL.md`（含插件目录）→ 构造 `type:"skill"` item，`slashSubject.scope` 可为 `"plugin"`，并带插件归因。紧随其后的 `type:"command"` 构造器读 `cursorCommandsService` 的命令文件（`.md` / `.mcp` / `.txt`）。`mode` / `subagent` / `action` 均由内置服务产生。

### 4.4 没有动态候选注册点

- `composerReferences` 在 workbench 里只有 **1 次**出现，且含义完全无关 —— @9,310,665 `async updateComposerReferences(t,e){…}`，它是 **plan registry**（`cursorPlan` URI 的引用计数），不是 composer 引用源。
- MCP 侧只有通用 VS Code MCP 客户端方法 `listPrompts`/`prompts/list`（@32,848,915），**没有**发现「把 MCP prompt 变成 `/` 候选」的消费者。
- 没有发现 `registerSlashCommandProvider` / `contributes.slashCommands` 之类的注册 API；`/` 候选由内置服务 + 文件扫描聚合。**未证实**存在任何非公开注册点（这点只能证否到「读不到」，但静态证据很强：类型集合与聚合函数都是闭集）。

**结论**：插件对 `/` 菜单的唯一作用面是「磁盘上的 skill / command 文件」，因此菜单里的 Space 列表只能是**安装/写入时就固定在磁盘上的 N 个 skill**，不可能是「当前账号下的动态列表」。

---

## 5. 问题 4：会话 id 传递

### 5.1 `beforeSubmitPrompt` 的 stdin payload（宿主 → 插件）

**调用点**（`workbench.glass.main.js` @9,796,009，ComposerChatService 提交路径）：

```js
Pv=await this._cursorHooksService.executeHookForStep(Hc.beforeSubmitPrompt,{
  conversation_id:t, generation_id:oe, model:Oh, ...tp,
  composer_mode:nn.unifiedMode, prompt:e, attachments:[]
},{pendingRequestFields:Wu.then(C1=>({attachments:C1}))});
if(Pv&&Pv.continue===!1&&!cu.aborted){ const C1=Pv.user_message??"A beforeSubmitPrompt hook blocked this submission."; … }
Kg=Pv?.additional_context
```

- `t` = composerId（在本次调用里同时也是 conversationId）；`oe` = generationUUID；`Oh` = `getHookModelString()`；`tp` = `getHookModelFields()` → `{model_id, model_params?}`（@9,500,447）。
- 返回值语义：`continue:false` + `user_message` 会**阻断提交**并在对话里插入一条 `submitBlocked` 气泡；`additional_context` 会以 `<system_reminder>…</system_reminder>` 注入（@9,797,457，`qHv(...)`，>10,000 字符会退化为 spill 文件或丢弃）。

**payload 组装**（@32,529,736，`_executeHookForStepImpl`）：

```js
const r="conversation_id"in e&&typeof e.conversation_id=="string"?e.conversation_id:void 0,
      o="session_id"in e&&typeof e.session_id=="string"?e.session_id:void 0,
      a=cKf(t), l=a?void 0:o??r,
      c={...l!==void 0&&{session_id:l},hook_event_name:t,cursor_version:this.productService.version,
         workspace_roots:this.workspaceContextService.getWorkspace().folders.map(N=>N.uri.path)},
      d={...O_g(e),...c}, u=Hzf(t,d);   // Hzf: matcher 用的 subject，如 beforeSubmitPrompt → "UserPromptSubmit"
…
L={...R===void 0?d:{...d,...O_g(R),...c},
   ...P!==void 0&&{parent_agent_id:P}, ...x!==void 0&&{parent_agent_name:x},
   user_email:C, ...!a&&{transcript_path:T},
   ...t===Hc.subagentStop&&{agent_transcript_path:I??null}};
```

其中 `O_g(t)` 只剔除两个字段（@32,487,084）：

```js
function O_g(t){const{parent_agent_id:e,parent_agent_name:n,...i}=t;return i}
```

`cKf(t)` 判定「哪些步骤不要 `session_id`」（@6,017,514 + 列表定义 @6,021,739）：

```js
function cKf(t){return Oid.includes(t)}
Oid=[Hc.workspaceOpen]          // 只有 workspaceOpen 刻意不注入 session_id
```

**所以 `beforeSubmitPrompt` 的 stdin JSON 字段集合（已证实）**：

| 字段 | 来源 |
| :--- | :--- |
| `conversation_id` | composerId |
| `session_id` | 同 `conversation_id`（`o??r`；`o` 不存在时取 `r`） |
| `generation_id` | 本次提交的 generation UUID |
| `prompt` | 用户提交的纯文本 |
| `attachments` | 先 `[]`，随后由 `pendingRequestFields` 合并（`{...d,…O_g(R),…c}`） |
| `model` | hook model string |
| `model_id` / `model_params` | `getHookModelFields()` |
| `composer_mode` | `nn.unifiedMode`（如 `agent` / 其它模式） |
| `hook_event_name` | `"beforeSubmitPrompt"` |
| `cursor_version` | 宿主版本 |
| `workspace_roots` | 工作区根目录，取 `uri.path`（**URI path，不是 fsPath**，注意 `%20` 等编码） |
| `transcript_path` | 可解析时给出（`getTranscriptPath({conversationId})`） |
| `user_email` | 若可用 |
| `parent_agent_id` / `parent_agent_name` | 仅 subagent 相关步骤 |

**投递方式**（@32,533,242）：

```js
const f=await this._getBackendOS(), v=JSON.stringify(s);
f===Ia.Windows?(S=v,_=g,b="windows_temp_file"):(S=v,_=g,b="stdin");
const k="conversation_id"in s?s.conversation_id:void 0,
      C=await this._buildHookEnvironment(k,{userEmail:s.user_email,
        transcriptPath:"transcript_path"in s?s.transcript_path:null,source:i,configUri:n});
i==="claude-plugin"&&o&&(C.CURSOR_PLUGIN_ROOT=o,C.CLAUDE_PLUGIN_ROOT=o);
```

- stdin = 一行 JSON（Windows 上改为临时文件）。
- env（@32,517,335）：`CURSOR_PROJECT_DIR`、`CURSOR_VERSION`、`CLAUDE_PROJECT_DIR`，可选 `CURSOR_CODE_REMOTE`、`CURSOR_USER_EMAIL`、`CURSOR_TRANSCRIPT_PATH`；插件来源为 `claude-plugin` 时再加 `CURSOR_PLUGIN_ROOT` / `CLAUDE_PLUGIN_ROOT`（值＝插件安装目录）。
- 插件 hook 的 cwd：`source==="claude-plugin"` 时 `Re.file(installPath)`（@32,517,335 `_getHookCwd`）——即插件根目录。
- **env 里没有 conversation id**：`_buildHookEnvironment` 只把 `getSessionEnvironment(conversationId)` 里的自定义变量合并进去（通常是空）。

### 5.2 本地 stdio MCP 的 `tools/call`：不带会话 id

`plugin-mcp-host.cjs`（引擎侧 MCP 客户端实现）—— 发请求的唯一点（@582,379 调用 → @584,829 定义）：

```js
// callTool 内部
F=await An.run(e,()=>this.withSessionRecovery(M.ctx,X=>(
    this._toolCallClient=X,
    this.sendToolCall(X,{name:r,arguments:n,...this.runMetaOf(e,s)},v.signal)), …))
…
sendToolCall(e,r,n){ …
  let u={...s,signal:a},
      c=this._toolCallOutputSchemaPassthrough?.()===!0
        ? e.request({method:"tools/call",params:r},Se.CallToolResultSchema,u)
        : e.callTool(r,void 0,u);
  return o===void 0?c:c.finally(o)}
```

`runMetaOf`（@584,203）是唯一附加 `_meta` 的地方：

```js
runMetaOf(e,r){let n=e.get(Kw);
  return this._sendsToolCallMeta&&n&&r?{_meta:{"cursor.com/run":{bcId:n,toolCallId:r}}}:{}}
```

- `Kw` 是 AsyncLocalStorage 键 `Symbol("execRunBcId")`（@179,605 附近：`$K=ut(Symbol("execConversationId"),void 0),FK=ut(Symbol("execRequestId"),void 0),Kw=ut(Symbol("execRunBcId"),void 0)`）。会话 id（`execConversationId`）在引擎内存在，但**没有**被送进 JSON-RPC。
- `_sendsToolCallMeta` 来自构造参数 `sendsToolCallMeta`，而全 app 检索所有赋值形式只有透传（`o?.sendsToolCallMeta`、`g.sendsToolCallMeta`、`s?.sendsToolCallMeta`、`m.sendsToolCallMeta`、`S.sendsToolCallMeta`、`options?.sendsToolCallMeta`、`clientOptions.sendsToolCallMeta`），**没有一处字面量 `true`**。因此在本构建中 `_meta` 分支实际不可达（强静态证据；未做运行时断言，标记为「强证据、未运行时证实」）。
- `plugin-mcp-host.cjs` 全文：`conversationId`=0、`conversation_id`=0、`session_id`=0；`mcp-sdk-runtime.cjs` 同为 0。
- 渲染进程侧确实把 `composerId`/`conversationId` 传给了 **内部 IPC**（`mcpProviderServiceClient.callTool(…{toolCallId,conversationId,composerId,turnId,composerTurnId})` @10,035,017；`MCPService.callTool(…{toolCallId,composerId})` @10,151,242），但那是宿主内部的服务参数（用于 UI/审批/遥测），到不了 stdio 的 JSON-RPC。

**结论**：本地 stdio MCP 的 `tools/call` 参数形态就是 `{name, arguments}`（外加可能的 `_meta["cursor.com/run"]`，本构建不可达）。插件无法从 `tools/call` 得知当前会话；**唯一可靠的会话 id 来源是 `beforeSubmitPrompt` hook 的 stdin**。

---

## 6. 问题 5：实际存在的 MCP Apps 宿主面

`workbench.glass.main.js` @18,093,872（`McpAppView.handleMessage` → `ui/initialize` 响应）：

```js
if(t.method==="ui/initialize"&&"id"in t){const e=this.hostContext();this.lastSentHostContext=e;
 this.sendResponse(t.id,{
  protocolVersion:VHh,
  hostCapabilities:{openLinks:{},serverTools:{listChanged:!1},serverResources:{listChanged:!1},
                    logging:{},sandbox:{permissions:this.resourceMeta?.permissions,csp:this.resourceMeta?.csp}},
  hostInfo:{name:this.services.productService.nameLong??"Cursor",version:this.services.productService.version??"unknown"},
  hostContext:e});return}
```

常量（@≈18,078,300，同模块）：

```js
VHh="2026-01-26",   // protocolVersion
$Hh="ui/notifications/host-context-changed", l0o="mcp-attachment",
qHh=1*1024*1024, zHh=4*1024*1024,   // 1 MiB 警告 / 4 MiB 强警告阈值
c0o=800, KHh=150, YHh=3e3
```

### 6.1 `hostContext()` 实际字段

同上模块：

```js
hostContext(){const t=this.frameSize.width,e=…Math.round(t):void 0,n=this.tool;
 return{toolInfo:this.options.toolCallId&&n?{id:this.options.toolCallId,tool:n}:void 0,
  theme:this.hostTheme,
  displayMode:"inline",
  availableDisplayModes:["inline"],
  containerDimensions:{...e?{width:e}:{},maxHeight:c0o},
  locale:navigator.language,
  timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,
  platform:"desktop",
  userAgent:"cursor"}}
```

| 键 | 值/含义 |
| :--- | :--- |
| `toolInfo` | `{id: toolCallId, tool}` —— 本次调用上下文 |
| `theme` | 宿主主题 |
| `displayMode` | 恒 `"inline"` |
| `availableDisplayModes` | 恒 `["inline"]` |
| `containerDimensions` | `{width?, maxHeight:800}` |
| `locale` / `timeZone` | 浏览器侧 `navigator.language` / IANA 时区 |
| `platform` / `userAgent` | `"desktop"` / `"cursor"` |

### 6.2 方法面

| 方向 | 方法 | 行为 |
| :--- | :--- | :--- |
| view→host（notify） | `ui/notifications/initialized` | 置 `viewInitialized`，然后依次发 `tool-input`、`tool-result`、`host-context-changed` |
| view→host（notify） | `ui/notifications/size-changed` | 记录 `{width,height}`，高度上限 800，触发 reveal |
| view→host（notify） | `notifications/message` | 写宿主日志（info/warn/error） |
| view→host（notify） | `ui/notifications/sandbox-wheel` | 转发 `wheel` 事件到容器 |
| view→host（req） | `tools/call` | 只允许**同一 server** 且工具在缓存中且 `aGh(i)`（「available to apps」）；`mcpService.callTool(..., serverIdentifier)` |
| view→host（req） | `resources/read` | 走 `mcpService.readResource(uri, serverIdentifier)` |
| view→host（req） | `ui/open-link` | 仅 `http`/`https`，`openerService.open(url,{openExternal:!0})` |
| view→host（req） | `ui/message` | `composerChatService.submitChatMaybeAbortCurrent(composerId, text,{richText})` → **以用户身份提交一轮** |
| view→host（req） | `ui/update-model-context` | 把内容做成 `mcp-attachment` 提及插入 composer 富文本（`target:"composer-input"`, 返回 `attachmentUuid`） |
| view→host（req） | `ui/request-display-mode` | `this.sendResponse(t.id,{displayMode:"inline"})` —— **恒 inline** |
| view→host（req） | `ping` | `{}` |
| 其它 | — | `this.sendError(t.id,`Unsupported method: ${t.method}`)` |
| host→view（notify） | `ui/notifications/tool-input` | `{arguments}`（工具入参，来自 `toolCall.params.tools[0].parameters` 的 JSON.parse 结果） |
| host→view（notify） | `ui/notifications/tool-result` | 工具结果本体（见 6.3） |
| host→view（notify） | `ui/notifications/host-context-changed` | 仅在 `hostContext` 有变化时发增量 |
| host→view（notify） | `ui/resource-teardown` | teardown 时 `{reason:"host-disposed"}` |

**注意能力广告与实际实现的差异（已证实）**：`hostCapabilities` 里**没有** `message`、也没有 `ui/update-model-context` 之类的键，但对应 handler 存在且会返回 success。若卡片按规范「只启用被广告的能力」，这些入口在 3.35.11 上属于**未承诺接口**（可用但不受承诺保护）。

### 6.3 tool-result → view 的投递形状

`mcpAppController` 侧（@≈18,078,600）：

```js
function im1(t){if(!t)return{};let e;const n=t.params?.tools?.[0]?.parameters;
  if(n)try{const r=JSON.parse(n);r&&typeof r=="object"&&(e=r)}catch{e=void 0}
  const i=t.result?.result, s=i?Zp1(i):void 0;
  return{toolCallId:t.toolCallId,toolArguments:e,toolResult:s}}

function Zp1(t){const e=t.length;try{const n=JSON.parse(t);if(XHh(n))return{value:n,estimatedByteLength:e}}catch{}
  return{value:{content:[{type:"text",text:t}]},estimatedByteLength:e}}
```

`sendToolResult()` 直接把 `this.options.toolResult.value` 作为 `ui/notifications/tool-result` 的 params 发出去，并在 1 MiB / 4 MiB 处打日志：

```js
sendToolResult(){if(this.toolResultSent||!this.options.toolResult)return;
  const{value:t,estimatedByteLength:e}=this.options.toolResult;
  this.services.metricsService.distribution({stat:"mcp_app.tool_result_bytes",value:e});
  e>=zHh?this.services.logService.warn(`[MCP App] Tool result is ~${e} bytes; large webview postMessage payload near IPC danger zone`)
       :e>=qHh&&this.services.logService.warn(`[MCP App] Tool result is ~${e} bytes; large webview postMessage payload`);
  this.sendNotification("ui/notifications/tool-result",t),this.toolResultSent=!0}
```

→ **视图收到的就是工具返回的完整 JSON 结果**（`content[]` / `structuredContent` / `_meta` 都在，前提是 MCP server 返回了它们）；不是解析后的再投影。若结果不是 JSON 对象，会被包成 `{content:[{type:"text",text:<原串>}]}`。

### 6.4 sandbox / CSP

`resourceMeta = contents[0]._meta?.ui`；CSP 由 `_meta.ui.csp` 生成（@18,080,313 `sGh`）：

```
default-src 'none';
script-src 'self' 'unsafe-inline' <resourceDomains>;
style-src 'self' 'unsafe-inline' <resourceDomains>;
connect-src 'self' <connectDomains>;
img-src 'self' data: <resourceDomains>;
font-src 'self' <resourceDomains>;
media-src 'self' data: <resourceDomains>;
frame-src <frameDomains|'none'>;
object-src 'none';
base-uri <baseUriDomains|'self'>;
```

外加宿主注入的 `acquireVsCodeApi()` 消息代理脚本。`hostCapabilities.sandbox` 透传 `_meta.ui.permissions` 与 `_meta.ui.csp` 原值；宿主未对 `permissions` 做额外白名单校验——**未证实**其语义边界（只能证明是透传）。

---

## 7. 对插件的含义

### 7.1 被宿主阻塞的项（在 3.35.11 上无法用插件实现）

| 计划项 | 阻塞点 | 证据 |
| :--- | :--- | :--- |
| 常驻 Cloud Space 面板（右侧栏 tab / Apps 面板条目） | 清单无字段、加载器无路径、面板是闭集；唯一 MCP-App UI 是工具结果气泡 | §2.5、§3.1–3.4 |
| 不依赖工具调用的 MCP App 渲染 | 挂载需 `_meta.ui.resourceUri` + 一次 `tools/call` | §3.3 `o0o`/`listing` |
| 全屏 / PiP 等非 inline 显示 | `availableDisplayModes:["inline"]` 硬编码；`ui/request-display-mode` 恒回 inline | §6.1、§6.2 |
| `/` 菜单里动态列出「当前账号的 Space」 | item 类型闭集，无 provider 注册点；插件只能贡献磁盘上的 skill/command 文件 | §4.2–4.4 |
| 从 MCP `tools/call` 拿会话 id | stdio JSON-RPC 不带会话 id；`_meta` 分支本构建不可达 | §5.2 |
| 会话级 `/` 引用芯片（可删除的 Space chip） | 依赖宿主 composer 引用源，未发现 | §4.4 |
| 让卡片「Continue in chat / 打开外链」按能力广告决定 | `hostCapabilities` 未广告 `message`（`openLinks:{}` 有广告） | §6.2 |

### 7.2 今天就能在插件侧实现的项

| 能力 | 实现依据 |
| :--- | :--- |
| 六个 `cloud_space_*` 工具 + `resources/read` 提供卡片 HTML | `.mcp.json` → stdio server；资源 `mimeType` 必须是 `text/html;profile=mcp-app`（§3.3） |
| 工具结果内联卡片（含 `structuredContent`、`_meta`） | 视图原样收到结果 JSON（§6.3）；1 MiB/4 MiB 只是告警，不是硬失败 |
| 卡片回连同 server：`tools/call` + `resources/read` | 宿主按 `serverIdentifier` 路由（§6.2），因此卡片可自己刷新数据 |
| 卡片把内容写进 composer（附件 / 提交一轮） | `ui/update-model-context`（返回 `attachmentUuid`）、`ui/message` 均已实现；但未广告，需接受「未承诺」风险（§6.2） |
| 每次提交注入 Space 上下文（`/space …`） | `beforeSubmitPrompt` stdin 有 `conversation_id`/`prompt`/`workspace_roots`/`transcript_path`，返回 `additional_context` 或 `continue:false`（§5.1） |
| **按会话**绑定 Space（`conversation-<id>.json`） | 同上：`conversation_id` 是 hook payload 的一等字段（§5.1） |
| `/space`、`/mesocosm-cloud` 出现在 `/` 菜单 | 插件 `skills/**` 被 loader 发现，`/` 菜单 skill 构造器带 `pluginAttribution`，`scope:"plugin"`（§2.4、§4.3） |
| 静态「每个 Space 一个 skill」 | 技术上可行（skill 文件即菜单项），但需要安装时/运行后写入 `skills/` 并让宿主重载（loader 导出 `reloadPlugin`）。**未证实**：运行时写入是否能被 UI 立即拾取、是否被组件缓存挡住 |
| `capabilities: ["canvas"]` | 唯一合法取值（§2.2）；但它解锁什么**未证实** —— 全 app 未找到 `capabilities` 与 `canvas` 的消费点 |

### 7.3 给发布的实操结论

1. **不要把 `ui` / `panels` / `composerReferences` / `apps` / `displayModes` 写进 `plugin.json`**：3.35.11 会静默丢弃（不报错，也不生效），只会让发布包看起来承诺了不存在的能力。
2. **要小心「已知字段写错」**：`homepage`/`repository` 非 URL、`capabilities` 非 `"canvas"`、`name` 非 kebab-case，都会让 manifest 整体解析失败 → 插件静默不加载。这比未知字段危险得多。
3. **会话 id 的唯一来源是 hook**。所有需要「当前会话」的功能（per-conversation Space 绑定、上下文去重、卡片与会话关联）都只能建立在 `beforeSubmitPrompt` 的 `conversation_id` 上；MCP 侧必须能在没有会话 id 时降级（显式 `space` 参数或「最近一次 `/space` 引用」）。
4. **卡片的持久化只能靠宿主之外的存储**：卡片随气泡销毁，`ui/resource-teardown` 后会清状态；要「打开后仍在」，只能由插件侧保存状态并在下一次 `tools/call` 结果里重建。
5. **`ui/message`、`ui/update-model-context` 可用但未广告**：可以作为增强入口，但必须有「宿主不认」的降级路径（返回文本结果 + 让模型自己继续），否则在下一版收紧后会出现功能静默失效。

---

## 8. 未证实清单（明确留白）

1. `capabilities: ["canvas"]` 的实际语义与消费点 —— 未找到。
2. `_sendsToolCallMeta` 是否可能在其它构建/服务端下发配置中为 true —— 全 app 无字面量 `true`，但未做运行时观测。
3. `ui/message` / `ui/update-model-context` 在未广告情况下是否会在未来版本被移除 —— 只能证明「当前存在实现」。
4. 插件运行时写入 `skills/` 后 `/` 菜单是否能立即刷新 —— 需实测（loader 有 `reloadPlugin`，UI 侧组件缓存未见失效钩子）。
5. `board-loader.cjs` / `canvas` 相关能力是否与插件 `canvas` capability 有隐藏耦合 —— 字符串层面未发现关联。
6. `workspace_roots` 使用 `uri.path`（URI path）而非 `fsPath` —— 代码可证；但含空格/非 ASCII 路径时的实际编码行为未运行时验证。

---

## 9. 附：MCP Apps SDK 对 `hostContext.displayMode` 的枚举约束（2026-12-22 实测）

方案（`space-panel-ui.md` §5.1）曾设想宿主用 `displayMode: "sidebar"` 表示常驻面板。落地时在
`test/host/panel.mjs` 的脚手架宿主里实测发现：**插件内嵌的 `@modelcontextprotocol/ext-apps`
SDK（随包 `ui/mcp-apps.bundle.js`，协议 `2026-01-26`）对 `ui/initialize` 返回的 `hostContext`
做 schema 校验，`displayMode` / `availableDisplayModes` 只接受 `inline | fullscreen | pip`**：

```
Invalid result for ui/initialize:
  hostContext.displayMode: Invalid input
  hostContext.availableDisplayModes.0: Invalid input
```

出错时整个握手失败，面板停在「无法连接宿主界面」。因此 `docs/host-contract.md` 把面板身份
改由 **`hostContext.panel = {id: "mesocosm-cloud-space", title: "Cloud Space"}`** 传递：
`displayMode` 保持合法枚举值（如 `"inline"`），宿主用右侧栏 iframe 挂载文档即可。实测额外的
`panel` 字段能通过 SDK 校验并原样出现在 `app.getHostContext()` 中（`test/host/panel.mjs` 的
`list_and_select` / `context_switch` 场景覆盖）。

同一校验也意味着：宿主若声明了枚举外的 display mode，不只是「不生效」，而是会让**所有**
MCP App 卡片握手失败——这应当在宿主实现新显示模式时一并与 SDK 升级。
