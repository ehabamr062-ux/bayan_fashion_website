// اختبار علامة X: قفل نافذة Electron يمر بنفس نافذة تسجيل خروج الحضور.
// تشغيل: node --test tests/window-close-attendance.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function makeSandbox({ promptShown, backupGate = null }) {
  const sent = [];
  const handlers = {};
  let proceedCallback = null;
  let backupCalls = 0;
  let shutdownCalls = 0;
  let overlayPresent = false;

  const sandbox = {
    console,
    // مؤقت النسخ الدوري الأول بعد 60 ثانية لا يخص الاختبار ولا يجب أن يؤخر نهايته.
    setTimeout: (fn, delay, ...args) => (delay >= 60000 ? 0 : setTimeout(fn, delay, ...args)),
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    document: {
      getElementById: id => (id === 'empLogoutAttendanceOverlay' && overlayPresent ? {} : null),
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }),
      body: { appendChild() {}, removeChild() {} }
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    getStore: () => JSON.stringify({ autoBackup: true }),
    setStore() {},
    showToast() {},
    alert() {},
    addEventListener() {},
    checkUnsavedDataInAllTabs: () => null,
    executeAutoBackupToFile: async () => { backupCalls++; },
    gracefulCleanShutdown: () => { shutdownCalls++; },
    BayanEmployeeAttendancePrompt: {
      beforeLogout(callback) {
        if (!promptShown) return false;
        overlayPresent = true;
        proceedCallback = callback;
        return true;
      }
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.require = name => {
    if (name !== 'electron') throw new Error('unexpected require ' + name);
    return {
      ipcRenderer: {
        on: (channel, fn) => { handlers[channel] = fn; },
        send: channel => sent.push(channel)
      }
    };
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/app_backup.js'), 'utf8'), sandbox);
  // ملف النسخ يعرّف دالته بنفس الاسم، فنثبت بديل الاختبار بعد التحميل.
  sandbox.executeAutoBackupToFile = async () => { backupCalls++; if (backupGate) await backupGate; };
  sandbox.gracefulCleanShutdown = () => { shutdownCalls++; };
  return {
    sent,
    handlers,
    proceed: () => proceedCallback && proceedCallback(),
    closeOverlay: () => { overlayPresent = false; },
    counts: () => ({ backupCalls, shutdownCalls })
  };
}

test('X والوردية مفتوحة: القفل يتلغي والنافذة تظهر، والاختيار يكمل النسخ والقفل مرة واحدة', async () => {
  const env = makeSandbox({ promptShown: true });
  await env.handlers['trigger-backup-before-quit']();
  assert.deepEqual(env.sent, ['cancel-quit']);
  assert.deepEqual(env.counts(), { backupCalls: 0, shutdownCalls: 0 });

  // ضغطة X تانية والنافذة مفتوحة لا تعمل نافذة تانية ولا تقفل البرنامج.
  await env.handlers['trigger-backup-before-quit']();
  assert.deepEqual(env.sent, ['cancel-quit', 'cancel-quit']);

  env.closeOverlay();
  env.proceed();
  await tick();
  assert.deepEqual(env.counts(), { backupCalls: 1, shutdownCalls: 1 });
  assert.equal(env.sent.at(-1), 'proceed-quit');
  assert.equal(env.sent.filter(x => x === 'proceed-quit').length, 1);
});

test('X من غير وردية مفتوحة أو مدير: القفل يكمل عادي من غير نافذة', async () => {
  const env = makeSandbox({ promptShown: false });
  await env.handlers['trigger-backup-before-quit']();
  assert.deepEqual(env.sent, ['proceed-quit']);
  assert.deepEqual(env.counts(), { backupCalls: 1, shutdownCalls: 1 });
});

test('إلغاء نافذة الحضور يحرر الحارس فتشتغل ضغطة X اللي بعدها', async () => {
  const env = makeSandbox({ promptShown: true });
  await env.handlers['trigger-backup-before-quit']();
  env.closeOverlay();
  await new Promise(resolve => setTimeout(resolve, 300));
  await env.handlers['trigger-backup-before-quit']();
  assert.deepEqual(env.sent, ['cancel-quit', 'cancel-quit']);
  assert.equal(env.sent.includes('proceed-quit'), false);
  env.closeOverlay();
  await new Promise(resolve => setTimeout(resolve, 300));
});

test('ضغطة X تانية أثناء النسخ الاحتياطي لا تبدأ مسار قفل أو نسخ تاني', async () => {
  let releaseBackup;
  const gate = new Promise(resolve => { releaseBackup = resolve; });
  const env = makeSandbox({ promptShown: false, backupGate: gate });
  const first = env.handlers['trigger-backup-before-quit']();
  await tick();
  // النسخ الأول بدأ ولسه شغال، والبرنامج لسه ما قفلش.
  assert.deepEqual(env.counts(), { backupCalls: 1, shutdownCalls: 0 });
  assert.equal(env.sent.includes('proceed-quit'), false);
  // ضغطة X التانية أثناء النسخ: لا نسخ تاني ولا قفل تاني.
  const second = env.handlers['trigger-backup-before-quit']();
  await tick();
  assert.deepEqual(env.counts(), { backupCalls: 1, shutdownCalls: 0 });
  releaseBackup();
  await Promise.all([first, second]);
  assert.deepEqual(env.counts(), { backupCalls: 1, shutdownCalls: 1 });
  assert.equal(env.sent.filter(x => x === 'proceed-quit').length, 1);
});
