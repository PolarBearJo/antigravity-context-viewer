'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../src/core/meter-core');

const source = fs.readFileSync(path.join(__dirname, '..', 'meter-renderer.js'), 'utf8');

function session() {
  return {
    groups: Object.fromEntries(['user', 'assistant', 'thinking', 'tools', 'summaries', 'system', 'definitions'].map(k => [k, core.empty()])),
    total: { chars: 100, low: 10, high: 50 },
    attachmentTotal: core.empty(),
    attachments: [],
    unknownFiles: 0,
    steps: 10,
    userMessages: 2,
    assistantMessages: 3
  };
}

function harness(seedStorage = null) {
  const elements = new Map();
  const docElements = new Map();
  const listeners = new Map();
  const docListeners = new Map();

  const element = () => {
    const attrs = new Map();
    const props = new Map();
    const el = {
      style: {
        display: '',
        opacity: '',
        position: '',
        top: '',
        left: '',
        right: '',
        bottom: '',
        setProperty(k, v) { props.set(k, v); },
        removeProperty(k) { props.delete(k); },
        getPropertyValue(k) { return props.get(k) || ''; }
      },
      children: [],
      hidden: false,
      textContent: '',
      title: '',
      tabIndex: 0,
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); if (v) docElements.set(String(v), el); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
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
        toggle(c, on) {
          if (on === undefined) on = !this.contains(c);
          if (on) this.add(c); else this.remove(c);
        },
        contains(c) {
          return (attrs.get('class') || '').split(/\s+/).includes(c);
        }
      },
      addEventListener(type, fn) {
        if (!listeners.has(el)) listeners.set(el, new Map());
        listeners.get(el).set(type, fn);
      },
      removeEventListener(type) { listeners.get(el)?.delete(type); },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id' && v) docElements.set(String(v), el);
      },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) {
        if (k === 'id') {
          const id = attrs.get('id');
          if (id && docElements.get(id) === el) docElements.delete(id);
        }
        attrs.delete(k);
      },
      remove() {
        if (this.parentElement && Array.isArray(this.parentElement.children)) {
          const idx = this.parentElement.children.indexOf(this);
          if (idx >= 0) this.parentElement.children.splice(idx, 1);
        }
        const myId = attrs.get('id');
        if (myId && docElements.get(myId) === this) docElements.delete(myId);
      },
      appendChild(x) {
        if (x) {
          x.parentElement = this;
          this.children.push(x);
          const xId = x.id || (typeof x.getAttribute === 'function' ? x.getAttribute('id') : null);
          if (xId) docElements.set(xId, x);
        }
      },
      prepend(x) {
        if (x) {
          x.parentElement = this;
          this.children.unshift(x);
          const xId = x.id || (typeof x.getAttribute === 'function' ? x.getAttribute('id') : null);
          if (xId) docElements.set(xId, x);
        }
      },
      replaceChildren(...nodes) {
        this.children = [];
        if (nodes && nodes.length > 0) {
          for (const n of nodes) this.appendChild(n);
        }
      },
      querySelectorAll() { return []; },
      querySelector(sel) {
        if (sel === '.ag-cm-turn-footer') return this.children.find(c => c.className === 'ag-cm-turn-footer') || null;
        return null;
      },
      closest() { return null; },
      click() { listeners.get(el)?.get('click')?.({ stopPropagation() {} }); },
      dblclick() { listeners.get(el)?.get('dblclick')?.({ stopPropagation() {} }); },
      trigger(type, ev = {}) { listeners.get(el)?.get(type)?.({ stopPropagation() {}, preventDefault() {}, ...ev }); }
    };
    return el;
  };

  const store = new Map(Object.entries(seedStorage || {}));
  const localStorage = {
    getItem: k => store.has(k) ? String(store.get(k)) : null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k)
  };

  const root = {
    getElementById(id) {
      if (!elements.has(id)) {
        const el = element();
        el.id = id;
        elements.set(id, el);
      }
      return elements.get(id);
    },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    children: [],
    appendChild(x) { this.children.push(x); }
  };

  const tbMain = {
    row: {
      children: [],
      prepend(n) { n.parentElement = this; this.children.unshift(n); },
      appendChild(n) { n.parentElement = this; this.children.push(n); },
      querySelector(sel) {
        if (sel === '.ag-cm-turn-footer') return this.children.find(c => c.className === 'ag-cm-turn-footer') || null;
        return null;
      },
      clientWidth: 600
    },
    get firstElementChild() { return this.row; },
    getAttribute: () => null,
    clientWidth: 600
  };

  let first = true;
  const host = element();
  host.attachShadow = () => root;

  const dashboardOpened = [];

  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/test-turn-footer-session', search: '' },
    localStorage,
    window: {
      location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/test-turn-footer-session', search: '' },
      localStorage,
      addEventListener(type, fn) { docListeners.set(type, fn); },
      removeEventListener(type) { docListeners.delete(type); },
      contextMeterAPI: {
        saveSettings: async () => ({ ok: true })
      }
    },
    document: {
      body: element(),
      head: element(),
      documentElement: element(),
      createElement() {
        if (first) { first = false; return host; }
        return element();
      },
      getElementById: id => docElements.get(id) || null,
      querySelectorAll: sel => {
        if (sel && sel.includes('cascade-system-message-toolbar')) return [tbMain];
        if (sel && sel.includes('.ag-cm-turn-footer')) return [tbMain.row.children[0]].filter(Boolean);
        return [];
      },
      querySelector: sel => {
        if (sel && sel.includes('.ag-cm-turn-footer')) return tbMain.row.children[0] || null;
        return null;
      },
      addEventListener: () => {},
      removeEventListener: () => {}
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    __AGContextMeterCore: core,
    console
  };

  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);

  return { sandbox, elements, tbMain, dashboardOpened, store };
}

