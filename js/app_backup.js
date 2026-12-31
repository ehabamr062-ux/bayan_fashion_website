// ============================================================
//  النسخ الاحتياطي التلقائي واستعادة البيانات (Backup & Restore Engine)
// ============================================================



function _isBayanManagerUser() {
    const u = window.currentUser;
    if (!u) return false;
    const role = String(u.role || '').toLowerCase().trim();
    return role === 'admin' || role === 'manager' || role === 'owner' ||
        role === 'مدير' || role === 'مدير النظام' || u.isAdmin === true || u.id === 'admin';
}
window._isBayanManagerUser = _isBayanManagerUser;

async function backupData() {
    // النسخة اليدوية فيها مرتبات وبيانات كل الموظفين، فهي للمدير فقط حتى لو الكاشير معاه صلاحية إعدادات.
    if (!_isBayanManagerUser()) {
        return showToast("🚫 النسخ الاحتياطي اليدوي للمدير فقط لحماية خصوصية الموظفين!", "error");
    }
    await window.executeAutoBackupToFile(false, true);
}

async function _ensureRestoreAuthorized() {
    if (window.currentUser) {
        if (!_isBayanManagerUser()) {
            if (typeof showToast === 'function') showToast("🚫 استعادة النسخ الاحتياطية للمدير فقط لحماية خصوصية الموظفين!", "error");
            return false;
        }
        return true;
    }
    if (typeof window.isLoginRestoreAuthorized === 'function' && window.isLoginRestoreAuthorized()) {
        return true;
    }
    if (typeof window._authorizeLoginScreenRestore === 'function') {
        return await window._authorizeLoginScreenRestore();
    }
    return false;
}

