#!/usr/bin/env bash
set -euo pipefail

# One-command companion installer for macOS:
# Bootstraps Obsidian Prism from its upstream GPL-3.0 repository at install time
# (without bundling any Obsidian Prism code in this MIT repository),
# then attaches the slim antigravity-context-viewer daemon hook into Antigravity Prism.app.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

PRISM_REPO="https://github.com/RMvdesi/obsidian-prism.git"
PRISM_DIR="${HOME}/Library/Application Support/AntigravityContextMeter/upstream/obsidian-prism"
PRISM_APP=""
ASSUME_YES=0
UPDATE_PRISM=0
UNINSTALL_ALL=0
WITH_CLI=0
WITH_RULE=0

usage() {
  cat <<'EOF'
用法: ./macos-setup/install-all.sh [选项]

一条命令同时部署「Obsidian Prism（GPL-3.0 官方实时拉取）」与「精简版 antigravity-context-viewer（MIT）」：
本仓库自身不包含任何 Obsidian Prism 源码，严格保持 MIT / GPL-3.0 协议隔离。

选项:
  --all                 安装双插件，并启用 agy CLI 终端状态栏与安全防幻觉全局规则
  --with-cli            额外配置 agy CLI 终端状态栏 (~/.local/bin/agy-context-statusline)
  --with-rule           额外安装安全防幻觉全局规则（不覆盖已有规则文件）
  -y, --yes             跳过确认提示，自动从官方 GitHub 拉取并安装 Obsidian Prism
  --update-prism        拉取/更新 Obsidian Prism 到最新版并重新挂载伴侣挂钩
  --prism-dir <dir>     指定 Obsidian Prism 上游本地缓存目录
  --prism-repo <url>    指定 Obsidian Prism Git 仓库地址（默认官方仓库）
  --prism-app <path>    指定 Antigravity Prism.app 路径
  --uninstall-all       一键双卸载（先解绑并清理本插件，再调用 Obsidian Prism 卸载器）
  -h, --help            显示本帮助信息
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --all)
      WITH_CLI=1
      WITH_RULE=1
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
    -y|--yes)
      ASSUME_YES=1
      shift
      ;;
    --update-prism)
      UPDATE_PRISM=1
      shift
      ;;
    --uninstall-all)
      UNINSTALL_ALL=1
      shift
      ;;
    --prism-dir)
      if [[ $# -lt 2 || -z "${2:-}" ]]; then
        echo "❌ --prism-dir 需要提供目录路径参数。" >&2
        exit 1
      fi
      PRISM_DIR="$2"
      shift 2
      ;;
    --prism-repo)
      if [[ $# -lt 2 || -z "${2:-}" ]]; then
        echo "❌ --prism-repo 需要提供仓库 URL 或路径参数。" >&2
        exit 1
      fi
      PRISM_REPO="$2"
      shift 2
      ;;
    --prism-app)
      if [[ $# -lt 2 || -z "${2:-}" ]]; then
        echo "❌ --prism-app 需要提供 .app 路径参数。" >&2
        exit 1
      fi
      PRISM_APP="$2"
      shift 2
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

if ! command -v git >/dev/null 2>&1; then
  echo "❌ 未检测到 git。请先安装 Xcode Command Line Tools 或 Homebrew git。" >&2
  exit 1
fi

if [[ "${UNINSTALL_ALL}" -eq 1 ]]; then
  echo "🧹 正在执行双插件卸载..."
  if [[ -n "${PRISM_APP}" && -f "${PRISM_APP}/Contents/MacOS/launch" ]]; then
    "${SCRIPT_DIR}/attach-prism-launcher.sh" --detach --prism-app "${PRISM_APP}" || true
  fi
  "${SCRIPT_DIR}/uninstall-macos-launcher.sh"

  PRISM_UNINSTALLER=""
  for candidate in \
    "${PRISM_DIR}/tools/install-plugin.cjs" \
    "${HOME}/.gemini/config/plugins/obsidian-prism/tools/install-plugin.cjs"; do
    if [[ -f "${candidate}" ]]; then
      PRISM_UNINSTALLER="${candidate}"
      break
    fi
  done

  if [[ -n "${PRISM_UNINSTALLER}" ]]; then
    echo "🗑️ 正在调用 Obsidian Prism 官方卸载器: ${PRISM_UNINSTALLER}"
    "${NODE_BIN}" "${PRISM_UNINSTALLER}" --uninstall --no-relaunch-prompt
  else
    echo "ℹ️ 未找到 Obsidian Prism 卸载脚本，跳过主插件卸载。"
  fi
  echo "✅ 双插件卸载流程已全部完成。"
  exit 0
fi

confirm_prism_fetch() {
  local action_desc="$1"
  if [[ "${ASSUME_YES}" -eq 1 ]]; then
    return 0
  fi
  echo ""
  echo "📦 准备${action_desc} Obsidian Prism："
  echo "   - 来源仓库: ${PRISM_REPO}"
  echo "   - 开源协议: GPL-3.0（独立安装并运行于本地，与本仓库 MIT 代码严格隔离）"
  echo "   - 本地目录: ${PRISM_DIR}"
  if [[ -t 0 ]]; then
    printf "确认从上游拉取/更新并运行其官方安装器？[Y/n]: "
    local ans=""
    IFS= read -r ans || true
    case "${ans}" in
      ""|y|Y|yes|YES)
        return 0
        ;;
      *)
        echo "已取消。你也可以手动安装 Obsidian Prism 后单独运行 ./macos-setup/attach-prism-launcher.sh。"
        exit 1
        ;;
    esac
  else
    echo "❌ 当前为非交互终端且未传入 --yes，无法自动拉取第三方仓库。请附带 -y / --yes 重试。" >&2
    exit 1
  fi
}

DETECTED_PRISM_APP=""
if [[ -n "${PRISM_APP}" && -d "${PRISM_APP}" ]]; then
  DETECTED_PRISM_APP="${PRISM_APP}"
else
  for candidate in "${HOME}/Applications/Antigravity Prism.app" "/Applications/Antigravity Prism.app"; do
    if [[ -d "${candidate}" ]]; then
      DETECTED_PRISM_APP="${candidate}"
      break
    fi
  done
fi

PRISM_INSTALLED=0
if [[ -n "${DETECTED_PRISM_APP}" && -f "${DETECTED_PRISM_APP}/Contents/MacOS/launch" && -f "${HOME}/.gemini/config/plugins/obsidian-prism/plugin.json" ]]; then
  PRISM_INSTALLED=1
fi

if [[ "${PRISM_INSTALLED}" -eq 1 && "${UPDATE_PRISM}" -eq 0 ]]; then
  echo "ℹ️ 检测到本机已安装 Obsidian Prism (${DETECTED_PRISM_APP})，跳过上游拉取，直接挂载伴侣挂钩..."
else
  if [[ "${UPDATE_PRISM}" -eq 1 ]]; then
    confirm_prism_fetch "更新"
  else
    confirm_prism_fetch "拉取并安装"
  fi

  mkdir -p "$(dirname "${PRISM_DIR}")"
  if [[ -d "${PRISM_DIR}/.git" ]]; then
    echo "🔄 正在拉取 Obsidian Prism 最新提交..."
    git -C "${PRISM_DIR}" fetch --depth 1 "${PRISM_REPO}" HEAD
    git -C "${PRISM_DIR}" reset --hard FETCH_HEAD
  else
    if [[ -e "${PRISM_DIR}" ]]; then
      rm -rf "${PRISM_DIR}"
    fi
    echo "⬇️ 正在克隆 Obsidian Prism (${PRISM_REPO})..."
    git clone --depth 1 "${PRISM_REPO}" "${PRISM_DIR}"
  fi

  PRISM_INSTALLER="${PRISM_DIR}/tools/install-plugin.cjs"
  if [[ ! -f "${PRISM_INSTALLER}" ]]; then
    echo "❌ 未找到 Obsidian Prism 安装脚本: ${PRISM_INSTALLER}" >&2
    exit 1
  fi

  echo "⚙️ 正在运行 Obsidian Prism 官方安装器..."
  "${NODE_BIN}" "${PRISM_INSTALLER}" --install --create-launcher --no-relaunch-prompt
fi

ATTACH_ARGS=()
if [[ -n "${PRISM_APP}" ]]; then
  ATTACH_ARGS+=(--prism-app "${PRISM_APP}")
fi
if [[ "${WITH_CLI}" -eq 1 ]]; then
  ATTACH_ARGS+=(--with-cli)
fi
if [[ "${WITH_RULE}" -eq 1 ]]; then
  ATTACH_ARGS+=(--with-rule)
fi

echo "🔗 正在将 antigravity-context-viewer 守护挂钩挂载至 Antigravity Prism 启动器..."
"${SCRIPT_DIR}/attach-prism-launcher.sh" ${ATTACH_ARGS[@]+"${ATTACH_ARGS[@]}"}

FINAL_APP="${PRISM_APP}"
if [[ -z "${FINAL_APP}" ]]; then
  for candidate in "${HOME}/Applications/Antigravity Prism.app" "/Applications/Antigravity Prism.app"; do
    if [[ -d "${candidate}" ]]; then
      FINAL_APP="${candidate}"
      break
    fi
  done
fi

echo ""
echo "=========================================="
echo "✅ 双插件一体化部署全部完成"
echo "  - 启动入口: ${FINAL_APP:-Antigravity Prism.app}"
echo "  - 状态检查: node cli.js status"
echo "  - 更新主插件并补挂: ./macos-setup/install-all.sh --update-prism"
echo "  - 一键双卸载: ./macos-setup/install-all.sh --uninstall-all"
echo "=========================================="
