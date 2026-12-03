#!/usr/bin/env bash
set -euo pipefail

# Independent external companion hook for Obsidian Prism's macOS launcher.
# Contains zero Obsidian Prism source code or assets (strict MIT / GPL-3.0 separation).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

PRISM_APP=""
DETACH=0
WITH_CLI=0
WITH_RULE=0
NO_ICON=0

usage() {
  cat <<'EOF'
用法: ./macos-setup/attach-prism-launcher.sh [选项]

将精简版 antigravity-context-viewer 守护挂钩附加到 Obsidian Prism 的 macOS 启动器
（Antigravity Prism.app/Contents/MacOS/launch），实现统一启动并同时挂载两个插件。

选项:
  --prism-app <path>  指定 Antigravity Prism.app 路径（默认自动探测 ~/Applications 与 /Applications）
  --detach            仅无损移除本仓库注入的伴侣挂钩区块，保留 Obsidian Prism 原启动器
  --with-cli          配置 agy CLI 终端状态栏 (~/.local/bin/agy-context-statusline)
  --with-rule         安装安全版防幻觉全局规则 (~/.gemini/config/rules/anti-hallucination-guardrails.md)
  --all               同时启用 --with-cli 与 --with-rule
  --no-icon           跳过配置原创「黑曜石棱镜 × 发光圆环」应用图标
  -h, --help          显示本帮助信息
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --prism-app)
      if [[ $# -lt 2 || -z "${2:-}" ]]; then
        echo "❌ --prism-app 需要提供 .app 路径参数。" >&2
        exit 1
      fi
      PRISM_APP="$2"
      shift 2
      ;;
    --detach)
      DETACH=1
      shift
      ;;
    --with-cli)
      WITH_CLI=1
      shift
      ;;
    --with-rule)
      WITH_RULE=1
      shift
      ;;
    --all)
      WITH_CLI=1
      WITH_RULE=1
      shift
      ;;
    --no-icon)
      NO_ICON=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "❌ 未知参数: $1" >&2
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
for candidate in /opt/homebrew/bin/node /usr/local/bin/node "$(command -v node 2>/dev/null || true)"; do
  if [[ -n "${candidate}" && -x "${candidate}" ]]; then
    if "${candidate}" -e 'const [M, m] = process.versions.node.split(".").map(Number); if (M < 22 || (M === 22 && m < 4)) process.exit(1);' 2>/dev/null; then
      NODE_BIN="${candidate}"
      break
    fi
  fi
done
if [[ -z "${NODE_BIN}" ]]; then
  echo "❌ 未找到满足要求的 Node.js (>= 22.4)。请先安装或升级 Node.js（例如: brew install node）。" >&2
  exit 1
fi

if [[ -z "${PRISM_APP}" ]]; then
  for candidate in "${HOME}/Applications/Antigravity Prism.app" "/Applications/Antigravity Prism.app"; do
    if [[ -d "${candidate}" ]]; then
      PRISM_APP="${candidate}"
      break
    fi
  done
fi

if [[ -z "${PRISM_APP}" || ! -d "${PRISM_APP}" ]]; then
  echo "❌ 未找到 Obsidian Prism 启动器 (Antigravity Prism.app)。请先安装并部署 Obsidian Prism，或使用 --prism-app 指定路径。" >&2
  exit 1
fi

LAUNCH_SCRIPT="${PRISM_APP}/Contents/MacOS/launch"
if [[ ! -f "${LAUNCH_SCRIPT}" ]]; then
  echo "❌ 启动脚本不存在: ${LAUNCH_SCRIPT}" >&2
  exit 1
fi

"${NODE_BIN}" - "${LAUNCH_SCRIPT}" "${REPO_DIR}" "${NODE_BIN}" "${DETACH}" <<'NODE_EOF'
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const [launchPath, repoDir, nodeBin, detachFlag] = process.argv.slice(2);
const isDetach = detachFlag === '1';

const BEGIN_MARK = '# >>> antigravity-context-viewer companion >>>';
const END_MARK = '# <<< antigravity-context-viewer companion <<<';

