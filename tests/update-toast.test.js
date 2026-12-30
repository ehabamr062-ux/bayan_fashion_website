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

test('browser version badge matches cache and shows on login and settings', () => {
  const cache = sw.match(/bayan-pos-v([\d.]+)/)[1];
  const shown = core.match(/BAYAN_BROWSER_VERSION = '([\d.]+)'/)[1];
  assert.strictEqual(shown, cache, 'displayed browser version matches service-worker cache');
  assert.match(core, /إصدار نسخة المتصفح: v/);
  assert.match(core, /bayanBrowserVersionLogin/);
  assert.match(core, /login-glass-card/);
  assert.match(core, /bayanBrowserVersionSettings/);
  assert.match(core, /aboutAppVersionBadge/);
  assert.match(core, /body\.dark-mode \.bayan-browser-version-badge/);
  // الشارة من JS بس، من غير عناصر زيادة في index.html
  assert.ok(!index.includes('bayanBrowserVersionLogin'));
  assert.ok(!index.includes('bayanBrowserVersionSettings'));
});
