'use strict';
/**
 * macOS 免改盘全局规则管理引擎 (global-rules.js)
 * 负责以 ~/.gemini/config/rules/anti-hallucination-guardrails.md 为托管目标，
 * 提供 0 / 1 / 2 三档增量防幻觉规则切换，绝不修改客户端二进制或用户个人规则文件。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { getStateDir } = require('../installer/asar-engine');
const { loadModulesConfig, saveModulesConfig } = require('../runtime/modules-config');

const MANAGED_RULE_FILENAME = 'anti-hallucination-guardrails.md';
const GLOBAL_RULE_TIERS = [0, 1, 2];

const TIER_1_RULE_BODY = [
  '---',
  'trigger: always_on',
  'managed_by: antigravity-context-viewer',
  'tier: 1',
  'description: "轻度防幻觉增强：证据优先、问答与修改边界隔离、诚实标注与可点击文件引用。"',
  '---',
  '',
  '# 轻度防幻觉增强（1 档）',
  '',
  '在既有个人全局规则基础上，补充以下核心事实约束：',
  '',
  '## 1. 先读后说（证据优先）',
  '- 严禁猜测未读取的文件内容、API 签名、符号名称或未实际执行命令的输出；解释或修改前先用工具核查实际源码或运行态。',
  '- 不得把调用处、注释、摘要或 mock 当作真实定义存在性依据，必须直接核对真实实现。',
  '',
  '## 2. 问答与修改边界隔离',
  '- 纯提问、代码审查与排查诊断保持严格只读，不擅自修改工作区文件或运行状态变更命令。',
  '- 仅在明确提出修改指令时，才进入检查 -> 修改 -> 验证闭环。',
  '',
  '## 3. 诚实标注与可定位引用',
  '- 凡未经直接读取或实测验证的内容必须明示边界，不得用“大概/通常”补全未见细节。',
  '- 回复涉及核查或修改过的文件时，使用 `file://` 可点击 Markdown 链接标明路径。',
  ''
].join('\n');

const TIER_2_RULE_BODY = [
  '---',
  'trigger: always_on',
  'managed_by: antigravity-context-viewer',
  'tier: 2',
  'description: "严格防幻觉与工具精准契约：在轻度防幻觉基础上叠加工具并行编辑精度、强制最小闭环验证与零漂移约束。"',
  '---',
  '',
  '# 严格防幻觉与工具精准契约（2 档）',
  '',
  '在既有个人全局规则与 1 档事实约束基础上，执行完整工程护栏：',
  '',
  '## 1. 先读后说（证据优先）',
  '- 严禁猜测未读取的文件内容、API 签名、符号名称或未实际执行命令的输出；解释或修改前先用工具核查实际源码或运行态。',
  '- 不得把调用处、注释、摘要或 mock 当作真实定义存在性依据，必须直接核对真实实现。',
  '',
  '## 2. 问答与修改边界隔离',
  '- 纯提问、代码审查与排查诊断保持严格只读，不擅自修改工作区文件或运行状态变更命令。',
  '- 仅在明确提出修改指令时，才进入检查 -> 修改 -> 验证闭环。',
  '',
  '## 3. 工具执行效率与编辑精度',
  '- 彼此独立的只读检索与文件读取尽量并行批处理，存在依赖关系的编辑按序执行。',
  '- 优先使用原生文件工具（`read_file`、`edit_file`、`write_file`），避免用 shell `sed`/`awk` 或重定向硬改代码。',
  '- 使用 `edit_file` 前必须先查看目标区域，并携带 3–5 行唯一上下文确保单点命中。',
  '- 等待后台任务或子代理时依赖完成通知，严禁使用 `sleep` 轮询；直接发起工具调用，不输出无意义寒暄前缀。',
  '',
  '## 4. 严格验证反偷懒',
  '- 代码改动完成后必须运行最窄定向构建、语法检查、lint 或单元测试证明改动生效，禁止跳过校验直接报完成。',
  '- 严禁编造工具日志、推断未输出字段，或把跳过、部分通过及 mock 运行冒充全量通过；失败时逐条定位根因后再修。',
  '',
  '## 5. 零漂移最小作用域与可定位引用',
  '- 严格遵循最小改动范围，保留无关原有注释、docstring 与代码逻辑，不引入未请求的抽象或顺手重构。',
  '- 仅在需求存在真实歧义时才追问；回复涉及核查或修改过的文件时，使用 `file://` 可点击链接标明准确路径。',
  ''
].join('\n');

function resolveGlobalRulesDir(options = {}) {
  if (options && typeof options.rulesDir === 'string' && options.rulesDir.trim()) {
    return path.resolve(options.rulesDir.trim());
  }
  const home = options.homeDir || os.homedir();
  return path.join(home, '.gemini', 'config', 'rules');
}

function getManagedRulePath(options = {}) {
  return path.join(resolveGlobalRulesDir(options), MANAGED_RULE_FILENAME);
}

function buildGlobalRuleMarkdown(tier) {
  const n = Number(tier);
  if (n === 1) return TIER_1_RULE_BODY;
  if (n === 2) return TIER_2_RULE_BODY;
  if (n === 0) return null;
  throw new Error(`无效的全局规则档位: ${tier}（仅支持 0、1、2）`);
}

function inspectManagedRuleFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    return {
      exists: false,
      tier: 0,
      managed: false,
      legacyManaged: false,
      customModified: false,
      sizeBytes: 0
    };
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  const sizeBytes = Buffer.byteLength(raw, 'utf8');
  const isManaged = /managed_by:\s*antigravity-context-viewer/i.test(raw);
  if (isManaged) {
    const mTier = raw.match(/^\s*tier:\s*([012])\s*$/m);
    const parsedTier = mTier ? Number(mTier[1]) : 2;
    const expected = buildGlobalRuleMarkdown(parsedTier);
    const matchesTemplate = Boolean(expected && raw.trim() === expected.trim());
    return {
      exists: true,
      tier: parsedTier,
      managed: true,
      legacyManaged: false,
      customModified: !matchesTemplate,
      sizeBytes
    };
  }
  const isLegacyTemplate =
    raw.includes('ported from Tier 4 without binary patching') ||
    raw.includes('# Anti-Hallucination & Tool Usage Guardrails');
  if (isLegacyTemplate) {
    return {
      exists: true,
      tier: 2,
      managed: false,
      legacyManaged: true,
      customModified: false,
      sizeBytes
    };
  }
  return {
    exists: true,
    tier: 2,
    managed: false,
    legacyManaged: false,
    customModified: true,
    sizeBytes
  };
}

function listPreservedUserRules(rulesDir) {
  if (!rulesDir || !fs.existsSync(rulesDir)) return [];
  try {
    return fs.readdirSync(rulesDir)
      .filter((name) => name.endsWith('.md') && name !== MANAGED_RULE_FILENAME)
      .sort();
  } catch {
    return [];
  }
}

function readSavedGlobalRuleTier(options = {}) {
  try {
    if (options.rulesDir && !options.stateDir && options.persistModulesConfig !== true) {
      return null;
    }
    const cfg = loadModulesConfig(options.stateDir ? { stateDir: options.stateDir } : {});
    const rawTier = cfg?.modules?.enhance?.globalRuleTier;
    return [0, 1, 2].includes(Number(rawTier)) ? Number(rawTier) : null;
  } catch {
    return null;
  }
}

function persistGlobalRuleTier(tier, options = {}) {
  if (options.rulesDir && !options.stateDir && options.persistModulesConfig !== true) {
    return;
  }
  const cfgOpts = options.stateDir ? { stateDir: options.stateDir } : {};
  const cfg = loadModulesConfig(cfgOpts);
  cfg.modules = cfg.modules || {};
  cfg.modules.enhance = cfg.modules.enhance || {};
  cfg.modules.enhance.globalRuleTier = tier;
  cfg.modules.enhance.lastAppliedAt = new Date().toISOString();
  saveModulesConfig(cfg, cfgOpts);
}

function getGlobalRulesStatus(options = {}) {
  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  const rulesDir = resolveGlobalRulesDir(options);
  const managedRulePath = path.join(rulesDir, MANAGED_RULE_FILENAME);
  const inspected = inspectManagedRuleFile(managedRulePath);
  const preservedUserRules = listPreservedUserRules(rulesDir);
  const savedTier = readSavedGlobalRuleTier(options);
  const detectedTier = inspected.tier;

  return {
    ok: true,
    supported: true,
    mode: 'global_rules',
    platform,
    arch,
    rulesDir,
    managedRulePath,
    preservedUserRules,
    binaries: [],
    summary: {
      mode: 'global_rules',
      promptTier: detectedTier,
      detectedTier,
      savedPromptTier: savedTier !== null ? savedTier : detectedTier,
      maxTier: 2,
      chineseTitleEnabled: false,
      chineseTitleSupported: false,
      chineseTitleMode: 'unsupported',
      managedRulePath,
      preservedUserRules,
      legacyManaged: inspected.legacyManaged,
      customModified: inspected.customModified,
      needsRestart: false,
      pendingLsRestart: false,
      allBackedUp: false,
      hasBackup: false,
      syncState: detectedTier > 0 ? 'runtime_confirmed' : 'stock',
      slotCount: 0,
      totalCapacityBytes: 0,
      activeSlotBytes: inspected.sizeBytes || 0
    }
  };
}

async function getGlobalRulesStatusAsync(options = {}) {
  return getGlobalRulesStatus(options);
}

function atomicWriteRuleFile(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.tmp.${process.pid}.${Date.now()}`);
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function sanitizeGlobalRulesPayload(rawPayload = {}) {
  const tier = rawPayload && rawPayload.promptTier !== undefined ? Number(rawPayload.promptTier) : 0;
  return { promptTier: tier };
}

function backupCustomRuleFile(filePath, options = {}) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  let backupDir;
  if (options.stateDir) {
    backupDir = path.join(path.resolve(options.stateDir), 'backups', 'rules');
  } else if (options.rulesDir) {
    backupDir = path.join(path.dirname(path.resolve(options.rulesDir)), 'backups', 'rules');
  } else {
    backupDir = path.join(getStateDir(), 'backups', 'rules');
  }
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, `anti-hallucination-guardrails.${Date.now()}.bak.md`);
  fs.copyFileSync(filePath, backupPath);
  return backupPath;
}

function applyGlobalRuleTier(payload = {}, options = {}) {
  const rawTier = payload && payload.promptTier !== undefined ? Number(payload.promptTier) : 0;
  if (!GLOBAL_RULE_TIERS.includes(rawTier)) {
    return {
      ok: false,
      mode: 'global_rules',
      error: `无效的全局规则档位: ${payload?.promptTier}（仅支持 0、1、2 档）`
    };
  }

  const rulesDir = resolveGlobalRulesDir(options);
  const managedRulePath = path.join(rulesDir, MANAGED_RULE_FILENAME);
  const before = inspectManagedRuleFile(managedRulePath);
  const targetContent = buildGlobalRuleMarkdown(rawTier);

  let changed = false;
  let backupPath = null;

  if (rawTier === 0) {
    if (fs.existsSync(managedRulePath)) {
      if (before.customModified) {
        backupPath = backupCustomRuleFile(managedRulePath, options);
      }
      fs.unlinkSync(managedRulePath);
      changed = true;
    }
  } else {
    const existingRaw = fs.existsSync(managedRulePath) ? fs.readFileSync(managedRulePath, 'utf8') : null;
    if (existingRaw !== targetContent) {
      if (before.exists && before.customModified) {
        backupPath = backupCustomRuleFile(managedRulePath, options);
      }
      atomicWriteRuleFile(managedRulePath, targetContent);
      changed = true;
    }
  }

  persistGlobalRuleTier(rawTier, options);
  const status = getGlobalRulesStatus(options);

  return {
    ok: true,
    mode: 'global_rules',
    changed,
    needsRestart: false,
    appliedPromptTier: rawTier,
    appliedChineseTitleEnabled: false,
    managedRulePath,
    backupPath,
    status
  };
}

async function applyGlobalRuleTierAsync(payload = {}, options = {}) {
  return applyGlobalRuleTier(payload, options);
}

function restoreGlobalRules(options = {}) {
  return applyGlobalRuleTier({ promptTier: 0 }, options);
}

async function restoreGlobalRulesAsync(options = {}) {
  return restoreGlobalRules(options);
}

module.exports = {
  MANAGED_RULE_FILENAME,
  GLOBAL_RULE_TIERS,
  TIER_1_RULE_BODY,
  TIER_2_RULE_BODY,
  resolveGlobalRulesDir,
  getManagedRulePath,
  buildGlobalRuleMarkdown,
  inspectManagedRuleFile,
  listPreservedUserRules,
  getGlobalRulesStatus,
  getGlobalRulesStatusAsync,
  sanitizeGlobalRulesPayload,
  applyGlobalRuleTier,
  applyGlobalRuleTierAsync,
  restoreGlobalRules,
  restoreGlobalRulesAsync
};
