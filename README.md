# Antigravity 对话上下文查看器与 Token 用量看板（Obsidian Prism 精简伴侣 · macOS 免改盘版）

**简体中文** · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

> [!NOTE]
> **版权溯源、开源许可隔离与免责声明**
> - **原作者与上游项目（MIT License）**：本项目衍生自 [`elviscjn-cjn/antigravity-context-viewer`](https://github.com/elviscjn-cjn/antigravity-context-viewer)（原作者 **[ELVISCHEN](https://github.com/elviscjn-cjn)**，基于 `v0.9.3` / `c057717`，**MIT License**）。核心上下文监控、配额池追踪、账本热力图、API 费用对比、多账号 OAuth 池与免改盘热注入引擎著作权归原作者及上游社区贡献者所有，仓库完整保留 [LICENSE](./LICENSE)、[CONTRIBUTORS.md](./CONTRIBUTORS.md) 与 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
> - **与 Obsidian Prism 的协议隔离声明（MIT vs GPL-3.0）**：[`RMvdesi/obsidian-prism`](https://github.com/RMvdesi/obsidian-prism) 采用 **GPL-3.0** 协议，而本仓库坚持 **MIT License**。本仓库**不包含、不分发、不复制任何一行 Obsidian Prism 的源码、图标、样式或脚本**，亦与 `RMvdesi/obsidian-prism` 无官方隶属或背书关系。两个项目完全独立运行，仅通过 Antigravity 官方开放的本地 CDP 调试端口（`DevToolsActivePort` / `--remote-debugging-port`）协同挂载；用户须自行前往 Obsidian Prism 官方仓库安装主插件并遵守其 GPL-3.0 条款。
> - **商标与免责声明**：`Antigravity`、`Google`、`Obsidian Prism` 等名称及标识均归其各自权利人所有。本项目为非官方社区开源工具；macOS 免改盘方案不修改客户端应用包与数字签名，完整保留官方自动更新能力。

---

## ✨ 伴侣定位：移除与保留清单

为搭配 **Obsidian Prism**（光学主题、整页汉化、下一句预测与工作台美化）避免任何界面冲突与性能重叠，当前版本已完成以下零重叠精简（完整未精简归档保留在 Git 标签 `v0.9.3-full-archive`）：

### 已移除的重叠模块（交由 Obsidian Prism 负责）
- 整页 DOM 汉化词典与左上角品牌标题三态切换（`i18n/`、`src/i18n/`、`modules.chinese`、`brandTitle`、`clientLanguage`）
- 下一句输入预测建议（`meter-next-prompt.js`、`next-prompt.js`、`scripts/eval-next-prompt.js`）
- 简化模型选择器历史清理逻辑（`cleanupLegacyModelPickerArtifacts`）
- 输入框底部状态栏与底栏径向菜单（`#composer-status-bar`、`#csb-*`、`radialBottombarEnabled`）

### 保留与专属增强能力
- **🟢 默认极简顶栏圆环（`topbarMode: 'compact'`）**：顶栏只保留紧凑环形入口，悬停/点击展开完整双面板与悬浮球，不挤压顶栏空间。
- **🏷️ 每轮回复尾部统计角标（`showTurnFooterStats: true`）**：独立样式隔离注入（`#ag-turn-footer-host-styles`），实时展示每轮输入/输出/缓存命中率与输出速率。
- **🔔 独立 macOS 调度中心通知汉化**：轻量运行时 [macos-notification-i18n.js](./src/runtime/macos-notification-i18n.js) 仅拦截 `notificationService.sendNotification` / `window.Notification`，**零 DOM 扫描、零 `MutationObserver`**，绝不触碰 `__AGY_I18N_*` 全局标志（不触发 Obsidian Prism 自动让权）。
- **👥 多账号 OAuth 凭据池与自动切号**：支持分账号用量隔离账本、共享额度池精准匹配与低额度自动切号。
- **📊 深层遥测与账本面板**：输入/输出/缓存命中率、TTFT 首字延迟、流式吞吐（tok/s）、逐轮耗时时间线、多周期热力图、API 等效费用对比，以及 Python 附件只读估算。
- **📏 macOS 免改盘三档全局规则引擎**：[global-rules.js](./src/core/global-rules.js) 通过 `~/.gemini/config/rules/` 提供 `0 / 1 / 2` 档全局防幻觉与行为规则，不触碰受签名的宿主二进制。
- **🔄 `ShipIt` 更新重挂与 `Cmd + Q` 修复**：客户端自动更新后自动补挂，退出客户端即干净退出守护，无残留误重启。
- **🔌 Post-Compact Rehydration & `agy` CLI**：上下文压缩自动恢复 Hook 与独立 CLI 终端状态栏监控。

---

## 📦 新用户安装与部署指南（macOS 免改盘）

### 前置依赖
- **macOS**：Apple Silicon / Intel + 官方原版 `/Applications/Antigravity.app`
- **Node.js `>= 22.4`**：建议通过 Homebrew 安装（`brew install node`）；本项目零第三方 npm 运行依赖，**无需运行 `npm install`**
- **Python 3（可选）**：仅用于深度解析 Office / PDF 附件估算

### 1. 克隆仓库
```bash
git clone https://github.com/PolarBearJo/antigravity-context-viewer.git
cd antigravity-context-viewer
```

### 2. 选择适合你的部署方式

> [!IMPORTANT]
> **务必通过启动器 `.app` 启动 Antigravity（不要直接点击官方原版图标）**
> - **为什么必须用启动器**：直接打开原版 `/Applications/Antigravity.app` 不会开启 CDP 调试端口，导致 **Obsidian Prism 与本插件都无法注入生效**。如果客户端正在无端口运行或刚完成官方更新，只需点击一次启动器并在弹窗中确认重启即可恢复挂载；建议直接将启动器图标拖入程序坞（Dock）替代原版图标。
> - **启动器为何不在仓库中预打包分发**：每个人的仓库路径与 `node` 路径不同，且为了避免在仓库中直接分发第三方启动脚本（GPL-3.0）或官方 `.icns` 图标，**本仓库不直接附带预打包的 `.app` 文件**，而是在你运行下方安装脚本后**自动在本机现场生成**：
>   - 路线 A（双插件共用）：自动生成 `~/Applications/Antigravity Prism.app`
>   - 路线 B（独立使用）：自动生成 `/Applications/Antigravity 启动器.app`（及桌面入口）

#### 路线 A（推荐）：一条命令同时安装 Obsidian Prism + 本伴侣插件
只需克隆本仓库并执行一条命令，脚本会在你的确认下从官方 [`RMvdesi/obsidian-prism`](https://github.com/RMvdesi/obsidian-prism)（GPL-3.0）仓库实时拉取主插件完成部署，再自动将本精简伴侣（MIT）挂钩注入统一启动器（本仓库零搬运任何 Prism 源码，严格保持双协议隔离）：
```bash
# 安装 Obsidian Prism + 本伴侣，并启用 agy CLI 状态栏与安全防幻觉全局规则（保留已有自定义规则）
./macos-setup/install-all.sh --all

# 如仅需双插件本体（不改 CLI 与全局规则）：
./macos-setup/install-all.sh
```
- **日常使用**：直接打开或把 **`~/Applications/Antigravity Prism.app`** 拖入程序坞（Dock）点击使用，即可同时激活 **Obsidian Prism** 与 **精简版上下文看板**。安装脚本会自动为启动器配置本仓库原创「黑曜石棱镜 × 发光圆环」图标（[AppIcon.icns](./macos-setup/assets/AppIcon.icns)，如需保留原样可加 `--no-icon`）。
- **更新与维护**：日后需要同步最新版 Obsidian Prism 并自动补挂伴侣时，执行 `./macos-setup/install-all.sh --update-prism`；如果本机此前已自行安装过 Prism 只需补挂伴侣，可直接运行 `./macos-setup/attach-prism-launcher.sh --all`（解绑伴侣加 `--detach`）。

#### 路线 B：独立使用（不安装 Obsidian Prism）
```bash
# 生成独立的 /Applications/Antigravity 启动器.app + 桌面入口（加 --all 可同时装 CLI 状态栏与全局规则）
./macos-setup/install-macos-launcher.sh --all
```
或者直接在终端启动免改盘后台守护：
```bash
node cli.js watch --relaunch
```

### 3. 日常管理、状态核验与完全卸载
```bash
# 查看守护进程、热注入状态、通知汉化与当前会话实时用量
node cli.js status

# 验证官方客户端数字签名完好未篡改
codesign --verify --deep --strict /Applications/Antigravity.app

# 仅卸载本插件（自动无损解绑 Antigravity Prism.app 伴侣挂钩、清理独立启动器与 CLI 状态栏）
./macos-setup/uninstall-macos-launcher.sh

# 一键卸载全部（同时卸载 Obsidian Prism 与本伴侣）
./macos-setup/install-all.sh --uninstall-all
```

### 4. 跟进上游更新（Git 溯源）
```bash
git remote add upstream https://github.com/elviscjn-cjn/antigravity-context-viewer.git
git fetch upstream
git log --oneline main..upstream/main
```

---

## 🧪 自动化测试（开发验证）

```bash
npm run build:renderer
node scripts/check-release-manifest.js
python3 -m unittest tests/attachment_scan_test.py
npm test
```

> 说明：Windows / Linux 跨平台用法、ASAR 原生注入与命令行完整参数请参阅下方上游文档；macOS 下强烈建议使用上述免改盘 `watch` / 启动器方案以保证签名与自动更新安全。

---

## 📁 当前仓库结构 (Repository Structure)

```text
antigravity-context-viewer/
├── cli.js                        # 根目录兼容入口壳，转发至 src/cli/cli.js
├── meter-renderer.js             # 由 scripts/build-renderer.js 生成的渲染层构建产物
├── attachment_scan.py            # Python 附件（Office / PDF / 图像）深度解析脚本
├── src/
│   ├── cli/                      # CLI 主入口、watch 守护锁、agy 启动器与独立看板
│   ├── runtime/                  # runtime-manifest、live-host、local-api CDP、macos-notification-i18n
│   ├── core/                     # meter-core、采集器、OAuth 多账号池、三档全局规则与热更新引擎
│   ├── installer/                # ASAR 引擎、Preload 钩子、Post-Compact Rehydration 部署器
│   └── renderer/                 # 前端渲染层源码（极简顶栏圆环、尾部统计角标、图表与融合设置页）
├── macos-setup/                  # install-all.sh / attach-prism-launcher.sh / 独立安装与卸载脚本及规则模板
├── docs/                         # 架构说明（ARCHITECTURE.md）与 UI/CLI 评估文档
├── rehydrate/                    # 上下文压缩自动恢复 Python Hook
├── unlock/                       # 上下文长度跨平台辅助工具与文档
├── scripts/                      # 构建、清单校验与发布打包脚本
├── tests/                        # Node 自动化测试套件 + Python 单测
├── LICENSE                       # MIT License
├── THIRD_PARTY_NOTICES.md        # 第三方开源许可与社区致谢明细
└── CONTRIBUTORS.md               # 社区贡献者名录
```

---

## 🛡️ 安全说明与 Windows 原生窗口辅助程序 (Security & Transparency)

- **用途说明**：Windows 发布包中的可选组件 `scripts/cli-window-helper.exe`（唯一源码 [scripts/cli-window-helper.cs](scripts/cli-window-helper.cs)）仅用于在从插件弹窗一键启动 `agy` CLI 时定位新控制台窗口、按当前工作区居中并激活前台焦点，不包含任何联网、持久化或后台驻留逻辑。
- **构建来源可追溯（Git 零预编译二进制）**：源码仓库不包含预编译 `.exe`，Windows CI 或本地打包时均从 [scripts/cli-window-helper.cs](scripts/cli-window-helper.cs) 现场编译并做 SHA-256 校验，若本地删除该文件也会安全降级为直接拉起标准控制台 `cmd.exe /d /k`。
- **CLI 命令速查**：`node cli.js check | watch | live | status | update | install | restore | autostart-status`（Windows / Linux 用户仍可使用 `./install.bat` / `./install.sh`）。

---

## 🤝 原项目作者与开源社区致谢 (Upstream Credits)

本项目保留并感谢原上游仓库 [`elviscjn-cjn/antigravity-context-viewer`](https://github.com/elviscjn-cjn/antigravity-context-viewer) 作者与所有社区贡献者：

- **原作者**：**[ELVISCHEN](https://github.com/elviscjn-cjn)**
- **社区与贡献者**：**[LINUX DO](https://linux.do/)**、**@23375**、**@anyu0804**（PR #3）、**@Jia131313**（PR #4）、**@Azreal2021** & **@Andrew-liu**（PR #7/#12）、**@MoiraToki**（PR #9/#34）、**@yinshengphy**（PR #11）、**@nocoo**（PR #13）、**@nokiy**（PR #14）、**@riandycandra**（Issue #17）、**@U1tr0n-Lee**（PR #21）、**@zhao33079-zhao**（Issue #22）、**@Tswatery**（PR #32/#38/#53）、**@Kisaragi-Mio-0127**（PR #47 / Issue #46）、**@feizaodemon**（PR #52/#72）、**@yuanyang749**（PR #57）、**@JYPYYy**（PR #35/#36/#37）、**@Nymph-Beta**（Issue #42 / PR #43/#48/#71）、**@Staaaying**（PR #70/#74/#79）、**@paojiaoleshenghuo**（PR #27）、**@Fengsuid**（PR #55）、**@1-pluto1**（PR #60）、**@lllhhhh**（PR #63）、**@unie774**（PR #64）、**@XiangZheng2283**（Issue #75 / PR #76）、**@BetterThanAny**（Issue #77）、**@jinyue806**（Issue #78）、**@Jeffgithub0029**（Issue #80）、**@x1051445024**（Issue #50 / PR #61）、**@Hirasawa8**（PR #66）、**@shixin08052**（PR #67）、**@Xuhang0607**（PR #68）、**@Jemiking**（PR #69）、**@awu5425**（PR #73），以及上游汉化参考 **[Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)**（`aabbWei` 与贡献者）。完整记录与源码出处详见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) 与 [CONTRIBUTORS.md](./CONTRIBUTORS.md)。
