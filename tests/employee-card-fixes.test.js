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

// إصلاحات كارت الموظف 2026-12-31: تأخير العميل، جمعة بميعاد خاص،
// حفظ يوم غياب، وتبسيط وش الكارت. لا متصفح: sql.js في الذاكرة فقط.
function addEmp(db, id, extra = {}) {
  db.run(`INSERT INTO employees (id,name,monthly_salary,shift_start,work_hours,late_grace_minutes,
    weekly_off_day,friday_shift_start,friday_shift_end,commission_pct,is_active,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?);`,
    [id, extra.name || 'ولاء', 4000, extra.shift || '11:00', 10, extra.grace ?? 10,
     extra.weeklyOff ?? 5, extra.fridayIn || null, extra.fridayOut || null, 0, 1,
     extra.created || '2026-11-01T08:00:00.000Z']);
  return rows(db, 'SELECT * FROM employees WHERE id=?;', [id])[0];
}
const money2 = v => Math.round(v * 100) / 100;

test('أرقام العميل: حضور 11 وسماح 10 وخروج 9 على مرتب 4000 وساعات 10', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmp(db, 1);
  assert.equal(api.scheduleLine(emp), 'الحضور 11:00 صباحاً • سماح 10 دقيقة • خروج 9:00 مساءً');
  const cases = [['11:28', 18, 4.00], ['11:31', 21, 4.67], ['11:51', 41, 9.11], ['11:10', 0, 0]];
  let totalLate = 0, totalDed = 0;
  cases.forEach(([inn, late, ded]) => {
    const c = api.lateCalc(emp, inn, '2026-12-28');
    assert.equal(c.late, late, inn);
    assert.equal(money2(c.deduction), ded, inn);
    totalLate += c.late; totalDed += c.deduction;
  });
  assert.equal(totalLate, 80);
  assert.equal(money2(totalDed), 17.78);
});

test('تغيير ميعاد الحضور من 11:31 لـ11 يعيد حساب التأخير والخصم المحفوظين', async () => {
  const { db, api } = await makeSandbox();
  let emp = addEmp(db, 1, { shift: '11:31' });
  api.saveAttendance(emp, '2026-12-28', '11:28', '20:16', 'present', null, null);
  api.saveAttendance(emp, '2026-12-29', '11:31', '21:04', 'present', null, null);
  api.saveAttendance(emp, '2026-12-30', '11:51', '21:00', 'present', null, null);
  let stored = rows(db, 'SELECT late_minutes,deduction FROM employee_attendance ORDER BY work_date;');
  assert.deepEqual(stored.map(r => r.late_minutes), [0, 0, 10]);
  assert.equal(money2(stored[2].deduction), 2.22);
  db.run("UPDATE employees SET shift_start='11:00' WHERE id=1;");
  emp = rows(db, 'SELECT * FROM employees WHERE id=1;')[0];
  assert.equal(api.recalcAllLate(emp), 3);
  stored = rows(db, 'SELECT late_minutes,deduction FROM employee_attendance ORDER BY work_date;');
  assert.deepEqual(stored.map(r => r.late_minutes), [18, 21, 41]);
  assert.deepEqual(stored.map(r => money2(r.deduction)), [4.00, 4.67, 9.11]);
  const rep = api.periodReport(emp, { from: '2026-12-28', to: '2026-12-30', preset: 'custom', label: 'فترة' });
  assert.equal(rep.lateTotal, 80);
  assert.equal(money2(rep.lateDeduction), 17.78);
});