function stripCompanionHooks(src) {
  let out = src;
  // 移除带起止标记的函数区块及其嵌入时前后各添加的分隔空行
  const blockRe = /\n# >>> antigravity-context-viewer companion >>>[\s\S]*?# <<< antigravity-context-viewer companion <<<\n/g;
  out = out.replace(blockRe, '');
  // 兜底移除异常残留的孤立起止区块
  const blockFallbackRe = /# >>> antigravity-context-viewer companion >>>[\s\S]*?# <<< antigravity-context-viewer companion <<<\r?\n?/g;
  out = out.replace(blockFallbackRe, '');
  // 移除插在 open 命令之前的调用行
  out = out.replace(/^[ \t]*start_context_viewer_watch\s+# antigravity-context-viewer companion hook\r?\n/gm, '');
  return out;
}

const original = fs.readFileSync(launchPath, 'utf8');
let nextContent = stripCompanionHooks(original);

if (!isDetach) {
  const block = [
    BEGIN_MARK,
    'start_context_viewer_watch() {',
    '  ACM_UID="$(/usr/bin/id -u 2>/dev/null || true)"',
    '  if [ -n "$ACM_UID" ]; then',
    '    /bin/launchctl kickstart "gui/${ACM_UID}/com.antigravity.context-meter.watch-runner" >/dev/null 2>&1 && return 0',
    '  fi',
    '  ACM_PLIST="${HOME}/Library/LaunchAgents/com.antigravity.context-meter.watch-runner.plist"',
    '  if [ -n "$ACM_UID" ] && [ -f "$ACM_PLIST" ]; then',
    '    /bin/launchctl bootstrap "gui/${ACM_UID}" "$ACM_PLIST" >/dev/null 2>&1 || true',
    '    /bin/launchctl kickstart "gui/${ACM_UID}/com.antigravity.context-meter.watch-runner" >/dev/null 2>&1 && return 0',
    '  fi',
    '  return 0',
    '}',
    END_MARK
  ].join('\n');

  const anchorUnset = /^unset ELECTRON_RUN_AS_NODE[^\n]*\n/m;
  const anchorSetEu = /^set -eu[^\n]*\n/m;
  if (anchorUnset.test(nextContent)) {
    nextContent = nextContent.replace(anchorUnset, m => `${m}\n${block}\n`);
  } else if (anchorSetEu.test(nextContent)) {
    nextContent = nextContent.replace(anchorSetEu, m => `${m}\n${block}\n`);
  } else {
    nextContent = nextContent.replace(/^#![^\n]*\n/, m => `${m}\n${block}\n`);
  }

  let hookedCalls = 0;
  nextContent = nextContent.replace(
    /(if \[ "\$HOST_STATE" = "cdp" \]; then[\s\S]*?\n)([ \t]*)(exec \/usr\/bin\/open -a "\$TARGET_APP"[^\n]*)/,
    (_all, prefix, indent, openCmd) => {
      hookedCalls++;
      return `${prefix}${indent}start_context_viewer_watch # antigravity-context-viewer companion hook\n${indent}${openCmd}`;
    }
  );
  nextContent = nextContent.replace(
    /^([ \t]*)(exec \/usr\/bin\/open [^\n]*--remote-debugging-port[^\n]*)/gm,
    (_all, indent, openCmd) => {
      hookedCalls++;
      return `${indent}start_context_viewer_watch # antigravity-context-viewer companion hook\n${indent}${openCmd}`;
    }
  );
  if (hookedCalls === 0) {
    console.error('❌ 未能在 Obsidian Prism launch 脚本中定位启动入口，未写入任何修改。');
    process.exit(1);
  }
}

const tmpPath = path.join(path.dirname(launchPath), `.launch.acm-tmp.${process.pid}`);
try {
  fs.writeFileSync(tmpPath, nextContent, { encoding: 'utf8', mode: 0o755 });
  const chk = spawnSync('/bin/sh', ['-n', tmpPath], { encoding: 'utf8' });
  if (chk.status !== 0) {
    throw new Error(`sh -n 语法校验失败: ${chk.stderr || chk.stdout || 'unknown'}`);
  }
  fs.chmodSync(tmpPath, 0o755);
  fs.renameSync(tmpPath, launchPath);
} catch (err) {
  try { fs.rmSync(tmpPath, { force: true }); } catch {}
  console.error(`❌ 写入失败: ${err.message}`);
  process.exit(1);
}
NODE_EOF

if [[ "${DETACH}" -eq 1 ]]; then
  echo "✅ 已从 ${LAUNCH_SCRIPT} 无损移除 antigravity-context-viewer 伴侣挂钩。"
  exit 0
fi

# 在终端作用域注册休眠型 LaunchAgent（RunAtLoad=false，开机不自启，仅供启动器 kickstart 唤醒以逃逸 .app RunningBoard 清理）
LAUNCH_AGENTS_DIR="${HOME}/Library/LaunchAgents"
WATCH_LABEL="com.antigravity.context-meter.watch-runner"
WATCH_PLIST="${LAUNCH_AGENTS_DIR}/${WATCH_LABEL}.plist"
LEGACY_WATCH_PLIST="${HOME}/Library/Application Support/AntigravityContextMeter/watch-runner.plist"
LOG_FILE="${HOME}/Library/Logs/antigravity-context-meter.log"

mkdir -p "${LAUNCH_AGENTS_DIR}" "${HOME}/Library/Logs"
rm -f "${LEGACY_WATCH_PLIST}" 2>/dev/null || true

"${NODE_BIN}" - "${WATCH_PLIST}" "${WATCH_LABEL}" "${NODE_BIN}" "${REPO_DIR}" "${LOG_FILE}" <<'PLIST_EOF'
'use strict';
const fs = require('node:fs');
const [plistPath, label, nodeBin, repoDir, logFile] = process.argv.slice(2);
const path = require('node:path');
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
  '    <string>--no-launch</string>',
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
  BOOT_OK=0
  for _try in 1 2 3 4 5; do
    if /bin/launchctl bootstrap "gui/${UID_NUM}" "${WATCH_PLIST}" >/dev/null 2>&1; then
      BOOT_OK=1
      break
    fi
    /bin/sleep 0.3
  done
  if [[ "${BOOT_OK}" -eq 0 ]]; then
    echo "⚠️ 未能立即预加载 ${WATCH_LABEL}（将在下次登录或手动重新安装时就绪）。"
  fi
fi

echo "✅ 已挂载统一启动器: ${PRISM_APP}"

CUSTOM_ICON="${SCRIPT_DIR}/assets/AppIcon.icns"
if [[ "${NO_ICON}" -eq 0 && -f "${CUSTOM_ICON}" ]]; then
  mkdir -p "${PRISM_APP}/Contents/Resources"
  cp "${CUSTOM_ICON}" "${PRISM_APP}/Contents/Resources/AppIcon.icns"
  touch "${PRISM_APP}"
  LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
  if [[ -x "${LSREGISTER}" ]]; then
    "${LSREGISTER}" -f "${PRISM_APP}" >/dev/null 2>&1 || true
  fi
  echo "✅ 已设置启动器原创图标: ${PRISM_APP}/Contents/Resources/AppIcon.icns"
fi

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

# 可选：安全防幻觉全局规则（不覆盖已有文件）
if [[ "${WITH_RULE}" -eq 1 ]]; then
  RULES_DIR="${HOME}/.gemini/config/rules"
  RULE_SRC="${SCRIPT_DIR}/rules/anti-hallucination-guardrails.md"
  RULE_DST="${RULES_DIR}/anti-hallucination-guardrails.md"
  if [[ -f "${RULE_SRC}" ]]; then
    mkdir -p "${RULES_DIR}"
    if [[ -f "${RULE_DST}" ]]; then
      echo "ℹ️ 已存在全局规则文件，保留未覆盖: ${RULE_DST}"
    else
      cp "${RULE_SRC}" "${RULE_DST}"
      echo "✅ 已安装安全防幻觉全局规则: ${RULE_DST}"
    fi
  fi
fi

echo ""
echo "🎉 协同部署完成！日常使用方式："
echo "  1. 直接打开「${PRISM_APP}」，即可同时激活 Obsidian Prism 与精简版上下文面板。"
echo "  2. 若日后重新安装/升级 Obsidian Prism 覆盖了启动器，只需再运行一次本脚本即可。"
echo "  3. 如需解绑，请运行: ./macos-setup/attach-prism-launcher.sh --detach"
