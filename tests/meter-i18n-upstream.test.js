'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('os');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const {
  NOTIFICATION_TITLE_EXACT,
  getNotificationRuntimeConfig,
  isNotificationI18nEnabled,
  translateNotificationTitle,
  translateNotificationBody,
  translateNotificationPayload,
  findNotificationServiceInReactRoot,
  wrapNotificationService,
  wrapWebNotificationApi,
  installNotificationLocalization
} = require('../src/runtime/macos-notification-i18n');
const {
  DEFAULT_CONFIG,
  loadModulesConfig,
  saveModulesConfig,
  inspectDiskModules
} = require('../src/runtime/modules-config');
const { handleToggleModule } = require('../src/installer/meter-main');
const collector = require('../src/core/meter-collector');

test('通知汉化字典与正文规则完整翻译且保持非通知文案原样透传', () => {
  assert.equal(
    translateNotificationTitle('Requesting your permission in Terminal:'),
    '请求终端操作权限：'
  );
  assert.equal(
    translateNotificationTitle('My Session: Requesting your permission to open URL:'),
    'My Session: 请求打开链接权限：'
  );
  assert.equal(
    translateNotificationTitle('Action requires your attention'),
    NOTIFICATION_TITLE_EXACT['Action requires your attention']
  );
  assert.equal(translateNotificationTitle('Custom User Session Name'), 'Custom User Session Name');

  assert.equal(translateNotificationBody('Agent finished: Build fixed'), '智能体已完成：Build fixed');
  assert.equal(translateNotificationBody('Agent finished.'), '智能体已完成');
  assert.equal(translateNotificationBody('Command: npm test'), '命令：npm test');
  assert.equal(translateNotificationBody('URL: https://example.com'), '链接：https://example.com');
  assert.equal(translateNotificationBody('Click to respond to the questions.'), '点击回复这些问题。');
  assert.equal(translateNotificationBody('Click to respond to the question.'), '点击回复此问题。');
  assert.equal(translateNotificationBody('The agent is waiting for your input.'), '智能体正在等待您的输入。');
  assert.equal(translateNotificationBody('The agent has encountered an internal error.'), '智能体遇到了内部错误。');
  assert.equal(translateNotificationBody('Plain output text'), 'Plain output text');
});

