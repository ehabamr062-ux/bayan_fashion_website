// اختبارات تبسيط كارت الموظف للمدير والسلفة في اليومية والطباعة.
// تشغيل: node --test tests/employee-card-manager.test.js
// لا يشغّل تطبيق العميل في متصفح؛ SQLite هنا sql.js في الذاكرة فقط.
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

const TX_SCHEMA = `CREATE TABLE transactions (
  id TEXT PRIMARY KEY, invoiceId TEXT, originalInvoiceId TEXT, dateISO TEXT, time TEXT,
  type TEXT, partner TEXT, partnerId INTEGER, total REAL DEFAULT 0, paidAmount REAL DEFAULT 0,
  remaining REAL DEFAULT 0, method TEXT, cashier TEXT, salesperson TEXT, warehouse TEXT,
  status TEXT, terminal TEXT, isInvoiceHead INTEGER, priceLevel TEXT DEFAULT '',
  profit REAL DEFAULT 0, invoiceDiscount REAL DEFAULT 0, invoiceExtra REAL DEFAULT 0, raw_json TEXT);`;

async function makeSandbox() {
  const SQL = await initSqlJs({ locateFile: file => path.join(root, 'lib', file) });
  const db = new SQL.Database();
  db.run(TX_SCHEMA);
  const storage = new Map();
  const elements = new Map();
  class FakeElement {
    constructor(tag) {
      this.tagName = tag; this.id = ''; this.innerHTML = ''; this.textContent = '';
      this.value = ''; this.checked = false; this.disabled = false; this.removed = false;
      this.style = { setProperty(k, v) { this[k] = v; } };
      this.classList = { add() {}, remove() {}, contains: () => false };
      this.listeners = {};
    }
    appendChild(child) {
      if (child.id) elements.set(child.id, child);
      if (child.innerHTML) {
        for (const m of child.innerHTML.matchAll(/id="([^"]+)"/g)) {
          if (!elements.has(m[1])) { const el = new FakeElement('div'); el.id = m[1]; elements.set(m[1], el); }
        }
      }
      return child;
    }
    remove() { this.removed = true; if (this.id && elements.get(this.id) === this) elements.delete(this.id); }
    addEventListener(type, fn) { this.listeners[type] = fn; }
    setAttribute(name, value) { this[name] = value; }
    focus() {}
    scrollIntoView() {}
    querySelectorAll() { return []; }
    querySelector() { return null; }
  }
  const head = new FakeElement('head');
  const body = new FakeElement('body');
  ['empCardList', 'empCardDetail', 'empCardForm', 'empManagerTools', 'empAddEmployeeBar',
   'empPinBox', 'empManualForm', 'empAdjustmentForm'].forEach(id => {
    const el = new FakeElement('div'); el.id = id; elements.set(id, el);
  });
  const alerts = [];
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    localStorage: {
      getItem: k => storage.has(k) ? storage.get(k) : null,
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: k => storage.delete(k)
    },
    document: {
      readyState: 'loading',
      addEventListener() {},
      getElementById: id => elements.get(id) || null,
      querySelector: selector => {
        if (selector.includes('empMStatus')) return { value: sandbox._manualStatus || 'present' };
        if (selector.includes('empFPayMode')) return { value: sandbox._payMode || 'monthly' };
        return null;
      },
      createElement: tag => new FakeElement(tag),
      head, body
    },
    alert: msg => alerts.push(String(msg)),
    confirm: () => true,
    addEventListener() {},
    getStore: k => storage.has(k) ? storage.get(k) : null,
    setStore: (k, v) => storage.set(k, String(v)),
    showToast() {},
    transactions: [],
    _printHtml: '',
    open: () => ({
      document: { write(h) { sandbox._printHtml = h; }, close() {} },
      focus() {}, print() {}
    }),
    // نفس منطق ترقيم سندات الصرف: أقصى رقم موجود + 1
    getNextSequence(type) {
      let max = 0;
      (sandbox.transactions || []).forEach(t => {
        if (t && String(t.type || '').includes(type)) {
          const m = String(t.invoiceId || '').match(/\d+/);
          if (m) max = Math.max(max, parseInt(m[0], 10) || 0);
        }
      });
      const stored = parseInt(storage.get('bayan_last_seq_' + type) || '0', 10) || 0;
      return Math.max(max, stored) + 1;
    },
    updateLastSavedSequence(type, id) {
      const m = String(id).match(/\d+/);
      if (m) storage.set('bayan_last_seq_' + type, m[0]);
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.currentUser = { id: 1, name: 'المدير', role: 'admin', warehouseName: 'المخزن الرئيسي' };
  sandbox.users = [sandbox.currentUser, { id: 2, name: 'ولاء', role: 'cashier', permissions: { general: {} } }];
  sandbox.BayanSQLite = {
    db, _isDirty: false, schedulePersist() {},
    _reconstructRow(row) {
      if (!row) return null;
      let extra = {};
      if (row.raw_json) { try { extra = JSON.parse(row.raw_json); } catch (e) { extra = {}; } }
      const out = { ...extra, ...row };
      delete out.raw_json;
      return out;
    },
    getTableChunk(table, limit, offset) {
      try {
        return rows(sandbox.BayanSQLite.db, `SELECT * FROM ${table} LIMIT ? OFFSET ?;`, [limit, offset])
          .map(row => sandbox.BayanSQLite._reconstructRow(row));
      } catch (e) { return []; }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8'), sandbox);
  return { SQL, db, sandbox, elements, alerts };
}

function addEmployee(db, sandbox, overrides = {}) {
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;
  prompt._test.context(); // إنشاء الجداول بنفس مسار القسم
  const e = {
    id: 7, name: 'ولاء', monthly_salary: 6000, shift_start: '09:00', work_hours: 8,
    commission_pct: 0, is_active: 1, late_grace_minutes: 10, weekly_off_day: 5,
    hourly_rate: 0, pay_mode: 'monthly', salesperson_name: 'ولاء', ...overrides
  };
  db.run(
    'INSERT INTO employees (id,name,monthly_salary,shift_start,work_hours,commission_pct,is_active,late_grace_minutes,weekly_off_day,hourly_rate,pay_mode,salesperson_name) VALUES (?,?,?,?,?,?,?,?,?,?,?,?);',
    [e.id, e.name, e.monthly_salary, e.shift_start, e.work_hours, e.commission_pct, e.is_active,
     e.late_grace_minutes, e.weekly_off_day, e.hourly_rate, e.pay_mode, e.salesperson_name]);
  return rows(db, 'SELECT * FROM employees WHERE id=?;', [e.id])[0];
}

test('المدير يدخل ويخرج الموظف مباشرة من غير رقم سري، وبعد الخروج الحالة خلّص مش حاضر', async () => {
  const { db, sandbox } = await makeSandbox();
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;
  const emp = addEmployee(db, sandbox);
  assert.equal(emp.attendance_pin_hash, null, 'مفيش رقم سري أصلاً');

  sandbox.window.empCardCheckIn(emp.id);
  assert.equal(prompt._test.todayNowStatus(emp.id).kind, 'inside');
  let att = rows(db, 'SELECT * FROM employee_attendance WHERE employee_id=?;', [emp.id]);
  assert.equal(att.length, 1);
  assert.ok(att[0].check_in && !att[0].check_out);

  sandbox.window.empCardCheckOut(emp.id);
  const afterOut = prompt._test.todayNowStatus(emp.id);
  assert.equal(afterOut.kind, 'finished');
  assert.match(afterOut.label, /خلّص اليوم/);
  assert.doesNotMatch(afterOut.label, /حاضر الآن/);

  // دخول تاني فترة جديدة، والخروج يقفل نفس الفترة التانية بس.
  sandbox.window.empCardCheckIn(emp.id);
  assert.equal(prompt._test.todayNowStatus(emp.id).kind, 'inside');
  sandbox.window.empCardCheckOut(emp.id);
  att = rows(db, 'SELECT * FROM employee_attendance WHERE employee_id=? ORDER BY id;', [emp.id]);
  assert.equal(att.length, 2);
  assert.ok(att.every(r => r.check_in && r.check_out));
  const today = prompt._test.todayStr();
  const rep = prompt._test.periodReport(emp, { preset: 'custom', from: today, to: today, label: 'اليوم' });
  assert.equal(rep.checkInCount, 2);
  assert.equal(rep.checkOutCount, 2);
  assert.equal(rep.presentDays, 1);
  assert.match(rep.days[0].statusText, /حاضر — خلّص/);
});

test('اختيار صريح حاضر/غايب/إجازة ووقت دخول وخروج وحفظ مباشر وتسميات التأخير', async () => {
  const { db, sandbox, elements } = await makeSandbox();
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;
  const emp = addEmployee(db, sandbox);
  const today = prompt._test.todayStr();

  // لوحة حضور اليوم فيها الاختيارات التلاتة صريحة.
  sandbox.window.empCardDetail(emp.id);
  sandbox.window.empCardManual(emp.id, today);
  const panel = elements.get('empManualForm').innerHTML;
  assert.match(panel, /value="present"[^>]*> حاضر/);
  assert.match(panel, /value="absent"[^>]*> غايب/);
  assert.match(panel, /value="leave"[^>]*> إجازة/);
  assert.match(panel, /وقت الدخول/);
  assert.match(panel, /وقت الخروج/);
  assert.match(panel, /حفظ مباشر/);
  assert.match(elements.get('empCardDetail').innerHTML, /إجمالي تأخير الفترة/);
  assert.match(elements.get('empCardDetail').innerHTML, /تأخير اليوم/);

  // غايب صريح النهاردة يتحسب غياب بخصم يوم.
  assert.equal(prompt._test.saveAttendance(emp, today, null, null, 'absent', 'تعديل المدير'), true);
  assert.equal(prompt._test.todayNowStatus(emp.id).kind, 'absent');
  let rep = prompt._test.periodReport(emp, { preset: 'custom', from: today, to: today, label: 'اليوم' });
  assert.equal(rep.absentDays, 1);
  assert.equal(rep.totalDeduction, 200);
  // نافذة الكاشير تعرف إنه غايب.
  const state = prompt.state(emp, null, null, null,
    [{ work_date: today, status: 'absent', check_in: null, check_out: null }]);
  assert.equal(state.kind, 'absent');

  // حاضر بوقتين يلغي الغياب، والتأخير بعد سماح 10 دقائق على أول دخول بس.
  assert.equal(prompt._test.saveAttendance(emp, today, '09:25', '12:00', 'present', 'تعديل المدير'), true);
  assert.equal(prompt._test.saveAttendance(emp, today, '16:00', '20:00', 'present', 'تعديل المدير'), true);
  rep = prompt._test.periodReport(emp, { preset: 'custom', from: today, to: today, label: 'اليوم' });
  assert.equal(rep.presentDays, 1);
  assert.equal(rep.absentDays, 0);
  assert.equal(rep.lateTotal, 15, 'تأخير اليوم 15 بعد السماح، مرة واحدة');
  assert.equal(rep.workedMinutes, 155 + 240);
  assert.equal(rep.checkInCount, 2);
  assert.equal(rep.checkOutCount, 2);

  // إجازة تلغي فترات اليوم وتتحسب إجازة من غير خصم.
  assert.equal(prompt._test.saveAttendance(emp, today, null, null, 'leave', 'تعديل المدير'), true);
  rep = prompt._test.periodReport(emp, { preset: 'custom', from: today, to: today, label: 'اليوم' });
  assert.equal(rep.leaveDays, 1);
  assert.equal(rep.presentDays, 0);
  assert.equal(rep.totalDeduction, 0);
  assert.equal(rows(db, 'SELECT * FROM employee_attendance WHERE employee_id=? AND work_date=?;', [emp.id, today]).length, 1);
});

test('سماح 10 دقائق للموظف الجديد والربط والعمولة اختياري بنص قصير', async () => {
  const { db, sandbox, elements } = await makeSandbox();
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;
  prompt._test.context();
  sandbox.window.empCardShowForm();
  let html = elements.get('empCardForm').innerHTML;
  assert.match(html, /id="empFGrace"[^>]*value="10"/);
  assert.match(html, /حساب الدخول المرتبط \(اختياري\)/);
  assert.match(html, /من غير ربط عادي/);
  assert.match(html, /نسبة العمولة % \(اختياري\)/);
  assert.match(html, /سيبها صفر لو مفيش عمولة/);

  // موظف قديم سماحه صفر يفضل صفر في النموذج.
  const old = addEmployee(db, sandbox, { id: 8, name: 'قديم', late_grace_minutes: 0, salesperson_name: 'قديم' });
  sandbox.window.empCardShowForm(old.id);
  html = elements.get('empCardForm').innerHTML;
  assert.match(html, /id="empFGrace"[^>]*value="0"/);
});

test('السلفة والمكافأة سند صرف واحد في اليومية والخزينة: إنشاء وتعديل وحذف من غير تكرار', async () => {
  const { db, sandbox } = await makeSandbox();
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;
  const emp = addEmployee(db, sandbox);
  const today = prompt._test.todayStr();
  // سند صرف يدوي موجود أصلاً برقم 5، وعميل بنفس اسم الموظفة.
  db.run(`INSERT INTO transactions (id,invoiceId,dateISO,time,type,partner,total,paidAmount,method,warehouse,isInvoiceHead,raw_json)
          VALUES ('D_5','5',?,'10:00','صرف 📤','ولاء',100,100,'نقدية','المخزن الرئيسي',1,'{}');`, [today]);
  sandbox.transactions.push({ id: 'D_5', invoiceId: '5', type: 'صرف 📤', partner: 'ولاء', total: 100, dateISO: today });

  const adj = prompt._test.saveAdjustmentRecord(emp.id, null,
    { type: 'advance', date: today, amount: 500, note: 'سلفة' });
  assert.ok(adj.voucher_key);
  assert.equal(adj.voucher_invoice_id, '6', 'رقم سند الصرف اللي بعد الموجود');
  let txs = rows(db, "SELECT * FROM transactions WHERE type LIKE 'صرف%' ORDER BY invoiceId;");
  assert.equal(txs.length, 2);
  const voucher = txs.find(t => String(t.invoiceId) === '6');
  assert.equal(voucher.total, 500);
  assert.equal(voucher.partner, 'موظف: ولاء', 'ما يلخبطش حساب عميل بنفس الاسم');
  assert.equal(voucher.method, 'نقدية');
  assert.equal(JSON.parse(voucher.raw_json).employeeAdjustmentKey, adj.voucher_key);
  // اليومية/الخزينة: مجموع الصرف النقدي النهاردة.
  const daily = rows(db,
    "SELECT COALESCE(SUM(total),0) AS s FROM transactions WHERE type LIKE 'صرف%' AND dateISO=?;", [today])[0].s;
  assert.equal(daily, 600);
  assert.equal(sandbox.transactions.filter(t => t.employeeAdjustmentKey === adj.voucher_key).length, 1);

  // التعديل يحدّث نفس السند بنفس الرقم، من غير سجل تاني.
  const edited = prompt._test.saveAdjustmentRecord(emp.id, adj.id,
    { type: 'advance', date: today, amount: 700, note: 'سلفة معدلة' });
  assert.equal(edited.voucher_invoice_id, '6');
  txs = rows(db, "SELECT * FROM transactions WHERE type LIKE 'صرف%';");
  assert.equal(txs.length, 2);
  assert.equal(txs.find(t => String(t.invoiceId) === '6').total, 700);
  assert.equal(sandbox.transactions.filter(t => t.employeeAdjustmentKey === adj.voucher_key).length, 1);
  assert.equal(sandbox.transactions.find(t => t.employeeAdjustmentKey === adj.voucher_key).total, 700);

  // المكافأة بنفس الآلية، وحذفها يحذف سندها بس.
  const bonus = prompt._test.saveAdjustmentRecord(emp.id, null,
    { type: 'bonus', date: today, amount: 200, note: 'مكافأة' });
  assert.equal(rows(db, "SELECT * FROM transactions WHERE type LIKE 'صرف%';").length, 3);
  assert.equal(prompt._test.deleteAdjustmentRecord(emp.id, bonus.id), true);
  assert.equal(rows(db, "SELECT * FROM transactions WHERE type LIKE 'صرف%';").length, 2);
  assert.equal(sandbox.transactions.some(t => t.employeeAdjustmentKey === bonus.voucher_key), false);

  // حذف السلفة يحذف سندها، والسند اليدوي القديم يفضل.
  assert.equal(prompt._test.deleteAdjustmentRecord(emp.id, adj.id), true);
  txs = rows(db, "SELECT * FROM transactions WHERE type LIKE 'صرف%';");
  assert.equal(txs.length, 1);
  assert.equal(String(txs[0].invoiceId), '5');
  assert.equal(rows(db, 'SELECT * FROM employee_adjustments;').length, 0);
});

test('سلفة قديمة من غير سند لا تتكرر بأثر رجعي، وتتزامن أول تعديل', async () => {
  const { db, sandbox } = await makeSandbox();
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;
  const emp = addEmployee(db, sandbox);
  const today = prompt._test.todayStr();
  db.run('INSERT INTO employee_adjustments (employee_id,adj_date,adj_type,amount,note) VALUES (?,?,?,?,?);',
    [emp.id, today, 'advance', 300, 'قديمة']);
  const oldId = rows(db, 'SELECT id FROM employee_adjustments;')[0].id;
  assert.equal(prompt._test.reconcileAdjustmentVouchers(), 0);
  assert.equal(rows(db, "SELECT * FROM transactions WHERE type LIKE 'صرف%';").length, 0);
  const edited = prompt._test.saveAdjustmentRecord(emp.id, oldId,
    { type: 'advance', date: today, amount: 300, note: 'قديمة' });
  assert.ok(edited.voucher_invoice_id);
  assert.equal(rows(db, "SELECT * FROM transactions WHERE type LIKE 'صرف%';").length, 1);
  prompt._test.reconcileAdjustmentVouchers();
  assert.equal(rows(db, "SELECT * FROM transactions WHERE type LIKE 'صرف%';").length, 1);
});

test('النسخ الاحتياطي والاستعادة: ربط السند يرجع والسلفة ما تتكررش في اليومية', async () => {
  const { SQL, db, sandbox } = await makeSandbox();
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;
  const emp = addEmployee(db, sandbox);
  const today = prompt._test.todayStr();
  const adj = prompt._test.saveAdjustmentRecord(emp.id, null,
    { type: 'advance', date: today, amount: 450, note: 'سلفة' });

  vm.runInContext(fs.readFileSync(path.join(root, 'js/app_backup.js'), 'utf8'), sandbox);
  const payload = await sandbox.window.compileBayanBackupPayload();
  assert.equal(payload.employeeAdjustments.length, 1);
  assert.equal(payload.employeeAdjustments[0].voucher_key, adj.voucher_key);
  assert.equal(String(payload.employeeAdjustments[0].voucher_invoice_id), String(adj.voucher_invoice_id));
  const backedTx = payload.transactions.find(t => t.employeeAdjustmentKey === adj.voucher_key);
  assert.ok(backedTx, 'سند الصرف نفسه في النسخة');
  assert.equal(backedTx.total, 450);

  // استعادة في قاعدة جديدة مع سندها: المزامنة ما تعملش نسخة تانية.
  const restoredDb = new SQL.Database();
  restoredDb.run(TX_SCHEMA);
  sandbox.BayanSQLite.db = restoredDb;
  sandbox.transactions = [];
  assert.equal(sandbox._restoreEmployeeTables(payload), true);
  const restoredAdj = rows(restoredDb, 'SELECT * FROM employee_adjustments;')[0];
  assert.equal(restoredAdj.voucher_key, adj.voucher_key);
  restoredDb.run(
    `INSERT INTO transactions (id,invoiceId,dateISO,time,type,partner,total,paidAmount,method,warehouse,isInvoiceHead,raw_json)
     VALUES (?,?,?,?,?,?,?,?,?,?,1,?);`,
    [backedTx.id, String(backedTx.invoiceId), backedTx.dateISO, backedTx.time || '12:00', backedTx.type,
     backedTx.partner, backedTx.total, backedTx.paidAmount, backedTx.method, backedTx.warehouse,
     JSON.stringify({ employeeAdjustmentKey: adj.voucher_key, voucherCategory: 'سلفة موظف', product: backedTx.product })]);
  assert.equal(prompt._test.reconcileAdjustmentVouchers(), 1);
  assert.equal(rows(restoredDb, "SELECT * FROM transactions WHERE type LIKE 'صرف%';").length, 1);

  // ولو السند ناقص من الاستعادة، يرجع مرة واحدة بنفس رقمه.
  restoredDb.run('DELETE FROM transactions;');
  sandbox.transactions = [];
  prompt._test.reconcileAdjustmentVouchers();
  prompt._test.reconcileAdjustmentVouchers();
  const txs = rows(restoredDb, "SELECT * FROM transactions WHERE type LIKE 'صرف%';");
  assert.equal(txs.length, 1);
  assert.equal(String(txs[0].invoiceId), String(adj.voucher_invoice_id));
  assert.equal(txs[0].total, 450);
});

test('حذف الموظف يحذف سندات سلفه من اليومية معاه', async () => {
  const { db, sandbox } = await makeSandbox();
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;
  const emp = addEmployee(db, sandbox);
  const today = prompt._test.todayStr();
  prompt._test.saveAdjustmentRecord(emp.id, null, { type: 'advance', date: today, amount: 100, note: '' });
  assert.equal(rows(db, "SELECT * FROM transactions WHERE type LIKE 'صرف%';").length, 1);
  sandbox.window.empCardDelete(emp.id);
  assert.equal(rows(db, 'SELECT * FROM employees WHERE id=?;', [emp.id]).length, 0);
  assert.equal(rows(db, "SELECT * FROM transactions WHERE type LIKE 'صرف%';").length, 0);
  assert.equal(sandbox.transactions.length, 0);
});

test('الطباعة: غياب وإجازة وتأخير وسلف وخصومات وصافي، والعمولة مبلغ بس', async () => {
  const { db, sandbox } = await makeSandbox();
  const prompt = sandbox.window.BayanEmployeeAttendancePrompt;
  const emp = addEmployee(db, sandbox, { commission_pct: 7 });
  const today = prompt._test.todayStr();
  const ym = today.slice(0, 7);
  // مبيعات ومرتجع للعمولة على الشاشة، لكن ما يظهروش في أي طباعة.
  db.run(`INSERT INTO transactions (id,invoiceId,dateISO,type,partner,salesperson,total,paidAmount,isInvoiceHead,raw_json)
          VALUES ('S_1','1',?,'بيع','عميل','ولاء',10000,10000,1,'{}');`, [today]);
  db.run(`INSERT INTO transactions (id,invoiceId,originalInvoiceId,dateISO,type,partner,total,paidAmount,isInvoiceHead,raw_json)
          VALUES ('SR_2','2','1',?,'مرتجع بيع','عميل',1000,1000,1,'{}');`, [today]);
  prompt._test.saveAttendance(emp, today, '09:30', '17:00', 'present', null);
  prompt._test.saveAdjustmentRecord(emp.id, null, { type: 'advance', date: today, amount: 500, note: 'سلفة' });

  sandbox.window.empCardDetail(emp.id, ym);
  sandbox.window.empCardPrintSlip(emp.id);
  const slip = sandbox._printHtml;
  assert.match(slip, /غياب/);
  assert.match(slip, /إجازة/);
  assert.match(slip, /إجمالي تأخير الفترة/);
  assert.match(slip, /إجمالي الخصومات/);
  assert.match(slip, /السلف/);
  assert.match(slip, /الصافي المستحق/);
  assert.match(slip, /العمولة<\/td><td>\+ ٦٣٠|العمولة<\/td><td>\+ 630/);
  assert.doesNotMatch(slip, /صافي المبيعات|إجمالي مبيعات|مرتجع|7%|٧٪/);

  sandbox.window.empCardPrint(emp.id);
  const report = sandbox._printHtml;
  assert.match(report, /تأخير اليوم/);
  assert.match(report, /الصافي المستحق/);
  assert.doesNotMatch(report, /صافي المبيعات|إجمالي مبيعات|مرتجع|فواتير البيع|اسم البائع|7%/);

  sandbox.window.empCardPrintAll();
  const all = sandbox._printHtml;
  assert.match(all, /غياب/);
  assert.match(all, /إجازة/);
  assert.match(all, /إجمالي تأخير الفترة/);
  assert.match(all, /خصومات/);
  assert.match(all, /سلف/);
  assert.match(all, /الصافي/);
  assert.doesNotMatch(all, /صافي المبيعات|إجمالي مبيعات|مرتجع|7%/);
});