test('回复底部单次请求遥测微标：默认开启、多步汇总自动升格、点击切换与零括号', () => {
  const h = harness();
  try {
    const api = h.sandbox.__AGContextMeter;

    // 1. 验证默认开启与控件初始勾选
    const footerState = api.getTurnFooterStatsForTest();
    assert.equal(footerState.enabled, true, 'showTurnFooterStats 默认必须为开启');
    const chk = h.elements.get('chk-show-turn-footer-stats');
    assert.equal(chk.checked, true, '设置面板控件初始状态必须同步为 checked');

    // 2. 模拟一轮多步工具交互：包含 Step 1 和 Step 2 两次调用
    const multiCalls = [
      {
        callId: 'call-step-1',
        attributedModelLabel: 'Gemini 3.8 Flash',
        inputTokens: 50000,
        cacheCreationInputTokens: 0,
        cacheReadTokens: 40000,
        outputTokens: 500,
        streamingTps: 120,
        date: '2026-11-24 05:00:00'
      },
      {
        callId: 'call-step-2',
        attributedModelLabel: 'Gemini 3.8 Flash',
        inputTokens: 79500,
        cacheCreationInputTokens: 0,
        cacheReadTokens: 75500,
        outputTokens: 1100,
        streamingTps: 124,
        date: '2026-11-24 05:00:05'
      }
    ];

    api.setComposerStateForTest({
      sessionCalls: multiCalls,
      sessionStats: { usedTokens: 155000, limitTokens: 200000, turnCount: 1, stepCount: 2 }
    });

    const badge = h.tbMain.row.children[0];
    assert.ok(badge, '必须在工具栏生成 .ag-cm-turn-footer 徽标');
    assert.equal(badge.getAttribute('data-ag-turn-footer'), '1');
    assert.equal(badge.getAttribute('data-multi-call'), 'true');

    // 3. 多步交互下，默认自动升格为「本轮汇总」
    assert.equal(badge.getAttribute('data-scope'), 'turn', '多步调用默认展示本轮汇总');
    assert.match(badge.textContent, /本轮汇总|Turn/, '徽标文本必须包含本轮汇总');
    // 整轮 In = (50000+40000) + (79500+75500) = 90K + 155K = 245K
    assert.match(badge.textContent, /In 245\.0K/, '本轮汇总必须累计所有子调用的输入');

    // 4. 点击徽标：在「本轮汇总」和「本次请求」之间切换
    badge.click();
    assert.equal(badge.getAttribute('data-scope'), 'request', '点击后必须切换为本次请求');
    assert.match(badge.textContent, /本次请求|Req/, '徽标文本必须切换为本次请求');
    // 单步 In = 79500 + 75500 = 155.0K
    assert.match(badge.textContent, /In 155\.0K/, '本次请求展示最后一次调用的输入');
    assert.match(badge.textContent, /Out 1\.1K/, '本次请求展示最后一次调用的输出');
    assert.match(badge.textContent, /124 tok\/s/, '本次请求展示最后一次调用的生成速度');

    // 5. 再次点击徽标：切回「本轮汇总」
    badge.click();
    assert.equal(badge.getAttribute('data-scope'), 'turn', '再次点击切回本轮汇总');
    assert.match(badge.textContent, /本轮汇总|Turn/);

    // 6. 验证悬停提示文本严格零中英文括号
    const title = badge.title;
    assert.ok(title.length > 0, 'title 必须包含详细信息');
    assert.doesNotMatch(title, /[（）()]/, 'title 提示文本严格零中英文括号');
    assert.match(title, /点击在本次请求与本轮汇总之间切换 · 双击查看详细看板/);

    // 7. 验证键盘无障碍回车触发展示切换
    badge.trigger('keydown', { key: 'Enter' });
    assert.equal(badge.getAttribute('data-scope'), 'request', '键盘 Enter 必须触发展示切换');

    // 8. 验证单步调用时不产生多余的多步标记与切换
    api.setComposerStateForTest({
      sessionCalls: [multiCalls[1]],
      sessionStats: { usedTokens: 155000, limitTokens: 200000, turnCount: 1, stepCount: 1 }
    });
    const singleBadge = h.tbMain.row.children[0];
    assert.equal(singleBadge.getAttribute('data-scope'), 'request', '单步调用必须保持本次请求');
    assert.equal(singleBadge.getAttribute('data-multi-call'), 'false');
    assert.doesNotMatch(singleBadge.title, /[（）()]/, '单步 title 严格零括号');
    assert.match(singleBadge.title, /点击查看详细看板/);
  } finally {
    h.sandbox.__AGContextMeter.dispose();
  }
});

