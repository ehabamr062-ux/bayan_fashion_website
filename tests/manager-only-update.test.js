const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const core = fs.readFileSync(path.join(__dirname, '..', 'js', 'core.js'), 'utf8');
const updater = fs.readFileSync(path.join(__dirname, '..', 'js', 'updater.js'), 'utf8');
const loginCard = fs.readFileSync(path.join(__dirname, '..', 'js', 'login_update_card.js'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '..', 'service-worker.js'), 'utf8');
const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');

// نفس منطق الصلاحية في الكود: المدير بس
const isManager = (u) => !!(u && (u.role === 'admin' || u.isAdmin === true || u.id === 1 || u.id === '1' || u.id === 'admin'));

test('manager passes, cashier and logged-out do not', () => {
  assert.strictEqual(isManager({ role: 'admin' }), true);
  assert.strictEqual(isManager({ isAdmin: true }), true);
  assert.strictEqual(isManager({ id: 1, role: 'cashier' }), true);
  assert.strictEqual(isManager({ role: 'cashier', isAdmin: false, id: 2 }), false);
  assert.strictEqual(isManager(null), false);
  assert.strictEqual(isManager(undefined), false);
});

test('browser update toast, badge, check and apply are manager-only', () => {
  assert.match(core, /__bayanIsManagerForUpdate/);
  assert.match(core, /const checkForUpdate = \(\) => \{ if \(isManagerForUpdate\(\)\) reg\.update\(\)/);
  assert.match(core, /const applyUpdateNow = \(\) => \{\s*if \(!isManagerForUpdate\(\)\) return;/);
  assert.match(core, /const showUpdateToast = \(text, buttonText, onClick, autoHideMs\) => \{\s*if \(!isManagerForUpdate\(\)\)/);
  assert.match(core, /mountBrowserVersionBadges = \(\) => \{\s*if \(!isManagerForUpdate\(\)\)/);
  assert.match(core, /controllerchange.*\n.*!isManagerForUpdate\(\)/);
  // النسخة الجديدة ما تتفعّلش لوحدها عند التثبيت
  assert.ok(!core.includes("installing.postMessage({ type: 'SKIP_WAITING' })"));
});

test('service worker waits for manager approval instead of auto-activating', () => {
  const install = sw.match(/addEventListener\('install'[\s\S]*?\}\);/)[0];
  assert.ok(!install.includes('skipWaiting'), 'install must not auto skipWaiting');
  assert.match(sw, /SKIP_WAITING/);
});

test('desktop updater modal, download, install and check are manager-only', () => {
  assert.match(updater, /function openModal\(\) \{\s*if \(!isManagerForUpdate\(\)\) return;/);
  assert.match(updater, /__bayanUpdDownload = async function \(\) \{\s*if \(!isManagerForUpdate\(\)/);
  assert.match(updater, /__bayanUpdInstall = async function \(\) \{\s*if \(!isManagerForUpdate\(\)\) return;/);
  assert.match(updater, /checkGitHubReleases = async function \(isManual = false\) \{\s*if \(!isManagerForUpdate\(\)\)/);
  assert.match(updater, /managerOnly: true/);
  assert.match(updater, /ipcRenderer\.on\('update-available'.*\n.*if \(!isManagerForUpdate\(\)\) return;/);
});

test('login update card hidden before login and for non-manager', () => {
  assert.match(loginCard, /showLoginUpdateCard = function\(newVer, releaseData = null\) \{[\s\S]*?if \(!isMgr\)/);
});

test('desktop does not auto-check updates at startup', () => {
  assert.ok(!main.includes('checkAndApplyHotPatch({ manual: false })'));
  assert.match(main, /التحديث للمدير بس: مفيش فحص تحديث تلقائي/);
});
