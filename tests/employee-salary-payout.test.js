// صرف المرتب وخصم المشتريات من كارت الموظف.
// تشغيل: node --test tests/employee-salary-payout.test.js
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
function leaveAllDecember(db, empId) {
  for (let d = 1; d <= 31; d++) {
    db.run("INSERT INTO employee_attendance (employee_id,work_date,status) VALUES (?,?, 'leave');",
      [empId, '2026-12-' + String(d).padStart(2, '0')]);
  }
}

test('اشترت 500 دفعت 100: خصم جزئي وكامل وتعديل وحذف من غير ازدواج', async () => {
  const { db, sandbox, api } = await makeSandbox();
  db.run("INSERT INTO accounts (id,name,type) VALUES (1,'ولاء','عميل');");
  const emp = addEmployee(db, 1, 'ولاء', 4000, { account: 'ولاء' });
  leaveAllDecember(db, 1);
  // بيعة آجل واحدة 500 دفعت 100 عند البيع، الباقي 400 على الحساب
  db.run(`INSERT INTO transactions (id,invoiceId,dateISO,type,partner,total,paidAmount,remaining,method,status)
    VALUES ('S1','101','2026-12-05','بيع 📤','ولاء',500,100,400,'آجل','');`);
  assert.equal(sandbox.BayanSQLite.getAccountBalanceDirect('ولاء'), 400);

  // سلفة 500 ومكافأة 200، وكل واحدة سند صرف وقتها
  api.saveAdjustmentRecord(1, null, { type: 'advance', date: '2026-12-10', amount: 500, note: 'سلفة' });
  api.saveAdjustmentRecord(1, null, { type: 'bonus', date: '2026-12-12', amount: 200, note: 'مكافأة' });

  // الصافي المستحق 4000+200-500=3700، والمكافأة اتصرفت فالكاش قبل الخصم 3500
  let calc = api.salaryPayoutCalc(emp, '2026-12');
  assert.equal(calc.pay.totalDue, 3700);
  assert.equal(calc.paidBonuses, 200);
  assert.equal(calc.cashEntitlement, 3500);
  assert.equal(calc.debt, 400);
  assert.equal(calc.deduction, 400, 'الافتراضي الأقل من الدين والمستحق');
  assert.equal(calc.cashPaid, 3100);

  // خصم جزئي 150: الكاش 3350 والباقي عليها 250
  let payout = api.saveSalaryPayoutRecord(1, '2026-12', { payDate: '2026-12-31', deduction: 150 });
  assert.equal(payout.cash_paid, 3350);
  assert.equal(payout.purchases_deduction, 150);
  assert.equal(sandbox.BayanSQLite.getAccountBalanceDirect('ولاء'), 250);
  let txs = rows(db, "SELECT * FROM transactions WHERE json_extract(raw_json,'$.employeePayoutKey') IS NOT NULL ORDER BY type;");
  assert.equal(txs.length, 2);
  const receipt = txs.find(t => t.type.includes('قبض'));
  const cash = txs.find(t => t.type.includes('صرف'));
  assert.equal(receipt.total, 150);
  assert.equal(receipt.paidAmount, 0, 'تسوية حساب بمدفوع نقدي صفر، ما تزوّدش الدرج');
  assert.match(receipt.method, /خصم من المرتب/);
  assert.equal(cash.total, 3350);
  assert.equal(cash.partner, 'موظف: ولاء');

  // نفس الفترة ما تتصرفش مرتين
  assert.throws(() => api.saveSalaryPayoutRecord(1, '2026-12', { payDate: '2026-12-31' }),
    /اتسجل صرفه قبل كده/);

  // تعديل الخصم لكامل الدين 400: نفس السندين، الكاش 3100 والحساب صفر
  const cashInv = payout.cash_voucher_invoice_id, recInv = payout.receipt_voucher_invoice_id;
  payout = api.updateSalaryPayoutRecord(1, payout.id, { payDate: '2026-12-31', deduction: 9999 });
  assert.equal(payout.purchases_deduction, 400, 'الخصم يقف عند الدين');
  assert.equal(payout.cash_paid, 3100);
  assert.equal(payout.cash_voucher_invoice_id, cashInv);
  assert.equal(payout.receipt_voucher_invoice_id, recInv);
  assert.equal(sandbox.BayanSQLite.getAccountBalanceDirect('ولاء'), 0);
  txs = rows(db, "SELECT * FROM transactions WHERE json_extract(raw_json,'$.employeePayoutKey') IS NOT NULL;");
  assert.equal(txs.length, 2, 'التعديل حدّث نفس السندين من غير تكرار');

  // من غير ازدواج: كل صرف الخزنة = سلفة 500 + مكافأة 200 + كاش مرتب 3100 = 3800
  // = مرتب 4000 + مكافأة 200 - خصم مشتريات 400
  const disbursed = rows(db,
    "SELECT COALESCE(SUM(total),0) AS s FROM transactions WHERE type LIKE 'صرف%';")[0].s;
  assert.equal(disbursed, 3800);

  // الورقة المطبوعة فيها كل البنود وصافي الكاش
  const pay = api.payrollPeriod(emp, '2026-12', false);
  const slip = api.buildEmployeeSlipHtml(emp, pay.period, pay);
  assert.match(slip, /مشتريات آجل في الفترة/);
  assert.match(slip, /خصم المشتريات من المرتب/);
  assert.match(slip, /صافي الكاش اللي اتقبض/);
  assert.match(slip, /٣٬١٠٠|3,100|3100/);

  // حذف تسجيل الصرف يرجّع الحساب والخزنة زي ما كانوا
  assert.equal(api.deleteSalaryPayoutRecord(1, payout.id), true);
  assert.equal(sandbox.BayanSQLite.getAccountBalanceDirect('ولاء'), 400);
  assert.equal(rows(db,
    "SELECT COUNT(*) AS c FROM transactions WHERE json_extract(raw_json,'$.employeePayoutKey') IS NOT NULL;")[0].c, 0);
  assert.equal(api.getSalaryPayout(1, pay.period), null);

  // وبعد الحذف يقدر يصرف من جديد بالافتراضي الكامل
  payout = api.saveSalaryPayoutRecord(1, '2026-12', { payDate: '2026-12-31' });
  assert.equal(payout.purchases_deduction, 400);
  assert.equal(payout.cash_paid, 3100);
  assert.equal(sandbox.BayanSQLite.getAccountBalanceDirect('ولاء'), 0);

  // النسخ الاحتياطي يحمل تسجيل الصرف والاستعادة ترجّعه بمفاتيحه
  vm.runInContext(fs.readFileSync(path.join(root, 'js/app_backup.js'), 'utf8'), sandbox);
  const payload = await sandbox.window.compileBayanBackupPayload();
  assert.equal(payload.employeeSalaryPayouts.length, 1);
  assert.equal(payload.employeeSalaryPayouts[0].purchases_deduction, 400);
  const restored = new (await initSqlJs({ locateFile: f => path.join(root, 'lib', f) })).Database();
  sandbox.BayanSQLite.db = restored;
  assert.equal(sandbox._restoreEmployeeTables(payload), true);
  const restoredPayout = rows(restored, 'SELECT * FROM employee_salary_payouts;')[0];
  assert.equal(restoredPayout.cash_paid, 3100);
  assert.equal(restoredPayout.receipt_voucher_key, payout.receipt_voucher_key);
});

