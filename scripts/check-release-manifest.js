'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const {
  ASAR_ADDITIONS,
  LIVE_RUNTIME_FILES,
  RELEASE_COMMON_FILES,
  MANDATORY_RUNTIME_MODULES
} = require('../src/runtime/runtime-manifest');

for (const file of MANDATORY_RUNTIME_MODULES) {
  if (!ASAR_ADDITIONS.includes(file)) throw new Error('Missing mandatory runtime module in install additions. ' + file);
  if (!RELEASE_COMMON_FILES.includes(file)) throw new Error('Missing mandatory runtime module in release manifest. ' + file);
  if (!LIVE_RUNTIME_FILES.includes(file)) throw new Error('Missing mandatory runtime module in LIVE_RUNTIME_FILES. ' + file);
}
for (const file of ASAR_ADDITIONS) {
  if (!RELEASE_COMMON_FILES.includes(file)) throw new Error('Missing installer dependency in release manifest. ' + file);
}
for (const file of RELEASE_COMMON_FILES) {
  if (!fs.existsSync(path.join(root, file))) throw new Error('Missing release source. ' + file);
}
console.log('Release manifest includes all ' + ASAR_ADDITIONS.length + ' installer dependencies.');
