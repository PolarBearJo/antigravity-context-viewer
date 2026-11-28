const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const core = require('../src/core/meter-core');

// 引入构建后的 renderer 脚本进行纯隔离测试
const source = fs.readFileSync(path.join(__dirname, '..', 'meter-renderer.js'), 'utf8');

function createTestHarness(options = {}) {
  const elements = new Map();
  const docElements = new Map();
  const listeners = new Map();

  const makeElement = (tag = 'div') => {
    const attrs = new Map();
    const props = new Map();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      style: {
        display: '',
        opacity: '',
        cssText: '',
        setProperty(k, v) { props.set(k, v); },
        removeProperty(k) { props.delete(k); },
        getPropertyValue(k) { return props.get(k) || ''; }
      },
      children,
      hidden: false,
      textContent: '',
      innerHTML: '',
      disabled: false,
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); if (v) docElements.set(String(v), el); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      get childNodes() { return this.children; },
      classList: {
        add(c) {
          const current = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
          if (!current.includes(c)) current.push(c);
          attrs.set('class', current.join(' '));
        },
        remove(c) {
          const current = (attrs.get('class') || '').split(/\s+/).filter(x => x && x !== c);
          attrs.set('class', current.join(' '));
        },
        contains(c) {
          return (attrs.get('class') || '').split(/\s+/).includes(c);
        },
        toggle(c, force) {
          if (force !== undefined) {
            if (force) this.add(c); else this.remove(c);
          } else {
            if (this.contains(c)) this.remove(c); else this.add(c);
          }
        }
      },
      addEventListener(type, fn) {
        if (!listeners.has(el)) listeners.set(el, new Map());
        const elListeners = listeners.get(el);
        if (!elListeners.has(type)) elListeners.set(type, []);
        elListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const elListeners = listeners.get(el);
        if (!elListeners || !elListeners.has(type)) return;
        const list = elListeners.get(type);
        const idx = list.indexOf(fn);
        if (idx !== -1) list.splice(idx, 1);
      },
      trigger(type, event = {}) {
        const elListeners = listeners.get(el);
        const handlers = elListeners?.get(type) || [];
        for (const handler of handlers) handler(event);
      },
      click() { this.trigger('click'); },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id' && v) docElements.set(String(v), el);
        if (k === 'class') attrs.set('class', String(v || ''));
      },
      getAttribute(k) { return attrs.get(k) ?? null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        children.push(child);
        child.parentElement = el;
        child.parentNode = el;
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx !== -1) children.splice(idx, 1);
        child.parentElement = null;
        child.parentNode = null;
        return child;
      },
      querySelector(sel) {
        return children.find(c => {
          if (sel.startsWith('#')) return c.id === sel.slice(1);
          if (sel.startsWith('.')) return c.classList.contains(sel.slice(1));
          return false;
        }) || null;
      },
      querySelectorAll() { return []; },
      replaceChildren() { this.children = []; },
      getBoundingClientRect() { return { top: 0, left: 0, right: 100, bottom: 40, width: 100, height: 40 }; }
    };
    return el;
  };

  const shadow = {
    getElementById(id) {
      if (elements.has(id)) return elements.get(id);
      const el = makeElement('div');
      el.id = id;
      elements.set(id, el);
      return el;
    },
    querySelector(sel) {
      if (sel.startsWith('#')) return this.getElementById(sel.slice(1));
      return null;
    },
    querySelectorAll() { return []; },
    appendChild() { },
    innerHTML: ''
  };

  const doc = {
    getElementById(id) {
      if (docElements.has(id)) return docElements.get(id);
      return shadow.getElementById(id);
    },
    querySelector(sel) {
      if (sel.startsWith('#')) return this.getElementById(sel.slice(1));
      if (sel.includes('title-menu-bar-item')) {
        for (const el of docElements.values()) {
          if (el.getAttribute && el.getAttribute('data-testid') === 'title-menu-bar-item') return el;
        }
      }
      return null;
    },
    querySelectorAll(sel) {
      if (sel.includes('agy-button')) {
        return Array.from(docElements.values()).filter(el => el.classList && el.classList.contains('agy-button'));
      }
      return [];
    },
    createElement(tag) { return makeElement(tag); },
    body: makeElement('body'),
    documentElement: makeElement('html'),
    title: 'Workspace - Antigravity',
    addEventListener() { },
    removeEventListener() { }
  };

  const localStore = new Map();
  const localStorage = {
    getItem: k => localStore.get(k) || null,
    setItem: (k, v) => localStore.set(k, String(v)),
    removeItem: k => localStore.delete(k),
    clear: () => localStore.clear()
  };

  let restartCalled = false;
  const mockApi = {
    getSettings: async () => ({ ok: true, data: {} }),
    saveSettings: async (p) => ({ ok: true, data: p }),
    restartHost: async () => { restartCalled = true; return { ok: true }; },
    getUnlockStatus: async () => ({ ok: true, status: 'unpatched_official' }),
    getModulesStatus: async () => ({ ok: true, data: { modules: { chinese: { enabled: false, brandTitle: 'english' } } } }),
    toggleModule: async (m, e, o) => ({ ok: true, data: { modules: { chinese: { enabled: e, brandTitle: o?.brandTitle || 'english' } } } })
  };

  const intervals = [];
  const sandbox = {
    console,
    Date,
    Math,
    String,
    Number,
    Boolean,
    Array,
    Object,
    RegExp,
    JSON,
    AbortController,
    fetch: async () => ({ ok: false }),
    setTimeout: (fn) => setTimeout(fn, 0),
    clearTimeout: () => { },
    setInterval: (fn) => { intervals.push(fn); return intervals.length; },
    clearInterval: () => { },
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: () => { },
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
    document: doc,
    window: {
      document: doc,
      localStorage,
      location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
      contextMeterAPI: mockApi,
      innerWidth: 1024,
      innerHeight: 768,
      addEventListener() { },
      removeEventListener() { }
    },
    localStorage,
    navigator: { platform: 'Win32' },
    __AGContextMeterCore: core,
    ANTIGRAVITY_TOKEN_DATA: {
      summary: { grandTotalTokens: 0, todayTokens: 0, monthTokens: 0, yearTokens: 0, totalConversations: 0 }
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.window.window = sandbox.window;

  // 预创建影子节点挂载宿主
  const hostEl = makeElement('div');
  hostEl.remove = () => { };
  hostEl.attachShadow = () => shadow;
  doc.createElement = (tag) => {
    if (tag === 'div') return hostEl;
    return makeElement(tag);
  };

  if (typeof options?.setupSandbox === 'function') options.setupSandbox(sandbox);
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);

  return {
    sandbox,
    doc,
    elements,
    api: sandbox.__AGContextMeter,
    tick: () => intervals[0] && intervals[0](),
    getRestartCalled: () => restartCalled
  };
}

test('0.8.3 修复验证 1: 四 Tab 导航布局、平级配置页与 setting 英文统一', async () => {
  const h = createTestHarness();
  const api = h.api;

  // 1. 验证存在 4 个平级 Tab
  const btnSession = h.elements.get('tab-ctx-session');
  const btnModels = h.elements.get('tab-ctx-models');
  const btnSpeed = h.elements.get('tab-ctx-speed');
  const btnAccounts = h.elements.get('tab-ctx-accounts');
  assert.ok(btnSession && btnModels && btnSpeed && btnAccounts, '必须同时存在 4 个平级 Tab');

  // 2. 检查第四标签三语「账号与共享池」及配置降级标题三语
  api.setPanelLanguage('zh-CN');
  assert.equal(api.translateForTest('tab.accounts'), '账号与共享池', '简体中文必须显示「账号与共享池」');
  assert.equal(api.translateForTest('tab.settings'), '配置', '简体中文必须保留「配置」');
  api.setPanelLanguage('zh-TW');
  assert.equal(api.translateForTest('tab.accounts'), '帳號與共享池', '繁體中文必须显示「帳號與共享池」');
  assert.equal(api.translateForTest('tab.settings'), '配置', '繁體中文必须严格显示「配置」，不生造异体词');

  // 3. 检查英文模式下标签名称
  api.setPanelLanguage('en');
  assert.equal(api.translateForTest('tab.accounts'), 'Accounts & Pools', '英文必须显示「Accounts & Pools」');
  assert.equal(api.translateForTest('tab.settings'), 'setting', '英文必须严格显示「setting」');

  // 4. 点击第四标签 -> 正确切换到账号与共享池分页，主导航 tabs bar 保持平级可见
  btnAccounts.click();
  const st = api.getContextPreferencesState();
  assert.equal(st.activeContextTab, 'accounts', '当前活动 Tab 应为 accounts');
  assert.equal(h.elements.get('pane-ctx-accounts').hidden, false, '账号与共享池页应显示');
  assert.equal(h.elements.get('ctx-tabs-bar').hidden, false, '主导航栏在四 Tab 架构下必须保持平级可见');
  h.api.dispose();
});

