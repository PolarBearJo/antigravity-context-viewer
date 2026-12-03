#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

WITH_CLI=0
WITH_RULE=0
NO_DESKTOP=0

usage() {
  cat <<'EOF'
用法: ./macos-setup/install-macos-launcher.sh [选项]

选项:
  --with-cli     配置 agy CLI 终端状态栏 (~/.local/bin/agy-context-statusline 及 ~/.gemini/antigravity-cli/settings.json)
  --with-rule    安装安全版防幻觉全局规则 (~/.gemini/config/rules/anti-hallucination-guardrails.md)
  --all          同时启用 --with-cli 与 --with-rule
  --no-desktop   不在桌面创建「Antigravity 启动器.app」快捷入口
  -h, --help     显示本帮助信息
EOF
}

for arg in "$@"; do
  case "$arg" in
    --with-cli)
      WITH_CLI=1
      ;;
    --with-rule)
      WITH_RULE=1
      ;;
    --all)
      WITH_CLI=1
      WITH_RULE=1
      ;;
    --no-desktop)
      NO_DESKTOP=1
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "❌ 未知参数: $arg" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "❌ 本脚本仅适用于 macOS。Linux / Windows 请参阅 README.md。" >&2
  exit 1
fi

if [[ ! -f "${REPO_DIR}/cli.js" ]]; then
  echo "❌ 未在 ${REPO_DIR} 找到 cli.js，请确认仓库完整。" >&2
  exit 1
fi

NODE_BIN=""
for candidate in "$(command -v node 2>/dev/null || true)" /opt/homebrew/bin/node /usr/local/bin/node; do
  if [[ -n "${candidate}" && -x "${candidate}" ]]; then
    if "${candidate}" -e 'const [M, m] = process.versions.node.split(".").map(Number); if (M < 22 || (M === 22 && m < 4)) process.exit(1);' 2>/dev/null; then
      NODE_BIN="${candidate}"
      break
    fi
  fi
done
if [[ -z "${NODE_BIN}" || ! -x "${NODE_BIN}" ]]; then
  echo "❌ 未找到满足要求的 Node.js (>= 22.4)。请先安装或升级 Node.js（例如: brew install node）。" >&2
  exit 1
fi

AG_APP="/Applications/Antigravity.app"
if [[ ! -d "${AG_APP}" ]]; then
  echo "⚠️ 未在 ${AG_APP} 找到 Antigravity 客户端，启动器仍会生成，但请确认已安装官方客户端。"
fi

LAUNCHER_APP="/Applications/Antigravity 启动器.app"
CONTENTS_DIR="${LAUNCHER_APP}/Contents"
MACOS_DIR="${CONTENTS_DIR}/MacOS"
RES_DIR="${CONTENTS_DIR}/Resources"
LOG_FILE="${HOME}/Library/Logs/antigravity-context-meter.log"

mkdir -p "${MACOS_DIR}" "${RES_DIR}" "${HOME}/Library/Logs"

# 优先使用本仓库原创黑曜石棱镜图标，缺失时再回退复用本机官方应用图标
ICON_SRC=""
CUSTOM_ICON="${SCRIPT_DIR}/assets/AppIcon.icns"
if [[ -f "${CUSTOM_ICON}" ]]; then
  ICON_SRC="${CUSTOM_ICON}"
elif [[ -d "${AG_APP}/Contents/Resources" ]]; then
  if [[ -f "${AG_APP}/Contents/Resources/icon.icns" ]]; then
    ICON_SRC="${AG_APP}/Contents/Resources/icon.icns"
  else
    ICON_SRC="$(find "${AG_APP}/Contents/Resources" -maxdepth 1 -name '*.icns' | head -n 1 || true)"
  fi
fi
if [[ -n "${ICON_SRC}" && -f "${ICON_SRC}" ]]; then
  cp "${ICON_SRC}" "${RES_DIR}/AppIcon.icns"
fi

cat > "${CONTENTS_DIR}/Info.plist" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>zh_CN</string>
  <key>CFBundleDisplayName</key>
  <string>Antigravity 启动器</string>
  <key>CFBundleExecutable</key>
  <string>launcher</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>com.local.antigravity-context-meter-launcher</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Antigravity 启动器</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
EOF

