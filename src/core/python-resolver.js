'use strict';
/**
 * Python 运行时探测模块 (python-resolver.js)
 * 优先选择系统/Homebrew 稳定路径，避免误用临时缓存运行时。
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

let cachedPython = undefined;
function resolvePython(options = null) {
  const hasCustomOptions = Boolean(options && typeof options === 'object');
  if (!hasCustomOptions && cachedPython !== undefined) return cachedPython;
  const opts = hasCustomOptions ? options : {};
  const platform = opts.platform || process.platform;
  const env = opts.env || process.env;
  const home = opts.homeDir || os.homedir();
  const existsFn = opts._existsSync || fs.existsSync;
  const statFn = opts._statSync || fs.statSync;
  const readdirFn = opts._readdirSync || fs.readdirSync;
  const spawnSyncFn = opts._spawnSync || spawnSync;
  const isNonEmptyFile = (p) => {
    try {
      return Boolean(p && existsFn(p) && statFn(p).size > 0);
    } catch {
      return false;
    }
  };
  const isCodexRuntimePath = (p) => /[\\/]\.cache[\\/]codex-runtimes[\\/]/i.test(String(p || ''));
  const probeExecutable = (cmd) => {
    try {
      const check = spawnSyncFn(cmd, ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8', timeout: 3000, windowsHide: true });
      if (check && check.status === 0 && check.stdout && check.stdout.trim()) {
        return check.stdout.trim().split(/\r?\n/)[0];
      }
    } catch { }
    return null;
  };
  const finish = (val) => {
    if (!hasCustomOptions) cachedPython = val;
    return val;
  };

  if (env.AG_METER_PYTHON && isNonEmptyFile(env.AG_METER_PYTHON)) {
    return finish(env.AG_METER_PYTHON);
  }

  let fallbackPython = null;
  const codexRuntimePy = path.join(
    home,
    '.cache',
    'codex-runtimes',
    'codex-primary-runtime',
    'dependencies',
    'python',
    platform === 'win32' ? 'python.exe' : 'bin/python3'
  );

  if (platform === 'win32') {
    const winCandidates = [
      path.join(home, '.gemini', 'antigravity-cli', 'runtimes', 'python', 'python.exe')
    ];
    const localPrograms = path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Programs', 'Python');
    try {
      if (existsFn(localPrograms)) {
        for (const dir of readdirFn(localPrograms).sort().reverse()) {
          winCandidates.push(path.join(localPrograms, dir, 'python.exe'));
        }
      }
    } catch { }
    for (const p of winCandidates) {
      if (isNonEmptyFile(p)) return finish(p);
    }
    for (const cmd of ['python', 'python3', 'py']) {
      const exe = probeExecutable(cmd);
      if (exe) {
        if (!isCodexRuntimePath(exe)) return finish(exe);
        if (!fallbackPython) fallbackPython = exe;
      }
    }
    if (fallbackPython) return finish(fallbackPython);
    if (isNonEmptyFile(codexRuntimePy)) return finish(codexRuntimePy);
    return finish(null);
  }

  const posixStableCandidates = [
    path.join(home, '.gemini', 'antigravity-cli', 'runtimes', 'python', 'bin', 'python3'),
    '/opt/homebrew/bin/python3',
    '/usr/local/bin/python3'
  ];
  for (const p of posixStableCandidates) {
    if (isNonEmptyFile(p)) return finish(p);
  }
  for (const cmd of ['python3', 'python']) {
    const exe = probeExecutable(cmd);
    if (exe) {
      if (!isCodexRuntimePath(exe)) return finish(exe);
      if (!fallbackPython) fallbackPython = exe;
    }
  }
  if (isNonEmptyFile('/usr/bin/python3') && probeExecutable('/usr/bin/python3')) {
    return finish('/usr/bin/python3');
  }
  if (fallbackPython) return finish(fallbackPython);
  if (isNonEmptyFile(codexRuntimePy)) return finish(codexRuntimePy);
  return finish(null);
}

module.exports = {
  resolvePython
};
