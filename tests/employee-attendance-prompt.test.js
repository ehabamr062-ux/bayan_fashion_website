// اختبارات نافذة حضور الكاشير وحفظها في SQLite والنسخ الاحتياطي.
// تشغيل: node --test tests/employee-attendance-prompt.test.js
// لا يشغّل تطبيق العميل في متصفح؛ SQLite هنا sql.js في الذاكرة فقط.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const initSqlJs = require('../lib/sql-wasm.js');

const root = path.join(__dirname, '..');
const emp = { id: 7, name: 'أحمد الكاشير', salesperson_name: 'أحمد', is_active: 1 };

function rows(db, sql, params = []) {
  const stmt = db.prepare(sql);
  if (params.length) stmt.bind(params);
  const out = [];
  while (stmt.step()) out.push(stmt.getAsObject());
  stmt.free();
  return out;
}

async function makeSandbox() {
  const SQL = await initSqlJs({
    locateFile: file => path.join(root, 'lib', file)
  });
  const db = new SQL.Database();
  // جدول معاملات فارغ حتى تنشأ فهارس كارت الموظف كما في قاعدة البرنامج الحقيقية.
  db.run('CREATE TABLE transactions (salesperson TEXT, type TEXT, dateISO TEXT, originalInvoiceId TEXT, invoiceId TEXT, total REAL, partner TEXT, status TEXT);');
  const storage = new Map();
  const elements = new Map();
  class FakeElement {
    constructor(tag) {
      this.tagName = tag;
      this.id = '';
      this.innerHTML = '';
      this.textContent = '';
      this.style = { setProperty(k,v){ this[k]=v; } };
      this.listeners = {};
      this.removed = false;
      this.classList = { add() {}, remove() {}, contains: () => false };
    }
    appendChild(child) {
      if (child.id) elements.set(child.id, child);
      if (child.innerHTML) {
        for (const m of child.innerHTML.matchAll(/id="([^"]+)"/g)) {
          if (!elements.has(m[1])) {
            const el = new FakeElement('div');
            el.id = m[1];
            elements.set(m[1], el);
          }
        }
      }
      if (child.innerHTML && child.innerHTML.includes('id="empLogoutPassword"')) {
        const password = new FakeElement('input');
        password.id = 'empLogoutPassword';
        password.value = '';
        elements.set(password.id, password);
        child._password = password;
      }
      return child;
    }
    remove() {
      this.removed = true;
      if (this.id && elements.get(this.id) === this) elements.delete(this.id);
    }
    addEventListener(type, fn) { this.listeners[type] = fn; }
    setAttribute(name, value) { this[name] = value; }
    click() { if (this.listeners.click) this.listeners.click(); }
    focus() {}
    scrollIntoView() {}
    querySelectorAll(selector) {
      const attr = selector === '[data-att-action]' ? 'data-att-action'
        : selector === '[data-logout-att-action]' ? 'data-logout-att-action' : null;
      if (!attr) return [];
      return [...this.innerHTML.matchAll(new RegExp(attr + '="([^"]+)">([^<]+)', 'g'))].map(m => {
        const btn = new FakeElement('button');
        btn.action = m[1];
        btn.textContent = m[2];
        btn.getAttribute = name => name === attr ? btn.action : null;
        // نفس زر الواجهة: نرجع العنصر المحفوظ لو اتطلب تاني عشان مستمع الضغط يفضل عليه.
        this._buttons = this._buttons || {};
        if (!this._buttons[btn.action]) this._buttons[btn.action] = btn;
        return this._buttons[btn.action];
      });
    }
    querySelector(selector) {
      if (selector === '#empLogoutPassword') return this._password || elements.get('empLogoutPassword') || null;
      if (selector.includes('data-logout-att-action="checkout"')) {
        return this.querySelectorAll('[data-logout-att-action]').find(b => b.action === 'checkout') || null;
      }
      return this.querySelectorAll(selector)[0] || null;
    }
  }
  const head = new FakeElement('head');
  const body = new FakeElement('body');
  let persistCalls = 0;
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    localStorage: {
      getItem: k => storage.has(k) ? storage.get(k) : null,
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: k => storage.delete(k)
    },
    document: {
      readyState: 'loading',
      addEventListener() {},
      getElementById: id => elements.get(id) || null,
      querySelector: () => null,
      createElement: tag => new FakeElement(tag),
      head,
      body
    },
    alert() {},
    addEventListener() {},
    getStore: () => null,
    setStore: (k, v) => storage.set(k, String(v)),
    showToast() {}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.currentUser = { id: 2, name: 'أحمد', role: 'cashier', permissions: { general: {} } };
  sandbox.users = [sandbox.currentUser];
  sandbox.BayanSecurity = {
    verifyPin(entered, stored) {
      return (entered === 'ahmed-pass' && stored === 'HASH:ahmed') ||
        (entered === 'other-pass' && stored === 'HASH:other');
    },
    decryptPin(stored) { return stored; },
    encryptPin(value) { return value; }
  };
  sandbox.BayanSQLite = {
    db,
    _isDirty: false,
    schedulePersist() { persistCalls++; },
    _reconstructRow(row) {
      if (!row) return null;
      let extra = {};
      if (row.raw_json) {
        try { extra = JSON.parse(row.raw_json); } catch (e) { extra = {}; }
      }
      const out = { ...extra, ...row };
      delete out.raw_json;
      return out;
    },
    getTableChunk(table, limit, offset) {
      try {
        return rows(sandbox.BayanSQLite.db, `SELECT * FROM ${table} LIMIT ? OFFSET ?;`, [limit, offset])
          .map(row => sandbox.BayanSQLite._reconstructRow(row));
      } catch (e) {
        return [];
      }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8'), sandbox);
  return { SQL, db, sandbox, persistCalls: () => persistCalls };
}

test('حالات نافذة الحضور: لسه ما دخلش، داخل، خلص، إجازة، ليلي، غير مربوط وموقوف', async () => {
  const { sandbox } = await makeSandbox();
  const state = sandbox.window.BayanEmployeeAttendancePrompt.state;

  assert.equal(state(emp, null, null).kind, 'not-in');
  assert.equal(state(emp, { work_date: '2026-12-28', check_in: '09:05', check_out: null, status: 'present' }, null).kind, 'inside');
  assert.equal(state(emp, { work_date: '2026-12-28', check_in: '09:05', check_out: '17:00', status: 'present' }, null).kind, 'finished');
  assert.equal(state(emp, { work_date: '2026-12-28', check_in: null, check_out: null, status: 'leave' }, null).kind, 'leave');

  const overnight = state(emp, null, {
    work_date: '2026-12-27', check_in: '22:00', check_out: null, status: 'present'
  });
  assert.equal(overnight.kind, 'inside');
  assert.equal(overnight.overnight, true);
  assert.equal(overnight.attDate, '2026-12-27');

  assert.equal(state(null, null, null).kind, 'unlinked');
  assert.equal(state({ ...emp, is_active: 0 }, null, null).kind, 'inactive');
});

test('الحفظ في employee_attendance الأصلية والحفظ الفوري والنسخ الاحتياطي والاستعادة', async () => {
  const { SQL, db, sandbox, persistCalls } = await makeSandbox();
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;

  // إنشاء جداول كارت الموظف بنفس مسار القسم، ثم موظف مربوط بحساب الكاشير.
  assert.equal(prompt._test.context().state.kind, 'unlinked');
  db.run(
    'INSERT INTO employees (id,name,monthly_salary,shift_start,work_hours,commission_pct,is_active,salesperson_name) VALUES (?,?,?,?,?,?,?,?);',
    [emp.id, emp.name, 6000, '09:00', 8, 0, 1, emp.salesperson_name]
  );

  const today = prompt._test.todayStr();
  assert.equal(prompt._test.context().state.kind, 'not-in');

  const beforePersist = persistCalls();
  const employeeRow = rows(db, 'SELECT * FROM employees WHERE id = ?;', [emp.id])[0];
  assert.equal(prompt._test.saveAttendance(employeeRow, today, '09:05', null, 'present', null), true);
  assert.equal(sandbox.BayanSQLite._isDirty, true);
  assert.ok(persistCalls() > beforePersist, 'schedulePersist اتنده للحفظ الفوري في المتصفح');
  assert.equal(prompt._test.context().state.kind, 'inside');

  assert.equal(prompt._test.saveAttendance(employeeRow, today, '09:05', '17:10', 'present', null), true);
  assert.equal(prompt._test.context().state.kind, 'finished');

  const saved = rows(db, 'SELECT * FROM employee_attendance WHERE employee_id = ? AND work_date = ?;', [emp.id, today]);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].check_in, '09:05');
  assert.equal(saved[0].check_out, '17:10');

  // نفس محرك النسخ الاحتياطي: الحضور يدخل JSON تحت employeeAttendance.
  vm.runInContext(fs.readFileSync(path.join(root, 'js/app_backup.js'), 'utf8'), sandbox);
  const payload = await sandbox.window.compileBayanBackupPayload();
  assert.equal(payload.employees.length, 1);
  assert.equal(payload.employeeAttendance.length, 1);
  assert.equal(payload.employeeAttendance[0].employee_id, emp.id);
  assert.equal(payload.employeeAttendance[0].check_in, '09:05');
  assert.equal(payload.employeeAttendance[0].check_out, '17:10');
  assert.equal(payload.backupCounts.employeeAttendance, 1);

  // الاستعادة في قاعدة SQLite جديدة ترجع نفس سجل الحضور.
  const restoredDb = new SQL.Database();
  sandbox.BayanSQLite.db = restoredDb;
  assert.equal(sandbox._restoreEmployeeTables(payload), true);
  const restored = rows(restoredDb, 'SELECT * FROM employee_attendance WHERE employee_id = ?;', [emp.id]);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].work_date, today);
  assert.equal(restored[0].check_in, '09:05');
  assert.equal(restored[0].check_out, '17:10');

  // نسخة قديمة من غير مفاتيح الموظفين لا تمسح الحضور الحالي.
  assert.equal(sandbox._restoreEmployeeTables({}), false);
  assert.equal(rows(restoredDb, 'SELECT * FROM employee_attendance;').length, 1);
});