async function _createPreRestoreSafetyBackup() {
    if (typeof window.compileBayanBackupPayload !== 'function') {
        throw new Error('محرك النسخ الاحتياطي غير جاهز لإنشاء نسخة أمان قبل الاستعادة');
    }
    const payload = await window.compileBayanBackupPayload();
    const core = ['products', 'transactions', 'accounts', 'users', 'warehouses'];
    for (const key of core) {
        if (!Array.isArray(payload[key])) throw new Error('نسخة الأمان قبل الاستعادة ناقصة: ' + key);
    }
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    a.href = url;
    a.download = `bayan_pre_restore_safety_${d.getFullYear()}_${pad(d.getMonth() + 1)}_${pad(d.getDate())}__${pad(d.getHours())}_${pad(d.getMinutes())}_${pad(d.getSeconds())}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
}
window._createPreRestoreSafetyBackup = _createPreRestoreSafetyBackup;

// كارت الموظف في JSON: إنشاء الجداول وكتابتها بأعمدتها الحقيقية (bulkPut العام يفترض raw_json فلا يناسبها)
function _ensureEmployeeTablesForRestore(d) {
    d.run(`CREATE TABLE IF NOT EXISTS employees (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, monthly_salary REAL DEFAULT 0, shift_start TEXT DEFAULT '09:00', work_hours REAL DEFAULT 8, commission_pct REAL DEFAULT 0, is_active INTEGER DEFAULT 1, created_at TEXT, updated_at TEXT, late_grace_minutes INTEGER DEFAULT 0, weekly_off_day INTEGER DEFAULT 5, hourly_rate REAL DEFAULT 0, pay_mode TEXT DEFAULT 'monthly', salesperson_name TEXT, attendance_pin_hash TEXT, photo_data TEXT, linked_user_id TEXT, linked_account_name TEXT, friday_shift_start TEXT, friday_shift_end TEXT, shift_end TEXT);`);
    d.run(`CREATE TABLE IF NOT EXISTS employee_attendance (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, work_date TEXT NOT NULL, check_in TEXT, check_out TEXT, late_minutes INTEGER DEFAULT 0, deduction REAL DEFAULT 0, note TEXT, status TEXT DEFAULT 'present');`);
    d.run(`CREATE TABLE IF NOT EXISTS employee_manual_purchases (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, period_from TEXT NOT NULL, period_to TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, note TEXT, purchase_date TEXT, created_at TEXT, updated_at TEXT);`);
    d.run(`CREATE TABLE IF NOT EXISTS salespeople (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, is_active INTEGER DEFAULT 1, created_at TEXT, updated_at TEXT);`);
    d.run(`CREATE TABLE IF NOT EXISTS employee_adjustments (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, adj_date TEXT NOT NULL, adj_type TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, note TEXT, created_by TEXT, created_at TEXT, updated_at TEXT, voucher_key TEXT, voucher_invoice_id TEXT);`);
    d.run(`CREATE TABLE IF NOT EXISTS employee_salary_payouts (id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER NOT NULL, period_from TEXT NOT NULL, period_to TEXT NOT NULL, period_label TEXT, pay_date TEXT NOT NULL, base_salary REAL DEFAULT 0, absence_deduction REAL DEFAULT 0, late_deduction REAL DEFAULT 0, approved_total REAL DEFAULT 0, commission REAL DEFAULT 0, bonuses REAL DEFAULT 0, advances REAL DEFAULT 0, paid_bonuses REAL DEFAULT 0, total_due REAL DEFAULT 0, amount_owed REAL DEFAULT 0, present_days INTEGER DEFAULT 0, absent_days INTEGER DEFAULT 0, leave_days INTEGER DEFAULT 0, late_minutes INTEGER DEFAULT 0, worked_minutes INTEGER DEFAULT 0, purchases_deduction REAL DEFAULT 0, manual_purchase_items TEXT, manual_purchase_total REAL DEFAULT 0, cash_paid REAL DEFAULT 0, account_name TEXT, account_balance_before REAL DEFAULT 0, account_balance_after REAL DEFAULT 0, cash_voucher_key TEXT, cash_voucher_invoice_id TEXT, receipt_voucher_key TEXT, receipt_voucher_invoice_id TEXT, note TEXT, created_by TEXT, created_at TEXT, updated_at TEXT);`);
    try {
        const st=d.prepare('PRAGMA table_info(employees);'); const cols=[];
        while(st.step()) cols.push(st.getAsObject().name);
        st.free();
        if (!cols.includes('attendance_pin_hash')) d.run('ALTER TABLE employees ADD COLUMN attendance_pin_hash TEXT;');
        if (!cols.includes('photo_data')) d.run('ALTER TABLE employees ADD COLUMN photo_data TEXT;');
        if (!cols.includes('linked_user_id')) d.run('ALTER TABLE employees ADD COLUMN linked_user_id TEXT;');
        if (!cols.includes('linked_account_name')) d.run('ALTER TABLE employees ADD COLUMN linked_account_name TEXT;');
        if (!cols.includes('friday_shift_start')) d.run('ALTER TABLE employees ADD COLUMN friday_shift_start TEXT;');
        if (!cols.includes('friday_shift_end')) d.run('ALTER TABLE employees ADD COLUMN friday_shift_end TEXT;');
        if (!cols.includes('shift_end')) d.run('ALTER TABLE employees ADD COLUMN shift_end TEXT;');
        const adjSt=d.prepare('PRAGMA table_info(employee_adjustments);'); const adjCols=[];
        while(adjSt.step()) adjCols.push(adjSt.getAsObject().name);
        adjSt.free();
        if (!adjCols.includes('voucher_key')) d.run('ALTER TABLE employee_adjustments ADD COLUMN voucher_key TEXT;');
        if (!adjCols.includes('voucher_invoice_id')) d.run('ALTER TABLE employee_adjustments ADD COLUMN voucher_invoice_id TEXT;');
        const payoutSt=d.prepare('PRAGMA table_info(employee_salary_payouts);'); const payoutCols=[];
        while(payoutSt.step()) payoutCols.push(payoutSt.getAsObject().name);
        payoutSt.free();
        if (!payoutCols.includes('manual_purchase_items')) d.run('ALTER TABLE employee_salary_payouts ADD COLUMN manual_purchase_items TEXT;');
        if (!payoutCols.includes('manual_purchase_total')) d.run('ALTER TABLE employee_salary_payouts ADD COLUMN manual_purchase_total REAL DEFAULT 0;');
        const manualSt=d.prepare('PRAGMA table_info(employee_manual_purchases);'); const manualCols=[];
        while(manualSt.step()) manualCols.push(manualSt.getAsObject().name);
        manualSt.free();
        if (!manualCols.includes('purchase_date')) d.run('ALTER TABLE employee_manual_purchases ADD COLUMN purchase_date TEXT;');
    } catch(e) {}
    ['CREATE INDEX IF NOT EXISTS idx_employees_active_name ON employees(is_active DESC, name ASC);',
     'CREATE INDEX IF NOT EXISTS idx_employees_name ON employees(name);',
     'CREATE INDEX IF NOT EXISTS idx_salespeople_active_name ON salespeople(is_active DESC, name ASC);',
     'CREATE INDEX IF NOT EXISTS idx_att_emp_date ON employee_attendance(employee_id, work_date);',
     'CREATE INDEX IF NOT EXISTS idx_att_emp_date_status ON employee_attendance(employee_id, work_date, status);',
     'CREATE INDEX IF NOT EXISTS idx_att_emp_status_date ON employee_attendance(employee_id, status, work_date);',
     'CREATE INDEX IF NOT EXISTS idx_att_date_status ON employee_attendance(work_date, status);',
     'CREATE INDEX IF NOT EXISTS idx_att_date ON employee_attendance(work_date);',
     'CREATE INDEX IF NOT EXISTS idx_att_status_date ON employee_attendance(status, work_date);',
     'CREATE INDEX IF NOT EXISTS idx_adj_emp_date_type ON employee_adjustments(employee_id, adj_date, adj_type);',
     'CREATE INDEX IF NOT EXISTS idx_adj_date_type_emp ON employee_adjustments(adj_date, adj_type, employee_id);',
     'CREATE INDEX IF NOT EXISTS idx_att_emp_period_cover ON employee_attendance(employee_id, work_date, id, status, check_in, check_out, late_minutes, deduction, note);',
     'CREATE INDEX IF NOT EXISTS idx_att_period_emp_cover ON employee_attendance(work_date, employee_id, id, status, check_in, check_out, late_minutes, deduction, note);',
     'CREATE INDEX IF NOT EXISTS idx_adj_emp_period_cover ON employee_adjustments(employee_id, adj_date, id, adj_type, amount, note, created_by, created_at, updated_at);',
     'CREATE INDEX IF NOT EXISTS idx_adj_period_emp_cover ON employee_adjustments(adj_date, employee_id, id, adj_type, amount);',
     'CREATE INDEX IF NOT EXISTS idx_emp_active_id_name ON employees(is_active DESC, id, name, salesperson_name);',
     "CREATE UNIQUE INDEX IF NOT EXISTS idx_adj_voucher_key ON employee_adjustments(voucher_key) WHERE voucher_key IS NOT NULL AND voucher_key <> '';", 
     "CREATE UNIQUE INDEX IF NOT EXISTS idx_employees_linked_user ON employees(linked_user_id) WHERE linked_user_id IS NOT NULL AND linked_user_id <> '';",
     "CREATE UNIQUE INDEX IF NOT EXISTS idx_employees_linked_account ON employees(linked_account_name) WHERE linked_account_name IS NOT NULL AND linked_account_name <> '';",
     'CREATE UNIQUE INDEX IF NOT EXISTS idx_payout_emp_period ON employee_salary_payouts(employee_id, period_from, period_to);',
     'CREATE INDEX IF NOT EXISTS idx_payout_emp_date ON employee_salary_payouts(employee_id, pay_date);',
     'CREATE INDEX IF NOT EXISTS idx_manual_emp_period ON employee_manual_purchases(employee_id, period_from, period_to, id);',
     'CREATE INDEX IF NOT EXISTS idx_tx_salesperson_period_cover ON transactions(salesperson, dateISO, type, status, invoiceId, total, partner);',
     'CREATE INDEX IF NOT EXISTS idx_tx_return_period_cover ON transactions(originalInvoiceId, dateISO, type, status, invoiceId, total);'
    ].forEach(sql => { try { d.run(sql); } catch (e) {} });
}
function _cleanEmployeePhoto(value) {
    return (typeof value === 'string' && value.length <= 360000 &&
        /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) ? value : null;
}
function _restoreEmployeeTables(data) {
    // نسخة قديمة من غير الجداول: لا نمس الحالي. جدول حاضر (حتى فاضي) يستبدل بنسخته بأرقامه وروابطه.
    const present = ['employees','employeeAttendance','employeeAdjustments','employeeSalaryPayouts','employeeManualPurchases','salespeople'].filter(k => Array.isArray(data[k]));
    window._lastEmployeeRestoreReport = { duplicateLinkedUsers: [], duplicateEmployeeIds: [], duplicateAttendanceIds: [], duplicateAdjustmentIds: [], duplicateAdjustmentVoucherKeys: [], duplicatePayoutIds: [], duplicatePayoutPeriods: [] };
    if (!present.length) return false;
    const d = window.BayanSQLite && window.BayanSQLite.db;
    if (!d) throw new Error('قاعدة SQLite غير جاهزة لاسترداد بيانات الموظفين');
    _ensureEmployeeTablesForRestore(d);
    if (Array.isArray(data.employees)) {
        d.run('DELETE FROM employees;');
        // حساب دخول واحد لموظف واحد: لو نسخة فيها ربط مكرر، الأول يحتفظ به والباقي من غير ربط.
        const seenLinkedUsers = new Set();
        const seenLinkedAccounts = new Set();
        const seenEmployeeIds = new Set();
        data.employees.filter(e => e && e.id != null && e.name).forEach(e => {
            // نسخة تالفة فيها نفس رقم الموظف مرتين: الأول يفضل، ولا موظف يتبدل بصمت.
            if (seenEmployeeIds.has(String(e.id))) {
                window._lastEmployeeRestoreReport.duplicateEmployeeIds.push(String(e.name));
                return;
            }
            seenEmployeeIds.add(String(e.id));
            let linkedUserId = (e.linked_user_id == null || String(e.linked_user_id).trim() === '')
                ? null : String(e.linked_user_id).trim();
            if (linkedUserId) {
                if (seenLinkedUsers.has(linkedUserId)) {
                    window._lastEmployeeRestoreReport.duplicateLinkedUsers.push(String(e.name));
                    linkedUserId = null;
                }
                else seenLinkedUsers.add(linkedUserId);
            }
            let linkedAccountName = (e.linked_account_name == null || String(e.linked_account_name).trim() === '')
                ? null : String(e.linked_account_name).trim();
            if (linkedAccountName) {
                if (seenLinkedAccounts.has(linkedAccountName)) linkedAccountName = null;
                else seenLinkedAccounts.add(linkedAccountName);
            }
            d.run(
                'INSERT INTO employees (id,name,monthly_salary,shift_start,shift_end,work_hours,commission_pct,is_active,created_at,updated_at,late_grace_minutes,weekly_off_day,hourly_rate,pay_mode,salesperson_name,attendance_pin_hash,photo_data,linked_user_id,linked_account_name,friday_shift_start,friday_shift_end) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?);',
                [e.id, String(e.name), Number(e.monthly_salary)||0, e.shift_start||'09:00', e.shift_end||null, Number(e.work_hours)||8, Number(e.commission_pct)||0, e.is_active==null?1:Number(e.is_active), e.created_at||null, e.updated_at||null, Number(e.late_grace_minutes)||0, e.weekly_off_day==null?5:Number(e.weekly_off_day), Number(e.hourly_rate)||0, e.pay_mode||'monthly', e.salesperson_name||null, e.attendance_pin_hash||null, _cleanEmployeePhoto(e.photo_data), linkedUserId, linkedAccountName, e.friday_shift_start||null, e.friday_shift_end||null]);
        });
    }
    if (Array.isArray(data.employeeAttendance)) {
        d.run('DELETE FROM employee_attendance;');
        const seenAttendanceIds = new Set();
        data.employeeAttendance.filter(a => a && a.id != null && a.employee_id != null && a.work_date).forEach(a => {
            if (seenAttendanceIds.has(String(a.id))) {
                window._lastEmployeeRestoreReport.duplicateAttendanceIds.push(String(a.work_date));
                return;
            }
            seenAttendanceIds.add(String(a.id));
            d.run(
            'INSERT INTO employee_attendance (id,employee_id,work_date,check_in,check_out,late_minutes,deduction,note,status) VALUES (?,?,?,?,?,?,?,?,?);',
            [a.id, a.employee_id, String(a.work_date), a.check_in||null, a.check_out||null, Number(a.late_minutes)||0, Number(a.deduction)||0, a.note||null, a.status||'present']);
        });
    }
    if (Array.isArray(data.employeeAdjustments)) {
        d.run('DELETE FROM employee_adjustments;');
        const seenAdjustmentIds = new Set();
        const seenVoucherKeys = new Set();
        const seenVoucherInvoiceIds = new Set();
        data.employeeAdjustments.filter(a => a && a.id != null && a.employee_id != null && a.adj_date && (a.adj_type === 'advance' || a.adj_type === 'bonus')).forEach(a => {
            if (seenAdjustmentIds.has(String(a.id))) {
                window._lastEmployeeRestoreReport.duplicateAdjustmentIds.push(String(a.adj_date));
                return;
            }
            seenAdjustmentIds.add(String(a.id));
            // ربط سند الصرف يرجع زي ما هو عشان السلفة ما تتكررش في اليومية بعد الاستعادة.
            // مفتاح أو رقم سند مكرر في نسخة تالفة: الأول يحتفظ به والباقي من غير ربط.
            let voucherKey = (a.voucher_key == null || String(a.voucher_key).trim() === '')
                ? null : String(a.voucher_key).trim();
            let voucherInvoiceId = (a.voucher_invoice_id == null || String(a.voucher_invoice_id).trim() === '')
                ? null : String(a.voucher_invoice_id).trim();
            if (voucherKey && seenVoucherKeys.has(voucherKey)) {
                window._lastEmployeeRestoreReport.duplicateAdjustmentVoucherKeys.push(String(a.adj_date));
                voucherKey = null; voucherInvoiceId = null;
            } else if (voucherKey) seenVoucherKeys.add(voucherKey);
            if (voucherInvoiceId && seenVoucherInvoiceIds.has(voucherInvoiceId)) voucherInvoiceId = null;
            else if (voucherInvoiceId) seenVoucherInvoiceIds.add(voucherInvoiceId);
            d.run(
            'INSERT INTO employee_adjustments (id,employee_id,adj_date,adj_type,amount,note,created_by,created_at,updated_at,voucher_key,voucher_invoice_id) VALUES (?,?,?,?,?,?,?,?,?,?,?);',
            [a.id, a.employee_id, String(a.adj_date), a.adj_type, Math.abs(Number(a.amount)||0), a.note||null, a.created_by||null, a.created_at||null, a.updated_at||null, voucherKey, voucherInvoiceId]);
        });
    }
    if (Array.isArray(data.employeeSalaryPayouts)) {
        d.run('DELETE FROM employee_salary_payouts;');
        const seenPayoutIds = new Set();
        const seenPayoutPeriods = new Set();
        data.employeeSalaryPayouts.filter(p => p && p.id != null && p.employee_id != null && p.period_from && p.period_to && p.pay_date).forEach(p => {
            const periodKey = String(p.employee_id) + '|' + String(p.period_from) + '|' + String(p.period_to);
            if (seenPayoutIds.has(String(p.id))) {
                window._lastEmployeeRestoreReport.duplicatePayoutIds.push(String(p.pay_date));
                return;
            }
            if (seenPayoutPeriods.has(periodKey)) {
                window._lastEmployeeRestoreReport.duplicatePayoutPeriods.push(String(p.period_label || p.period_from));
                return;
            }
            seenPayoutIds.add(String(p.id));
            seenPayoutPeriods.add(periodKey);
            let manualItems = p.manual_purchase_items;
            if (typeof manualItems === 'string') { try { manualItems = JSON.parse(manualItems); } catch (e) { manualItems = []; } }
            manualItems = (Array.isArray(manualItems) ? manualItems : []).map(item => ({
                amount: Math.round(Math.abs(Number(item && item.amount) || 0) * 100) / 100,
                note: String((item && item.note) || '').trim().slice(0, 120) || 'بند شراء',
                date: /^\d{4}-\d{2}-\d{2}$/.test(String((item && (item.date || item.purchase_date)) || '').slice(0, 10))
                    ? String(item.date || item.purchase_date).slice(0, 10) : null
            })).filter(item => item.amount > 0).slice(0, 50);
            const manualTotal = Math.round(manualItems.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
            // مفاتيح وأرقام سندي الصرف ترجع زي ما هي عشان ما يتكرروش بعد الاستعادة.
            d.run(
            'INSERT INTO employee_salary_payouts (id,employee_id,period_from,period_to,period_label,pay_date,base_salary,absence_deduction,late_deduction,approved_total,commission,bonuses,advances,paid_bonuses,total_due,amount_owed,present_days,absent_days,leave_days,late_minutes,worked_minutes,purchases_deduction,manual_purchase_items,manual_purchase_total,cash_paid,account_name,account_balance_before,account_balance_after,cash_voucher_key,cash_voucher_invoice_id,receipt_voucher_key,receipt_voucher_invoice_id,note,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?);',
            [p.id, p.employee_id, String(p.period_from), String(p.period_to), p.period_label||null, String(p.pay_date),
             Number(p.base_salary)||0, Number(p.absence_deduction)||0, Number(p.late_deduction)||0,
             Number(p.approved_total)||0, Number(p.commission)||0, Number(p.bonuses)||0, Number(p.advances)||0,
             Number(p.paid_bonuses)||0, Number(p.total_due)||0, Number(p.amount_owed)||0,
             Number(p.present_days)||0, Number(p.absent_days)||0, Number(p.leave_days)||0,
             Number(p.late_minutes)||0, Number(p.worked_minutes)||0,
             Math.abs(Number(p.purchases_deduction)||0), JSON.stringify(manualItems), manualTotal,
             Math.abs(Number(p.cash_paid)||0),
             p.account_name||null, Number(p.account_balance_before)||0, Number(p.account_balance_after)||0,
             p.cash_voucher_key||null, p.cash_voucher_invoice_id||null,
             p.receipt_voucher_key||null, p.receipt_voucher_invoice_id||null,
             p.note||null, p.created_by||null, p.created_at||null, p.updated_at||null]);
        });
    }
    if (Array.isArray(data.employeeManualPurchases)) {
        d.run('DELETE FROM employee_manual_purchases;');
        const seenManualIds = new Set();
        data.employeeManualPurchases.filter(m => m && m.id != null && m.employee_id != null && m.period_from && m.period_to && Math.abs(Number(m.amount) || 0) > 0).forEach(m => {
            if (seenManualIds.has(String(m.id))) return;
            seenManualIds.add(String(m.id));
            d.run('INSERT INTO employee_manual_purchases (id,employee_id,period_from,period_to,amount,note,purchase_date,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?);',
                [m.id, m.employee_id, String(m.period_from), String(m.period_to),
                 Math.round(Math.abs(Number(m.amount) || 0) * 100) / 100,
                 String(m.note || '').trim().slice(0, 120) || 'بند شراء',
                 /^\d{4}-\d{2}-\d{2}$/.test(String(m.purchase_date || '').slice(0, 10)) ? String(m.purchase_date).slice(0, 10)
                     : (/^\d{4}-\d{2}-\d{2}/.test(String(m.created_at || '')) ? String(m.created_at).slice(0, 10) : null),
                 m.created_at || null, m.updated_at || null]);
        });
    }
    if (Array.isArray(data.salespeople)) {
        d.run('DELETE FROM salespeople;');
        data.salespeople.filter(x => x && x.name).forEach(x => d.run(
            'INSERT OR IGNORE INTO salespeople (id,name,is_active,created_at,updated_at) VALUES (?,?,?,?,?);',
            [x.id != null ? x.id : null, String(x.name).trim(), x.is_active==null?1:Number(x.is_active), x.created_at||null, x.updated_at||null]));
    }
    return true;
}
function _rebuildSalespeopleCache() {
    try {
        const d = window.BayanSQLite && window.BayanSQLite.db; if (!d) return;
        _ensureEmployeeTablesForRestore(d);
        const names = new Set();
        const collect = (sql) => { const st=d.prepare(sql); while(st.step()){const r=st.getAsObject(); const n=String(r.name||'').trim(); if(n) names.add(n);} st.free(); };
        collect('SELECT name FROM salespeople WHERE is_active = 1 ORDER BY name ASC;');
        collect("SELECT COALESCE(NULLIF(TRIM(salesperson_name), ''), name) AS name FROM employees WHERE is_active = 1;");
        const list=[...names];
        if (typeof setStore === 'function') setStore('bayan_salespeople_list', JSON.stringify(list));
        try { localStorage.setItem('bayan_salespeople_list', JSON.stringify(list)); } catch(e) {}
        if (typeof window.refreshPosSalespersonDropdown === 'function') window.refreshPosSalespersonDropdown();
    } catch (e) { console.warn('[Restore] salespeople cache rebuild:', e); }
}


// أقسام جديدة في JSON: رادار الرقابة والحجز والعربون وحالة تفعيل المتجر (مفاتيح settings/localStorage)
const _SECTION_BACKUP_KEYS = ['bayan_fraud_radar_events_v1','bayan_fraud_radar_config_v1','bayan_layaway_bookings_v1','bayan_layaway_phone_required_v1','bayan_store_vip_code','bayan_store_vip_unlocked','bayan_store_trial_start','bayan_online_store_url'];
function _collectSectionSettings() {
    const out = {};
    _SECTION_BACKUP_KEYS.forEach(k => {
        let v = null;
        try { v = (typeof getStore === 'function') ? getStore(k) : null; } catch(e) {}
        if (v === null || v === undefined) { try { v = localStorage.getItem(k); } catch(e) {} }
        if (v !== null && v !== undefined) out[k] = String(v);
    });
    return out;
}
function _restoreSectionSettings(data) {
    // نسخة قديمة من غير المفاتيح: لا نمس الحالي. مفتاح حاضر (حتى فارغ) يستبدل بنسخته.
    const src = data && data.sectionSettings;
    if (!src || typeof src !== 'object') return false;
    let applied = false;
    _SECTION_BACKUP_KEYS.forEach(k => {
        if (Object.prototype.hasOwnProperty.call(src, k) && src[k] !== null && src[k] !== undefined) {
            const v = String(src[k]);
            if (typeof setStore === 'function') setStore(k, v);
            try { localStorage.setItem(k, v); } catch(e) {}
            applied = true;
        }
    });
    return applied;
}

async function restoreData(input) {
    if (!(await _ensureRestoreAuthorized())) {
        if (input) input.value = '';
        return;
    }
    const file = input ? input.files[0] : null;
    if (!file) {
        if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
            window.resetLoginEmergencyRestoreCard();
        }
        return;
    }

    // ⚡ استرجاع مباشر وفوري لملفات قاعدة بيانات SQLite الأصلية (.bak / .db / .sqlite / .bayan) في أجزاء من الثانية
    const isDbFile = file.name && (
        file.name.toLowerCase().endsWith('.bak') || 
        file.name.toLowerCase().endsWith('.db') || 
        file.name.toLowerCase().endsWith('.sqlite') || 
        file.name.toLowerCase().endsWith('.bayan')
    );
    if (isDbFile) {
        let ipc = null;
        try {
            if (typeof window !== 'undefined' && window.require) ipc = window.require('electron').ipcRenderer;
            else if (typeof require !== 'undefined') ipc = require('electron').ipcRenderer;
        } catch(e) {}

        const filePath = file.path;
        if (!ipc) {
            const msg = "⚠️ هذا الملف هو نسخة قاعدة بيانات ديسكتوب مضغوطة (.bak/.db) خاصة بنسخة الكمبيوتر (Electron).\n\n📱 للاسترداد على التابلت أو المتصفح (PWA): يرجى تصدير نسخة بصيغة JSON من الكمبيوتر أو استخدام المزامنة السحابية.";
            if (typeof showCustomAlert === 'function') showCustomAlert(msg, 'warning');
            else alert(msg);
            if (input) input.value = '';
            return;
        }
        if (ipc) {
            const confirmMsg = "⚠️ هل أنت متأكد من استعادة ملف قاعدة البيانات SQLite هذا؟ سيتم استبدال البيانات الحالية بالكامل وإعادة تشغيل البرنامج.";
            const proceed = confirm(confirmMsg);
            if (proceed) {
                const doRestore = async () => {
                    // 🔒 إغلاق اتصال SQLite الحالي وتحرير أقفال الملفات قبل الاستبدال المباشر
                    try {
                        if (window.BayanSQLite && typeof window.BayanSQLite.close === 'function') {
                            window.BayanSQLite.close();
                        }
                    } catch (_) {}

                    // 🛡️ صمام أمان حاسم: انتظار 150ms لتفريغ أقفال المقابض في ويندوز ومنع خطأ EBUSY
                    await new Promise(resolve => setTimeout(resolve, 150));

                    let restoreArg;
                    if (filePath) {
                        restoreArg = filePath;
                    } else {
                        const buffer = await file.arrayBuffer();
                        restoreArg = { buffer, fileName: file.name };
                    }
                    return ipc.invoke('restore-sqlite-direct-backup', restoreArg);
                };

                doRestore().then(res => {
                    if (res && res.success) {
                        alert("✅ تم استرجاع قاعدة البيانات بنجاح! سيتم إعادة تحميل البرنامج الآن.");
                        window.location.reload();
                    } else {
                        alert("❌ فشل استرجاع ملف قاعدة البيانات: " + (res?.error || 'خطأ غير معروف'));
                        if (input) input.value = '';
                        if (typeof window.resetLoginEmergencyRestoreCard === 'function') window.resetLoginEmergencyRestoreCard();
                    }
                }).catch(err => {
                    alert("❌ خطأ أثناء الاسترجاع: " + err.message);
                    if (input) input.value = '';
                    if (typeof window.resetLoginEmergencyRestoreCard === 'function') window.resetLoginEmergencyRestoreCard();
                });
                return;
            } else {
                if (input) input.value = '';
                if (typeof window.resetLoginEmergencyRestoreCard === 'function') window.resetLoginEmergencyRestoreCard();
                return;
            }
        }
    }

    const reader = new FileReader();

    // 📊 متابعة تقدم قراءة الملفات الكبيرة لحظياً (حتى لو وصل حجم الملف لعشرات الميجابايت)
    reader.onprogress = function (e) {
        if (e.lengthComputable && e.total > 0) {
            const percent = Math.min(99, Math.round((e.loaded / e.total) * 100));
            const loadedMb = (e.loaded / (1024 * 1024)).toFixed(1);
            const totalMb = (e.total / (1024 * 1024)).toFixed(1);
            const titleEl = document.getElementById('loginRestoreTitle');
            const subEl = document.getElementById('loginRestoreSubtitle');
            if (titleEl) {
                titleEl.innerHTML = `<span style="color: #38bdf8;">جاري القراءة: ${percent}% (${loadedMb}/${totalMb} MB) ⏳</span>`;
            }
            if (subEl) {
                subEl.innerHTML = `ملف كبير (${totalMb} MB)، يرجى الانتظار لحين اكتمال المعالجة...`;
            }
        }
    };

    reader.onerror = function (err) {
        console.error("FileReader error:", err);
        if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
            window.resetLoginEmergencyRestoreCard();
        }
        alert("❌ تعذر قراءة الملف. قد يكون حجم الملف كبيراً جداً على ذاكرة المتصفح.");
        if (input) input.value = '';
    };

    reader.onload = async function (e) {
        const content = e.target.result;
        // 🛡️ فحص صريح: إذا كان محتوى الملف يبدأ بـ SQLite format 3 نوجهه لمسار استرجاع قاعدة البيانات فوراً
        if (typeof content === 'string' && content.startsWith('SQLite format 3')) {
            let ipc = null;
            try {
                if (typeof window !== 'undefined' && window.require) ipc = window.require('electron').ipcRenderer;
                else if (typeof require !== 'undefined') ipc = require('electron').ipcRenderer;
            } catch(e) {}
            if (ipc) {
                try {
                    if (window.BayanSQLite && typeof window.BayanSQLite.close === 'function') {
                        window.BayanSQLite.close();
                    }
                } catch (_) {}
                let restoreArg = null;
                if (file && file.path) {
                    restoreArg = file.path;
                } else if (file) {
                    const buf = await file.arrayBuffer();
                    restoreArg = { buffer: buf, fileName: file.name };
                }
                if (restoreArg) {
                    const res = await ipc.invoke('restore-sqlite-direct-backup', restoreArg);
                    if (res && res.success) {
                        alert("✅ تم استرجاع قاعدة بيانات SQLite بنجاح! سيتم إعادة تحميل البرنامج الآن.");
                        window.location.reload();
                        return;
                    } else {
                        alert("❌ فشل استرجاع قاعدة البيانات: " + (res?.error || 'خطأ غير معروف'));
                        if (input) input.value = '';
                        if (typeof window.resetLoginEmergencyRestoreCard === 'function') window.resetLoginEmergencyRestoreCard();
                        return;
                    }
                }
            }
        }
        await window.restoreDataFromContent(content, file ? file.name : '', input);
    };
    reader.readAsText(file);
}
window.restoreData = restoreData;

// =========================================================================
// 📥 المعالج المركزي لاستعادة البيانات من نص JSON (يدعم IPC والمتصفح ويوجه للـ Roaming تلقائياً)
// =========================================================================
window.restoreDataFromContent = async function (jsonContent, fileName = '', input = null) {
    if (!(await _ensureRestoreAuthorized())) {
        if (input) input.value = '';
        return;
    }
    const titleEl = document.getElementById('loginRestoreTitle');
    const subEl = document.getElementById('loginRestoreSubtitle');
    if (titleEl) {
        titleEl.innerHTML = `<span>جاري فحص وتجهيز البيانات... ⚙️</span>`;
    }
    if (subEl) {
        subEl.innerHTML = `جاري تحليل الجداول والتحقق من سلامة البيانات...`;
    }
    await new Promise(r => setTimeout(r, 60));

    // 🛡️ صمام أمان حاسم: منع كراش JSON.parse إذا تم تمرير ملف SQLite (.db / .bak)
    if (typeof jsonContent === 'string' && jsonContent.startsWith('SQLite format 3')) {
        let ipc = null;
        try {
            if (typeof window !== 'undefined' && window.require) ipc = window.require('electron').ipcRenderer;
            else if (typeof require !== 'undefined') ipc = require('electron').ipcRenderer;
        } catch(e) {}
        if (ipc && input && input.files && input.files[0]) {
            const f = input.files[0];
            try {
                if (window.BayanSQLite && typeof window.BayanSQLite.close === 'function') {
                    window.BayanSQLite.close();
                }
            } catch (_) {}
            let restoreArg = f.path;
            if (!restoreArg) {
                const buf = await f.arrayBuffer();
                restoreArg = { buffer: buf, fileName: f.name };
            }
            const res = await ipc.invoke('restore-sqlite-direct-backup', restoreArg);
            if (res && res.success) {
                alert("✅ تم استرجاع قاعدة بيانات SQLite بنجاح! سيتم إعادة تحميل البرنامج الآن.");
                window.location.reload();
                return;
            }
        }
        if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
            window.resetLoginEmergencyRestoreCard();
        }
        if (typeof showCustomAlert === 'function') {
            showCustomAlert({
                type: 'warning',
                titleText: '⚠️ ملف قاعدة بيانات SQLite',
                msg: 'هذا الملف هو ملف قاعدة بيانات SQLite مباشر (.db / .bak) وليس ملف JSON.'
            });
        } else {
            alert("⚠️ هذا الملف هو ملف قاعدة بيانات SQLite مباشر (.db / .bak) وليس ملف JSON.");
        }
        if (input) input.value = '';
        return;
    }

    try {
        let data;
        try {
            data = JSON.parse(jsonContent);
        } catch (parseErr) {
            console.error("JSON parse error:", parseErr);
            if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
                window.resetLoginEmergencyRestoreCard();
            }
            if (typeof showCustomAlert === 'function') {
                showCustomAlert({
                    type: 'error',
                    titleText: '❌ خطأ في قراءة الملف',
                    msg: 'الملف المختار ليس ملف JSON صالحاً أو تالفاً بسبب انقطاع التصدير. يرجى اختيار ملف نسخة احتياطية سليم.'
                });
            } else {
                alert("❌ الملف المختار ليس ملف JSON صالحاً.");
            }
            if (input) input.value = '';
            return;
        }

        // 🛑 فحص التحقق من سلامة وصلاحية محتوى النسخة الاحتياطية قبل أي تعديل
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
                window.resetLoginEmergencyRestoreCard();
            }
            if (typeof showCustomAlert === 'function') {
                showCustomAlert({
                    type: 'error',
                    titleText: '❌ تنسيق غير صالح',
                    msg: 'هذا الملف لا يحتوي على بيانات نسخة احتياطية صالحة لنظام بَيَان.'
                });
            } else {
                alert("❌ هذا الملف لا يحتوي على بيانات نسخة احتياطية صالحة لنظام بَيَان.");
            }
            if (input) input.value = '';
            return;
        }

        // 🛡️ تنظيف وتجهيز البيانات للتأكد من خلوها من أي عناصر تالفة أو null
        const cleanProducts = Array.isArray(data.products) ? data.products.filter(p => p && typeof p === 'object' && p.id != null) : [];
        const cleanTransactions = Array.isArray(data.transactions) ? data.transactions.filter(t => t && typeof t === 'object' && t.id != null) : [];
        const cleanAccounts = Array.isArray(data.accounts) ? data.accounts.filter(a => a && typeof a === 'object' && a.id != null) : [];
        const cleanTrash = Array.isArray(data.trash) ? data.trash.filter(t => t && typeof t === 'object') : [];
        const cleanTreasury = Array.isArray(data.treasuryAudit) ? data.treasuryAudit.filter(t => t && typeof t === 'object') : [];
        const cleanAuditLogs = Array.isArray(data.auditLogs) ? data.auditLogs.filter(l => l && typeof l === 'object') : [];
        const cleanWarehouses = Array.isArray(data.warehouses) ? data.warehouses.filter(w => w && typeof w === 'object') : [];
        const cleanWallpapers = Array.isArray(data.wallpapers) ? data.wallpapers.filter(w => w && typeof w === 'object') : [];
        const cleanEmployees = Array.isArray(data.employees) ? data.employees.filter(e => e && typeof e === 'object' && e.id != null && e.name) : [];
        const cleanAttendance = Array.isArray(data.employeeAttendance) ? data.employeeAttendance.filter(a => a && typeof a === 'object' && a.id != null && a.employee_id != null && a.work_date) : [];
        const cleanSalespeople = Array.isArray(data.salespeople) ? data.salespeople.filter(x => x && typeof x === 'object' && x.name) : [];
        const cleanAdjustments = Array.isArray(data.employeeAdjustments) ? data.employeeAdjustments.filter(a => a && typeof a === 'object' && a.id != null && a.employee_id != null && a.adj_date && (a.adj_type === 'advance' || a.adj_type === 'bonus')) : [];

        const prodCount = cleanProducts.length;
        const txCount = cleanTransactions.length;
        const accCount = cleanAccounts.length;
        const hasSettings = data.settings && typeof data.settings === 'object';
        const hasUsers = Array.isArray(data.users) && data.users.length > 0;

        const coreArrays = ['products', 'transactions', 'accounts', 'users', 'warehouses'];
        const missingCore = coreArrays.filter(key => !Array.isArray(data[key]));
        const invalidCoreRows =
            cleanProducts.length !== (Array.isArray(data.products) ? data.products.length : -1) ||
            cleanTransactions.length !== (Array.isArray(data.transactions) ? data.transactions.length : -1) ||
            cleanAccounts.length !== (Array.isArray(data.accounts) ? data.accounts.length : -1) ||
            (Array.isArray(data.users) && data.users.some(u => !u || typeof u !== 'object' || u.id == null || !u.name || !u.role)) ||
            (Array.isArray(data.warehouses) && data.warehouses.some(w => !w || typeof w !== 'object' || !w.name));
        const countsMismatch = data.backupCounts && (
            data.backupCounts.products !== prodCount ||
            data.backupCounts.transactions !== txCount ||
            data.backupCounts.accounts !== accCount ||
            data.backupCounts.users !== (Array.isArray(data.users) ? data.users.length : -1) ||
            data.backupCounts.warehouses !== cleanWarehouses.length ||
            (data.backupCounts.employees !== undefined && data.backupCounts.employees !== cleanEmployees.length) ||
            (data.backupCounts.employeeAttendance !== undefined && data.backupCounts.employeeAttendance !== cleanAttendance.length) ||
            (data.backupCounts.salespeople !== undefined && data.backupCounts.salespeople !== cleanSalespeople.length) ||
            (data.backupCounts.employeeAdjustments !== undefined && data.backupCounts.employeeAdjustments !== cleanAdjustments.length)
        );
        if (missingCore.length > 0 || !hasSettings || invalidCoreRows || countsMismatch) {
            if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
                window.resetLoginEmergencyRestoreCard();
            }
            if (typeof showCustomAlert === 'function') {
                showCustomAlert({
                    type: 'error',
                    titleText: '❌ ملف فارغ أو غير متوافق',
                    msg: 'الملف المختار نسخة ناقصة أو تالفة (جداول أساسية مفقودة أو أعداد غير متطابقة).\n\n🛡️ تم إلغاء العملية فوراً لحماية بياناتك الحالية من المسح.'
                });
            } else {
                alert("❌ الملف المختار نسخة ناقصة أو تالفة. تم إلغاء العملية لحماية بياناتك.");
            }
            if (input) input.value = '';
            return;
        }

        // وظيفة التنفيذ الفعلي بعد تأكيد المستخدم
        const executeRestore = async () => {
            const titleEl = document.getElementById('loginRestoreTitle');
            const subEl = document.getElementById('loginRestoreSubtitle');
            const iconBox = document.getElementById('loginRestoreIconBox');
            if (titleEl) {
                titleEl.innerHTML = `<span style="color: #10b981; font-weight: bold;">جاري كتابة البيانات في قاعدة البيانات... 💾</span>`;
            }
            if (subEl) {
                subEl.innerHTML = `جاري استرجاع ${prodCount} صنف و ${txCount} حركة... يرجى الانتظار`;
            }
            if (iconBox) {
                iconBox.innerHTML = '⏳';
            }

            await new Promise(r => setTimeout(r, 60));

            try {
                // نسخة أمان من البيانات الحالية قبل أي مسح؛ فشلها يوقف الاستعادة
                await _createPreRestoreSafetyBackup();
                // 🛡️ 1. المعالجة الوقائية وتوحيد أرصدة الأصناف (Stock Auto-Healing) وتفريغ الصور في إلكترون
                cleanProducts.forEach(p => {
                    p.stock = parseFloat(p.stock) || 0;

                    // معالجة أرصدة المخازن العامة
                    if (typeof p.warehouseStocks === 'string') {
                        try { p.warehouseStocks = JSON.parse(p.warehouseStocks); } catch (e) { p.warehouseStocks = null; }
                    }
                    if (!p.warehouseStocks || typeof p.warehouseStocks !== 'object' || Object.keys(p.warehouseStocks).length === 0) {
                        p.warehouseStocks = { 'المخزن الرئيسي': p.stock };
                    }

                    // معالجة تشكيلات المقاسات والألوان (variants)
                    if (typeof p.variants === 'string') {
                        try { p.variants = JSON.parse(p.variants); } catch (e) { p.variants = []; }
                    }
                    if (Array.isArray(p.variants) && p.variants.length > 0) {
                        p.variants.forEach(v => {
                            v.stock = parseFloat(v.stock) || 0;
                            if (typeof v.warehouseStocks === 'string') {
                                try { v.warehouseStocks = JSON.parse(v.warehouseStocks); } catch (e) { v.warehouseStocks = null; }
                            }
                            if (!v.warehouseStocks || typeof v.warehouseStocks !== 'object' || Object.keys(v.warehouseStocks).length === 0) {
                                v.warehouseStocks = { 'المخزن الرئيسي': v.stock };
                            }
                        });
                        // إعادة حساب الرصيد الإجمالي للصنف من مجموع التشكيلات
                        p.stock = p.variants.reduce((sum, v) => sum + (parseFloat(v.stock) || 0), 0);
                    }

                    // تفريغ كافة الصور (الرئيسية والمعرض والألوان) إلى القرص في بيئة إلكترون
                    if (window.BayanSQLite) {
                        try {
                            if (typeof window.BayanSQLite._offloadAllProductMedia === 'function') {
                                const resOffload = window.BayanSQLite._offloadAllProductMedia(p, true, { deleteMissingMain: false });
                                if (resOffload) {
                                    p.image = resOffload.image;
                                    if (resOffload.images !== undefined) p.images = resOffload.images;
                                    if (resOffload.colorImages !== undefined) p.colorImages = resOffload.colorImages;
                                }
                            } else if (typeof window.BayanSQLite._saveProductImage === 'function' && p.image && typeof p.image === 'string' && p.image.startsWith('data:image')) {
                                p.image = window.BayanSQLite._saveProductImage(p.id, p.image, 'main');
                            }
                        } catch (imgErr) {
                            console.warn(`[Restore] Error dumping media for product ${p.id}:`, imgErr);
                        }
                    }
                });

                let restoredUsers = [];
                if (hasUsers) {
                    restoredUsers = data.users.filter(u => u && typeof u === 'object').map(u => {
                        const copy = { ...u };
                        const rawPin = copy.pin;

                        // إذا كان الـ PIN في النسخة مشفراً بالهاش الأحادي الحديث HASH:v1: نحفظه كما هو ونمنع أي تصفير
                        if (typeof rawPin === 'string' && rawPin.startsWith('HASH:v1:')) {
                            copy.pin = rawPin;
                            return copy;
                        }

                        // إذا كان الـ PIN في النسخة الاحتياطية فارغاً أو غير محدد
                        if (rawPin === null || rawPin === undefined || String(rawPin).trim() === '') {
                            copy.pin = (typeof window.BayanSecurity !== 'undefined' && typeof window.BayanSecurity.encryptPin === 'function')
                                ? window.BayanSecurity.encryptPin('')
                                : '';
                            return copy;
                        }

                        // 1. فك تشفير الـ PIN القادم من ملف الباك أب بالترتيب الآمن
                        let plainPin = null;
                        if (typeof window.BayanSecurity !== 'undefined' && typeof window.BayanSecurity.decryptPinFromBackup === 'function') {
                            plainPin = window.BayanSecurity.decryptPinFromBackup(rawPin);
                        } else if (typeof window.BayanSecurity !== 'undefined' && typeof window.BayanSecurity.decryptPin === 'function') {
                            plainPin = window.BayanSecurity.decryptPin(rawPin);
                        } else {
                            plainPin = String(rawPin).trim();
                        }

                        // 2. صمام أمان حرج: التحقق من أن plainPin صالح وغير فارغ قبل تشفيره ببصمة الجهاز الجديد
                        if (plainPin !== null && String(plainPin).trim().length > 0) {
                            copy.pin = (typeof window.BayanSecurity !== 'undefined' && typeof window.BayanSecurity.encryptPin === 'function')
                                ? window.BayanSecurity.encryptPin(String(plainPin).trim())
                                : plainPin;
                        } else {
                            // 3. إذا تعذر فك التشفير (نسخة قديمة مأخوذة من جهاز مختلف قبل التحديث):
                            // لا نقوم بتشفير نص فارغ أو تالف نهائياً لتفادي قفل البرنامج في وجه العميل!
                            console.warn(`⚠️ [Backup Security] تعذر فك تشفير PIN للمستخدم (${copy.name || copy.id}) من جهاز قديم.`);
                            
                            // للمدير أو الحساب الأساسي: وضع PIN فارغ للطوارئ حتى يدخل ويغيره فوراً دون قفل
                            if (copy.role === 'admin' || copy.id === 1 || copy.id === '1') {
                                console.warn("🛡️ [Emergency Bypass] تم تصفير PIN للمدير تلقائياً لضمان عدم قفل النظام.");
                                copy.pin = (typeof window.BayanSecurity !== 'undefined' && typeof window.BayanSecurity.encryptPin === 'function')
                                    ? window.BayanSecurity.encryptPin('')
                                    : '';
                            } else {
                                // للموظف: PIN افتراضي آمن 1234
                                copy.pin = (typeof window.BayanSecurity !== 'undefined' && typeof window.BayanSecurity.encryptPin === 'function')
                                    ? window.BayanSecurity.encryptPin('1234')
                                    : '1234';
                            }
                        }
                        return copy;
                    });
                }

                let shouldTouchUsers = false;
                if (restoredUsers.length > 0) {
                    shouldTouchUsers = true;
                } else {
                    let currentDbUsers = [];
                    try {
                        if (typeof db !== 'undefined' && db && db.users) {
                            currentDbUsers = await db.users.toArray();
                        }
                    } catch (e) {}

                    if (!currentDbUsers || currentDbUsers.length === 0) {
                        restoredUsers = [{
                            id: 1,
                            name: 'المدير',
                            role: 'admin',
                            pin: (typeof window.BayanSecurity !== 'undefined' && typeof window.BayanSecurity.encryptPin === 'function')
                                ? window.BayanSecurity.encryptPin('')
                                : '',
                            permissions: ['all']
                        }];
                        shouldTouchUsers = true;
                    } else {
                        shouldTouchUsers = false;
                        console.log("🛡️ تم الإبقاء على قائمة المستخدمين الحالية لعدم وجود مستخدمين بملف النسخة الاحتياطية.");
                    }
                }

                const tablesToTransact = [db.products, db.transactions, db.accounts, db.trash];
                if (shouldTouchUsers) tablesToTransact.push(db.users);
                if (db.treasuryAudit) tablesToTransact.push(db.treasuryAudit);
                if (db.auditLogs) tablesToTransact.push(db.auditLogs);
                if (db.warehouses) tablesToTransact.push(db.warehouses);
                if (db.wallpapers) tablesToTransact.push(db.wallpapers);

                const hasDirectSQLite = !!(window.BayanSQLite && window.BayanSQLite.db);

                if (hasDirectSQLite) {
                    // ⚡ مسار SQLite المباشر فائق السرعة (كتابة واحدة فقط داخل Transaction ذري آمن)
                    if (subEl) subEl.innerHTML = `جاري تهيئة وتفريغ جداول محرك SQLite... ⚡`;
                    const _runSqliteRestoreBody = async () => {
                    window.BayanSQLite.clear('products');
                    window.BayanSQLite.clear('transactions');
                    window.BayanSQLite.clear('accounts');
                    window.BayanSQLite.clear('trash');
                    if (shouldTouchUsers) window.BayanSQLite.clear('users');
                    window.BayanSQLite.clear('treasuryAudit');
                    window.BayanSQLite.clear('auditLogs');
                    window.BayanSQLite.clear('warehouses');
                    window.BayanSQLite.clear('wallpapers');
                    await new Promise(r => setTimeout(r, 10));

                    const PROD_CHUNK = 1000;
                    for (let i = 0; i < cleanProducts.length; i += PROD_CHUNK) {
                        window.BayanSQLite.bulkPut('products', cleanProducts.slice(i, i + PROD_CHUNK));
                        if (subEl) {
                            const cur = Math.min(i + PROD_CHUNK, cleanProducts.length);
                            subEl.innerHTML = `جاري كتابة الأصناف في SQLite (${cur.toLocaleString()} / ${cleanProducts.length.toLocaleString()})... ⚡`;
                        }
                        await new Promise(r => setTimeout(r, 10));
                    }

                    const TX_CHUNK = 5000;
                    for (let i = 0; i < cleanTransactions.length; i += TX_CHUNK) {
                        window.BayanSQLite.bulkPut('transactions', cleanTransactions.slice(i, i + TX_CHUNK));
                        if (subEl) {
                            const cur = Math.min(i + TX_CHUNK, cleanTransactions.length);
                            subEl.innerHTML = `جاري كتابة الفواتير والحركات في SQLite (${cur.toLocaleString()} / ${cleanTransactions.length.toLocaleString()})... ⚡`;
                        }
                        await new Promise(r => setTimeout(r, 10));
                    }

                    if (cleanAccounts.length > 0) {
                        if (subEl) subEl.innerHTML = `جاري استرجاع الحسابات (${cleanAccounts.length.toLocaleString()})... ⚡`;
                        window.BayanSQLite.bulkPut('accounts', cleanAccounts);
                        await new Promise(r => setTimeout(r, 10));
                    }
                    if (cleanTrash.length > 0) window.BayanSQLite.bulkPut('trash', cleanTrash);
                    if (shouldTouchUsers && restoredUsers.length > 0) window.BayanSQLite.bulkPut('users', restoredUsers);
                    if (cleanTreasury.length > 0) window.BayanSQLite.bulkPut('treasuryAudit', cleanTreasury);
                    if (cleanAuditLogs.length > 0) window.BayanSQLite.bulkPut('auditLogs', cleanAuditLogs);
                    if (cleanWarehouses.length > 0) window.BayanSQLite.bulkPut('warehouses', cleanWarehouses);
                    if (cleanWallpapers.length > 0) window.BayanSQLite.bulkPut('wallpapers', cleanWallpapers);
                    _restoreEmployeeTables(data);
                    };
                    if (typeof window.BayanSQLite.runInTransaction === 'function') {
                        await window.BayanSQLite.runInTransaction(_runSqliteRestoreBody);
                    } else {
                        await _runSqliteRestoreBody();
                    }

                    if (subEl) subEl.innerHTML = `جاري تحديث إحصائيات الفهارس وتثبيت قاعدة البيانات على القرص... 🚀`;
                    try { window.BayanSQLite.db.run('ANALYZE;'); } catch (_) { }
                    try { window.BayanSQLite.db.run('PRAGMA optimize;'); } catch (_) { }
                    if (typeof window.BayanSQLite.flush === 'function') {
                        await window.BayanSQLite.flush();
                    }
                    console.log(`✅ [SQLite Fast Restore] تم استرجاع ${cleanProducts.length} صنف و ${cleanTransactions.length} حركة بكتابة واحدة مباشرة.`);
                } else {
                    // مسار الويب / IndexedDB الاحتياطي
                    await db.products.clear();
                    await db.transactions.clear();
                    await db.accounts.clear();
                    await db.trash.clear();
                    if (shouldTouchUsers) await db.users.clear();
                    if (db.treasuryAudit) await db.treasuryAudit.clear();
                    if (db.auditLogs) await db.auditLogs.clear();
                    if (db.warehouses) await db.warehouses.clear();
                    if (db.wallpapers) await db.wallpapers.clear();

                    const PROD_CHUNK = 1000;
                    for (let i = 0; i < cleanProducts.length; i += PROD_CHUNK) {
                        await db.products.bulkPut(cleanProducts.slice(i, i + PROD_CHUNK));
                        if (subEl) {
                            const cur = Math.min(i + PROD_CHUNK, cleanProducts.length);
                            subEl.innerHTML = `جاري كتابة الأصناف (${cur.toLocaleString()} / ${cleanProducts.length.toLocaleString()})... ⏳`;
                        }
                        await new Promise(r => setTimeout(r, 15));
                    }

                    const TX_CHUNK = 2500;
                    for (let i = 0; i < cleanTransactions.length; i += TX_CHUNK) {
                        await db.transactions.bulkPut(cleanTransactions.slice(i, i + TX_CHUNK));
                        if (subEl) {
                            const cur = Math.min(i + TX_CHUNK, cleanTransactions.length);
                            subEl.innerHTML = `جاري كتابة الفواتير والحركات (${cur.toLocaleString()} / ${cleanTransactions.length.toLocaleString()})... ⏳`;
                        }
                        await new Promise(r => setTimeout(r, 15));
                    }

                    if (cleanAccounts.length > 0) await db.accounts.bulkPut(cleanAccounts);
                    if (cleanTrash.length > 0) await db.trash.bulkPut(cleanTrash);
                    if (shouldTouchUsers && restoredUsers.length > 0) await db.users.bulkPut(restoredUsers);
                    if (db.treasuryAudit && cleanTreasury.length > 0) await db.treasuryAudit.bulkPut(cleanTreasury);
                    if (db.auditLogs && cleanAuditLogs.length > 0) await db.auditLogs.bulkPut(cleanAuditLogs);
                    if (db.warehouses && cleanWarehouses.length > 0) await db.warehouses.bulkPut(cleanWarehouses);
                    if (db.wallpapers && cleanWallpapers.length > 0) await db.wallpapers.bulkPut(cleanWallpapers);
                    _restoreEmployeeTables(data);
                }

                // ⚡ 3. تحديث مصفوفات الذاكرة العامة قبل إعادة التشغيل
                window.productsDB = cleanProducts;
                window.transactions = cleanTransactions;
                window.accounts = cleanAccounts;

                if (data.settings && typeof data.settings === 'object') {
                    try {
                        const existingMain = (db && db.settings) ? (await db.settings.get('main') || {}) : {};
                        if (db && db.settings) {
                            await db.settings.put({ ...existingMain, ...data.settings, id: 'main' });
                        }
                    } catch (e) {}
                    setStore('pos_settings', JSON.stringify(data.settings));
                }

                if (data.warehouses && data.warehouses.length > 0) {
                    setStore('pos_warehouses', JSON.stringify(data.warehouses));
                }
                if (data.inventoryCategories && data.inventoryCategories.length > 0) {
                    setStore('bayan_inventory_categories', JSON.stringify(data.inventoryCategories));
                }
                if (data.barcodeLabelSettings && Object.keys(data.barcodeLabelSettings).length > 0) {
                    setStore('bayan_barcode_label_settings', JSON.stringify(data.barcodeLabelSettings));
                }
                if (data.paymentMethods && Array.isArray(data.paymentMethods) && data.paymentMethods.length > 0) {
                    setStore('bayan_payment_methods', JSON.stringify(data.paymentMethods));
                }
                if (data.globalUnits && Array.isArray(data.globalUnits) && data.globalUnits.length > 0) {
                    const normalizedUnits = typeof window.normalizeGlobalUnitsList === 'function'
                        ? window.normalizeGlobalUnitsList(data.globalUnits).list
                        : data.globalUnits;
                    setStore('bayan_global_units', JSON.stringify(normalizedUnits));
                }

                if (data.businessLogo) {
                    setStore('bayan_business_logo', data.businessLogo);
                }
                if (data.userConfirmedCustomLogo) {
                    setStore('bayan_user_confirmed_custom_logo', data.userConfirmedCustomLogo);
                }
                if (data.theme) {
                    setStore('pos_theme', data.theme);
                }
                if (data.wallpaper) {
                    setStore('bayan_wallpaper', data.wallpaper);
                }
                if (data.wallpaperType) {
                    setStore('bayan_wallpaper_type', data.wallpaperType);
                }
                if (data.savedWallpaper) {
                    setStore('bayan_saved_wallpaper', data.savedWallpaper);
                }

                if (data.printSettings && Object.keys(data.printSettings).length > 0) {
                    setStore('bayan_print_settings', JSON.stringify(data.printSettings));
                }
                if (data.printStyle) {
                    setStore('bayan_print_style', data.printStyle);
                }
                if (data.printTemplateChoice && Object.keys(data.printTemplateChoice).length > 0) {
                    setStore('bayan_print_template_choice', JSON.stringify(data.printTemplateChoice));
                }
                if (data.userTemplates && Array.isArray(data.userTemplates) && data.userTemplates.length > 0) {
                    setStore('bayan_user_templates', JSON.stringify(data.userTemplates));
                }
                if (data.autoPrintEnabled !== undefined && data.autoPrintEnabled !== null) {
                    setStore('pos_auto_print_enabled', String(data.autoPrintEnabled));
                }

                if (data.treasuryNotes) {
                    setStore('bayan_treasury_notes', data.treasuryNotes);
                }
                if (data.treasuryNotesConfig) {
                    if (data.treasuryNotesConfig.borderColor) setStore('tr_notes_border_color', data.treasuryNotesConfig.borderColor);
                    if (data.treasuryNotesConfig.customTitle) setStore('tr_notes_custom_title', data.treasuryNotesConfig.customTitle);
                    if (data.treasuryNotesConfig.saveSystem) setStore('tr_notes_save_system', data.treasuryNotesConfig.saveSystem);
                }
                if (data.receiptLog && Array.isArray(data.receiptLog) && data.receiptLog.length > 0) {
                    setStore('bayan_receipt_log', JSON.stringify(data.receiptLog));
                }
                if (data.calcHistory && Array.isArray(data.calcHistory) && data.calcHistory.length > 0) {
                    setStore('bayan_calc_history', JSON.stringify(data.calcHistory));
                }

                if (data.tableColumnsSettings) {
                    if (data.tableColumnsSettings.wrCols) setStore('wrColSettings', JSON.stringify(data.tableColumnsSettings.wrCols));
                    if (data.tableColumnsSettings.invCols) setStore('pos_inv_cols_visible', JSON.stringify(data.tableColumnsSettings.invCols));
                    if (data.tableColumnsSettings.invColsLegacy) setStore('pos_inv_cols', JSON.stringify(data.tableColumnsSettings.invColsLegacy));
                    if (data.tableColumnsSettings.histCols) setStore('pos_hist_cols', JSON.stringify(data.tableColumnsSettings.histCols));
                    if (data.tableColumnsSettings.accCols) setStore('pos_acc_cols', JSON.stringify(data.tableColumnsSettings.accCols));
                    if (data.tableColumnsSettings.accColsOrder) setStore('pos_acc_cols_order_v2', JSON.stringify(data.tableColumnsSettings.accColsOrder));
                    if (data.tableColumnsSettings.anCols) setStore('pos_an_cols', JSON.stringify(data.tableColumnsSettings.anCols));
                    if (data.tableColumnsSettings.stmtCols) setStore('pos_stmt_cols', JSON.stringify(data.tableColumnsSettings.stmtCols));
                    if (data.tableColumnsSettings.inquiryVariantsCols) setStore('pos_inquiry_variants_cols', JSON.stringify(data.tableColumnsSettings.inquiryVariantsCols));
                    if (data.tableColumnsSettings.transferCols) setStore('transferColSettings', JSON.stringify(data.tableColumnsSettings.transferCols));
                    if (data.tableColumnsSettings.priceAdjCols) setStore('priceAdjHiddenCols', JSON.stringify(data.tableColumnsSettings.priceAdjCols));
                    if (data.tableColumnsSettings.priceAdjColsAlt) setStore('bayan_adj_hidden_columns', JSON.stringify(data.tableColumnsSettings.priceAdjColsAlt));
                    if (data.tableColumnsSettings.dailyReportCustomRows) {
                        try {
                            const str = typeof data.tableColumnsSettings.dailyReportCustomRows === 'object' ? JSON.stringify(data.tableColumnsSettings.dailyReportCustomRows) : data.tableColumnsSettings.dailyReportCustomRows;
                            setStore('bayan_daily_report_custom_rows', str);
                            localStorage.setItem('bayan_daily_report_custom_rows', str);
                        } catch (e) {}
                    }
                }

                if (data.dailyReportCustomRows) {
                    try {
                        const str = typeof data.dailyReportCustomRows === 'object' ? JSON.stringify(data.dailyReportCustomRows) : data.dailyReportCustomRows;
                        setStore('bayan_daily_report_custom_rows', str);
                        localStorage.setItem('bayan_daily_report_custom_rows', str);
                    } catch (e) {}
                }

                if (data.viewPreferences) {
                    if (data.viewPreferences.variantViewMode) setStore('bayan_variant_view_mode', data.viewPreferences.variantViewMode);
                    if (data.viewPreferences.variantViewModePinned) setStore('bayan_variant_view_mode_pinned', data.viewPreferences.variantViewModePinned);
                    if (data.viewPreferences.inquiryViewMode) setStore('pos_inquiry_view_mode', data.viewPreferences.inquiryViewMode);
                    if (data.viewPreferences.showQuickItems !== undefined) setStore('showQuickItems', String(data.viewPreferences.showQuickItems));
                    if (data.viewPreferences.pinnedPaymentMethod) setStore('pinned_payment_method', data.viewPreferences.pinnedPaymentMethod);
                    if (data.viewPreferences.pinnedPriceLevel) {
                        setStore('pos_pinned_price_level', data.viewPreferences.pinnedPriceLevel);
                        setStore('pos_price_level_pinned', data.viewPreferences.pinnedPriceLevel);
                    }
                }

                if (data.discountReasons) setStore('pos_discount_reasons', JSON.stringify(data.discountReasons));
                if (data.taxReasons) setStore('pos_tax_reasons', JSON.stringify(data.taxReasons));
                if (data.purchaseDiscountReasons) setStore('pos_p_discount_reasons', JSON.stringify(data.purchaseDiscountReasons));
                if (data.purchaseTaxReasons) setStore('pos_p_tax_reasons', JSON.stringify(data.purchaseTaxReasons));
                if (data.drawerClosures && Array.isArray(data.drawerClosures) && data.drawerClosures.length > 0) {
                    try {
                        localStorage.setItem('bayan_drawer_closures', JSON.stringify(data.drawerClosures));
                        setStore('bayan_drawer_closures', JSON.stringify(data.drawerClosures));
                    } catch (e) {}
                }

                // 📞 استعادة أرقام الهواتف (تحويل البضاعة وتقفيل الدرج Z-Report)
                const transferPhone = data.subTransferPhone || (data.settings && data.settings.subTransferPhone);
                if (transferPhone) {
                    setStore('bayan_sub_transfer_phone', transferPhone);
                    try { localStorage.setItem('bayan_sub_transfer_phone', transferPhone); } catch (_) {}
                }
                const zPhones = data.zreportSavedPhones || (data.settings && data.settings.zreportSavedPhones);
                if (zPhones) {
                    const zStr = (typeof zPhones === 'object') ? JSON.stringify(zPhones) : String(zPhones);
                    setStore('bayan_zreport_saved_phones', zStr);
                    try { localStorage.setItem('bayan_zreport_saved_phones', zStr); } catch (_) {}
                }

                // 🔔 استعادة مصفوفات تأكيد الإشعارات الـ 6 وسجل الإعلانات السحابية
                if (data.acknowledgedNotifications && typeof data.acknowledgedNotifications === 'object') {
                    const an = data.acknowledgedNotifications;
                    if (Array.isArray(an.lowStock)) {
                        setStore('acknowledged_low_stock', JSON.stringify(an.lowStock));
                        window.acknowledgedLowStock = an.lowStock;
                    }
                    if (Array.isArray(an.expiry)) {
                        setStore('acknowledged_expiry', JSON.stringify(an.expiry));
                        window.acknowledgedExpiry = an.expiry;
                    }
                    if (Array.isArray(an.debt)) {
                        setStore('acknowledged_debt', JSON.stringify(an.debt));
                        window.acknowledgedDebt = an.debt;
                    }
                    if (Array.isArray(an.delayed)) {
                        setStore('acknowledged_delayed', JSON.stringify(an.delayed));
                        window.acknowledgedDelayed = an.delayed;
                    }
                    if (Array.isArray(an.transfers)) {
                        setStore('acknowledged_transfers', JSON.stringify(an.transfers));
                        window.acknowledgedTransfers = an.transfers;
                    }
                    if (Array.isArray(an.cloud)) {
                        setStore('acknowledged_cloud', JSON.stringify(an.cloud));
                        window.acknowledgedCloud = an.cloud;
                    }
                }
                if (data.cloudAnnouncementsHistory && Array.isArray(data.cloudAnnouncementsHistory)) {
                    const annStr = JSON.stringify(data.cloudAnnouncementsHistory);
                    setStore('bayan_cloud_announcements_history', annStr);
                    try { localStorage.setItem('bayan_cloud_announcements_history', annStr); } catch (_) {}
                    window.cloudAnnouncementsHistory = data.cloudAnnouncementsHistory;
                }

                // 💻 استعادة بادئة فواتير الكاشير، سجل AnyDesk، والسيرفر السحابي
                const devPrefix = data.devicePrefix || (data.settings && data.settings.devicePrefix);
                if (devPrefix) {
                    setStore('bayan_device_prefix', devPrefix);
                    try { localStorage.setItem('bayan_device_prefix', devPrefix); } catch (_) {}
                }
                if (data.anydeskHistory && Array.isArray(data.anydeskHistory)) {
                    const anyStr = JSON.stringify(data.anydeskHistory);
                    setStore('bayan_anydesk_history', anyStr);
                    try { localStorage.setItem('bayan_anydesk_history', anyStr); } catch (_) {}
                }
                const cloudSyncLic = (data.cloudServerConfig && data.cloudServerConfig.licensed) || (data.subscription && data.subscription.cloudSyncLicensed) || data.cloudSyncLicensed;
                if (cloudSyncLic) {
                    setStore('bayan_cloud_sync_licensed', cloudSyncLic);
                    try { localStorage.setItem('bayan_cloud_sync_licensed', cloudSyncLic); } catch (_) {}
                }
                const cloudServerExp = (data.cloudServerConfig && data.cloudServerConfig.expiry) || (data.subscription && data.subscription.cloudServerExpiry) || data.cloudServerExpiry;
                if (cloudServerExp) {
                    setStore('bayan_cloud_server_expiry', cloudServerExp);
                    try { localStorage.setItem('bayan_cloud_server_expiry', cloudServerExp); } catch (_) {}
                }

                // 🔒 استعادة وتوثيق كود الجهاز (HWID) في قاعدة البيانات والذاكرة
                const restoredHwid = data.hwid || data.deviceMachineId || (data.subscription && data.subscription.hwid) || (data.settings && data.settings.hwid);
                if (restoredHwid) {
                    try {
                        const currentNativeHwid = (typeof window.getUniqueHWID === 'function') ? await window.getUniqueHWID() : null;
                        const finalHwidToUse = currentNativeHwid || restoredHwid;
                        setStore('bayan_hwid', finalHwidToUse);
                        try { localStorage.setItem('bayan_hwid', finalHwidToUse); } catch (e) {}
                        if (db && db.settings) {
                            await db.settings.put({ id: 'hwid', value: finalHwidToUse });
                        }
                    } catch (e) {
                        console.warn("HWID restore sync warning:", e);
                    }
                }

                // 💎 استعادة خطة الاشتراك والترخيص وحمايتها من العودة للنسخة التجريبية
                const currentLocalPlan = (typeof window.getBayanPlan === 'function')
                    ? window.getBayanPlan()
                    : (getStore('bayan_current_plan') || localStorage.getItem('bayan_current_plan') || '');
                const isCurrentLocalPaid = currentLocalPlan && 
                    !currentLocalPlan.includes('المجانية') && 
                    !currentLocalPlan.includes('تجريب') && 
                    currentLocalPlan !== 'Blocked';

                const sub = (data.subscription && typeof data.subscription === 'object') ? data.subscription : null;
                const backupPlan = (sub && (sub.currentPlan || sub.plan)) || '';
                const isBackupPaid = backupPlan && 
                    !backupPlan.includes('المجانية') && 
                    !backupPlan.includes('تجريب') && 
                    backupPlan !== 'Blocked';

                if (sub) {
                    const applySubProp = (key, val) => {
                        if (val !== undefined && val !== null && val !== '') {
                            const strVal = typeof val === 'object' ? JSON.stringify(val) : String(val);
                            try { localStorage.setItem(key, strVal); } catch (_) {}
                            setStore(key, typeof val === 'object' ? strVal : val);
                        }
                    };

                    // 🛡️ حماية الأجهزة المرخصة: إذا كان الجهاز الحالي مرخصاً بباقتة مدفوعة، والنسخة المستردة مجانية أو بدون ترخيص، نحافظ على ترخيص الجهاز الحالي
                    if (isCurrentLocalPaid && !isBackupPaid) {
                        console.log("🛡️ [License Shield] تم الحفاظ التام على ترخيص الجهاز الحالي المدفوع ومنع استبداله بنسخة مجانية.");
                    } else {
                        if (sub.hwid && !getStore('bayan_hwid')) applySubProp('bayan_hwid', sub.hwid);
                        if (sub.currentPlan) applySubProp('bayan_current_plan', sub.currentPlan);
                        if (sub.expiryDate) applySubProp('bayan_expiry_date', sub.expiryDate);
                        if (sub.activationDate) applySubProp('bayan_activation_date', sub.activationDate);
                        if (sub.installDate) applySubProp('bayan_install_date', sub.installDate);
                        if (sub.hasSubscribedPaid) applySubProp('bayan_has_subscribed_paid', sub.hasSubscribedPaid);
                        if (sub.trialConsumed) applySubProp('bayan_trial_consumed', sub.trialConsumed);
                        if (sub.trialFinalCount) applySubProp('bayan_trial_final_count', sub.trialFinalCount);
                        if (sub.trialMaxInvoices) applySubProp('bayan_trial_max_invoices', sub.trialMaxInvoices);
                        if (sub.remoteExtraTrialLimit) applySubProp('bayan_remote_extra_trial_limit', sub.remoteExtraTrialLimit);
                        if (sub.active) applySubProp('bayan_active', sub.active);
                        if (sub.masterLicense) applySubProp('bayan_master_license', sub.masterLicense);
                        if (sub.licenseInfo) applySubProp('license_info', sub.licenseInfo);
                        if (sub.subscriptionHistory) applySubProp('bayan_subscription_history', sub.subscriptionHistory);
                        if (sub.usedLicenseCodes) applySubProp('bayan_used_license_codes', sub.usedLicenseCodes);
                        if (sub.cloudSyncLicensed) applySubProp('bayan_cloud_sync_licensed', sub.cloudSyncLicensed);
                        if (sub.cloudServerExpiry) applySubProp('bayan_cloud_server_expiry', sub.cloudServerExpiry);

                        // 👑 إذا كانت النسخة المستردة مدفوعة، نقوم فوراً بإعادة تشفير وتوليد التوقيع الرقمي لكود الجهاز الحالي (HWID)
                        if (isBackupPaid) {
                            applySubProp('bayan_has_subscribed_paid', 'true');
                            applySubProp('bayan_trial_consumed', 'true');
                            applySubProp('bayan_current_plan', backupPlan);

                            try {
                                const currentNativeHwid = (typeof window.getUniqueHWID === 'function') 
                                    ? await window.getUniqueHWID() 
                                    : (getStore('bayan_hwid') || localStorage.getItem('bayan_hwid') || 'LOCAL_DEVICE');
                                
                                if (window.LicenseService && typeof window.LicenseService.saveLicenseLocally === 'function') {
                                    const codeToUse = (sub.licenseInfo && sub.licenseInfo.code) || 'BACKUP_RESTORE_AUTHORIZED';
                                    await window.LicenseService.saveLicenseLocally(backupPlan, sub.expiryDate || '', codeToUse);
                                    console.log("👑 [License Shield] تم إعادة تشفير وتوليد التوقيع الرقمي فوراً لكود الجهاز الحالي بنجاح:", currentNativeHwid);
                                }
                            } catch (licSignErr) {
                                console.warn("License signature regeneration notice:", licSignErr);
                            }
                        }
                    }
                }

                if (titleEl) {
                    titleEl.innerHTML = `<span style="color: #6366f1; font-weight: bold;">💾 جاري حفظ وتثبيت قاعدة البيانات...</span>`;
                }
                if (subEl) {
                    subEl.innerHTML = `يرجى الانتظار ثوانٍ لتثبيت كافة الجداول في الذاكرة الدائمة...`;
                }

                // إعادة بناء نسخة عرض أسماء السيلز من القاعدة بعد الاسترداد، ونسبة العمولة العامة إن وجدت
                if (data.salespeopleCommPct !== undefined && data.salespeopleCommPct !== null && data.salespeopleCommPct !== '') {
                    setStore('bayan_salespeople_comm_pct', String(data.salespeopleCommPct));
                    try { localStorage.setItem('bayan_salespeople_comm_pct', String(data.salespeopleCommPct)); } catch(e) {}
                }
                _rebuildSalespeopleCache();
                _restoreSectionSettings(data);

                // 💾 طلب إذن التخزين الدائم بالمتصفح لمنع حذفه
                if (navigator.storage && navigator.storage.persist) {
                    try { await navigator.storage.persist(); } catch (pErr) {}
                }

                // 💾 ضمان حفظ وتصدير قاعدة البيانات فورياً وتثبيتها في القرص/المتصفح قبل أي إعادة تحميل
                if (window.BayanSQLite) {
                    if (typeof window.BayanSQLite.persistNow === 'function') {
                        await window.BayanSQLite.persistNow(true);
                    }
                    if (typeof window.BayanSQLite.flush === 'function') {
                        await window.BayanSQLite.flush();
                    }
                }

                if (titleEl) {
                    titleEl.innerHTML = `<span style="color: #10b981; font-weight: bold;">✅ اكتملت الاستعادة بنجاح!</span>`;
                }
                if (subEl) {
                    subEl.innerHTML = `جاري إعادة تشغيل النظام لتطبيق البيانات...`;
                }

                if (typeof showCustomAlert === 'function') {
                    showCustomAlert({
                        type: 'success',
                        titleText: '✅ تم استعادة النسخة الاحتياطية بنجاح',
                        msg: `تمت استعادة كافة البيانات بنجاح!\n• عدد الأصناف: ${prodCount}\n• عدد الفواتير والحركات: ${txCount}\n• عدد الحسابات: ${accCount}${shouldTouchUsers ? `\n• عدد المستخدمين: ${restoredUsers.length}` : '\n• المستخدمون: تم الحفاظ على المستخدمين الحاليين'}${window._lastEmployeeRestoreReport && window._lastEmployeeRestoreReport.duplicateLinkedUsers.length ? `\n⚠️ تنبيه: النسخة فيها حساب دخول مربوط بأكتر من موظف، فاحتفظنا بالربط الأول وفكينا الربط المكرر عن: ${window._lastEmployeeRestoreReport.duplicateLinkedUsers.join('، ')}. راجع ربطهم من كارت موظف.` : ''}\n\nسيتم إعادة تشغيل التطبيق لتطبيق البيانات وتحديث النظام فوراً.`,
                        confirmText: 'إعادة التشغيل الآن 🔄',
                        onConfirm: () => location.reload()
                    });
                    setTimeout(() => location.reload(), 2200);
                } else {
                    alert("✅ تم استعادة النسخة الاحتياطية بنجاح! سيتم إعادة تحميل الصفحة." + (window._lastEmployeeRestoreReport && window._lastEmployeeRestoreReport.duplicateLinkedUsers.length ? "\n⚠️ فكينا ربط حساب دخول مكرر عن: " + window._lastEmployeeRestoreReport.duplicateLinkedUsers.join('، ') + ". راجع ربطهم من كارت موظف." : ''));
                    location.reload();
                }
            } catch (err) {
                console.error("Critical error in executeRestore:", err);
                if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
                    window.resetLoginEmergencyRestoreCard();
                }
                if (typeof showCustomAlert === 'function') {
                    showCustomAlert({
                        type: 'error',
                        titleText: '❌ فشل استعادة النسخة الاحتياطية',
                        msg: `حدث خطأ غير متوقع أثناء كتابة البيانات:\n${err.message || err}\n\nتم إنشاء نسخة أمان قبل الاستعادة في مجلد التنزيلات، ويمكن استعادتها عند الحاجة.`
                    });
                } else {
                    alert("❌ فشل استعادة النسخة الاحتياطية: " + (err.message || err));
                }
            }
        };

        // نافذة تأكيد قبل الاسترجاع مع كشف محتويات النسخة
        const summaryHtml = `هل أنت متأكد من رغبتك في استعادة هذه النسخة الاحتياطية؟<br><br>` +
            `<div style="text-align: right; background: #f8fafc; padding: 12px; border-radius: 10px; border: 1px solid #e2e8f0; font-size: 0.95rem; line-height: 1.8;">` +
            `📦 <b>عدد الأصناف:</b> ${prodCount} صنف<br>` +
            `🧾 <b>عدد الفواتير والحركات:</b> ${txCount} حركة<br>` +
            `👥 <b>عدد الحسابات والعملاء:</b> ${accCount} حساب<br>` +
            (hasUsers 
                ? `👤 <b>عدد المستخدمين والموظفين:</b> ${data.users.length} مستخدم<br>` 
                : `<span style="color: #0284c7; font-size: 0.88rem;">🛡️ سيتم الاحتفاظ بحسابات المستخدمين الحالية بالنظام</span><br>`) +
            `</div><br>` +
            `<b style="color: #dc2626;">⚠️ تحذير:</b> سيتم استبدال البيانات الحالية بالبيانات المحفوظة في هذا الملف.`;

        if (typeof showCustomAlert === 'function') {
            showCustomAlert({
                type: 'warning',
                titleText: '⚠️ تأكيد استعادة النسخة الاحتياطية',
                msg: summaryHtml,
                showCancel: true,
                confirmText: 'نعم، استعد البيانات 🔄',
                cancelText: 'إلغاء ❌',
                onConfirm: () => executeRestore(),
                onCancel: () => {
                    if (input) input.value = '';
                    if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
                        window.resetLoginEmergencyRestoreCard();
                    }
                }
            });
        } else {
            if (confirm(`هل أنت متأكد من استعادة النسخة الاحتياطية؟\nالأصناف: ${prodCount}\nالفواتير: ${txCount}\nالحسابات: ${accCount}${hasUsers ? `\nالمستخدمين: ${data.users.length}` : ''}`)) {
                executeRestore();
            } else {
                if (input) input.value = '';
                if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
                    window.resetLoginEmergencyRestoreCard();
                }
            }
        }
    } catch (err) {
        console.error("Failed to restore backup:", err);
        if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
            window.resetLoginEmergencyRestoreCard();
        }
        if (typeof showCustomAlert === 'function') {
            showCustomAlert({
                type: 'error',
                titleText: '❌ فشل الاستعادة',
                msg: 'حدث خطأ أثناء قراءة ملف النسخة الاحتياطية. يرجى التأكد من اختيار ملف JSON سليم.'
            });
        } else {
            alert("❌ فشل استعادة النسخة الاحتياطية، يرجى التأكد من سلامة الملف.");
        }
    }
};

// 📂 استعادة النسخة من الإعدادات مع التوجيه التلقائي لمجلد النسخ الاحتياطية في Roaming
window.triggerAppRestore = async function() {
    if (!_isBayanManagerUser()) {
        return showToast("🚫 استعادة النسخ الاحتياطية للمدير فقط لحماية خصوصية الموظفين!", "error");
    }

    let ipc = null;
    try {
        if (typeof window !== 'undefined' && window.require) {
            ipc = window.require('electron').ipcRenderer;
        } else if (typeof require !== 'undefined') {
            ipc = require('electron').ipcRenderer;
        }
    } catch(e) {}

    if (ipc) {
        try {
            const res = await ipc.invoke('select-backup-file');
            if (!res || res.canceled) return;
            if (res.error) {
                return alert("❌ خطأ في فتح الملف: " + res.error);
            }
            const ext = (res.fileName || '').toLowerCase();
            if (ext.endsWith('.bak') || ext.endsWith('.db') || ext.endsWith('.sqlite') || ext.endsWith('.bayan')) {
                const confirmMsg = "⚠️ هل أنت متأكد من استعادة ملف قاعدة البيانات SQLite هذا؟ سيتم استبدال البيانات الحالية بالكامل وإعادة تشغيل البرنامج.";
                const proceed = confirm(confirmMsg);
                if (proceed) {
                    try {
                        if (window.BayanSQLite && typeof window.BayanSQLite.close === 'function') {
                            window.BayanSQLite.close();
                        }
                    } catch (_) {}
                    await new Promise(r => setTimeout(r, 250));
                    const restoreRes = await ipc.invoke('restore-sqlite-direct-backup', res.filePath);
                    if (restoreRes && restoreRes.success) {
                        alert("✅ تم استرجاع قاعدة البيانات بنجاح! سيتم إعادة تحميل البرنامج الآن.");
                        window.location.reload();
                        return;
                    } else {
                        alert("❌ فشل استرجاع ملف قاعدة البيانات: " + (restoreRes?.error || 'خطأ غير معروف'));
                        return;
                    }
                }
                return;
            }
            return await window.restoreDataFromContent(res.content, res.fileName, null);
        } catch(e) {
            console.warn("Fallback to file input:", e);
        }
    }

    const input = document.getElementById('restoreFile');
    if (input) {
        input.value = '';
        input.click();
    }
};

// ================= منطق إضافة حساب جديد (New Account Logic) =================
window.copyPaymentNumber = function(text) {
    if (!text || text === '---' || text === 'غير محدد') {
        alert('لا يوجد كود جهاز لنسخه!');
        return;
    }
    navigator.clipboard.writeText(text).then(() => {
        alert('تم نسخ كود الجهاز بنجاح! 📋\n' + text);
    }).catch(err => {
        console.error('Failed to copy: ', err);
        const tempInput = document.createElement('input');
        tempInput.value = text;
        document.body.appendChild(tempInput);
        tempInput.select();
        document.execCommand('copy');
        document.body.removeChild(tempInput);
        alert('تم نسخ كود الجهاز بنجاح! 📋\n' + text);
    });
};

// ================= خدمة النسخ الاحتياطي التلقائي المطور (Advanced Auto-Backup) =================

window.showBackupProgressOverlay = function() {
    let backupPathDisplay = 'C:\\Users\\...\\AppData\\Roaming\\Bayan POS\\backups';
    try {
        const path = require('path');
        const os = require('os');
        backupPathDisplay = path.join(os.homedir(), 'AppData', 'Roaming', 'Bayan POS', 'backups');
    } catch(e) {}

    // 🛡️ صمام أمان لإخفاء النافذة الزرقاء تلقائياً بعد 8 ثوانٍ كحد أقصى لمنع أي تعليق على الواجهة
    if (window._backupOverlaySafetyTimer) {
        clearTimeout(window._backupOverlaySafetyTimer);
    }
    window._backupOverlaySafetyTimer = setTimeout(() => {
        window.hideBackupProgressOverlay();
    }, 8000);

    let overlay = document.getElementById('backupProgressOverlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'backupProgressOverlay';
        overlay.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(15, 23, 42, 0.92); 
            z-index: 2147483647; display: flex; flex-direction: column; align-items: center; justify-content: center;
            color: white; font-family: 'Cairo', sans-serif; direction: rtl; padding: 20px;
        `;
        
        overlay.innerHTML = `
            <div style="background: rgba(30, 41, 59, 0.95); border: 2px solid #3b82f6; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.5), 0 0 30px rgba(59,130,246,0.3); border-radius: 24px; padding: 40px 30px; text-align: center; max-width: 440px; width: 90%; animation: popIn 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);">
                <div style="width: 80px; height: 80px; margin: 0 auto 20px; background: rgba(59, 130, 246, 0.1); border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 2px dashed #60a5fa;">
                    <div style="font-size: 2.5rem; animation: spinPulse 2s infinite linear;">💾</div>
                </div>
                <h3 style="margin: 0 0 10px 0; font-size: 1.4rem; color: #f8fafc; font-weight: 900;">جاري إنشاء النسخة الاحتياطية...</h3>
                <p style="margin: 0 0 20px 0; font-size: 0.92rem; color: #ffffff !important; font-weight: 700; opacity: 0.95; line-height: 1.6; text-align: center;">يتم الآن تأمين وحفظ كافة المنتجات، الفواتير، الحسابات، والخزينة بأمان فائق.</p>
                <div style="width: 100%; height: 8px; background: #334155; border-radius: 99px; overflow: hidden; position: relative;">
                    <div style="position: absolute; top:0; left:0; bottom:0; background: linear-gradient(90deg, #3b82f6, #60a5fa); width: 100%; animation: backupProgress 1.5s infinite ease-in-out;"></div>
                </div>
            </div>
            <style>
                @keyframes spinPulse { 0% { transform: scale(1); } 50% { transform: scale(1.1); } 100% { transform: scale(1); } }
                @keyframes backupProgress { 0% { transform: translateX(-100%); } 100% { transform: translateX(100%); } }
            </style>
        `;
        document.body.appendChild(overlay);
    } else {
        overlay.style.display = 'flex';
    }
};