test('0.8.3 修复验证 2: 顶部三语言「简｜繁｜EN」分段按钮即时切换与持久化', async () => {
  const h = createTestHarness();
  const api = h.api;

  const btnTopZh = h.elements.get('btn-top-lang-zh-CN');
  const btnTopTw = h.elements.get('btn-top-lang-zh-TW');
  const btnTopEn = h.elements.get('btn-top-lang-en');
  assert.ok(btnTopZh && btnTopTw && btnTopEn, '顶部必须存在三语言独立分段按钮');

  // 1. 点击繁体
  btnTopTw.click();
  assert.equal(api.getPanelLanguage(), 'zh-TW');
  assert.equal(btnTopTw.classList.contains('active'), true);
  assert.equal(btnTopZh.classList.contains('active'), false);
  assert.equal(h.sandbox.localStorage.getItem('ag_panel_language'), 'zh-TW');

  // 2. 点击英文
  btnTopEn.click();
  assert.equal(api.getPanelLanguage(), 'en');
  assert.equal(btnTopEn.classList.contains('active'), true);
  assert.equal(btnTopTw.classList.contains('active'), false);
  assert.equal(h.sandbox.localStorage.getItem('ag_panel_language'), 'en');

  // 3. 点击简体
  btnTopZh.click();
  assert.equal(api.getPanelLanguage(), 'zh-CN');
  assert.equal(btnTopZh.classList.contains('active'), true);
  assert.equal(h.sandbox.localStorage.getItem('ag_panel_language'), 'zh-CN');
  h.api.dispose();
});

test('0.8.3 修复验证 3: 居中统一模态重启弹窗、立即可见、绝不顺带保存草稿', async () => {
  const h = createTestHarness();
  const modal = h.elements.get('global-restart-modal');
  const btnModalCancel = h.elements.get('btn-modal-restart-cancel');
  const btnModalConfirm = h.elements.get('btn-modal-restart-confirm');
  assert.ok(modal && btnModalCancel && btnModalConfirm, '必须具备全局统一模态重启弹窗');
  modal.showModal = () => { modal.open = true; };
  modal.close = () => { modal.open = false; };

  // 模拟用户在模型设置中有未保存的脏草稿
  h.api.switchContextTabForTest('models');
  let draftSaved = false;
  // 注入监听检测是否有草稿被误保存
  const origSaveSettings = h.sandbox.window.contextMeterAPI.saveSettings;
  h.sandbox.window.contextMeterAPI.saveSettings = async (payload) => {
    if (payload.contextPreferences) draftSaved = true;
    return origSaveSettings(payload);
  };

  // 从下方应用结果框点击重启
  const btnUnlockRestart = h.elements.get('btn-unlock-result-restart');
  btnUnlockRestart.click();

  // 弹窗必须立即可见，无论滚动到哪里
  assert.equal(modal.hidden, false, '模态居中弹窗必须展开且可见');
  assert.equal(modal.open, true, '重启确认应通过原生 dialog 进入顶层');

  // 1. 点击取消 -> 弹窗隐藏，绝不触发重启
  btnModalCancel.click();
  assert.equal(modal.hidden, true, '点击取消后弹窗必须关闭');
  assert.equal(modal.open, false, '取消应退出原生模态层');
  assert.equal(h.getRestartCalled(), false, '取消不得触发重启');
  assert.equal(draftSaved, false, '取消绝不得顺带保存草稿');

  // 2. 再次打开并点击确认重启
  btnUnlockRestart.click();
  assert.equal(modal.hidden, false);
  btnModalConfirm.click();

  // 等待异步调用完成
  await new Promise(r => setTimeout(r, 10));
  assert.equal(h.getRestartCalled(), true, '确认必须触发重启 API');
  assert.equal(draftSaved, false, '重启操作绝不得顺带保存未提交的模型草稿');
  h.api.dispose();
});

test('0.8.3 修复验证 5: 订阅二级菜单英文与繁体无中文残留（正常付费、月付、折合）', async () => {
  const h = createTestHarness();
  const api = h.api;

  // 构造真实订阅 payload（包含中文旧数据）
  const testPlan = {
    tierName: 'Google AI Pro',
    status: 'identified',
    acquisitionSource: 'normal_paid',
    acquisitionSourceName: '正常付费订阅',
    actualPricePaid: 19.99,
    currency: 'USD',
    currencySymbol: '$',
    billingCycle: '月付',
    cnyFormatted: '折合 ≈ ¥134.3 CNY'
  };

  // 1. 切换为英文并注入真实带中文订阅数据
  api.setTokenHistoryForTest({
    summary: { grandTotalTokens: 10000, todayTokens: 1000 },
    planStatus: testPlan
  });
  api.setPanelLanguage('en');

  // 验证来源与周期不残留中文
  const detAcq = h.elements.get('p-det-acq');
  const detPrice = h.elements.get('p-det-price');
  assert.match(detAcq.textContent, /Standard (paid subscription|Paid Plan)/i, '英文下订阅来源必须为英文，绝不显示正常付费订阅');
  assert.match(detPrice.textContent, /Monthly/, '英文下计费周期必须为 Monthly，绝不显示月付');
  assert.doesNotMatch(detPrice.textContent, /CNY|¥/, 'en 下默认 USD 订阅不再展示人民币 CNY');
  assert.equal(/正常付费|月付|折合/.test(detPrice.textContent), false, '英文价格字段内绝无中文残留');

  // 非 USD 订阅在 en 下才附带 approx. $... USD
  api.setTokenHistoryForTest({
    summary: { grandTotalTokens: 10000, todayTokens: 1000 },
    planStatus: { ...testPlan, currency: 'JPY', currencySymbol: '¥', actualPricePaid: 2900, region: '日本 (JPY)', cnyFormatted: '折合 ≈ ¥123.3 CNY' }
  });
  assert.match(detPrice.textContent, /approx\.\s*\$\d+\.\d{2}\s*USD/, 'en 下非 USD 订阅必须附带 approx. $... USD');
  api.setTokenHistoryForTest({
    summary: { grandTotalTokens: 10000, todayTokens: 1000 },
    planStatus: testPlan
  });

  // 2. 切换为繁体
  api.setPanelLanguage('zh-TW');
  assert.match(detAcq.textContent, /正常(官方)?付費訂閱/, '繁体下来源应为规范繁体');
  assert.match(detPrice.textContent, /月付/, '繁体下周期应为月付');
  h.api.dispose();
});