test('未打开历史抽屉时新增新一轮请求：renderTurnFooterStats 自动刷新陈旧时间线并立即对齐最新一轮', async () => {
  const h = harness();
  try {
    const elements = new Map();
    const docElements = new Map();
    const makeTb = () => ({
      row: {
        children: [],
        prepend(n) { n.parentElement = this; this.children.unshift(n); },
        appendChild(n) { n.parentElement = this; this.children.push(n); },
        querySelector(sel) {
          if (sel === '.ag-cm-turn-footer') return this.children.find(c => c.className === 'ag-cm-turn-footer') || null;
          return null;
        },
        clientWidth: 600
      },
      get firstElementChild() { return this.row; },
      getAttribute: () => null,
      clientWidth: 600
    });
    const tb1 = makeTb();
    const tb2 = makeTb();
    const listeners = new Map();
    const makeEl = () => {
      const attrs = new Map();
      const props = new Map();
      const el = {
        style: {
          display: '', opacity: '',
          setProperty(k, v) { props.set(k, v); },
          removeProperty(k) { props.delete(k); },
          getPropertyValue(k) { return props.get(k) || ''; }
        },
        children: [], hidden: false, textContent: '', title: '', tabIndex: 0,
        get id() { return attrs.get('id') || ''; },
        set id(v) { attrs.set('id', String(v)); if (v) docElements.set(String(v), el); },
        get className() { return attrs.get('class') || ''; },
        set className(v) { attrs.set('class', String(v || '')); },
        classList: {
          add(c) { const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean); if (!cur.includes(c)) cur.push(c); attrs.set('class', cur.join(' ')); },
          remove(c) { const cur = (attrs.get('class') || '').split(/\s+/).filter(x => x && x !== c); attrs.set('class', cur.join(' ')); },
          toggle(c, on) { if (on === undefined) on = !this.contains(c); if (on) this.add(c); else this.remove(c); },
          contains(c) { return (attrs.get('class') || '').split(/\s+/).includes(c); }
        },
        addEventListener(t, fn) { if (!listeners.has(el)) listeners.set(el, new Map()); listeners.get(el).set(t, fn); },
        removeEventListener(t) { listeners.get(el)?.delete(t); },
        setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id' && v) docElements.set(String(v), el); },
        getAttribute(k) { return attrs.get(k) ?? null; },
        removeAttribute(k) { attrs.delete(k); },
        remove() {
          if (this.parentElement && Array.isArray(this.parentElement.children)) {
            const idx = this.parentElement.children.indexOf(this);
            if (idx >= 0) this.parentElement.children.splice(idx, 1);
          }
        },
        appendChild(x) { if (x) { x.parentElement = this; this.children.push(x); } },
        prepend(x) { if (x) { x.parentElement = this; this.children.unshift(x); } },
        replaceChildren(...nodes) { this.children = []; for (const n of nodes) this.appendChild(n); },
        querySelectorAll: () => [], querySelector: () => null
      };
      return el;
    };
    const root = {
      innerHTML: '',
      getElementById(id) {
        if (!elements.has(id)) {
          const el = makeEl();
          el.id = id;
          if (id.startsWith('chk-')) el.checked = false;
          elements.set(id, el);
        }
        return elements.get(id);
      },
      querySelectorAll: () => [], querySelector: () => null, children: [], appendChild() {}
    };
    let first = true;
    const host = makeEl();
    host.attachShadow = () => root;
    const cid = '11111111-1111-1111-1111-111111111111';
    let timelineFetchCount = 0;
    const call1 = { callId: 'call-turn-1', attributedModelLabel: 'Gemini 4 Neon', inputTokens: 1000, cacheReadTokens: 9000, outputTokens: 100, streamingTps: 110, date: '2026-11-28 12:00:00' };
    const call2 = { callId: 'call-turn-2', attributedModelLabel: 'Gemini 4 Hydrogen', inputTokens: 2000, cacheReadTokens: 18000, outputTokens: 200, streamingTps: 220, date: '2026-11-28 12:01:00' };
    const call3 = { callId: 'call-turn-3', attributedModelLabel: 'Gemini 4 Neon', inputTokens: 3000, cacheReadTokens: 27000, outputTokens: 300, streamingTps: 330, date: '2026-11-28 12:02:00' };
    let timelinePayload = {
      cascadeId: cid,
      turns: [
        { turnIndex: 1, calls: [call1] },
        { turnIndex: 2, calls: [call2] }
      ]
    };
    const sandbox = {
      location: { protocol: 'https:', hostname: '127.0.0.1', pathname: `/c/${cid}`, search: '' },
      localStorage: h.sandbox.localStorage,
      window: {
        location: { protocol: 'https:', hostname: '127.0.0.1', pathname: `/c/${cid}`, search: '' },
        localStorage: h.sandbox.localStorage,
        addEventListener() {}, removeEventListener() {},
        contextMeterAPI: {
          saveSettings: async () => ({ ok: true }),
          getSessionTimeline: async () => {
            timelineFetchCount++;
            return { ok: true, data: timelinePayload };
          }
        }
      },
      document: {
        body: makeEl(), head: makeEl(), documentElement: makeEl(),
        createElement() { if (first) { first = false; return host; } return makeEl(); },
        getElementById: id => docElements.get(id) || null,
        querySelectorAll: sel => {
          if (sel && sel.includes('cascade-system-message-toolbar')) return [tb1, tb2];
          if (sel && sel.includes('.ag-cm-turn-footer')) return [tb1.row.children[0], tb2.row.children[0]].filter(Boolean);
          return [];
        },
        querySelector: () => null,
        addEventListener() {}, removeEventListener() {}
      },
      setTimeout, clearTimeout, setInterval, clearInterval,
      AbortController,
      fetch: async () => ({ ok: true, json: async () => ({ generatorMetadata: [] }) }),
      __AGContextMeterCore: core,
      console
    };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox);
    const api = sandbox.__AGContextMeter;
    try {
      // 1. 初始仅有 2 轮且时间线与 sessionCalls 一致 -> 不应重复拉取
      api.setComposerStateForTest({
        route: cid,
        sessionCalls: [call1, call2],
        sessionTimeline: timelinePayload
      });
      assert.equal(timelineFetchCount, 0, '已对齐最新调用时不应发起冗余 timeline 请求');
      assert.equal(tb2.row.children[0].getAttribute('data-call-id'), 'call-turn-2');

      // 2. 未打开历史抽屉的情况下新增第 3 轮调用，且宿主 DOM 虚拟列表仍维持末尾 2 个工具栏 [tb1, tb2]
      timelinePayload = {
        cascadeId: cid,
        turns: [
          { turnIndex: 1, calls: [call1] },
          { turnIndex: 2, calls: [call2] },
          { turnIndex: 3, calls: [call3] }
        ]
      };
      api.setComposerStateForTest({
        route: cid,
        sessionCalls: [call1, call2, call3]
      });
      for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r));

      assert.equal(timelineFetchCount, 1, '检测到旧时间线落后于最新主代理请求时必须自动触发刷新');
      assert.equal(tb1.row.children[0].getAttribute('data-call-id'), 'call-turn-2');
      assert.equal(tb2.row.children[0].getAttribute('data-call-id'), 'call-turn-3');
      assert.match(tb2.row.children[0].textContent, /In 30\.0K/, '末尾回复必须立即刷新为第 3 轮统计');

      // 3. 稳态下再次渲染不会重复拉取
      api.setComposerStateForTest({
        route: cid,
        sessionCalls: [call1, call2, call3]
      });
      for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r));
      assert.equal(timelineFetchCount, 1);
    } finally {
      api.dispose();
    }
  } finally {
    h.sandbox.__AGContextMeter.dispose();
  }
});
