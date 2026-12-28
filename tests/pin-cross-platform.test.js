// توافق PIN بين desktop والمتصفح — تشغيل: node --test tests/pin-cross-platform.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '..', 'js', 'security.js'), 'utf8');

function load(withNodeCrypto) {
  const ctx = {
    console, Buffer, TextEncoder, TextDecoder,
    crypto: require('node:crypto').webcrypto,
    setInterval: () => 0, clearInterval: () => {},
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    atob: s => Buffer.from(s, 'base64').toString('binary')
  };
  ctx.window = ctx;
  if (withNodeCrypto) ctx.require = require;
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx.BayanSecurity;
}

const desktop = load(true);   // Electron: Node crypto متاح
const browser = load(false);  // متصفح: لا Node crypto
const PIN = '1234';

test('PIN اتعمل على desktop يعدي على المتصفح', () => {
  const enc = desktop.encryptPin(PIN);
  assert.match(enc, /^ENC:v4:[0-9a-f]{32}:[0-9a-f]+$/);
  assert.equal(browser.verifyPin(PIN, enc), true);
  assert.equal(browser.decryptPin(enc), PIN);
  assert.equal(browser.verifyPin('٩٩٩٩', enc), false);
});

test('PIN اتعمل على المتصفح يعدي على desktop وبنفس صيغة AES', () => {
  const enc = browser.encryptPin(PIN);
  assert.match(enc, /^ENC:v4:[0-9a-f]{32}:[0-9a-f]+$/);
  assert.equal(desktop.verifyPin(PIN, enc), true);
  assert.equal(desktop.decryptPin(enc), PIN);
  assert.equal(desktop.verifyPin('9999', enc), false);
});

test('صيغة المتصفح القديمة ENC:v4 البديلة لسه تتفك على الطرفين', () => {
  const PIN_SALT = 'B@Y4N_SEC_2026_#';
  const legacy = 'ENC:v4:' + browser._secureTransformV3(browser.PORTABLE_BACKUP_SALT + PIN_SALT + PIN);
  assert.equal(browser.verifyPin(PIN, legacy), true);
  assert.equal(desktop.verifyPin(PIN, legacy), true);
});

test('الصيغ القديمة plain وENC:v2 وENC:v3 وHASH:v1 لسه شغالة', () => {
  const PIN_SALT = 'B@Y4N_SEC_2026_#';
  const v3 = 'ENC:v3:' + browser._secureTransformV3(PIN_SALT + PIN);
  const v2 = 'ENC:v2:' + browser._secureTransform(PIN_SALT + PIN);
  const hash = browser.hashPin(PIN);
  for (const stored of [PIN, v2, v3, hash]) {
    assert.equal(browser.verifyPin(PIN, stored), true, stored.slice(0, 8));
    assert.equal(desktop.verifyPin(PIN, stored), true, stored.slice(0, 8));
    assert.equal(browser.verifyPin('0000', stored), false, stored.slice(0, 8));
  }
});

test('النسخ الاحتياطي بين desktop والمتصفح رايح جاي', () => {
  const fromDesktop = desktop.encryptPinForBackup(PIN);
  assert.equal(browser.decryptPinFromBackup(fromDesktop), PIN);
  const fromBrowser = browser.encryptPinForBackup(PIN);
  assert.equal(desktop.decryptPinFromBackup(fromBrowser), PIN);
});

test('أرقام عربية تعدي وPIN غلط يرفض على الطرفين', () => {
  const enc = desktop.encryptPin(PIN);
  assert.equal(browser.verifyPin('١٢٣٤', enc), true);
  assert.equal(browser.verifyPin('', enc), false);
  assert.equal(desktop.verifyPin('12345', enc), false);
});
