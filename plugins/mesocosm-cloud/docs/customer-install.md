# 安装（客户版）

本页面向**最终用户**：装好 Grok Build（原 Cursor 桌面端）、拿到 Mesocosm 账号、几分钟内用上云 Space。
全程在应用界面里完成，不需要命令行。开发者看源码与测试见 [../README.md](../README.md)。

## 前置条件

| 项 | 要求 |
| :--- | :--- |
| 应用 | Grok Build **3.35.11 及以上**（`/Applications/Grok Build.app`，或仍名为 `Cursor.app` 的同版本包） |
| 账号 | 一个 Mesocosm 账号（邮箱 + 密码）。没有就先在官网注册 |
| 系统 | macOS。插件本身不需要你安装 Node —— 启动器会自己找运行时 |

## 第一步：把仓库添加为插件市场

1. 打开 **Customize → Plugins**，点右上角 **Add plugin source**。
2. 选 **From GitHub Repository**。
3. 在「仓库」框里粘贴**完整地址**（必须含 `https://`），「范围」保持默认的「用户」：

   ```text
   https://github.com/mesocosm-ai/mcl-grok-build-plugin
   ```

   > 只写 `mesocosm-ai/mcl-grok-build-plugin` 会被当成主机名解析，报
   > `Invalid URL format`。

4. 点「导入」。

> 如果对话框直接关掉、没有任何提示，通常是 Grok Build 连不上账号服务
> （`api2.cursor.sh`）。这与插件无关，换一个能访问该服务的网络后重试即可。

## 第二步：安装插件

1. 导入成功后对话框关闭，页面回到「浏览」。
2. 点搜索框上方的 **个人** 筛选。
3. 在 **Mesocosm Cloud Space** 上点「安装」，确认启用。
4. 看不到就重启一次 Grok Build，再回到 Customize → Plugins。

## 第三步：在浏览器登录

插件的 MCP 服务在后台运行，不能弹登录框，所以登录走浏览器授权：

1. 在卡片里点 **登录 Mesocosm 账号** → **打开浏览器登录**。
2. 浏览器会打开 Mesocosm 授权页；已登录的话直接点授权，未登录先登录。
3. 授权完成后浏览器提示「已登录 Mesocosm」，回到 Grok Build 点 **刷新**。

授权码是一次性的、两分钟有效，只回送到本机 `127.0.0.1` 上的临时端口。
账号会话写进 macOS 钥匙串（不可用时退回 `0600` 文件），不会出现在工具结果、
卡片或日志里。

## 第四步：验证

在对话里发一句：

```text
列出我的云 Space
```

能返回 Space 列表就说明安装、登录和工具注册都成功了。刚装或刚升级后，新建一个
会话再发。

想让 Agent 直接对着某个 Space 说话，用 `/space <名称|slug|id>`（例如
`/space 应用开发空间 这个 Space 是什么？`）。右侧常驻的 **Cloud Space** 面板和
输入 `/` 时的 Space 分组属于 0.4.0 已声明、但当前 Grok Build 3.35.11 还不会挂载的
能力：插件侧已经做好并通过测试，要等应用支持插件面板；在支持之前，用卡片和
`/space` 就够了。

## 仓库结构（为什么需要子目录）

```
.cursor-plugin/marketplace.json      市场清单，name "mesocosm"
plugins/mesocosm-cloud/              插件本体
  ├── .cursor-plugin/plugin.json
  ├── .mcp.json
  ├── bin/launch
  ├── host/…  ui/…  skills/…
```

市场清单必须指向仓库**内部**的子目录（`source: "./plugins/mesocosm-cloud"`）。
把插件直接放在仓库根（`source: "."`）会被索引器判为外部来源，报
`External-source plugins are not supported by local indexing yet`，导入后看不到插件。

## 常见问题

| 现象 | 处理 |
| :--- | :--- |
| 对话框报 `Invalid URL format` | 粘贴带 `https://` 的完整地址 |
| 点「导入」后无任何提示 | 多半是连不上 `api2.cursor.sh`，换网络重试 |
| 导入成功但列表里没有插件 | 确认仓库把插件放在 `plugins/mesocosm-cloud` 子目录 |
| 安装后看不到插件 | 确认点了「安装」，并在「个人」筛选里；仍没有就重启应用 |
| 工具报 `AUTH_REQUIRED` | 在卡片里重新走一次浏览器登录，然后点「刷新」 |
| 工具报 `no Node.js runtime found` | 启动器会自己找运行时；都找不到时装 Node 20+，或设 `MESOCOSM_NODE` 指向它 |
| 只有文本结果、没有卡片 | 该构建不渲染 MCP Apps；文本与结构化结果依然完整 |
| 看不到右侧 Cloud Space 面板，输入 `/` 也没有 Space 分组 | 当前 Grok Build 3.35.11 不支持插件面板与动态 `/` 来源（插件已声明并实现，等应用支持）；用 `/space 名称`、`/cloud-space-<id>` 或让 Agent 调 `cloud_space_*` 工具 |
