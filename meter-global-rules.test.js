'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  MANAGED_RULE_FILENAME,
  buildGlobalRuleMarkdown,
  getGlobalRulesStatus,
  applyGlobalRuleTier,
  restoreGlobalRules
} = require('./global-rules');
const { getModulesConfigPath } = require('./modules-config');
const {
  buildNativeSettingsPageHtml,
  renderContextSettingsUI
} = require('./src/renderer/context-settings-ui');

function makeMiniUiDom() {
  const mkNode = (tagName, id = '', attrs = {}) => {
    const attrMap = new Map(Object.entries(attrs));
    const node = {
      nodeType: 1,
      tagName: tagName.toUpperCase(),
      id,
      hidden: false,
      disabled: false,
      textContent: '',
      value: '',
      style: {},
      className: '',
      children: [],
      getAttribute(k) { return attrMap.get(k) ?? null; },
      setAttribute(k, v) { attrMap.set(k, String(v)); },
      hasAttribute(k) { return attrMap.has(k); },
      querySelectorAll(sel) {
        if (sel === 'button[data-val]') {
          return this.children.filter((c) => c.tagName === 'BUTTON' && c.hasAttribute('data-val'));
        }
        return [];
      },
      appendChild(c) {
        this.children.push(c);
        return c;
      }
    };
    return node;
  };
  const seg = mkNode('div', 'ag-ns-seg-enhance-tier');
  const tierBtns = ['0', '1', '2', '3', '4'].map((v) => {
    const b = mkNode('button', '', { 'data-val': v });
    b.textContent = v;
    seg.appendChild(b);
    return b;
  });
  const nodes = {
    'ag-ns-root': mkNode('section', 'ag-ns-root'),
    'ag-ns-enhance-badge': mkNode('span', 'ag-ns-enhance-badge'),
    'ag-ns-enhance-desc': mkNode('div', 'ag-ns-enhance-desc'),
    'ag-ns-seg-enhance-tier': seg,
    'ag-ns-btn-enhance-apply': mkNode('button', 'ag-ns-btn-enhance-apply'),
    'ag-ns-btn-enhance-restore': mkNode('button', 'ag-ns-btn-enhance-restore'),
    'ag-ns-row-enhance-title': mkNode('div', 'ag-ns-row-enhance-title'),
    'ag-ns-row-main-capsule-enabled': mkNode('div', 'ag-ns-row-main-capsule-enabled'),
    'ag-ns-title-mainCapsuleEnabled': mkNode('div', 'ag-ns-title-mainCapsuleEnabled'),
    'ag-ns-sec-bottombar': mkNode('div', 'ag-ns-sec-bottombar'),
    'ag-ns-sec-experimental': mkNode('div', 'ag-ns-sec-experimental'),
    'ag-ns-row-client-lang': mkNode('div', 'ag-ns-row-client-lang'),
    'ag-ns-row-brand-title': mkNode('div', 'ag-ns-row-brand-title'),
    'ag-ns-title-sec-i18n': mkNode('h2', 'ag-ns-title-sec-i18n'),
    'ag-ns-title-barFontScale': mkNode('div', 'ag-ns-title-barFontScale'),
    'ag-ns-desc-barFontScale': mkNode('div', 'ag-ns-desc-barFontScale')
  };
  const root = {
    getElementById: (id) => nodes[id] || null,
    querySelector: (sel) => (sel.startsWith('#') ? (nodes[sel.slice(1)] || null) : null),
    querySelectorAll: () => []
  };
  return { root, nodes, tierBtns };
}

