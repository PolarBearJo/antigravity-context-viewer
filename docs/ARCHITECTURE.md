# Antigravity Context Viewer 架构说明

本项目采用清晰的分层目录结构，同时在仓库根目录保留兼容入口（`cli.js`）与渲染层构建产物（`meter-renderer.js`），以确保外部启动器（`/Applications/Antigravity 启动器.app`）、`agy` CLI 状态栏及免改盘运行态（`live-runtime`）无缝衔接。

---

## 目录分层

```text
.
├── cli.js                        # 根目录兼容入口壳，转发至 src/cli/cli.js
├── meter-renderer.js             # 由 scripts/build-renderer.js 生成的渲染层单文件包
├── attachment_scan.py            # Python 附件（Office/PDF/图像）深度解析脚本
├── package.json                  # 项目元数据、bin 与 npm scripts
├── src/
│   ├── cli/                      # CLI 命令、守护进程与终端监控
│   │   ├── cli.js                # CLI 主入口与 watch 守护循环
│   │   ├── watch-lock.js         # watch PID/meta 锁管理、进程探活与 live-host 桥接清理
│   │   ├── meter-cli-launcher.js # agy CLI 探测、多账号隔离启动与窗口定位
│   │   ├── meter-cli-monitor.js  # CLI 会话用量/历史/状态栏采集
│   │   ├── meter-cli-adapter.js  # agy 启动链路与 statusLine 配置适配器
│   │   ├── meter-cli-companion.js# CLI 终端伴随进程管理
│   │   ├── meter-cli-ui.js       # 独立浏览器看板（127.0.0.1 HTTP 服务）
│   │   └── runtime-check.js      # CDP 运行时诊断快照工具
│   ├── runtime/                  # 免改盘热运行、守护桥接与配置中心
│   │   ├── runtime-manifest.js   # 单一事实源：ASAR / live-runtime / watch / 发布文件清单
│   │   ├── live-host.js          # 本地 HTTP+Token 桥接服务（替代免改盘下的 Electron IPC）
│   │   ├── local-api.js          # 宿主 CSRF/端口发现与纯 Node RFC6455 CDP 客户端
│   │   ├── autostart.js          # 跨平台开机自启（LaunchAgent / 注册表）
│   │   ├── host-recovery.js      # 宿主更新覆盖探测与无损恢复状态机
│   │   └── modules-config.js     # 模块开关配置（modules.json）、文件锁与 BuildId 校验
│   ├── core/                     # 数据采集、计价配额、账号池与在线更新引擎
│   │   ├── meter-core.js         # 纯函数内核：Token/费用/速度/趋势图计算与协议解析
│   │   ├── meter-collector.js    # 会话扫描、账本入账、配额采集与历史 Worker 调度
│   │   ├── python-resolver.js    # 跨平台 Python 解释器探测（优先系统/Homebrew 稳定路径）
│   │   ├── image-meta.js         # PNG/GIF/BMP/WebP/JPEG 尺寸解析缓存与 Token 估算
│   │   ├── update-engine.js      # GitHub Releases 探测、代理隧道下载、SHA-256 校验与热更新
│   │   ├── meter-storage.js      # 原子 JSON 读写与跨进程文件锁
│   │   ├── meter-proxy.js        # 代理 URL 解析、HTTP CONNECT / SOCKS5 隧道与环境变量构建
│   │   ├── meter-accounts.js     # 多账号 OAuth 凭证管理、分账本隔离与自动切号策略
│   │   ├── meter-next-prompt.js  # 下一句输入预测建议生成
│   │   └── global-rules.js       # macOS 免改盘三档全局规则引擎（~/.gemini/config/rules/ 托管）
│   ├── installer/                # ASAR 注入/还原、原生二进制增强与 Hook 管理
│   │   ├── install.js            # ASAR 安装器与 CDP 热注入（tryHotInjectDetailed）
│   │   ├── restore.js            # 原位手术刀卸载与备份校验还原
│   │   ├── asar-engine.js        # 零依赖内置 Electron ASAR 解包/封包引擎
│   │   ├── modular-installer.js  # utils/preload 注入片段与对称清洗规则
│   │   ├── macos-binary-utils.js # macOS ElectronAsarIntegrity / 代码签名与 Mach-O 检查
│   │   ├── meter-main.js         # Electron 主进程 IPC 桥接（仅写盘模式）
│   │   ├── meter-enhance.js      # 语言服务二进制增强（非 macOS 签名保护场景）
│   │   ├── meter-context-unlock.js # 上下文上限解锁状态探测与补丁引擎
│   │   └── meter-rehydrate.js    # Post-Compact Rehydration Hook 部署与 Python 探测
│   ├── renderer/                 # 前端渲染层源码（由 scripts/build-renderer.js 打包）
│   │   ├── main.js               # 渲染层主控、面板挂载、轮询与状态机
│   │   ├── host-settings.js      # Antigravity 原生设置侧栏融合控制器
│   │   ├── context-settings-ui.js# 原生风格设置页 Shadow DOM 组件
│   │   └── ...                   # colors / dropdown / heatmap / dashboard-grid / i18n 等组件
│   └── i18n/                     # 简体中文界面词典与运行时镜像
├── tests/                        # 全部自动化测试套件（42 个 Node 测试 + Python 扫描单测）
├── scripts/                      # 构建、清单校验、发布打包与 CI 辅助脚本
├── macos-setup/                  # macOS 免改盘启动器安装/卸载脚本与防幻觉规则模板
├── i18n/                         # 随包分发的简体中文词典与运行时
├── rehydrate/                    # 上下文压缩恢复 Python Hook 脚本
└── unlock/                       # 上下文解锁辅助说明与离线工具
```

