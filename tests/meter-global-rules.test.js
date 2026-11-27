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
} = require('../src/core/global-rules');
const { getModulesConfigPath } = require('../src/runtime/modules-config');
const {
  buildNativeSettingsPageHtml,
  renderContextSettingsUI
} = require('../src/renderer/context-settings-ui');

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
    'ag-ns-row-enhance-title': mkNode('div', 'ag-ns-row-enhance-title')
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
      enhanceHideTitleRow: true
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

  // 切回 binary_patch 模式应恢复 3/4 档与中文标题行
  renderContextSettingsUI(root, {
    settings: { enhancePromptTier: '4' },
    status: {
      enhanceMode: 'binary_patch',
      enhanceHideTitleRow: false
    }
  });
  assert.equal(tierBtns[3].hidden, false);
  assert.equal(tierBtns[4].hidden, false);
  assert.equal(nodes['ag-ns-row-enhance-title'].hidden, false);
});

test('安全防线与双布局回归: sanitizeGlobalRulesPayload / live-host macOS 写前拦截 / 分层 live-runtime 热重载', async () => {
  const { EventEmitter } = require('node:events');
  const { sanitizeGlobalRulesPayload } = require('../src/core/global-rules');
  const { createLiveRequestHandler } = require('../src/runtime/live-host');
  const { tryInAppHotReloadAfterUpdate } = require('../src/installer/meter-main');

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

    // 3. 分层结构 live-runtime/src/runtime/live-host.js 与 live-runtime/src/core/meter-core.js 应正确通过目录校验
    const stateDir = path.join(tmpRoot, 'state');
    const layeredRuntime = path.join(stateDir, 'live-runtime');
    fs.mkdirSync(path.join(layeredRuntime, 'src', 'runtime'), { recursive: true });
    fs.mkdirSync(path.join(layeredRuntime, 'src', 'core'), { recursive: true });
    fs.writeFileSync(path.join(layeredRuntime, 'src', 'runtime', 'live-host.js'), '// stub\n');
    fs.writeFileSync(path.join(layeredRuntime, 'src', 'core', 'meter-core.js'), '// stub\n');
    fs.writeFileSync(path.join(layeredRuntime, 'meter-renderer.js'), '// stub\n');

    const hotRes = await tryInAppHotReloadAfterUpdate(
      { ok: true, diskInstalled: true, version: '0.9.3', liveRuntimeDir: layeredRuntime },
      { _stateDir: stateDir, _getHubWindows: () => [] }
    );
    assert.equal(hotRes.hotReloadReason, 'no_active_hub_windows', '分层布局下不得误报 missing_live_runtime');
  } finally {
    if (origPlatformDesc) Object.defineProperty(process, 'platform', origPlatformDesc);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