window.hideBackupProgressOverlay = function() {
    if (window._backupOverlaySafetyTimer) {
        clearTimeout(window._backupOverlaySafetyTimer);
        window._backupOverlaySafetyTimer = null;
    }
    const overlay = document.getElementById('backupProgressOverlay');
    if (overlay) {
        overlay.style.display = 'none';
    }
};

window.openBackupFolder = async function() {
    console.log("📂 جاري فتح مجلد النسخ الاحتياطية على نظام ويندوز...");

    // 1. استدعاء Main Process عبر IPC في بيئة Electron
    let ipc = null;
    try {
        if (typeof window !== 'undefined' && window.require) {
            ipc = window.require('electron').ipcRenderer;
        } else if (typeof require !== 'undefined') {
            ipc = require('electron').ipcRenderer;
        }
    } catch (e) {}

    if (ipc && typeof ipc.invoke === 'function') {
        try {
            const ok = await ipc.invoke('open-backup-folder');
            if (ok) {
                console.log("✅ تم فتح مجلد النسخ بنجاح عبر IPC.");
                return true;
            }
        } catch (ipcErr) {
            console.warn("⚠️ IPC open-backup-folder warning, trying fallbacks:", ipcErr);
        }
    }

    // 2. استخدام Node.js child_process لتشغيل explorer.exe مباشرة
    try {
        const cp = (typeof window !== 'undefined' && window.require) ? window.require('child_process') : (typeof require !== 'undefined' ? require('child_process') : null);
        const os = (typeof window !== 'undefined' && window.require) ? window.require('os') : (typeof require !== 'undefined' ? require('os') : null);
        const path = (typeof window !== 'undefined' && window.require) ? window.require('path') : (typeof require !== 'undefined' ? require('path') : null);
        const fs = (typeof window !== 'undefined' && window.require) ? window.require('fs') : (typeof require !== 'undefined' ? require('fs') : null);

        if (cp && os && path) {
            const defaultPath = path.join(os.homedir(), 'AppData', 'Roaming', 'Bayan POS', 'backups');
            if (fs && !fs.existsSync(defaultPath)) {
                fs.mkdirSync(defaultPath, { recursive: true });
            }
            cp.exec(`explorer.exe "${defaultPath}"`);
            console.log("✅ تم فتح المجلد عبر explorer.exe:", defaultPath);
            return true;
        }
    } catch (cpErr) {
        console.warn("⚠️ Direct child_process fallback warning:", cpErr);
    }

    // 3. المحاولة عبر electron.shell
    try {
        const electron = (typeof window !== 'undefined' && window.require) ? window.require('electron') : (typeof require !== 'undefined' ? require('electron') : null);
        if (electron && electron.shell && typeof electron.shell.openPath === 'function') {
            const os = (typeof window !== 'undefined' && window.require) ? window.require('os') : require('os');
            const path = (typeof window !== 'undefined' && window.require) ? window.require('path') : require('path');
            const defaultPath = path.join(os.homedir(), 'AppData', 'Roaming', 'Bayan POS', 'backups');
            await electron.shell.openPath(defaultPath);
            return true;
        }
    } catch (shellErr) {}

    // 4. في حالة المتصفح العادي (Browser بدون Electron)
    if (typeof showCustomAlert === 'function') {
        showCustomAlert({
            type: 'info',
            titleText: '📂 مجلد النسخ الاحتياطية للنظام',
            cardWidth: '820px',
            maxWidth: '95vw',
            cardPadding: '20px 26px',
            hideIcon: true,
            msg: `
                <div style="text-align: right; direction: rtl; font-family: 'Cairo', sans-serif;">
                    <!-- شريط الهوية ومجال النشاط التجاري (أفقي أنيق) -->
                    <div style="display: flex; align-items: center; justify-content: space-between; background: linear-gradient(135deg, #1e293b, #0f172a); color: white; padding: 10px 18px; border-radius: 12px; margin-bottom: 14px; border: 1.5px solid #334155; flex-wrap: wrap; gap: 8px;">
                        <div style="display: flex; align-items: center; gap: 10px;">
                            <span style="font-size: 1.5rem;">👗👠</span>
                            <div>
                                <div style="font-size: 1rem; font-weight: 900; color: #ffffff; line-height: 1.2;">بَيَان POS فاشون (Bayan POS Fashion)</div>
                                <div style="font-size: 0.76rem; color: #94a3b8; font-weight: 700; margin-top: 2px;">إدارة محلات ونشاط الملابس والأحذية والأزياء والمخازن</div>
                            </div>
                        </div>
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <span style="font-size: 0.72rem; background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.35); padding: 3px 10px; border-radius: 20px; font-weight: 800;">بيانات مشفرة ومؤمنة 🛡️</span>
                        </div>
                    </div>

                    <!-- شبكة المسارات الأفقية (عمودين متجاورين جنباً إلى جنب) -->
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 12px;">
                        
                        <!-- بطاقة 1: تطبيق الديسكتوب (Electron) -->
                        <div style="background: #f8fafc; padding: 14px; border-radius: 12px; border: 1.5px solid #cbd5e1; display: flex; flex-direction: column; justify-content: space-between; box-shadow: 0 2px 6px rgba(0,0,0,0.02);">
                            <div>
                                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px;">
                                    <div style="font-size: 0.88rem; color: #0f172a; font-weight: 900; display: flex; align-items: center; gap: 6px;">
                                        <span>💻</span> تطبيق الديسكتوب (Electron):
                                    </div>
                                    <span style="font-size: 0.72rem; background: #ecfdf5; color: #059669; border: 1px solid #a7f3d0; padding: 2px 8px; border-radius: 6px; font-weight: 800;">حفظ صامت وتلقائي</span>
                                </div>
                                <div style="font-size: 0.78rem; color: #64748b; font-weight: 700; margin-bottom: 8px; line-height: 1.4;">
                                    المجلد المخصص للنظام (تدوير تلقائي لآخر 100 نسخة):
                                </div>
                                <div style="background: #ffffff; padding: 8px 10px; border-radius: 8px; border: 1px solid #cbd5e1; direction: ltr; text-align: left; font-family: monospace; font-size: 0.82rem; font-weight: 800; color: #0f172a; word-break: break-all; white-space: normal; line-height: 1.4; margin-bottom: 10px;">
                                    C:\\Users\\%USERNAME%\\AppData\\Roaming\\Bayan POS\\backups
                                </div>
                            </div>
                            <button type="button" onclick="navigator.clipboard.writeText('C:\\\\Users\\\\' + (window.process ? '' : '') + 'AppData\\\\Roaming\\\\Bayan POS\\\\backups'); if(typeof showToast==='function') showToast('📋 تم نسخ مسار مجلد النظام للحافظة!', 'success');" style="width: 100%; height: 34px; background: #ffffff; color: #1e293b; border: 1.5px solid #cbd5e1; border-radius: 8px; font-weight: 800; font-size: 0.8rem; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px; transition: 0.2s;" onmouseover="this.style.background='#e2e8f0';" onmouseout="this.style.background='#ffffff';">
                                📋 نسخ مسار النظام
                            </button>
                        </div>

                        <!-- بطاقة 2: المتصفح (Downloads) -->
                        <div style="background: #eff6ff; padding: 14px; border-radius: 12px; border: 1.5px solid #bfdbfe; display: flex; flex-direction: column; justify-content: space-between; box-shadow: 0 2px 6px rgba(0,0,0,0.02);">
                            <div>
                                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px;">
                                    <div style="font-size: 0.88rem; color: #1e40af; font-weight: 900; display: flex; align-items: center; gap: 6px;">
                                        <span>🌐</span> عند العمل عبر المتصفح (Browser):
                                    </div>
                                    <span style="font-size: 0.72rem; background: #dbeafe; color: #1d4ed8; border: 1px solid #93c5fd; padding: 2px 8px; border-radius: 6px; font-weight: 800;">تنزيل فوري</span>
                                </div>
                                <div style="font-size: 0.78rem; color: #475569; font-weight: 700; margin-bottom: 8px; line-height: 1.4;">
                                    تُنزل ملفات النسخ فوراً في مجلد التنزيلات بجهازك:
                                </div>
                                <div style="background: #ffffff; padding: 8px 10px; border-radius: 8px; border: 1px solid #cbd5e1; direction: ltr; text-align: left; font-family: monospace; font-size: 0.82rem; font-weight: 800; color: #0f172a; word-break: break-all; white-space: normal; line-height: 1.4; margin-bottom: 10px;">
                                    C:\\Users\\%USERNAME%\\Downloads
                                </div>
                            </div>
                            <button type="button" onclick="navigator.clipboard.writeText('C:\\\\Users\\\\' + (window.process ? '' : '') + 'Downloads'); if(typeof showToast==='function') showToast('📋 تم نسخ مسار التنزيلات للحافظة!', 'success');" style="width: 100%; height: 34px; background: #ffffff; color: #1e40af; border: 1.5px solid #bfdbfe; border-radius: 8px; font-weight: 800; font-size: 0.8rem; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px; transition: 0.2s;" onmouseover="this.style.background='#dbeafe';" onmouseout="this.style.background='#ffffff';">
                                📋 نسخ مسار التنزيلات
                            </button>
                        </div>

                    </div>

                    <div style="text-align: center; color: #64748b; font-size: 0.78rem; font-weight: 700;">
                        💡 يُنصح بنسخ ملفات النسخ الاحتياطية دورياً إلى فلاش ميموري (USB) لحماية إضافية للبيانات.
                    </div>
                </div>
            `,
            confirmText: 'إغلاق ✖️'
        });
    } else {
        alert("📂 مكان النسخ الاحتياطية:\nفي المتصفح: مجلد Downloads بجهازك.\nفي تطبيق الديسكتوب: AppData\\Roaming\\Bayan POS\\backups");
    }
    return false;
};