test('نافذة ما بعد الدخول: داخل يعني أكمل شغل بس، والخروج من كارت الموظف', async () => {
  const { db, sandbox } = await makeSandbox();
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;

  assert.equal(prompt._test.context().state.kind, 'unlinked');
  db.run(
    'INSERT INTO employees (id,name,monthly_salary,shift_start,work_hours,commission_pct,is_active,salesperson_name) VALUES (?,?,?,?,?,?,?,?);',
    [emp.id, emp.name, 6000, '09:00', 8, 0, 1, emp.salesperson_name]
  );
  const today = prompt._test.todayStr();
  const employeeRow = rows(db, 'SELECT * FROM employees WHERE id = ?;', [emp.id])[0];
  assert.equal(prompt._test.saveAttendance(employeeRow, today, '09:05', null, 'present', null), true);
  assert.equal(prompt._test.context().state.kind, 'inside');

  prompt._test.render(prompt._test.context().state);
  const overlay = sandbox.document.getElementById('empAttendancePromptOverlay');
  assert.ok(overlay, 'نافذة الحضور ظهرت');
  assert.match(overlay.innerHTML, /مسجل دخول من الساعة 9:05 صباحاً/);
  assert.match(overlay.innerHTML, /عند الخروج من البرنامج هنسألك تسجل خروج الحضور ولا لا/);
  assert.doesNotMatch(overlay.innerHTML, /data-att-action="out"/);
  const buttons = overlay.querySelectorAll('[data-att-action]');
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].action, 'continue');
  assert.equal(buttons[0].textContent, 'أكمل شغل');

  const before = rows(db, 'SELECT * FROM employee_attendance WHERE employee_id = ? AND work_date = ?;', [emp.id, today])[0];
  buttons[0].click();
  assert.equal(overlay.removed, true);
  const afterContinue = rows(db, 'SELECT * FROM employee_attendance WHERE employee_id = ? AND work_date = ?;', [emp.id, today])[0];
  assert.deepEqual(afterContinue, before, 'أكمل شغل لا يغيّر سجل الحضور');
  assert.equal(afterContinue.check_out, null);

  // الخروج نفسه لسه شغال من مسار كارت الموظف، مش من نافذة ما بعد الدخول.
  assert.equal(typeof sandbox.window.empCardCheckOut, 'function');
  prompt._test.doCheckOut(emp.id);
  const afterCardCheckout = rows(db, 'SELECT * FROM employee_attendance WHERE employee_id = ? AND work_date = ?;', [emp.id, today])[0];
  assert.equal(afterCardCheckout.check_in, '09:05');
  assert.match(afterCardCheckout.check_out, /^\d{2}:\d{2}$/);
  assert.equal(prompt._test.context().state.kind, 'finished');
});