cat > "${MACOS_DIR}/launcher" <<EOF
#!/bin/sh
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
unset ELECTRON_RUN_AS_NODE
unset ANTIGRAVITY_AGENT ANTIGRAVITY_CONVERSATION_ID ANTIGRAVITY_LS_ADDRESS ANTIGRAVITY_VSCODE_HOST ANTIGRAVITY_CLI_ALIAS

CLI="${REPO_DIR}/cli.js"
NODE="${NODE_BIN}"
EOF

cat >> "${MACOS_DIR}/launcher" <<'LAUNCHER_EOF'
mkdir -p "${HOME}/Library/Logs"

ACM_UID="$(/usr/bin/id -u 2>/dev/null || true)"
ACM_LABEL="com.antigravity.context-meter.watch-runner"
ACM_PLIST="${HOME}/Library/LaunchAgents/${ACM_LABEL}.plist"
if [ -n "$ACM_UID" ]; then
  if ! /bin/launchctl kickstart "gui/${ACM_UID}/${ACM_LABEL}" >/dev/null 2>&1; then
    if [ -f "$ACM_PLIST" ]; then
      /bin/launchctl bootstrap "gui/${ACM_UID}" "$ACM_PLIST" >/dev/null 2>&1 || true
      /bin/launchctl kickstart "gui/${ACM_UID}/${ACM_LABEL}" >/dev/null 2>&1 || true
    fi
  fi
fi

if /usr/bin/pgrep -f "/Applications/Antigravity.app/Contents/MacOS/Antigravity.*--remote-debugging-port" >/dev/null 2>&1; then
  /usr/bin/open -a "/Applications/Antigravity.app"
fi
LAUNCHER_EOF

chmod 755 "${MACOS_DIR}/launcher"

LAUNCH_AGENTS_DIR="${HOME}/Library/LaunchAgents"
WATCH_LABEL="com.antigravity.context-meter.watch-runner"
WATCH_PLIST="${LAUNCH_AGENTS_DIR}/${WATCH_LABEL}.plist"
LEGACY_WATCH_PLIST="${HOME}/Library/Application Support/AntigravityContextMeter/watch-runner.plist"
mkdir -p "${LAUNCH_AGENTS_DIR}" "${HOME}/Library/Logs"
rm -f "${LEGACY_WATCH_PLIST}" 2>/dev/null || true

"${NODE_BIN}" - "${WATCH_PLIST}" "${WATCH_LABEL}" "${NODE_BIN}" "${REPO_DIR}" "${LOG_FILE}" <<'PLIST_EOF'
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const [plistPath, label, nodeBin, repoDir, logFile] = process.argv.slice(2);
const esc = s => String(s)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');
const plist = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
  '<plist version="1.0">',
  '<dict>',
  '  <key>Label</key>',
  `  <string>${esc(label)}</string>`,
  '  <key>ProgramArguments</key>',
  '  <array>',
  `    <string>${esc(nodeBin)}</string>`,
  `    <string>${esc(path.join(repoDir, 'cli.js'))}</string>`,
  '    <string>watch</string>',
  '    <string>--relaunch</string>',
  '  </array>',
  '  <key>WorkingDirectory</key>',
  `  <string>${esc(repoDir)}</string>`,
  '  <key>EnvironmentVariables</key>',
  '  <dict>',
  '    <key>PATH</key>',
  '    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>',
  '  </dict>',
  '  <key>RunAtLoad</key>',
  '  <false/>',
  '  <key>KeepAlive</key>',
  '  <false/>',
  '  <key>AbandonProcessGroup</key>',
  '  <true/>',
  '  <key>StandardOutPath</key>',
  `  <string>${esc(logFile)}</string>`,
  '  <key>StandardErrorPath</key>',
  `  <string>${esc(logFile)}</string>`,
  '</dict>',
  '</plist>',
  ''
].join('\n');
fs.writeFileSync(plistPath, plist, 'utf8');
PLIST_EOF

if [[ "${AG_METER_TEST_MODE:-0}" != "1" ]]; then
  "${NODE_BIN}" "${REPO_DIR}/cli.js" stop-watch >/dev/null 2>&1 || true
  UID_NUM="$(/usr/bin/id -u)"
  /bin/launchctl bootout "gui/${UID_NUM}/${WATCH_LABEL}" >/dev/null 2>&1 || true
  for _try in 1 2 3 4 5; do
    if /bin/launchctl bootstrap "gui/${UID_NUM}" "${WATCH_PLIST}" >/dev/null 2>&1; then
      break
    fi
    /bin/sleep 0.3
  done
