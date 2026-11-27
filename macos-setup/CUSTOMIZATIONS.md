# macOS 免改盘定制与修复说明

本仓库基于上游 [`elviscjn-cjn/antigravity-context-viewer`](https://github.com/elviscjn-cjn/antigravity-context-viewer)（`v0.9.3`，commit `c057717`，MIT License）进行本地化适配，重点解决 macOS `ElectronAsarIntegrity`（SHA256）与 Apple 官方签名保护下无法持久化修改 `app.asar` / `language_server` 的问题。

所有改动均**不触碰 `/Applications/Antigravity.app` 磁盘文件**，完整保留 Google 官方签名与 `Squirrel.Mac` 自动更新能力。

---

## 基于上游 `v0.9.3` 的 6 项核心增强与修复

1. **免改盘 CDP 客户端简体中文化（[install.js](../install.js)、[cli.js](../cli.js)、[live-host.js](../live-host.js)）**
   - 将仓库内置 MIT 版简体中文词典（[i18n/zh-CN.json](../i18n/zh-CN.json)）与运行时（[i18n/i18n-runtime.js](../i18n/i18n-runtime.js)）接入 `watch` 的 CDP 热注入流程，窗口刷新或新开时幂等重注。
   - `queryLiveWindow` 与 `runWatchDaemon` 联合探测 `window.__AGY_I18N_INITIALIZED__`（`chineseActive`）；`live-host.js` 放开 macOS 免改盘模式下的面板语言开关。
2. **macOS `ShipIt` 自动更新重启后自动恢复挂载（[cli.js](../cli.js)）**
   - 在 `runWatchDaemon` 中增加 `readMacAppBundleVersion` 与 `isMacShipItUpdating`，当检测到 `com.google.antigravity.ShipIt` 正在安装官方更新时暂停退出等待（最长 90s）。
   - 新版客户端以原生无 CDP 端口重开后，带 `--relaunch` 运行的守护进程等待窗口稳定，再自动切回 `--remote-debugging-port` 重新挂载看板与汉化。
3. **修复 `Cmd + Q` 退出被误判并自动重开两次的问题（[cli.js](../cli.js)）**
   - 修复外置 `live-host`（`.live-session.json` / `discoverySource: 'live_session'`）短暂停留引发的 `cdpEnabled === false` 误判。
   - 仅在存在真实 `ShipIt` 更新或版本号变更信号且二次确认宿主进程持续运行（并显式传 `autoLaunch: false`）时才执行重挂，正常 `Cmd + Q` 退出 1 次即彻底关闭。
4. **修复独立 `live-host` 模式下 OAuth 登录添加账号 120 秒超时（[meter-accounts.js](../meter-accounts.js)）**
   - 在非 Electron 主进程环境（`live-host`）中调用 `require('electron').shell.openExternal` 会静默失败，导致授权链接无法在浏览器弹出。
   - 新增操作系统浏览器拉起兜底（macOS 调用 `/usr/bin/open` 打开 Google OAuth 链接）。
5. **修复 `/predict-next-prompt` 路由白名单遗漏导致的 403 错误（[live-host.js](../live-host.js)）**
   - 在 `ALLOWED_ROUTES` 中补充 `'/predict-next-prompt'`。
6. **修复 Homebrew `agy` CLI 包装脚本误判（[meter-enhance.js](../meter-enhance.js)、[meter-context-unlock.js](../meter-context-unlock.js)）**
   - `/opt/homebrew/bin/agy` 为 bash 包装脚本而非直接的 Mach-O 二进制，上游扫描会将其报为 `partial_mismatch` / 解析失败。
   - 新增 Homebrew shell 包装脚本穿透解析，自动定位真实的 arm64 Mach-O 二进制路径。

---

## 配套 macOS 工具（[macos-setup/](.)）

- [install-macos-launcher.sh](./install-macos-launcher.sh)：一键生成 `/Applications/Antigravity 启动器.app`、桌面快捷入口、可选配置 `agy` 状态栏与防幻觉全局规则。
- [uninstall-macos-launcher.sh](./uninstall-macos-launcher.sh)：停止守护进程并移除启动器及状态栏包装脚本。
- [rules/anti-hallucination-guardrails.md](./rules/anti-hallucination-guardrails.md)：安全替代二进制 4 档防幻觉改写的原生 Antigravity 全局规则模板（零改盘、不破坏签名）。