async function setupInsideCashier() {
  const ctx = await makeSandbox();
  const { db, sandbox } = ctx;
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;
  assert.equal(prompt._test.context().state.kind, 'unlinked');
  db.run('CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, pin TEXT, role TEXT, raw_json TEXT);');
  db.run('INSERT INTO users (id,name,pin,role,raw_json) VALUES (?,?,?,?,?);',
    [2, 'أحمد', 'HASH:ahmed', 'cashier', JSON.stringify({ permissions: { general: {} } })]);
  db.run('INSERT INTO users (id,name,pin,role,raw_json) VALUES (?,?,?,?,?);',
    [3, 'محمود', 'HASH:other', 'cashier', JSON.stringify({ permissions: { general: {} } })]);
  db.run(
    'INSERT INTO employees (id,name,monthly_salary,shift_start,work_hours,commission_pct,is_active,salesperson_name) VALUES (?,?,?,?,?,?,?,?);',
    [emp.id, emp.name, 6000, '09:00', 8, 0, 1, emp.salesperson_name]
  );
  const today = prompt._test.todayStr();
  const employeeRow = rows(db, 'SELECT * FROM employees WHERE id = ?;', [emp.id])[0];
  assert.equal(prompt._test.saveAttendance(employeeRow, today, '09:05', null, 'present', null), true);
  return { ...ctx, prompt, today };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test('صلاحية إظهار كارت موظف: قديم بلا صلاحية وfalse مخفي، true ظاهر، والمدير دائماً', async () => {
  const { db, sandbox } = await makeSandbox();
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;
  const tile = sandbox.document.createElement('div');
  tile.id = 'empCardTile';
  sandbox.document.body.appendChild(tile);

  // مستخدم قديم: لا توجد الصلاحية أصلاً.
  sandbox.currentUser = { id: 2, name: 'أحمد', role: 'cashier' };
  sandbox.users = [sandbox.currentUser];
  assert.equal(prompt.canViewEmployeeCard(), false);
  assert.equal(sandbox.window.syncEmployeeCardTileVisibility(), false);
  assert.equal(tile.style.display, 'none');
  assert.equal(sandbox.window.openEmployeeCard(), false);
  assert.equal(sandbox.document.getElementById('employee-card-section'), null);

  // false صريحة.
  sandbox.currentUser.permissions = { general: { employee_card: false } };
  sandbox.users = [sandbox.currentUser];
  assert.equal(prompt.canViewEmployeeCard(), false);
  assert.equal(sandbox.window.openEmployeeCard(), false);

  // نافذة الحضور تعمل حتى والقسم مخفي.
  prompt._test.render({ kind: 'inside', emp, att: { check_in: '09:05' }, overnight: false });
  const attOverlay = sandbox.document.getElementById('empAttendancePromptOverlay');
  assert.match(attOverlay.innerHTML, /أكمل شغل/);
  assert.match(attOverlay.innerHTML, /عند الخروج من البرنامج هنسألك/);
  prompt._test.close();

  // true: المدخل ظاهر ويفتح، لكنه يرى نفسه فقط لا مرتبات الآخرين.
  assert.equal(prompt._test.context().state.kind, 'unlinked');
  db.run('INSERT INTO employees (id,name,monthly_salary,shift_start,work_hours,commission_pct,is_active,salesperson_name) VALUES (?,?,?,?,?,?,?,?);',
    [emp.id, emp.name, 6000, '09:00', 8, 0, 1, 'أحمد']);
  db.run('INSERT INTO employees (id,name,monthly_salary,shift_start,work_hours,commission_pct,is_active,salesperson_name) VALUES (?,?,?,?,?,?,?,?);',
    [8, 'موظف سري', 99999, '09:00', 8, 0, 1, 'سري']);
  sandbox.currentUser.permissions = { general: { employee_card: true } };
  sandbox.users = [sandbox.currentUser];
  assert.equal(prompt.canViewEmployeeCard(), true);
  assert.equal(sandbox.window.syncEmployeeCardTileVisibility(), true);
  assert.equal(tile.style.display, '');
  sandbox.window.openEmployeeCard();
  const cardOverlay = sandbox.document.getElementById('employee-card-section');
  assert.ok(cardOverlay);
  const listHtml = sandbox.document.getElementById('empCardList').innerHTML;
  assert.match(listHtml, /أحمد الكاشير/);
  assert.doesNotMatch(listHtml, /موظف سري|99,999|99999/);

  // المدير دائماً حتى لو المربع false.
  sandbox.currentUser = { id: 1, name: 'المدير', role: 'admin', permissions: { general: { employee_card: false } } };
  sandbox.users = [sandbox.currentUser];
  assert.equal(prompt.canViewEmployeeCard(), true);
  assert.equal(sandbox.window.syncEmployeeCardTileVisibility(), true);

  // مربع الصلاحية موجود في الإعدادات ويُحفظ ويُحمّل ويُصفّر افتراضياً.
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const settings = fs.readFileSync(path.join(root, 'js/settings.js'), 'utf8');
  assert.match(index, /id="perm_gen_employee_card"[\s\S]{0,120}إظهار قسم كارت موظف/);
  assert.match(settings, /employee_card: \(role === 'admin'\) \? true/);
  assert.match(settings, /p\.general\.employee_card === true/);
  assert.match(settings, /perm_gen_employee_card'\)\.checked = false/);
  assert.match(settings, /hasPermission\('general_employee_card'\)/);

  // performLogout المباشر يعدي على سؤال الحضور، وأيقونتا فيسبوك ويوتيوب بنفسجي بأبيض.
  const uiAuth = fs.readFileSync(path.join(root, 'js/ui_auth.js'), 'utf8');
  assert.match(uiAuth, /async function performLogout\(attendanceChecked\) \{[\s\S]{0,400}beforeLogout\(\(\) => performLogout\(true\)\)/);
  assert.equal((index.match(/linear-gradient\(135deg,#a855f7,#6d28d9\) !important/g) || []).length, 2);
  assert.equal((index.match(/border:2px solid #e9d5ff !important/g) || []).length, 2);

  // نافذة خروج الحضور منبثقة فعلاً، وأزرارها تتقفل أثناء التحقق.
  const employeeCard = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(employeeCard, /#empAttendancePromptOverlay,#empLogoutAttendanceOverlay,#empBulkHelpOverlay,#empDeleteConfirmOverlay\{position:fixed/);
  assert.match(employeeCard, /if \(busy \|\| finished\) return;/);
  assert.match(employeeCard, /b\.disabled = true/);

  // الشاشة الرئيسية: الارتفاع الباقي بعد الهيدر والتبويبات، والشبكة تنكمش والشريط ثابت آخرها.
  const theme = fs.readFileSync(path.join(root, 'css/theme_base.css'), 'utf8');
  assert.match(theme, /#dashboard-section \{[\s\S]{0,600}height: calc\(100dvh - 90px\)/);
  assert.match(theme, /#dashboard-section \.dm-main-grid \{[\s\S]{0,200}grid-auto-rows: minmax\(0, 1fr\)/);
  assert.match(theme, /#dashboard-section \.dashboard-social-links \{[\s\S]{0,200}margin-top: auto/);
  assert.match(theme, /@media \(max-height: 680px\)/);
  assert.match(index, /class="dashboard-social-links"/);
});

test('الخروج من البرنامج: كلمة مرور نفس المستخدم فقط تقفل الحضور ثم تخرج', async () => {
  const { db, sandbox, prompt, today } = await setupInsideCashier();
  let logoutCalls = 0;
  assert.equal(prompt.beforeLogout(() => { logoutCalls++; }), true);
  let overlay = sandbox.document.getElementById('empLogoutAttendanceOverlay');
  assert.ok(overlay);
  assert.match(overlay.innerHTML, /تسجل خروج الحضور دلوقتي؟/);
  assert.match(overlay.innerHTML, /كلمة مرور حساب بيان بتاعتك/);
  const buttons = () => overlay.querySelectorAll('[data-logout-att-action]');
  assert.deepEqual(buttons().map(b => b.action), ['checkout', 'leave', 'cancel']);

  // كلمة مرور غلط: لا قفل ولا خروج، والخانة تتمسح.
  let password = sandbox.document.getElementById('empLogoutPassword');
  password.value = 'wrong-pass';
  buttons().find(b => b.action === 'checkout').click();
  await tick();
  assert.equal(logoutCalls, 0);
  assert.equal(rows(db, 'SELECT check_out FROM employee_attendance WHERE employee_id=? AND work_date=?;', [emp.id, today])[0].check_out, null);
  overlay = sandbox.document.getElementById('empLogoutAttendanceOverlay');
  assert.match(overlay.innerHTML, /كلمة المرور غلط/);
  assert.doesNotMatch(overlay.innerHTML, /wrong-pass/);
  assert.equal(sandbox.document.getElementById('empLogoutPassword').value, '');

  // كلمة مرور مستخدم آخر صحيحة لحسابه لا تقفل حضور الحالي.
  password = sandbox.document.getElementById('empLogoutPassword');
  password.value = 'other-pass';
  buttons().find(b => b.action === 'checkout').click();
  await tick();
  assert.equal(logoutCalls, 0);
  assert.equal(rows(db, 'SELECT check_out FROM employee_attendance WHERE employee_id=? AND work_date=?;', [emp.id, today])[0].check_out, null);
  overlay = sandbox.document.getElementById('empLogoutAttendanceOverlay');
  assert.doesNotMatch(overlay.innerHTML, /other-pass/);

  // كلمة مرور نفس المستخدم: الحضور يتقفل في SQLite أولاً ثم الخروج.
  password = sandbox.document.getElementById('empLogoutPassword');
  password.value = 'ahmed-pass';
  buttons().find(b => b.action === 'checkout').click();
  await tick();
  assert.equal(logoutCalls, 1);
  const saved = rows(db, 'SELECT * FROM employee_attendance WHERE employee_id=? AND work_date=?;', [emp.id, today])[0];
  assert.match(saved.check_out, /^\d{2}:\d{2}$/);
  assert.equal(sandbox.document.getElementById('empLogoutAttendanceOverlay'), null);

  // كلمات المرور المكتوبة ليست في صورة قاعدة البيانات المحفوظة.
  const dbText = Buffer.from(db.export()).toString('latin1');
  assert.doesNotMatch(dbText, /ahmed-pass|other-pass|wrong-pass/);
});

test('الخروج من غير قفل الحضور والإلغاء والمدير وغير المسجل', async () => {
  const { db, sandbox, prompt, today } = await setupInsideCashier();
  let logoutCalls = 0;

  // إلغاء: لا خروج ولا تغيير حضور.
  assert.equal(prompt.beforeLogout(() => { logoutCalls++; }), true);
  let overlay = sandbox.document.getElementById('empLogoutAttendanceOverlay');
  overlay.querySelectorAll('[data-logout-att-action]').find(b => b.action === 'cancel').click();
  assert.equal(logoutCalls, 0);
  assert.equal(rows(db, 'SELECT check_out FROM employee_attendance WHERE employee_id=? AND work_date=?;', [emp.id, today])[0].check_out, null);

  // خروج من غير تسجيل حضور: الجلسة تنتهي والحضور مفتوح، من غير كلمة مرور.
  assert.equal(prompt.beforeLogout(() => { logoutCalls++; }), true);
  overlay = sandbox.document.getElementById('empLogoutAttendanceOverlay');
  overlay.querySelectorAll('[data-logout-att-action]').find(b => b.action === 'leave').click();
  assert.equal(logoutCalls, 1);
  assert.equal(rows(db, 'SELECT check_out FROM employee_attendance WHERE employee_id=? AND work_date=?;', [emp.id, today])[0].check_out, null);

  // المدير لا تظهر له النافذة.
  sandbox.currentUser = { id: 1, name: 'المدير', role: 'admin' };
  sandbox.users = [sandbox.currentUser];
  assert.equal(prompt.beforeLogout(() => { logoutCalls++; }), false);
  assert.equal(sandbox.document.getElementById('empLogoutAttendanceOverlay'), null);

  // كاشير خلص حضوره: خروج طبيعي من غير نافذة.
  sandbox.currentUser = { id: 2, name: 'أحمد', role: 'cashier', permissions: { general: {} } };
  sandbox.users = [sandbox.currentUser];
  const employeeRow = rows(db, 'SELECT * FROM employees WHERE id=?;', [emp.id])[0];
  prompt._test.saveAttendance(employeeRow, today, '09:05', '17:00', 'present', null);
  assert.equal(prompt.beforeLogout(() => { logoutCalls++; }), false);
  assert.equal(sandbox.document.getElementById('empLogoutAttendanceOverlay'), null);
});

test('الصلاحية والحضور في SQLite بعد إعادة فتح القاعدة وفي النسخ الاحتياطي والاستعادة', async () => {
  const { SQL, db, sandbox, prompt, today } = await setupInsideCashier();
  const permission = { general: { employee_card: true, reports: true } };
  db.run('UPDATE users SET raw_json=? WHERE id=?;', [JSON.stringify({ permissions: permission }), 2]);
  const employeeRow = rows(db, 'SELECT * FROM employees WHERE id=?;', [emp.id])[0];
  assert.equal(prompt._test.saveAttendance(employeeRow, today, '09:05', '17:10', 'present', null), true);

  // تصدير صورة SQLite وإعادة فتحها: الصلاحية والحضور يرجعان من القاعدة لا من الذاكرة.
  const reopened = new SQL.Database(db.export());
  const userRow = rows(reopened, 'SELECT * FROM users WHERE id=?;', [2])[0];
  assert.equal(JSON.parse(userRow.raw_json).permissions.general.employee_card, true);
  const attRow = rows(reopened, 'SELECT * FROM employee_attendance WHERE employee_id=? AND work_date=?;', [emp.id, today])[0];
  assert.equal(attRow.check_in, '09:05');
  assert.equal(attRow.check_out, '17:10');

  // النسخ الاحتياطي بالدوال الحقيقية يحمل صلاحية المستخدم والحضور.
  sandbox.BayanSQLite.db = reopened;
  vm.runInContext(fs.readFileSync(path.join(root, 'js/app_backup.js'), 'utf8'), sandbox);
  const payload = await sandbox.window.compileBayanBackupPayload();
  const backedUser = payload.users.find(u => String(u.id) === '2');
  assert.equal(backedUser.permissions.general.employee_card, true);
  assert.equal(payload.employeeAttendance.length, 1);
  assert.equal(payload.employeeAttendance[0].check_out, '17:10');

  // استعادة جداول الموظفين في قاعدة جديدة ترجع الحضور.
  const restoredDb = new SQL.Database();
  sandbox.BayanSQLite.db = restoredDb;
  assert.equal(sandbox._restoreEmployeeTables(payload), true);
  const restoredAtt = rows(restoredDb, 'SELECT * FROM employee_attendance WHERE employee_id=?;', [emp.id])[0];
  assert.equal(restoredAtt.check_in, '09:05');
  assert.equal(restoredAtt.check_out, '17:10');
});

test('ربط صريح بحساب الدخول: أسماء مختلفة، منع التكرار، fallback قديم، وحفظ SQLite والنسخ الاحتياطي', async () => {
  const { SQL, db, sandbox } = await makeSandbox();
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;
  // إنشاء الجداول بنفس مسار القسم (فيه migration عمود linked_user_id).
  assert.equal(prompt._test.context().state.kind, 'unlinked');
  const empCols = rows(db, 'PRAGMA table_info(employees);').map(c => c.name);
  assert.ok(empCols.includes('linked_user_id'), 'عمود الربط الصريح موجود في SQLite');

  const cashier = { id: 42, name: 'حساب الكاشير', username: 'cashier42', role: 'cashier', permissions: { general: {} } };
  const other = { id: 43, name: 'زميل تاني', role: 'cashier', permissions: { general: {} } };
  const manager = { id: 1, name: 'المدير', role: 'admin' };
  sandbox.users = [manager, cashier, other];
  // القائمة للمدير: غير المدير فقط.
  assert.deepEqual(prompt._test.linkableUsers().map(u => u.id), [42, 43]);

  // موظف اسمه واسم السيلز مختلفين تماماً عن اسم الحساب، لكن مربوط صراحة به.
  db.run(
    'INSERT INTO employees (id,name,monthly_salary,shift_start,work_hours,commission_pct,is_active,salesperson_name,linked_user_id) VALUES (?,?,?,?,?,?,?,?,?);',
    [10, 'محمود السيد', 7000, '09:00', 8, 0, 1, 'محمود بيع', '42']
  );
  sandbox.currentUser = cashier;
  assert.equal(prompt._test.currentCashierEmployee().id, 10, 'الربط الصريح يعرّف الكاشير رغم اختلاف الأسماء');
  // نافذة الحضور تعمل والقسم مخفي عنه (لا صلاحية إظهار).
  assert.equal(prompt.canViewEmployeeCard(), false);
  assert.equal(prompt._test.context().state.kind, 'not-in');
  assert.equal(prompt._test.context().state.emp.id, 10);

  // مستخدم آخر لا يأخذ كرته، حتى لو اسمه يطابق اسم الموظف.
  sandbox.currentUser = { ...other, name: 'محمود السيد' };
  sandbox.users = [manager, cashier, sandbox.currentUser];
  assert.equal(prompt._test.currentCashierEmployee(), null, 'موظف مربوط بحساب آخر لا يظهر بالاسم لغيره');

  // منع ربط نفس الحساب بموظف ثانٍ على مستوى قاعدة البيانات.
  assert.throws(() => db.run(
    'INSERT INTO employees (id,name,monthly_salary,shift_start,work_hours,commission_pct,is_active,salesperson_name,linked_user_id) VALUES (?,?,?,?,?,?,?,?,?);',
    [11, 'موظف تاني', 5000, '09:00', 8, 0, 1, 'تاني', '42']
  ), /UNIQUE|constraint/i);

  // fallback الاسم القديم يعمل عند غياب ربط صريح.
  db.run(
    'INSERT INTO employees (id,name,monthly_salary,shift_start,work_hours,commission_pct,is_active,salesperson_name,linked_user_id) VALUES (?,?,?,?,?,?,?,?,?);',
    [12, 'زميل تاني', 5000, '09:00', 8, 0, 1, 'زميل', null]
  );
  sandbox.currentUser = other;
  sandbox.users = [manager, cashier, other];
  assert.equal(prompt._test.currentCashierEmployee().id, 12, 'الربط القديم بالاسم لسه شغال');

  // حساب مجمّد أو محذوف أثناء الجلسة لا يسجل حضوراً.
  sandbox.currentUser = cashier;
  sandbox.users = [manager, { ...cashier, isFrozen: true }, other];
  assert.equal(prompt._test.currentCashierEmployee(), null, 'المجمّد لا يأخذ كارتاً');
  sandbox.users = [manager, other];
  assert.equal(prompt._test.currentCashierEmployee(), null, 'المحذوف لا يأخذ كارتاً');

  // حذف الحساب من الإعدادات يمسح الربط من الكارت.
  sandbox.users = [manager, cashier, other];
  assert.equal(sandbox.window.BayanEmployeeCardLink.clearUserLink(42), true);
  assert.equal(rows(db, 'SELECT linked_user_id FROM employees WHERE id=10;')[0].linked_user_id, null);
  // إعادة الربط للحفظ والنسخ الاحتياطي.
  db.run('UPDATE employees SET linked_user_id=? WHERE id=10;', ['42']);

  // تصدير SQLite وإعادة فتحها: الربط يرجع من القاعدة.
  const reopened = new SQL.Database(db.export());
  assert.equal(rows(reopened, 'SELECT linked_user_id FROM employees WHERE id=10;')[0].linked_user_id, '42');

  // النسخ الاحتياطي بالدوال الحقيقية يحمل الربط، والاستعادة ترجعه.
  sandbox.BayanSQLite.db = reopened;
  vm.runInContext(fs.readFileSync(path.join(root, 'js/app_backup.js'), 'utf8'), sandbox);
  const payload = await sandbox.window.compileBayanBackupPayload();
  assert.equal(payload.employees.find(e => e.id === 10).linked_user_id, '42');
  const restoredDb = new SQL.Database();
  sandbox.BayanSQLite.db = restoredDb;
  assert.equal(sandbox._restoreEmployeeTables(payload), true);
  assert.equal(rows(restoredDb, 'SELECT linked_user_id FROM employees WHERE id=10;')[0].linked_user_id, '42');

  // ربط مكرر داخل نسخة احتياطية: الأول يحتفظ به والثاني من غير ربط، من غير ما الاستعادة تقع.
  const dupPayload = JSON.parse(JSON.stringify(payload));
  dupPayload.employees.push({ ...dupPayload.employees.find(e => e.id === 10), id: 13, name: 'نسخة مكررة' });
  const dupDb = new SQL.Database();
  sandbox.BayanSQLite.db = dupDb;
  assert.equal(sandbox._restoreEmployeeTables(dupPayload), true);
  assert.equal(rows(dupDb, 'SELECT linked_user_id FROM employees WHERE id=10;')[0].linked_user_id, '42');
  assert.equal(rows(dupDb, 'SELECT linked_user_id FROM employees WHERE id=13;')[0].linked_user_id, null);

  // النموذج والرسالة وحذف المستخدم موصولين في الكود.
  const employeeCard = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(employeeCard, /حساب الدخول المرتبط/);
  assert.match(employeeCard, /مش مربوط بحساب/);
  assert.match(employeeCard, /كارت موظف > تعديل الموظف > «حساب الدخول المرتبط» > يختار حسابك > حفظ/);
  assert.match(employeeCard, /حساب واحد ما ينفعش يرتبط بموظفين/);
  const settings = fs.readFileSync(path.join(root, 'js/settings.js'), 'utf8');
  assert.match(settings, /BayanEmployeeCardLink\.clearUserLink\(deletedId\)/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /js\/employee_card\.js\?v=5.2.136/);
  assert.match(index, /js\/app_backup\.js\?v=5.2.131/);
  assert.match(index, /js\/settings\.js\?v=5\.2\.106/);
  const sw = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  assert.match(sw, /bayan-pos-v5.2.136/);
  const workflow = fs.readFileSync(path.join(root, '.github/workflows/hot-patch-manifest.yml'), 'utf8');
  assert.match(workflow, /concurrency:\s*\n\s*group: hot-patch-manifest-main\s*\n\s*cancel-in-progress: false/);
});

test('تبسيط نموذج الموظف: خانة واحدة حسب المرتب الشهري أو بالساعة من غير مسح القديم', async () => {
  const { db, sandbox } = await makeSandbox();
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;
  assert.equal(prompt._test.context().state.kind, 'unlinked'); // إنشاء الجداول
  const manager = { id: 1, name: 'المدير', role: 'admin' };
  sandbox.currentUser = manager;
  sandbox.users = [manager];
  const alerts = [];
  sandbox.alert = msg => alerts.push(String(msg));

  const pay = sandbox.window.BayanEmployeePayMode;
  assert.equal(pay.visibleField('monthly'), 'salary');
  assert.equal(pay.visibleField('hourly'), 'hourly');
  assert.match(pay.validationError('monthly', 0, 30), /المرتب الشهري/);
  assert.match(pay.validationError('hourly', 4000, 0), /سعر الساعة/);
  assert.equal(pay.validationError('monthly', 4000, 0), '');
  assert.equal(pay.validationError('hourly', 0, 30), '');

  // نموذج جديد: شهري افتراضياً، المرتب ظاهر وسعر الساعة مخفي.
  sandbox.window.empCardShowForm();
  let html = sandbox.document.getElementById('empCardForm').innerHTML;
  assert.match(html, /id="empFSalaryWrap" style=""/);
  assert.match(html, /id="empFHourlyWrap" style="display:none"/);
  assert.match(html, /onchange="window\.empCardPayModeChange\(\)"/);
  assert.ok(html.indexOf('الحساب المعتمد') < html.indexOf('id="empFSalaryWrap"'), 'الاختيار قبل الخانات');

  // موظف قديم بالساعة وله مرتب قديم محفوظ: سعر الساعة ظاهر والمرتب مخفي.
  db.run(
    'INSERT INTO employees (id,name,monthly_salary,shift_start,work_hours,commission_pct,is_active,salesperson_name,hourly_rate,pay_mode) VALUES (?,?,?,?,?,?,?,?,?,?);',
    [20, 'موظف بالساعة', 4000, '09:00', 8, 0, 1, 'بالساعة', 30, 'hourly']
  );
  sandbox.window.empCardShowForm(20);
  html = sandbox.document.getElementById('empCardForm').innerHTML;
  assert.match(html, /id="empFSalaryWrap" style="display:none"/);
  assert.match(html, /id="empFHourlyWrap" style=""/);
  assert.match(html, /value="hourly" onchange="window\.empCardPayModeChange\(\)" checked/);

  // التبديل الفوري يبدل الخانة وrequired من غير إغلاق النموذج.
  const wraps = {
    empFSalaryWrap: { style: {} }, empFHourlyWrap: { style: {} },
    empFSalary: { required: true }, empFHourly: { required: false }
  };
  const origGet = sandbox.document.getElementById;
  let mode = 'hourly';
  sandbox.document.getElementById = id => wraps[id] || origGet(id);
  sandbox.document.querySelector = () => ({ value: mode });
  sandbox.window.empCardPayModeChange();
  assert.equal(wraps.empFSalaryWrap.style.display, 'none');
  assert.equal(wraps.empFHourlyWrap.style.display, '');
  assert.equal(wraps.empFSalary.required, false);
  assert.equal(wraps.empFHourly.required, true);
  mode = 'monthly';
  sandbox.window.empCardPayModeChange();
  assert.equal(wraps.empFSalaryWrap.style.display, '');
  assert.equal(wraps.empFHourlyWrap.style.display, 'none');
  assert.equal(wraps.empFSalary.required, true);
  assert.equal(wraps.empFHourly.required, false);

  // حفظ فعلي بخانات وهمية بنفس ids النموذج.
  const fields = {};
  const setFields = (vals, m) => {
    mode = m;
    const base = {
      empFName: { value: 'جديد' }, empFSalary: { value: '' }, empFHourly: { value: '' },
      empFShift: { value: '09:00' }, empFHours: { value: '8' }, empFComm: { value: '0' },
      empFSalesName: { value: '' }, empFGrace: { value: '0' }, empFOff: { value: '5' },
      empFActive: { checked: true }, empFPin: { value: '' }, empFLinkedUser: { value: '' },
      empCardForm: { innerHTML: 'x' }
    };
    Object.assign(base, vals);
    Object.keys(fields).forEach(k => delete fields[k]);
    Object.assign(fields, base);
  };
  sandbox.document.getElementById = id => fields[id] || { innerHTML: '', style: {}, classList: { add() {}, remove() {} } };
  const ev = { preventDefault() {} };
  const count = () => rows(db, 'SELECT COUNT(*) AS c FROM employees;')[0].c;

  // جديد بالساعة: لا يطلب مرتباً مخفياً.
  setFields({ empFName: { value: 'ساعي جديد' }, empFHourly: { value: '30' } }, 'hourly');
  sandbox.window.empCardSave(ev, null);
  let row = rows(db, "SELECT * FROM employees WHERE name='ساعي جديد';")[0];
  assert.equal(row.pay_mode, 'hourly');
  assert.equal(row.hourly_rate, 30);

  // جديد شهري: لا يطلب سعر ساعة.
  setFields({ empFName: { value: 'شهري جديد' }, empFSalary: { value: '4000' } }, 'monthly');
  sandbox.window.empCardSave(ev, null);
  row = rows(db, "SELECT * FROM employees WHERE name='شهري جديد';")[0];
  assert.equal(row.pay_mode, 'monthly');
  assert.equal(row.monthly_salary, 4000);

  // قيمة صفر/فاضية للوضع المختار تترفض ولا تحفظ.
  const before = count();
  setFields({ empFName: { value: 'غلط شهري' }, empFSalary: { value: '0' } }, 'monthly');
  sandbox.window.empCardSave(ev, null);
  setFields({ empFName: { value: 'غلط ساعي' }, empFHourly: { value: '' } }, 'hourly');
  sandbox.window.empCardSave(ev, null);
  assert.equal(count(), before);
  assert.ok(alerts.some(a => /المرتب الشهري/.test(a)));
  assert.ok(alerts.some(a => /سعر الساعة/.test(a)));

  // تعديل قديم بالساعة وتحويله شهرياً: سعر الساعة المخفي لا يتمسح.
  setFields({ empFName: { value: 'موظف بالساعة' }, empFSalary: { value: '5000' }, empFHourly: { value: '' } }, 'monthly');
  sandbox.window.empCardSave(ev, 20);
  row = rows(db, 'SELECT * FROM employees WHERE id=20;')[0];
  assert.equal(row.pay_mode, 'monthly');
  assert.equal(row.monthly_salary, 5000);
  assert.equal(row.hourly_rate, 30, 'القيمة المخفية القديمة محفوظة');

  // وتحويله بالساعة تاني: المرتب المخفي لا يتمسح.
  setFields({ empFName: { value: 'موظف بالساعة' }, empFSalary: { value: '' }, empFHourly: { value: '35' } }, 'hourly');
  sandbox.window.empCardSave(ev, 20);
  row = rows(db, 'SELECT * FROM employees WHERE id=20;')[0];
  assert.equal(row.pay_mode, 'hourly');
  assert.equal(row.hourly_rate, 35);
  assert.equal(row.monthly_salary, 5000, 'المرتب المخفي القديم محفوظ');

  // نافذة خروج الحضور واسعة ومضغوطة: عمودان على الواسع وعمود واحد على الضيق.
  const src = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(src, /emp-logout-card\{max-width:min\(880px,calc\(100vw - 24px\)\);max-height:calc\(100dvh - 24px\)/);
  assert.match(src, /emp-logout-body\{display:grid;grid-template-columns:1\.05fr \.95fr/);
  assert.match(src, /@media \(max-width:639px\)\{[\s\S]*?emp-logout-body\{grid-template-columns:1fr/);
  assert.match(src, /data-logout-att-action="checkout">تسجيل خروج الحضور والخروج من البرنامج/);
  assert.match(src, /data-logout-att-action="leave">الخروج من البرنامج من غير تسجيل خروج حضور/);
  assert.match(src, /data-logout-att-action="cancel">إلغاء والرجوع للشغل/);
});

test('وردية مفتوحة من الخميس تتلقط الأحد في الدخول والخروج ولا يتعمل دخول جديد فوقها', async () => {
  const { db, sandbox } = await makeSandbox();
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;
  assert.equal(prompt._test.context().state.kind, 'unlinked');
  db.run(
    'INSERT INTO employees (id,name,monthly_salary,shift_start,work_hours,commission_pct,is_active,salesperson_name,linked_user_id) VALUES (?,?,?,?,?,?,?,?,?);',
    [emp.id, emp.name, 6000, '09:00', 8, 0, 1, emp.salesperson_name, '2']
  );
  db.run(
    'INSERT INTO employee_attendance (employee_id,work_date,check_in,check_out,status) VALUES (?,?,?,?,?);',
    [emp.id, '2026-12-24', '09:00', null, 'present']
  );
  const ctx = prompt._test.context();
  assert.equal(ctx.state.kind, 'inside');
  assert.equal(ctx.state.attDate, '2026-12-24');
  prompt._test.render(ctx.state);
  const promptHtml = sandbox.document.body.appendChild ? '' : '';
  const overlay = sandbox.document.getElementById('empAttendancePromptOverlay');
  assert.match(overlay.innerHTML, /أكمل شغل/);
  assert.match(overlay.innerHTML, /2026-12-24/);
  assert.doesNotMatch(overlay.innerHTML, /data-att-action="in"/);
  let proceeded = false;
  assert.equal(prompt.beforeLogout(() => { proceeded = true; }), true);
  const logoutOverlay = sandbox.document.getElementById('empLogoutAttendanceOverlay');
  assert.match(logoutOverlay.innerHTML, /2026-12-24/);
  assert.equal(proceeded, false);
  prompt._test.doCheckOut(emp.id);
  const row = rows(db, 'SELECT * FROM employee_attendance WHERE employee_id = ?;', [emp.id])[0];
  assert.equal(row.work_date, '2026-12-24');
  assert.ok(row.check_out);
});

test('استعادة ربط مكرر لا تفقد موظفاً ولا حضوراً وتبلغ بفك الربط المكرر', async () => {
  const { SQL, sandbox } = await makeSandbox();
  vm.runInContext(fs.readFileSync(path.join(root, 'js/app_backup.js'), 'utf8'), sandbox);
  const restoredDb = new SQL.Database();
  sandbox.BayanSQLite.db = restoredDb;
  const payload = {
    employees: [
      { id: 1, name: 'الأول', monthly_salary: 4000, linked_user_id: '9' },
      { id: 2, name: 'التاني', monthly_salary: 5000, linked_user_id: '9' },
      { id: 2, name: 'نسخة مكررة', monthly_salary: 9999, linked_user_id: '10' }
    ],
    employeeAttendance: [
      { id: 1, employee_id: 1, work_date: '2026-12-24', check_in: '09:00', check_out: '17:00', status: 'present' },
      { id: 2, employee_id: 2, work_date: '2026-12-24', check_in: '09:10', check_out: '17:10', status: 'present' }
    ],
    employeeAdjustments: [],
    salespeople: []
  };
  assert.equal(sandbox._restoreEmployeeTables(payload), true);
  const employees = rows(restoredDb, 'SELECT id,name,linked_user_id FROM employees ORDER BY id;');
  assert.equal(employees.length, 2);
  assert.equal(employees[0].linked_user_id, '9');
  assert.equal(employees[1].linked_user_id, null);
  assert.equal(rows(restoredDb, 'SELECT * FROM employee_attendance;').length, 2);
  assert.deepEqual([...sandbox.window._lastEmployeeRestoreReport.duplicateLinkedUsers], ['التاني']);
  assert.deepEqual([...sandbox.window._lastEmployeeRestoreReport.duplicateEmployeeIds], ['نسخة مكررة']);
});

test('قائمة بالساعة وكبسولة 360 وworkflow: قواعد العرض والطابور وإعادة المحاولة', () => {
  const empSrc = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/theme_base.css'), 'utf8');
  const workflow = fs.readFileSync(path.join(root, '.github/workflows/hot-patch-manifest.yml'), 'utf8');
  // قائمة الموظفين المختصرة: بالساعة يظهر سعر ساعته، والشهري مرتبه، من غير صفوف مكررة.
  assert.match(empSrc, /const payTxt = r\.payMode === 'hourly'\s*\? 'بالساعة ' \+ money\(r\.hourlyRate\)/);
  assert.match(empSrc, /: 'مرتب ' \+ money\(emp\.monthly_salary\)/);
  assert.match(css, /@media \(max-width: 420px\)[\s\S]*?dashboard-social-capsule[\s\S]*?max-width: 100% !important/);
  assert.match(css, /dashboard-social-capsule > a:nth-child\(2\)[\s\S]*?width: 27px !important/);
  assert.match(workflow, /concurrency:[\s\S]*?group: hot-patch-manifest-main[\s\S]*?cancel-in-progress: false/);
  assert.match(workflow, /for attempt in 1 2 3; do[\s\S]*?git fetch origin main[\s\S]*?git reset --hard origin\/main[\s\S]*?build_manifest/);
});

test('أكتر من فترة حضور في نفس اليوم: اختيار جديد، مجموع الساعات، تأخير مرة واحدة وقفل التانية بكلمة المرور', async () => {
  const { SQL, db, sandbox, prompt, today } = await setupInsideCashier();
  db.run("UPDATE employees SET hourly_rate=30, pay_mode='hourly', late_grace_minutes=0 WHERE id=?;", [emp.id]);
  const employeeRow = rows(db, 'SELECT * FROM employees WHERE id=?;', [emp.id])[0];
  // الفترة الأولى 9:30 ← 12:30 (تأخير 30 دقيقة مرة واحدة).
  db.run("UPDATE employee_attendance SET check_in='09:30' WHERE employee_id=? AND work_date=?;", [emp.id, today]);
  assert.equal(prompt._test.saveAttendance(employeeRow, today, '09:30', '12:30', 'present', null), true);
  let ctx = prompt._test.context();
  assert.equal(ctx.state.kind, 'finished');
  prompt._test.render(ctx.state);
  let overlay = sandbox.document.getElementById('empAttendancePromptOverlay');
  assert.match(overlay.innerHTML, /تسجيل دخول وردية جديدة/);
  assert.match(overlay.innerHTML, /أكمل للبرنامج من غير تسجيل/);
  overlay.querySelectorAll('[data-att-action]').find(b => b.action === 'continue').click();
  assert.equal(rows(db, 'SELECT * FROM employee_attendance WHERE employee_id=? AND work_date=?;', [emp.id, today]).length, 1);

  // الفترة التانية 16:00 مفتوحة، وتتقفل عند الخروج بكلمة مرور نفس الكاشير.
  assert.equal(prompt._test.saveAttendance(employeeRow, today, '16:00', null, 'present', null), true);
  ctx = prompt._test.context();
  assert.equal(ctx.state.kind, 'inside');
  assert.equal(ctx.state.att.check_in, '16:00');
  let logoutCalls = 0;
  assert.equal(prompt.beforeLogout(() => { logoutCalls++; }), true);
  overlay = sandbox.document.getElementById('empLogoutAttendanceOverlay');
  const password = sandbox.document.getElementById('empLogoutPassword');
  password.value = 'ahmed-pass';
  overlay.querySelectorAll('[data-logout-att-action]').find(b => b.action === 'checkout').click();
  await tick();
  assert.equal(logoutCalls, 1);
  let periods = rows(db, 'SELECT * FROM employee_attendance WHERE employee_id=? AND work_date=? ORDER BY id;', [emp.id, today]);
  assert.equal(periods.length, 2);
  assert.equal(periods[0].check_in, '09:30');
  assert.equal(periods[0].check_out, '12:30');
  assert.equal(periods[1].check_in, '16:00');
  assert.match(periods[1].check_out, /^\d{2}:\d{2}$/);

  // نثبت خروج التانية 20:00 لحساب التقرير: 3 + 4 = 7 ساعات.
  db.run("UPDATE employee_attendance SET check_out='20:00' WHERE id=?;", [periods[1].id]);
  const rep = prompt._test.periodReport(employeeRow, { preset: 'custom', from: today, to: today, label: 'اليوم' });
  assert.equal(rep.presentDays, 1);
  assert.equal(rep.checkInCount, 2);
  assert.equal(rep.checkOutCount, 2);
  assert.equal(rep.workedMinutes, 420);
  assert.equal(rep.lateTotal, 30);
  assert.equal(rep.totalDeduction, 15);
  assert.equal(rep.hourlyTotal, 210);
  assert.match(rep.days[0].periodsText, /9:30 صباحاً ← 12:30 ظهراً، 4:00 مساءً ← 8:00 مساءً/);

  vm.runInContext(fs.readFileSync(path.join(root, 'js/app_backup.js'), 'utf8'), sandbox);
  const payload = await sandbox.window.compileBayanBackupPayload();
  assert.equal(payload.employeeAttendance.length, 2);
  const restoredDb = new SQL.Database();
  sandbox.BayanSQLite.db = restoredDb;
  assert.equal(sandbox._restoreEmployeeTables(payload), true);
  periods = rows(restoredDb, 'SELECT * FROM employee_attendance WHERE employee_id=? ORDER BY id;', [emp.id]);
  assert.equal(periods.length, 2);
  assert.equal(periods[1].check_in, '16:00');
  assert.equal(periods[1].check_out, '20:00');
});

test('خطأ غير متوقع في التحقق: الأزرار ترجع شغالة والحضور ما يتقفلش، وإعادة المحاولة تنجح', async () => {
  const { db, sandbox, prompt, today } = await setupInsideCashier();
  let logoutCalls = 0;
  assert.equal(prompt.beforeLogout(() => { logoutCalls++; }), true);
  let overlay = sandbox.document.getElementById('empLogoutAttendanceOverlay');
  const originalVerify = sandbox.BayanSecurity.verifyPin;
  sandbox.BayanSecurity.verifyPin = () => { throw new Error('boom'); };
  let password = sandbox.document.getElementById('empLogoutPassword');
  password.value = 'ahmed-pass';
  overlay.querySelectorAll('[data-logout-att-action]').find(b => b.action === 'checkout').click();
  await tick(); await tick();
  // لا قفل حضور ولا خروج، والنافذة رجعت برسالة واضحة وأزرار مفتوحة.
  assert.equal(logoutCalls, 0);
  assert.equal(rows(db, 'SELECT check_out FROM employee_attendance WHERE employee_id=? AND work_date=?;', [emp.id, today])[0].check_out, null);
  overlay = sandbox.document.getElementById('empLogoutAttendanceOverlay');
  assert.ok(overlay);
  assert.match(overlay.innerHTML, /حصل خطأ غير متوقع/);
  const buttons = overlay.querySelectorAll('[data-logout-att-action]');
  assert.deepEqual(buttons.map(b => b.action), ['checkout', 'leave', 'cancel']);
  assert.ok(buttons.every(b => !b.disabled));
  assert.doesNotMatch(buttons.find(b => b.action === 'checkout').textContent, /جاري التحقق/);
  // إعادة المحاولة بعد زوال الخطأ تقفل الحضور وتخرج مرة واحدة.
  sandbox.BayanSecurity.verifyPin = originalVerify;
  password = sandbox.document.getElementById('empLogoutPassword');
  password.value = 'ahmed-pass';
  buttons.find(b => b.action === 'checkout').click();
  await tick(); await tick();
  assert.equal(logoutCalls, 1);
  assert.match(rows(db, 'SELECT check_out FROM employee_attendance WHERE employee_id=? AND work_date=?;', [emp.id, today])[0].check_out, /^\d{2}:\d{2}$/);
});