test('0.8.3 修复验证 6: 「回答与工具使用规则」主标题、两层说明与客观证据承诺', async () => {
  const h = createTestHarness();
  const api = h.api;

  // 1. 检查标题多语言
  assert.equal(api.translateForTest('enhance.prompt.title'), '🧠 回答与工具使用规则');
  api.setPanelLanguage('en');
  assert.equal(api.translateForTest('enhance.prompt.title'), '🧠 Response & Tool Usage Rules');
  api.setPanelLanguage('zh-TW');
  assert.equal(api.translateForTest('enhance.prompt.title'), '🧠 回答與工具使用規則');

  // 2. 检查第一层白话说明与两层架构
  api.setPanelLanguage('zh-CN');
  const intro = api.translateForTest('enhance.prompt.plainIntro');
  assert.match(intro, /更重视证据/);
  assert.match(intro, /没读过的文件不猜/);
  assert.match(intro, /不能保证回答永远正确/);

  // 3. 绝无“绝对防止幻觉”“最聪明模型”等绝对化承诺
  assert.equal(/绝对防止幻觉|最聪明模型|全面防护/.test(intro), false);

  // 4. 各档位客观说明与实际底层补丁动作深度一致性核验（绝无文案与行为脱节）
  // Tier 0: 原版还原，无清空无替换
  h.elements.get('enhance-tier-0').click();
  assert.equal(h.elements.get('enhance-tier-clears').textContent, '无');
  assert.equal(h.elements.get('enhance-tier-replaces').textContent, '无');
  assert.match(h.elements.get('enhance-tier-keeps').textContent, /全部官方系统提示词模板/);

  // Tier 1: 实际清空 2 份推销模板，绝不声称替换编码准则
  h.elements.get('enhance-tier-1').click();
  assert.match(h.elements.get('enhance-tier-clears').textContent, /slash_commands\.tmpl.*plugins\.tmpl/);
  assert.equal(/替换编码准则|编码准则/.test(h.elements.get('enhance-tier-replaces').textContent), false, '1档绝无替换编码准则行为');
  assert.match(h.elements.get('enhance-tier-replaces').textContent, /无/);
  assert.match(h.elements.get('enhance-tier-matrix-title').textContent, /仅清空.*推销/);

  // Tier 2: 实际清空 7 份辅助模板，保留 4 份核心模板原版，绝不声称替换推理纪律
  h.elements.get('enhance-tier-2').click();
  assert.match(h.elements.get('enhance-tier-clears').textContent, /7 份辅助指引模板|artifacts/);
  assert.match(h.elements.get('enhance-tier-keeps').textContent, /4 份核心模板.*官方原版未修改/);
  assert.equal(/轻量化推理纪律|推理纪律/.test(h.elements.get('enhance-tier-replaces').textContent), false, '2档绝无替换推理纪律行为');
  assert.match(h.elements.get('enhance-tier-replaces').textContent, /无/);

  // Tier 3: 实际重写 3 份核心行为规则，不能只描述为删减格式要求
  h.elements.get('enhance-tier-3').click();
  assert.match(h.elements.get('enhance-tier-keeps').textContent, /identity\.tmpl.*官方原版身份未修改/);
  assert.match(h.elements.get('enhance-tier-replaces').textContent, /重写 guidelines、function_call、communication_style/);
  assert.match(h.elements.get('enhance-tier-replaces').textContent, /精简工程规范/);

  // Tier 4: 保留 identity 原版未修改，严禁声称修改或极简身份定义；明确重写 3 份规则注入防幻觉护栏
  h.elements.get('enhance-tier-4').click();
  assert.match(h.elements.get('enhance-tier-keeps').textContent, /identity\.tmpl.*官方原版身份未修改/);
  assert.equal(/极简身份|精简身份/.test(h.elements.get('enhance-tier-keeps').textContent), false, '4档严禁声称极简身份');
  assert.equal(/极简系统角色定义/.test(h.elements.get('enhance-tier-matrix-title').textContent), false, '4档描述严禁声称极简角色定义');
  assert.match(h.elements.get('enhance-tier-replaces').textContent, /未读禁猜/);
  assert.match(h.elements.get('enhance-tier-replaces').textContent, /真实工具实测验证/);
  assert.match(h.elements.get('enhance-tier-meaning').textContent, /不升级底层模型智能/);
  assert.match(h.elements.get('enhance-tier-meaning').textContent, /不能保证绝对不犯错/);

  // 5. 校验三语言（zh-CN, zh-TW, en）同步覆盖
  for (const lang of ['zh-CN', 'zh-TW', 'en']) {
    api.setPanelLanguage(lang);
    for (let t = 0; t <= 4; t++) {
      assert.ok(api.translateForTest(`enhance.tier.${t}.short`).length > 0);
      assert.ok(api.translateForTest(`enhance.tier.${t}.desc`).length > 0);
      assert.ok(api.translateForTest(`enhance.tier.${t}.keeps`).length > 0);
      assert.ok(api.translateForTest(`enhance.tier.${t}.clears`).length > 0);
      assert.ok(api.translateForTest(`enhance.tier.${t}.replaces`).length > 0);
      assert.ok(api.translateForTest(`enhance.tier.${t}.meaning`).length > 0);
    }
  }

  h.api.dispose();
});

test('v0.8.3 Obsidian Prism 伴侣精简：确认旧版整页汉化与品牌标题三态已彻底删除', () => {
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'src', 'i18n', 'i18n-runtime.js')), false, '整页 DOM 汉化运行时应已删除');
  const modInstaller = require('../src/installer/modular-installer');
  assert.equal(typeof modInstaller.generateChinesePreloadCode, 'undefined', '旧版 generateChinesePreloadCode 应已移除');
  assert.equal(typeof modInstaller.generateMeterPreloadCode, 'function', '保留主面板 preload 生成器');
  const notifI18n = require('../src/runtime/macos-notification-i18n');
  assert.equal(typeof notifI18n.installNotificationLocalization, 'function', '保留独立 notificationI18n 运行时');

  const h = createTestHarness();
  try {
    assert.equal(h.elements.get('btn-brand-hidden'), undefined, '不应再挂载 btn-brand-hidden');
    assert.equal(h.elements.get('btn-brand-translated'), undefined, '不应再挂载 btn-brand-translated');
    assert.equal(h.elements.get('btn-brand-english'), undefined, '不应再挂载 btn-brand-english');
  } finally {
    h.api.dispose();
  }
});

test('设置页动态操作反馈三语支持与面板语言切换即时更新（且不修改宿主语言或品牌）', async () => {
  const h = createTestHarness();
  try {
    let savedPanelLangs = [];
    const globalResText = h.elements.get('enhance-global-result-text');

    h.sandbox.window.contextMeterAPI = {
      ...h.sandbox.window.contextMeterAPI,
      saveSettings: async (payload) => {
        if (payload?.panelLanguage) savedPanelLangs.push(payload.panelLanguage);
        return { ok: true };
      },
      getModulesStatus: async () => ({
        ok: true,
        data: { modules: { notificationI18n: { enabled: true, language: 'zh-CN' }, proxy: { enabled: false } } },
        disk: { proxy: true }
      }),
      toggleModule: async () => ({ ok: true, data: { modules: { notificationI18n: { enabled: true } } } }),
      getEnhanceStatus: async () => ({ ok: true, data: { supported: true, summary: { promptTier: 4, chineseTitleEnabled: true } } }),
      applyEnhancePatch: async () => ({ ok: true, needsRestart: true }),
      restoreAllEnhance: async () => ({ ok: true, needsRestart: true }),
      restartLanguageServers: async () => ({ ok: true, killed: 2 }),
      applyContextUnlock: async () => ({ ok: true, needsRestart: true }),
      restoreContextUnlock: async () => ({ ok: false, error: '原版备份不存在' })
    };

    h.elements.get('btn-ctx-settings').click();
    await new Promise(r => setTimeout(r, 25));

    // 在 EN 下测试提示词应用、LS 重启、推荐确认栏实时切换与部分失败（含中文错误翻译，不残留中文）
    h.elements.get('btn-top-lang-en').click();
    await new Promise(r => setTimeout(r, 25));
    h.elements.get('btn-enhance-apply-prompt').click();
    await new Promise(r => setTimeout(r, 25));
    assert.match(h.elements.get('enhance-prompt-result-text').textContent, /Prompt & title settings written/);

    h.elements.get('btn-enhance-restart-ls').click();
    await new Promise(r => setTimeout(r, 25));
    assert.match(globalResText.textContent, /Language server signaled to reload \(2 process\(es\) cycled\)/);

    h.elements.get('chk-rec-prompt').checked = true;
    h.elements.get('chk-rec-title').checked = true;
    h.elements.get('btn-enhance-preset-apply').click();
    const confirmText = h.elements.get('enhance-preset-confirm-text');
    assert.match(confirmText.textContent, /About to apply checked items: /);
    h.elements.get('btn-top-lang-zh-CN').click();
    await new Promise(r => setTimeout(r, 25));
    assert.match(confirmText.textContent, /即将执行以下已勾选项：/);

    h.elements.get('btn-enhance-restore-all').click();
    assert.match(confirmText.textContent, /全部恢复官方默认/);
    h.elements.get('btn-top-lang-en').click();
    await new Promise(r => setTimeout(r, 25));
    assert.match(confirmText.textContent, /"Restore All to Stock" resets these 4 items/);

    h.elements.get('btn-enhance-confirm-go').click();
    await new Promise(r => setTimeout(r, 30));
    assert.match(globalResText.textContent, /Partial completion\. Succeeded: .*; Failed: .*Original backup not found/);
    assert.doesNotMatch(globalResText.textContent, /[\u4e00-\u9fff]/, 'EN 模式下部分失败结果不得残留中文');

    h.elements.get('btn-top-lang-zh-TW').click();
    await new Promise(r => setTimeout(r, 25));
    assert.ok(savedPanelLangs.includes('en') && savedPanelLangs.includes('zh-TW'));
  } finally {
    h.api.dispose();
  }
});

test('设置页通知切换开关实时同步模块状态并触发后端写入', async () => {
  const h = createTestHarness();
  try {
    let toggleCalls = [];
    h.sandbox.window.contextMeterAPI = {
      ...h.sandbox.window.contextMeterAPI,
      getModulesStatus: async () => ({
        ok: true,
        data: { modules: { notificationI18n: { enabled: true, language: 'zh-CN' }, proxy: { enabled: false } } },
        disk: { proxy: true }
      }),
      toggleModule: async (mod, enable) => {
        toggleCalls.push({ mod, enable });
        return { ok: true, data: { modules: { notificationI18n: { enabled: Boolean(enable), language: enable ? 'zh-CN' : 'en' } } } };
      }
    };
    h.elements.get('btn-ctx-settings').click();
    await new Promise(r => setTimeout(r, 25));

    const chk = h.elements.get('chk-notif-i18n-enabled');
    chk.checked = false;
    chk.trigger('change', { target: chk });
    await new Promise(r => setTimeout(r, 25));
    assert.equal(toggleCalls.length, 1);
    assert.equal(toggleCalls[0].mod, 'notificationI18n');
    assert.equal(toggleCalls[0].enable, false);
    assert.equal(h.elements.get('notif-i18n-badge').className, 'key-pill pill-muted');
  } finally {
    try { h.api.dispose(); } catch { }
  }
});

