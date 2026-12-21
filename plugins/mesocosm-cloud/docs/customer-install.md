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

## 方式四：直接复制到本地插件目录（离线，推荐）

不需要市场、不需要 git：

```sh
git clone --depth 1 https://github.com/mesocosm-ai/mcl-grok-build-plugin /tmp/mcl-grok-build
mkdir -p ~/.cursor/plugins/local
rm -rf ~/.cursor/plugins/local/mesocosm-cloud
cp -R /tmp/mcl-grok-build/plugins/mesocosm-cloud ~/.cursor/plugins/local/mesocosm-cloud
chmod +x ~/.cursor/plugins/local/mesocosm-cloud/bin/launch
```

重启 Grok Build → **Customize → Plugins**，应出现 **Mesocosm Cloud Space**。

> ⚠️ 「Add plugin source → From Local Repository」要求所选目录**本身是 git 仓库**：
> 宿主会先跑 `git ls-remote` 解析 `HEAD`，普通文件夹（例如 zip 解压出来的）
> 会报 `does not appear to be a git repository`。要用这条路就选 `git clone`
> 出来的那个目录，而不是解压出来的市场包。