test('الجمعة بميعاد خاص 4 لـ9: يوم شغل والتأخير من 4، ومن غيره تفضل إجازة', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmp(db, 1, { fridayIn: '16:00', fridayOut: '21:00' });
  assert.match(api.scheduleLine(emp), /الجمعة حضور 4:00 مساءً • خروج 9:00 مساءً/);
  assert.equal(api.isWeeklyOffDate(emp, '2026-12-04'), false);
  assert.equal(api.lateCalc(emp, '16:00', '2026-12-04').late, 0);
  assert.equal(api.lateCalc(emp, '16:10', '2026-12-04').late, 0);
  const late = api.lateCalc(emp, '16:28', '2026-12-11');
  assert.equal(late.late, 18);
  assert.equal(money2(late.deduction), 4.00);
  // تسجيل فترة: الجمعة ما تتخطاش وتتسجل بميعادها الخاص
  const plan = api.bulkAttendancePlan(emp, '2026-12-01', '2026-12-07', {});
  assert.equal(plan.weeklySkipped, 0);
  assert.equal(plan.fridayWorkDays, 1);
  assert.equal(plan.willSave, 7);
  api.saveBulkAttendance(emp, '2026-12-01', '2026-12-07', '11:00', '21:00', {});
  const fri = rows(db, "SELECT * FROM employee_attendance WHERE work_date='2026-12-04';")[0];
  assert.equal(fri.check_in, '16:00');
  assert.equal(fri.check_out, '21:00');
  assert.equal(fri.late_minutes, 0);
  const rep = api.periodReport(emp, { from: '2026-12-01', to: '2026-12-07', preset: 'custom', label: 'فترة' });
  assert.equal(rep.weeklyOffDays, 0);
  assert.equal(rep.presentDays, 7);
  assert.equal(rep.days.find(d => d.date === '2026-12-04').workedMinutes, 5 * 60);
  // من غير ميعاد جمعة: الجمعة إجازة أسبوعية زي ما هي
  const emp2 = addEmp(db, 2, { name: 'شيماء' });
  assert.equal(api.isWeeklyOffDate(emp2, '2026-12-04'), true);
  const plan2 = api.bulkAttendancePlan(emp2, '2026-12-01', '2026-12-07', {});
  assert.equal(plan2.weeklySkipped, 1);
  const rep2 = api.periodReport(emp2, { from: '2026-12-01', to: '2026-12-07', preset: 'custom', label: 'فترة' });
  assert.equal(rep2.days.find(d => d.date === '2026-12-04').status, 'إجازة أسبوعية');
  assert.equal(rep2.weeklyOffDays, 1);
});

test('حفظ يوم 7 غياب يفضل في قاعدة البيانات بعد قفل وفتح، والجمعة تدخل النسخة الاحتياطية', async () => {
  const { SQL, db, sandbox, api } = await makeSandbox();
  const emp = addEmp(db, 1, { fridayIn: '16:00', fridayOut: '21:00' });
  assert.equal(api.saveAttendance(emp, '2026-12-07', null, null, 'absent', 'تعديل المدير', null), true);
  const reopened = new SQL.Database(db.export());
  const day7 = rows(reopened, "SELECT * FROM employee_attendance WHERE work_date='2026-12-07';");
  assert.equal(day7.length, 1);
  assert.equal(day7[0].status, 'absent');
  // استعادة نسخة احتياطية فيها ميعاد الجمعة
  vm.runInContext(fs.readFileSync(path.join(root, 'js/app_backup.js'), 'utf8'), sandbox);
  const payload = {
    employees: rows(db, 'SELECT * FROM employees;'),
    employeeAttendance: rows(db, 'SELECT * FROM employee_attendance;')
  };
  db.run('DELETE FROM employee_attendance;'); db.run('DELETE FROM employees;');
  assert.equal(sandbox._restoreEmployeeTables(payload), true);
  const restored = rows(db, 'SELECT * FROM employees WHERE id=1;')[0];
  assert.equal(restored.friday_shift_start, '16:00');
  assert.equal(restored.friday_shift_end, '21:00');
  assert.equal(rows(db, "SELECT * FROM employee_attendance WHERE work_date='2026-12-07' AND status='absent';").length, 1);
});

test('وش الكارت مبسط: أقسام زيادة مقفولة بسهم وسطر مواعيد وصف محفوظ مميز', () => {
  const src = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(src, /emp-fold-section/);
  assert.match(src, /تسجيل فترة \(أيام فاتت دفعة واحدة\)<\/span><span class="emp-fold-arrow">/);
  assert.match(src, /مشترياته من المحل/);
  assert.match(src, /صرف المرتب وخصم المشتريات/);
  assert.match(src, /سجل الشهور اللي فاتت/);
  assert.match(src, /emp-schedule-line/);
  assert.match(src, /اتحفظ يوم/);
  assert.match(src, /emp-day-saved/);
  assert.match(src, /حضور الجمعة \(اختياري\)/);
  assert.match(src, /خروج الجمعة \(اختياري\)/);
});

