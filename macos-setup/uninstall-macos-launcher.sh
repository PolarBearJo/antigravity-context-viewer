#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
NODE_BIN="$(command -v node || true)"
if [[ -z "${NODE_BIN}" ]]; then
  for candidate in /opt/homebrew/bin/node /usr/local/bin/node; do
    if [[ -x "${candidate}" ]]; then
      NODE_BIN="${candidate}"
      break
    fi
  done
fi

if [[ -n "${NODE_BIN}" && -x "${NODE_BIN}" && -f "${REPO_DIR}/cli.js" ]]; then
  "${NODE_BIN}" "${REPO_DIR}/cli.js" stop-watch >/dev/null 2>&1 || true
fi
pkill -TERM -f 'antigravity-context-viewer/cli\.js watch' >/dev/null 2>&1 || true
if [[ "${AG_METER_TEST_MODE:-0}" != "1" ]]; then
  /bin/launchctl bootout "gui/$(id -u)/com.antigravity.context-meter.watch-runner" >/dev/null 2>&1 || true
fi
rm -f "${HOME}/Library/LaunchAgents/com.antigravity.context-meter.watch-runner.plist" 2>/dev/null || true
rm -f "${HOME}/Library/Application Support/AntigravityContextMeter/watch-runner.plist" 2>/dev/null || true

LAUNCHER_APP="/Applications/Antigravity 启动器.app"
DESKTOP_LINK="${HOME}/Desktop/Antigravity 启动器.app"
STATUS_WRAPPER="${HOME}/.local/bin/agy-context-statusline"

if [[ -L "${DESKTOP_LINK}" || -e "${DESKTOP_LINK}" ]]; then
  rm -rf "${DESKTOP_LINK}" 2>/dev/null || true
  echo "🗑️ 已移除桌面快捷入口: ${DESKTOP_LINK}"
fi

if [[ -d "${LAUNCHER_APP}" ]]; then
  rm -rf "${LAUNCHER_APP}"
  echo "🗑️ 已移除启动器: ${LAUNCHER_APP}"
fi

for PRISM_APP in "${HOME}/Applications/Antigravity Prism.app" "/Applications/Antigravity Prism.app"; do
  PRISM_LAUNCH="${PRISM_APP}/Contents/MacOS/launch"
  if [[ -f "${PRISM_LAUNCH}" ]] && grep -q "antigravity-context-viewer companion" "${PRISM_LAUNCH}" 2>/dev/null; then
    "${SCRIPT_DIR}/attach-prism-launcher.sh" --detach --prism-app "${PRISM_APP}" || true
  fi
done

if [[ -f "${STATUS_WRAPPER}" ]]; then
  rm -f "${STATUS_WRAPPER}"
  echo "🗑️ 已移除 agy CLI 状态栏脚本: ${STATUS_WRAPPER}"
fi

echo ""
echo "✅ 卸载清理完成。"
echo "ℹ️ 说明："
echo "  - 官方客户端 /Applications/Antigravity.app 未被修改。"
echo "  - 如需同时移除全局规则，请手动删除 ~/.gemini/config/rules/anti-hallucination-guardrails.md。"
echo "  - 如需恢复 agy CLI 原始配置，请检查 ~/.gemini/antigravity-cli/settings.json.bak。"
echo "  - 如需完全删除历史缓存与插件数据，请手动移除 ~/Library/Application Support/AntigravityContextMeter。"
