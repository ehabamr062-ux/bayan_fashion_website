// تسجيل حضور الأيام اللي فاتت دفعة واحدة من كارت الموظف.
// تشغيل: node --test tests/employee-bulk-attendance.test.js
// لا متصفح: sql.js في الذاكرة فقط.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const initSqlJs = require('../lib/sql-wasm.js');
const root = path.join(__dirname, '..');

function rows(db, sql, params = []) {
  const stmt = db.prepare(sql);
  if (params.length) stmt.bind(params);
  const out = [];
  while (stmt.step()) out.push(stmt.getAsObject());
  stmt.free();
  return out;
}

async function makeSandbox() {
  const SQL = await initSqlJs({ locateFile: f => path.join(root, 'lib', f) });
  const db = new SQL.Database();
  db.run(`CREATE TABLE transactions (id TEXT PRIMARY KEY, invoiceId TEXT, originalInvoiceId TEXT,
    dateISO TEXT, time TEXT, type TEXT, partner TEXT, partnerId INTEGER, total REAL DEFAULT 0,
    paidAmount REAL DEFAULT 0, remaining REAL DEFAULT 0, method TEXT, cashier TEXT, salesperson TEXT,
    warehouse TEXT, status TEXT, terminal TEXT, isInvoiceHead INTEGER, raw_json TEXT);`);
  db.run(`CREATE TABLE accounts (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, code TEXT,
    type TEXT, mobile TEXT, debit REAL DEFAULT 0, credit REAL DEFAULT 0, balance REAL DEFAULT 0,
    address TEXT, raw_json TEXT);`);
  const elements = new Map();
  class FakeElement {
    constructor() {
      this.innerHTML = ''; this.textContent = ''; this.value = ''; this.checked = false;
      this.style = { setProperty() {} };
      this.classList = { add() {}, remove() {}, contains: () => false };
    }
    appendChild(c) { if (c.id) elements.set(c.id, c); return c; }
    addEventListener() {} setAttribute() {} focus() {} scrollIntoView() {}
    querySelectorAll() { return []; } querySelector() { return null; }
  }
  const storage = new Map();
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) },
    document: {
      readyState: 'loading', addEventListener() {},
      getElementById: id => elements.get(id) || null,
      querySelector: () => null, createElement: () => new FakeElement(),
      head: new FakeElement(), body: new FakeElement()
    },
    alert() {}, addEventListener() {}, getStore: () => null,
    setStore: (k, v) => storage.set(k, String(v)), showToast() {}
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  sandbox.currentUser = { id: 1, name: 'المدير', role: 'admin' };
  sandbox.users = [sandbox.currentUser];
  sandbox.transactions = [];
  sandbox.BayanSQLite = {
    db, _isDirty: false, schedulePersist() {},
    // نفس معادلة محرك الحسابات على الشريك: بيع آجل (الإجمالي-المدفوع) - قبض + صرف
    getAccountBalanceDirect(name) {
      const r = rows(sandbox.BayanSQLite.db,
        `SELECT COALESCE(SUM(CASE
           WHEN type LIKE '%مرتجع بيع%' THEN -(total - COALESCE(paidAmount,0))
           WHEN type LIKE '%بيع%' THEN (total - COALESCE(paidAmount,0))
           WHEN type LIKE '%قبض%' THEN -total
           WHEN type LIKE '%صرف%' THEN total ELSE 0 END),0) AS bal
         FROM transactions WHERE partner = ? AND (status IS NULL OR status != 'void');`, [name]);
      return Math.round((Number(r[0].bal) || 0) * 100) / 100;
    },
    _reconstructRow(row) {
      let extra = {};
      if (row.raw_json) { try { extra = JSON.parse(row.raw_json); } catch (e) {} }
      const out = { ...extra, ...row }; delete out.raw_json; return out;
    },
    getTableChunk(table, limit, offset) {
      try {
        return rows(sandbox.BayanSQLite.db, `SELECT * FROM ${table} LIMIT ? OFFSET ?;`, [limit, offset])
          .map(r => sandbox.BayanSQLite._reconstructRow(r));
      } catch (e) { return []; }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8'), sandbox);
  sandbox.window.BayanEmployeeAttendancePrompt._test.context();
  return { SQL, db, sandbox, api: sandbox.window.BayanEmployeeAttendancePrompt._test };
}

function addEmployee(db, id, name, salary, extra = {}) {
  db.run(`INSERT INTO employees (id,name,monthly_salary,shift_start,work_hours,late_grace_minutes,
    weekly_off_day,commission_pct,is_active,created_at,linked_account_name)
    VALUES (?,?,?,?,?,?,?,?,?,?,?);`,
    [id, name, salary, extra.shift || '09:00', 8, extra.grace ?? 10,
     extra.weeklyOff ?? 5, extra.commission || 0, 1, extra.created || '2026-11-01T08:00:00.000Z',
     extra.account || null]);
  return rows(db, 'SELECT * FROM employees WHERE id=?;', [id])[0];
}

test('أيام فاتت دفعة واحدة: إجازة أسبوعية تتخطى والتقرير يحسب الساعات', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmployee(db, 1, 'شيماء', 4000, { created: '2026-12-01T08:00:00.000Z' });
  // 2026-12-01 الثلاثاء إلى 2026-12-07 الاثنين، والجمعة 04 إجازة أسبوعية
  const plan = api.bulkAttendancePlan(emp, '2026-12-01', '2026-12-07', {});
  assert.equal(plan.totalDays, 7);
  assert.equal(plan.weeklySkipped, 1);
  assert.equal(plan.willSave, 6);
  const saved = api.saveBulkAttendance(emp, '2026-12-01', '2026-12-07', '09:00', '17:00', {});
  assert.equal(saved.willSave, 6);
  assert.equal(rows(db, 'SELECT * FROM employee_attendance WHERE employee_id=1;').length, 6);
  assert.equal(rows(db, "SELECT * FROM employee_attendance WHERE work_date='2026-12-04';").length, 0);
  const rep = api.periodReport(emp, { from: '2026-12-01', to: '2026-12-07', preset: 'custom', label: 'فترة' });
  assert.equal(rep.presentDays, 6);
  assert.equal(rep.weeklyOffDays, 1);
  assert.equal(rep.workedMinutes, 6 * 8 * 60);
  assert.equal(rep.lateTotal, 0);
});