test('سلفة ومشتريات اليوم في جدول الأيام: سلف 500 يوم 8 و500 يوم 20 ومشتريات في يومها', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmp(db, 1, { fridayIn: '16:00', fridayOut: '21:00' });
  db.run("UPDATE employees SET linked_account_name='ولاء' WHERE id=1;");
  db.run("INSERT INTO accounts (id,name,type) VALUES (1,'ولاء','عميل');");
  const emp2 = rows(db, 'SELECT * FROM employees WHERE id=1;')[0];
  // سلف العميل: 500 يوم 2026-12-08 و500 يوم 2026-12-20
  db.run(`INSERT INTO employee_adjustments (employee_id,adj_date,adj_type,amount,note)
    VALUES (1,'2026-12-08','advance',500,''),(1,'2026-12-20','advance',500,''),(1,'2026-12-20','bonus',100,'');`);
  // مشتريات آجلة على الحساب يوم 10 بقيمة 300 (مدفوع 50 فعلى الحساب 250)
  db.run(`INSERT INTO transactions (id,invoiceId,dateISO,type,partner,total,paidAmount,remaining,method,status)
    VALUES ('t1','101','2026-12-10T12:00:00','بيع','ولاء',300,50,250,'آجل','done'),
           ('t2','102','2026-12-15T12:00:00','بيع','ولاء',200,0,200,'آجل','done');`);
  // بند شراء يدوي بتاريخه يوم 12
  const period = { from: '2026-12-01', to: '2026-12-31', preset: 'custom', label: 'شهر 2026-12' };
  api.saveManualPurchaseDrafts(1, period, [{ amount: 150, note: 'حذاء', date: '2026-12-12' }]);
  const drafts = api.listManualPurchaseDrafts(1, period);
  assert.equal(drafts[0].date, '2026-12-12');
  const dm = api.dayMoneyByDate(emp2, period);
  assert.equal(dm.byDate['2026-12-08'].advance, 500);
  assert.equal(dm.byDate['2026-12-20'].advance, 500);
  assert.equal(dm.advanceTotal, 1000);
  assert.equal(dm.advanceTotal, api.adjustmentsPeriod(emp2, period).advances);
  assert.equal(dm.byDate['2026-12-10'].purchases, 250);
  assert.equal(dm.byDate['2026-12-12'].purchases, 150);
  assert.equal(dm.byDate['2026-12-15'].purchases, 200);
  assert.equal(dm.purchasesTotal, 600);
  assert.equal(dm.accountPurchasesTotal, 450);
  assert.equal(dm.manualTotal, 150);
  assert.equal(dm.purchasesTotal, dm.accountPurchasesTotal + dm.manualTotal);
  // إصلاحات v5.2.126 لسه شغالة: تأخير 11:51 = 41 والجمعة حضور 4
  assert.equal(api.lateCalc(emp2, '11:51', '2026-12-30').late, 41);
  assert.equal(api.lateCalc(emp2, '16:00', '2026-12-04').late, 0);
  assert.equal(api.lateCalc(emp2, '16:28', '2026-12-04').late, 18);
  // الجدول من غير خانة ساعات فعلية وبخانتي مشتريات وسلفة جنب الخصم
  const src = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.doesNotMatch(src, /<th>ساعات فعلية<\/th>/);
  assert.match(src, /<th>خصم<\/th><th>مشتريات<\/th><th>سلفة<\/th>/);
});

