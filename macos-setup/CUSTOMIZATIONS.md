# macOS 免改盘定制与修复说明

本仓库基于上游 [`elviscjn-cjn/antigravity-context-viewer`](https://github.com/elviscjn-cjn/antigravity-context-viewer)（`v0.9.5`，commit `63539ac`，MIT License）进行本地化适配，重点解决 macOS `ElectronAsarIntegrity`（SHA256）与 Apple 官方签名保护下无法持久化修改 `app.asar` / `language_server` 的问题。

所有改动均**不触碰 `/Applications/Antigravity.app` 磁盘文件**，完整保留 Google 官方签名与 `Squirrel.Mac` 自动更新能力。

---

## Obsidian Prism 协同架构（方案 B · 运行时伴侣隔离）

为配合 **Obsidian Prism**（光学主题、整页汉化、下一句预测与工作台美化）并保留上游 `v0.9.5` 全量核心代码与完整测试兼容性，当前分支采用 **方案 B（运行时伴侣模式）**：

- **自动伴侣识别（`prismCompanionMode`）**：在 macOS 上通过 [install.js](../install.js) 检测到本地存在 [macos-setup/attach-prism-launcher.sh](./attach-prism-launcher.sh) 与 [macos-notification-i18n.js](../macos-notification-i18n.js) 时，自动注入 `window.__AGContextMeterHotReloadContext.prismCompanionMode = true`。
- **界面无重叠自动退让（[src/renderer/main.js](../src/renderer/main.js)）**：
  - 伴侣模式下自动禁用重叠项：输入框底部状态栏 `#composer-status-bar`、下一句预测 `nextPromptEnabled`、侧栏账号控件 `sidebarAccountCtrl`、菜单栏主题三态开关 `ensureMenuBarThemeSwitch`、以及推荐预设中的客户端语言切换；
  - 默认以顶栏极简环形胶囊配合每轮回复尾部统计角标展示，保留上下文用量/速率/TTFT/账本热力图/API 费用/多账号共享池/三档全局规则引擎以及上游 `v0.9.5` 的五槽位主窗胶囊与四视角切换等能力。
- **独立系统通知汉化（[macos-notification-i18n.js](../macos-notification-i18n.js)）**：
  - 无 DOM 扫描、无 `MutationObserver`，仅通过 React Fiber 包裹 `notificationService.sendNotification` 与 `window.Notification`，不写入 `__AGY_I18N_INITIALIZED__` / `__AGY_I18N_CONFIG__` / `__AGY_I18N_DATA__`，避免触发 Prism Auto-Yield；
  - `cli.js` 在 `darwin` 且存在 `macos-notification-i18n.js` 时优先采用该轻量通知汉化而不注入全页 DOM 词典。
- **自定义构建更新拦截保护（[live-host.js](../live-host.js)）**：
  - 当检测到为 Prism 自定义伴侣构建时，`/check-update` 与 `/apply-update` 自动阻止线上标准包覆盖下载，避免冲掉本地伴侣运行时与通知汉化扩展。

---

## 基于上游 `v0.9.5` 的增强与修复清单

1. **独立 macOS 调度中心 / Web Notification 汉化运行时（[macos-notification-i18n.js](../macos-notification-i18n.js)、[install.js](../install.js)、[cli.js](../cli.js)、[live-host.js](../live-host.js)）**
   - 实时翻译发往 macOS 通知中心的 `Agent finished:`（→ `智能体已完成：`）、终端/URL/通用权限审批与智能体提问系统通知，保留对话标题、命令与 URL 原文；
   - `queryLiveWindow` 探测 `window.__AGY_NOTIFICATION_I18N_HOOKED__`（`notificationI18nActive`）。
2. **macOS 免改盘「回答与工具使用规则」三档全局规则切换（[global-rules.js](../global-rules.js)、[live-host.js](../live-host.js)、[meter-main.js](../meter-main.js)、[src/renderer/main.js](../src/renderer/main.js)、[src/renderer/context-settings-ui.js](../src/renderer/context-settings-ui.js)）**
   - 在 macOS 免改盘模式下，将 `/enhance-status`、`/enhance-apply`、`/enhance-restore` 与 Electron IPC 路由切换为 `mode: 'global_rules'`，以 `~/.gemini/config/rules/anti-hallucination-guardrails.md` 为唯一托管文件，提供 **0 档（仅个人规则）/ 1 档（轻度防幻觉）/ 2 档（严格防幻觉与工具契约）** 三档切换；
   - 完整保留用户手写的 `user-global-preferences.md`、`workspace-output-location.md` 与 `/Applications/Antigravity.app` 官方签名，下一轮对话即时生效。
3. **macOS 系统代理与环境变量回退探测（[meter-proxy.js](../meter-proxy.js)）**
   - 新增 `parseMacScutilProxyOutput`、`detectEnvProxyConfig` 与带 15 秒缓存的 `detectMacSystemProxy`；
   - 在插件显式代理未启用时自动兼容 macOS `scutil --proxy`（含 `ExceptionsList` 绕过匹配）与环境变量 `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY`，同时确保显式插件配置优先级最高。
4. **账号与共享池 6 项修复（[meter-accounts.js](../meter-accounts.js)、[src/renderer/main.js](../src/renderer/main.js)、[src/renderer/i18n.js](../src/renderer/i18n.js)）**
   - 修复网络超时 `httpStatus: null` 被误格式化为 `HTTP 0` 的问题（新增 `normalizeOptionalHttpStatus`，前端仅当状态码 > 0 时展示）；
   - 修复历史 `g1-pro-tier` 等 tierId 格式化兜底（展示为 `Google AI Pro`）与自动切号候选人数文案（`候选 N 个`）；
   - 新增同 PID 免改盘手动切号后重启核验支持（`manualRestartEmailSwitched`）与手动重启提示文案（`liveModeManualRestartHint`）；
   - 优化单账号刷新失败时的顶部红框提示，改为引导查看下方对应账号卡片（`refreshSingleFailed`），避免重复刷屏。
5. **macOS 安装与运行态集成（[meter-collector.js](../meter-collector.js)、[scripts/package-release.js](../scripts/package-release.js)）**
   - 将 `macos-notification-i18n.js` 与 `global-rules.js` 纳入 `LIVE_RUNTIME_FILES` 与 `COMMON_FILES` 清单，并通过 `scripts/check-release-manifest.js` 完整性校验。

---

## 配套 macOS 工具（[macos-setup/](.)）

- [install-all.sh](./install-all.sh)：一条命令从上游现场拉取 Obsidian Prism 并挂载本伴侣插件、CLI 状态栏与全局规则（不捆绑任何 GPL-3.0 源码）。
- [attach-prism-launcher.sh](./attach-prism-launcher.sh)：为已安装的 `Antigravity Prism.app` 绑定/解绑伴侣守护进程并套用原创图标。
- [install-macos-launcher.sh](./install-macos-launcher.sh)：独立生成 `/Applications/Antigravity 启动器.app`、桌面快捷入口、可选配置 `agy` 状态栏与全局规则。
- [uninstall-macos-launcher.sh](./uninstall-macos-launcher.sh)：停止守护进程并移除启动器及状态栏包装脚本。
- [rules/anti-hallucination-guardrails.md](./rules/anti-hallucination-guardrails.md)：安全替代二进制改写的原生 Antigravity 全局规则模板（不修改应用包签名）。