test('إجازة وغياب وتأخير وإجمالي ساعات ودقائق بالظبط', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmployee(db, 1, 'سارة', 3000,
    { weeklyOff: -1, created: '2026-12-01T08:00:00.000Z' });
  // 1/12 فترتين: 09:40-13:10 و14:00-17:25 = 415 دقيقة، تأخير 30 بعد السماح
  db.run(`INSERT INTO employee_attendance (employee_id,work_date,check_in,check_out,status)
    VALUES (1,'2026-12-01','09:40','13:10','present'),
           (1,'2026-12-01','14:00','17:25','present'),
           (1,'2026-12-02',NULL,NULL,'leave'),
           (1,'2026-12-03',NULL,NULL,'absent'),
           (1,'2026-12-04','09:00','17:00','present');`);
  const period = { preset: 'custom', from: '2026-12-01', to: '2026-12-04', label: 'أربع أيام' };
  const pay = api.payrollPeriod(emp, period, false);
  assert.equal(pay.rep.leaveDays, 1);
  assert.equal(pay.rep.absentDays, 1);
  assert.equal(pay.rep.lateTotal, 30);
  assert.equal(pay.rep.workedMinutes, 895, '14 ساعة و55 دقيقة');
  assert.equal(pay.rep.absentDeduction, 100);
  assert.equal(Math.round(pay.rep.lateDeduction * 100) / 100, 6.25);
  assert.equal(Math.round(pay.rep.approvedTotal * 100) / 100, 293.75);
  const slip = api.buildEmployeeSlipHtml(emp, pay.period, pay);
  assert.match(slip, /14 ساعة و55 دقيقة/);
  assert.match(slip, /30 دقيقة/);
});