test('مدير بس من غير ربط بحساب كاشير: كل شغل الكارت يشتغل', async () => {
  const { db, sandbox, api } = await makeSandbox();
  // حساب واحد بس في البرنامج: المدير، والموظفة مش مربوطة بأي حساب دخول
  assert.equal(sandbox.users.length, 1);
  const emp = addEmp(db, 1, { fridayIn: '16:00', fridayOut: '21:00' });
  assert.equal(emp.linked_user_id, null);
  // المدير يشوف القسم دايماً وما تظهرلوش نافذة حضور تلقائي
  assert.equal(sandbox.window.BayanEmployeeAttendancePrompt.canViewEmployeeCard(), true);
  assert.equal(api.currentCashierEmployee(), null);
  sandbox.window.BayanEmployeeAttendancePrompt.show();
  assert.equal(sandbox.document.getElementById('empAttendancePromptOverlay'), null);
  // تسجيل يدوي: حاضر بتأخير وغايب وإجازة وتسجيل فترة
  api.saveAttendance(emp, '2026-12-28', '11:28', '21:00', 'present', 'تعديل المدير');
  api.saveAttendance(emp, '2026-12-29', null, null, 'absent', 'تعديل المدير');
  api.saveAttendance(emp, '2026-12-30', null, null, 'leave', 'تعديل المدير');
  const bulk = api.saveBulkAttendance(emp, '2026-12-01', '2026-12-03', '11:00', '21:00', {});
  assert.ok(bulk.willSave >= 2);
  const period = { from: '2026-12-01', to: '2026-12-31', preset: 'custom', label: 'شهر 2026-12' };
  const rep = api.periodReport(emp, period);
  assert.ok(rep.presentDays >= 3 && rep.absentDays >= 1 && rep.leaveDays >= 1);
  assert.equal(api.lateCalc(emp, '11:28', '2026-12-28').late, 18);
  // سلفة ومكافأة وبند شراء وصرف مرتب وورقة من غير ربط
  db.run(`INSERT INTO employee_adjustments (employee_id,adj_date,adj_type,amount,note)
    VALUES (1,'2026-12-08','advance',500,''),(1,'2026-12-20','bonus',100,'');`);
  api.saveManualPurchaseDrafts(1, period, [{ amount: 150, note: 'حذاء', date: '2026-12-12' }]);
  const calc = api.salaryPayoutCalc(emp, '2026-12', 0, api.listManualPurchaseDrafts(1, period));
  assert.ok(calc.cashPaid >= 0);
  const saved = api.saveSalaryPayoutRecord(1, '2026-12', { payDate: '2026-12-31', deduction: 0, manualItems: api.listManualPurchaseDrafts(1, period) });
  assert.ok(saved && saved.id);
  const pay = api.payrollPeriod(emp, '2026-12', false);
  const slip = api.buildEmployeeSlipHtml(emp, pay.period, pay);
  assert.match(slip, /ولاء/);
  assert.match(slip, /سلفة/);
  // خانة الربط اختيارية وواضح إن من غير ربط عادي
  const src = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(src, /حساب الدخول المرتبط \(اختياري\)/);
  assert.match(src, /للحضور التلقائي، ومن غير ربط عادي/);
});

test('ميعاد الخروج صريح: حضور 11 وخروج 9 وساعات 10 مربوطين', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmp(db, 1);
  // بيانات قديمة من غير خروج محفوظ: يتحسب حضور + ساعات
  assert.equal(emp.shift_end, null);
  assert.equal(api.shiftEndFor(emp, null), '21:00');
  assert.equal(api.computedShiftEnd('11:00', 10), '21:00');
  assert.equal(api.workHoursBetween('11:00', '21:00'), 10);
  // تأكيد عمرو: التزامن في الاتجاهين
  assert.equal(api.computedShiftEnd('09:00', 12), '21:00');
  assert.equal(api.workHoursBetween('09:00', '21:00'), 12);
  assert.equal(api.workHoursBetween('16:00', '21:00'), 5);
  // خروج محفوظ يظهر في سطر المواعيد، والجمعة بميعادها ما تتأثرش
  db.run("UPDATE employees SET shift_end='21:00', friday_shift_start='16:00', friday_shift_end='21:00' WHERE id=1;");
  const fresh = rows(db, 'SELECT * FROM employees WHERE id=1;')[0];
  assert.equal(fresh.shift_end, '21:00');
  assert.equal(api.scheduleLine(fresh),
    'الحضور 11:00 صباحاً • سماح 10 دقيقة • خروج 9:00 مساءً • الجمعة حضور 4:00 مساءً • خروج 9:00 مساءً');
  assert.equal(api.lateCalc(fresh, '11:51', '2026-12-30').late, 41);
  // خانة ميعاد الخروج في النموذج جنب الحضور ومربوطة بالمزامنة
  const src = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(src, /ميعاد الخروج<\/span><input id="empFShiftEnd"/);
  assert.match(src, /empCardShiftSync\('end'\)/);
  assert.match(src, /empCardShiftSync\('start'\)/);
  assert.match(src, /empCardShiftSync\('hours'\)/);
  // النسخة الاحتياطية تحمل العمود
  const backupSrc = fs.readFileSync(path.join(root, 'js/app_backup.js'), 'utf8');
  assert.match(backupSrc, /shift_end/);
});

