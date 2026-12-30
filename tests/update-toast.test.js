const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const core = fs.readFileSync(path.join(__dirname, '..', 'js', 'core.js'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '..', 'service-worker.js'), 'utf8');
const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

test('update check runs every 3 seconds while visible', () => {
  assert.match(core, /1000 \* 3/);
  assert.match(core, /visibilityState === 'visible'/);
  assert.match(core, /addEventListener\('online', checkForUpdate\)/);
});

test('update toast shows new update with update-now button', () => {
  assert.match(core, /في تحديث جديد/);
  assert.match(core, /تحديث دلوقتي/);
  assert.match(core, /SKIP_WAITING/);
});

test('open cart defers update instead of cutting the operation', () => {
  assert.match(core, /هيتطبق بعد ما تخلص العملية الحالية/);
  assert.match(core, /hasOpenCart/);
});

test('after reload a done toast shows and auto-hides', () => {
  assert.match(core, /تم التحديث/);
  assert.match(core, /bayan_just_updated/);
});

test('toast has dark mode styling', () => {
  assert.match(core, /body\.dark-mode #bayan-update-toast/);
});

test('cache and core version bumped together', () => {
  const cache = sw.match(/bayan-pos-v([\d.]+)/)[1];
  assert.ok(index.includes(`js/core.js?v=${cache}`), `core.js version matches cache ${cache}`);
});
