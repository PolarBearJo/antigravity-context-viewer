# macOS 免改盘定制与修复说明

本仓库基于上游 [`elviscjn-cjn/antigravity-context-viewer`](https://github.com/elviscjn-cjn/antigravity-context-viewer)（`v0.9.3`，commit `c057717`，MIT License）进行本地化适配，重点解决 macOS `ElectronAsarIntegrity`（SHA256）与 Apple 官方签名保护下无法持久化修改 `app.asar` / `language_server` 的问题。

所有改动均**不触碰 `/Applications/Antigravity.app` 磁盘文件**，完整保留 Google 官方签名与 `Squirrel.Mac` 自动更新能力。

---

## Obsidian Prism 协同与功能精简说明

为配合 **Obsidian Prism** 作为宿主主插件，本项目分支 `feat/prism-companion-slim` 已彻底移除与之重叠的四项功能，零冲突互补协同：

- **已移除的重叠模块**：整页 DOM 汉化与品牌标题切换（`i18n/`、`src/i18n/`、`modules.chinese`、`brandTitle`、`clientLanguage`）、下一句预测（`meter-next-prompt.js`、`next-prompt.js`）、简化模型选择器清理逻辑、输入框底部状态栏及底栏径向菜单（`#composer-status-bar`、`#csb-*`、`radialBottombarEnabled`）。
- **保留与强化能力**：
  - 顶部栏默认极简圆环（`topbarMode: 'compact'`），完整保留面板展开、悬浮球与顶栏径向入口；
  - **每轮回复尾部统计微徽标**（`showTurnFooterStats: true`），经独立 `#ag-turn-footer-host-styles` 样式注入与 Prism 和平共存；
  - 独立零 DOM 扫描、零 `MutationObserver` 的系统通知中文化运行时 [macos-notification-i18n.js](../src/runtime/macos-notification-i18n.js)，绝不写入 `__AGY_I18N_INITIALIZED__` / `__AGY_I18N_CONFIG__` / `__AGY_I18N_DATA__`，避免触发 Prism Auto-Yield；
  - 全套深层上下文/用量/成本/速率/热力图/时间线遥测、多账号 OAuth 池与自动切号、macOS 三档全局规则引擎、Post-Compact Rehydration 及 `agy` CLI 工具。

---

## 基于上游 `v0.9.3` 的核心增强与修复

1. **独立 macOS 调度中心 / Web Notification 汉化运行时（[macos-notification-i18n.js](../src/runtime/macos-notification-i18n.js)、[install.js](../src/installer/install.js)、[cli.js](../src/cli/cli.js)、[live-host.js](../src/runtime/live-host.js)）**
   - 在渲染层仅通过 React 根容器 Fiber 幂等包裹 `services.core.notificationService.sendNotification`（并兜底代理 `window.Notification`），实时翻译发往 macOS 通知中心的 `Agent finished:`（→ `智能体已完成：`）、终端/URL/通用权限审批与智能体提问系统通知，完整保留对话标题、命令与 URL 原文，不再执行全页 DOM 扫描，整页界面汉化完全交由 Obsidian Prism 处理。
   - `queryLiveWindow` 仅探测 `window.__AGY_NOTIFICATION_I18N_HOOKED__`（`notificationI18nActive`）；`modules.json` 使用 `modules.notificationI18n` 开关，并在客户端设置页中提供独立热切换开关。
2. **macOS `ShipIt` 自动更新重启后自动恢复挂载（[cli.js](../src/cli/cli.js)）**
   - 在 `runWatchDaemon` 中增加 `readMacAppBundleVersion` 与 `isMacShipItUpdating`，当检测到 `com.google.antigravity.ShipIt` 正在安装官方更新时暂停退出等待（最长 90s）。
   - 新版客户端以原生无 CDP 端口重开后，带 `--relaunch` 运行的守护进程等待窗口稳定，再自动切回 `--remote-debugging-port` 重新挂载看板与汉化。
3. **修复 `Cmd + Q` 退出被误判并自动重开两次的问题（[cli.js](../src/cli/cli.js)）**
   - 修复外置 `live-host`（`.live-session.json` / `discoverySource: 'live_session'`）短暂停留引发的 `cdpEnabled === false` 误判。
   - 仅在存在真实 `ShipIt` 更新或版本号变更信号且二次确认宿主进程持续运行（并显式传 `autoLaunch: false`）时才执行重挂，正常 `Cmd + Q` 退出 1 次即彻底关闭。
4. **修复独立 `live-host` 模式下 OAuth 登录添加账号 120 秒超时（[meter-accounts.js](../src/core/meter-accounts.js)）**
   - 在非 Electron 主进程环境（`live-host`）中调用 `require('electron').shell.openExternal` 会静默失败，导致授权链接无法在浏览器弹出。
   - 新增操作系统浏览器拉起兜底（macOS 调用 `/usr/bin/open` 打开 Google OAuth 链接）。
5. **修复 Homebrew `agy` CLI 包装脚本误判（[meter-enhance.js](../src/installer/meter-enhance.js)、[meter-context-unlock.js](../src/installer/meter-context-unlock.js)）**
   - `/opt/homebrew/bin/agy` 为 bash 包装脚本而非直接的 Mach-O 二进制，上游扫描会将其报为 `partial_mismatch` / 解析失败。
   - 新增 Homebrew shell 包装脚本穿透解析，自动定位真实的 arm64 Mach-O 二进制路径。
7. **macOS Python 路径稳定性与 Node 26 / 跨平台兼容性修复**（同原第 7 项）
   - `resolvePython`、[update-engine.js](../src/core/update-engine.js)、[meter-rehydrate.js](../src/installer/meter-rehydrate.js)、[meter-cli-adapter.js](../src/cli/meter-cli-adapter.js) 相关路径与代理 TLS 兼容性修复。
6. （原第 7 项 Python 路径与 TLS 修复）[python-resolver.js](../src/core/python-resolver.js)、[update-engine.js](../src/core/update-engine.js)、[meter-rehydrate.js](../src/installer/meter-rehydrate.js)、[meter-cli-adapter.js](../src/cli/meter-cli-adapter.js) 相关兼容性修复。
8. **修复非设置类 `[role="dialog"]`（归档会话 Toast）误挂载 `Context Meter` 导航项（[src/renderer/host-settings.js](../src/renderer/host-settings.js)）**
   - 收紧 `findHostSettingsTargets` 与 `findBrowserAnchorButton` 的弹窗与锚点校验：排除关闭按钮 `×` 与 Toast/状态通知弹窗，无显式设置标识时要求至少命中 2 个设置分类按钮，彻底避免将 `Context Meter` 插入归档会话 Toast 标题行造成文字竖排挤坏。
9. **macOS 免改盘「回答与工具使用规则」三档全局规则切换（[global-rules.js](../src/core/global-rules.js)、[live-host.js](../src/runtime/live-host.js)、[main.js](../src/renderer/main.js)、[context-settings-ui.js](../src/renderer/context-settings-ui.js)）**
   - 在 macOS 免改盘模式下，将 `/enhance-status`、`/enhance-apply`、`/enhance-restore` 切换为 `mode: 'global_rules'`，以 `~/.gemini/config/rules/anti-hallucination-guardrails.md` 为唯一托管文件，提供 **0 档（仅个人规则）/ 1 档（轻度防幻觉）/ 2 档（严格防幻觉与工具契约）** 三档切换。
   - 完整保留用户手写的 `user-global-preferences.md`、`workspace-output-location.md` 与 `/Applications/Antigravity.app` 官方签名（自动隐藏依赖二进制改写的 3/4 档与中文标题开关），变更下一轮对话即时生效。

---

## 配套 macOS 工具（[macos-setup/](.)）

- [install-macos-launcher.sh](./install-macos-launcher.sh)：一键生成 `/Applications/Antigravity 启动器.app`、桌面快捷入口、可选配置 `agy` 状态栏与防幻觉全局规则。
- [uninstall-macos-launcher.sh](./uninstall-macos-launcher.sh)：停止守护进程并移除启动器及状态栏包装脚本。
- [rules/anti-hallucination-guardrails.md](./rules/anti-hallucination-guardrails.md)：安全替代二进制 4 档防幻觉改写的原生 Antigravity 全局规则模板（零改盘、不破坏签名）。