test('global-rules: 0/1/2 档安全管理，完整保护个人规则文件并自动备份手工定制文件', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acm-global-rules-'));
  const rulesDir = path.join(tmpRoot, 'rules');
  const stateDir = path.join(tmpRoot, 'state');
  const defaultCfgPath = getModulesConfigPath();
  const defaultCfgBefore = fs.existsSync(defaultCfgPath) ? fs.readFileSync(defaultCfgPath, 'utf8') : null;

  try {
    fs.mkdirSync(rulesDir, { recursive: true });
    const prefPath = path.join(rulesDir, 'user-global-preferences.md');
    const outPath = path.join(rulesDir, 'workspace-output-location.md');
    const prefContent = '# 用户手写偏好\n保留原文，绝不修改。\n';
    const outContent = '# Workspace Output\nKeep untouched.\n';
    fs.writeFileSync(prefPath, prefContent, 'utf8');
    fs.writeFileSync(outPath, outContent, 'utf8');

    // 1. 初始无托管文件 -> 0 档
    const s0 = getGlobalRulesStatus({ rulesDir, stateDir, platform: 'darwin', arch: 'arm64' });
    assert.equal(s0.mode, 'global_rules');
    assert.equal(s0.supported, true);
    assert.equal(s0.summary.promptTier, 0);
    assert.equal(s0.summary.chineseTitleSupported, false);
    assert.deepEqual(s0.preservedUserRules, ['user-global-preferences.md', 'workspace-output-location.md']);

    // 2. 应用 1 档
    const r1 = applyGlobalRuleTier({ promptTier: 1 }, { rulesDir, stateDir, platform: 'darwin' });
    assert.equal(r1.ok, true);
    assert.equal(r1.changed, true);
    assert.equal(r1.needsRestart, false);
    assert.equal(r1.appliedPromptTier, 1);
    const managedPath = path.join(rulesDir, MANAGED_RULE_FILENAME);
    assert.equal(fs.existsSync(managedPath), true);
    assert.equal(fs.readFileSync(managedPath, 'utf8'), buildGlobalRuleMarkdown(1));

    // 幂等重复应用 1 档 -> changed: false
    const r1Repeat = applyGlobalRuleTier({ promptTier: 1 }, { rulesDir, stateDir, platform: 'darwin' });
    assert.equal(r1Repeat.ok, true);
    assert.equal(r1Repeat.changed, false);

    // 3. 升级到 2 档
    const r2 = applyGlobalRuleTier({ promptTier: 2 }, { rulesDir, stateDir, platform: 'darwin' });
    assert.equal(r2.ok, true);
    assert.equal(r2.changed, true);
    assert.equal(r2.status.summary.promptTier, 2);
    assert.equal(fs.readFileSync(managedPath, 'utf8'), buildGlobalRuleMarkdown(2));

    // 4. 识别旧版脚本英文模板并可平滑切换到 1 档
    fs.writeFileSync(managedPath, '---\ntrigger: always_on\ndescription: "(ported from Tier 4 without binary patching)"\n---\n# Anti-Hallucination & Tool Usage Guardrails\n', 'utf8');
    const sLegacy = getGlobalRulesStatus({ rulesDir, stateDir, platform: 'darwin' });
    assert.equal(sLegacy.summary.promptTier, 2);
    assert.equal(sLegacy.summary.legacyManaged, true);
    assert.equal(sLegacy.summary.customModified, false);

    // 5. 若手工篡改托管文件，关闭（0 档）前必须自动备份
    fs.writeFileSync(managedPath, '# 用户自行魔改过的规则\n', 'utf8');
    const sCustom = getGlobalRulesStatus({ rulesDir, stateDir, platform: 'darwin' });
    assert.equal(sCustom.summary.customModified, true);
    const rOff = restoreGlobalRules({ rulesDir, stateDir, platform: 'darwin' });
    assert.equal(rOff.ok, true);
    assert.equal(rOff.changed, true);
    assert.equal(fs.existsSync(managedPath), false);
    assert.ok(rOff.backupPath && fs.existsSync(rOff.backupPath), '用户手工编辑过的规则文件切换 0 档前必须备份');

    // 6. 非法档位 3 / 4 被拒绝，用户个人规则全程逐字节未变
    const badRes = applyGlobalRuleTier({ promptTier: 4 }, { rulesDir, stateDir, platform: 'darwin' });
    assert.equal(badRes.ok, false);
    assert.equal(fs.readFileSync(prefPath, 'utf8'), prefContent);
    assert.equal(fs.readFileSync(outPath, 'utf8'), outContent);

    if (defaultCfgBefore !== null) {
      assert.equal(fs.readFileSync(defaultCfgPath, 'utf8'), defaultCfgBefore, '单元测试不得污染宿主机真实 modules.json');
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('global-rules UI: context-settings-ui 在 global_rules 模式下仅显示 0/1/2 档并隐藏中文标题行，非该模式恢复 0-4 档', () => {
  const html = buildNativeSettingsPageHtml();
  assert.match(html, /id="ag-ns-seg-enhance-tier"/);
  assert.match(html, /id="ag-ns-btn-enhance-apply"/);
  assert.match(html, /id="ag-ns-btn-enhance-restore"/);
  assert.match(html, /id="ag-ns-row-enhance-title"/);

  const { root, nodes, tierBtns } = makeMiniUiDom();
  renderContextSettingsUI(root, {
    settings: { enhancePromptTier: '2' },
    status: {
      enhanceMode: 'global_rules',
      enhanceBadgeText: '2档·严格防幻觉',
      enhanceBadgeClass: 'is-accent',
      enhanceDescText: '写入全局规则说明',
      enhanceTierLabels: { '0': '0档·仅个人规则', '1': '1档·轻度防幻觉', '2': '2档·严格防幻觉' },
      enhanceApplyText: '应用全局规则',
      enhanceRestoreText: '关闭托管规则',
      enhanceHideTitleRow: true,
      prismCompanionMode: true
    }
  });

  assert.equal(tierBtns[0].hidden, false);
  assert.equal(tierBtns[1].hidden, false);
  assert.equal(tierBtns[2].hidden, false);
  assert.equal(tierBtns[3].hidden, true);
  assert.equal(tierBtns[4].hidden, true);
  assert.equal(tierBtns[2].textContent, '2档·严格防幻觉');
  assert.equal(nodes['ag-ns-btn-enhance-apply'].textContent, '应用全局规则');
  assert.equal(nodes['ag-ns-btn-enhance-restore'].textContent, '关闭托管规则');
  assert.equal(nodes['ag-ns-row-enhance-title'].hidden, true);
  assert.equal(nodes['ag-ns-row-main-capsule-enabled'].hidden, false);
  assert.equal(nodes['ag-ns-title-mainCapsuleEnabled'].textContent, '主窗四槽位胶囊');
  assert.equal(nodes['ag-ns-sec-bottombar'].hidden, true);
  assert.equal(nodes['ag-ns-sec-experimental'].hidden, true);
  assert.equal(nodes['ag-ns-row-client-lang'].hidden, true);
  assert.equal(nodes['ag-ns-row-brand-title'].hidden, true);
  assert.equal(nodes['ag-ns-title-sec-i18n'].textContent, '插件面板语言');
  assert.equal(nodes['ag-ns-title-barFontScale'].textContent, '回复尾标字号');

  // 切回 binary_patch 且退出 Prism 伴侣模式应恢复 3/4 档与隐藏区
  renderContextSettingsUI(root, {
    settings: { enhancePromptTier: '4' },
    status: {
      enhanceMode: 'binary_patch',
      enhanceHideTitleRow: false,
      prismCompanionMode: false
    }
  });
  assert.equal(tierBtns[3].hidden, false);
  assert.equal(tierBtns[4].hidden, false);
  assert.equal(nodes['ag-ns-row-enhance-title'].hidden, false);
  assert.equal(nodes['ag-ns-row-main-capsule-enabled'].hidden, false);
  assert.equal(nodes['ag-ns-title-mainCapsuleEnabled'].textContent, '主窗五槽位胶囊');
  assert.equal(nodes['ag-ns-sec-bottombar'].hidden, false);
  assert.equal(nodes['ag-ns-sec-experimental'].hidden, false);
  assert.equal(nodes['ag-ns-row-client-lang'].hidden, false);
  assert.equal(nodes['ag-ns-row-brand-title'].hidden, false);
  assert.equal(nodes['ag-ns-title-sec-i18n'].textContent, '客户端界面语言与品牌');
  assert.equal(nodes['ag-ns-title-barFontScale'].textContent, '底栏与回复尾标字号');
});

test('安全防线与双布局回归: sanitizeGlobalRulesPayload / live-host macOS 写前拦截 / 分层 live-runtime 热重载', async () => {
  const { EventEmitter } = require('node:events');
  const { sanitizeGlobalRulesPayload } = require('./global-rules');
  const { createLiveRequestHandler } = require('./live-host');
  const { tryInAppHotReloadAfterUpdate } = require('./meter-main');

  // 1. sanitizeGlobalRulesPayload 仅保留数值型 promptTier，剥离一切外部路径注入字段
  assert.deepEqual(
    sanitizeGlobalRulesPayload({
      promptTier: '2',
      rulesDir: '/tmp/evil-rules',
      stateDir: '/tmp/evil-state',
      homeDir: '/tmp/evil-home',
      targets: ['/Applications/Antigravity.app/Contents/Resources/bin/language_server']
    }),
    { promptTier: 2 }
  );

  // 2. macOS 下 live-host 路由写前保护：/enhance-apply 丢弃非法 targets 与 rulesDir；/context-unlock-apply & /restart-language-servers 被安全拦截
  const origPlatformDesc = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acm-sec-live-'));
  try {
    const evilRulesDir = path.join(tmpRoot, 'evil-rules');
    const handler = createLiveRequestHandler({
      api: { origin: 'https://127.0.0.1:42000', origins: ['https://127.0.0.1:42000'] },
      secret: 'test-secret-token',
      getAllowedOrigins: () => ['https://127.0.0.1:42000']
    });
    const callRoute = (urlPath, payloadObj) => new Promise((resolve) => {
      const req = new EventEmitter();
      req.method = 'POST';
      req.url = urlPath;
      req.headers = {
        origin: 'https://127.0.0.1:42000',
        'x-ag-context-token': 'test-secret-token'
      };
      let statusCode = 200;
      const chunks = [];
      const res = {
        setHeader() {},
        writeHead(code) { statusCode = code; },
        once() {},
        end(data) {
          if (data) chunks.push(String(data));
          const raw = chunks.join('');
          resolve({ statusCode, body: raw ? JSON.parse(raw) : null });
        }
      };
      handler(req, res);
      req.emit('data', Buffer.from(JSON.stringify(payloadObj || {})));
      req.emit('end');
    });

    // 非法 tier=99 会进入 global-rules 返回档位校验失败，绝不写入 evilRulesDir 也不改二进制 targets
    const resEnhanceEvil = await callRoute('/enhance-apply', {
      promptTier: 99,
      rulesDir: evilRulesDir,
      targets: ['/Applications/Antigravity.app/Contents/Resources/bin/language_server']
    });
    assert.equal(resEnhanceEvil.statusCode, 200);
    assert.equal(resEnhanceEvil.body.ok, false);
    assert.equal(resEnhanceEvil.body.mode, 'global_rules');
    assert.equal(fs.existsSync(evilRulesDir), false, 'live-host 禁止透传客户端传入的 rulesDir');

    const resUnlockApply = await callRoute('/context-unlock-apply', { mode: 'dynamic' });
    assert.equal(resUnlockApply.body.ok, false);
    assert.equal(resUnlockApply.body.code, 'MACOS_SIGNATURE_PROTECTED');

    const resUnlockRestore = await callRoute('/context-unlock-restore', {});
    assert.equal(resUnlockRestore.body.ok, false);
    assert.equal(resUnlockRestore.body.code, 'MACOS_SIGNATURE_PROTECTED');

    const resRestartLs = await callRoute('/restart-language-servers', {});
    assert.equal(resRestartLs.body.ok, true);
    assert.equal(resRestartLs.body.skipped, true);

    // 3. v0.9.5 扁平结构 live-runtime/live-host.js 与 live-runtime/meter-core.js 应正确通过目录校验
    const stateDir = path.join(tmpRoot, 'state');
    const flatRuntime = path.join(stateDir, 'live-runtime');
    fs.mkdirSync(flatRuntime, { recursive: true });
    fs.writeFileSync(path.join(flatRuntime, 'live-host.js'), '// stub\n');
    fs.writeFileSync(path.join(flatRuntime, 'meter-core.js'), '// stub\n');
    fs.writeFileSync(path.join(flatRuntime, 'meter-renderer.js'), '// stub\n');

    const hotRes = await tryInAppHotReloadAfterUpdate(
      { ok: true, diskInstalled: true, version: '0.9.5', liveRuntimeDir: flatRuntime },
      { _stateDir: stateDir, _getHubWindows: () => [] }
    );
    assert.equal(hotRes.hotReloadReason, 'no_active_hub_windows', '扁平布局下不得误报 missing_live_runtime');
  } finally {
    if (origPlatformDesc) Object.defineProperty(process, 'platform', origPlatformDesc);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Antigravity 2.37+ 顶栏兼容性与 Prism 伴侣共存：非伴侣挂载五槽位胶囊，伴侣模式下改为四槽位胶囊并启用左下角账号胶囊', () => {
  const vm = require('node:vm');
  const rendererSrc = fs.readFileSync(path.join(__dirname, 'meter-renderer.js'), 'utf8');
  const runCase = (prismCompanionMode) => {
    const idMap = new Map();
    const matchSel = (node, sel) => String(sel || '').split(',').some((rawPart) => {
      const part = rawPart.trim();
      if (!part) return false;
      if (part.startsWith('#')) return node.id === part.slice(1);
      if (part.startsWith('.')) return String(node.className || '').split(/\s+/).includes(part.slice(1));
      const attrM = part.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
      if (attrM) {
        const val = node.getAttribute(attrM[1]);
        return attrM[2] !== undefined ? val === attrM[2] : val !== null;
      }
      if (part === '[class*="@container/titlebar"]') return String(node.className || '').includes('@container/titlebar');
      if (/^[a-zA-Z0-9]+$/.test(part)) return node.tagName === part.toUpperCase();
      return false;
    });
    const walkAll = (rootNode, pred, out = []) => {
      for (const c of (rootNode?.children || [])) {
        if (pred(c)) out.push(c);
        walkAll(c, pred, out);
      }
      return out;
    };
    let rootDocEl = null;
    const makeDomEl = (tag = 'div', attrs = {}) => {
      const attrMap = new Map(Object.entries(attrs));
      const el = {
        nodeType: 1,
        tagName: String(tag).toUpperCase(),
        id: attrs.id || '',
        className: attrs.className || '',
        style: { cssText: '', setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; }, display: '' },
        children: [],
        parentElement: null,
        hidden: false,
        disabled: false,
        textContent: '',
        innerHTML: '',
        options: [],
        selectedOptions: [],
        get nextSibling() {
          if (!this.parentElement) return null;
          const arr = this.parentElement.children;
          const i = arr.indexOf(this);
          return i >= 0 && i + 1 < arr.length ? arr[i + 1] : null;
        },
        get nextElementSibling() { return this.nextSibling; },
        get isConnected() {
          let p = this;
          while (p) { if (p === rootDocEl) return true; p = p.parentElement; }
          return false;
        },
        classList: {
          add(c) { el.className = `${el.className} ${c}`.trim(); },
          remove() {},
          contains(c) { return String(el.className || '').split(/\s+/).includes(c); }
        },
        setAttribute(k, v) {
          attrMap.set(k, String(v));
          if (k === 'id') { el.id = String(v); idMap.set(String(v), el); }
          if (k === 'class') el.className = String(v);
        },
        getAttribute(k) { return attrMap.get(k) ?? null; },
        hasAttribute(k) { return attrMap.has(k); },
        removeAttribute(k) { attrMap.delete(k); },
        appendChild(c) {
          if (!c) return c;
          if (c.parentElement) c.parentElement.children = c.parentElement.children.filter(x => x !== c);
          c.parentElement = el;
          el.children.push(c);
          return c;
        },
        insertBefore(c, ref) {
          if (!c) return c;
          if (c.parentElement) c.parentElement.children = c.parentElement.children.filter(x => x !== c);
          c.parentElement = el;
          const idx = ref ? el.children.indexOf(ref) : -1;
          if (idx >= 0) el.children.splice(idx, 0, c);
          else el.children.push(c);
          return c;
        },
        remove() {
          if (el.parentElement) el.parentElement.children = el.parentElement.children.filter(x => x !== el);
          el.parentElement = null;
        },
        replaceChildren(...items) { el.children = []; items.forEach(x => el.appendChild(x)); },
        closest(sel) {
          let p = el;
          while (p) { if (matchSel(p, sel)) return p; p = p.parentElement; }
          return null;
        },
        querySelector(sel) { return walkAll(el, n => matchSel(n, sel))[0] || null; },
        querySelectorAll(sel) { return walkAll(el, n => matchSel(n, sel)); },
        contains(target) {
          let p = target;
          while (p) { if (p === el) return true; p = p.parentElement; }
          return false;
        },
        matches(sel) { return matchSel(el, sel); },
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {},
        getBoundingClientRect() {
          return { left: 0, top: 6, width: el.className.includes('@container/titlebar') ? 1213 : 240, height: 28, right: 240, bottom: 34 };
        }
      };
      if (el.id) idMap.set(el.id, el);
      el.attachShadow = () => ({
        set innerHTML(_v) {},
        getElementById: (id) => {
          const hit = el.querySelector(`#${id}`);
          if (hit) return hit;
          return el.id === 'ag-om-main-capsule-host' ? null : makeDomEl('div', { id });
        },
        querySelector: (s) => el.querySelector(s),
        querySelectorAll: (s) => el.querySelectorAll(s),
        appendChild: (c) => el.appendChild(c)
      });
      return el;
    };
    rootDocEl = makeDomEl('html');
    const bodyEl = makeDomEl('body');
    rootDocEl.appendChild(bodyEl);

    const titlebar = makeDomEl('div', { className: 'flex w-full @container/titlebar' });
    const paneToolbar = makeDomEl('div', { 'data-testid': 'pane-titlebar-toolbar' });
    const actionGroup = makeDomEl('div', { className: 'flex items-center gap-1' });
    const moreBtn = makeDomEl('button', { 'data-testid': 'titlebar-more-actions' });
    const overviewBtn = makeDomEl('button', { 'data-testid': 'toggle-overview-panel' });
    actionGroup.appendChild(moreBtn);
    actionGroup.appendChild(overviewBtn);
    paneToolbar.appendChild(actionGroup);
    titlebar.appendChild(paneToolbar);
    bodyEl.appendChild(titlebar);

    const sidebarFooter = makeDomEl('div', { className: 'flex flex-col gap-px pt-2 px-2' });
    const nativeSettingsBtn = makeDomEl('button', { 'data-testid': 'settings-button' });
    sidebarFooter.appendChild(nativeSettingsBtn);
    bodyEl.appendChild(sidebarFooter);

    const doc = {
      documentElement: rootDocEl,
      body: bodyEl,
      hidden: false,
      createElement: (tag) => makeDomEl(tag),
      createElementNS: (_ns, tag) => makeDomEl(tag),
      getElementById: (id) => idMap.get(id) || walkAll(rootDocEl, n => n.id === id)[0] || null,
      querySelector: (sel) => walkAll(rootDocEl, n => matchSel(n, sel))[0] || null,
      querySelectorAll: (sel) => walkAll(rootDocEl, n => matchSel(n, sel)),
      addEventListener() {},
      removeEventListener() {}
    };
    const sandbox = {
      location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
      document: doc,
      innerWidth: 1440,
      __APP_CONFIG__: { csrfToken: 't' },
      __AGContextMeterHotReloadContext: prismCompanionMode ? { prismCompanionMode: true } : {},
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
      __AGContextMeterCore: require('./meter-core'),
      AbortController,
      Date,
      setTimeout: () => 1,
      clearTimeout() {},
      setInterval: () => 1,
      clearInterval() {},
      fetch: async () => ({ ok: true, status: 200, json: async () => ({}) })
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(rendererSrc, sandbox);
    const api = sandbox.__AGContextMeter;
    api.syncMainCapsuleForTest();
    const hostNode = doc.getElementById('ag-om-main-capsule-host');
    const mtbRoot = hostNode?.querySelector?.('#ag-v2-mtb-root') || null;
    const statsGroup = hostNode?.querySelector?.('#ag-v2-mtb-group-stats') || null;
    return {
      cap: api.getMainCapsuleState(),
      hostNode,
      mtbRoot,
      statsGroup,
      moreBtn,
      sidebarState: api.getSidebarAccountStateForTest()
    };
  };

  // 1) 非伴侣模式：2.37+ 顶栏挂载 5 槽位胶囊（保留统计柱状图组）于 titlebar-more-actions (⋮) 左侧
  const nonPrism = runCase(false);
  assert.equal(nonPrism.cap.enabled, true);
  assert.equal(nonPrism.cap.hostConnected, true, '非伴侣模式下 2.37+ 顶栏应成功挂载 #ag-om-main-capsule-host');
  assert.equal(nonPrism.cap.anchorKind, 'pane-titlebar-toolbar');
  assert.ok(nonPrism.hostNode, 'DOM 中应存在 #ag-om-main-capsule-host');
  assert.equal(nonPrism.hostNode.nextSibling, nonPrism.moreBtn, '胶囊应紧贴在 titlebar-more-actions (⋮) 左侧');
  assert.equal(nonPrism.mtbRoot?.getAttribute('data-hide-stats'), 'false');
  assert.equal(nonPrism.statsGroup?.hidden, false);

  // 2) Prism 伴侣模式：顶栏挂载 4 槽位胶囊（隐藏个人 Token 主页柱状图组），同时保留左下角账号胶囊
  const prism = runCase(true);
  assert.equal(prism.cap.hostConnected, true, 'Prism 伴侣模式下顶栏应继续挂载四槽位胶囊');
  assert.equal(prism.cap.anchorKind, 'pane-titlebar-toolbar');
  assert.equal(prism.mtbRoot?.getAttribute('data-hide-stats'), 'true');
  assert.equal(prism.statsGroup?.hidden, true, 'Prism 伴侣模式下应隐藏 #ag-v2-mtb-group-stats（变为 4 槽位）');
  assert.ok(prism.sidebarState, 'Prism 伴侣模式下应启用左下角 sidebarAccountCtrl');
});
