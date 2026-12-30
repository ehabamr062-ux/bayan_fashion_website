// ربط كارت الموظف بحساب المشتريات في قسم الحسابات.
// تشغيل: node --test tests/employee-account-link.test.js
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

test('ربط حساب المشتريات: عمود فريد وحركات الفترة والرصيد والنسخ الاحتياطي', async () => {
  const SQL = await initSqlJs({ locateFile: f => path.join(root, 'lib', f) });
  const db = new SQL.Database();
  db.run(`CREATE TABLE transactions (id TEXT PRIMARY KEY, invoiceId TEXT, originalInvoiceId TEXT,
    dateISO TEXT, time TEXT, type TEXT, partner TEXT, partnerId INTEGER, total REAL DEFAULT 0,
    paidAmount REAL DEFAULT 0, remaining REAL DEFAULT 0, method TEXT, cashier TEXT, salesperson TEXT,
    warehouse TEXT, status TEXT, terminal TEXT, isInvoiceHead INTEGER, raw_json TEXT);`);
  db.run(`CREATE TABLE accounts (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, code TEXT,
    type TEXT, mobile TEXT, debit REAL DEFAULT 0, credit REAL DEFAULT 0, balance REAL DEFAULT 0,
    address TEXT, raw_json TEXT);`);
  db.run("INSERT INTO accounts (id,name,type) VALUES (1,'ولاء','عميل');");
  // بيعة آجل 500 دفعت 100، قبض 150، مرتجع آجل 50
  db.run(`INSERT INTO transactions (id,invoiceId,dateISO,type,partner,total,paidAmount,remaining,method,status)
    VALUES ('S1','101','2026-12-05','بيع 📤','ولاء',500,100,400,'آجل',''),
           ('R1','201','2026-12-10','قبض 📥','ولاء',150,150,0,'نقدية',''),
           ('RT1','301','2026-12-12','مرتجع بيع ↩️','ولاء',50,0,50,'آجل','');`);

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
  sandbox.BayanSQLite = {
    db, _isDirty: false, schedulePersist() {},
    // نفس معادلة محرك الحسابات: بيع آجل (الإجمالي-المدفوع) - قبض - مرتجع آجل
    getAccountBalanceDirect: () => 400 - 150 - 50,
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

  // إنشاء الجداول من مسار القسم نفسه
  sandbox.window.BayanEmployeeAttendancePrompt._test.context();
  const cols = rows(db, 'PRAGMA table_info(employees);').map(c => c.name);
  assert.ok(cols.includes('linked_account_name'), 'العمود الجديد موجود');
  assert.ok(cols.includes('linked_user_id'), 'ربط حساب الدخول زي ما هو');

  db.run(`INSERT INTO employees (id,name,monthly_salary,is_active,linked_account_name)
          VALUES (1,'ولاء',4000,1,'ولاء');`);
  // حساب واحد لموظف واحد: الفهرس الفريد يمنع التكرار
  assert.throws(() => db.run(
    "INSERT INTO employees (id,name,monthly_salary,is_active,linked_account_name) VALUES (2,'تانية',4000,1,'ولاء');"));

  const emp = rows(db, 'SELECT * FROM employees WHERE id=1;')[0];
  const acct = sandbox.window.BayanEmployeeAccountLink.accountPeriod(emp, '2026-12');
  assert.equal(acct.linked, true);
  assert.equal(acct.exists, true);
  assert.equal(acct.balance, 200);
  assert.equal(acct.purchases, 400);
  assert.equal(acct.payments, 150);
  assert.equal(acct.returns, 50);
  assert.equal(acct.list.length, 3);

  // النسخ الاحتياطي والاستعادة يحملوا الربط، والمكرر يفك ربطه
  vm.runInContext(fs.readFileSync(path.join(root, 'js/app_backup.js'), 'utf8'), sandbox);
  const payload = await sandbox.window.compileBayanBackupPayload();
  assert.equal(payload.employees.find(e => e.id === 1).linked_account_name, 'ولاء');
  const dup = JSON.parse(JSON.stringify(payload));
  dup.employees.push({ ...dup.employees[0], id: 9, name: 'مكررة' });
  const restored = new SQL.Database();
  sandbox.BayanSQLite.db = restored;
  assert.equal(sandbox._restoreEmployeeTables(dup), true);
  assert.equal(rows(restored, 'SELECT linked_account_name FROM employees WHERE id=1;')[0].linked_account_name, 'ولاء');
  assert.equal(rows(restored, 'SELECT linked_account_name FROM employees WHERE id=9;')[0].linked_account_name, null);
});