test('مربع مشتريات في ملخص الفترة بإجمالي آجل ويدوي', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmp(db, 1, { account: undefined });
  db.run("UPDATE employees SET linked_account_name='ولاء' WHERE id=1;");
  const fresh = rows(db, 'SELECT * FROM employees WHERE id=1;')[0];
  db.run(`INSERT INTO accounts (id,name,type) VALUES (1,'ولاء','عميل');`);
  db.run(`INSERT INTO transactions (id,invoiceId,dateISO,type,partner,total,paidAmount,remaining,method,status)
    VALUES ('t1','101','2026-12-10T12:00:00','بيع','ولاء',250,0,250,'آجل','done');`);
  const period = { from: '2026-12-01', to: '2026-12-31', preset: 'custom', label: 'شهر 2026-12' };
  api.saveManualPurchaseDrafts(1, period, [{ amount: 150, note: 'حذاء', date: '2026-12-12' }]);
  const dm = api.dayMoneyByDate(fresh, period);
  assert.equal(dm.purchasesTotal, 400);
  const src = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(src, /مشتريات الفترة/);
  assert.match(src, /periodPurchases = dayMoneyByDate\(emp, period\)\.purchasesTotal/);
});

test('طباعة جدول أيام الفترة وألوان الحضور والغياب والإجازة', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmp(db, 1, { fridayIn: '16:00', fridayOut: '21:00' });
  api.saveAttendance(emp, '2026-12-28', '11:28', '21:00', 'present', 'تعديل المدير');
  api.saveAttendance(emp, '2026-12-29', null, null, 'absent', 'تعديل المدير');
  api.saveAttendance(emp, '2026-12-30', null, null, 'leave', 'تعديل المدير');
  const period = { from: '2026-12-28', to: '2026-12-30', preset: 'custom', label: 'فترة تجربة' };
  const pay = api.payrollPeriod(emp, period, true);
  const html = api.buildEmployeeDaysPrintHtml(emp, period, pay);
  assert.match(html, /جدول أيام الفترة/);
  assert.match(html, /الحضور 11:00 صباحاً • سماح 10 دقيقة • خروج 9:00 مساءً/);
  ['التاريخ','اليوم','الحالة','فترات الحضور','تأخير اليوم','خصم','مشتريات','سلفة','إجمالي خصم التأخير','إجمالي خصم الغياب','إجمالي الخصومات كلها']
    .forEach(h => assert.match(html, new RegExp(h)));
  assert.match(html, /emp-day-present/);
  assert.match(html, /emp-day-absent/);
  assert.match(html, /emp-day-leave/);
  assert.equal(api.dayRowClass('حاضر'), 'emp-day-present');
  assert.equal(api.dayRowClass('غياب'), 'emp-day-absent');
  assert.equal(api.dayRowClass('إجازة'), 'emp-day-leave');
  assert.equal(api.dayRowClass('إجازة أسبوعية'), 'emp-day-leave');
  const src = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(src, /🖨️ طباعة الجدول/);
  assert.match(src, /empCardPrintDays/);
  assert.match(src, /tr\.emp-day-present td\{background:#ffffff;color:#0f172a\}/);
  assert.match(src, /tr\.emp-day-absent td\{background:#166534;color:#ffffff/);
  assert.match(src, /tr\.emp-day-leave td\{background:#6b21a8;color:#ffffff/);
  assert.match(src, /print-color-adjust:exact/);
});

test('تفنيط الخصم: 3 غياب + تأخير 2.22 = 402.22 ومجموع اليومي = الإجمالي', async () => {
  const { db, api } = await makeSandbox();
  let emp = addEmp(db, 1, { shift: '11:31' });
  api.saveAttendance(emp, '2026-12-28', null, null, 'absent', null, null);
  api.saveAttendance(emp, '2026-12-29', null, null, 'absent', null, null);
  api.saveAttendance(emp, '2026-12-30', '11:51', '21:00', 'present', null, null);
  api.saveAttendance(emp, '2026-12-31', null, null, 'absent', null, null);
  const period = { from: '2026-12-28', to: '2026-12-31', preset: 'custom', label: 'فترة' };
  let rep = api.periodReport(emp, period);
  assert.equal(money2(rep.lateDeduction), 2.22);
  assert.equal(money2(rep.absentDeduction), 400);
  assert.equal(money2(rep.totalDeduction), 402.22);
  assert.equal(money2(rep.days.reduce((a, d) => a + d.deduction, 0)), 402.22);
  assert.equal(rep.days.map(d => d.deductionKind).join(','), 'غياب,غياب,تأخير,غياب');
  // تعديل الحضور لـ11:00 يعيد حساب التأخير والإجماليات فوراً
  db.run("UPDATE employees SET shift_start='11:00' WHERE id=1;");
  emp = rows(db, 'SELECT * FROM employees WHERE id=1;')[0];
  api.recalcAllLate(emp);
  rep = api.periodReport(emp, period);
  assert.equal(rep.days[2].late, 41);
  assert.equal(money2(rep.lateDeduction), 9.11);
  assert.equal(money2(rep.totalDeduction), 409.11);
  assert.equal(money2(rep.days.reduce((a, d) => a + d.deduction, 0)), money2(rep.totalDeduction));
  const src = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(src, /إجمالي خصم التأخير/);
  assert.match(src, /إجمالي خصم الغياب/);
  assert.match(src, /إجمالي الخصومات كلها/);
});

test('باقي المرتب بعد الإجمالي وطباعة الجدول بحساب المرتب كامل بأرقام الصورة', async () => {
  const { db, api } = await makeSandbox();
  const emp = addEmp(db, 1);
  // شهر كامل: 3 غياب (400) + تأخير 288 دقيقة (64) = خصم 464، مرتب 4000
  for (let d = 1; d <= 31; d++) {
    const date = '2026-12-' + String(d).padStart(2, '0');
    const dow = new Date(date + 'T12:00:00').getDay();
    if (dow === 5) continue; // الجمعة إجازة أسبوعية
    if ([28, 29, 31].includes(d)) api.saveAttendance(emp, date, null, null, 'absent', null, null);
    else if (d === 30) api.saveAttendance(emp, date, '15:58', '21:00', 'present', null, null);
    else api.saveAttendance(emp, date, '11:00', '21:00', 'present', null, null);
  }
  const period = { from: '2026-12-01', to: '2026-12-31', preset: 'custom', label: 'شهر 2026-12', fullBase: true };
  api.saveAdjustmentRecord(1, null, { type: 'advance', date: '2026-12-10', amount: 500, note: 'سلفة' });
  api.saveManualPurchaseDrafts(1, period, [{ amount: 1335, note: 'مشتريات', date: '2026-12-15' }]);
  const pay = api.payrollPeriod(emp, period, true);
  assert.equal(pay.rep.lateTotal, 288);
  assert.equal(money2(pay.rep.totalDeduction), 464);
  const bd = api.salaryRemainingBreakdown(emp, period, pay);
  assert.equal(bd.baseSalary, 4000);
  assert.equal(bd.lateDeduction, 64);
  assert.equal(bd.absentDeduction, 400);
  assert.equal(bd.purchasesPeriod, 1335);
  assert.equal(bd.advances, 500);
  // 4000 − 64 − 400 − 1335 − 500 = 1701، من غير خصم مزدوج
  assert.equal(bd.remainingSalary, 1701);
  assert.equal(money2(bd.baseSalary - bd.lateDeduction - bd.absentDeduction
    - bd.purchasesDeductedTotal - bd.advances), bd.remainingSalary);
  const html = api.buildEmployeeDaysPrintHtml(emp, period, pay);
  ['جدول أيام الفترة', 'إجمالي الخصومات كلها', 'باقي المرتب', 'حساب المرتب',
   'المرتب', 'خصم التأخير (288 دقيقة)', 'خصم الغياب (3 يوم)', 'السلفة',
   'المشتريات في الفترة', 'مجموع بنود الشراء اليدوية']
    .forEach(h => assert.match(html, new RegExp(h.replace(/[()]/g, '\\$&'))));
  assert.match(html, /١٬٧٠١٫٠٠|1,701\.00/);
  const src = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
  assert.match(src, /salaryRemainingBreakdown\(emp, period, pay\)/);
});