test('Mac / 非支持平台 (#23) 明确显示不支持而非未读取，并自动取消勾选且禁用推荐预设', async () => {
  const h = createTestHarness();
  try {
    h.sandbox.window.contextMeterAPI.getEnhanceStatus = async () => ({
      ok: true,
      data: { supported: false, platform: 'darwin', arch: 'arm64' }
    });
    h.sandbox.window.contextMeterAPI.getContextUnlockStatus = async () => ({
      ok: true,
      data: { status: 'unsupported', isPlatformSupported: false, arch: 'arm64' }
    });

    const pChk = h.elements.get('chk-rec-prompt');
    const tChk = h.elements.get('chk-rec-title');
    const cChk = h.elements.get('chk-rec-ctx');
    pChk.checked = true;
    tChk.checked = true;
    cChk.checked = true;

    h.elements.get('btn-ctx-settings').click();
    await new Promise(r => setTimeout(r, 35));

    assert.equal(h.elements.get('enhance-global-badge').textContent, '当前平台不支持');
    assert.equal(h.elements.get('enhance-prompt-badge').textContent, '当前平台不支持');
    assert.equal(h.elements.get('enhance-stat-prompt').textContent, '当前平台不支持');
    assert.equal(h.elements.get('btn-enhance-apply-prompt').disabled, true);
    assert.equal(h.elements.get('chk-enhance-chinese-title').disabled, true);
    assert.equal(pChk.checked, false);
    assert.equal(pChk.disabled, true);
    assert.equal(tChk.checked, false);
    assert.equal(tChk.disabled, true);
    assert.equal(cChk.checked, false);
    assert.equal(cChk.disabled, true);
  } finally {
    h.api.dispose();
  }
});

test('异步刷新竞态不覆盖草稿、立即忙态反馈 (<100ms)、提交/结果严格一致与幂等/失败恢复', async () => {
  const h = createTestHarness();
  try {
    let resolveDelayedStatus = null;
    let statusCalls = 0;
    let resolveApply = null;
    let applyPayloads = [];

    h.sandbox.window.contextMeterAPI.getEnhanceStatus = () => {
      statusCalls++;
      if (statusCalls === 1) {
        return new Promise((resolve) => {
          resolveDelayedStatus = () => resolve({
            ok: true,
            data: { supported: true, summary: { promptTier: 1, chineseTitleEnabled: false, chineseTitleMode: 'en', syncState: 'applied_saved' } }
          });
        });
      }
      return Promise.resolve({
        ok: true,
        data: { supported: true, summary: { promptTier: 4, chineseTitleEnabled: true, chineseTitleMode: 'zh', syncState: 'applied_saved' } }
      });
    };

    h.sandbox.window.contextMeterAPI.applyEnhancePatch = (payload) => {
      applyPayloads.push(payload);
      return new Promise((resolve) => { resolveApply = resolve; });
    };

    // 1. 触发迟到的旧状态刷新，在它回包之前用户点选 Tier 4 并勾选中文标题
    const pendingRefresh = h.api.refreshEnhanceStatusForTest();
    h.elements.get('enhance-tier-4').click();
    const titleChk = h.elements.get('chk-enhance-chinese-title');
    titleChk.checked = true;
    titleChk.trigger('change', { target: titleChk });

    resolveDelayedStatus();
    await pendingRefresh;

    // 异步回包绝不能把用户的 Tier 4 和勾选状态冲成 1 / false
    assert.equal(h.api.getEnhanceStateForTest().selectedEnhanceTier, 4);
    assert.equal(h.elements.get('chk-enhance-chinese-title').checked, true);

    // 切语言也不能冲掉草稿
    h.elements.get('btn-top-lang-en').click();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(h.api.getEnhanceStateForTest().selectedEnhanceTier, 4);
    assert.equal(h.elements.get('chk-enhance-chinese-title').checked, true);
    h.elements.get('btn-top-lang-zh-CN').click();
    await new Promise(r => setTimeout(r, 25));

    // 2. 点击应用按钮：同步立即可见忙态且禁重入，yield 后才发出 IPC，防止卡顿假死
    const applyBtn = h.elements.get('btn-enhance-apply-prompt');
    const t0 = Date.now();
    applyBtn.click();
    assert.equal(applyBtn.disabled, true);
    assert.equal(applyBtn.textContent, '正在写入提示词…');
    assert.equal(h.elements.get('enhance-prompt-result').style.display, 'block');
    assert.equal(h.elements.get('enhance-prompt-result-text').textContent, '正在写入提示词…');
    assert.ok(Date.now() - t0 < 100);

    // 等待 yield 后真实发出请求，并验证防重复点击
    await new Promise(r => setTimeout(r, 25));
    assert.equal(applyPayloads.length, 1);
    applyBtn.click();
    assert.equal(applyPayloads.length, 1, '忙态期间重复点击必须被防重入拦截');

    // 3. 后端返回失败后，控件必须恢复可操作
    resolveApply({ ok: false, error: '目标文件被锁定' });
    await new Promise(r => setTimeout(r, 25));
    assert.equal(applyBtn.disabled, false);
    assert.match(h.elements.get('enhance-prompt-result-text').textContent, /目标文件被锁定/);

    // 4. 再次点击应用成功：结果文案严格反映真实写入（中文标题：已开启），不再矛盾报「原版英文」
    h.sandbox.window.contextMeterAPI.applyEnhancePatch = async (payload) => {
      applyPayloads.push(payload);
      return {
        ok: true,
        changed: true,
        needsRestart: true,
        appliedPromptTier: 4,
        appliedChineseTitleEnabled: true,
        status: {
          supported: true,
          summary: {
            promptTier: 4,
            chineseTitleEnabled: true,
            chineseTitleMode: 'zh',
            pendingLsRestart: true,
            syncState: 'pending_ls_restart'
          }
        }
      };
    };
    applyBtn.click();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(applyPayloads[1].promptTier, 4);
    assert.equal(applyPayloads[1].chineseTitle, true);
    assert.match(h.elements.get('enhance-prompt-result-text').textContent, /中文标题：已写入磁盘/);
    assert.equal(h.elements.get('enhance-stat-title').textContent, '已写入磁盘（待重新加载）');

    // 5. 幂等重应用（changed: false, needsRestart: false）：提示无需重复写入且不提示重启语言服务
    h.sandbox.window.contextMeterAPI.applyEnhancePatch = async () => ({
      ok: true,
      changed: false,
      needsRestart: false,
      appliedPromptTier: 4,
      appliedChineseTitleEnabled: true,
      status: {
        supported: true,
        summary: { promptTier: 4, chineseTitleEnabled: true, chineseTitleMode: 'zh', pendingLsRestart: false, syncState: 'runtime_confirmed' }
      }
    });
    applyBtn.click();
    await new Promise(r => setTimeout(r, 30));
    assert.match(h.elements.get('enhance-prompt-result-text').textContent, /已是目标状态/);
    assert.equal(h.elements.get('btn-enhance-restart-ls').hidden, true);
    assert.equal(h.elements.get('enhance-global-badge').textContent, '已写入 · 进程已重载');
  } finally {
    h.api.dispose();
  }
});