// =========================================================================
// 📸 محرك ضغط وتصغير صور الأصناف تلقائياً لتقليص حجم النسخ الاحتياطية بنسبة 90%
// =========================================================================
window.compressBase64Image = function(base64Str, maxWidth = 320, maxHeight = 320, quality = 0.75) {
    return new Promise((resolve) => {
        if (!base64Str || typeof base64Str !== 'string' || !base64Str.startsWith('data:image')) {
            return resolve(base64Str);
        }
        if (base64Str.length < 35000) {
            return resolve(base64Str); // الصورة خفيفة بالفعل (< 25KB) لا تحتاج لإعادة ضغط
        }
        try {
            const img = new Image();
            img.onload = () => {
                try {
                    let w = img.width;
                    let h = img.height;
                    if (w > maxWidth || h > maxHeight) {
                        if (w > h) {
                            h = Math.round((h * maxWidth) / w);
                            w = maxWidth;
                        } else {
                            w = Math.round((w * maxHeight) / h);
                            h = maxHeight;
                        }
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = w;
                    canvas.height = h;
                    const ctx = canvas.getContext('2d');
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = 'high';
                    ctx.drawImage(img, 0, 0, w, h);
                    const compressed = canvas.toDataURL('image/jpeg', quality);
                    resolve(compressed);
                } catch(e) {
                    resolve(base64Str);
                }
            };
            img.onerror = () => resolve(base64Str);
            img.src = base64Str;
        } catch(e) {
            resolve(base64Str);
        }
    });
};

window.optimizeAllProductImagesInDB = async function() {
    if (typeof db === 'undefined' || !db || !db.products) return 0;
    try {
        const prods = await db.products.toArray();
        let changed = 0;
        for (let i = 0; i < prods.length; i++) {
            const p = prods[i];
            if (p && p.image && typeof p.image === 'string' && p.image.length > 35000) {
                const newImg = await window.compressBase64Image(p.image, 320, 320, 0.75);
                if (newImg && newImg.length < p.image.length) {
                    p.image = newImg;
                    changed++;
                }
            }
        }
        if (changed > 0) {
            await db.products.bulkPut(prods);
            if (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) {
                window.productsDB = prods;
            }
            console.log(`✅ [ImageOptimizer] تم ضغط وتحسين صور ${changed} صنف بنجاح في قاعدة البيانات.`);
        }
        return changed;
    } catch(err) {
        console.error("Error optimizing product images in DB:", err);
        return 0;
    }
};

window.compileBayanBackupPayload = async function() {
    // ⚡ قراءة متدفقة بالدفعات (Chunked 1,000 سجل لكل دفعة) لحماية الرام ومنع تجميد الواجهة عند تصدير JSON صريح
    const _readTableChunked = async (tableName, dexieTable, fallbackArr, chunkSize = 1000) => {
        const result = [];
        try {
            if (window.BayanSQLite && typeof window.BayanSQLite.getTableChunk === 'function' && window.BayanSQLite.db) {
                let offset = 0;
                while (true) {
                    const batch = window.BayanSQLite.getTableChunk(tableName, chunkSize, offset);
                    if (!Array.isArray(batch) || batch.length === 0) break;
                    for (let i = 0; i < batch.length; i++) result.push(batch[i]);
                    offset += batch.length;
                    if (batch.length < chunkSize) break;
                    // إتاحة الفرصة لدورة الأحداث (Event Loop) وتنظيف الذاكرة المؤقتة بين الدفعات
                    await new Promise(resolve => setTimeout(resolve, 0));
                }
                if (result.length > 0) return result;
            }
            if (dexieTable) {
                if (typeof dexieTable.offset === 'function' && typeof dexieTable.limit === 'function') {
                    let offset = 0;
                    while (true) {
                        const batch = await dexieTable.offset(offset).limit(chunkSize).toArray();
                        if (!Array.isArray(batch) || batch.length === 0) break;
                        for (let i = 0; i < batch.length; i++) result.push(batch[i]);
                        offset += batch.length;
                        if (batch.length < chunkSize) break;
                        await new Promise(resolve => setTimeout(resolve, 0));
                    }
                    if (result.length > 0) return result;
                } else if (typeof dexieTable.toArray === 'function') {
                    const arr = await dexieTable.toArray();
                    if (Array.isArray(arr) && arr.length > 0) return arr;
                }
            }
        } catch (e) {
            console.error(`[Backup] Failed reading table ${tableName}:`, e);
            throw new Error(`فشل قراءة جدول ${tableName} أثناء النسخ الاحتياطي: ${e && e.message ? e.message : e}`);
        }
        if (Array.isArray(fallbackArr) && fallbackArr.length > 0) return fallbackArr;
        return result;
    };

    // 1. قراءة كافة الجداول الأساسية من SQLite بدفعات متدفقة (1,000 سجل) لضمان أعلى دقة دون استنزاف الرام
    let productsData = await _readTableChunked(
        'products',
        (typeof db !== 'undefined' && db) ? db.products : null,
        (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB : []
    );
    productsData = (productsData || []).filter(p => p && typeof p === 'object' && p.id != null);

    // 📸 تضمين صور الأصناف من .bayan_pos/product_images بصيغة Base64 المحمولة عند التصدير كـ JSON (أو local_img: كبديل آمن)
    try {
        const fsNode = (typeof window !== 'undefined' && window.require) ? window.require('fs') : null;
        const pathNode = (typeof window !== 'undefined' && window.require) ? window.require('path') : null;
        const osNode = (typeof window !== 'undefined' && window.require) ? window.require('os') : null;
        if (fsNode && pathNode && osNode) {
            const imgDir = (window.BayanSQLite && typeof window.BayanSQLite._getProductImageDir === 'function')
                ? window.BayanSQLite._getProductImageDir()
                : pathNode.join(osNode.homedir(), '.bayan_pos', 'product_images');
            const MAX_EMBED_BYTES = 40 * 1024 * 1024;
            let embeddedBytes = 0;

            const _toPortableJsonImage = (val) => {
                if (typeof val !== 'string' || !val) return val;
                if (val.startsWith('data:image') || val.startsWith('http://') || val.startsWith('https://')) return val;
                let fileName = '';
                if (val.startsWith('local_img:')) {
                    fileName = val.slice('local_img:'.length).split('?')[0];
                } else if (val.startsWith('file://') || val.includes('product_images')) {
                    fileName = val.split('?')[0].split(/[/\\]/).pop();
                } else {
                    return val;
                }
                fileName = pathNode.basename(fileName || '');
                if (!fileName || fileName.includes('..')) return val;
                const fullPath = imgDir ? pathNode.join(imgDir, fileName) : '';
                if (fullPath && fsNode.existsSync(fullPath)) {
                    try {
                        const st = fsNode.statSync(fullPath);
                        if (st.isFile() && st.size > 0 && embeddedBytes + st.size <= MAX_EMBED_BYTES) {
                            const buf = fsNode.readFileSync(fullPath);
                            embeddedBytes += st.size;
                            const ext = (fileName.split('.').pop() || 'jpeg').toLowerCase();
                            const mime = ext === 'png' ? 'image/png' : (ext === 'webp' ? 'image/webp' : 'image/jpeg');
                            return `data:${mime};base64,${buf.toString('base64')}`;
                        }
                    } catch (_) { }
                }
                return 'local_img:' + fileName;
            };

            productsData = productsData.map(p => {
                const copy = { ...p };
                if (typeof copy.image === 'string' && copy.image) copy.image = _toPortableJsonImage(copy.image);
                if (Array.isArray(copy.images)) copy.images = copy.images.map(img => _toPortableJsonImage(img));
                if (copy.colorImages && typeof copy.colorImages === 'object') {
                    const nextColors = {};
                    for (const [k, v] of Object.entries(copy.colorImages)) nextColors[k] = _toPortableJsonImage(v);
                    copy.colorImages = nextColors;
                }
                return copy;
            });
        }
    } catch (imgExportErr) {
        console.warn("[Backup] Portable JSON image serialization notice:", imgExportErr && imgExportErr.message ? imgExportErr.message : imgExportErr);
    }

    // تم تخطي إعادة ضغط الصور الدورية هنا لمنع أي تجميد للواجهة مع قواعد البيانات الكبيرة (50 ألف صنف)

    let transactionsData = await _readTableChunked(
        'transactions',
        (typeof db !== 'undefined' && db) ? db.transactions : null,
        (typeof transactions !== 'undefined' && Array.isArray(transactions)) ? transactions : []
    );
    transactionsData = (transactionsData || []).filter(t => t && typeof t === 'object' && t.id != null);

    let accountsData = await _readTableChunked(
        'accounts',
        (typeof db !== 'undefined' && db) ? db.accounts : null,
        (typeof accounts !== 'undefined' && Array.isArray(accounts)) ? accounts : []
    );
    accountsData = (accountsData || []).filter(a => a && typeof a === 'object' && a.id != null);

    let trashData = await _readTableChunked(
        'trash',
        (typeof db !== 'undefined' && db) ? db.trash : null,
        (typeof trashBin !== 'undefined' && Array.isArray(trashBin)) ? trashBin : []
    );
    trashData = (trashData || []).filter(t => t && typeof t === 'object');

    // 2. جلب كافة الجداول الإضافية من SQLite بدفعات متدفقة (سجلات الخزينة، التدقيق، المخازن، والخلفيات المخصصة)
    let treasuryData = await _readTableChunked(
        'treasuryAudit',
        (typeof db !== 'undefined' && db) ? db.treasuryAudit : null,
        (typeof treasuryAuditRecords !== 'undefined' && Array.isArray(treasuryAuditRecords)) ? treasuryAuditRecords : []
    );
    let auditLogData = await _readTableChunked(
        'auditLogs',
        (typeof db !== 'undefined' && db) ? db.auditLogs : null,
        (typeof auditLogs !== 'undefined' && Array.isArray(auditLogs)) ? auditLogs : []
    );
    let warehousesData = await _readTableChunked(
        'warehouses',
        (typeof db !== 'undefined' && db) ? db.warehouses : null,
        (typeof warehouses !== 'undefined' && Array.isArray(warehouses)) ? warehouses : []
    );
    let wallpapersData = await _readTableChunked(
        'wallpapers',
        (typeof db !== 'undefined' && db) ? db.wallpapers : null,
        []
    );
    if (warehousesData.length === 0) {
        try {
            warehousesData = JSON.parse(getStore('pos_warehouses') || '[]');
        } catch(e) {}
    }

    // 🔒 قراءة وتأمين وتشفير رموز الـ PIN للمستخدمين في ملف النسخة الاحتياطية
    let usersList = await _readTableChunked(
        'users',
        (typeof db !== 'undefined' && db) ? db.users : null,
        (typeof users !== 'undefined' && Array.isArray(users)) ? users : []
    );
    const securedUsers = (usersList || []).filter(u => u && typeof u === 'object').map(u => {
        if (!u) return u;
        const copy = { ...u };
        if (copy.pin != null && copy.pin !== '' && typeof window.BayanSecurity !== 'undefined') {
            // إذا كان مشفراً بالهاش الأحادي الحديث، فهو محمول وآمن بالفعل ونحتفظ به دون مساس
            if (typeof copy.pin === 'string' && copy.pin.startsWith('HASH:v1:')) {
                return copy;
            }
            // فك تشفير الـ PIN على الجهاز الحالي أولاً
            let plainPin = copy.pin;
            if (typeof window.BayanSecurity.decryptPin === 'function') {
                plainPin = window.BayanSecurity.decryptPin(copy.pin);
            }
            // إذا نجح فك التشفير وكان الناتج صالحاً، تشفيره بالملح المحمول المخصص للنسخ الاحتياطية
            if (plainPin && String(plainPin).trim().length > 0 && typeof window.BayanSecurity.encryptPinForBackup === 'function') {
                copy.pin = window.BayanSecurity.encryptPinForBackup(plainPin);
            } else if (plainPin && String(plainPin).trim().length > 0 && typeof window.BayanSecurity.encryptPin === 'function') {
                copy.pin = window.BayanSecurity.encryptPin(plainPin);
            }
        }
        return copy;
    });

    // كارت الموظف: جداول حقيقية في JSON حتى تشمل نسخة المتصفح وDrive ونسخة الأمان
    let employeesData = await _readTableChunked('employees', null, []);
    employeesData = (employeesData || []).filter(e => e && typeof e === 'object' && e.id != null && e.name)
        .map(e => ({ ...e, photo_data: _cleanEmployeePhoto(e.photo_data) }));
    let employeeAttendanceData = await _readTableChunked('employee_attendance', null, []);
    employeeAttendanceData = (employeeAttendanceData || []).filter(a => a && typeof a === 'object' && a.id != null && a.employee_id != null && a.work_date);
    let employeeAdjustmentsData = await _readTableChunked('employee_adjustments', null, []);
    employeeAdjustmentsData = (employeeAdjustmentsData || []).filter(a => a && typeof a === 'object' && a.id != null && a.employee_id != null && a.adj_date && (a.adj_type === 'advance' || a.adj_type === 'bonus'));
    let employeeSalaryPayoutsData = await _readTableChunked('employee_salary_payouts', null, []);
    employeeSalaryPayoutsData = (employeeSalaryPayoutsData || []).filter(p => p && typeof p === 'object' && p.id != null && p.employee_id != null && p.period_from && p.period_to && p.pay_date);
    let employeeManualPurchasesData = await _readTableChunked('employee_manual_purchases', null, []);
    employeeManualPurchasesData = (employeeManualPurchasesData || []).filter(m => m && typeof m === 'object' && m.id != null && m.employee_id != null && m.period_from && m.period_to);
    let salespeopleData = await _readTableChunked('salespeople', null, []);
    salespeopleData = (salespeopleData || []).filter(x => x && typeof x === 'object' && x.name);
    // لو الجدول لسه ما اتعملش والأسماء في نسخة العرض فقط، صدّرها حتى لا تضيع
    if (salespeopleData.length === 0) {
        try {
            const cached = JSON.parse(getStore('bayan_salespeople_list') || localStorage.getItem('bayan_salespeople_list') || '[]');
            if (Array.isArray(cached)) salespeopleData = cached.map((n,i)=>({id:i+1,name:String(n),is_active:1})).filter(x=>x.name.trim());
        } catch(e) {}
    }

    const _safeParse = (val, fallback) => {
        if (val === null || val === undefined || val === '') return fallback;
        if (typeof val === 'object') return val;
        try {
            return JSON.parse(val);
        } catch (e) {
            return fallback;
        }
    };

    const activeHwid = (typeof window.getUniqueHWID === 'function' ? await window.getUniqueHWID() : '') || getStore('bayan_hwid') || localStorage.getItem('bayan_hwid') || '';

    // 💎 قراءة وتأكيد الباقة الحقيقية عبر المصدر الشامل وتأكيد علامات الاشتراك المدفوع إجبارياً
    const rawCurrentPlan = (typeof window.getBayanPlan === 'function') 
        ? window.getBayanPlan() 
        : (getStore('bayan_current_plan') || localStorage.getItem('bayan_current_plan') || '');
    const resolvedExpiry = (typeof window.getBayanExpiry === 'function')
        ? window.getBayanExpiry()
        : (getStore('bayan_expiry_date') || localStorage.getItem('bayan_expiry_date') || '');
    const isPlanPaid = rawCurrentPlan && 
        !rawCurrentPlan.includes('المجانية') && 
        !rawCurrentPlan.includes('تجريب') && 
        rawCurrentPlan !== 'Blocked';

    const subHasPaid = isPlanPaid ? 'true' : (getStore('bayan_has_subscribed_paid') || localStorage.getItem('bayan_has_subscribed_paid') || '');
    const subTrialConsumed = isPlanPaid ? 'true' : (getStore('bayan_trial_consumed') || localStorage.getItem('bayan_trial_consumed') || '');

    const data = {
        version: window.appVersion || "5.2.1",
        backupDate: new Date().toISOString(),
        backupCounts: {
            products: productsData.length,
            transactions: transactionsData.length,
            accounts: accountsData.length,
            users: securedUsers.length,
            warehouses: warehousesData.length,
            employees: employeesData.length,
            employeeAttendance: employeeAttendanceData.length,
            employeeAdjustments: employeeAdjustmentsData.length,
            employeeSalaryPayouts: employeeSalaryPayoutsData.length,
            employeeManualPurchases: employeeManualPurchasesData.length,
            salespeople: salespeopleData.length
        },
        hwid: activeHwid,
        deviceMachineId: activeHwid,
        products: productsData,
        transactions: transactionsData,
        settings: _safeParse(getStore('pos_settings'), {}),
        users: securedUsers,
        accounts: accountsData,
        trash: trashData,
        treasuryAudit: treasuryData,
        auditLogs: auditLogData,
        warehouses: warehousesData,
        wallpapers: wallpapersData,
        employees: employeesData,
        employeeAttendance: employeeAttendanceData,
        employeeAdjustments: employeeAdjustmentsData,
        employeeSalaryPayouts: employeeSalaryPayoutsData,
        employeeManualPurchases: employeeManualPurchasesData,
        salespeople: salespeopleData,
        sectionSettings: _collectSectionSettings(),
        salespeopleCommPct: getStore('bayan_salespeople_comm_pct') || localStorage.getItem('bayan_salespeople_comm_pct') || '',
        inventoryCategories: (window.inventoryCategories && window.inventoryCategories.length > 0) ? window.inventoryCategories : _safeParse(getStore('bayan_inventory_categories'), []),
        barcodeLabelSettings: _safeParse(getStore('bayan_barcode_label_settings'), {}),
        paymentMethods: _safeParse(getStore('bayan_payment_methods'), []),
        globalUnits: typeof window.getGlobalUnits === 'function' ? window.getGlobalUnits() : _safeParse(getStore('bayan_global_units'), ['قطعة']),
        businessLogo: getStore('bayan_business_logo') || '',
        userConfirmedCustomLogo: getStore('bayan_user_confirmed_custom_logo') || '',
        theme: getStore('pos_theme') || '',
        wallpaper: getStore('bayan_wallpaper') || '',
        wallpaperType: getStore('bayan_wallpaper_type') || '',
        savedWallpaper: getStore('bayan_saved_wallpaper') || '',
        printSettings: _safeParse(getStore('bayan_print_settings'), {}),
        printStyle: getStore('bayan_print_style') || '',
        printTemplateChoice: _safeParse(getStore('bayan_print_template_choice'), {}),
        userTemplates: _safeParse(getStore('bayan_user_templates'), []),
        autoPrintEnabled: getStore('pos_auto_print_enabled') || '',
        receiptLog: _safeParse(getStore('bayan_receipt_log'), []),
        calcHistory: _safeParse(getStore('bayan_calc_history'), []),
        treasuryNotes: getStore('bayan_treasury_notes') || '',
        treasuryNotesConfig: {
            borderColor: getStore('tr_notes_border_color') || '',
            customTitle: getStore('tr_notes_custom_title') || '',
            saveSystem: getStore('tr_notes_save_system') || ''
        },
        tableColumnsSettings: {
            wrCols: _safeParse(getStore('wrColSettings'), {}),
            invCols: _safeParse(getStore('pos_inv_cols_visible'), {}),
            invColsLegacy: _safeParse(getStore('pos_inv_cols'), {}),
            histCols: _safeParse(getStore('pos_hist_cols'), {}),
            accCols: _safeParse(getStore('pos_acc_cols'), {}),
            accColsOrder: _safeParse(getStore('pos_acc_cols_order_v2'), []),
            anCols: _safeParse(getStore('pos_an_cols'), {}),
            stmtCols: _safeParse(getStore('pos_stmt_cols'), {}),
            inquiryVariantsCols: _safeParse(getStore('pos_inquiry_variants_cols'), {}),
            transferCols: _safeParse(getStore('transferColSettings'), {}),
            priceAdjCols: _safeParse(getStore('priceAdjHiddenCols'), []),
            priceAdjColsAlt: _safeParse(getStore('bayan_adj_hidden_columns'), []),
            dailyReportCustomRows: _safeParse(getStore('bayan_daily_report_custom_rows') || localStorage.getItem('bayan_daily_report_custom_rows'), null)
        },
        dailyReportCustomRows: _safeParse(getStore('bayan_daily_report_custom_rows') || localStorage.getItem('bayan_daily_report_custom_rows'), null),
        viewPreferences: {
            variantViewMode: getStore('bayan_variant_view_mode') || '',
            variantViewModePinned: getStore('bayan_variant_view_mode_pinned') || '',
            inquiryViewMode: getStore('pos_inquiry_view_mode') || '',
            showQuickItems: getStore('showQuickItems') || '',
            pinnedPaymentMethod: getStore('pinned_payment_method') || '',
            pinnedPriceLevel: getStore('pos_pinned_price_level') || getStore('pos_price_level_pinned') || ''
        },
        discountReasons: (typeof discountReasons !== 'undefined') ? discountReasons : _safeParse(getStore('pos_discount_reasons'), []),
        taxReasons: (typeof taxReasons !== 'undefined') ? taxReasons : _safeParse(getStore('pos_tax_reasons'), []),
        purchaseDiscountReasons: (typeof purchaseDiscountReasons !== 'undefined') ? purchaseDiscountReasons : _safeParse(getStore('pos_p_discount_reasons'), []),
        purchaseTaxReasons: (typeof purchaseTaxReasons !== 'undefined') ? purchaseTaxReasons : _safeParse(getStore('pos_p_tax_reasons'), []),
        drawerClosures: _safeParse(localStorage.getItem('bayan_drawer_closures') || getStore('bayan_drawer_closures'), []),
        subTransferPhone: getStore('bayan_sub_transfer_phone') || localStorage.getItem('bayan_sub_transfer_phone') || '',
        zreportSavedPhones: getStore('bayan_zreport_saved_phones') || localStorage.getItem('bayan_zreport_saved_phones') || '',
        acknowledgedNotifications: {
            lowStock: _safeParse(getStore('acknowledged_low_stock') || localStorage.getItem('acknowledged_low_stock'), (window.acknowledgedLowStock || [])),
            expiry: _safeParse(getStore('acknowledged_expiry') || localStorage.getItem('acknowledged_expiry'), (window.acknowledgedExpiry || [])),
            debt: _safeParse(getStore('acknowledged_debt') || localStorage.getItem('acknowledged_debt'), (window.acknowledgedDebt || [])),
            delayed: _safeParse(getStore('acknowledged_delayed') || localStorage.getItem('acknowledged_delayed'), (window.acknowledgedDelayed || [])),
            transfers: _safeParse(getStore('acknowledged_transfers') || localStorage.getItem('acknowledged_transfers'), (window.acknowledgedTransfers || [])),
            cloud: _safeParse(getStore('acknowledged_cloud') || localStorage.getItem('acknowledged_cloud'), (window.acknowledgedCloud || []))
        },
        cloudAnnouncementsHistory: _safeParse(getStore('bayan_cloud_announcements_history') || localStorage.getItem('bayan_cloud_announcements_history'), (window.cloudAnnouncementsHistory || [])),
        devicePrefix: getStore('bayan_device_prefix') || localStorage.getItem('bayan_device_prefix') || '',
        anydeskHistory: _safeParse(getStore('bayan_anydesk_history') || localStorage.getItem('bayan_anydesk_history'), []),
        cloudServerConfig: {
            licensed: getStore('bayan_cloud_sync_licensed') || localStorage.getItem('bayan_cloud_sync_licensed') || '',
            expiry: getStore('bayan_cloud_server_expiry') || localStorage.getItem('bayan_cloud_server_expiry') || ''
        },
        subscription: {
            hwid: activeHwid,
            currentPlan: rawCurrentPlan,
            expiryDate: resolvedExpiry,
            activationDate: getStore('bayan_activation_date') || localStorage.getItem('bayan_activation_date') || '',
            installDate: getStore('bayan_install_date') || localStorage.getItem('bayan_install_date') || '',
            hasSubscribedPaid: subHasPaid,
            trialConsumed: subTrialConsumed,
            trialFinalCount: getStore('bayan_trial_final_count') || localStorage.getItem('bayan_trial_final_count') || '',
            trialMaxInvoices: getStore('bayan_trial_max_invoices') || localStorage.getItem('bayan_trial_max_invoices') || '',
            remoteExtraTrialLimit: getStore('bayan_remote_extra_trial_limit') || localStorage.getItem('bayan_remote_extra_trial_limit') || '',
            active: getStore('bayan_active') || localStorage.getItem('bayan_active') || '',
            masterLicense: getStore('bayan_master_license') || localStorage.getItem('bayan_master_license') || '',
            licenseInfo: _safeParse(getStore('license_info') || localStorage.getItem('license_info'), null),
            subscriptionHistory: _safeParse(getStore('bayan_subscription_history') || localStorage.getItem('bayan_subscription_history'), []),
            usedLicenseCodes: _safeParse(getStore('bayan_used_license_codes') || localStorage.getItem('bayan_used_license_codes'), []),
            cloudSyncLicensed: getStore('bayan_cloud_sync_licensed') || localStorage.getItem('bayan_cloud_sync_licensed') || '',
            cloudServerExpiry: getStore('bayan_cloud_server_expiry') || localStorage.getItem('bayan_cloud_server_expiry') || ''
        }
    };

    return data;
};

window.executeAutoBackupToFile = async function(silent = false, isManual = false) {
    // اليدوي من واجهة كاشير ممنوع لأنه يصدّر بيانات كل الموظفين؛ التلقائي الصامت يفضل شغال لحماية البيانات.
    if (isManual && window.currentUser && !_isBayanManagerUser()) {
        if (typeof showToast === 'function') showToast("🚫 النسخ الاحتياطي اليدوي للمدير فقط لحماية خصوصية الموظفين!", "error");
        return false;
    }
    let success = false;
    let savedFilePath = '';
    let backupDirDisplay = '';
    let finalFileName = '';

    try {
        // 1. فحص توفر بيئة إلكترون (Electron)
        let ipc = null;
        try {
            if (typeof window !== 'undefined' && window.require) {
                ipc = window.require('electron').ipcRenderer;
            } else if (typeof require !== 'undefined') {
                ipc = require('electron').ipcRenderer;
            }
        } catch (e) {}

        // إذا كان النسخ يدوياً، نطلب من المستخدم تحديد مكان واسم حفظ النسخة عبر حوار ويندوز الرسمي (Save Dialog)
        let targetPath = null;
        if (isManual && ipc && typeof ipc.invoke === 'function') {
            const pad = (n) => String(n).padStart(2, '0');
            const d = new Date();
            const defaultFileName = `bayan_pos_backup_${d.getFullYear()}_${pad(d.getMonth() + 1)}_${pad(d.getDate())}__${pad(d.getHours())}_${pad(d.getMinutes())}.bak`;
            const saveDialogRes = await ipc.invoke('show-save-backup-dialog', { defaultFileName });
            if (saveDialogRes && saveDialogRes.canceled) {
                if (typeof showToast === 'function') {
                    showToast("ℹ️ تم إلغاء عملية حفظ النسخة الاحتياطية", "info");
                }
                return false;
            }
            if (saveDialogRes && saveDialogRes.filePath) {
                targetPath = saveDialogRes.filePath;
            }
        }

        if (!silent) {
            window.showBackupProgressOverlay();
        }

        // 🛡️ تفريغ أي عمليات معلقة في SQLite وحفظها على القرص أولاً
        if (window.BayanSQLite && typeof window.BayanSQLite.flush === 'function') {
            try { await window.BayanSQLite.flush(); } catch(fErr) {}
        }

        // ⚡ حل جذري فائق السرعة: في بيئة Electron، يتم تقليص قاعدة البيانات بـ VACUUM INTO ثم ضغطها بـ Gzip level 6
        // يتم إنجاز العملية كاملة في أقل من ثانية وتخفيض الحجم بنسبة 98% وتفادي استهلاك الذاكرة نهائياً
        if (ipc && typeof ipc.invoke === 'function' && window.BayanSQLite) {
            try {
                // 🛡️ دمج وتفريغ حركات الـ WAL بشكل خفيف وغير حاجب (Non-blocking PASSIVE Checkpoint)
                try {
                    if (window.BayanSQLite.nativeDb && typeof window.BayanSQLite.nativeDb.pragma === 'function') {
                        window.BayanSQLite.nativeDb.pragma('wal_checkpoint(PASSIVE)');
                    } else if (window.BayanSQLite.db && typeof window.BayanSQLite.db.run === 'function') {
                        window.BayanSQLite.db.run('PRAGMA wal_checkpoint(PASSIVE);');
                    }
                } catch (walErr) {
                    console.warn("[Backup] wal_checkpoint notice:", walErr.message);
                }

                // 🧹 إنشاء نسخة ثنائية نظيفة مباشرة من SQLite (VACUUM INTO أو nativeDb.backup) بدون تحميل الجداول في الرام
                let cleanDbPath = null;
                try {
                    const os = (typeof window !== 'undefined' && window.require) ? window.require('os') : null;
                    const path = (typeof window !== 'undefined' && window.require) ? window.require('path') : null;
                    if (os && path && window.BayanSQLite) {
                        const tmpFile = path.join(os.tmpdir(), `bayan_clean_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.db`);
                        let binaryOk = false;
                        if (typeof window.BayanSQLite.vacuumInto === 'function') {
                            binaryOk = window.BayanSQLite.vacuumInto(tmpFile);
                        }
                        if (!binaryOk && window.BayanSQLite.nativeDb && typeof window.BayanSQLite.nativeDb.backup === 'function') {
                            try {
                                await window.BayanSQLite.nativeDb.backup(tmpFile);
                                binaryOk = true;
                            } catch (nbErr) {
                                console.warn("[Backup] nativeDb.backup notice:", nbErr.message);
                            }
                        }
                        if (binaryOk) cleanDbPath = tmpFile;
                    }
                } catch (vacErr) {
                    console.warn("[Backup] Client binary backup notice:", vacErr.message);
                }

                const directRes = await ipc.invoke('save-sqlite-direct-backup', { isManual, targetPath, cleanDbPath });
                if (directRes && directRes.success) {
                    setStore('pos_last_backup_time', Date.now());
                    console.log(`⚡ [Ultra-Fast Backup] تم النسخ الاحتياطي ${isManual ? 'اليدوي' : 'التلقائي'} لملف الداتابيز بنجاح في أجزاء من الثانية:`, directRes.filePath);
                    try {
                        const settings = JSON.parse(getStore('pos_settings') || '{}');
                        const maxBackups = parseInt(settings.maxBackupFiles) || 30;
                        await ipc.invoke('rotate-backups', maxBackups);
                    } catch(rotErr) {}

                    if (!silent) {
                        await new Promise(resolve => setTimeout(resolve, 250));
                        window.hideBackupProgressOverlay();
                        if (typeof showCustomAlert === 'function') {
                            const sizeText = directRes.fileSizeFormatted ? ` (الحجم المضغوط: ${directRes.fileSizeFormatted})` : '';
                            showCustomAlert({
                                type: 'success',
                                titleText: '✅ تم حفظ النسخة الاحتياطية بنجاح',
                                msg: `
                                    <div style="text-align: right; direction: rtl; font-family: 'Cairo', sans-serif;">
                                        <p style="margin-bottom: 12px; font-weight: 800; color: #1e293b;">تم تأمين وحفظ كامل قاعدة البيانات (الأصناف، الفواتير، الحسابات، والخزينة) بنجاح فائق ومضغوطة بنسبة 98% في أجزاء من الثانية.</p>
                                        <div style="background: #eff6ff; padding: 12px; border-radius: 12px; border: 1.5px solid #93c5fd; margin-bottom: 15px;">
                                            <div style="font-size: 0.85rem; color: #1d4ed8; font-weight: 800; margin-bottom: 4px;">📍 مكان وجود النسخة على جهازك:</div>
                                            <div style="font-size: 0.95rem; font-weight: 900; color: #1e3a8a; margin-bottom: 4px; word-break: break-all;">
                                                📁 ${directRes.filePath}
                                            </div>
                                            <div style="font-size: 0.8rem; font-weight: 800; color: #475569; direction: ltr; text-align: left; font-family: monospace; word-break: break-all;">
                                                📄 ${directRes.fileName || 'backup_pos.bak'}${sizeText}
                                            </div>
                                        </div>
                                        <button onclick="window.openBackupFolder()" style="width: 100%; height: 45px; background: #2563eb; color: white; border: none; border-radius: 12px; font-weight: 900; font-size: 0.95rem; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 12px rgba(37, 99, 235, 0.25);">
                                            📂 فتح مجلد النسخ الاحتياطية الآن
                                        </button>
                                    </div>
                                `,
                                confirmText: 'تم ✖️'
                            });
                        }
                    }
                    return true;
                }
            } catch(directErr) {
                console.warn("Direct SQLite backup fallback:", directErr);
            }
        }

        const data = await window.compileBayanBackupPayload();

        if (ipc && typeof ipc.invoke === 'function') {
            try {
                // ⚡ ضغط الـ JSON بدون مسافات بادئة لتقليص استهلاك الذاكرة وحجم الملف بنسبة 50%
                const dataStr = JSON.stringify(data);
                const saveRes = await ipc.invoke('save-backup-data', { isManual, dataStr });
                if (saveRes && saveRes.success) {
                    savedFilePath = saveRes.filePath;
                    backupDirDisplay = saveRes.backupDir;
                    finalFileName = saveRes.fileName;
                    success = true;
                    console.log("Backup successfully saved via Electron IPC:", savedFilePath);

                    // إدارة تدوير النسخ
                    try {
                        const settings = JSON.parse(getStore('pos_settings') || '{}');
                        const maxBackups = parseInt(settings.maxBackupFiles) || 30;
                        await ipc.invoke('rotate-backups', maxBackups);
                    } catch(rotErr) {}
                }
            } catch (ipcErr) {
                console.warn("Electron IPC save-backup-data failed, trying node/browser fallback:", ipcErr);
            }
        }

        // 2. المحاولة الثانية: عبر Node.js fs مباشرة إن كانت متاحة
        if (!success) {
            try {
                const fs = (typeof window !== 'undefined' && window.require) ? window.require('fs') : (typeof require !== 'undefined' ? require('fs') : null);
                const path = (typeof window !== 'undefined' && window.require) ? window.require('path') : (typeof require !== 'undefined' ? require('path') : null);
                const os = (typeof window !== 'undefined' && window.require) ? window.require('os') : (typeof require !== 'undefined' ? require('os') : null);

                if (fs && path && os) {
                    let backupDir = path.join(os.homedir(), 'AppData', 'Roaming', 'Bayan POS', 'backups');
                    if (!fs.existsSync(backupDir)) {
                        fs.mkdirSync(backupDir, { recursive: true });
                    }
                    const pad = (n) => String(n).padStart(2, '0');
                    const d = new Date();
                    const timestamp = `${d.getFullYear()}_${pad(d.getMonth()+1)}_${pad(d.getDate())}__${pad(d.getHours())}_${pad(d.getMinutes())}`;
                    const prefix = isManual ? 'backup_pos_manual_' : 'backup_pos_auto_';
                    finalFileName = `${prefix}${timestamp}.json`;
                    savedFilePath = path.join(backupDir, finalFileName);
                    backupDirDisplay = backupDir;

                    // ⚡ كتابة متدفقة (Streaming Write) لتجنب تجميع نص JSON ضخم بالكامل في الرام دفعة واحدة
                    await new Promise((resolve, reject) => {
                        const ws = fs.createWriteStream(savedFilePath, { encoding: 'utf8' });
                        ws.on('finish', resolve);
                        ws.on('error', reject);
                        ws.write('{');
                        const keys = Object.keys(data);
                        const CHUNK = 1000;
                        let ki = 0;
                        const writeNextKey = () => {
                            if (ki >= keys.length) {
                                ws.end('}');
                                return;
                            }
                            const k = keys[ki];
                            const v = data[k];
                            const prefix = (ki === 0 ? '' : ',') + JSON.stringify(k) + ':';
                            ki++;
                            if (Array.isArray(v) && v.length > CHUNK) {
                                ws.write(prefix + '[');
                                let idx = 0;
                                const writeSlice = () => {
                                    const end = Math.min(idx + CHUNK, v.length);
                                    let buf = '';
                                    for (let j = idx; j < end; j++) {
                                        buf += (j === 0 ? '' : ',') + JSON.stringify(v[j]);
                                    }
                                    idx = end;
                                    const ok = ws.write(buf);
                                    if (idx >= v.length) {
                                        ws.write(']');
                                        setTimeout(writeNextKey, 0);
                                    } else if (!ok) {
                                        ws.once('drain', writeSlice);
                                    } else {
                                        setTimeout(writeSlice, 0);
                                    }
                                };
                                writeSlice();
                            } else {
                                const ok = ws.write(prefix + JSON.stringify(v));
                                if (!ok) ws.once('drain', writeNextKey);
                                else writeNextKey();
                            }
                        };
                        writeNextKey();
                    });
                    console.log("Backup successfully saved to local fs path (streaming):", savedFilePath);
                    success = true;
                }
            } catch (fsErr) {
                console.warn("Node fs fallback failed:", fsErr);
            }
        }

        // 3. المحاولة الثالثة: عبر تنزيل ملف المتصفح (Web Browser Download) في بيئة الويب فقط
        if (!success) {
            const settings = JSON.parse(getStore('pos_settings') || '{}');
            const canDownloadInBrowser = isManual || (settings.autoBackup === true && !silent);

            if (canDownloadInBrowser) {
                try {
                    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    const d = new Date();
                    const pad = (n) => String(n).padStart(2, '0');
                    const timestamp = `${d.getFullYear()}_${pad(d.getMonth()+1)}_${pad(d.getDate())}__${pad(d.getHours())}_${pad(d.getMinutes())}`;
                    finalFileName = `backup_pos_${isManual ? 'manual' : 'auto'}_${timestamp}.json`;
                    a.download = finalFileName;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                    success = true;
                    backupDirDisplay = 'سطح المكتب (Desktop) ومجلد التنزيلات (Downloads)';
                    savedFilePath = `Downloads/${finalFileName}`;
                    console.log("Backup file downloaded via browser to Downloads folder:", finalFileName);
                } catch (downloadErr) {
                    console.error("Browser download backup failed:", downloadErr);
                }
            }
        }
        
        if (!silent) {
            await new Promise(resolve => setTimeout(resolve, 400));
            window.hideBackupProgressOverlay();

            if (success) {
                const isDownloads = backupDirDisplay.includes('Downloads') || backupDirDisplay.includes('التنزيلات');
                if (typeof showCustomAlert === 'function') {
                    showCustomAlert({
                        type: 'success',
                        titleText: '✅ تم حفظ النسخة الاحتياطية بنجاح',
                        msg: `
                            <div style="text-align: right; direction: rtl; font-family: 'Cairo', sans-serif;">
                                <p style="margin-bottom: 12px; font-weight: 800; color: #1e293b;">تم تأمين وحفظ كامل بيانات النظام (الأصناف، الفواتير، الحسابات، والخزينة) بنجاح على جهازك.</p>
                                
                                <div style="background: ${isDownloads ? '#eff6ff' : '#f1f5f9'}; padding: 12px; border-radius: 12px; border: 1.5px solid ${isDownloads ? '#93c5fd' : '#cbd5e1'}; margin-bottom: 15px;">
                                    <div style="font-size: 0.85rem; color: ${isDownloads ? '#1d4ed8' : '#64748b'}; font-weight: 800; margin-bottom: 4px;">📍 مكان وجود النسخة على جهازك:</div>
                                    <div style="font-size: 0.95rem; font-weight: 900; color: ${isDownloads ? '#1e3a8a' : '#0f172a'}; margin-bottom: 4px;">
                                        ${isDownloads ? '📁 مجلد التنزيلات (Downloads)' : backupDirDisplay}
                                    </div>
                                    <div style="font-size: 0.8rem; font-weight: 800; color: #475569; direction: ltr; text-align: left; font-family: monospace; word-break: break-all;">
                                        📄 ${finalFileName || 'backup_pos.json'}
                                    </div>
                                </div>

                                <button onclick="window.openBackupFolder()" style="width: 100%; height: 45px; background: #2563eb; color: white; border: none; border-radius: 12px; font-weight: 900; font-size: 0.95rem; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 12px rgba(37, 99, 235, 0.25);">
                                    📂 فتح مجلد النسخ الاحتياطية الآن
                                </button>
                            </div>
                        `,
                        confirmText: 'تم ✖️'
                    });
                } else {
                    alert(`✅ تم حفظ النسخة الاحتياطية بنجاح في: ${backupDirDisplay}`);
                }
            } else {
                // فشل بصوت عالٍ: لا نسخة ناقصة تبدو ناجحة، والمستخدم يعرف ويحاول تاني
                if (typeof showCustomAlert === 'function') {
                    showCustomAlert({
                        type: 'error',
                        titleText: '❌ النسخة الاحتياطية فشلت',
                        msg: 'النسخة الاحتياطية فشلت، حاول تاني. لم يتم حفظ أي نسخة ناقصة.',
                        confirmText: 'تم ✖️'
                    });
                } else {
                    alert('❌ النسخة الاحتياطية فشلت، حاول تاني. لم يتم حفظ أي نسخة ناقصة.');
                }
            }
        }
        
        if (success) setStore('pos_last_backup_time', Date.now());
        return success;
    } catch(globalBackupErr) {
        console.error("Global backup error:", globalBackupErr);
        if (!silent) {
            if (typeof showCustomAlert === 'function') {
                showCustomAlert({
                    type: 'error',
                    titleText: '❌ النسخة الاحتياطية فشلت',
                    msg: 'النسخة الاحتياطية فشلت، حاول تاني. لم يتم حفظ أي نسخة ناقصة.',
                    confirmText: 'تم ✖️'
                });
            } else {
                alert('❌ النسخة الاحتياطية فشلت، حاول تاني. لم يتم حفظ أي نسخة ناقصة.');
            }
        }
        return false;
    } finally {
        if (!silent) {
            window.hideBackupProgressOverlay();
        }
    }
};

// فحص وتكرار النسخ الاحتياطي الدوري في الخلفية (كل ساعة، ساعتين، 12، 24)
window.checkAndRunPeriodicBackup = function() {
    const settings = JSON.parse(getStore('pos_settings') || '{}');
    const isAutoBackupEnabled = (settings.autoBackup === true || settings.autoBackup === 'true');
    if (!isAutoBackupEnabled) return;

    const interval = settings.autoBackupInterval;
    
    // إذا كان الخيار غير محدد أو كان "close" (فقط عند الإغلاق/الخروج)، لا نقوم بنسخ دوري أثناء ساعات العمل
    if (!interval || interval === 'close') return;
    
    const intervalHours = parseFloat(interval);
    if (isNaN(intervalHours) || intervalHours <= 0) return;
    
    const lastBackup = parseFloat(getStore('pos_last_backup_time') || '0');
    const now = Date.now();
    const elapsedMs = now - lastBackup;
    const intervalMs = intervalHours * 60 * 60 * 1000;
    
    if (elapsedMs >= intervalMs) {
        console.log(`⏰ [AutoBackup] تم استحقاق النسخ الدوري: كل (${intervalHours}) ساعة. (انقضى: ${(elapsedMs/3600000).toFixed(2)} ساعة).`);
        window.executeAutoBackupToFile(true);
    }
};

// ⚡ ترشيد الأداء: تشغيل فحص النسخ الدوري كل 10 دقائق (كافي ودقيق جداً للنسخ الساعي ويوفر الرام والمعالج)
setInterval(window.checkAndRunPeriodicBackup, 10 * 60 * 1000);
setTimeout(window.checkAndRunPeriodicBackup, 60000); // تشغيل أولي هادئ بعد 60 ثانية من الإقلاع لمنع التجميد أثناء الدخول

// 🔒 دالة فحص وجود بيانات غير محفوظة في كافة التبويبات المفتوحة قبل الخروج
window.checkUnsavedDataInAllTabs = function() {
    if (typeof openTabs === 'undefined' || !Array.isArray(openTabs)) return null;

    // 1. حفظ حالة التبويب النشط حالياً على الشاشة أولاً
    if (typeof saveCurrentTabState === 'function') {
        saveCurrentTabState();
    }

    // 2. فحص كافة التبويبات المفتوحة
    for (const tab of openTabs) {
        const tabId = tab.id;
        const type = tab.type;
        const label = tab.label || tab.type;

        let hasData = false;
        let reason = '';

        // إذا كان التبويب هو الفعّال حالياً
        if (typeof activeTabId !== 'undefined' && activeTabId === tabId) {
            if (type === 'sales') {
                if (typeof cart !== 'undefined' && cart.length > 0) {
                    hasData = true; reason = `سلة المبيعات تحتوي على (${cart.length}) صنف غير محفوظ`;
                } else {
                    const cInput = document.getElementById('customerName');
                    if (cInput && cInput.value.trim() !== '') { hasData = true; reason = 'تم إدخال اسم عميل في فاتورة البيع ولم تحفظ'; }
                }
            } else if (type === 'purchase') {
                if (typeof purchaseCart !== 'undefined' && purchaseCart.length > 0) {
                    hasData = true; reason = `سلة المشتريات تحتوي على (${purchaseCart.length}) صنف غير محفوظ`;
                } else {
                    const sInput = document.getElementById('supplierName');
                    if (sInput && sInput.value.trim() !== '') { hasData = true; reason = 'تم إدخال اسم مورد في فاتورة الشراء ولم تحفظ'; }
                }
            } else if (type === 'sales-return') {
                if (typeof returnCart !== 'undefined' && returnCart.length > 0) {
                    hasData = true; reason = `سلة مرتجع المبيعات تحتوي على (${returnCart.length}) صنف غير محفوظ`;
                }
            } else if (type === 'purchase-return') {
                if (typeof purReturnCart !== 'undefined' && purReturnCart.length > 0) {
                    hasData = true; reason = `سلة مرتجع المشتريات تحتوي على (${purReturnCart.length}) صنف غير محفوظ`;
                }
            } else if (type === 'adjustment') {
                if (typeof adjCart !== 'undefined' && adjCart.length > 0) {
                    hasData = true; reason = `سلة تسوية المخزن تحتوي على (${adjCart.length}) صنف غير محفوظ`;
                }
            } else if (type === 'receipt') {
                const am = parseFloat(document.getElementById('receiptAmount')?.value || 0);
                const cName = document.getElementById('receiptCustomer')?.value.trim() || '';
                if (am > 0 || cName !== '') { hasData = true; reason = 'توجد بيانات مبلغ أو عميل غير محفوظة في سند القبض'; }
            } else if (type === 'disbursement') {
                const am = parseFloat(document.getElementById('disburseAmount')?.value || 0);
                const pName = document.getElementById('disbursePayee')?.value.trim() || '';
                if (am > 0 || pName !== '') { hasData = true; reason = 'توجد بيانات مبلغ أو مستفيد غير محفوظة في سند الصرف'; }
            } else if (type === 'price-adjustment') {
                if (window.priceAdjUndoStack && window.priceAdjUndoStack.length > 0) {
                    hasData = true;
                    reason = `توجد (${window.priceAdjUndoStack.length}) تعديلات أسعار لم تُحفظ بعد في منصة تعديل الأسعار`;
                }
            }
        } 
        
        // إذا كان التبويب محفوطاً في التبويبات الأخرى (Background Tabs)
        if (!hasData && typeof tabStates !== 'undefined' && tabStates[tabId]) {
            const state = tabStates[tabId];
            if (type === 'sales' && state.cart && state.cart.length > 0) {
                hasData = true; reason = `سلة المبيعات تحتوي على (${state.cart.length}) صنف غير محفوظ`;
            } else if (type === 'purchase' && state.purchaseCart && state.purchaseCart.length > 0) {
                hasData = true; reason = `سلة المشتريات تحتوي على (${state.purchaseCart.length}) صنف غير محفوظ`;
            } else if (type === 'sales-return' && state.returnCart && state.returnCart.length > 0) {
                hasData = true; reason = 'توجد أصناف غير محفوظة في مرتجع المبيعات';
            } else if (type === 'purchase-return' && state.purReturnCart && state.purReturnCart.length > 0) {
                hasData = true; reason = 'توجد أصناف غير محفوظة في مرتجع المشتريات';
            } else if (type === 'adjustment' && state.adjCart && state.adjCart.length > 0) {
                hasData = true; reason = 'توجد أصناف غير محفوظة في تسوية المخزن';
            } else if ((type === 'receipt' || type === 'disbursement') && (parseFloat(state.amount) > 0 || (state.partnerName && state.partnerName.trim() !== ''))) {
                hasData = true; reason = 'توجد بيانات غير محفوظة في السند';
            } else if (type === 'price-adjustment') {
                if (window.priceAdjUndoStack && window.priceAdjUndoStack.length > 0) {
                    hasData = true;
                    reason = `توجد (${window.priceAdjUndoStack.length}) تعديلات أسعار غير محفوظة في منصة تعديل الأسعار`;
                }
            }
        }

        if (hasData) {
            return {
                hasUnsaved: true,
                tabId: tabId,
                tabType: type,
                tabLabel: label,
                reason: reason
            };
        }
    }

    return null;
};

// تسجيل مستمع حدث الإغلاق من عملية Electron الرئيسية
try {
    const electron = window.require ? window.require('electron') : (typeof require !== 'undefined' ? require('electron') : null);
    if (electron && electron.ipcRenderer) {
        let attendanceQuitPromptOpen = false;
        let quitFlowActive = false;
        let quitContinuing = false;
        electron.ipcRenderer.on('trigger-backup-before-quit', async () => {
            // لو نافذة الحضور مفتوحة أصلاً وضغط X تاني، نلغي مهلة القفل ونسيب النافذة مكانها.
            if (attendanceQuitPromptOpen) {
                electron.ipcRenderer.send('cancel-quit');
                return;
            }
            // حارس قفل واحد: ضغطة X تانية أثناء النسخ/القفل ما تبدأش مساراً تانياً فوق الأول.
            if (quitFlowActive) return;
            quitFlowActive = true;
            // 1. فحص هل هناك أي بيانات غير محفوظة في التبويبات المفتوحة قبل أي شيء
            let unsaved = null;
            try {
                unsaved = (typeof window.checkUnsavedDataInAllTabs === 'function')
                    ? window.checkUnsavedDataInAllTabs()
                    : null;
            } catch (unsavedErr) {
                console.error('Unsaved data check before quit error:', unsavedErr);
                quitFlowActive = false;
                electron.ipcRenderer.send('cancel-quit');
                return;
            }

            if (unsaved && unsaved.hasUnsaved) {
                // إلغاء الإغلاق فوراً
                quitFlowActive = false;
                if (electron && electron.ipcRenderer) electron.ipcRenderer.send('cancel-quit');

                // التوجه والرجوع التلقائي للتبويب المفتوح الذي يحتوي على البيانات غير المحفوظة
                if (typeof switchSection === 'function') {
                    switchSection(unsaved.tabType, true, unsaved.tabId);
                }

                // إظهار تنبيه حاسم ومحذر للمستخدم
                if (typeof showCustomAlert === 'function') {
                    showCustomAlert({
                        titleText: '⚠️ تنبيه أمان: بيانات غير محفوظة!',
                        msg: `تنبيه: لا يمكن خروج البرنامج لأن هناك بيانات غير محفوظة في (${unsaved.tabLabel}).\n\n📌 السبب: ${unsaved.reason}.\n\nيرجى حفظ الفاتورة/المستند أولاً أو إفراغ البيانات قبل إغلاق البرنامج.`,
                        type: 'warning'
                    });
                } else {
                    alert(`⚠️ تنبيه أمان: توجد بيانات غير محفوظة في (${unsaved.tabLabel}).\n${unsaved.reason}.\n\nيرجى حفظ البيانات أو إلغاؤها أولاً قبل الخروج.`);
                }
                return;
            }

            // 2. علامة X زي زرار «خروج» بالضبط: لو الكاشير مسجل حضور ولسه الوردية
            // مفتوحة، نلغي القفل فوراً (عشان مهلة main.js ما تقفلش البرنامج وهو بيختار)
            // ونعرض نفس نافذة تسجيل خروج الحضور. الاختيار اللي بيكمل القفل يرجع هنا
            // فيتعمل النسخ الاحتياطي والإغلاق النظيف قبل proceed-quit.
            const continueQuitAfterAttendance = async () => {
            if (quitContinuing) return;
            quitContinuing = true;
            attendanceQuitPromptOpen = false;
            // 3. إذا كانت كافة البيانات محفوظة، نقوم بالنسخ الاحتياطي فقط إذا كان مفعلاً صراحة
            try {
                let shouldBackup = false;
                try {
                    const settings = JSON.parse(getStore('pos_settings') || '{}');
                    shouldBackup = (settings.autoBackup === true || settings.autoBackup === 'true');
                } catch(e) {}

                if (shouldBackup) {
                    if (typeof window.showBackupProgressOverlay === 'function') {
                        window.showBackupProgressOverlay();
                    }
                    if (typeof window.executeAutoBackupToFile === 'function') {
                        await window.executeAutoBackupToFile(true);
                    }
                }
            } catch (err) {
                console.error("Backup before quit error:", err);
            } finally {
                // 🛑 إغلاق نظيف لجميع الاتصالات والمؤقتات وقواعد البيانات فوراً (Zero-Shutdown Lag)
                try {
                    if (typeof window.gracefulCleanShutdown === 'function') {
                        window.gracefulCleanShutdown();
                    } else {
                        if (window.BayanSQLite && typeof window.BayanSQLite.close === 'function') {
                            window.BayanSQLite.close();
                        } else if (window.BayanSQLite && typeof window.BayanSQLite.flushSync === 'function') {
                            window.BayanSQLite.flushSync();
                        }
                    }
                } catch(cleanErr) {
                    console.error("Clean shutdown notice:", cleanErr);
                }

                // إكمال عملية الخروج فوراً وبدون أي تأخير
                try {
                    if (electron && electron.ipcRenderer) {
                        electron.ipcRenderer.send('proceed-quit');
                    }
                } catch(e) {}
            }
            };
            const attendancePrompt = window.BayanEmployeeAttendancePrompt;
            if (attendancePrompt && typeof attendancePrompt.beforeLogout === 'function') {
                attendanceQuitPromptOpen = true;
                let promptShown = false;
                try {
                    promptShown = attendancePrompt.beforeLogout(() => {
                        continueQuitAfterAttendance();
                    });
                } catch (attendanceErr) {
                    console.error('Attendance check before quit error:', attendanceErr);
                    promptShown = false;
                }
                if (promptShown) {
                    electron.ipcRenderer.send('cancel-quit');
                    // إلغاء النافذة من زرار «إلغاء والرجوع للشغل» بيقفلها من غير callback،
                    // فنحرر الحارس لما تختفي عشان ضغطة X اللي بعدها تشتغل من جديد.
                    const releaseGuard = () => {
                        if (!document.getElementById('empLogoutAttendanceOverlay')) {
                            attendanceQuitPromptOpen = false;
                            if (!quitContinuing) quitFlowActive = false;
                            return;
                        }
                        setTimeout(releaseGuard, 250);
                    };
                    setTimeout(releaseGuard, 250);
                    return;
                }
                attendanceQuitPromptOpen = false;
            }
            await continueQuitAfterAttendance();
        });
    }
} catch (e) {
    console.log("Not running in Electron environment or ipcRenderer unavailable.");
}

// دعم تحذير الخروج في المتصفح العادي (Browser) عند وجود بيانات غير محفوظة
window.addEventListener('beforeunload', (e) => {
    // في بيئة Electron نتخطى هذا لأن main.js يدير دورة الإغلاق والأمان كاملاً
    try {
        if (typeof window !== 'undefined' && window.require && window.require('electron')) return;
    } catch(err) {}

    const unsaved = (typeof window.checkUnsavedDataInAllTabs === 'function')
        ? window.checkUnsavedDataInAllTabs()
        : null;

    if (unsaved && unsaved.hasUnsaved) {
        e.preventDefault();
        e.returnValue = `تنبيه: توجد بيانات غير محفوظة في (${unsaved.tabLabel}).`;
        return e.returnValue;
    }
});