fi

LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
if [[ -x "${LSREGISTER}" ]]; then
  "${LSREGISTER}" -f "${LAUNCHER_APP}" >/dev/null 2>&1 || true
fi
touch "${LAUNCHER_APP}"
echo "✅ 已安装启动器: ${LAUNCHER_APP}"

# 仅在 modules.json 尚不存在时初始化默认免改盘通知汉化配置，不覆盖用户已有偏好
STATE_DIR="${HOME}/Library/Application Support/AntigravityContextMeter"
MODULES_FILE="${STATE_DIR}/modules.json"
if [[ ! -f "${MODULES_FILE}" ]]; then
  mkdir -p "${STATE_DIR}"
  cat > "${MODULES_FILE}" <<'EOF'
{
  "schemaVersion": "0.8.8",
  "modules": {
    "meter": {
      "enabled": true
    },
    "notificationI18n": {
      "enabled": true,
      "language": "zh-CN"
    }
  }
}
EOF
  echo "✅ 已初始化默认插件配置（开启独立 macOS 通知中心汉化）: ${MODULES_FILE}"
fi

# 桌面快捷入口
if [[ "${NO_DESKTOP}" -eq 0 ]]; then
  DESKTOP_LINK="${HOME}/Desktop/Antigravity 启动器.app"
  if ln -sfn "${LAUNCHER_APP}" "${DESKTOP_LINK}" 2>/dev/null; then
    echo "✅ 已创建桌面快捷入口: ${DESKTOP_LINK}"
  else
    echo "⚠️ 未能写入桌面快捷方式（可能是 macOS 桌面文件夹权限限制），可直接从 /Applications 启动或手动制作替身。"
  fi
fi

# 可选：agy CLI 状态栏
if [[ "${WITH_CLI}" -eq 1 ]]; then
  BIN_DIR="${HOME}/.local/bin"
  STATUS_WRAPPER="${BIN_DIR}/agy-context-statusline"
  mkdir -p "${BIN_DIR}"
  cat > "${STATUS_WRAPPER}" <<EOF
#!/bin/sh
exec "${NODE_BIN}" "${REPO_DIR}/cli.js" statusline "\$@"
EOF
  chmod 755 "${STATUS_WRAPPER}"

  CLI_CFG_DIR="${HOME}/.gemini/antigravity-cli"
  CLI_CFG_FILE="${CLI_CFG_DIR}/settings.json"
  mkdir -p "${CLI_CFG_DIR}"
  if [[ -f "${CLI_CFG_FILE}" && ! -f "${CLI_CFG_FILE}.bak" ]]; then
    cp "${CLI_CFG_FILE}" "${CLI_CFG_FILE}.bak"
  fi
  "${NODE_BIN}" -e '
const fs = require("fs");
const cfgFile = process.argv[1];
const wrapper = process.argv[2];
let cfg = {};
if (fs.existsSync(cfgFile)) {
  try {
    cfg = JSON.parse(fs.readFileSync(cfgFile, "utf8")) || {};
  } catch (e) {
    console.error("❌ 无法解析现有 settings.json:", e.message);
    process.exit(1);
  }
}
cfg.statusLine = {
  type: "command",
  command: wrapper,
  enabled: true,
  stack_with_default: true
};
fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2) + "\n", "utf8");
' "${CLI_CFG_FILE}" "${STATUS_WRAPPER}"
  echo "✅ 已配置 agy CLI 状态栏: ${STATUS_WRAPPER} & ${CLI_CFG_FILE}"
fi

# 可选：安全防幻觉全局规则
if [[ "${WITH_RULE}" -eq 1 ]]; then
  RULES_DIR="${HOME}/.gemini/config/rules"
  RULE_SRC="${SCRIPT_DIR}/rules/anti-hallucination-guardrails.md"
  RULE_DST="${RULES_DIR}/anti-hallucination-guardrails.md"
  mkdir -p "${RULES_DIR}"
  cp "${RULE_SRC}" "${RULE_DST}"
  echo "✅ 已安装安全防幻觉全局规则: ${RULE_DST}"
fi

echo ""
echo "🎉 安装完成！日常使用请直接双击「Antigravity 启动器.app」，官方自动更新与签名校验均不受影响。"