test('免 TUN 前端生命周期：输入保留不冲掉、区分待重启/运行中已生效，及 Live HTTP 测试降级', async () => {
  const h = createTestHarness();
  try {
    let toggleArgs = [];
    let fetchCalls = [];
    h.sandbox.window.contextMeterAPI.getModulesStatus = async () => ({
      ok: true,
      data: {
        modules: {
          chinese: { enabled: false, brandTitle: 'english' },
          proxy: { enabled: true, proxyUrl: 'http://127.0.0.1:7897', bypassList: 'localhost,127.0.0.1' }
        }
      },
      disk: { chinese: true, proxy: true },
      runtime: { proxyActive: false, runtimeProxyUrl: null, proxyNeedsRestart: true }
    });
    h.sandbox.window.contextMeterAPI.toggleModule = async (name, enable, opts) => {
      toggleArgs.push({ name, enable, opts });
      return {
        ok: true,
        status: 'config_toggled',
        data: { modules: { chinese: { enabled: false }, proxy: { enabled: enable, proxyUrl: opts.proxyUrl || 'http://127.0.0.1:7897' } } },
        disk: { chinese: true, proxy: true },
        runtime: { proxyActive: false, proxyNeedsRestart: Boolean(enable) },
        restartRequired: Boolean(enable)
      };
    };

    h.elements.get('btn-toggle-proxy').click();
    await new Promise(r => setTimeout(r, 25));

    // 配置开启但启动时未激活 -> 明确展示待重启生效
    assert.equal(h.elements.get('proxy-badge').textContent, '⏳ 已配置 · 待重启生效');
    const urlInput = h.elements.get('input-proxy-url');
    urlInput.value = 'http://127.0.0.1:17890';
    urlInput.trigger('input');

    // 未保存前后台刷新不得覆盖用户输入，且保存配置按钮自动显示
    h.elements.get('btn-rehydrate-refresh').click();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(urlInput.value, 'http://127.0.0.1:17890');
    assert.equal(h.elements.get('btn-save-proxy-config').hidden, false);

    // 点击保存代理地址按钮直接保存新端口并维持开启态
    h.elements.get('btn-save-proxy-config').click();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(toggleArgs[0].name, 'proxy');
    assert.equal(toggleArgs[0].enable, true);
    assert.equal(toggleArgs[0].opts.proxyUrl, 'http://127.0.0.1:17890');

    // 验证 Live HTTP 模式无 contextMeterAPI.testProxy 时 fallback 到 /test-proxy
    delete h.sandbox.window.contextMeterAPI.testProxy;
    h.sandbox.window.__AGContextMeterLive = { port: 45678, token: 'live-secret' };
    h.sandbox.fetch = async (url, init) => {
      fetchCalls.push({ url, init });
      return {
        ok: true,
        json: async () => ({
          ok: true,
          data: { configValid: true, proxyReachable: true, internetReachable: true, modelCallVerified: false }
        })
      };
    };
    h.elements.get('btn-test-proxy').click();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, 'http://127.0.0.1:45678/test-proxy');
  } finally {
    h.api.dispose();
  }
});

test('冷启动与连续5次会话切换性能隔离：切路由不强刷全量历史、加载中可开关面板且不泄露旧会话数值', async () => {
  const historyCalls = [];
  const pendingHistory = [];
  const pendingScans = [];
  const pendingFetches = [];
  const listeners = new Map();
  const elements = new Map();
  const docElements = new Map();

  const makeEl = (tag = 'div') => {
    const attrs = new Map();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      style: { display: '', opacity: '', cssText: '', setProperty() { }, removeProperty() { }, getPropertyValue() { return ''; } },
      children,
      hidden: false,
      textContent: '',
      innerHTML: '',
      disabled: false,
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); if (v) docElements.set(String(v), el); },
      get childNodes() { return this.children; },
      classList: { add() { }, remove() { }, contains() { return false; }, toggle() { } },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') docElements.set(String(v), el); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener(type, fn) { if (!listeners.has(el)) listeners.set(el, new Map()); listeners.get(el).set(type, fn); },
      removeEventListener() { },
      appendChild(c) { children.push(c); return c; },
      replaceChildren() { this.children = []; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      click() { listeners.get(el)?.get('click')?.({ detail: 0, preventDefault() { }, stopPropagation() { } }); },
      getBoundingClientRect() { return { top: 8, left: 600, right: 680, bottom: 32, width: 80, height: 24 }; }
    };
    return el;
  };

  const shadow = {
    innerHTML: '',
    getElementById(id) {
      if (!elements.has(id)) {
        const el = makeEl('div');
        el.id = id;
        if (id.startsWith('panel-')) el.hidden = true;
        elements.set(id, el);
      }
      return elements.get(id);
    },
    querySelector(sel) { return sel.startsWith('#') ? this.getElementById(sel.slice(1)) : null; },
    querySelectorAll() { return []; }
  };

  const hostEl = makeEl('div');
  hostEl.remove = () => { };
  hostEl.attachShadow = () => shadow;
  const intervals = [];
  const doc = {
    getElementById: id => docElements.get(id) || shadow.getElementById(id),
    querySelector: sel => sel.startsWith('#') ? doc.getElementById(sel.slice(1)) : null,
    querySelectorAll: () => [],
    createElement: (() => { let first = true; return tag => { if (first) { first = false; return hostEl; } return makeEl(tag); }; })(),
    body: makeEl('body'),
    documentElement: makeEl('html'),
    addEventListener() { },
    removeEventListener() { },
    hidden: false
  };
  const sandbox = {
    console, Date, Math, String, Number, Boolean, Array, Object, RegExp, JSON, AbortController,
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
    document: doc,
    window: {
      __APP_CONFIG__: { csrfToken: 'test-csrf' },
      location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
      document: doc,
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener() { },
      removeEventListener() { },
      contextMeterAPI: {
        getSettings: async () => ({ ok: true, data: {} }),
        getTokenHistory: force => new Promise(resolve => {
          historyCalls.push(Boolean(force));
          pendingHistory.push(resolve);
        }),
        getQuota: () => new Promise(() => { }),
        scan: id => new Promise(resolve => pendingScans.push({ id, resolve }))
      }
    },
    __AGContextMeterCore: core,
    setTimeout: (fn) => setTimeout(fn, 0),
    clearTimeout() { },
    setInterval(fn) { intervals.push(fn); return intervals.length; },
    clearInterval() { },
    fetch(url, opts) { return new Promise(resolve => pendingFetches.push({ url, opts, resolve })); }
  };
  sandbox.window.window = sandbox.window;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);

  const api = sandbox.__AGContextMeter;
  try {
    // 1. 数据未就绪时：初始触发一次非强制 getTokenHistory(false)，同时顶栏面板立即可打开关闭
    assert.equal(historyCalls.length, 1);
    assert.equal(historyCalls[0], false, '冷启动历史采集必须使用非强制 force=false');
    const initialPercentText = elements.get('percent').textContent;
    const initialAmountText = elements.get('amount').textContent;
    assert.match(initialAmountText, /真实量未知/);

    elements.get('badge').click();
    assert.equal(elements.get('panel').hidden, false, '历史与扫描未返回时上下文面板仍须立即打开');
    elements.get('badge').click();
    assert.equal(elements.get('panel').hidden, true, '上下文面板须可立即关闭');

    elements.get('badge-quota').click();
    assert.equal(elements.get('panel-quota').hidden, false, '额度未就绪时额度面板仍须立即打开');
    elements.get('badge-quota').click();

    // 解决初始历史数据
    pendingHistory[0]({
      ok: true,
      data: {
        updatedAt: '2026-11-16 04:00:00',
        summary: { grandTotalTokens: 123456, todayTokens: 5000, monthTokens: 50000, yearTokens: 123456 },
        dailyMap: { '2026-11-16': { total: 5000, input: 4000, cache: 500, output: 500, steps: 2 } }
      }
    });
    await new Promise(r => setTimeout(r, 15));

    // 先让会话 1111 拿到有效数据
    pendingFetches[0].resolve({
      ok: true,
      json: async () => ({
        generatorMetadata: [{ chatModel: { usage: { inputTokens: 80000 }, chatStartMetadata: { contextWindowMetadata: { maxContextTokens: 200000 } } } }]
      })
    });
    await new Promise(r => setTimeout(r, 15));
    assert.match(elements.get('percent').textContent, /^40\.0%/);
    assert.match(elements.get('amount').textContent, /80K \(40%\)/);

    // 2. 打开 tokens 面板时有效缓存 (<15s) 存在 -> 秒开且不得触发强制刷新
    elements.get('badge-tokens').click();
    assert.equal(elements.get('panel-tokens').hidden, false);
    assert.equal(historyCalls.length, 1, '打开 Token 面板复用有效缓存，不重新全盘重扫');

    // 3. 连续快速切换 5 个会话，验证：绝不触发 getTokenHistory(true)，每次立即清空旧会话值，且旧扫描结果绝不覆盖新会话
    const routes = ['22222222', '33333333', '44444444', '55555555', '66666666'];
    for (const r of routes) {
      const p = `/c/${r}-1111-1111-1111-111111111111`;
      sandbox.location.pathname = p;
      sandbox.window.location.pathname = p;
      intervals[0]();
      assert.equal(elements.get('percent').textContent, initialPercentText, `切至 ${r} 瞬间绝不能残留上个会话的 40%`);
      assert.match(elements.get('amount').textContent, /真实量未知/, `切至 ${r} 瞬间须立即显示真实量未知`);
      assert.equal(api.snapshot().latest, null);
    }
    assert.equal(historyCalls.includes(true), false, '连续 5 次切路由绝不能触发强制 getTokenHistory(true)');
    assert.equal(historyCalls.length, 1, '切路由期间不得新增任何全量历史重扫');

    // 旧会话 scan 迟到返回，不得污染最终会话 66666666
    const oldScan = pendingScans[0];
    oldScan.resolve({
      ok: true,
      data: {
        conversation: oldScan.id,
        scannedAt: Date.now() + 9999,
        latest: { actual: 199000, max: 200000, percent: 99, limitType: 'default' },
        session: { userMessages: 10, assistantMessages: 10, groups: {}, total: { chars: 100, low: 10, high: 20 }, attachments: [], unknownFiles: 0, complete: true }
      }
    });
    await new Promise(r => setTimeout(r, 15));
    assert.equal(api.snapshot().latest, null, '旧会话迟到 scan 不得覆盖新会话 66666666');
    assert.equal(elements.get('percent').textContent, initialPercentText);
  } finally {
    api.dispose();
  }
});