test('notificationService Fiber 拦截按 __AGY_NOTIFICATION_I18N_CONFIG__ 动态开关并绝不触碰 Prism 宿主全局标', () => {
  const sent = [];
  const fakeService = {
    sendNotification(payload) {
      sent.push({ payload });
      return 'ok';
    }
  };
  const fiberRoot = {
    memoizedProps: { value: { core: { notificationService: fakeService } } },
    child: null,
    sibling: null
  };
  const rootEl = { __reactFiber$abc: fiberRoot };
  const mockDoc = {
    getElementById(id) {
      return id === 'root' ? rootEl : null;
    },
    querySelectorAll() {
      return [];
    }
  };

  let lastNotifCall = null;
  function FakeNotification(title, options) {
    lastNotifCall = { title, options };
    this.title = title;
    this.options = options;
  }
  FakeNotification.permission = 'granted';
  FakeNotification.maxActions = 2;
  FakeNotification.requestPermission = async () => 'granted';

  const mockRoot = {
    document: mockDoc,
    Notification: FakeNotification,
    __AGY_NOTIFICATION_I18N_CONFIG__: { enabled: true, language: 'zh-CN' }
  };

  const discovered = findNotificationServiceInReactRoot(mockDoc);
  assert.equal(discovered, fakeService);

  const hooked = installNotificationLocalization(mockRoot);
  assert.equal(hooked, true);
  assert.equal(mockRoot.__AGY_NOTIFICATION_I18N_HOOKED__, true);

  // 关键兼容红线：绝不写入 Obsidian Prism 检测的宿主 i18n 全局变量
  assert.equal('__AGY_I18N_INITIALIZED__' in mockRoot, false);
  assert.equal('__AGY_I18N_CONFIG__' in mockRoot, false);
  assert.equal('__AGY_I18N_DATA__' in mockRoot, false);

  fakeService.sendNotification({ title: 'Requesting your permission:', body: 'Command: ls -la' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.title, '请求您的权限：');
  assert.equal(sent[0].payload.body, '命令：ls -la');

  new mockRoot.Notification('Action requires your attention', { body: 'The agent is waiting for your input.' });
  assert.equal(lastNotifCall.title, '需要您的操作');
  assert.equal(lastNotifCall.options.body, '智能体正在等待您的输入。');
  assert.equal(mockRoot.Notification.permission, 'granted');
  assert.equal(mockRoot.Notification.maxActions, 2);

  // 关闭 notificationI18n 后立即透传原文
  mockRoot.__AGY_NOTIFICATION_I18N_CONFIG__ = { enabled: false, language: 'en' };
  assert.equal(isNotificationI18nEnabled(mockRoot), false);
  fakeService.sendNotification({ title: 'Requesting your permission:', body: 'Command: ls -la' });
  assert.equal(sent[1].payload.title, 'Requesting your permission:');
  assert.equal(sent[1].payload.body, 'Command: ls -la');
});

test('macos-notification-i18n.js 零 DOM 扫描、零 MutationObserver，仅包含轻量通知拦截', () => {
  const src = fs.readFileSync(path.join(ROOT_DIR, 'src/runtime/macos-notification-i18n.js'), 'utf8');
  assert.equal(/new\s+MutationObserver/.test(src), false);
  assert.equal(src.includes('createTreeWalker'), false);
  assert.equal(wrapNotificationService(null), false);
  assert.equal(wrapWebNotificationApi({}), false);
  assert.deepEqual(getNotificationRuntimeConfig({}), { enabled: true, language: 'zh-CN' });
  assert.deepEqual(translateNotificationPayload(null), null);
});

test('modules-config 默认包含 notificationI18n 且向后兼容历史 modules.chinese 字段，同时支持开关切换', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-notif-i18n-'));
  const prevStateEnv = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = tmpDir;
  try {
    assert.equal(DEFAULT_CONFIG.modules.notificationI18n.enabled, true);
    assert.equal(DEFAULT_CONFIG.modules.notificationI18n.language, 'zh-CN');
    assert.equal('chinese' in DEFAULT_CONFIG.modules, false);

    // 模拟用户旧版 modules.json 带有 chinese 字段
    const cfgPath = path.join(tmpDir, 'modules.json');
    fs.writeFileSync(cfgPath, JSON.stringify({
      version: 1,
      modules: {
        chinese: { enabled: true, language: 'zh-CN', brandTitle: 'translated' },
        proxy: { enabled: false, proxyUrl: 'http://127.0.0.1:7890', bypassList: '' }
      }
    }, null, 2));

    const loaded = loadModulesConfig({ stateDir: tmpDir });
    assert.equal(Boolean(loaded.__configCorrupted), false);
    assert.equal(loaded.modules.notificationI18n.enabled, true);

    const mockEvt = { sender: { getURL: () => 'http://127.0.0.1:41234/' } };
    const toggledOff = await handleToggleModule(mockEvt, 'notificationI18n', false);
    assert.equal(toggledOff.ok, true);
    assert.equal(toggledOff.data.modules.notificationI18n.enabled, false);
    assert.equal(toggledOff.data.modules.notificationI18n.language, 'en');

    const toggledOn = await handleToggleModule(mockEvt, 'notificationI18n', true);
    assert.equal(toggledOn.ok, true);
    assert.equal(toggledOn.data.modules.notificationI18n.enabled, true);
    assert.equal(toggledOn.data.modules.notificationI18n.language, 'zh-CN');

    saveModulesConfig(toggledOn.data, { stateDir: tmpDir });
    const disk = inspectDiskModules(null, { platform: 'darwin' });
    assert.equal(typeof disk, 'object');
  } finally {
    if (prevStateEnv === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateEnv;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('meter-collector 插件设置默认 topbarMode 为 compact、保留 showTurnFooterStats 并正确持久化 topbarMode/panelDockMode', () => {
  const tmpStateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-collector-prefs-'));
  try {
    const defaults = collector.getPluginSettings(tmpStateDir);
    assert.equal(defaults.topbarMode, 'compact');
    assert.equal(defaults.panelDockMode, 'popover');
    assert.equal(defaults.showTurnFooterStats, true);
    assert.equal('nextPromptEnabled' in defaults, false);
    assert.equal('simplifiedModelPickerEnabled' in defaults, false);
    assert.equal('showComposerQuotaSummary' in defaults, false);
    assert.equal('radialBottombarEnabled' in defaults, false);

    const saved = collector.savePluginSettings({
      topbarMode: 'full',
      panelDockMode: 'aux',
      showTurnFooterStats: false,
      quickMenuStyle: 'bottombar'
    }, tmpStateDir);
    assert.equal(saved.ok, true);
    const afterSave = collector.getPluginSettings(tmpStateDir);
    assert.equal(afterSave.topbarMode, 'full');
    assert.equal(afterSave.panelDockMode, 'aux');
    assert.equal(afterSave.showTurnFooterStats, false);
    // 已移除的 'bottombar' 回退为默认 'classic'
    assert.equal(afterSave.quickMenuStyle, 'classic');

    const restored = collector.savePluginSettings({
      topbarMode: 'compact',
      panelDockMode: 'popover',
      showTurnFooterStats: true
    }, tmpStateDir);
    assert.equal(restored.ok, true);
    const afterRestore = collector.getPluginSettings(tmpStateDir);
    assert.equal(afterRestore.topbarMode, 'compact');
    assert.equal(afterRestore.panelDockMode, 'popover');
    assert.equal(afterRestore.showTurnFooterStats, true);
  } finally {
    fs.rmSync(tmpStateDir, { recursive: true, force: true });
  }
});