test('خصومات أكبر من المستحق: كاش صفر وعليه للترحيل والدين يفضل', async () => {
  const { db, sandbox, api } = await makeSandbox();
  db.run("INSERT INTO accounts (id,name,type) VALUES (1,'منى','عميل');");
  const emp = addEmployee(db, 1, 'منى', 1000, { account: 'منى' });
  leaveAllDecember(db, 1);
  db.run(`INSERT INTO transactions (id,invoiceId,dateISO,type,partner,total,paidAmount,remaining,method,status)
    VALUES ('S1','101','2026-12-05','بيع 📤','منى',300,0,300,'آجل','');`);
  api.saveAdjustmentRecord(1, null, { type: 'advance', date: '2026-12-10', amount: 1500, note: 'سلفة كبيرة' });
  const calc = api.salaryPayoutCalc(emp, '2026-12');
  assert.equal(calc.pay.totalDue, 0);
  assert.equal(calc.pay.amountOwed, 500);
  assert.equal(calc.cap, 0, 'مفيش مستحق يتخصم منه');
  assert.equal(calc.cashPaid, 0);
  const payout = api.saveSalaryPayoutRecord(1, '2026-12', { payDate: '2026-12-31', deduction: 300 });
  assert.equal(payout.purchases_deduction, 0);
  assert.equal(payout.cash_paid, 0);
  assert.equal(payout.amount_owed, 500);
  assert.equal(sandbox.BayanSQLite.getAccountBalanceDirect('منى'), 300, 'الدين يفضل عليها');
  assert.equal(rows(db,
    "SELECT COUNT(*) AS c FROM transactions WHERE json_extract(raw_json,'$.employeePayoutKey') IS NOT NULL;")[0].c, 0,
    'مفيش سندات بمبلغ صفر');
});

