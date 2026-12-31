// قفل قسم كارت الموظف: سجل الشهور، توقيع الورقة، بحث مفهرس، مراجعة الورقة.
// تشغيل: node --test tests/employee-card-closeout.test.js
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
    weekly_off_day,commission_pct,is_active,created_at,linked_account_name,salesperson_name)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?);`,
    [id, name, salary, '09:00', 8, 10, extra.weeklyOff ?? -1, extra.commission || 0, 1,
     extra.created || '2026-11-01T08:00:00.000Z', extra.account || null, extra.sales || null]);
  return rows(db, 'SELECT * FROM employees WHERE id=?;', [id])[0];
}
function leaveMonth(db, empId, ym, days) {
  for (let d = 1; d <= days; d++) {
    db.run("INSERT INTO employee_attendance (employee_id,work_date,status) VALUES (?,?, 'leave');",
      [empId, ym + '-' + String(d).padStart(2, '0')]);
  }
}

test('سجل الشهور: فترات مصروفة الأحدث الأول والقديم محفوظ', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmployee(db, 1, 'شيماء', 4000);
  leaveMonth(db, 1, '2026-11', 30);
  leaveMonth(db, 1, '2026-12', 31);
  api.saveSalaryPayoutRecord(1, '2026-11', { payDate: '2026-11-30', manualItems: [{ amount: 500, note: 'فستان' }] });
  api.saveSalaryPayoutRecord(1, '2026-12', { payDate: '2026-12-31', manualItems: [{ amount: 250, note: 'شنطة' }] });
  const history = api.listSalaryPayouts(1);
  assert.equal(history.length, 2);
  assert.equal(history[0].period_from, '2026-12-01', 'الأحدث الأول');
  assert.equal(history[0].cash_paid, 3750);
  assert.equal(history[1].period_from, '2026-11-01');
  assert.equal(history[1].cash_paid, 3500);
  assert.equal(history[1].manual_purchase_total, 500, 'بيانات الشهر القديم زي ما هي');
  assert.equal(api.listSalaryPayouts(999).length, 0);
  const card = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(card, /سجل الشهور اللي فاتت/);
  assert.match(card, /empCardOpenPayoutPeriod/);
  assert.match(card, /empCardPrintPayoutPeriod/);
  assert.equal(emp.name, 'شيماء');
});

test('بحث مفهرس: أول حرف وجزء اسم ورقم وبائع وحساب ومن غير همزات', async () => {
  const { api } = await makeSandbox();
  const list = [
    { id: 101, name: 'شيماء أحمد', salesperson_name: 'شيما', linked_account_name: 'شيماء حساب' },
    { id: 102, name: 'إسلام علي', salesperson_name: 'اسلام البائع', linked_account_name: null },
    { id: 203, name: 'فاطمة الزهراء', salesperson_name: null, linked_account_name: 'فاطمه' },
    { id: 304, name: 'منى سامي', salesperson_name: 'مني', linked_account_name: null }
  ];
  const names = r => [...r].map(e => e.id).join(',');
  assert.equal(names(api.filterEmployeesByName(list, 'ش')), '101', 'أول حرف');
  assert.equal(names(api.filterEmployeesByName(list, 'يماء')), '101', 'جزء من الاسم');
  assert.equal(names(api.filterEmployeesByName(list, 'اسلام')), '102', 'من غير همزة');
  assert.equal(names(api.filterEmployeesByName(list, 'فاطمه')), '203', 'تاء مربوطة');
  assert.equal(names(api.filterEmployeesByName(list, 'مني')), '304', 'ألف مقصورة واسم بائع');
  assert.equal(names(api.filterEmployeesByName(list, '203')), '203', 'رقم الموظف');
  assert.equal(names(api.filterEmployeesByName(list, 'البائع')), '102', 'اسم البائع');
  assert.equal(names(api.filterEmployeesByName(list, 'حساب')), '101', 'الحساب المرتبط');
  assert.equal(names(api.filterEmployeesByName(list, 'شيماء أحمد')), '101', 'كلمتين');
  assert.equal(names(api.filterEmployeesByName(list, 'مش موجود')), '');
  assert.equal(api.filterEmployeesByName(list, '').length, 4, 'بحث فاضي يرجع الكل بنفس الترتيب');
  const stats = api.employeeSearchIndexStats();
  assert.equal(stats.employees, 4);
  assert.ok(stats.tokens >= 10 && stats.grams >= 10, 'الفهرس اتبنى');
  // تعديل اسم ثم إلغاء الفهرس: البحث يشوف الجديد
  list[0] = { ...list[0], name: 'نورهان أحمد', salesperson_name: 'نورهان', linked_account_name: null };
  api.invalidateEmployeeSearchIndex();
  assert.equal(names(api.filterEmployeesByName(list, 'نورهان')), '101');
  assert.equal(names(api.filterEmployeesByName(list, 'شيماء')), '');
});

test('أداء البحث المفهرس على 20,000 موظف تجريبي', async () => {
  const { api } = await makeSandbox();
  const first = ['شيماء', 'إسلام', 'فاطمة', 'منى', 'أحمد', 'سارة', 'محمود', 'نورهان', 'خالد', 'هدى'];
  const last = ['أحمد', 'علي', 'سامي', 'حسن', 'إبراهيم', 'محمد', 'يوسف', 'كريم', 'طارق', 'وليد'];
  const list = [];
  for (let i = 1; i <= 20000; i++) {
    list.push({
      id: i,
      name: first[i % 10] + ' ' + last[Math.floor(i / 10) % 10] + ' ' + i,
      salesperson_name: first[i % 10] + i,
      linked_account_name: i % 3 === 0 ? 'حساب ' + i : null
    });
  }
  list.push({ id: 99999, name: 'زهرة نادرة', salesperson_name: 'زهرة', linked_account_name: null });
  const t0 = performance.now();
  const firstHit = api.filterEmployeesByName(list, 'زهرة نادرة');
  const buildMs = performance.now() - t0;
  assert.equal([...firstHit].map(e => e.id).join(','), '99999');
  const t1 = performance.now();
  for (let i = 0; i < 20; i++) {
    assert.equal([...api.filterEmployeesByName(list, 'زهرة')].map(e => e.id).join(','), '99999');
    assert.ok(api.filterEmployeesByName(list, 'شيماء').length > 1000);
    assert.equal([...api.filterEmployeesByName(list, '99999')].map(e => e.id).join(','), '99999');
  }
  const searchMs = (performance.now() - t1) / 60;
  console.log('فهرس 20001 موظف: بناء+أول بحث ' + buildMs.toFixed(1) + 'ms، متوسط البحث ' + searchMs.toFixed(2) + 'ms');
  assert.ok(searchMs < 50, 'البحث المفهرس سريع: ' + searchMs.toFixed(2) + 'ms');
  assert.ok(buildMs < 3000, 'بناء الفهرس معقول: ' + buildMs.toFixed(1) + 'ms');
});

test('الورقة المطبوعة: كل البنود وخانة توقيع بالاسم والتاريخ والإقرار', async () => {
  const { db, api } = await makeSandbox();
  db.run("INSERT INTO accounts (id,name,type) VALUES (1,'شيماء','عميل');");
  const emp = addEmployee(db, 1, 'شيماء', 10000, { account: 'شيماء', commission: 0 });
  leaveMonth(db, 1, '2026-12', 31);
  db.run(`INSERT INTO transactions (id,invoiceId,dateISO,type,partner,total,paidAmount,remaining,method,status)
    VALUES ('S1','101','2026-12-05','بيع 📤','شيماء',500,100,400,'آجل','');`);
  api.saveAdjustmentRecord(1, null, { type: 'advance', date: '2026-12-10', amount: 500, note: 'سلفة' });
  api.saveAdjustmentRecord(1, null, { type: 'bonus', date: '2026-12-12', amount: 200, note: 'مكافأة' });
  api.saveSalaryPayoutRecord(1, '2026-12', { payDate: '2026-12-31', manualItems: [{ amount: 250, note: 'فستان' }] });
  const pay = api.payrollPeriod(emp, '2026-12', false);
  const slip = api.buildEmployeeSlipHtml(emp, pay.period, pay);
  for (const label of ['حاضر', 'غياب', 'إجازة', 'التأخير', 'ساعات الشغل', 'العمولة', 'المكافآت',
    'السلف', 'مشتريات آجل في الفترة', 'خصم المشتريات من المرتب', 'بند شراء — فستان',
    'مجموع بنود الشراء اليدوية', 'صافي الكاش اللي اتقبض']) {
    assert.ok(slip.includes(label), 'الورقة فيها: ' + label);
  }
  assert.match(slip, /أقر أنا <b>شيماء<\/b> إني استلمت صافي مرتبي/);
  assert.match(slip, /اسم الموظف: شيماء/);
  assert.match(slip, /التاريخ: 2026-12-31/);
  assert.match(slip, /التوقيع:/);
  assert.match(slip, /توقيع المدير:/);
  const card = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(card, /body\.dark-mode \.emp-search-bar/);
  assert.match(card, /emp-history-row/);
  assert.match(card, /@media\(max-width:600px\)\{\.sign-grid\{grid-template-columns:1fr\}\}/);
  // طباعة واضحة: خط وأرقام كبار ومقاس A4 من غير قص
  assert.match(card, /table\{width:100%;border-collapse:collapse;font-size:15\.5px/);
  assert.match(card, /\.slip-info \.v\{display:block;font-size:18px;font-weight:950/);
  assert.match(card, /\.slip-head h2\{font-size:29px/);
  assert.match(card, /@page\{size:\$\{landscape \? 'A4 landscape' : 'A4'\};margin:\$\{landscape \? '8mm' : '10mm'\}\}/);
  assert.match(card, /\.sign-line\{display:block;border-bottom:2px solid #334155;min-height:46px/);
});

test('مواعيد الحضور 12 ساعة: صباحاً ومساءً وظهراً ومنتصف الليل والحفظ زي ما هو', async () => {
  const { db, sandbox } = await makeSandbox();
  const api = sandbox.window.BayanEmployeeAttendancePrompt._test;
  assert.equal(api.fmtTime12('09:00'), '9:00 صباحاً');
  assert.equal(api.fmtTime12('17:00'), '5:00 مساءً');
  assert.equal(api.fmtTime12('12:00'), '12:00 ظهراً');
  assert.equal(api.fmtTime12('00:00'), '12:00 منتصف الليل');
  assert.equal(api.attendancePeriodsText([{ status: 'present', check_in: '09:00', check_out: '17:00' }]),
    '9:00 صباحاً ← 5:00 مساءً');
});