---

## 单一事实源清单（`src/runtime/runtime-manifest.js`）

所有涉及模块清单的流程均从 [runtime-manifest.js](../src/runtime/runtime-manifest.js) 统一读取，避免多处硬编码失步：
- `ASAR_ADDITIONS` -> 供 `src/installer/install.js` 与 `src/installer/restore.js` 打包/剥离 ASAR `dist/` 内容（同时写入 `dist/meter-main.js` 与 `dist/modules-config.js` 薄桥接以兼容宿主注入锚点）。
- `LIVE_RUNTIME_FILES` -> 供 `src/core/update-engine.js` 的 `syncLiveRuntimeBundle()` 与 `stageLiveUpdate()` 同步完整热运行环境。
- `WATCH_BUNDLE_FILES` / `HOST_CORE_BUILD_FILES` -> 供 `getWatchBundleBuildId()` 与 `getHostCoreBuildId()` 计算版本一致但源码变化时的热重载指纹。
- `RELEASE_COMMON_FILES` -> 供 `scripts/package-release.js` 构建 6 平台发布压缩包，并由 `scripts/check-release-manifest.js` 在测试/打包前强制校验完整性。

---

## macOS 免改盘数据流（Zero-Patch CDP）

```text
Antigravity 启动器.app
   │
   ▼  detached 启动
src/cli/cli.js (watch --relaunch) ──▶ src/cli/watch-lock.js (锁/BuildId/ShipIt 守护)
   │
   ├─ 1. 拉起官方 /Applications/Antigravity.app --remote-debugging-port=58321（不改盘、保留官方签名）
   ├─ 2. syncLiveRuntimeBundle() 将运行时同步至 ~/Library/Application Support/AntigravityContextMeter/live-runtime/
   ├─ 3. 启动 src/runtime/live-host.js 本地 HTTP+Token 桥接服务（替代 Electron IPC）
   └─ 4. 通过 src/runtime/local-api.js CDP WebSocket 向窗口热注入：
         ├─ window.__AGContextMeterLive (port + token + origins)
         ├─ src/core/meter-core.js + meter-renderer.js (看板 + 原生设置页融合)
         └─ i18n/zh-CN.json + i18n/i18n-runtime.js (可选简体中文界面汉化)
```
