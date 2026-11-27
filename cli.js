#!/usr/bin/env node
'use strict';
const cli = require('./src/cli/cli');

module.exports = cli;

if (require.main === module && typeof cli.main === 'function') {
  cli.main().catch((e) => {
    console.error(`❌ 执行失败: ${e?.stack || e?.message || e}`);
    process.exitCode = 1;
  });
}