test('تصميم كارت الموظف: فورم شبكي منتظم وكلام قليل', () => {
  const card = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(card, /emp-fields emp-fields-4/);
  assert.match(card, /emp-fields emp-fields-3/);
  assert.match(card, /\.emp-form input,\.emp-form select\{width:100%;height:48px/);
  assert.match(card, /\.emp-totals\{grid-template-columns:repeat\(4/);
  assert.match(card, /سماح تأخير \(دقيقة\)<\/span><input id="empFGrace"/);
  assert.ok(!card.includes('الموظف الجديد 10 دقائق من غير خصم'), 'التلميح الطويل المزاحم اتشال');
});

test('قسم التسوية: الأزرار فوق وشريط التمرير الأفقي آخر حاجة تحتها', () => {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const adj = fs.readFileSync(path.join(root, 'js/inv_adjustments.js'), 'utf8');
  assert.match(index, /#adjustment-section \.adj-hscroll \{[^}]*order: 3/);
  assert.match(index, /#adjustment-section \.table-container \{[^}]*overflow-x: hidden/);
  assert.match(adj, /initAdjBottomHScroll/);
  assert.match(adj, /bar\.scrollLeft = tableBox\.scrollLeft/);
  assert.match(adj, /tableBox\.scrollLeft = bar\.scrollLeft/);
});

test('طريقة خصم المرتب غير نقدية في اليومية فلا تزوّد الدرج', () => {
  const utils = fs.readFileSync(path.join(root, 'js/utils_helpers.js'), 'utf8');
  const reports = fs.readFileSync(path.join(root, 'js/acc_reports.js'), 'utf8');
  assert.match(utils, /isNonCashPaymentMethod[\s\S]{0,400}خصم من المرتب/);
  assert.match(reports, /خصم من المرتب/);
});

test('بند شراء يدوي: مربوطة بحساب ومن غير ربط ومن غير ازدواج', async () => {
  const { db, sandbox, api } = await makeSandbox();
  db.run("INSERT INTO accounts (id,name,type) VALUES (1,'شيماء','عميل');");
  const emp = addEmployee(db, 1, 'شيماء', 4000, { account: 'شيماء' });
  leaveAllDecember(db, 1);
  db.run(`INSERT INTO transactions (id,invoiceId,dateISO,type,partner,total,paidAmount,remaining,method,status)
    VALUES ('S1','101','2026-12-05','بيع 📤','شيماء',500,100,400,'آجل','');`);

  // بند واحد 250: خصم الحساب الافتراضي 400، الكاش 4000-400-250=3350، والحساب صفر
  let calc = api.salaryPayoutCalc(emp, '2026-12', null, [{ amount: 250, note: 'فستان' }]);
  assert.equal(calc.manualTotal, 250);
  assert.equal(calc.deduction, 400);
  assert.equal(calc.cashPaid, 3350);
  let payout = api.saveSalaryPayoutRecord(1, '2026-12', {
    payDate: '2026-12-31', manualItems: [{ amount: 250, note: 'فستان' }]
  });
  assert.equal(payout.cash_paid, 3350);
  assert.equal(payout.manual_purchase_total, 250);
  assert.equal(JSON.stringify(api.payoutManualItems(payout)), JSON.stringify([{ amount: 250, note: 'فستان', date: null }]));
  assert.equal(sandbox.BayanSQLite.getAccountBalanceDirect('شيماء'), 0,
    'البند اليدوي ما لمسش حساب المشتريات');

  // تعديل لبندين 250+150: الكاش 3200 والحساب يفضل صفر من غير سند جديد للبنود
  payout = api.updateSalaryPayoutRecord(1, payout.id, {
    payDate: '2026-12-31',
    manualItems: [{ amount: 250, note: 'فستان' }, { amount: 150, note: 'غلطة كاشير' }]
  });
  assert.equal(payout.manual_purchase_total, 400);
  assert.equal(payout.cash_paid, 3200);
  assert.equal(sandbox.BayanSQLite.getAccountBalanceDirect('شيماء'), 0);
  assert.equal(rows(db,
    "SELECT COUNT(*) AS c FROM transactions WHERE json_extract(raw_json,'$.employeePayoutKey') IS NOT NULL;")[0].c, 2,
    'سندا الصرف والتسوية بس، البنود اليدوية من غير سندات حساب');

  const pay = api.payrollPeriod(emp, '2026-12', false);
  const slip = api.buildEmployeeSlipHtml(emp, pay.period, pay);
  assert.match(slip, /بند شراء — فستان/);
  assert.match(slip, /بند شراء — غلطة كاشير/);
  assert.match(slip, /مجموع بنود الشراء اليدوية/);

  // قفل وفتح قاعدة البيانات: البنود موجودة
  const exported = db.export();
  const SQL2 = await initSqlJs({ locateFile: f => path.join(root, 'lib', f) });
  const reopened = new SQL2.Database(exported);
  const reopenedPayout = rows(reopened, 'SELECT * FROM employee_salary_payouts;')[0];
  assert.equal(reopenedPayout.manual_purchase_total, 400);
  assert.match(reopenedPayout.manual_purchase_items, /غلطة كاشير/);

  // نسخ احتياطي واستعادة في قاعدة جديدة
  vm.runInContext(fs.readFileSync(path.join(root, 'js/app_backup.js'), 'utf8'), sandbox);
  const payload = await sandbox.window.compileBayanBackupPayload();
  assert.equal(payload.employeeSalaryPayouts[0].manual_purchase_total, 400);
  const restored = new SQL2.Database();
  sandbox.BayanSQLite.db = restored;
  assert.equal(sandbox._restoreEmployeeTables(payload), true);
  const restoredPayout = rows(restored, 'SELECT * FROM employee_salary_payouts;')[0];
  assert.equal(restoredPayout.manual_purchase_total, 400);
  assert.match(restoredPayout.manual_purchase_items, /فستان/);
  sandbox.BayanSQLite.db = db;

  // حذف الصرف يرجّع الحساب والخزنة، والبنود تروح مع التسجيل
  assert.equal(api.deleteSalaryPayoutRecord(1, payout.id), true);
  assert.equal(sandbox.BayanSQLite.getAccountBalanceDirect('شيماء'), 400);
  assert.equal(rows(db, 'SELECT COUNT(*) AS c FROM employee_salary_payouts;')[0].c, 0);

  // من غير ربط بحساب: بند 300 يتخصم من مرتب 2000 والكاش 1700
  const emp2 = addEmployee(db, 2, 'نور', 2000);
  leaveAllDecember(db, 2);
  const payout2 = api.saveSalaryPayoutRecord(2, '2026-12', {
    payDate: '2026-12-31', manualItems: [{ amount: 300, note: 'حاجة من المحل' }]
  });
  assert.equal(payout2.purchases_deduction, 0);
  assert.equal(payout2.cash_paid, 1700);
  assert.equal(emp2.linked_account_name, null);
});

test('بنود شراء أكبر من المستحق: كاش صفر والزيادة عليه للترحيل', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmployee(db, 1, 'هدى', 1000);
  leaveAllDecember(db, 1);
  const calc = api.salaryPayoutCalc(emp, '2026-12', null,
    [{ amount: 800, note: 'بند أول' }, { amount: 500, note: 'بند تاني' }]);
  assert.equal(calc.manualTotal, 1300);
  assert.equal(calc.cashPaid, 0);
  assert.equal(calc.amountOwed, 300);
  let payout = api.saveSalaryPayoutRecord(1, '2026-12', {
    payDate: '2026-12-31',
    manualItems: [{ amount: 800, note: 'بند أول' }, { amount: 500, note: 'بند تاني' }]
  });
  assert.equal(payout.cash_paid, 0);
  assert.equal(payout.amount_owed, 300);
  // تعديل البنود لـ900: الكاش 100 ومفيش ترحيل
  payout = api.updateSalaryPayoutRecord(1, payout.id, {
    payDate: '2026-12-31', manualItems: [{ amount: 900, note: 'بعد التصحيح' }]
  });
  assert.equal(payout.cash_paid, 100);
  assert.equal(payout.amount_owed, 0);
});

test('مثال عمرو: مرتب 10000 وبند شراء 2000 وتأخير 1000 = صرف 7000 في الحركة اليومية والشهر الجديد صفر', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmployee(db, 1, 'شيماء', 10000, { weeklyOff: -1, created: '2026-12-01T08:00:00.000Z' });
  leaveAllDecember(db, 1);
  // 3 أيام تأخير كبير: خصم كل يوم يقف عند قيمة اليوم 333.33، المجموع 1000 بالظبط
  for (const d of ['2026-12-01', '2026-12-02', '2026-12-03']) {
    db.run("DELETE FROM employee_attendance WHERE employee_id=1 AND work_date=?;", [d]);
    db.run(`INSERT INTO employee_attendance (employee_id,work_date,check_in,check_out,status)
      VALUES (1,?,'23:00','23:30','present');`, [d]);
  }
  let calc = api.salaryPayoutCalc(emp, '2026-12', 0, [{ amount: 2000, note: 'بند شراء' }]);
  assert.equal(Math.round(calc.pay.rep.lateDeduction), 1000);
  assert.equal(calc.pay.totalDue, 9000);
  assert.equal(calc.manualTotal, 2000);
  assert.equal(calc.cashPaid, 7000);

  let payout = api.saveSalaryPayoutRecord(1, '2026-12',
    { payDate: '2026-12-31', deduction: 0, manualItems: [{ amount: 2000, note: 'بند شراء' }] });
  assert.equal(payout.cash_paid, 7000);
  // سند صرف واحد 7000 بتاريخ الصرف، وهو اللي بيقراه تقرير الحركة اليومية والخزنة
  let daily = rows(db, `SELECT * FROM transactions WHERE dateISO='2026-12-31' AND type LIKE 'صرف%';`);
  assert.equal(daily.length, 1);
  assert.equal(daily[0].total, 7000);
  assert.equal(daily[0].paidAmount, 7000);
  assert.match(JSON.parse(daily[0].raw_json).product, /صرف مرتب موظف — شيماء/);
  // نفس الفترة ما تتصرفش تاني
  assert.throws(() => api.saveSalaryPayoutRecord(1, '2026-12', { payDate: '2026-12-31' }),
    /اتسجل صرفه قبل كده/);

  // الشهر الجديد يبدأ من صفر: لا حضور ولا تأخير ولا غياب ولا سلف ولا بنود ولا صرف
  const jan = api.payrollPeriod(emp, '2027-01', false);
  assert.equal(jan.rep.presentDays, 0);
  assert.equal(jan.rep.absentDays, 0);
  assert.equal(jan.rep.lateTotal, 0);
  assert.equal(jan.adj.advances, 0);
  assert.equal(api.getSalaryPayout(1, jan.period), null);
  assert.equal(api.salaryPayoutCalc(emp, '2027-01').manualTotal, 0);

  // تعديل البند لـ1500: نفس السند يبقى 7500 من غير سند تاني
  payout = api.updateSalaryPayoutRecord(1, payout.id,
    { payDate: '2026-12-31', deduction: 0, manualItems: [{ amount: 1500, note: 'بند شراء' }] });
  assert.equal(payout.cash_paid, 7500);
  daily = rows(db, `SELECT * FROM transactions WHERE dateISO='2026-12-31' AND type LIKE 'صرف%';`);
  assert.equal(daily.length, 1);
  assert.equal(daily[0].total, 7500);

  // حذف الصرف يرجّع الحركة اليومية والخزنة زي ما كانوا
  assert.equal(api.deleteSalaryPayoutRecord(1, payout.id), true);
  assert.equal(rows(db, `SELECT COUNT(*) AS c FROM transactions WHERE type LIKE 'صرف%';`)[0].c, 0);
  assert.equal(api.getSalaryPayout(1, calc.period), null);
});

test('بنود الشراء مربع مستقل بسهم ومجموع في العنوان، منفصل عن صرف المرتب', () => {
  const src = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  const manualAt = src.indexOf('emp-section emp-manual-section');
  const payoutAt = src.indexOf('💵 صرف المرتب وخصم المشتريات');
  assert.ok(manualAt > -1 && payoutAt > manualAt, 'مربع بنود الشراء قبل ومنفصل عن مربع صرف المرتب');
  // مقفول افتراضياً من غير بنود ومفتوح لو فيه بنود، والمجموع باين في العنوان
  assert.match(src, /emp-manual-section\$\{manualItems\.length \? ' open' : ''\}/);
  assert.match(src, /id="empManualHeaderTotal">\$\{manualTotal > 0 \? 'المجموع '/);
  assert.match(src, /emp-manual-arrow">▼</);
  assert.match(src, /window\.empCardManualPurchaseToggle = function/);
  assert.match(src, /aria-expanded/);
  // المجموع في العنوان يتحدث مع الكتابة، وإضافة بند تفتح المربع
  assert.match(src, /getElementById\('empManualHeaderTotal'\)/);
  assert.match(src, /empCardManualPurchaseToggle\(true\)/);
  // صفوف البنود بره فورم الصرف لكن الحفظ بيجمعها من الصفحة زي ما هو
  assert.equal((src.match(/id="empManualPurchaseRows"/g) || []).length, 1);
  assert.match(src, /collectManualPurchaseItems\(\)/);
});

test('حفظ وتعديل وحذف بند الشراء في قاعدة البيانات: قفل وفتح ونسخة احتياطية واستعادة', async () => {
  const { SQL, db, sandbox, api } = await makeSandbox();
  const emp = addEmployee(db, 1, 'شيماء', 10000);
  leaveAllDecember(db, 1);
  const period = api.payrollPeriod(emp, '2026-12', false).period;

  // حفظ بندين قبل صرف المرتب
  api.saveManualPurchaseDrafts(1, period, [
    { amount: 2000, note: 'فستان' }, { amount: 300, note: 'شنطة' }]);
  assert.equal(JSON.stringify(api.listManualPurchaseDrafts(1, period).map(i => i.amount)), '[2000,300]');
  // تعديل الأول وحذف التاني
  api.saveManualPurchaseDrafts(1, period, [{ amount: 1500, note: 'فستان' }]);
  assert.equal(JSON.stringify(api.listManualPurchaseDrafts(1, period).map(i => ({ amount: i.amount, note: i.note }))), JSON.stringify([{ amount: 1500, note: 'فستان' }]));
  assert.equal(api.salaryPayoutCalc(emp, '2026-12', 0, api.listManualPurchaseDrafts(1, period)).cashPaid, 8500);

  // قفل وفتح فعلي: تصدير قاعدة البيانات وفتحها من جديد
  const reopened = new SQL.Database(db.export());
  assert.deepEqual(
    rows(reopened, 'SELECT amount,note FROM employee_manual_purchases;'),
    [{ amount: 1500, note: 'فستان' }]);

  // نسخة احتياطية واستعادة في قاعدة جديدة
  const payload = { employeeManualPurchases: rows(db, 'SELECT * FROM employee_manual_purchases;') };
  vm.runInContext(fs.readFileSync(path.join(root, 'js/app_backup.js'), 'utf8'), sandbox);
  const restored = new SQL.Database();
  sandbox.BayanSQLite.db = restored;
  assert.equal(sandbox._restoreEmployeeTables(payload), true);
  assert.deepEqual(
    rows(restored, 'SELECT amount,note FROM employee_manual_purchases;'),
    [{ amount: 1500, note: 'فستان' }]);

  // أزرار تعديل وحفظ وحذف لكل بند في الواجهة
  const src = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(src, /emp-manual-edit[^>]*>✏️ تعديل</);
  assert.match(src, /emp-manual-save[^>]*>💾 حفظ</);
  assert.match(src, /window\.empCardManualPurchaseEdit = function/);
  assert.match(src, /window\.empCardManualPurchaseSave = function/);
  assert.match(src, /اتحفظ في قاعدة البيانات/);
});

test('حذف الموظف بتأكيد واضح من التطبيق بالاسم، والحذف ما يتمش إلا بالتأكيد', () => {
  const src = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(src, /empDeleteConfirmOverlay/);
  assert.match(src, /حذف الموظف «' \+ esc\(emp\.name\)/);
  assert.match(src, /هيشيل كارت/);
  assert.match(src, /أيوه احذف/);
  assert.match(src, /لا ارجع/);
  // زرار الحذف بيفتح التأكيد بس، والحذف الفعلي في دالة التأكيد لوحدها
  const openAt = src.indexOf('window.empCardDelete = function');
  const confirmAt = src.indexOf('window.empCardDeleteConfirm = function');
  assert.ok(openAt > -1 && confirmAt > openAt);
  assert.ok(!src.slice(openAt, confirmAt).includes("DELETE FROM employees"));
  assert.match(src.slice(confirmAt, confirmAt + 900), /DELETE FROM employees/);
  assert.match(src.slice(confirmAt, confirmAt + 900), /DELETE FROM employee_manual_purchases/);
});