test('أيام مسجلة قبل كده: الافتراضي تخطي والاستبدال باختيار صريح', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmployee(db, 1, 'شيماء', 4000, { created: '2026-12-01T08:00:00.000Z' });
  api.saveAttendance(emp, '2026-12-02', '10:00', '16:00', 'present', 'يدوي');
  let plan = api.bulkAttendancePlan(emp, '2026-12-01', '2026-12-03', {});
  assert.equal(plan.existingSkipped, 1);
  assert.equal(plan.willSave, 2);
  api.saveBulkAttendance(emp, '2026-12-01', '2026-12-03', '09:00', '17:00', {});
  let day = rows(db, "SELECT * FROM employee_attendance WHERE work_date='2026-12-02';");
  assert.equal(day.length, 1);
  assert.equal(day[0].check_in, '10:00', 'اليوم المسجل ما اتكتبش فوقه');
  plan = api.bulkAttendancePlan(emp, '2026-12-01', '2026-12-03', { replaceExisting: true });
  assert.equal(plan.replaceDays.length, 3);
  api.saveBulkAttendance(emp, '2026-12-01', '2026-12-03', '09:00', '17:00', { replaceExisting: true });
  day = rows(db, "SELECT * FROM employee_attendance WHERE work_date='2026-12-02';");
  assert.equal(day.length, 1, 'الاستبدال من غير تكرار');
  assert.equal(day[0].check_in, '09:00');
  assert.equal(rows(db, 'SELECT * FROM employee_attendance WHERE employee_id=1;').length, 3);
});

test('تسجيل الإجازة الأسبوعية برضه وفترة غلط', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmployee(db, 1, 'شيماء', 4000, { created: '2026-12-01T08:00:00.000Z' });
  const saved = api.saveBulkAttendance(emp, '2026-12-04', '2026-12-04', '09:00', '17:00',
    { includeWeeklyOff: true });
  assert.equal(saved.willSave, 1);
  assert.equal(rows(db, 'SELECT * FROM employee_attendance WHERE employee_id=1;').length, 1);
  assert.equal(api.bulkAttendancePlan(emp, '2026-12-07', '2026-12-01', {}), null);
});