test('collectTokenHistoryAsync 后台 Worker 隔离执行、保持主线程低停顿且返回一致汇总', async () => {
  const os = require('node:os');
  const { collectTokenHistoryAsync } = require('../src/core/meter-collector');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-worker-hist-'));
  const brainDir = path.join(tempDir, 'brain', '11111111-1111-1111-1111-111111111111');
  fs.mkdirSync(brainDir, { recursive: true });
  fs.writeFileSync(path.join(brainDir, 'transcript.jsonl'), [
    JSON.stringify({
      created_at: '2026-11-16T02:00:00.000Z',
      model: 'gemini-3.8-flash',
      chatModel: {
        usage: { inputTokens: 1500, cacheReadTokens: 500, outputTokens: 300, responseId: 'resp_worker_test_1' }
      }
    })
  ].join('\n'), 'utf8');

  let maxGap = 0;
  let last = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    const gap = now - last - 10;
    if (gap > maxGap) maxGap = gap;
    last = now;
  }, 10);

  try {
    const res = await collectTokenHistoryAsync({
      agDir: tempDir,
      agCliDir: path.join(tempDir, 'nonexistent-cli'),
      force: true,
      userStatus: null
    });
    assert.equal(res.summary.grandTotalTokens, 2300);
    assert.equal(res.summary.totalInputTokens, 1500);
    assert.equal(res.summary.totalCacheTokens, 500);
    assert.equal(res.summary.totalOutputTokens, 300);
    assert.ok(fs.existsSync(path.join(tempDir, 'token_usage_archive_v2.json')), 'Worker 路径必须完成 v2 归档持久化');
    assert.ok(maxGap < 500, `Worker 执行期间主线程事件循环停顿过大: ${maxGap.toFixed(1)}ms`);
  } finally {
    clearInterval(timer);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('recordModelCallsAsync 后台 Worker 串行入账与 O(S+R) 索引化消重在大规模账本下不阻塞主线程', async () => {
  const os = require('node:os');
  const { performance } = require('node:perf_hooks');
  const { recordModelCalls, recordModelCallsAsync, loadPricingLedger } = require('../src/core/meter-collector');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-record-async-'));

  try {
    // 构造 2000 条已落盘真实调用 + 120 条待消重 step fallback 记录
    const seedCalls = [];
    for (let i = 0; i < 2000; i++) {
      seedCalls.push({
        callId: `resp_bulk_${i}`,
        source: 'desktop',
        cascadeId: `conv-bulk-${i % 40}`,
        stepIndex: i,
        model: 'gemini-3.8-flash',
        inputTokens: 1000 + i,
        cacheTokens: 200,
        outputTokens: 150,
        status: 'final',
        created_at: '2026-11-16T01:00:00.000Z'
      });
    }
    const seedRes = recordModelCalls(seedCalls, { agDir: tempDir });
    assert.equal(seedRes.ok, true);

    let maxGap = 0;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const gap = now - last - 10;
      if (gap > maxGap) maxGap = gap;
      last = now;
    }, 10);

    try {
      const incoming = [
        {
          callId: 'conv-bulk-7#7',
          source: 'desktop',
          cascadeId: 'conv-bulk-7',
          stepIndex: 7,
          model: 'gemini-3.8-flash',
          inputTokens: 1007,
          cacheTokens: 200,
          outputTokens: 150,
          status: 'final',
          created_at: '2026-11-16T01:00:00.000Z'
        },
        {
          callId: 'resp_async_new_9999',
          source: 'desktop',
          cascadeId: 'conv-bulk-7',
          stepIndex: 99,
          model: 'gemini-3.8-flash',
          inputTokens: 5500,
          cacheTokens: 500,
          outputTokens: 420,
          status: 'final',
          created_at: '2026-11-16T02:30:00.000Z'
        }
      ];
      const r1 = await recordModelCallsAsync(incoming, { agDir: tempDir });
      assert.equal(r1.ok, true);
      assert.equal(r1.changed, true);

      const r2 = await recordModelCallsAsync([seedCalls[0]], { agDir: tempDir });
      assert.equal(r2.ok, true);
      assert.equal(r2.changed, false);

      const after = loadPricingLedger(tempDir);
      assert.ok(after.calls['resp_async_new_9999'], '新增记录必须持久化至账本');
      assert.equal(after.calls['conv-bulk-7#7'], undefined, '重复 step fallback 应被准确消重合并');
      assert.ok(maxGap < 500, `recordModelCallsAsync 不应阻塞主线程事件循环: maxGap=${maxGap.toFixed(1)}ms`);
    } finally {
      clearInterval(timer);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('analyzeSteps 工具步骤流式统计与 getKnownModelProducts 缓存命中及配置变更失效验证', async () => {
  const { analyzeSteps } = require('../src/core/meter-core');
  const stepResult = analyzeSteps([
    {
      userInput: { userResponse: '你好 Antigravity' }
    },
    {
      toolCall: {
        name: 'run_cmd',
        args: { command: 'echo hello', nested: ['a', 'b', 123, true] },
        metadata: 'should_be_skipped'
      },
      type: 'TOOL_CALL',
      media: [{ uri: 'file:///tmp/demo.png', mimeType: 'image/png', description: 'demo' }]
    }
  ]);
  assert.ok(stepResult.groups.tools.chars > 0);
  assert.ok(stepResult.groups.tools.bytes >= stepResult.groups.tools.chars);
  assert.equal(stepResult.media.length, 1, '工具步骤顶层 media 仍需计入附件清单');
  assert.equal(stepResult.media[0].name, 'demo');

  const h = createTestHarness();
  try {
    h.api.setSpeedRecordsForTest([
      { callId: 'sp1', modelExactId: 'gemini-3.8-flash', model: 'Gemini 3.8 Flash', durationSec: 1.1, tps: 80 },
      { callId: 'sp2', modelExactId: 'gemini-3.8-flash', model: 'Gemini 3.8 Flash', durationSec: 1.2, tps: 82 }
    ], [
      { callId: 'sc1', modelExactId: 'gemini-4-carbon', model: 'Gemini 4 Carbon' }
    ]);
    const list1 = h.api.getKnownModelProductsForTest();
    const list2 = h.api.getKnownModelProductsForTest();
    assert.ok(list1.some(p => p.productKey.includes('gemini-4-carbon')));
    assert.equal(list1.length, list2.length);
    list1[0].members.push({ modelId: 'mutated-clone' });
    const list3 = h.api.getKnownModelProductsForTest();
    assert.ok(!list3[0].members.some(m => m.modelId === 'mutated-clone'), '缓存返回副本不应被外部数组修改污染');

    h.api.setModelCapabilitiesForTest({
      'gemini-4-carbon': { maxTokens: 1000000, maxOutputTokens: 65536 }
    });
    const list4 = h.api.getKnownModelProductsForTest();
    const carbonProd = list4.find(p => p.productKey.includes('gemini-4-carbon'));
    assert.ok(carbonProd);
    assert.equal(carbonProd.members[0].maxTokens, 1000000, '能力表变更必须立即穿透产品缓存');
  } finally {
    h.api.dispose();
  }
});

test('SPA history.pushState 切换路由在微任务内立即清除旧会话显示且 dispose 还原原生 history', async () => {
  let sbRef = null;
  const rawPush = function (_s, _t, url) {
    if (typeof url === 'string' && sbRef) {
      sbRef.location.pathname = url;
      sbRef.window.location.pathname = url;
    }
  };
  const rawReplace = function (_s, _t, url) {
    if (typeof url === 'string' && sbRef) {
      sbRef.location.pathname = url;
      sbRef.window.location.pathname = url;
    }
  };
  const h = createTestHarness({
    setupSandbox(sb) {
      sbRef = sb;
      sb.history = { pushState: rawPush, replaceState: rawReplace };
    }
  });
  try {
    h.api.setContextLatestForTest({
      model: 'gemini-3.8-flash',
      contextUsed: 50000,
      contextLimit: 200000,
      inputTokens: 40000,
      outputTokens: 10000,
      totalTokens: 50000,
      hasChatModel: true,
      hasValidInput: true,
      isFinal: true
    });
    const beforeSnap = h.api.snapshot();
    assert.ok(beforeSnap.latest, '初始会话应有已加载数据');

    sbRef.history.pushState({}, '', '/c/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
    await Promise.resolve();
    await Promise.resolve();
    const afterSnap = h.api.snapshot();
    assert.equal(afterSnap.route, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
    assert.equal(afterSnap.latest, null, '切会话后未等待 500ms 定时器也必须在微任务内清空旧会话数据');
  } finally {
    h.api.dispose();
    assert.equal(sbRef.history.pushState, rawPush, 'dispose 应精确还原原始 pushState');
    assert.equal(sbRef.history.replaceState, rawReplace, 'dispose 应精确还原原始 replaceState');
  }
});

test('ELV-47 & ELV-60: macos-notification-i18n 严格独立隔离（不写 __AGY_I18N_*）且安全解析损坏配置', async () => {
  const vm = require('vm');
  const os = require('os');
  const fs = require('fs');
  const path = require('path');
  const { loadModulesConfig } = require('../src/runtime/modules-config');

  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-ch-state-'));
  try {
    fs.writeFileSync(path.join(tmpState, 'modules.json'), '{ broken json', 'utf8');
    const loaded = loadModulesConfig({ stateDir: tmpState });
    assert.equal(loaded.__configCorrupted, true, 'modules.json 损坏时必须标记 __configCorrupted');

    const notifCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'runtime', 'macos-notification-i18n.js'), 'utf8');
    const sb = { window: {}, globalThis: null, setTimeout, clearTimeout };
    sb.window = sb;
    sb.globalThis = sb;
    vm.runInNewContext(notifCode, sb);
    assert.equal('__AGY_I18N_INITIALIZED__' in sb, false, '绝不写入 Obsidian Prism 检测的宿主全局标');
    assert.equal('__AGY_I18N_CONFIG__' in sb, false);
    assert.equal('__AGY_I18N_DATA__' in sb, false);
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

test('ELV-44 & ELV-61 & ELV-62: 代理配置优先隔离不回落旧 proxy.json、强制覆盖污染 env、Webview Session 同步及真实启动快照隔离', async () => {
  const vm = require('vm');
  const os = require('os');
  const fs = require('fs');
  const path = require('path');
  const { generateProxyUtilsCode } = require('../src/installer/modular-installer');
  const { applyProxyEnvironment, detectProxyConfig, normalizeProxyUrl } = require('../src/core/meter-proxy');
  const { inspectDiskModules, invalidateDiskModulesCache } = require('../src/runtime/modules-config');
  const { builtinAsar } = require('../src/installer/asar-engine');

  assert.equal(normalizeProxyUrl(' http://127.0.0.1:7897/ '), 'http://127.0.0.1:7897');
  assert.equal(normalizeProxyUrl('socks5h://127.0.0.1:7898/'), 'socks5h://127.0.0.1:7898');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-proxy-elv61-'));
  try {
    const legacyProxyFile = path.join(tmpDir, 'proxy.json');
    const unifiedFile = path.join(tmpDir, 'modules.json');
    fs.writeFileSync(legacyProxyFile, JSON.stringify({
      enabled: true,
      httpProxy: 'http://127.0.0.1:7897'
    }), 'utf8');

    // 1. modules.json 损坏时不得滑落激活旧 proxy.json
    fs.writeFileSync(unifiedFile, '{ invalid json', 'utf8');
    const brokenDetect = detectProxyConfig({ candidates: [unifiedFile, legacyProxyFile] });
    assert.equal(brokenDetect.enabled, false, '损坏的 modules.json 必须拦截回落旧 proxy.json');

    // 2. modules.json 启用 socks5h 并带有尾部斜杠时，utils 注入块必须覆写污染环境变量，且向 Electron 映射为 socks5://
    fs.writeFileSync(unifiedFile, JSON.stringify({
      schemaVersion: '0.8.3',
      modules: {
        proxy: {
          enabled: true,
          proxyUrl: 'socks5h://127.0.0.1:17898/',
          bypassList: 'localhost,127.0.0.1,<local>'
        }
      }
    }), 'utf8');

    const proxyCode = generateProxyUtilsCode({ enabled: false });
    const switches = [];
    const sessionCalls = [];
    const createdSessionHandlers = [];
    const whenReadyPromise = Promise.resolve();
    const fakeDefaultSess = { setProxy: async (opts) => { sessionCalls.push({ target: 'default', ...opts }); } };
    const fakeWebviewSess = { setProxy: async (opts) => { sessionCalls.push({ target: 'webview-anon', ...opts }); } };
    const fakeDynamicSess = { setProxy: async (opts) => { sessionCalls.push({ target: 'dynamic', ...opts }); } };
    const mockElectron = {
      app: {
        commandLine: { appendSwitch: (k, v) => switches.push([k, v]) },
        on: (ev, cb) => { if (ev === 'session-created') createdSessionHandlers.push(cb); },
        whenReady: () => whenReadyPromise
      },
      session: {
        defaultSession: fakeDefaultSess,
        fromPartition: (p) => (p === 'persist:hub-browser-anonymous' ? fakeWebviewSess : null)
      }
    };
    const sb = {
      require: (id) => (id === 'electron' ? mockElectron : require(id)),
      process: {
        platform: process.platform,
        env: {
          AG_METER_STATE_DIR: tmpDir,
          HTTP_PROXY: 'http://stale-dead-proxy:10809',
          HTTPS_PROXY: 'http://stale-dead-proxy:10809',
          http_proxy: 'http://stale-dead-proxy:10809'
        }
      },
      console: { warn: () => { } },
      globalThis: null
    };
    sb.globalThis = sb;
    vm.runInNewContext(proxyCode, sb);
    await whenReadyPromise;
    await new Promise(r => setImmediate(r));
    createdSessionHandlers.forEach(fn => fn(fakeDynamicSess));
    await new Promise(r => setImmediate(r));

    assert.equal(sb.process.env.HTTP_PROXY, 'socks5h://127.0.0.1:17898', '必须强行覆写残留的旧环境变量代理');
    assert.equal(sb.process.env.https_proxy, 'socks5h://127.0.0.1:17898');
    assert.equal(sb.process.env.NODE_USE_ENV_PROXY, '1');
    assert.deepEqual(switches[0], ['proxy-server', 'socks5://127.0.0.1:17898'], 'Chromium 开关应将 socks5h 映射为 socks5');
    assert.ok(sessionCalls.some(c => c.target === 'default' && c.proxyRules === 'socks5://127.0.0.1:17898'));
    assert.ok(sessionCalls.some(c => c.target === 'webview-anon' && c.proxyRules === 'socks5://127.0.0.1:17898'));
    assert.ok(sessionCalls.some(c => c.target === 'dynamic' && c.proxyRules === 'socks5://127.0.0.1:17898'));
    assert.equal(sb.globalThis.__AG_PROXY_BOOT_INFO__.injectedAtStartup, true);
    assert.equal(sb.globalThis.__AG_PROXY_BOOT_INFO__.active, true);
    assert.equal(sb.globalThis.__AG_PROXY_BOOT_INFO__.proxyUrl, 'socks5h://127.0.0.1:17898');

    // 3. 验证 inspectDiskModules 对新生成 Proxy 代码仍判定 proxyReady=true，且 applyProxyEnvironment({ overrideExisting: true }) 覆盖旧 env
    const pkgDir = path.join(tmpDir, 'pkg');
    fs.mkdirSync(path.join(pkgDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'dist', 'utils.js'), `${proxyCode}\n"use strict";`, 'utf8');
    fs.writeFileSync(path.join(pkgDir, 'dist', 'preload.js'), '"use strict";', 'utf8');
    const asarFile = path.join(tmpDir, 'proxy-ready.asar');
    await builtinAsar.createPackageWithOptions(pkgDir, asarFile, {});
    invalidateDiskModulesCache(asarFile);
    const inspected = inspectDiskModules(asarFile, { useCache: false });
    assert.equal(inspected.proxyReady, true, '新版 ProxyNoTun 注入块必须完整通过 inspectDiskModules 校验');

    const pollutedEnv = { HTTP_PROXY: 'http://stale:9999', https_proxy: 'http://stale:9999' };
    applyProxyEnvironment(pollutedEnv, { candidates: [unifiedFile], overrideExisting: true });
    assert.equal(pollutedEnv.HTTP_PROXY, 'socks5h://127.0.0.1:17898');
    assert.equal(pollutedEnv.https_proxy, 'socks5h://127.0.0.1:17898');
    assert.equal(pollutedEnv.NODE_USE_ENV_PROXY, '1');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ELV-44 & ELV-62: bootProxySnapshot 严禁未注入即虚报 active，部分注入 ASAR 返回明确原因与外部可执行指引', async () => {
  const os = require('os');
  const fs = require('fs');
  const path = require('path');
  const { builtinAsar } = require('../src/installer/asar-engine');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-partial-boot-'));
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const prevAsarPath = process.env.AG_ASAR_PATH;
  const prevHttp = process.env.HTTP_PROXY;
  const prevHttps = process.env.HTTPS_PROXY;
  try {
    process.env.AG_METER_STATE_DIR = tmpDir;
    delete process.env.HTTP_PROXY;
    delete process.env.HTTPS_PROXY;
    delete globalThis.__AG_PROXY_BOOT_INFO__;

    // 写入开启免 TUN 的配置，但当前进程并未启动注入 -> bootProxySnapshot 不应虚报 active
    fs.writeFileSync(path.join(tmpDir, 'modules.json'), JSON.stringify({
      schemaVersion: '0.8.3',
      modules: {
        chinese: { enabled: false, language: 'en', brandTitle: 'english' },
        proxy: { enabled: true, proxyUrl: 'http://127.0.0.1:18888', bypassList: 'localhost' }
      }
    }), 'utf8');

    // 重新加载 meter-main 模拟新启动进程（未走 utils.js 代理注入）
    delete require.cache[require.resolve('../src/installer/meter-main')];
    const { registerMeterIpcHandlers } = require('../src/installer/meter-main');
    const handlers = {};
    registerMeterIpcHandlers({ handle: (ch, fn) => { handlers[ch] = fn; } }, {});
    const localFrame = { url: 'https://127.0.0.1:5173/' };
    const ev = { senderFrame: localFrame, sender: { mainFrame: localFrame } };

    // 构造一个带标记但实际缺失资源的残缺 ASAR
    const pkgDir = path.join(tmpDir, 'partial-pkg');
    fs.mkdirSync(path.join(pkgDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'dist', 'utils.js'), '// --- Antigravity Proxy NoTun Injection Start ---\n"use strict";\n// --- Antigravity Proxy NoTun Injection End ---', 'utf8');
    fs.writeFileSync(path.join(pkgDir, 'dist', 'preload.js'), '// --- Antigravity Chinese Localization Injection Start ---\n// empty\n// --- Antigravity Chinese Localization Injection End ---', 'utf8');
    const partialAsar = path.join(tmpDir, 'partial.asar');
    await builtinAsar.createPackageWithOptions(pkgDir, partialAsar, {});
    process.env.AG_ASAR_PATH = partialAsar;

    const statusRes = await handlers['context-meter:modules-status'](ev, partialAsar);
    assert.equal(statusRes.ok, true);
    assert.equal(statusRes.runtime.proxyActive, false, '未注入启动标记且无环境代理时绝不谎报 proxyActive=true');
    assert.equal(statusRes.runtime.proxyNeedsRestart, true);
    assert.equal(statusRes.disk.proxy, true);
    assert.equal(statusRes.disk.proxyReady, false);

    const togglePartialRes = await handlers['context-meter:toggle-module'](ev, 'proxy', true);
    assert.equal(togglePartialRes.ok, false);
    assert.equal(togglePartialRes.status, 'install_failed');
    assert.match(togglePartialRes.error, /未注入/);
  } finally {
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR; else process.env.AG_METER_STATE_DIR = prevStateDir;
    if (prevAsarPath === undefined) delete process.env.AG_ASAR_PATH; else process.env.AG_ASAR_PATH = prevAsarPath;
    if (prevHttp === undefined) delete process.env.HTTP_PROXY; else process.env.HTTP_PROXY = prevHttp;
    if (prevHttps === undefined) delete process.env.HTTPS_PROXY; else process.env.HTTPS_PROXY = prevHttps;
    delete require.cache[require.resolve('../src/installer/meter-main')];
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('PR #47 / Issue #46: 推荐配置复选框按磁盘真实开关同步、仅提交差异、取消已开启项走恢复且不冲掉用户草稿', async () => {
  const applyEnhanceCalls = [];
  const toggleCalls = [];
  const unlockCalls = [];
  const restoreUnlockCalls = [];
  const h = createTestHarness({
    setupSandbox(sb) {
      sb.window.contextMeterAPI.getEnhanceStatus = async () => ({
        ok: true,
        data: {
          supported: true,
          summary: {
            promptTier: 4,
            chineseTitleEnabled: false,
            chineseTitleMode: 'default',
            pendingLsRestart: false
          }
        }
      });
      sb.window.contextMeterAPI.getContextUnlockStatus = async () => ({
        ok: true,
        data: {
          isPlatformSupported: true,
          status: 'applied',
          configuredMode: 'dynamic',
          configuredLimitTokens: null
        }
      });
      sb.window.contextMeterAPI.getModulesStatus = async () => ({
        ok: true,
        data: {
          modules: {
            chinese: { enabled: false, language: 'en', brandTitle: 'english' },
            proxy: { enabled: false, proxyUrl: '' }
          }
        },
        disk: { chinese: true, chineseReady: true, proxy: true, proxyReady: true },
        runtime: { chineseActive: false, chineseNeedsRestart: false, proxyActive: false, proxyNeedsRestart: false }
      });
      sb.window.contextMeterAPI.applyEnhancePatch = async (payload) => {
        applyEnhanceCalls.push(payload);
        return {
          ok: true,
          changed: true,
          needsRestart: true,
          status: {
            supported: true,
            summary: {
              promptTier: payload.promptTier ?? 4,
              chineseTitleEnabled: Boolean(payload.chineseTitle),
              chineseTitleMode: payload.chineseTitle ? 'zh' : 'default'
            }
          }
        };
      };
      sb.window.contextMeterAPI.toggleModule = async (name, enable, opts) => {
        toggleCalls.push({ name, enable, opts });
        return {
          ok: true,
          status: 'config_toggled',
          data: { modules: { chinese: { enabled: Boolean(enable), language: opts?.language || 'en', brandTitle: opts?.brandTitle || 'english' }, proxy: { enabled: false } } },
          disk: { chinese: true, chineseReady: true, proxy: true, proxyReady: true },
          runtime: { chineseActive: false, chineseNeedsRestart: Boolean(enable) }
        };
      };
      sb.window.contextMeterAPI.applyContextUnlock = async (payload) => {
        unlockCalls.push(payload);
        return { ok: true, data: { isPlatformSupported: true, status: 'applied', configuredMode: payload.mode } };
      };
      sb.window.contextMeterAPI.restoreContextUnlock = async () => {
        restoreUnlockCalls.push(true);
        return { ok: true, data: { isPlatformSupported: true, status: 'not_patched', configuredMode: 'default' } };
      };
    }
  });
  try {
    h.elements.get('btn-ctx-settings').click();
    await new Promise(r => setTimeout(r, 80));

    // 1. 磁盘上仅 promptTier=4 与 configuredMode='dynamic' 为开启，复选框必须按磁盘真实同步
    const chkPrompt = h.elements.get('chk-rec-prompt');
    const chkTitle = h.elements.get('chk-rec-title');
    const chkCtx = h.elements.get('chk-rec-ctx');
    assert.equal(chkPrompt.checked, true);
    assert.equal(chkTitle.checked, false);
    assert.equal(chkCtx.checked, true);

    // 2. 用户未做任何改动直接点应用：差异为空，确认前绝不写入
    h.elements.get('btn-enhance-preset-apply').click();
    assert.equal(applyEnhanceCalls.length, 0);
    assert.equal(toggleCalls.length, 0);
    assert.equal(restoreUnlockCalls.length, 0);

    // 3. 用户取消勾选已开启的 ctx，并勾选未开启的 title；触发 change 标记 dirty 后，后台状态刷新不能冲掉用户草稿
    chkCtx.checked = false;
    chkCtx.trigger('change', { target: chkCtx });
    chkTitle.checked = true;
    chkTitle.trigger('change', { target: chkTitle });

    await h.api.refreshEnhanceStatusForTest();
    assert.equal(chkCtx.checked, false, '用户已编辑的复选框不能被后台刷新冲掉');
    assert.equal(chkTitle.checked, true, '用户已编辑的复选框不能被后台刷新冲掉');

    // 4. 点应用再点确认：仅提交差异项（title 开启、ctx 恢复），未变动的 prompt 与 lang 不触发写入
    h.elements.get('btn-enhance-preset-apply').click();
    assert.equal(h.elements.get('enhance-preset-confirm').hidden, false);
    assert.equal(applyEnhanceCalls.length, 0, '确认前绝不写入磁盘');
    h.elements.get('btn-enhance-confirm-go').click();
    await new Promise(r => setTimeout(r, 60));

    assert.equal(applyEnhanceCalls.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(applyEnhanceCalls[0])), { chineseTitle: true });
    assert.equal(toggleCalls.length, 0, '未变更的客户端语言不得被写入');
    assert.equal(unlockCalls.length, 0);
    assert.equal(restoreUnlockCalls.length, 1, '取消已开启的上下文跟随模型必须走 restore');
  } finally {
    h.api.dispose();
  }
});
