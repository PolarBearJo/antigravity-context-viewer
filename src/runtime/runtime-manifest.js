'use strict';
/**
 * 唯一运行/打包/热更新清单 (runtime-manifest.js)
 * 作为 package-release、ASAR 安装/卸载、live-runtime 热同步与 BuildId 计算的单一事实源。
 */

const CORE_MODULES = [
  'src/core/meter-core.js',
  'src/core/meter-collector.js',
  'src/core/python-resolver.js',
  'src/core/image-meta.js',
  'src/core/update-engine.js',
  'src/core/meter-storage.js',
  'src/core/meter-proxy.js',
  'src/core/meter-accounts.js',
  'src/core/global-rules.js'
];

const RUNTIME_MODULES = [
  'src/runtime/runtime-manifest.js',
  'src/runtime/live-host.js',
  'src/runtime/local-api.js',
  'src/runtime/autostart.js',
  'src/runtime/host-recovery.js',
  'src/runtime/modules-config.js',
  'src/runtime/macos-notification-i18n.js'
];

const CLI_MODULES = [
  'src/cli/cli.js',
  'src/cli/watch-lock.js',
  'src/cli/meter-cli-launcher.js',
  'src/cli/meter-cli-monitor.js',
  'src/cli/meter-cli-adapter.js',
  'src/cli/meter-cli-companion.js',
  'src/cli/meter-cli-ui.js',
  'src/cli/runtime-check.js'
];

const INSTALLER_MODULES = [
  'src/installer/install.js',
  'src/installer/restore.js',
  'src/installer/asar-engine.js',
  'src/installer/modular-installer.js',
  'src/installer/macos-binary-utils.js',
  'src/installer/meter-main.js',
  'src/installer/meter-enhance.js',
  'src/installer/meter-context-unlock.js',
  'src/installer/meter-rehydrate.js'
];

const ROOT_RUNTIME_ASSETS = [
  'meter-renderer.js',
  'attachment_scan.py'
];

const ASAR_ADDITIONS = [
  ...INSTALLER_MODULES,
  ...RUNTIME_MODULES.filter((f) => f !== 'src/runtime/live-host.js' && f !== 'src/runtime/autostart.js'),
  ...CORE_MODULES,
  ...CLI_MODULES.filter((f) => f !== 'src/cli/cli.js' && f !== 'src/cli/runtime-check.js'),
  ...ROOT_RUNTIME_ASSETS
];

const ASAR_BRIDGES = {
  'meter-main.js': './src/installer/meter-main',
  'modules-config.js': './src/runtime/modules-config'
};
const ASAR_REHYDRATE_FILE = 'rehydrate/rehydrate_after_compact.py';
const ASAR_MANIFEST_FILE = 'meter-manifest.json';
const ASAR_PLUGIN_FILES = [
  ...ASAR_ADDITIONS,
  ...Object.keys(ASAR_BRIDGES),
  ASAR_REHYDRATE_FILE,
  ASAR_MANIFEST_FILE
];

const LIVE_RUNTIME_FILES = [
  'package.json',
  'cli.js',
  ...RUNTIME_MODULES,
  ...CORE_MODULES,
  ...CLI_MODULES.filter((f) => f !== 'src/cli/runtime-check.js'),
  ...INSTALLER_MODULES,
  ...ROOT_RUNTIME_ASSETS,
  ASAR_REHYDRATE_FILE
];

const WATCH_BUNDLE_FILES = [
  ...CORE_MODULES,
  ...RUNTIME_MODULES,
  ...CLI_MODULES.filter((f) => f !== 'src/cli/runtime-check.js'),
  ...INSTALLER_MODULES,
  'meter-renderer.js',
  'package.json'
];

const HOST_CORE_BUILD_FILES = [
  'cli.js',
  'src/cli/watch-lock.js',
  'src/installer/install.js',
  'src/installer/restore.js',
  'src/runtime/live-host.js',
  'src/runtime/host-recovery.js',
  'src/runtime/local-api.js',
  'src/runtime/runtime-manifest.js',
  'src/core/meter-collector.js',
  'src/core/python-resolver.js',
  'src/core/image-meta.js',
  'src/core/update-engine.js',
  'src/core/meter-storage.js',
  'src/core/meter-proxy.js',
  'src/cli/meter-cli-launcher.js',
  'src/installer/meter-context-unlock.js',
  'src/installer/meter-enhance.js',
  'src/core/global-rules.js',
  'src/installer/macos-binary-utils.js',
  'src/runtime/modules-config.js',
  'src/runtime/macos-notification-i18n.js',
  'src/installer/asar-engine.js',
  'package.json'
];

const RELEASE_COMMON_FILES = [
  'cli.js',
  'package.json',
  ...CLI_MODULES.filter((f) => f !== 'src/cli/runtime-check.js'),
  ...RUNTIME_MODULES,
  ...CORE_MODULES,
  ...INSTALLER_MODULES,
  ...ROOT_RUNTIME_ASSETS,
  'rehydrate/README.md',
  ASAR_REHYDRATE_FILE,
  'unlock/README.md',
  'unlock/language-server/README.md',
  'unlock/language-server/patch-language_server.py',
  'unlock/agy-cli/README.md',
  'unlock/agy-cli/README-Windows.md',
  'unlock/agy-cli/FINDINGS.md',
  'unlock/agy-cli/agy-patch.py',
  'unlock/agy-cli/apply.sh',
  'unlock/agy-cli/verify_tui.py',
  'README.md',
  'README.en.md',
  'README.ja.md',
  'README.ko.md',
  'README.es.md',
  'AGENTS.md',
  'THIRD_PARTY_NOTICES.md',
  'LICENSE'
];

const MANDATORY_RUNTIME_MODULES = [
  'src/cli/meter-cli-monitor.js',
  'src/cli/meter-cli-launcher.js',
  'src/installer/meter-context-unlock.js',
  'meter-renderer.js',
  'src/core/meter-core.js',
  'src/core/meter-collector.js',
  'src/core/meter-storage.js'
];

const LEGACY_FLAT_DIST_FILES = [
  'asar-engine.js',
  'modules-config.js',
  'modular-installer.js',
  'host-recovery.js',
  'install.js',
  'restore.js',
  'meter-main.js',
  'meter-core.js',
  'meter-renderer.js',
  'meter-collector.js',
  'meter-storage.js',
  'meter-proxy.js',
  'meter-cli-launcher.js',
  'meter-cli-monitor.js',
  'meter-cli-adapter.js',
  'meter-cli-companion.js',
  'meter-cli-ui.js',
  'meter-context-unlock.js',
  'meter-enhance.js',
  'meter-rehydrate.js',
  'meter-accounts.js',
  'macos-binary-utils.js',
  'local-api.js',
  'attachment_scan.py',
  'meter-manifest.json'
];

module.exports = {
  CORE_MODULES,
  RUNTIME_MODULES,
  CLI_MODULES,
  INSTALLER_MODULES,
  ASAR_ADDITIONS,
  ASAR_BRIDGES,
  ASAR_REHYDRATE_FILE,
  ASAR_MANIFEST_FILE,
  ASAR_PLUGIN_FILES,
  LIVE_RUNTIME_FILES,
  WATCH_BUNDLE_FILES,
  HOST_CORE_BUILD_FILES,
  RELEASE_COMMON_FILES,
  MANDATORY_RUNTIME_MODULES,
  LEGACY_FLAT_DIST_FILES
};