test('تسجيل يوم واحد بمواعيده وتعديله لوحده من غير ما يأثر على باقي الأيام', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmployee(db, 1, 'شيماء', 4000, { created: '2026-12-01T08:00:00.000Z' });
  api.saveBulkAttendance(emp, '2026-12-01', '2026-12-03', '09:00', '17:00', {});
  // يوم واحد بمواعيد مختلفة عن الفترة
  const day = rows(db, "SELECT * FROM employee_attendance WHERE work_date='2026-12-02';")[0];
  assert.equal(api.saveAttendance(emp, '2026-12-02', '10:30', '18:15', 'present', 'تعديل المدير', day.id), true);
  const edited = rows(db, "SELECT * FROM employee_attendance WHERE work_date='2026-12-02';");
  assert.equal(edited.length, 1);
  assert.equal(edited[0].check_in, '10:30');
  assert.equal(edited[0].check_out, '18:15');
  const others = rows(db, "SELECT * FROM employee_attendance WHERE work_date <> '2026-12-02' ORDER BY work_date;");
  assert.deepEqual(others.map(r => r.check_in + '-' + r.check_out), ['09:00-17:00', '09:00-17:00']);
  const rep = api.periodReport(emp, { from: '2026-12-01', to: '2026-12-03', preset: 'custom', label: 'فترة' });
  assert.equal(rep.presentDays, 3);
  assert.equal(rep.workedMinutes, 480 + 465 + 480);
});

test('الحفظ في قاعدة البيانات: يفضل بعد قفل وفتح، وداخل النسخة الاحتياطية والاستعادة', async () => {
  const { SQL, db, sandbox, api } = await makeSandbox();
  const emp = addEmployee(db, 1, 'شيماء', 4000, { created: '2026-12-01T08:00:00.000Z' });
  api.saveBulkAttendance(emp, '2026-12-01', '2026-12-03', '09:00', '17:00', {});
  api.saveAttendance(emp, '2026-12-05', '08:45', '16:30', 'present', 'تعديل المدير');
  assert.equal(sandbox.BayanSQLite._isDirty, true, 'اتعلم للحفظ الفوري في قاعدة المتصفح');

  // قفل وفتح: تصدير بايتات SQLite وفتحها في قاعدة جديدة
  const reopened = new SQL.Database(db.export());
  const kept = rows(reopened, 'SELECT work_date,check_in,check_out FROM employee_attendance ORDER BY work_date;');
  assert.equal(kept.length, 4);
  assert.deepEqual(kept.map(r => r.work_date), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-05']);
  assert.equal(kept[3].check_in, '08:45');

  // النسخة الاحتياطية والاستعادة بنفس محرك البرنامج
  vm.runInContext(fs.readFileSync(path.join(root, 'js/app_backup.js'), 'utf8'), sandbox);
  const payload = await sandbox.window.compileBayanBackupPayload();
  assert.equal(payload.employeeAttendance.length, 4);
  const restoredDb = new SQL.Database();
  sandbox.BayanSQLite.db = restoredDb;
  assert.equal(sandbox._restoreEmployeeTables(payload), true);
  const restored = rows(restoredDb, 'SELECT work_date,check_in,check_out FROM employee_attendance ORDER BY work_date;');
  assert.equal(restored.length, 4);
  assert.equal(restored[0].check_in, '09:00');
  assert.equal(restored[3].check_out, '16:30');
});

test('علامة ؟ جنب مربعي الفترة وشرحها المبسط في نافذة التطبيق', () => {
  const fs = require('fs'); const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'employee_card.js'), 'utf8');
  assert.match(src, /empCardBulkHelp\('off'/);
  assert.match(src, /empCardBulkHelp\('replace'/);
  assert.match(src, /class="emp-help-btn"[^>]*>؟<\/button>/);
  assert.match(src, /الأيام المسجلة قبل كده في الفترة دي هتتكتب فوقها بالمواعيد الجديدة/);
  assert.match(src, /يوم الإجازة هيتخطى ومش هيتسجل/);
  assert.match(src, /ev\.preventDefault\(\); ev\.stopPropagation\(\);/);
  assert.match(src, /empBulkHelpOverlay/);
});
