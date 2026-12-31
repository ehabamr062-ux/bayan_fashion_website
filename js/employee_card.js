/**
 * قسم «كارت موظف» — موظفون + حضور برقم سري وخصم وتقرير شهر + مبيعات وعمولة وسلف ومكافآت وإجمالي مستحق
 * ملف مستقل: الصفحة تُحقن ديناميكياً، والبيانات محلية في SQLite فقط (باقات offline).
 * لا مزامنة سحابية. ربط المبيعات مبني على اسم السيلز المحفوظ على الفاتورة.
 */
(function initEmployeeCard() {
    if (typeof window === 'undefined') return;

    function db() {
        return (window.BayanSQLite && window.BayanSQLite.db) ? window.BayanSQLite.db : null;
    }
    function markDirty() {
        // حفظ فوري في نسخة المتصفح بنفس آلية البرنامج، حتى لا يضيع آخر تسجيل لو أُغلق فجأة.
        // في desktop الكتابة على القرص فورية أصلاً وschedulePersist لا يضر.
        if (!window.BayanSQLite) return;
        window.BayanSQLite._isDirty = true;
        if (typeof window.BayanSQLite.schedulePersist === 'function') window.BayanSQLite.schedulePersist(50);
    }
    function esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function money(n) {
        const v = Number(n) || 0;
        return v.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    // صورة الموظف/الكاشير: نسخة مصغرة فقط في قاعدة البيانات حتى يفضل البرنامج خفيفاً
    const EMP_PHOTO_MAX_CHARS = 360000;
    function validEmployeePhoto(value) {
        return typeof value === 'string' && value.length <= EMP_PHOTO_MAX_CHARS &&
            /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
    }
    function employeeInitial(name) {
        const clean = String(name || '').trim();
        return clean ? Array.from(clean)[0] : '؟';
    }
    function employeePhotoHtml(emp, className) {
        const cls = className || 'emp-avatar';
        if (emp && validEmployeePhoto(emp.photo_data)) {
            return `<img class="${cls}" src="${emp.photo_data}" alt="صورة ${esc(emp.name || 'الموظف')}">`;
        }
        return `<span class="${cls} emp-avatar-fallback" aria-hidden="true">${esc(employeeInitial(emp && emp.name))}</span>`;
    }

    // ---------- الصلاحيات: نفس نظام البرنامج (currentUser.role) ----------
    function currentAppUser() {
        try { return window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null); }
        catch (e) { return window.currentUser || null; }
    }
    function isManager() {
        const u = currentAppUser();
        if (!u) return false;
        const role = String(u.role || '').toLowerCase().trim();
        return role === 'admin' || role === 'manager' || role === 'owner' ||
            role === 'مدير' || role === 'مدير النظام' || u.isAdmin === true || u.id === 'admin';
    }
    function requireManager() {
        if (isManager()) return true;
        alert('الحتة دي للمدير فقط. الكاشير يقدر يسجل دخول وخروج بس برقمه السري.');
        return false;
    }
    // صلاحية «إظهار قسم كارت موظف» من الإعدادات > المستخدمين:
    // الصح وحده يظهر القسم لغير المدير، وغياب الصلاحية عند مستخدم قديم يعني مخفي.
    // المدير يرى القسم دائماً بصرف النظر عن المربع.
    function canViewEmployeeCard(user) {
        const u = user || currentAppUser();
        if (!u) return false;
        // أحدث نسخة من المستخدم في مصفوفة users المحملة من SQLite تحكم، حتى لو تغيرت الصلاحية أو الرتبة أثناء الجلسة.
        let fresh = u;
        const list = (typeof window.users !== 'undefined' && Array.isArray(window.users)) ? window.users : null;
        if (list && u.id != null) {
            const found = list.find(x => x && x.id != null && String(x.id) === String(u.id));
            if (found) fresh = found;
        }
        if (fresh.isFrozen) return false;
        const role = String(fresh.role || '').toLowerCase().trim();
        if (role === 'admin' || role === 'manager' || role === 'owner' ||
            role === 'مدير' || role === 'مدير النظام' || fresh.isAdmin === true || fresh.id === 'admin') {
            return true;
        }
        return !!(fresh.permissions && fresh.permissions.general &&
            fresh.permissions.general.employee_card === true);
    }
    function clearEmployeeCardDom() {
        ['empCardList', 'empCardDetail', 'empCardForm', 'empManagerTools', 'empAddEmployeeBar', 'empSearchBar', 'empColsBar', 'empPinBox']
            .forEach(id => {
                const el = document.getElementById(id);
                if (el) el.innerHTML = '';
            });
        const ov = document.getElementById('employee-card-section');
        if (ov) { ov.classList.remove('open'); ov.classList.add('hidden'); }
    }
    function requireEmployeeCardAccess() {
        if (canViewEmployeeCard()) return true;
        alert('قسم «كارت موظف» مش ظاهر لحسابك. المدير يقدر يفعّله من الإعدادات > المستخدمين > إظهار قسم كارت موظف.');
        clearEmployeeCardDom();
        return false;
    }
    function actorName() {
        const u = currentAppUser();
        return u && (u.name || u.username) ? String(u.name || u.username) : '';
    }
    function normalizeIdentity(value) {
        return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
    }
    function isManagerAccount(user) {
        if (!user) return false;
        const role = String(user.role || '').toLowerCase().trim();
        return role === 'admin' || role === 'manager' || role === 'owner' ||
            role === 'مدير' || role === 'مدير النظام' || user.isAdmin === true ||
            String(user.id) === 'admin' || String(user.id) === '1';
    }
    function appUsers() {
        return (typeof window.users !== 'undefined' && Array.isArray(window.users)) ? window.users : [];
    }
    // حسابات الدخول القابلة للربط بموظف: كل مستخدمي البرنامج ما عدا المدير.
    // لا نعرض أي كلمة مرور أو رقم سري، الاسم واسم الدخول فقط.
    function linkableUsers() {
        return appUsers().filter(u => u && u.id != null && !isManagerAccount(u));
    }
    function userDisplayName(user) {
        if (!user) return '';
        const name = String(user.name || '').trim();
        const username = String(user.username || '').trim();
        if (name && username && normalizeIdentity(name) !== normalizeIdentity(username)) {
            return name + ' (' + username + ')';
        }
        return name || username || ('حساب ' + user.id);
    }
    function linkedUserIdOf(emp) {
        const v = emp && emp.linked_user_id;
        return (v == null || String(v).trim() === '') ? null : String(v).trim();
    }
    // ربط المشتريات: حساب العميل في قسم الحسابات (accounts.name هو مفتاح
    // الحركات partner)، منفصل تماماً عن ربط حساب الدخول للحضور.
    function linkedAccountNameOf(emp) {
        const v = emp && emp.linked_account_name;
        return (v == null || String(v).trim() === '') ? null : String(v).trim();
    }
    function linkableAccounts() {
        if (!ensureTables()) return [];
        try {
            return query('SELECT id, name, code, type FROM accounts ORDER BY name ASC;')
                .filter(a => a && String(a.name || '').trim());
        } catch (e) { return []; }
    }
    // حركات حساب المشتريات في فترة: البيع الآجل مرة واحدة على الحساب،
    // والقبض/المرتجع يقللوا الرصيد. الرصيد الحالي من محرك الحسابات نفسه.
    function accountPeriod(emp, periodInput) {
        const period = normalizePeriod(periodInput, emp);
        const name = linkedAccountNameOf(emp);
        const empty = { linked: false, name: null, exists: false, balance: 0, purchases: 0, returns: 0, payments: 0, salaryDeductions: 0, list: [] };
        if (!name || !ensureTables()) return empty;
        const acc = query('SELECT id, name, code, type FROM accounts WHERE name = ? LIMIT 1;', [name])[0] || null;
        let balance = 0;
        try {
            if (window.BayanSQLite && typeof window.BayanSQLite.getAccountBalanceDirect === 'function') {
                balance = Number(window.BayanSQLite.getAccountBalanceDirect(name)) || 0;
            } else if (typeof window.getAccountBalance === 'function') {
                balance = Number(window.getAccountBalance(name)) || 0;
            }
        } catch (e) { balance = 0; }
        const partners = [name];
        if (acc && acc.code && String(acc.code).trim() && String(acc.code).trim() !== name) partners.push(String(acc.code).trim());
        const ph = partners.map(() => '?').join(',');
        const afterTo = addDaysStr(period.to, 1);
        const rows = query(
            'SELECT invoiceId, type, method, MIN(dateISO) AS dateISO, SUM(total) AS total, MAX(paidAmount) AS paid, MAX(remaining) AS remaining ' +
            'FROM transactions WHERE partner IN (' + ph + ') AND dateISO >= ? AND dateISO < ? ' +
            "AND (status IS NULL OR LOWER(status) != 'void') " +
            'GROUP BY invoiceId, type, method ORDER BY dateISO ASC, invoiceId ASC;',
            [...partners, period.from, afterTo]);
        let purchases = 0, returns = 0, payments = 0, salaryDeductions = 0;
        const list = rows.map(r => {
            const total = Math.abs(Number(r.total) || 0);
            const paid = Math.abs(Number(r.paid) || 0);
            const method = String(r.method || '');
            const credit = /آجل|اجل|ذمم|تقسيط|حساب/.test(method) || (Number(r.remaining) || 0) > 0;
            let effect = 0, kind = r.type || '';
            if (/مرتجع بيع/.test(kind)) { effect = credit ? -Math.max(0, total - paid) : 0; returns += Math.abs(effect); }
            else if (/بيع/.test(kind)) { effect = credit ? Math.max(0, total - paid) : 0; purchases += effect; }
            else if (/قبض|توريد/.test(kind)) {
                effect = -total;
                // خصم المشتريات من المرتب تسوية حساب لوحده، مش دفعة كاش دفعها الموظف،
                // فيظهر منفصلاً عن «دفع جزء» حتى لا يبان مخصوم مرتين في الكارت والورقة.
                if (/خصم من المرتب/.test(method)) salaryDeductions += total; else payments += total;
            }
            else if (/صرف|دفع/.test(kind)) { effect = total; }
            return { invoiceId: r.invoiceId, date: String(r.dateISO || '').slice(0, 10), type: kind, method, total, paid, effect };
        }).filter(r => r.effect !== 0 || /بيع|قبض/.test(r.type));
        return { linked: true, name, exists: !!acc, balance, purchases, returns, payments, salaryDeductions, list };
    }
    window.BayanEmployeeAccountLink = { linkedAccountNameOf, accountPeriod };
    // الكاشير لا يرى قائمة الموظفين أبداً: إما كرته وحده لو مربوط بموظف واحد،
    // أو شاشة رقم سري عامة من غير أي اسم لو الربط غير مؤكد.
    // الربط الصريح linked_user_id هو الحكم الأول، حتى لو الأسماء مختلفة تماماً.
    // الاسم القديم fallback للتركيبات القديمة فقط، وموظف مربوط صراحة بحساب
    // آخر لا يظهر لمستخدم مختلف لمجرد تشابه الاسم.
    function currentCashierEmployee(list) {
        if (isManager()) return null;
        const u = currentAppUser();
        if (!u || u.id == null) return null;
        // أحدث نسخة من الحساب تحكم: حساب اتحذف أو اتجمّد أثناء الجلسة لا يسجل حضوراً.
        const users = appUsers();
        let fresh = u;
        if (users.length) {
            const found = users.find(x => x && x.id != null && String(x.id) === String(u.id));
            if (!found) return null;
            fresh = found;
        }
        if (fresh.isFrozen || isManagerAccount(fresh)) return null;
        const employees = Array.isArray(list) ? list : (listEmployees() || []);
        const explicit = employees.filter(emp => linkedUserIdOf(emp) === String(fresh.id));
        if (explicit.length === 1) return explicit[0];
        if (explicit.length > 1) return null;
        const identities = [fresh.name, fresh.username].map(normalizeIdentity).filter(Boolean);
        if (!identities.length) return null;
        const matches = employees.filter(emp => !linkedUserIdOf(emp) && (
            identities.includes(normalizeIdentity(emp.name)) ||
            identities.includes(normalizeIdentity(emp.salesperson_name))));
        return matches.length === 1 ? matches[0] : null;
    }
    // عند حذف حساب دخول من الإعدادات نمسح ربطه من كارت الموظف حتى لا يبقى ربط وهمي.
    window.BayanEmployeeCardLink = {
        clearUserLink: function (userId) {
            if (userId == null || !ensureTables()) return false;
            try {
                db().run('UPDATE employees SET linked_user_id = NULL WHERE linked_user_id = ?;', [String(userId)]);
                markDirty();
                return true;
            } catch (e) { console.error('[EmployeeCard link]', e); return false; }
        }
    };
    // بصمة الرقم السري (لا يُحفظ الرقم نفسه أبداً في القاعدة أو النسخة الاحتياطية)
    function pinHash(pin) {
        const text = 'bayan-employee-attendance-pin-v1|' + String(pin || '');
        let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
        for (let i = 0; i < text.length; i++) {
            const ch = text.charCodeAt(i);
            h1 = Math.imul(h1 ^ ch, 2654435761);
            h2 = Math.imul(h2 ^ ch, 1597334677);
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return 'v1:' + (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
    }
    function validPin(pin) { return /^\d{4,8}$/.test(String(pin || '')); }

    // إنشاء الجداول المحلية من ملف القسم نفسه، من غير لمس الجداول الشغالة
    let tablesReady = false;
    function ensureTables() {
        const gate = window.BayanPreUpdateBackupGate;
        if (gate && gate.state && gate.state.status !== 'done' && gate.state.status !== 'skipped') return false;
        const d = db(); if (!d) return false;
        if (tablesReady) return true;
        d.run(`CREATE TABLE IF NOT EXISTS employees (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            monthly_salary REAL DEFAULT 0,
            shift_start TEXT DEFAULT '09:00',
            work_hours REAL DEFAULT 8,
            commission_pct REAL DEFAULT 0,
            is_active INTEGER DEFAULT 1,
            created_at TEXT,
            updated_at TEXT
        );`);
        d.run(`CREATE TABLE IF NOT EXISTS employee_attendance (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER NOT NULL,
            work_date TEXT NOT NULL,
            check_in TEXT,
            check_out TEXT,
            late_minutes INTEGER DEFAULT 0,
            deduction REAL DEFAULT 0,
            note TEXT
        );`);
        // أعمدة المرحلة الثانية تضاف بأمان لو الجداول موجودة من المرحلة الأولى
        const empCols = query('PRAGMA table_info(employees);').map(c => c.name);
        if (!empCols.includes('late_grace_minutes')) d.run('ALTER TABLE employees ADD COLUMN late_grace_minutes INTEGER DEFAULT 0;');
        if (!empCols.includes('weekly_off_day')) d.run('ALTER TABLE employees ADD COLUMN weekly_off_day INTEGER DEFAULT 5;');
        // سعر ساعة يدوي (0 = يُشتق من المرتب) وطريقة الحساب المعتمدة: monthly أو hourly
        if (!empCols.includes('hourly_rate')) d.run('ALTER TABLE employees ADD COLUMN hourly_rate REAL DEFAULT 0;');
        if (!empCols.includes('pay_mode')) d.run("ALTER TABLE employees ADD COLUMN pay_mode TEXT DEFAULT 'monthly';");
        // ربط الموظف باسم السيلز على الفاتورة (فاضي = اسم الموظف نفسه)
        if (!empCols.includes('salesperson_name')) d.run('ALTER TABLE employees ADD COLUMN salesperson_name TEXT;');
        // الرقم السري للحضور: يُحفظ كبصمة فقط، لا كنص صريح
        if (!empCols.includes('attendance_pin_hash')) d.run('ALTER TABLE employees ADD COLUMN attendance_pin_hash TEXT;');
        // صورة الموظف/الكاشير المصغرة (data URL صغيرة) داخل نفس جدول الموظفين
        if (!empCols.includes('photo_data')) d.run('ALTER TABLE employees ADD COLUMN photo_data TEXT;');
        // ربط صريح بحساب دخول البرنامج: المدير يختاره من قائمة في نموذج الموظف،
        // ويتحفظ في SQLite نفسها. نص لأن أرقام الحسابات قد تأتي رقماً أو نصاً.
        if (!empCols.includes('linked_user_id')) d.run('ALTER TABLE employees ADD COLUMN linked_user_id TEXT;');
        // ربط حساب المشتريات في قسم الحسابات (اسم الحساب، فريد لموظف واحد)
        if (!empCols.includes('linked_account_name')) d.run('ALTER TABLE employees ADD COLUMN linked_account_name TEXT;');
        // ميعاد جمعة خاص اختياري: لو اتكتب حضور الجمعة تبقى يوم شغل بميعادها
        // (المحل بيفتح 4 الجمعة) بدل إجازة أسبوعية، ولو فاضي تفضل إجازة زي ما هي.
        if (!empCols.includes('friday_shift_start')) d.run('ALTER TABLE employees ADD COLUMN friday_shift_start TEXT;');
        if (!empCols.includes('friday_shift_end')) d.run('ALTER TABLE employees ADD COLUMN friday_shift_end TEXT;');
        // ميعاد الخروج صريح في الكارت، والبيانات القديمة من غيره يتحسب من الحضور + ساعات العمل.
        if (!empCols.includes('shift_end')) d.run('ALTER TABLE employees ADD COLUMN shift_end TEXT;');
        // السلف والمكافآت: سجلات حقيقية في قاعدة البيانات تدخل النسخ الاحتياطي والاستعادة
        d.run(`CREATE TABLE IF NOT EXISTS employee_adjustments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER NOT NULL,
            adj_date TEXT NOT NULL,
            adj_type TEXT NOT NULL,
            amount REAL NOT NULL DEFAULT 0,
            note TEXT,
            created_by TEXT,
            created_at TEXT,
            updated_at TEXT
        );`);
        const attCols = query('PRAGMA table_info(employee_attendance);').map(c => c.name);
        if (!attCols.includes('status')) d.run("ALTER TABLE employee_attendance ADD COLUMN status TEXT DEFAULT 'present';");
        // ربط السلفة/المكافأة بسند صرف واحد في اليومية والخزينة:
        // voucher_key مفتاح فريد ثابت للسجل، وvoucher_invoice_id رقم سند الصرف نفسه.
        // السجلات القديمة من غير مفتاح تفضل زي ما هي ولا يتعملها سند بأثر رجعي
        // (عشان ما تتكررش لو المدير كان سجلها صرف يدوي قبل كده)، وتتزامن أول ما تتعدل.
        const adjCols = query('PRAGMA table_info(employee_adjustments);').map(c => c.name);
        if (!adjCols.includes('voucher_key')) d.run('ALTER TABLE employee_adjustments ADD COLUMN voucher_key TEXT;');
        if (!adjCols.includes('voucher_invoice_id')) d.run('ALTER TABLE employee_adjustments ADD COLUMN voucher_invoice_id TEXT;');
        try {
            d.run("CREATE UNIQUE INDEX IF NOT EXISTS idx_adj_voucher_key ON employee_adjustments(voucher_key) WHERE voucher_key IS NOT NULL AND voucher_key <> '';");
        } catch (e) {
            try { d.run('CREATE INDEX IF NOT EXISTS idx_adj_voucher_key_lookup ON employee_adjustments(voucher_key);'); } catch (e2) { }
        }
        // تسجيل صرف مرتب فترة: لقطة الحساب وقت الصرف + سند صرف الكاش الصافي
        // + سند قبض تسوية خصم المشتريات، وكلهم مربوطين بمفاتيح فريدة.
        // فهرس فريد (موظف + من + إلى) يمنع صرف نفس الفترة مرتين.
        d.run(`CREATE TABLE IF NOT EXISTS employee_salary_payouts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER NOT NULL,
            period_from TEXT NOT NULL,
            period_to TEXT NOT NULL,
            period_label TEXT,
            pay_date TEXT NOT NULL,
            base_salary REAL DEFAULT 0,
            absence_deduction REAL DEFAULT 0,
            late_deduction REAL DEFAULT 0,
            approved_total REAL DEFAULT 0,
            commission REAL DEFAULT 0,
            bonuses REAL DEFAULT 0,
            advances REAL DEFAULT 0,
            paid_bonuses REAL DEFAULT 0,
            total_due REAL DEFAULT 0,
            amount_owed REAL DEFAULT 0,
            present_days INTEGER DEFAULT 0,
            absent_days INTEGER DEFAULT 0,
            leave_days INTEGER DEFAULT 0,
            late_minutes INTEGER DEFAULT 0,
            worked_minutes INTEGER DEFAULT 0,
            purchases_deduction REAL DEFAULT 0,
            manual_purchase_items TEXT,
            manual_purchase_total REAL DEFAULT 0,
            cash_paid REAL DEFAULT 0,
            account_name TEXT,
            account_balance_before REAL DEFAULT 0,
            account_balance_after REAL DEFAULT 0,
            cash_voucher_key TEXT,
            cash_voucher_invoice_id TEXT,
            receipt_voucher_key TEXT,
            receipt_voucher_invoice_id TEXT,
            note TEXT,
            created_by TEXT,
            created_at TEXT,
            updated_at TEXT
        );`);
        try {
            d.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_payout_emp_period ON employee_salary_payouts(employee_id, period_from, period_to);');
        } catch (e) {
            try { d.run('CREATE INDEX IF NOT EXISTS idx_payout_emp_period_lookup ON employee_salary_payouts(employee_id, period_from, period_to);'); } catch (e2) { }
        }
        try { d.run('CREATE INDEX IF NOT EXISTS idx_payout_emp_date ON employee_salary_payouts(employee_id, pay_date);'); } catch (e) { }
        // بنود شراء محفوظة قبل صرف المرتب: جدول حقيقي في قاعدة البيانات،
        // فالحفظ والتعديل والحذف يفضلوا بعد قفل وفتح البرنامج ويدخلوا النسخة الاحتياطية.
        d.run(`CREATE TABLE IF NOT EXISTS employee_manual_purchases (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            employee_id INTEGER NOT NULL,
            period_from TEXT NOT NULL,
            period_to TEXT NOT NULL,
            amount REAL NOT NULL DEFAULT 0,
            note TEXT,
            purchase_date TEXT,
            created_at TEXT,
            updated_at TEXT
        );`);
        try {
            const manualCols = query('PRAGMA table_info(employee_manual_purchases);').map(c => c.name);
            if (!manualCols.includes('purchase_date')) d.run('ALTER TABLE employee_manual_purchases ADD COLUMN purchase_date TEXT;');
        } catch (e) { }
        try { d.run('CREATE INDEX IF NOT EXISTS idx_manual_emp_period ON employee_manual_purchases(employee_id, period_from, period_to, id);'); } catch (e) { }
        const payoutCols = query('PRAGMA table_info(employee_salary_payouts);').map(c => c.name);
        if (!payoutCols.includes('manual_purchase_items')) d.run('ALTER TABLE employee_salary_payouts ADD COLUMN manual_purchase_items TEXT;');
        if (!payoutCols.includes('manual_purchase_total')) d.run('ALTER TABLE employee_salary_payouts ADD COLUMN manual_purchase_total REAL DEFAULT 0;');
        // أسماء السيلز: قاعدة البيانات هي الأصل، وlocalStorage نسخة عرض سريعة لشاشة البيع
        d.run(`CREATE TABLE IF NOT EXISTS salespeople (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            is_active INTEGER DEFAULT 1,
            created_at TEXT,
            updated_at TEXT
        );`);
        // فهارس قوية حسب الاستعلامات الفعلية، وإنشاؤها آمن على قاعدة موجودة (IF NOT EXISTS)
        const indexes = [
            // قائمة الموظفين مرتبة بالمفعّل ثم الاسم
            'CREATE INDEX IF NOT EXISTS idx_employees_active_name ON employees(is_active DESC, name ASC);',
            'CREATE INDEX IF NOT EXISTS idx_employees_name ON employees(name);',
            'CREATE INDEX IF NOT EXISTS idx_salespeople_active_name ON salespeople(is_active DESC, name ASC);',
            // تقرير موظف في شهر وحضور يوم بعينه: أهم استعلام
            'CREATE INDEX IF NOT EXISTS idx_att_emp_date ON employee_attendance(employee_id, work_date);',
            // نفس التقرير مع فلترة/تجميع بالحالة من غير رجوع للجدول
            'CREATE INDEX IF NOT EXISTS idx_att_emp_date_status ON employee_attendance(employee_id, work_date, status);',
            // إجماليات موظف حسب الحالة عبر الشهور (حاضر/غاب/إجازة)
            'CREATE INDEX IF NOT EXISTS idx_att_emp_status_date ON employee_attendance(employee_id, status, work_date);',
            // حضور كل الموظفين في يوم/شهر معين
            'CREATE INDEX IF NOT EXISTS idx_att_date_status ON employee_attendance(work_date, status);',
            'CREATE INDEX IF NOT EXISTS idx_att_date ON employee_attendance(work_date);',
            'CREATE INDEX IF NOT EXISTS idx_att_status_date ON employee_attendance(status, work_date);',
            // مبيعات موظف في شهر: اسم السيلز + النوع + التاريخ
            'CREATE INDEX IF NOT EXISTS idx_tx_salesperson_type_date ON transactions(salesperson, type, dateISO);',
            // مرتجع مرتبط بفاتورته الأصلية لخصم عمولته من بائعها
            'CREATE INDEX IF NOT EXISTS idx_tx_orig_type_date ON transactions(originalInvoiceId, type, dateISO);',
            // سلف ومكافآت موظف في شهر، وتقرير كل الموظفين في شهر
            'CREATE INDEX IF NOT EXISTS idx_adj_emp_date_type ON employee_adjustments(employee_id, adj_date, adj_type);',
            'CREATE INDEX IF NOT EXISTS idx_adj_date_type_emp ON employee_adjustments(adj_date, adj_type, employee_id);',
            // فهارس مغطية قوية لفلترة أي فترة: الرد من الفهرس نفسه من غير رجوع متكرر للجدول
            'CREATE INDEX IF NOT EXISTS idx_att_emp_period_cover ON employee_attendance(employee_id, work_date, id, status, check_in, check_out, late_minutes, deduction, note);',
            'CREATE INDEX IF NOT EXISTS idx_att_period_emp_cover ON employee_attendance(work_date, employee_id, id, status, check_in, check_out, late_minutes, deduction, note);',
            'CREATE INDEX IF NOT EXISTS idx_adj_emp_period_cover ON employee_adjustments(employee_id, adj_date, id, adj_type, amount, note, created_by, created_at, updated_at);',
            'CREATE INDEX IF NOT EXISTS idx_adj_period_emp_cover ON employee_adjustments(adj_date, employee_id, id, adj_type, amount);',
            'CREATE INDEX IF NOT EXISTS idx_emp_active_id_name ON employees(is_active DESC, id, name, salesperson_name);',
            'CREATE INDEX IF NOT EXISTS idx_tx_salesperson_period_cover ON transactions(salesperson, dateISO, type, status, invoiceId, total, partner);',
            'CREATE INDEX IF NOT EXISTS idx_tx_return_period_cover ON transactions(originalInvoiceId, dateISO, type, status, invoiceId, total);'
        ];
        indexes.forEach(sql => { try { d.run(sql); } catch (e) { console.error('[EmployeeCard index]', e); } });
        // حساب دخول واحد لا يرتبط بموظفين: فهرس فريد جزئي على الربط الصريح فقط.
        // لو قاعدة قديمة فيها تكرار أصلاً يفشل إنشاؤه بأمان ويفضل فحص الحفظ في النموذج هو الحكم.
        try {
            d.run("CREATE UNIQUE INDEX IF NOT EXISTS idx_employees_linked_user ON employees(linked_user_id) WHERE linked_user_id IS NOT NULL AND linked_user_id <> '';");
        } catch (e) {
            try { d.run('CREATE INDEX IF NOT EXISTS idx_employees_linked_user_lookup ON employees(linked_user_id);'); } catch (e2) { }
        }
        try {
            d.run("CREATE UNIQUE INDEX IF NOT EXISTS idx_employees_linked_account ON employees(linked_account_name) WHERE linked_account_name IS NOT NULL AND linked_account_name <> '';");
        } catch (e) {
            try { d.run('CREATE INDEX IF NOT EXISTS idx_employees_linked_account_lookup ON employees(linked_account_name);'); } catch (e2) { }
        }
        tablesReady = true;
        markDirty();
        return true;
    }

    function query(sql, params) {
        const d = db(); if (!d) return [];
        try {
            const stmt = d.prepare(sql);
            if (params && params.length) stmt.bind(params);
            const rows = [];
            while (stmt.step()) rows.push(stmt.getAsObject());
            stmt.free();
            return rows;
        } catch (e) { console.error('[EmployeeCard]', e); return []; }
    }

    function listEmployees() {
        if (!ensureTables()) return null;
        return query('SELECT * FROM employees ORDER BY is_active DESC, name ASC;');
    }

    // ---------- أسماء السيلز: القاعدة أصل وlocalStorage نسخة عرض ----------
    function salesCacheRead() {
        try {
            const raw = typeof getStore === 'function' ? getStore('bayan_salespeople_list') : localStorage.getItem('bayan_salespeople_list');
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed.map(x => String(x || '').trim()).filter(Boolean) : [];
        } catch (e) { return []; }
    }
    function salesCacheWrite(list) {
        try {
            if (typeof setStore === 'function') setStore('bayan_salespeople_list', JSON.stringify(list));
            else localStorage.setItem('bayan_salespeople_list', JSON.stringify(list));
        } catch (e) { }
    }
    function dbSalesNames() {
        if (!ensureTables()) return null;
        return query('SELECT name FROM salespeople WHERE is_active = 1 ORDER BY name ASC;')
            .map(r => String(r.name || '').trim()).filter(Boolean);
    }
    // ترحيل أي أسماء قديمة في localStorage للقاعدة مرة، ثم كتابة نسخة العرض من القاعدة.
    // لو اتمسح localStorage أو اختلف، الأسماء ترجع من القاعدة تلقائياً هنا.
    let salesSynced = false;
    function syncSalespeople() {
        if (!ensureTables()) return null;
        const now = new Date().toISOString();
        const d = db();
        salesCacheRead().forEach(n => {
            try { d.run('INSERT OR IGNORE INTO salespeople (name, is_active, created_at, updated_at) VALUES (?,1,?,?);', [n, now, now]); } catch (e) { }
        });
        // أسماء سيلز الموظفين المفعّلين تدخل القاعدة أيضاً
        query("SELECT COALESCE(NULLIF(TRIM(salesperson_name), ''), name) AS n FROM employees WHERE is_active = 1;")
            .forEach(r => { const n = String(r.n || '').trim(); if (n) { try { d.run('INSERT OR IGNORE INTO salespeople (name, is_active, created_at, updated_at) VALUES (?,1,?,?);', [n, now, now]); } catch (e) { } } });
        const list = dbSalesNames() || [];
        salesCacheWrite(list);
        salesSynced = true;
        markDirty();
        if (typeof window.refreshPosSalespersonDropdown === 'function') window.refreshPosSalespersonDropdown();
        return list;
    }
    window.BayanSalespeopleDB = {
        list: function () {
            const list = salesSynced ? dbSalesNames() : syncSalespeople();
            if (list) salesCacheWrite(list);
            return list;
        },
        save: function (names) {
            if (!ensureTables()) return null;
            const clean = [...new Set((names || []).map(x => String(x || '').trim()).filter(Boolean))];
            const now = new Date().toISOString();
            const d = db();
            // القائمة القادمة من إدارة السيلز هي المعتمدة: إدخال الجديد وحذف المحذوف من القاعدة
            const existing = dbSalesNames() || [];
            existing.filter(n => !clean.includes(n)).forEach(n => d.run('DELETE FROM salespeople WHERE name = ?;', [n]));
            clean.forEach(n => d.run('INSERT OR IGNORE INTO salespeople (name, is_active, created_at, updated_at) VALUES (?,1,?,?);', [n, now, now]));
            salesSynced = true;
            const list = dbSalesNames() || clean;
            salesCacheWrite(list);
            markDirty();
            return list;
        }
    };

    function rates(emp) {
        // الأسعار السالبة من بيانات قديمة/مستوردة لا تقلب الحساب بالسالب.
        const salary = Math.max(0, Number(emp.monthly_salary) || 0);
        const hours = Number(emp.work_hours) > 0 ? Math.min(24, Number(emp.work_hours)) : 8;
        const day = salary / 30;
        const derivedHour = day / hours;
        const manualHour = Math.max(0, Number(emp.hourly_rate) || 0);
        const hourlyRate = manualHour || derivedHour;
        const payMode = emp.pay_mode === 'hourly' ? 'hourly' : 'monthly';
        // قيمة الدقيقة للخصم تتبع الحساب المعتمد
        const minute = (payMode === 'hourly' ? hourlyRate : derivedHour) / 60;
        const hour = derivedHour;
        const dayValue = payMode === 'hourly' ? hourlyRate * hours : day;
        return { salary, day, hour, minute, derivedHour, manualHour, hourlyRate, payMode, dayValue, workHours: hours };
    }
    function fmtHours(mins) {
        const m = Math.max(0, Math.round(Number(mins) || 0));
        return Math.floor(m / 60) + ' ساعة و' + (m % 60) + ' دقيقة';
    }

    // ---------- الحضور والخصم (المرحلة الثانية) ----------
    function pad(n) { return String(n).padStart(2, '0'); }
    function todayStr(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    function nowTime(d) { d = d || new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
    function timeToMin(t) {
        const p = String(t || '').split(':');
        if (p.length < 2) return null;
        const v = (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0);
        return isNaN(v) ? null : v;
    }
    // عرض المواعيد 12 ساعة زي ما الناس عارفاها (9:00 صباحاً ← 5:00 مساءً)،
    // والحفظ في قاعدة البيانات يفضل HH:MM زي ما هو، ده عرض بس.
    function fmtTime12(t) {
        const m = /^\s*(\d{1,2}):(\d{2})/.exec(String(t || ''));
        if (!m) return t ? String(t) : '—';
        const h = parseInt(m[1], 10) % 24, min = m[2];
        if (h === 0) return '12:' + min + ' منتصف الليل';
        if (h === 12) return '12:' + min + ' ظهراً';
        return (h % 12) + ':' + min + (h < 12 ? ' صباحاً' : ' مساءً');
    }
    // خصم التأخير: دقائق بعد ميعاد الحضور + السماح × قيمة الدقيقة.
    // سقف خصم اليوم قيمة اليوم نفسه: الحاضر متأخر جداً لا يتخصم منه أكتر من الغايب
    // (مثال مرتب 4000: اليوم 133.33، وتأخير 577 دقيقة خصمه الخام 160.28 فيقف عند 133.33).
    function validTimeText(t) { return /^\d{1,2}:\d{2}$/.test(String(t || '').trim()) ? String(t).trim() : null; }
    function fridayShift(emp) {
        const start = validTimeText(emp && emp.friday_shift_start);
        if (!start) return null;
        return { start, end: validTimeText(emp.friday_shift_end) };
    }
    function dateDow(date) {
        if (typeof date === 'number') return date;
        const d = parseDateStr(date);
        return d ? d.getDay() : null;
    }
    function shiftStartFor(emp, date) {
        const fri = dateDow(date) === 5 ? fridayShift(emp) : null;
        return fri ? fri.start : (emp.shift_start || '09:00');
    }
    function computedShiftEnd(start, hours) {
        const inn = timeToMin(start);
        const h = Number(hours) > 0 ? Math.min(24, Number(hours)) : 8;
        const out = ((inn === null ? 540 : inn) + Math.round(h * 60)) % (24 * 60);
        return pad(Math.floor(out / 60)) + ':' + pad(out % 60);
    }
    // ساعات العمل من الحضور للخروج، والخروج بعد نص الليل يتحسب تاني يوم.
    function workHoursBetween(start, end) {
        const inn = timeToMin(start), out = timeToMin(end);
        if (inn === null || out === null) return null;
        let mins = out - inn;
        if (mins <= 0) mins += 24 * 60;
        return Math.round((mins / 60) * 100) / 100;
    }
    function shiftEndFor(emp, date) {
        const fri = dateDow(date) === 5 ? fridayShift(emp) : null;
        if (fri && fri.end) return fri.end;
        if (!fri) {
            const stored = validTimeText(emp && emp.shift_end);
            if (stored) return stored;
        }
        return computedShiftEnd(shiftStartFor(emp, date), emp.work_hours);
    }
    // الجمعة بميعاد خاص يوم شغل، فما تتخطاش في تسجيل الفترة ولا تتحسب إجازة/غياب.
    function isWeeklyOffDate(emp, date) {
        const dow = dateDow(date);
        if (dow === 5 && fridayShift(emp)) return false;
        const weeklyOff = (emp.weekly_off_day === null || emp.weekly_off_day === undefined)
            ? 5 : parseInt(emp.weekly_off_day, 10);
        return weeklyOff >= 0 && dow === weeklyOff;
    }
    function scheduleLine(emp) {
        const grace = emp.late_grace_minutes == null ? 0 : emp.late_grace_minutes;
        let line = 'الحضور ' + fmtTime12(emp.shift_start || '09:00') + ' • سماح ' + grace +
            ' دقيقة • خروج ' + fmtTime12(shiftEndFor(emp, null));
        const fri = fridayShift(emp);
        if (fri) line += ' • الجمعة حضور ' + fmtTime12(fri.start) + ' • خروج ' + fmtTime12(shiftEndFor(emp, 5));
        return line;
    }
    // ألوان صفوف جدول الأيام: حاضر أبيض عادي، غياب أخضر غامق، إجازة بنفسجي غامق.
    function dayRowClass(status) {
        if (status === 'غياب') return 'emp-day-absent';
        if (status === 'إجازة' || status === 'إجازة أسبوعية') return 'emp-day-leave';
        if (status === 'حاضر') return 'emp-day-present';
        return '';
    }
    function lateCalc(emp, checkIn, date) {
        const shift = timeToMin(shiftStartFor(emp, date));
        const inn = timeToMin(checkIn);
        if (shift === null || inn === null) return { late: 0, deduction: 0 };
        const grace = Math.max(0, parseInt(emp.late_grace_minutes, 10) || 0);
        const late = Math.max(0, inn - shift - grace);
        const r = rates(emp);
        return { late, deduction: Math.min(late * r.minute, r.dayValue) };
    }
    function getEmp(id) {
        const rows = query('SELECT * FROM employees WHERE id = ?;', [id]);
        return rows.length ? rows[0] : null;
    }
    function getAttendance(empId, date) {
        const rows = query('SELECT * FROM employee_attendance WHERE employee_id = ? AND work_date = ? ORDER BY id DESC LIMIT 1;', [empId, date]);
        return rows.length ? rows[0] : null;
    }
    // أحدث وردية مفتوحة مهما كان تاريخها: نسيان الخروج قبل إجازة المحل
    // لا يخفي الوردية القديمة ولا يسمح بدخول جديد فوقها.
    function latestOpenAttendance(empId) {
        const rows = query(
            "SELECT * FROM employee_attendance WHERE employee_id = ? AND status = 'present' " +
            "AND check_in IS NOT NULL AND TRIM(check_in) <> '' " +
            "AND (check_out IS NULL OR TRIM(check_out) = '') " +
            'ORDER BY work_date DESC, id DESC;',
            [empId]);
        if (!rows.length) return null;
        rows[0].open_count = rows.length;
        return rows[0];
    }
    function openShiftText(att) {
        if (!att) return '';
        const when = att.work_date === todayStr()
            ? 'من الساعة ' + fmtTime12(att.check_in)
            : 'من يوم ' + att.work_date + ' الساعة ' + fmtTime12(att.check_in);
        const extra = Number(att.open_count) > 1
            ? ' وفيه ' + att.open_count + ' ورديات مفتوحة، الأقدم منها محتاجة تصحيح المدير من كارت الموظف.'
            : '';
        return when + extra;
    }
    function attendanceRows(empId, date) {
        return query('SELECT * FROM employee_attendance WHERE employee_id = ? AND work_date = ? ORDER BY id ASC;', [empId, date]);
    }
    function attendancePeriodsText(rows) {
        return (rows || []).filter(r => r && r.status === 'present' && r.check_in)
            .map(r => fmtTime12(r.check_in) + ' ← ' + (r.check_out ? fmtTime12(r.check_out) : 'لسه شغال')).join('، ');
    }
    // تأخير اليوم على أول دخول حاضر بس، ويتعاد حسابه بعد أي تعديل أو حذف فترة
    // عشان لو أول فترة اتعدلت أو اتحذفت يتنقل التأخير للفترة اللي بقت الأولى.
    function recalcDayLate(emp, date) {
        const d = db(); if (!d) return;
        const present = attendanceRows(emp.id, date)
            .filter(r => r.status === 'present' && r.check_in)
            .sort((a, b) => String(a.check_in).localeCompare(String(b.check_in)) || Number(a.id) - Number(b.id));
        present.forEach((r, i) => {
            const calc = i === 0 ? lateCalc(emp, r.check_in, date) : { late: 0, deduction: 0 };
            if (Number(r.late_minutes) !== calc.late || Math.abs((Number(r.deduction) || 0) - calc.deduction) > 0.0001) {
                d.run('UPDATE employee_attendance SET late_minutes=?, deduction=? WHERE id=?;',
                    [calc.late, calc.deduction, r.id]);
            }
        });
    }
    // بعد تغيير الحضور/السماح/المرتب/ساعات العمل/ميعاد الجمعة في تعديل الموظف:
    // التأخير والخصم المحفوظين لكل أيامه يتعاد حسابهم بالإعدادات الجديدة.
    function recalcAllLate(emp) {
        if (!emp || !ensureTables()) return 0;
        const dates = query('SELECT DISTINCT work_date FROM employee_attendance WHERE employee_id = ? ORDER BY work_date ASC;', [emp.id]);
        dates.forEach(r => recalcDayLate(emp, r.work_date));
        if (dates.length) markDirty();
        return dates.length;
    }
    // أكتر من فترة حضور في نفس اليوم: كل فترة سجل مستقل.
    // recordId يعدّل فترة بعينها، وغيابه مع خروج يقفل الوردية المفتوحة المطابقة،
    // وغيابه مع دخول جديد ينشئ فترة جديدة ولا يمس اللي خلصت.
    // غايب/إجازة اختيار صريح لليوم كله من المدير، فلا يسيب فترات متناقضة.
    function saveAttendance(emp, date, checkIn, checkOut, status, note, recordId) {
        if (!ensureTables()) return false;
        const d = db();
        const dayRows = attendanceRows(emp.id, date);
        let target = recordId != null
            ? dayRows.find(r => String(r.id) === String(recordId)) || null
            : null;
        if (status === 'leave' || status === 'absent') {
            d.run('DELETE FROM employee_attendance WHERE employee_id = ? AND work_date = ? AND status <> ?;',
                [emp.id, date, status]);
            target = attendanceRows(emp.id, date).find(r => r.status === status) || null;
            checkIn = null; checkOut = null;
        } else {
            // حاضر يلغي أي غياب/إجازة متعلمين لليوم نفسه.
            d.run("DELETE FROM employee_attendance WHERE employee_id = ? AND work_date = ? AND status IN ('leave','absent');",
                [emp.id, date]);
            if (!target && checkOut) {
                target = dayRows.filter(r => r.status === 'present' && r.check_in && !r.check_out &&
                    (!checkIn || r.check_in === checkIn)).pop() || null;
            }
        }
        if (target) {
            d.run('UPDATE employee_attendance SET check_in=?, check_out=?, late_minutes=0, deduction=0, status=?, note=? WHERE id=?;',
                [checkIn || null, checkOut || null, status, note || null, target.id]);
        } else {
            if (status === 'present' && checkIn && !checkOut && latestOpenAttendance(emp.id)) return false;
            d.run('INSERT INTO employee_attendance (employee_id, work_date, check_in, check_out, late_minutes, deduction, status, note) VALUES (?,?,?,?,0,0,?,?);',
                [emp.id, date, checkIn || null, checkOut || null, status, note || null]);
        }
        recalcDayLate(emp, date);
        markDirty();
        return true;
    }
    function deleteAttendancePeriod(emp, date, recordId) {
        if (!ensureTables() || recordId == null) return false;
        db().run('DELETE FROM employee_attendance WHERE id = ? AND employee_id = ? AND work_date = ?;',
            [recordId, emp.id, date]);
        recalcDayLate(emp, date);
        markDirty();
        return true;
    }

    // تسجيل أيام فاتت دفعة واحدة (المدير): نفس جدول الحضور اليومي بالظبط.
    function bulkAttendancePlan(emp, from, to, opts) {
        opts = opts || {};
        const start = parseDateStr(from), end = parseDateStr(to);
        if (!emp || !start || !end || start > end) return null;
        const totalDays = Math.round((end - start) / 86400000) + 1;
        if (totalDays > 366) return { error: 'الفترة أكبر من سنة، قسّمها على مرتين.' };
        const plan = { totalDays, saveDays: [], replaceDays: [], weeklySkipped: 0, existingSkipped: 0, fridayWorkDays: 0 };
        const cursor = new Date(start);
        while (cursor <= end) {
            const date = todayStr(cursor);
            const isOff = isWeeklyOffDate(emp, date);
            if (isOff && !opts.includeWeeklyOff) plan.weeklySkipped++;
            else if (attendanceRows(emp.id, date).length) {
                if (opts.replaceExisting) { plan.replaceDays.push(date); if (cursor.getDay() === 5 && fridayShift(emp)) plan.fridayWorkDays++; }
                else plan.existingSkipped++;
            } else { plan.saveDays.push(date); if (cursor.getDay() === 5 && fridayShift(emp)) plan.fridayWorkDays++; }
            cursor.setDate(cursor.getDate() + 1);
        }
        plan.willSave = plan.saveDays.length + plan.replaceDays.length;
        return plan;
    }
    function saveBulkAttendance(emp, from, to, checkIn, checkOut, opts) {
        if (!ensureTables() || !checkIn || !checkOut) return null;
        const plan = bulkAttendancePlan(emp, from, to, opts);
        if (!plan || plan.error) return plan;
        const d = db();
        d.run('BEGIN TRANSACTION;');
        try {
            plan.replaceDays.forEach(date => {
                d.run('DELETE FROM employee_attendance WHERE employee_id = ? AND work_date = ?;', [emp.id, date]);
            });
            plan.saveDays.concat(plan.replaceDays).sort().forEach(date => {
                // الجمعة بميعادها الخاص (حضور 4 وخروج 9) مش بميعاد باقي الأيام.
                const dayIn = dateDow(date) === 5 && fridayShift(emp) ? shiftStartFor(emp, date) : checkIn;
                const dayOut = dateDow(date) === 5 && fridayShift(emp) ? shiftEndFor(emp, date) : checkOut;
                d.run('INSERT INTO employee_attendance (employee_id, work_date, check_in, check_out, late_minutes, deduction, status, note) VALUES (?,?,?,?,0,0,?,?);',
                    [emp.id, date, dayIn, dayOut, 'present', 'تسجيل أيام فاتت']);
                recalcDayLate(emp, date);
            });
            d.run('COMMIT;');
        } catch (e) {
            try { d.run('ROLLBACK;'); } catch (_) {}
            throw e;
        }
        markDirty();
        return plan;
    }
    // حالة الموظف دلوقتي (غير حالة اليوم في التقرير):
    // بعد الخروج يبقى «خلّص اليوم» مش «حاضر»، والدخول التاني يرجعه «حاضر الآن».
    function todayNowStatus(empId) {
        const today = todayStr();
        const rows = attendanceRows(empId, today);
        const present = rows.filter(r => r.status === 'present' && r.check_in);
        const openToday = present.find(r => !r.check_out);
        const openAny = latestOpenAttendance(empId);
        if (openAny && openAny.work_date !== today) {
            return { kind: 'open-old', label: 'وردية مفتوحة من ' + openAny.work_date, att: openAny, rows };
        }
        if (openToday) return { kind: 'inside', label: 'حاضر الآن من ' + fmtTime12(openToday.check_in), att: openToday, rows };
        if (present.length) {
            const last = present[present.length - 1];
            return { kind: 'finished', label: 'خلّص اليوم ✓ خروج ' + fmtTime12(last.check_out), att: last, rows };
        }
        if (rows.some(r => r.status === 'leave')) return { kind: 'leave', label: 'إجازة النهاردة', rows };
        if (rows.some(r => r.status === 'absent')) return { kind: 'absent', label: 'غايب النهاردة', rows };
        return { kind: 'not-in', label: 'لسه ما حضرش', rows };
    }

    // المدير يسجل دخول وخروج أي موظف مباشرة من غير رقم سري.
    // الكاشير برقمه السري بس: إما كرته وحده، أو الرقم يعرّفه من غير عرض أي أسماء.
    let pendingPinAction = null;
    const pinAttempts = {};
    function requestPin(id, action) {
        if (!requireEmployeeCardAccess()) return;
        const manager = isManager();
        let emp = null;
        if (!manager) {
            const own = currentCashierEmployee();
            if (id != null && (!own || String(own.id) !== String(id))) {
                alert('تقدر تسجل دخول وخروج لنفسك بس برقمك السري.');
                return;
            }
            emp = own;
            id = own ? own.id : null;
        } else {
            emp = getEmp(id);
            if (!emp) return;
        }
        if (emp && !emp.attendance_pin_hash) {
            alert(manager
                ? 'الموظف ده لسه ما عندوش رقم سري للحضور. المدير يضبطه من «تعديل» الموظف الأول.'
                : 'رقمك السري للحضور لسه ما اتضبطش. كلّم المدير يضبطه لك الأول.');
            return;
        }
        const attemptKey = id == null ? 'pin-only' : String(id);
        const lock = pinAttempts[attemptKey];
        if (lock && lock.until > Date.now()) {
            alert('محاولات غلط كتير. استنى دقيقة وجرّب تاني.');
            return;
        }
        pendingPinAction = { id, action, attemptKey };
        ensureOverlay();
        const box = document.getElementById('empPinBox');
        if (!box) return;
        const title = (action === 'in' ? '🟢 تسجيل دخول' : '🟠 تسجيل خروج') +
            (emp ? ' — ' + esc(emp.name) : ' برقمك السري');
        box.innerHTML = `<form class="emp-form" style="border-style:solid" onsubmit="return window.empCardPinSubmit(event)">
            <label>${title}
                <input id="empPinInput" type="password" inputmode="numeric" autocomplete="off" maxlength="8" required placeholder="اكتب رقمك السري">
            </label>
            <div style="display:flex;gap:8px;align-items:end">
                <button type="submit" class="emp-btn emp-btn-primary">تأكيد</button>
                <button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardPinCancel()">إلغاء</button>
            </div>
        </form>`;
        box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        const input = document.getElementById('empPinInput'); if (input) input.focus();
    }
    window.empCardPinCancel = function () {
        pendingPinAction = null;
        const box = document.getElementById('empPinBox'); if (box) box.innerHTML = '';
    };
    window.empCardPinSubmit = function (ev) {
        ev.preventDefault();
        if (!requireEmployeeCardAccess()) { pendingPinAction = null; return false; }
        if (!pendingPinAction) return false;
        const input = document.getElementById('empPinInput');
        const pin = input ? input.value.trim() : '';
        const hash = pinHash(pin);
        let emp = null;
        if (pendingPinAction.id != null) {
            emp = getEmp(pendingPinAction.id);
            if (emp && emp.attendance_pin_hash !== hash) emp = null;
        } else {
            const matches = query(
                'SELECT * FROM employees WHERE attendance_pin_hash = ? ORDER BY id ASC LIMIT 2;', [hash]);
            emp = matches.length === 1 ? matches[0] : null;
        }
        if (emp && !isManager()) {
            const own = currentCashierEmployee();
            if (own && String(own.id) !== String(emp.id)) emp = null;
            // موظف مربوط صراحة بحساب آخر لا يسجل برقمه السري من حساب مختلف.
            const lid = linkedUserIdOf(emp);
            const me = currentAppUser();
            if (lid && (!me || lid !== String(me.id))) emp = null;
        }
        if (!emp) {
            const key = pendingPinAction.attemptKey || 'pin-only';
            const rec = pinAttempts[key] || { count: 0, until: 0 };
            rec.count++;
            if (rec.count >= 5) { rec.until = Date.now() + 60000; rec.count = 0; }
            pinAttempts[key] = rec;
            alert('الرقم السري غلط. كل موظف يسجل برقمه هو بس.');
            if (input) { input.value = ''; input.focus(); }
            return false;
        }
        delete pinAttempts[pendingPinAction.attemptKey];
        const action = pendingPinAction.action;
        const id = emp.id;
        window.empCardPinCancel();
        if (action === 'in') doCheckIn(id); else doCheckOut(id);
        return false;
    };
    window.empCardCheckIn = function (id) {
        if (!requireEmployeeCardAccess()) return;
        if (isManager()) { if (id != null) doCheckIn(id); return; }
        requestPin(id == null ? null : id, 'in');
    };
    window.empCardCheckOut = function (id) {
        if (!requireEmployeeCardAccess()) return;
        if (isManager()) { if (id != null) doCheckOut(id); return; }
        requestPin(id == null ? null : id, 'out');
    };

    // «ابصم له»: المدير يبصم للموظف بنفسه من حساب المدير، من غير ربط
    // حساب كاشير ولا رقم سري. لو مش داخل يسجل دخول دلوقتي، ولو داخل
    // يسجل خروج دلوقتي، ويبان في جدول الأيام على طول.
    window.empCardPunch = function (id) {
        if (!requireEmployeeCardAccess()) return;
        if (!isManager()) { requestPin(id == null ? null : id, 'in'); return; }
        if (id == null) return;
        const st = todayNowStatus(id);
        const isOut = st.kind === 'inside' || st.kind === 'open-old';
        if (isOut || (st.kind !== 'absent' && st.kind !== 'leave')) {
            lastSavedAttendance = { empId: id, date: isOut && st.att ? st.att.work_date : todayStr(),
                status: 'present', label: isOut ? 'خروج دلوقتي' : 'دخول دلوقتي' };
        }
        if (isOut) doCheckOut(id); else doCheckIn(id);
    };
    function managerPunchButton(emp) {
        const st = todayNowStatus(emp.id);
        const isOut = st.kind === 'inside' || st.kind === 'open-old';
        return `<button type="button" class="emp-btn ${isOut ? 'emp-btn-out' : 'emp-btn-in'}" onclick="window.empCardPunch(${emp.id})">👆 ابصم له — ${isOut ? 'خروج دلوقتي' : 'دخول دلوقتي'}</button>`;
    }

    function doCheckIn(id) {
        const emp = getEmp(id); if (!emp) return;
        if (!emp.is_active) { alert(emp.name + ' موقوف، فعّله الأول من تعديل الموظف.'); return; }
        const today = todayStr();
        const openAtt = latestOpenAttendance(id);
        if (openAtt) { alert(emp.name + ' عنده وردية مفتوحة ' + openShiftText(openAtt) + ' ولسه ما سجلش خروج، فمش هنعمل دخول جديد فوقها.'); return; }
        const todayRows = attendanceRows(id, today);
        if (!todayRows.some(r => r.status === 'present' && r.check_in)) {
            if (todayRows.some(r => r.status === 'leave')) {
                alert(emp.name + ' متعلم إجازة النهاردة. المدير يغيرها من «حضور اليوم» في الكارت.'); return;
            }
            if (todayRows.some(r => r.status === 'absent')) {
                alert(emp.name + ' متعلم غايب النهاردة. المدير يغيرها من «حضور اليوم» في الكارت.'); return;
            }
        }
        saveAttendance(emp, today, nowTime(), null, 'present', null);
        renderList();
        if (isManager() && document.getElementById('empCardDetail').innerHTML) window.empCardDetail(id);
    };
    function doCheckOut(id) {
        const emp = getEmp(id); if (!emp) return;
        const today = todayStr();
        const openAtt = latestOpenAttendance(id);
        let att = openAtt || getAttendance(id, today);
        let attDate = att ? att.work_date : today;
        if (!att || !att.check_in) { alert(emp.name + ' لسه ما سجلش دخول.'); return; }
        if (att.check_out) { alert(emp.name + ' مسجل خروج النهاردة الساعة ' + fmtTime12(att.check_out) + ' بالفعل.'); return; }
        saveAttendance(emp, attDate, att.check_in, nowTime(), 'present', att.note, att.id);
        renderList();
        if (isManager() && document.getElementById('empCardDetail').innerHTML) window.empCardDetail(id);
    };

    // ---------- نافذة الحضور بعد دخول الكاشير برقمه السري ----------
    // الكاشير لسه مثبت هويته برقم بيان أو NFC، فلا نطلب رقم حضور تاني.
    // حالة قاعدة البيانات هي الحكم، فإعادة فتح البرنامج لا تسجل دخولاً جديداً.
    function attendancePromptState(emp, todayAtt, yesterdayAtt, openAtt, todayRows) {
        if (!emp) return { kind: 'unlinked' };
        if (emp.is_active === false || Number(emp.is_active) === 0) {
            return { kind: 'inactive', emp };
        }
        const open = openAtt || (todayAtt && todayAtt.check_in && !todayAtt.check_out ? todayAtt
            : (yesterdayAtt && yesterdayAtt.check_in && !yesterdayAtt.check_out ? yesterdayAtt : null));
        if (open) {
            return {
                kind: 'inside', emp, att: open, attDate: open.work_date,
                overnight: open.work_date !== todayStr(),
                openCount: Number(open.open_count) || 1
            };
        }
        const rowsToday = Array.isArray(todayRows) ? todayRows : (todayAtt ? [todayAtt] : []);
        const presentToday = rowsToday.filter(r => r && r.status === 'present' && r.check_in);
        const completedToday = presentToday.filter(r => r.check_out);
        if (!presentToday.length && rowsToday.some(r => r && r.status === 'leave')) {
            const leaveAtt = rowsToday.find(r => r.status === 'leave');
            return { kind: 'leave', emp, att: leaveAtt, attDate: leaveAtt.work_date };
        }
        if (!presentToday.length && rowsToday.some(r => r && r.status === 'absent')) {
            const absentAtt = rowsToday.find(r => r.status === 'absent');
            return { kind: 'absent', emp, att: absentAtt, attDate: absentAtt.work_date };
        }
        if (completedToday.length) {
            const last = completedToday[completedToday.length - 1];
            return { kind: 'finished', emp, att: last, attDate: last.work_date, periods: completedToday };
        }
        if (todayAtt && !todayAtt.check_in && todayAtt.check_out) {
            return { kind: 'invalid', emp, att: todayAtt, attDate: todayAtt.work_date };
        }
        return { kind: 'not-in', emp, att: todayAtt || null, attDate: todayStr() };
    }

    function attendancePromptContext() {
        const list = listEmployees();
        if (list === null) return null;
        const emp = currentCashierEmployee(list);
        if (!emp) return { state: attendancePromptState(null, null, null) };
        const today = todayStr();
        const yesterdayDate = new Date();
        yesterdayDate.setDate(yesterdayDate.getDate() - 1);
        const yesterday = todayStr(yesterdayDate);
        const todayAtt = getAttendance(emp.id, today);
        const yesterdayAtt = getAttendance(emp.id, yesterday);
        const openAtt = latestOpenAttendance(emp.id);
        const todayRows = attendanceRows(emp.id, today);
        if (todayAtt && !todayAtt.work_date) todayAtt.work_date = today;
        if (yesterdayAtt && !yesterdayAtt.work_date) yesterdayAtt.work_date = yesterday;
        return { state: attendancePromptState(emp, todayAtt, yesterdayAtt, openAtt, todayRows) };
    }

    function closeAttendancePrompt() {
        const ov = document.getElementById('empAttendancePromptOverlay');
        if (ov) ov.remove();
    }

    function attendanceToast(msg, type) {
        if (typeof window.showToast === 'function') window.showToast(msg, type || 'success');
        else if (typeof showToast === 'function') showToast(msg, type || 'success');
    }

    function renderAttendancePrompt(state) {
        injectStyles();
        closeAttendancePrompt();
        const emp = state.emp || null;
        const name = emp ? esc(emp.name) : '';
        let icon = '🪪';
        let title = 'تسجيل الحضور';
        let text = '';
        let actions = '';

        if (state.kind === 'not-in') {
            icon = '🟢';
            title = 'أهلاً ' + name;
            text = 'لسه ما سجلتش دخول النهاردة. سجل دخولك عشان وقت حضورك يتحفظ في كارت الموظف.';
            actions = '<button type="button" class="emp-btn emp-btn-in" data-att-action="in">تسجيل دخول</button>';
        } else if (state.kind === 'inside') {
            icon = '🟠';
            title = 'أهلاً ' + name;
            text = 'انت مسجل دخول ' + esc(openShiftText(state.att)) +
                ' ولسه الوردية مفتوحة. عند الخروج من البرنامج هنسألك تسجل خروج الحضور ولا لا.';
            // لا زر خروج هنا حتى لا يُضغط بالغلط عند إعادة فتح البرنامج.
            actions = '<button type="button" class="emp-btn emp-btn-primary" data-att-action="continue">أكمل شغل</button>';
        } else if (state.kind === 'finished') {
            icon = '✅';
            title = 'رجعت تاني يا ' + name;
            text = 'فترات حضورك اللي خلصت النهاردة: ' + esc(attendancePeriodsText(state.periods || [state.att])) +
                '. لو رجعت تشتغل فترة تانية سجل دخول وردية جديدة، ولو داخل البرنامج بس كمّل من غير تسجيل.';
            actions = '<button type="button" class="emp-btn emp-btn-in" data-att-action="in">تسجيل دخول وردية جديدة</button>' +
                '<button type="button" class="emp-btn emp-btn-primary" data-att-action="continue">أكمل للبرنامج من غير تسجيل</button>';
        } else if (state.kind === 'leave') {
            icon = '🌴';
            title = 'إجازة النهاردة يا ' + name;
            text = 'انت متعلم إجازة النهاردة، فمفيش تسجيل دخول أو خروج من النافذة دي. أي تغيير من المدير في كارت الموظف.';
            actions = '<button type="button" class="emp-btn emp-btn-primary" data-att-action="continue">أكمل للبرنامج</button>';
        } else if (state.kind === 'absent') {
            icon = '🔴';
            title = 'غايب النهاردة يا ' + name;
            text = 'انت متعلم غايب النهاردة، فمفيش تسجيل دخول من النافذة دي. لو ده غلط كلّم المدير يغيرها من كارت الموظف.';
            actions = '<button type="button" class="emp-btn emp-btn-primary" data-att-action="continue">أكمل للبرنامج</button>';
        } else if (state.kind === 'inactive') {
            icon = '⛔';
            title = 'الحضور مش متسجل';
            text = 'حسابك مربوط بموظف موقوف في كارت الموظف، فمش هنسجل حضور. المدير لازم يفعّل الموظف من كارت موظف > تعديل الموظف. تقدر تكمل للبرنامج دلوقتي.';
            actions = '<button type="button" class="emp-btn emp-btn-primary" data-att-action="continue">أكمل للبرنامج</button>';
        } else if (state.kind === 'invalid') {
            icon = '⚠️';
            title = 'الحضور محتاج مراجعة المدير';
            text = 'فيه تسجيل خروج النهاردة من غير دخول، فمش هنسجل حاجة جديدة عشان ما نبوظش اليوم. المدير يصلحها من كارت الموظف، وتقدر تكمل للبرنامج دلوقتي.';
            actions = '<button type="button" class="emp-btn emp-btn-primary" data-att-action="continue">أكمل للبرنامج</button>';
        } else {
            icon = '🔗';
            title = 'الحساب مش مربوط بموظف';
            text = 'حسابك لسه مش مربوط بكارت موظف، فمش هنسجل حضور لشخص غلط. المدير يربطه مرة واحدة كده: كارت موظف > تعديل الموظف > «حساب الدخول المرتبط» > يختار حسابك > حفظ. وبعدها اخرج وادخل تاني وهتظهر لك نافذة تسجيل الحضور. تقدر تكمل للبرنامج دلوقتي من غير تسجيل حضور.';
            actions = '<button type="button" class="emp-btn emp-btn-primary" data-att-action="continue">أكمل للبرنامج</button>';
        }

        const ov = document.createElement('div');
        ov.id = 'empAttendancePromptOverlay';
        ov.innerHTML = '<div class="emp-attendance-card" role="dialog" aria-modal="true" aria-label="تسجيل الحضور">' +
            '<div class="emp-attendance-icon" aria-hidden="true">' + icon + '</div>' +
            '<h3 class="emp-attendance-title">' + title + '</h3>' +
            '<p class="emp-attendance-text">' + text + '</p>' +
            '<div class="emp-attendance-actions">' + actions + '</div></div>';
        document.body.appendChild(ov);
        ov.querySelectorAll('[data-att-action]').forEach(btn => {
            btn.addEventListener('click', () => {
                const action = btn.getAttribute('data-att-action');
                if (action === 'continue') closeAttendancePrompt();
                else renderAttendanceConfirm(state, action);
            });
        });
        const firstBtn = ov.querySelector('[data-att-action]');
        if (firstBtn) firstBtn.focus();
    }

    function renderAttendanceConfirm(state, action) {
        const ov = document.getElementById('empAttendancePromptOverlay');
        if (!ov || !state.emp) return;
        const actionLabel = action === 'in' ? 'تسجيل دخول' : 'تسجيل خروج';
        const shownTime = nowTime();
        ov.innerHTML = '<div class="emp-attendance-card" role="dialog" aria-modal="true" aria-label="تأكيد تسجيل الحضور">' +
            '<div class="emp-attendance-icon" aria-hidden="true">' + (action === 'in' ? '🟢' : '🟠') + '</div>' +
            '<h3 class="emp-attendance-title">تأكيد ' + actionLabel + '</h3>' +
            '<p class="emp-attendance-text">' + esc(state.emp.name) + '<br>' + actionLabel +
            ' الساعة ' + esc(fmtTime12(shownTime)) + '<br>متأكد؟</p>' +
            '<div class="emp-attendance-actions">' +
            '<button type="button" class="emp-btn ' + (action === 'in' ? 'emp-btn-in' : 'emp-btn-out') +
            '" data-att-confirm="1">تأكيد</button>' +
            '<button type="button" class="emp-btn emp-btn-ghost" data-att-back="1">رجوع</button>' +
            '</div></div>';
        ov.querySelector('[data-att-back]').addEventListener('click', () => {
            const fresh = attendancePromptContext();
            if (fresh) renderAttendancePrompt(fresh.state);
            else closeAttendancePrompt();
        });
        ov.querySelector('[data-att-confirm]').addEventListener('click', () => {
            confirmAttendancePrompt(action);
        });
        const confirmBtn = ov.querySelector('[data-att-confirm]');
        if (confirmBtn) confirmBtn.focus();
    }

    function confirmAttendancePrompt(action) {
        if (isManager()) { closeAttendancePrompt(); return; }
        const fresh = attendancePromptContext();
        if (!fresh) {
            attendanceToast('قاعدة البيانات لسه بتجهز، جرّب من كارت الموظف بعد ثواني.', 'warning');
            return;
        }
        const state = fresh.state;
        // نافذة ما بعد الدخول تسجل الدخول فقط؛ الخروج من كارت الموظف.
        const valid = action === 'in' && (state.kind === 'not-in' || state.kind === 'finished');
        if (!valid) {
            attendanceToast('حالة الحضور اتغيرت، راجع الاختيار اللي ظاهر دلوقتي.', 'warning');
            renderAttendancePrompt(state);
            return;
        }
        const emp = state.emp;
        const time = nowTime();
        const saved = action === 'in'
            ? saveAttendance(emp, todayStr(), time, null, 'present', null)
            : saveAttendance(emp, state.attDate, state.att.check_in, time, 'present', state.att.note, state.att.id);
        if (!saved) {
            attendanceToast('ما قدرناش نحفظ تسجيل الحضور، جرّب تاني.', 'error');
            return;
        }
        closeAttendancePrompt();
        attendanceToast(action === 'in'
            ? 'اتسجل دخولك الساعة ' + fmtTime12(time) + ' ✅'
            : 'اتسجل خروجك الساعة ' + fmtTime12(time) + ' ✅', 'success');
        const cardOverlay = document.getElementById('employee-card-section');
        if (cardOverlay && cardOverlay.classList.contains('open')) renderList();
    }

    // ---------- سؤال خروج الحضور عند الخروج من البرنامج ----------
    // الاعتراض هنا قبل إنهاء الجلسة، ونافذة الحضور ليست فتحاً لقسم كارت موظف.
    function closeLogoutAttendancePrompt() {
        const ov = document.getElementById('empLogoutAttendanceOverlay');
        if (ov) ov.remove();
    }
    // جلب سجل المستخدم الحالي طازجاً من قاعدة البيانات نفسها، لا من متغير الجلسة.
    // كلمة المرور المكتوبة لا تُحفظ ولا تُسجل؛ تُقارن فقط ثم تُمسح من الخانة.
    async function fetchFreshCurrentUserRecord() {
        const current = currentAppUser();
        if (!current || (current.id == null && !current.name && !current.username)) return null;
        const wantedId = current.id;
        const wantedName = current.name || current.username;
        const reconstruct = row => {
            if (!row) return null;
            if (window.BayanSQLite && typeof window.BayanSQLite._reconstructRow === 'function') {
                try { return window.BayanSQLite._reconstructRow(row); } catch (e) { }
            }
            let extra = {};
            if (row.raw_json) {
                try { extra = typeof row.raw_json === 'string' ? JSON.parse(row.raw_json) : row.raw_json; } catch (e) { extra = {}; }
            }
            return { ...extra, ...row };
        };
        try {
            if (window.BayanSQLite && window.BayanSQLite.isNative && window.BayanSQLite.nativeDb) {
                const row = wantedId != null
                    ? window.BayanSQLite.nativeDb.prepare('SELECT * FROM users WHERE id = ? LIMIT 1;').get(wantedId)
                    : window.BayanSQLite.nativeDb.prepare('SELECT * FROM users WHERE name = ? LIMIT 1;').get(wantedName);
                return reconstruct(row);
            }
        } catch (e) { return null; }
        try {
            const rows = wantedId != null
                ? query('SELECT * FROM users WHERE id = ? LIMIT 1;', [wantedId])
                : query('SELECT * FROM users WHERE name = ? LIMIT 1;', [wantedName]);
            if (rows.length) return reconstruct(rows[0]);
        } catch (e) { return null; }
        try {
            const targetDb = window.db || window.bayanDB;
            if (targetDb && targetDb.users) {
                if (wantedId != null && typeof targetDb.users.get === 'function') {
                    const row = await targetDb.users.get(wantedId);
                    if (row) return row;
                }
                if (typeof targetDb.users.toArray === 'function') {
                    const all = await targetDb.users.toArray();
                    return (all || []).find(u => u && (wantedId != null
                        ? String(u.id) === String(wantedId)
                        : String(u.name || '') === String(wantedName || ''))) || null;
                }
            }
        } catch (e) { return null; }
        return null;
    }
    const logoutPasswordAttempts = {};
    async function verifyCurrentUserPassword(entered) {
        const current = currentAppUser();
        if (!current || isManager()) return { ok: false, reason: 'invalid-account' };
        const attemptKey = String(current.id != null ? current.id : (current.name || current.username || 'current'));
        const lock = logoutPasswordAttempts[attemptKey];
        if (lock && lock.until > Date.now()) {
            return { ok: false, reason: 'locked', seconds: Math.ceil((lock.until - Date.now()) / 1000) };
        }
        const clean = String(entered || '')
            .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
            .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
            .trim();
        const fresh = await fetchFreshCurrentUserRecord();
        const freshRole = fresh ? String(fresh.role || '').toLowerCase().trim() : '';
        const stored = fresh && fresh.pin != null ? String(fresh.pin).trim() : '';
        if (!fresh || fresh.isFrozen || freshRole === 'admin' || freshRole === 'manager' ||
            freshRole === 'owner' || !stored || /^[•*]+$/.test(stored)) {
            return { ok: false, reason: 'invalid-account' };
        }
        if (current.id != null && String(fresh.id) !== String(current.id)) {
            return { ok: false, reason: 'invalid-account' };
        }
        let ok = false;
        if (clean) {
            ok = (window.BayanSecurity && typeof window.BayanSecurity.verifyPin === 'function')
                ? !!window.BayanSecurity.verifyPin(clean, stored)
                : clean === stored;
        }
        if (ok) {
            delete logoutPasswordAttempts[attemptKey];
            return { ok: true };
        }
        const rec = logoutPasswordAttempts[attemptKey] || { count: 0, until: 0 };
        rec.count++;
        if (rec.count >= 5) {
            rec.until = Date.now() + 60000;
            rec.count = 0;
            logoutPasswordAttempts[attemptKey] = rec;
            return { ok: false, reason: 'locked', seconds: 60 };
        }
        logoutPasswordAttempts[attemptKey] = rec;
        return { ok: false, reason: 'wrong', remaining: 5 - rec.count };
    }
    function renderLogoutAttendancePrompt(state, proceedLogout, errorText) {
        injectStyles();
        closeLogoutAttendancePrompt();
        const emp = state.emp;
        const since = 'انت مسجل دخول حضور ' + esc(openShiftText(state.att)) +
            ' ولسه الوردية مفتوحة.';
        const ov = document.createElement('div');
        ov.id = 'empLogoutAttendanceOverlay';
        ov.innerHTML = '<div class="emp-attendance-card emp-logout-card" role="dialog" aria-modal="true" aria-label="تسجيل خروج الحضور">' +
            '<div class="emp-logout-head"><span class="emp-attendance-icon" aria-hidden="true">🟠</span>' +
            '<h3 class="emp-attendance-title">تسجل خروج الحضور دلوقتي؟</h3></div>' +
            '<div class="emp-logout-body"><div class="emp-logout-main">' +
            '<p class="emp-attendance-text"><b>' + esc(emp.name) + '</b> — ' + since +
            ' اكتب كلمة مرور حساب بيان بتاعتك تاني عشان نقفل حضورك انت بس.' +
            (errorText ? '<br><b>' + esc(errorText) + '</b>' : '') + '</p>' +
            '<label class="emp-logout-pass">كلمة مرور حسابك' +
            '<input id="empLogoutPassword" type="password" autocomplete="current-password" ' +
            'placeholder="كلمة مرور حساب بيان"></label></div>' +
            '<div class="emp-attendance-actions emp-logout-actions">' +
            '<button type="button" class="emp-btn emp-btn-out" data-logout-att-action="checkout">تسجيل خروج الحضور والخروج من البرنامج</button>' +
            '<button type="button" class="emp-btn emp-btn-ghost" data-logout-att-action="leave">الخروج من البرنامج من غير تسجيل خروج حضور</button>' +
            '<button type="button" class="emp-btn emp-btn-primary" data-logout-att-action="cancel">إلغاء والرجوع للشغل</button>' +
            '</div></div></div>';
        document.body.appendChild(ov);
        let finished = false;
        let busy = false;
        const finishLogout = () => {
            if (finished) return;
            finished = true;
            closeLogoutAttendancePrompt();
            if (typeof proceedLogout === 'function') proceedLogout();
        };
        ov.querySelectorAll('[data-logout-att-action]').forEach(btn => {
            btn.addEventListener('click', async () => {
                if (busy || finished) return;
                const action = btn.getAttribute('data-logout-att-action');
                const passwordEl = document.getElementById('empLogoutPassword');
                const enteredPassword = passwordEl ? passwordEl.value : '';
                if (passwordEl) passwordEl.value = '';
                if (action === 'cancel') {
                    closeLogoutAttendancePrompt();
                    return;
                }
                if (action === 'leave') {
                    finishLogout();
                    return;
                }
                if (action !== 'checkout') return;
                busy = true;
                const checkoutLabel = btn.textContent;
                ov.querySelectorAll('[data-logout-att-action]').forEach(b => { b.disabled = true; });
                if (passwordEl) passwordEl.disabled = true;
                btn.textContent = 'جاري التحقق...';
                try {
                const verification = await verifyCurrentUserPassword(enteredPassword);
                if (!verification.ok) {
                    const msg = verification.reason === 'locked'
                        ? 'محاولات غلط كتير. استنى ' + verification.seconds + ' ثانية وجرّب تاني، أو اخرج من غير قفل الحضور.'
                        : verification.reason === 'invalid-account'
                            ? 'حسابك ما عندوش كلمة مرور صالحة للتحقق هنا، فمش هنقفل الحضور من النافذة. المدير يراجع الحساب أو يسجل الخروج من كارت موظف.'
                            : 'كلمة المرور غلط، فالحضور لسه مفتوح وانت لسه داخل البرنامج. متبقي ' + verification.remaining + ' محاولات قبل القفل المؤقت.';
                    renderLogoutAttendancePrompt(state, proceedLogout, msg);
                    return;
                }
                // إعادة فحص الحالة من قاعدة البيانات قبل الحفظ مباشرة.
                const fresh = attendancePromptContext();
                if (!fresh || fresh.state.kind !== 'inside' ||
                    String(fresh.state.emp.id) !== String(emp.id)) {
                    renderLogoutAttendancePrompt(state, proceedLogout,
                        'حالة الحضور اتغيرت، فما حفظناش خروج جديد. راجع الاختيار أو ارجع للشغل.');
                    return;
                }
                const time = nowTime();
                const saved = saveAttendance(fresh.state.emp, fresh.state.attDate,
                    fresh.state.att.check_in, time, 'present', fresh.state.att.note, fresh.state.att.id);
                if (!saved) {
                    renderLogoutAttendancePrompt(fresh.state, proceedLogout,
                        'ما قدرناش نحفظ تسجيل خروج الحضور، فلسه ما خرجتش من البرنامج. جرّب تاني.');
                    return;
                }
                attendanceToast('اتسجل خروج حضورك الساعة ' + fmtTime12(time) + ' ✅', 'success');
                finishLogout();
                } catch (checkoutErr) {
                    // خطأ غير متوقع في التحقق أو الحفظ: ما نقفلش حضور ولا نخرج،
                    // ونرجع النافذة شغالة عشان يقدر يعيد المحاولة أو يلغي.
                    console.error('Logout attendance checkout error:', checkoutErr);
                    const msg = 'حصل خطأ غير متوقع، فما اتأكدناش من قفل الحضور ولسه ما خرجتش من البرنامج. جرّب تاني أو إلغاء والرجوع للشغل.';
                    try {
                        renderLogoutAttendancePrompt(state, proceedLogout, msg);
                    } catch (renderErr) {
                        busy = false;
                        ov.querySelectorAll('[data-logout-att-action]').forEach(b => { b.disabled = false; });
                        if (passwordEl) passwordEl.disabled = false;
                        btn.textContent = checkoutLabel;
                        if (typeof attendanceToast === 'function') attendanceToast(msg, 'error');
                        else if (typeof alert === 'function') alert(msg);
                    }
                }
            });
        });
        const passwordEl = document.getElementById('empLogoutPassword');
        if (passwordEl) passwordEl.focus();
    }
    function beforeProgramLogout(proceedLogout) {
        if (isManager() || !currentAppUser()) return false;
        const context = attendancePromptContext();
        if (!context || context.state.kind !== 'inside') return false;
        renderLogoutAttendancePrompt(context.state, proceedLogout);
        return true;
    }

    let attendancePromptSession = 0;
    let lastAttendancePromptKey = '';
    let lastAttendancePromptAt = 0;
    function maybeShowAttendancePrompt(eventDetail) {
        const method = eventDetail && eventDetail.method;
        if (method && method !== 'pin' && method !== 'nfc') return;
        if (isManager()) return;
        const user = currentAppUser();
        if (!user) return;
        const userKey = normalizeIdentity(user.name || user.username);
        const now = Date.now();
        // نفس حدث الدخول لو اتكرر بالغلط لا يفتح النافذة مرتين.
        if (userKey && userKey === lastAttendancePromptKey && now - lastAttendancePromptAt < 3000) return;
        lastAttendancePromptKey = userKey;
        lastAttendancePromptAt = now;
        const session = ++attendancePromptSession;
        let tries = 0;
        const attempt = () => {
            if (session !== attendancePromptSession || isManager()) return;
            const current = currentAppUser();
            if (!current || normalizeIdentity(current.name || current.username) !== userKey) return;
            const context = attendancePromptContext();
            if (!context) {
                tries++;
                if (tries <= 30) setTimeout(attempt, 500);
                return;
            }
            renderAttendancePrompt(context.state);
        };
        setTimeout(attempt, 650);
    }
    if (typeof window.addEventListener === 'function') {
        window.addEventListener('bayan:login-success', ev => {
            if (typeof window.syncEmployeeCardTileVisibility === 'function') {
                window.syncEmployeeCardTileVisibility();
            }
            maybeShowAttendancePrompt(ev && ev.detail);
        });
    }
    // للاختبارات المحلية فقط: منطق الحالة من غير تشغيل واجهة التطبيق.
    window.BayanEmployeeAttendancePrompt = {
        state: attendancePromptState,
        show: maybeShowAttendancePrompt,
        beforeLogout: beforeProgramLogout,
        canViewEmployeeCard,
        _test: {
            context: attendancePromptContext,
            render: renderAttendancePrompt,
            renderLogout: renderLogoutAttendancePrompt,
            close: closeAttendancePrompt,
            closeLogout: closeLogoutAttendancePrompt,
            verifyCurrentUserPassword,
            fetchFreshCurrentUserRecord,
            doCheckOut,
            doCheckIn,
            currentCashierEmployee,
            linkableUsers,
            saveAttendance,
            bulkAttendancePlan,
            saveBulkAttendance,
            deleteAttendancePeriod,
            todayNowStatus,
            getAttendance,
            latestOpenAttendance,
            attendanceRows,
            fmtTime12,
            attendancePeriodsText,
            periodReport,
            payrollPeriod,
            salesPeriod,
            rates,
            lateCalc,
            fridayShift, shiftStartFor, shiftEndFor, computedShiftEnd, workHoursBetween, isWeeklyOffDate, scheduleLine, recalcAllLate,
            employeeStartDate,
            buildEmployeeSlipHtml, buildEmployeeDaysPrintHtml, dayRowClass, salaryRemainingBreakdown, salaryBreakdownHtml,
            saveAdjustmentRecord,
            deleteAdjustmentRecord,
            reconcileAdjustmentVouchers,
            salaryPayoutCalc,
            normalizeManualPurchaseItems,
            manualPurchaseTotal,
            payoutManualItems,
            listManualPurchaseDrafts,
            saveManualPurchaseDrafts,
            salaryPayoutEditCalc,
            saveSalaryPayoutRecord,
            updateSalaryPayoutRecord,
            deleteSalaryPayoutRecord,
            reconcileSalaryPayoutVouchers,
            getSalaryPayout,
            listSalaryPayouts,
            normalizeEmployeeSearch,
            filterEmployeesByName,
            buildEmployeeSearchIndex,
            invalidateEmployeeSearchIndex,
            employeeSearchIndexStats: () => employeeSearchIndex ? { employees: employeeSearchIndex.employees, tokens: employeeSearchIndex.tokens, grams: employeeSearchIndex.grams } : null,
            accountPeriod,
            dayMoneyByDate, adjustmentsPeriod,
            findAdjustmentTx,
            todayStr
        }
    };

    // ---------- فلترة زمنية بأي فترة ----------
    function parseDateStr(str) {
        const p = String(str || '').split('-').map(Number);
        if (p.length !== 3 || !p[0] || !p[1] || !p[2]) return null;
        const d = new Date(p[0], p[1] - 1, p[2]);
        return isNaN(d.getTime()) ? null : d;
    }
    function addDaysStr(str, days) {
        const d = parseDateStr(str) || new Date();
        d.setDate(d.getDate() + days);
        return todayStr(d);
    }
    function monthPeriod(ym) {
        const p = String(ym || todayStr().slice(0, 7)).split('-');
        const y = parseInt(p[0], 10), m = parseInt(p[1], 10);
        const last = new Date(y, m, 0).getDate();
        return { preset: 'month', from: y + '-' + pad(m) + '-01', to: y + '-' + pad(m) + '-' + pad(last), label: 'شهر ' + y + '-' + pad(m), fullBase: true };
    }
    // بداية الموظف الفعلية للحساب: أقدم دليل صريح عندنا.
    // إنشاء الكارت هو الأصل، وأي backfill صريح قبله (حضور/غياب/إجازة/سلفة/مكافأة،
    // أو بيع باسم السيلز المرتبط) يحرّك البداية لليوم المسجل نفسه فلا يضيع.
    // اللي قبل البداية لا يتحسب غياباً ولا يدخل مرتب الفترة. لو مفيش أي دليل
    // (بيانات قديمة بلا created_at ولا سجلات) نرجع null ويكمل الحساب القديم كما هو.
    function employeeStartDate(emp) {
        if (!emp) return null;
        const candidates = [];
        const push = v => { const d = String(v || '').slice(0, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(d)) candidates.push(d); };
        // created_at محفوظ ISO بالتوقيت العالمي: نحوّله ليوم محلي حتى لا تبدأ
        // البداية قبل يوم الإنشاء المحلي بساعات.
        if (emp.created_at && String(emp.created_at).includes('T')) {
            const created = new Date(emp.created_at);
            if (!isNaN(created.getTime())) push(todayStr(created));
            else push(emp.created_at);
        } else push(emp.created_at);
        if (emp.id != null) {
            const rows = query(
                "SELECT MIN(d) AS d FROM (" +
                "SELECT MIN(work_date) AS d FROM employee_attendance WHERE employee_id = ? " +
                "UNION ALL SELECT MIN(adj_date) AS d FROM employee_adjustments WHERE employee_id = ?);",
                [emp.id, emp.id]);
            if (rows.length) push(rows[0].d);
        }
        const name = linkName(emp);
        if (name) {
            const sales = query('SELECT MIN(substr(dateISO,1,10)) AS d FROM transactions WHERE salesperson = ?;', [name]);
            if (sales.length) push(sales[0].d);
        }
        candidates.sort();
        return candidates[0] || null;
    }
    function earliestEmployeeDate(emp) {
        const candidates = [];
        const push = v => { const d = String(v || '').slice(0, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(d)) candidates.push(d); };
        if (emp) {
            const start = employeeStartDate(emp);
            if (start) return start;
        } else {
            const rows = query(
                "SELECT MIN(d) AS d FROM (" +
                "SELECT MIN(substr(created_at,1,10)) AS d FROM employees " +
                "UNION ALL SELECT MIN(work_date) AS d FROM employee_attendance " +
                "UNION ALL SELECT MIN(adj_date) AS d FROM employee_adjustments);");
            if (rows.length) push(rows[0].d);
        }
        candidates.sort();
        return candidates[0] || (new Date().getFullYear() + '-01-01');
    }
    function periodPreset(preset, emp) {
        const now = new Date();
        const today = todayStr(now);
        const y = now.getFullYear();
        if (preset === 'today') return { preset, from: today, to: today, label: 'اليوم ' + today };
        if (preset === 'yesterday') { const d = addDaysStr(today, -1); return { preset, from: d, to: d, label: 'أمس ' + d }; }
        if (preset === 'currentYear') return { preset, from: y + '-01-01', to: y + '-12-31', label: 'العام الحالي ' + y + ' حتى اليوم' };
        if (preset === 'previousYear') return { preset, from: (y - 1) + '-01-01', to: (y - 1) + '-12-31', label: 'العام السابق ' + (y - 1) };
        if (preset === 'all') return { preset, from: earliestEmployeeDate(emp), to: today, label: 'كله حتى اليوم' };
        return monthPeriod(today.slice(0, 7));
    }
    function normalizePeriod(period, emp) {
        if (!period) return monthPeriod(todayStr().slice(0, 7));
        if (typeof period === 'string') {
            if (/^\d{4}-\d{2}$/.test(period)) return monthPeriod(period);
            return periodPreset(period, emp);
        }
        let from = /^\d{4}-\d{2}-\d{2}$/.test(period.from || '') ? period.from : todayStr();
        let to = /^\d{4}-\d{2}-\d{2}$/.test(period.to || '') ? period.to : from;
        if (from > to) { const t = from; from = to; to = t; }
        return {
            preset: period.preset || 'custom', from, to,
            label: period.label || ('من ' + from + ' إلى ' + to),
            fullBase: !!period.fullBase
        };
    }
    // مرتب الفترة: الشهر الكامل بمرتبه كاملاً، وأي فترة تانية تتقسم على شهورها حتى اليوم.
    // الموظف الجديد منتصف الشهر يتحسب له من بداية الموظف الفعلية بس، بنفس قيمة
    // اليوم (المرتب ÷ 30) وبسقف مرتب الشهر، واللي قبل بدايته مش مرتب ولا غياب.
    function periodBaseSalary(emp, period, startDate) {
        const salary = Math.max(0, Number(emp.monthly_salary) || 0);
        const end = period.fullBase ? period.to : (period.to > todayStr() ? todayStr() : period.to);
        const from = startDate && period.from < startDate ? startDate : period.from;
        if (from > end) return 0;
        let total = 0;
        let cursor = parseDateStr(from);
        const endDate = parseDateStr(end);
        while (cursor <= endDate) {
            const y = cursor.getFullYear(), m = cursor.getMonth();
            const monthEnd = new Date(y, m + 1, 0);
            const segEnd = monthEnd < endDate ? monthEnd : endDate;
            const segDays = Math.round((segEnd - cursor) / 86400000) + 1;
            const fullMonth = cursor.getDate() === 1 && segEnd.getDate() === monthEnd.getDate();
            // قيمة اليوم نفس قيمة خصم الغياب (المرتب ÷ 30)، والشهر الكامل بمرتبه كاملاً
            total += fullMonth ? salary : Math.min(salary, salary / 30 * segDays);
            cursor = new Date(y, m + 1, 1);
        }
        return total;
    }
    function periodReport(emp, periodInput) {
        const period = normalizePeriod(periodInput, emp);
        const rows = query(
            'SELECT * FROM employee_attendance WHERE employee_id = ? AND work_date BETWEEN ? AND ? ORDER BY work_date ASC, id ASC;',
            [emp.id, period.from, period.to]);
        const byDate = {};
        let checkInCount = 0, checkOutCount = 0;
        rows.forEach(r => {
            if (!byDate[r.work_date]) byDate[r.work_date] = [];
            byDate[r.work_date].push(r);
            if (r.status === 'present' && r.check_in) checkInCount++;
            if (r.status === 'present' && r.check_in && r.check_out) checkOutCount++;
        });
        const r = rates(emp);
        const today = todayStr();
        const startDate = employeeStartDate(emp);
        const days = [];
        let totalDeduction = 0, lateDeduction = 0, absentDeduction = 0;
        let presentDays = 0, absentDays = 0, leaveDays = 0, lateTotal = 0, preStartDays = 0;
        let weeklyOffDays = 0, workedMinutes = 0, incompleteDays = 0;
        let cursor = parseDateStr(period.from);
        const endDate = parseDateStr(period.to);
        while (cursor && endDate && cursor <= endDate) {
            const date = todayStr(cursor);
            const dow = cursor.getDay();
            const dayRows = byDate[date] || [];
            const presentRows = dayRows.filter(x => x.status === 'present' && x.check_in)
                .slice().sort((a, b) => String(a.check_in).localeCompare(String(b.check_in)) || Number(a.id) - Number(b.id));
            const att = presentRows[0] || dayRows[0] || null;
            let status, deduction = 0, late = 0, worked = 0, deductionKind = '';
            if (startDate && date < startDate) {
                // قبل بداية الموظف الفعلية: لا غياب وهمي ولا خصم ولا إجازة أسبوعية.
                // أي سجل صريح قبل إنشاء الكارت كان هيحرّك startDate ليومه أصلاً.
                status = 'قبل بداية الموظف'; preStartDays++;
            }
            else if (!presentRows.length && dayRows.some(x => x.status === 'leave')) { status = 'إجازة'; leaveDays++; }
            else if (!presentRows.length && dayRows.some(x => x.status === 'absent')) {
                // غياب صريح من المدير يتحسب حتى لو النهاردة، وخصمه من يومه.
                status = 'غياب'; absentDays++;
                deduction = date <= today ? r.dayValue : 0; deductionKind = deduction ? 'غياب' : '';
                absentDeduction += deduction;
            }
            else if (presentRows.length) {
                status = 'حاضر'; presentDays++;
                // التأخير على أول دخول في اليوم فقط، وباقي الفترات تتجمع ساعاتها.
                const calc = lateCalc(emp, presentRows[0].check_in, date);
                late = calc.late; deduction = calc.deduction; deductionKind = deduction ? 'تأخير' : ''; lateTotal += late;
                lateDeduction += deduction;
                presentRows.forEach(period => {
                    const inn = timeToMin(period.check_in), out = timeToMin(period.check_out);
                    if (inn !== null && out !== null) {
                        let mins = out - inn; if (mins < 0) mins += 24 * 60;
                        worked += mins;
                    } else incompleteDays++;
                });
                workedMinutes += worked;
            } else if (date > today) { status = '—'; }
            else if (isWeeklyOffDate(emp, date)) { status = 'إجازة أسبوعية'; weeklyOffDays++; }
            else if (date === today) { status = 'لسه ما حضرش'; }
            else { status = 'غياب'; absentDays++; deduction = r.dayValue; deductionKind = 'غياب'; absentDeduction += deduction; }
            totalDeduction += deduction;
            const openPeriods = presentRows.filter(x => !x.check_out).length;
            days.push({
                date, dow, status,
                // يوم حاضر وخلّص كل فتراته غير يوم لسه فيه وردية مفتوحة.
                statusText: status === 'حاضر' ? (openPeriods ? 'حاضر — لسه شغال' : 'حاضر — خلّص') : status,
                openPeriods,
                check_in: presentRows.length ? presentRows[0].check_in : null,
                check_out: presentRows.length ? (presentRows[presentRows.length - 1].check_out || null) : null,
                periods: presentRows,
                periodsText: attendancePeriodsText(presentRows),
                late, deduction, deductionKind, workedMinutes: worked
            });
            cursor.setDate(cursor.getDate() + 1);
        }
        const hourlyTotal = (workedMinutes / 60) * r.hourlyRate;
        const baseSalary = periodBaseSalary(emp, period, startDate);
        // الخام signed للحساب الداخلي حتى الزيادة ما تضيعش، والمعروض لا يظهر بالسالب:
        // المعتمد/الباقي يقف عند صفر، والخصومات الزيادة عن مرتب الفترة تظهر موجبة
        // وتدخل في «عليه للترحيل» في payrollPeriod لو ما غطتهاش مكافأة/عمولة.
        // بالساعة: المعتمد ساعات فعلية × سعر الساعة، وخصم التأخير/الغياب معلومة
        // بس ومش مخصوم تاني فوق الساعات اللي ما اشتغلهاش أصلاً.
        const remainingRaw = baseSalary - totalDeduction;
        const remaining = Math.max(0, remainingRaw);
        const deductionExcess = r.payMode === 'hourly' ? 0 : Math.max(0, -remainingRaw);
        const approvedRaw = r.payMode === 'hourly' ? hourlyTotal : remainingRaw;
        return {
            period, days, startDate, preStartDays,
            totalDeduction, lateDeduction, absentDeduction,
            deductionApplied: r.payMode === 'hourly' ? 0 : totalDeduction,
            presentDays, absentDays, leaveDays, weeklyOffDays,
            lateTotal, lateHours: lateTotal / 60, workedMinutes, workedHours: workedMinutes / 60,
            incompleteDays, checkInCount, checkOutCount,
            hourlyRate: r.hourlyRate, hourlyTotal, baseSalary, remaining, remainingRaw,
            deductionExcess, approvedRaw,
            approvedTotal: Math.max(0, approvedRaw), payMode: r.payMode,
            dayRate: r.dayValue, minuteRate: r.minute
        };
    }
    function monthReport(emp, ym) { return periodReport(emp, monthPeriod(ym)); }
    // خصم كل يوم مكتوب بنوعه، والإجمالي متفنط تأخير/غياب/الكل، ومجموع اليومي = الإجمالي.
    function deductionText(d) { return d.deduction ? money(d.deduction) + (d.deductionKind ? ' (' + d.deductionKind + ')' : '') : '—'; }
    function deductionTotalsRows(rep, dm, cls, bd) {
        return `<tr class="${cls || ''}"><th colspan="4">إجمالي خصم التأخير</th><th>${rep.lateTotal} دقيقة</th><th>${money(rep.lateDeduction)}</th><th></th><th></th></tr>` +
        `<tr class="${cls || ''}"><th colspan="4">إجمالي خصم الغياب (${rep.absentDays} يوم)</th><th></th><th>${money(rep.absentDeduction)}</th><th></th><th></th></tr>` +
        `<tr class="${cls || ''}"><th colspan="4">إجمالي الخصومات كلها</th><th>${rep.lateTotal} دقيقة</th><th>${money(rep.totalDeduction)}</th><th>${money(dm.purchasesTotal)}</th><th>${money(dm.advanceTotal)}</th></tr>` +
        (bd ? `<tr class="${cls || ''} emp-salary-remaining"><th colspan="5">باقي المرتب</th><th colspan="3">${money(bd.remainingSalary)} جنيه${bd.amountOwed > 0 ? ' — وعليه للترحيل ' + money(bd.amountOwed) + ' جنيه' : ''}</th></tr>` : '');
    }
    // باقي المرتب من نفس حساب كشف المرتب بالظبط، من غير خصم مزدوج:
    // المرتب − خصم التأخير − خصم الغياب + عمولة + مكافآت − سلفة
    // − مكافآت اتصرفت قبل كده − خصم المشتريات من الحساب − بنود الشراء اليدوية.
    // المشتريات اللي في عمود الأيام إجمالي الفترة، واللي يتخصم فعلاً هو
    // خصم الحساب (ممكن يقل لو دفع جزء أو الدين أقل) + البنود اليدوية،
    // فبنبين الاتنين لو اختلفوا. لو الفترة اتصرفت، الحساب من لقطة الصرف.
    function salaryRemainingBreakdown(emp, periodInput, payInput, options) {
        const period = normalizePeriod(periodInput, emp);
        const pay = payInput || payrollPeriod(emp, period, false);
        const rep = pay.rep;
        const dm = dayMoneyByDate(emp, period);
        const payout = getSalaryPayout(emp.id, period);
        let manualItems;
        if (payout) manualItems = payoutManualItems(payout);
        else {
            // تقرير كل الموظفين: بنود كل موظف المحفوظة بس، مش بنود شاشة موظف مفتوح.
            if (!(options && options.savedManualOnly)) {
                try { manualItems = normalizeManualPurchaseItems(collectManualPurchaseItems()); } catch (e) { manualItems = []; }
            } else manualItems = [];
            if (!manualItems.length) manualItems = listManualPurchaseDrafts(emp.id, period);
        }
        const calc = payout ? null : salaryPayoutCalc(emp, period, null, manualItems);
        const hourly = rep.payMode === 'hourly';
        const bd = {
            period, payout: !!payout, hourly,
            baseSalary: roundMoney(payout ? Number(hourly ? payout.approved_total : payout.base_salary) || 0 : (hourly ? rep.hourlyTotal : rep.baseSalary)),
            lateMinutes: payout ? Number(payout.late_minutes) || 0 : rep.lateTotal,
            lateDeduction: roundMoney(hourly ? 0 : (payout ? Number(payout.late_deduction) || 0 : rep.lateDeduction)),
            absentDays: payout ? Number(payout.absent_days) || 0 : rep.absentDays,
            absentDeduction: roundMoney(hourly ? 0 : (payout ? Number(payout.absence_deduction) || 0 : rep.absentDeduction)),
            commission: roundMoney(payout ? Number(payout.commission) || 0 : pay.sales.commission),
            commissionExcess: roundMoney(payout ? 0 : pay.sales.commissionExcess),
            bonuses: roundMoney(payout ? Number(payout.bonuses) || 0 : pay.adj.bonuses),
            advances: roundMoney(payout ? Number(payout.advances) || 0 : pay.adj.advances),
            paidBonuses: roundMoney(payout ? Number(payout.paid_bonuses) || 0 : calc.paidBonuses),
            purchasesPeriod: dm.purchasesTotal,
            purchasesDeduction: roundMoney(payout ? Number(payout.purchases_deduction) || 0 : calc.deduction),
            manualItems, manualTotal: manualPurchaseTotal(manualItems),
            remainingSalary: roundMoney(payout ? Number(payout.cash_paid) || 0 : calc.cashPaid),
            amountOwed: roundMoney(payout ? Number(payout.amount_owed) || 0 : calc.amountOwed)
        };
        bd.purchasesDeductedTotal = roundMoney(bd.purchasesDeduction + bd.manualTotal);
        bd.totalDeduction = roundMoney(bd.lateDeduction + bd.absentDeduction);
        return bd;
    }
    // حساب المرتب كامل تحت جدول الأيام في الطباعة، بنفس بنود الكشف.
    function salaryBreakdownHtml(bd) {
        const row = (label, val, bold) => `<tr>${bold ? '<th>' + label + '</th><th>' + val + '</th>' : '<td>' + label + '</td><td>' + val + '</td>'}</tr>`;
        return `<div class="slip-group">حساب المرتب</div>
            <table>
                <tr><th>البند</th><th>المبلغ (جنيه)</th></tr>
                ${row(bd.hourly ? 'الحساب بالساعة' : 'المرتب', money(bd.baseSalary))}
                ${bd.hourly ? '' : row('خصم التأخير (' + bd.lateMinutes + ' دقيقة)', '− ' + money(bd.lateDeduction)) +
                row('خصم الغياب (' + bd.absentDays + ' يوم)', '− ' + money(bd.absentDeduction)) +
                row('إجمالي الخصومات كلها', '− ' + money(bd.totalDeduction))}
                ${bd.commission ? row('العمولة', '+ ' + money(bd.commission)) : ''}
                ${bd.commissionExcess ? row('عمولة زيادة تتخصم', '− ' + money(bd.commissionExcess)) : ''}
                ${bd.bonuses ? row('المكافآت', '+ ' + money(bd.bonuses)) : ''}
                ${row('السلفة', '− ' + money(bd.advances))}
                ${bd.paidBonuses ? row('مكافآت اتصرفت قبل كده', '− ' + money(bd.paidBonuses)) : ''}
                ${row('المشتريات في الفترة', money(bd.purchasesPeriod))}
                ${bd.purchasesDeduction ? row('خصم المشتريات من المرتب', '− ' + money(bd.purchasesDeduction)) : ''}
                ${bd.manualItems.map(item => row('بند شراء — ' + esc(item.note) + (item.date ? ' (' + esc(item.date) + ')' : ''), '− ' + money(item.amount))).join('')}
                ${bd.manualTotal ? row('مجموع بنود الشراء اليدوية', '− ' + money(bd.manualTotal)) : ''}
                ${row('باقي المرتب', money(bd.remainingSalary), true)}
                ${bd.amountOwed > 0 ? row('عليه للترحيل', money(bd.amountOwed), true) : ''}
            </table>`;
    }
    // ---------- المبيعات والعمولة ----------
    // الربط باسم السيلز المحفوظ على الفاتورة من شاشة البيع كما هو، من غير لمس شاشة البيع.
    // المرتجع لا يحمل اسم البائع، فيُربط بفاتورته الأصلية ويخصم من عمولة بائعها (افتراض موثق).
    function linkName(emp) {
        const n = String(emp.salesperson_name || '').trim();
        return n || String(emp.name || '').trim();
    }
    function salesPeriod(emp, periodInput) {
        const period = normalizePeriod(periodInput, emp);
        const name = linkName(emp);
        const pct = Math.min(100, Math.max(0, Number(emp.commission_pct) || 0));
        const empty = { name, pct, invoices: 0, salesTotal: 0, returnsCount: 0, returnsTotal: 0, netSales: 0, returnsExcess: 0, commission: 0, commissionRaw: 0, commissionExcess: 0, list: [], returnsList: [] };
        if (!name || !ensureTables()) return empty;
        const afterTo = addDaysStr(period.to, 1);
        const saleRows = query(
            "SELECT invoiceId, MIN(dateISO) AS dateISO, MAX(partner) AS partner, SUM(total) AS inv_total FROM transactions " +
            "WHERE salesperson = ? AND dateISO >= ? AND dateISO < ? AND type LIKE '%بيع%' AND type NOT LIKE '%مرتجع%' " +
            "AND (status IS NULL OR LOWER(status) != 'void') GROUP BY invoiceId ORDER BY dateISO ASC, invoiceId ASC;",
            [name, period.from, afterTo]);
        const returnRows = query(
            "SELECT r.invoiceId, r.originalInvoiceId, r.dateISO, SUM(r.total) AS inv_total FROM transactions r " +
            "WHERE r.dateISO >= ? AND r.dateISO < ? AND r.type LIKE '%مرتجع بيع%' " +
            "AND (r.status IS NULL OR LOWER(r.status) != 'void') " +
            "AND EXISTS (SELECT 1 FROM transactions s WHERE CAST(s.invoiceId AS TEXT) = CAST(r.originalInvoiceId AS TEXT) " +
            "AND s.salesperson = ? AND s.type LIKE '%بيع%' AND s.type NOT LIKE '%مرتجع%') " +
            "GROUP BY r.invoiceId, r.originalInvoiceId, r.dateISO ORDER BY r.dateISO ASC, r.invoiceId ASC;",
            [period.from, afterTo, name]);
        const salesTotal = saleRows.reduce((a, r) => a + (Number(r.inv_total) || 0), 0);
        const returnsTotal = returnRows.reduce((a, r) => a + Math.abs(Number(r.inv_total) || 0), 0);
        const netSales = salesTotal - returnsTotal;
        // مرتجع أكبر من مبيعات الفترة: العمولة المعروضة تقف عند صفر، وعمولة
        // المرتجع الزيادة تفضل محسوبة موجبة وتتخصم من المستحق/تدخل في عليه.
        const commissionRaw = netSales * pct / 100;
        return {
            name, pct, invoices: saleRows.length, salesTotal,
            returnsCount: returnRows.length, returnsTotal, netSales,
            returnsExcess: Math.max(0, -netSales),
            commission: Math.max(0, commissionRaw), commissionRaw,
            commissionExcess: Math.max(0, -commissionRaw),
            list: saleRows.map(r => ({ invoiceId: r.invoiceId, date: String(r.dateISO || '').slice(0, 10), partner: r.partner, total: Number(r.inv_total) || 0 })),
            returnsList: returnRows.map(r => ({ invoiceId: r.invoiceId, originalInvoiceId: r.originalInvoiceId, date: String(r.dateISO || '').slice(0, 10), total: Math.abs(Number(r.inv_total) || 0) }))
        };
    }
    function salesMonth(emp, ym) { return salesPeriod(emp, monthPeriod(ym)); }
    // ---------- السلف والمكافآت ----------
    function adjustmentsPeriod(emp, periodInput) {
        const period = normalizePeriod(periodInput, emp);
        const empty = { advances: 0, bonuses: 0, net: 0, list: [] };
        if (!emp || !ensureTables()) return empty;
        const list = query(
            'SELECT * FROM employee_adjustments WHERE employee_id = ? AND adj_date BETWEEN ? AND ? ORDER BY adj_date ASC, id ASC;',
            [emp.id, period.from, period.to]);
        let advances = 0, bonuses = 0;
        list.forEach(a => {
            const amt = Math.abs(Number(a.amount) || 0);
            if (a.adj_type === 'bonus') bonuses += amt; else advances += amt;
        });
        return { advances, bonuses, net: bonuses - advances, list };
    }
    function adjustmentsMonth(emp, ym) { return adjustmentsPeriod(emp, monthPeriod(ym)); }
    // فلوس كل يوم لجدول أيام الفترة والورقة: سلفة اليوم ومشتريات اليوم
    // (بنود يدوية بتاريخها + بيع آجل على حساب المشتريات بتاريخه).
    // عرض بس: الإجماليات من نفس مصادر الحساب فلا خصم ولا تكرار زيادة.
    function dayMoneyByDate(emp, periodInput, manualItemsOverride) {
        const period = normalizePeriod(periodInput, emp);
        const byDate = {};
        const slot = date => byDate[date] || (byDate[date] = { advance: 0, purchases: 0, manualPurchases: 0, accountPurchases: 0 });
        const adj = adjustmentsPeriod(emp, period);
        adj.list.forEach(a => {
            if (a.adj_type === 'bonus') return;
            slot(String(a.adj_date).slice(0, 10)).advance += Math.abs(Number(a.amount) || 0);
        });
        const acct = accountPeriod(emp, period);
        if (acct.linked && acct.exists) {
            acct.list.forEach(m => {
                if (/بيع/.test(m.type) && !/مرتجع/.test(m.type) && m.effect > 0) {
                    const d = slot(m.date); d.accountPurchases += m.effect; d.purchases += m.effect;
                }
            });
        }
        let manualItems = manualItemsOverride;
        if (!Array.isArray(manualItems)) {
            const payout = getSalaryPayout(emp.id, period);
            manualItems = payout ? payoutManualItems(payout) : listManualPurchaseDrafts(emp.id, period);
        }
        let undatedManual = 0;
        normalizeManualPurchaseItems(manualItems).forEach(item => {
            if (item.date && item.date >= period.from && item.date <= period.to) {
                const d = slot(item.date); d.manualPurchases += item.amount; d.purchases += item.amount;
            } else undatedManual += item.amount;
        });
        let advanceTotal = 0, purchasesTotal = 0;
        Object.values(byDate).forEach(d => {
            d.advance = roundMoney(d.advance); d.purchases = roundMoney(d.purchases);
            d.manualPurchases = roundMoney(d.manualPurchases); d.accountPurchases = roundMoney(d.accountPurchases);
            advanceTotal += d.advance; purchasesTotal += d.purchases;
        });
        return {
            byDate, advanceTotal: roundMoney(advanceTotal),
            purchasesTotal: roundMoney(purchasesTotal + undatedManual),
            undatedManual: roundMoney(undatedManual),
            accountPurchasesTotal: roundMoney(acct.linked && acct.exists ? acct.purchases : 0),
            manualTotal: manualPurchaseTotal(manualItems)
        };
    }

    // ---------- السلفة/المكافأة في اليومية والخزينة ----------
    // كل سلفة أو مكافأة جديدة/معدّلة لها سند صرف واحد بس في transactions
    // (نفس آلية سندات الصرف: type يبدأ بـ«صرف» فيدخل الحركة اليومية والخزينة)،
    // مربوط بمفتاح فريد employeeAdjustmentKey داخل raw_json وبعمودي
    // voucher_key/voucher_invoice_id في employee_adjustments.
    // التعديل يحدّث نفس السند، والحذف يحذفه، والاستعادة ترجع الاتنين من النسخة
    // فلا يتكرر. الشريك «موظف: الاسم» عشان ما يلخبطش حساب عميل/مورد بنفس الاسم.
    function runAtomic(fn) {
        if (window.BayanSQLite && typeof window.BayanSQLite.runInTransaction === 'function') {
            return window.BayanSQLite.runInTransaction(fn);
        }
        const d = db();
        let began = false;
        try { d.run('BEGIN TRANSACTION;'); began = true; } catch (e) { }
        try {
            const out = fn();
            if (began) d.run('COMMIT;');
            return out;
        } catch (e) {
            if (began) { try { d.run('ROLLBACK;'); } catch (e2) { } }
            throw e;
        }
    }
    function transactionsColumns() {
        return query('PRAGMA table_info(transactions);').map(c => c.name);
    }
    function adjustmentVoucherKey(adjId) { return 'emp-adj-' + String(adjId); }
    function findAdjustmentTx(adj) {
        if (!adj || adj.id == null) return null;
        const cols = transactionsColumns();
        if (!cols.length) return null;
        const key = adj.voucher_key || adjustmentVoucherKey(adj.id);
        if (cols.includes('raw_json')) {
            const byKey = query(
                "SELECT * FROM transactions WHERE json_extract(raw_json, '$.employeeAdjustmentKey') = ? LIMIT 1;", [key]);
            if (byKey.length) return byKey[0];
        }
        if (adj.voucher_invoice_id && cols.includes('id')) {
            const byId = query('SELECT * FROM transactions WHERE id = ? LIMIT 1;',
                ['D_' + String(adj.voucher_invoice_id)]);
            if (byId.length) return byId[0];
        }
        return null;
    }
    function voucherInvoiceTaken(invoiceId, ownKey) {
        const cols = transactionsColumns();
        if (!cols.includes('invoiceId')) return false;
        const rows = query(
            'SELECT id' + (cols.includes('raw_json') ? ', raw_json' : '') +
            " FROM transactions WHERE CAST(invoiceId AS TEXT) = ? AND type LIKE 'صرف%' LIMIT 5;",
            [String(invoiceId)]);
        return rows.some(r => {
            let k = null;
            try { k = r.raw_json ? JSON.parse(r.raw_json).employeeAdjustmentKey : null; } catch (e) { }
            return k !== ownKey;
        });
    }
    function allocateVoucherInvoiceId(ownKey) {
        let candidate = null;
        try {
            if (typeof window.getNextSequence === 'function') candidate = window.getNextSequence('صرف');
            else if (typeof getNextSequence === 'function') candidate = getNextSequence('صرف');
        } catch (e) { }
        if (candidate == null || String(candidate).trim() === '') {
            const rows = query("SELECT invoiceId FROM transactions WHERE type LIKE 'صرف%';");
            let max = 0;
            rows.forEach(r => {
                const m = String(r.invoiceId || '').match(/\d+/);
                if (m) max = Math.max(max, parseInt(m[0], 10) || 0);
            });
            candidate = max + 1;
        }
        candidate = String(candidate);
        let guard = 0;
        while (voucherInvoiceTaken(candidate, ownKey) && guard++ < 10000) {
            const m = candidate.match(/^(.*?)(\d+)$/);
            candidate = m ? m[1] + (parseInt(m[2], 10) + 1) : candidate + '-1';
        }
        try {
            if (typeof window.updateLastSavedSequence === 'function') window.updateLastSavedSequence('صرف', candidate);
        } catch (e) { }
        return candidate;
    }
    function buildAdjustmentVoucherRow(emp, adj, existingTx) {
        const isBonus = adj.adj_type === 'bonus';
        const label = isBonus ? 'مكافأة موظف' : 'سلفة موظف';
        const amount = Math.round(Math.abs(Number(adj.amount) || 0) * 100) / 100;
        let existing = {};
        if (existingTx && existingTx.raw_json) {
            try { existing = JSON.parse(existingTx.raw_json) || {}; } catch (e) { existing = {}; }
        }
        const time = existing.timeISO || existingTx && existingTx.time ||
            (adj.adj_date === todayStr() ? nowTime() : '12:00');
        const dateObj = new Date(adj.adj_date + 'T' + time);
        const user = currentAppUser();
        const tInfo = (window.BayanNetworkHub && typeof window.BayanNetworkHub.getTerminalInfo === 'function')
            ? window.BayanNetworkHub.getTerminalInfo()
            : { terminal: existing.terminal || 'الجهاز الرئيسي 💻', terminalLetter: existing.terminalLetter || 'MASTER', terminalOrder: existing.terminalOrder || 0, terminalId: existing.terminalId || '' };
        return {
            id: 'D_' + String(adj.voucher_invoice_id),
            date: isNaN(dateObj.getTime()) ? adj.adj_date : dateObj.toLocaleString('ar-EG'),
            dateISO: adj.adj_date,
            time: time,
            timeISO: time,
            type: 'صرف 📤',
            isInvoiceHead: true,
            voucherCategory: label,
            // طريقة/مخزن سند موجود يفضلوا زي ما هما لو اتعدلوا من قسم الصرف.
            method: (existingTx && existingTx.method) || existing.method || 'نقدية',
            invoiceId: String(adj.voucher_invoice_id),
            product: label + ' — ' + emp.name,
            notes: adj.note || '',
            qty: 1,
            price: amount,
            cost: 0,
            profit: 0,
            total: amount,
            paidAmount: amount,
            remaining: 0,
            partner: 'موظف: ' + emp.name,
            partnerId: null,
            warehouse: (existingTx && existingTx.warehouse) || existing.warehouse ||
                ((user && user.warehouseName) ? String(user.warehouseName).trim() : 'المخزن الرئيسي'),
            terminal: tInfo.terminal,
            terminalLetter: tInfo.terminalLetter,
            terminalOrder: tInfo.terminalOrder,
            terminalId: tInfo.terminalId,
            user: actorName() || existing.user || '-',
            cashier: actorName() || (existingTx && existingTx.cashier) || '-',
            salesperson: '',
            status: '',
            source: 'employee_card',
            employeeAdjustmentKey: adj.voucher_key || adjustmentVoucherKey(adj.id),
            employeeAdjustmentId: adj.id,
            employeeId: emp.id,
            employeeAdjustmentType: adj.adj_type
        };
    }
    function upsertVoucherTxDb(row) {
        // المسار الرسمي لحفظ الحركات لو متاح (raw_json وبنود الجدول تتعامل صح).
        if (window.BayanSQLite && typeof window.BayanSQLite.put === 'function' &&
            transactionsColumns().includes('raw_json')) {
            window.BayanSQLite.put('transactions', { ...row });
            return;
        }
        const cols = transactionsColumns();
        if (!cols.length) throw new Error('جدول الحركات مش جاهز');
        const columnKeys = ['id', 'invoiceId', 'originalInvoiceId', 'dateISO', 'time', 'type', 'partner',
            'partnerId', 'total', 'paidAmount', 'remaining', 'method', 'cashier', 'salesperson',
            'warehouse', 'status', 'terminal', 'isInvoiceHead', 'priceLevel', 'profit',
            'invoiceDiscount', 'invoiceExtra'];
        const extra = { ...row };
        columnKeys.forEach(k => delete extra[k]);
        const values = {
            id: row.id, invoiceId: row.invoiceId, originalInvoiceId: null, dateISO: row.dateISO,
            time: row.time, type: row.type, partner: row.partner, partnerId: null,
            total: row.total, paidAmount: row.paidAmount, remaining: Number(row.remaining) || 0, method: row.method,
            cashier: row.cashier, salesperson: '', warehouse: row.warehouse, status: '',
            terminal: row.terminal, isInvoiceHead: 1, priceLevel: '', profit: 0,
            invoiceDiscount: 0, invoiceExtra: 0, raw_json: JSON.stringify(extra)
        };
        const useCols = Object.keys(values).filter(c => cols.includes(c));
        db().run(
            'INSERT OR REPLACE INTO transactions (' + useCols.join(',') + ') VALUES (' +
            useCols.map(() => '?').join(',') + ');',
            useCols.map(c => values[c]));
    }
    function invalidateVoucherCaches(partner) {
        window._cachedDailyReportPriorBalance = null;
        window._dailyReportNeedsRefresh = true;
        window._invoicesNeedsRefresh = true;
        window._historyNeedsRefresh = true;
        window._accountsNeedsRefresh = true;
        window._analysisNeedsRefresh = true;
        window._bayanLastDataChangeTime = Date.now();
        if (window._loadedTxDateRanges && typeof window._loadedTxDateRanges.clear === 'function') {
            window._loadedTxDateRanges.clear();
        }
        try {
            if (partner && typeof window.invalidateAccountBalancesCache === 'function') {
                window.invalidateAccountBalancesCache(partner);
            }
        } catch (e) { }
    }
    function applyVoucherToMemory(row) {
        const list = (typeof window.transactions !== 'undefined' && Array.isArray(window.transactions))
            ? window.transactions : null;
        if (list) {
            const idx = list.findIndex(t => t && (
                String(t.id) === String(row.id) ||
                (row.employeeAdjustmentKey && t.employeeAdjustmentKey === row.employeeAdjustmentKey) ||
                (row.employeePayoutKey && t.employeePayoutKey === row.employeePayoutKey)));
            if (idx >= 0) list[idx] = { ...list[idx], ...row };
            else list.push({ ...row });
        }
        invalidateVoucherCaches(row.partner);
        try {
            if (window.BayanNetworkHub && typeof window.BayanNetworkHub.onDeltaSaved === 'function') {
                window.BayanNetworkHub.onDeltaSaved({ newTransactions: [], modifiedTransactions: [row] });
            }
        } catch (e) { }
    }
    function removeVoucherFromMemory(adj) {
        const key = adj && (adj.voucher_key || adjustmentVoucherKey(adj.id));
        const txId = adj && adj.voucher_invoice_id ? 'D_' + String(adj.voucher_invoice_id) : null;
        const list = (typeof window.transactions !== 'undefined' && Array.isArray(window.transactions))
            ? window.transactions : null;
        if (list) {
            for (let i = list.length - 1; i >= 0; i--) {
                const t = list[i];
                if (t && (t.employeeAdjustmentKey === key || (txId && String(t.id) === txId))) list.splice(i, 1);
            }
        }
        invalidateVoucherCaches(null);
        try {
            if (window.BayanNetworkHub && typeof window.BayanNetworkHub.onDataSaved === 'function') {
                window.BayanNetworkHub.onDataSaved();
            }
        } catch (e) { }
    }
    function removePayoutVoucherFromMemory(key, partner) {
        if (!key) return;
        const list = (typeof window.transactions !== 'undefined' && Array.isArray(window.transactions))
            ? window.transactions : null;
        if (list) {
            for (let i = list.length - 1; i >= 0; i--) {
                if (list[i] && list[i].employeePayoutKey === key) list.splice(i, 1);
            }
        }
        invalidateVoucherCaches(partner || null);
        try {
            if (window.BayanNetworkHub && typeof window.BayanNetworkHub.onDataSaved === 'function') {
                window.BayanNetworkHub.onDataSaved();
            }
        } catch (e) { }
    }
    // مزامنة سند سلفة/مكافأة واحدة في قاعدة البيانات (من غير ذاكرة الواجهة).
    function syncAdjustmentVoucherDb(emp, adj) {
        if (!emp || !adj || adj.id == null) return null;
        const key = adj.voucher_key || adjustmentVoucherKey(adj.id);
        let invoiceId = adj.voucher_invoice_id ? String(adj.voucher_invoice_id) : null;
        const existingTx = findAdjustmentTx({ ...adj, voucher_key: key });
        if (!invoiceId && existingTx && existingTx.invoiceId) invoiceId = String(existingTx.invoiceId);
        if (!invoiceId || (voucherInvoiceTaken(invoiceId, key) && !existingTx)) {
            invoiceId = allocateVoucherInvoiceId(key);
        }
        if (adj.voucher_key !== key || String(adj.voucher_invoice_id || '') !== invoiceId) {
            db().run('UPDATE employee_adjustments SET voucher_key=?, voucher_invoice_id=? WHERE id=?;',
                [key, invoiceId, adj.id]);
            adj.voucher_key = key;
            adj.voucher_invoice_id = invoiceId;
        }
        const row = buildAdjustmentVoucherRow(emp, adj, existingTx);
        upsertVoucherTxDb(row);
        return row;
    }
    function deleteAdjustmentVoucherDb(adj) {
        if (!adj || adj.id == null) return;
        const key = adj.voucher_key || adjustmentVoucherKey(adj.id);
        const cols = transactionsColumns();
        if (cols.includes('raw_json')) {
            db().run("DELETE FROM transactions WHERE json_extract(raw_json, '$.employeeAdjustmentKey') = ?;", [key]);
        }
        if (adj.voucher_invoice_id && cols.includes('id')) {
            db().run('DELETE FROM transactions WHERE id = ?;', ['D_' + String(adj.voucher_invoice_id)]);
        }
        try { db().run('DELETE FROM transaction_items WHERE tx_id = ?;', ['D_' + String(adj.voucher_invoice_id || '')]); } catch (e) { }
    }
    // إصلاح أي سند ناقص/قديم لسجلات مربوطة أصلاً (بعد استعادة مثلاً)، من غير تكرار.
    function reconcileAdjustmentVouchers(empId) {
        if (!ensureTables()) return 0;
        const rows = empId == null
            ? query('SELECT a.*, e.name AS emp_name FROM employee_adjustments a JOIN employees e ON e.id = a.employee_id WHERE a.voucher_key IS NOT NULL AND a.voucher_key <> \'\';')
            : query('SELECT a.*, e.name AS emp_name FROM employee_adjustments a JOIN employees e ON e.id = a.employee_id WHERE a.employee_id = ? AND a.voucher_key IS NOT NULL AND a.voucher_key <> \'\';', [empId]);
        if (!rows.length) return 0;
        const voucherRows = runAtomic(() => rows.map(adj =>
            syncAdjustmentVoucherDb({ id: adj.employee_id, name: adj.emp_name }, adj)));
        voucherRows.forEach(r => { if (r) applyVoucherToMemory(r); });
        markDirty();
        return voucherRows.filter(Boolean).length;
    }
    function saveAdjustmentRecord(empId, adjId, data) {
        if (!ensureTables()) throw new Error('قاعدة البيانات لسه بتجهز');
        const emp = getEmp(empId);
        if (!emp) throw new Error('الموظف مش موجود');
        const now = new Date().toISOString();
        let savedAdj = null;
        const voucherRow = runAtomic(() => {
            let id = adjId;
            if (id) {
                const before = query('SELECT * FROM employee_adjustments WHERE id = ? AND employee_id = ?;', [id, empId])[0];
                if (!before) throw new Error('السجل مش موجود');
                db().run('UPDATE employee_adjustments SET adj_date=?, adj_type=?, amount=?, note=?, updated_at=? WHERE id=? AND employee_id=?;',
                    [data.date, data.type, data.amount, data.note || null, now, id, empId]);
            } else {
                db().run('INSERT INTO employee_adjustments (employee_id, adj_date, adj_type, amount, note, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?);',
                    [empId, data.date, data.type, data.amount, data.note || null, actorName() || null, now, now]);
                const idRows = query('SELECT last_insert_rowid() AS id;');
                id = idRows.length ? idRows[0].id : null;
            }
            savedAdj = query('SELECT * FROM employee_adjustments WHERE id = ?;', [id])[0];
            return syncAdjustmentVoucherDb(emp, savedAdj);
        });
        if (voucherRow) applyVoucherToMemory(voucherRow);
        markDirty();
        return savedAdj;
    }
    function deleteAdjustmentRecord(empId, adjId) {
        if (!ensureTables()) return false;
        const adj = query('SELECT * FROM employee_adjustments WHERE id = ? AND employee_id = ?;', [adjId, empId])[0];
        if (!adj) return false;
        runAtomic(() => {
            deleteAdjustmentVoucherDb(adj);
            db().run('DELETE FROM employee_adjustments WHERE id = ? AND employee_id = ?;', [adjId, empId]);
        });
        removeVoucherFromMemory(adj);
        markDirty();
        return true;
    }

    // حساب الفترة الكامل من مصدر واحد حتى لا تختلف الشاشة عن الطباعة
    function payrollPeriod(emp, periodInput, withMonthlyBreakdown) {
        const period = normalizePeriod(periodInput, emp);
        const rep = periodReport(emp, period);
        const sales = salesPeriod(emp, period);
        const adj = adjustmentsPeriod(emp, period);
        // الخام بالسالب داخلياً بس عشان الزيادة ما تضيعش؛ اللي يظهر للمدير:
        // «الصافي المستحق» موجب أو صفر، وأي زيادة خصومات/سلف/عمولة مرتجع
        // تظهر «عليه للترحيل» برقم موجب. مفيش إقفال فترة في النظام، فالترحيل
        // مش خصم تلقائي من فترة جاية منفصلة؛ اختيار فترة تشمل الاتنين بينتّجهم.
        const rawSum = rep.approvedRaw + sales.commissionRaw + adj.bonuses - adj.advances;
        const rawTotalDue = Math.abs(rawSum) < 0.005 ? 0 : rawSum;
        const totalDue = Math.max(0, rawTotalDue);
        const amountOwed = Math.max(0, -rawTotalDue);
        const effectiveHourlyCost = rep.workedHours > 0 ? totalDue / rep.workedHours : 0;
        const approvedHourlyCost = rep.workedHours > 0 ? rep.approvedTotal / rep.workedHours : 0;
        let monthlyBreakdown = [];
        if (withMonthlyBreakdown && rep.days.length > 62) {
            let cursor = parseDateStr(period.from);
            const endDate = parseDateStr(period.to);
            while (cursor && endDate && cursor <= endDate) {
                const y = cursor.getFullYear(), m = cursor.getMonth();
                const segFrom = todayStr(cursor);
                const monthEnd = new Date(y, m + 1, 0);
                const segEnd = todayStr(monthEnd < endDate ? monthEnd : endDate);
                const sub = payrollPeriod(emp, {
                    preset: 'custom', from: segFrom, to: segEnd,
                    label: y + '-' + pad(m + 1),
                    fullBase: segFrom === y + '-' + pad(m + 1) + '-01' && segEnd === todayStr(monthEnd)
                }, false);
                monthlyBreakdown.push({ ym: y + '-' + pad(m + 1), from: segFrom, to: segEnd, pay: sub });
                cursor = new Date(y, m + 1, 1);
            }
        }
        return { period, rep, sales, adj, rawTotalDue, totalDue, amountOwed, carryoverDebt: amountOwed, effectiveHourlyCost, approvedHourlyCost, monthlyBreakdown };
    }
    function payrollMonth(emp, ym) { return payrollPeriod(emp, monthPeriod(ym), false); }

    // ---------- صرف المرتب وخصم المشتريات ----------
    // المحاسبة من غير ازدواج:
    // - السلفة اتصرفت سند صرف وقت ما خدها، والمكافأة المربوطة بسند اتصرفت كمان،
    //   فصافي الكاش = الصافي المستحق − المكافآت المصروفة قبل كده − خصم المشتريات
    //   (= المعتمد + العمولة − السلف − خصم المشتريات لما المكافآت كلها مصروفة).
    // - سند صرف واحد بصافي الكاش بس، مش المرتب كله من تاني.
    // - خصم المشتريات سند قبض تسوية على حساب الموظف في قسم الحسابات بطريقة
    //   «خصم من المرتب (آجل حساب)» ومدفوعه النقدي صفر، فالرصيد يقل من غير ما
    //   كاش الدرج يزيد بفلوس ما دخلتش (اليومية والخزنة بيستبعدوا الطريقة دي).
    function roundMoney(n) { return Math.round((Number(n) || 0) * 100) / 100; }
    // بنود شراء يدوية: خصم من المرتب بس، منفصلة عن حساب المشتريات فلا تزود
    // مديونيته ولا تقللها، وبكده ما يحصلش ازدواج مع خصم المشتريات من الحساب.
    function normalizeManualPurchaseItems(input) {
        let list = input;
        if (typeof list === 'string') { try { list = JSON.parse(list); } catch (e) { list = []; } }
        if (!Array.isArray(list)) return [];
        return list.map(item => {
            const rawDate = String((item && (item.date || item.purchase_date || item.created_at)) || '').slice(0, 10);
            return {
                amount: roundMoney(Math.abs(Number(item && item.amount) || 0)),
                note: String((item && item.note) || '').trim().slice(0, 120) || 'بند شراء',
                // تاريخ يوم الشراء عشان البند يطلع في صف يومه في جدول الأيام والورقة
                date: /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null
            };
        }).filter(item => item.amount > 0).slice(0, 50);
    }
    function manualPurchaseTotal(items) {
        return roundMoney(normalizeManualPurchaseItems(items).reduce((sum, item) => sum + item.amount, 0));
    }
    function payoutManualItems(payout) {
        return normalizeManualPurchaseItems(payout && payout.manual_purchase_items);
    }
    function listManualPurchaseDrafts(empId, period) {
        if (!ensureTables()) return [];
        return normalizeManualPurchaseItems(query(
            'SELECT amount, note, purchase_date, created_at FROM employee_manual_purchases WHERE employee_id = ? AND period_from = ? AND period_to = ? ORDER BY id;',
            [empId, period.from, period.to]));
    }
    function saveManualPurchaseDrafts(empId, period, items) {
        if (!ensureTables()) throw new Error('قاعدة البيانات مش جاهزة');
        const clean = normalizeManualPurchaseItems(items);
        const d = db();
        const now = new Date().toISOString();
        d.run('BEGIN TRANSACTION;');
        try {
            d.run('DELETE FROM employee_manual_purchases WHERE employee_id = ? AND period_from = ? AND period_to = ?;',
                [empId, period.from, period.to]);
            clean.forEach(item => d.run(
                'INSERT INTO employee_manual_purchases (employee_id,period_from,period_to,amount,note,purchase_date,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?);',
                [empId, period.from, period.to, item.amount, item.note, item.date || todayStr(), now, now]));
            d.run('COMMIT;');
        } catch (e) { try { d.run('ROLLBACK;'); } catch (e2) { } throw e; }
        markDirty();
        return clean;
    }
    function getSalaryPayout(empId, period) {
        if (!ensureTables()) return null;
        const rows = query(
            'SELECT * FROM employee_salary_payouts WHERE employee_id = ? AND period_from = ? AND period_to = ? LIMIT 1;',
            [empId, period.from, period.to]);
        return rows.length ? rows[0] : null;
    }
    // سجل الفترات المصروفة كلها للموظف، الأحدث الأول. قراءة بس: بيانات الشهور القديمة ما تتلمسش.
    function listSalaryPayouts(empId) {
        if (!ensureTables()) return [];
        return query(
            'SELECT * FROM employee_salary_payouts WHERE employee_id = ? ORDER BY period_from DESC, pay_date DESC, id DESC;',
            [empId]);
    }
    // بحث الموظف بفهرس في الذاكرة: الاسم ورقم الموظف واسم البائع والحساب المرتبط.
    // الفهرس بيتبني كسلاناً عند أول بحث بس (فتح القسم ما يبطأش)، وبيتلغي عند إضافة/تعديل/حذف موظف.
    // البنية: كلمة -> موظفين، وحرف/حرفين من الكلمة -> كلمات، فالبحث بأول حرف أو جزء من الاسم
    // ما يلفش على كل الموظفين، وبيتجاهل الهمزات والتاء المربوطة والألف المقصورة.
    function normalizeEmployeeSearch(value) {
        return String(value == null ? '' : value).trim().toLowerCase()
            .replace(/[\u064B-\u0652\u0640]/g, '')
            .replace(/[إأآا]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
    }
    let employeeSearchIndex = null;
    function invalidateEmployeeSearchIndex() { employeeSearchIndex = null; }
    function employeeSearchFields(emp) {
        return [emp && emp.name, emp && emp.id, emp && emp.salesperson_name, emp && emp.linked_account_name]
            .map(v => normalizeEmployeeSearch(v)).filter(Boolean);
    }
    function employeeSearchSignature(list) {
        // بصمة خفيفة لكشف تغيير القائمة من بره (استعادة مثلاً)؛ التعديل والحذف من القسم بيلغوا الفهرس صراحة.
        let h = list.length;
        for (const emp of list) {
            if (!emp) continue;
            const name = String(emp.name || '');
            h = ((h * 31) + (Number(emp.id) || 0)) >>> 0;
            h = ((h * 31) + name.length * 7 + (name.charCodeAt(0) || 0) +
                String(emp.salesperson_name || '').length * 13 +
                String(emp.linked_account_name || '').length * 17) >>> 0;
        }
        return h;
    }
    function buildEmployeeSearchIndex(list) {
        const tokenToIds = new Map();   // كلمة كاملة -> أرقام موظفين
        const gramToTokens = new Map(); // حرف أو حرفين -> كلمات فيها الحرف/الحرفين
        const byId = new Map();
        const order = new Map();
        const fieldsById = new Map();
        (list || []).forEach((emp, idx) => {
            if (!emp) return;
            byId.set(emp.id, emp);
            order.set(emp.id, idx);
            const fields = employeeSearchFields(emp);
            fieldsById.set(emp.id, fields);
            const tokens = new Set();
            fields.forEach(f => f.split(/\s+/).forEach(t => {
                if (!t) return;
                tokens.add(t);
                const stripped = t.replace(/\d+$/, '');
                if (stripped && stripped !== t) tokens.add(stripped);
            }));
            tokens.forEach(token => {
                if (!tokenToIds.has(token)) {
                    tokenToIds.set(token, []);
                    if (/^\d+$/.test(token)) {
                        // رقم الموظف: فهرس بادئات بس، بحث بالرقم أو أوله من غير حروف مفهرسة
                        for (let i = 1; i <= token.length; i++) {
                            const key = 'n:' + token.slice(0, i);
                            if (!gramToTokens.has(key)) gramToTokens.set(key, []);
                            gramToTokens.get(key).push(token);
                        }
                    } else {
                        const grams = new Set();
                        for (let i = 0; i < token.length; i++) {
                            grams.add(token[i]);
                            if (i + 1 < token.length) grams.add(token.slice(i, i + 2));
                        }
                        grams.forEach(g => {
                            if (!gramToTokens.has(g)) gramToTokens.set(g, []);
                            gramToTokens.get(g).push(token);
                        });
                    }
                }
                tokenToIds.get(token).push(emp.id);
            });
        });
        return {
            signature: employeeSearchSignature(list || []),
            tokenToIds, gramToTokens, byId, order, fieldsById,
            employees: byId.size, tokens: tokenToIds.size, grams: gramToTokens.size
        };
    }
    function ensureEmployeeSearchIndex(list) {
        if (employeeSearchIndex && employeeSearchIndex.sourceList === list) return employeeSearchIndex;
        const signature = employeeSearchSignature(list || []);
        if (!employeeSearchIndex || employeeSearchIndex.signature !== signature) {
            employeeSearchIndex = buildEmployeeSearchIndex(list || []);
        }
        employeeSearchIndex.sourceList = list;
        return employeeSearchIndex;
    }
    function filterEmployeesByName(list, term) {
        const q = normalizeEmployeeSearch(term);
        if (!q) return (list || []).slice();
        const index = ensureEmployeeSearchIndex(list || []);
        let candidateIds = null;
        for (const word of q.split(/\s+/).filter(Boolean)) {
            // كلمات مرشحة من فهرس الحروف، مش لف على كل الموظفين
            let tokens;
            if (/^\d+$/.test(word)) {
                tokens = new Set(index.gramToTokens.get('n:' + word) || []);
                if (index.tokenToIds.has(word)) tokens.add(word);
            } else if (word.length === 1) {
                tokens = new Set(index.gramToTokens.get(word) || []);
            } else {
                tokens = null;
                for (let i = 0; i + 1 < word.length; i++) {
                    const gramTokens = new Set(index.gramToTokens.get(word.slice(i, i + 2)) || []);
                    tokens = tokens === null ? new Set(gramTokens)
                        : new Set([...tokens].filter(t => gramTokens.has(t)));
                    if (!tokens.size) break;
                }
                tokens = tokens || new Set();
            }
            const ids = new Set();
            tokens.forEach(token => {
                if (!token.includes(word)) return;
                (index.tokenToIds.get(token) || []).forEach(id => ids.add(id));
            });
            candidateIds = candidateIds === null ? ids
                : new Set([...candidateIds].filter(id => ids.has(id)));
            if (!candidateIds.size) return [];
        }
        const words = q.split(/\s+/).filter(Boolean);
        return [...candidateIds]
            .filter(id => {
                const fields = index.fieldsById.get(id) || [];
                return words.every(w => fields.some(f => f.includes(w)));
            })
            .sort((a, b) => index.order.get(a) - index.order.get(b))
            .map(id => index.byId.get(id));
    }
    function salaryPayoutCalc(emp, periodInput, deductionInput, manualInput) {
        const period = normalizePeriod(periodInput, emp);
        const pay = payrollPeriod(emp, period, false);
        const acct = accountPeriod(emp, period);
        const paidBonuses = pay.adj.list
            .filter(a => a.adj_type === 'bonus' && a.voucher_key)
            .reduce((s, a) => s + Math.abs(Number(a.amount) || 0), 0);
        const cashEntitlement = roundMoney(Math.max(0, pay.totalDue - paidBonuses));
        const debt = roundMoney(Math.max(0, acct.balance));
        const manualItems = normalizeManualPurchaseItems(manualInput);
        const manualTotal = manualPurchaseTotal(manualItems);
        const cap = roundMoney(Math.min(debt, Math.max(0, cashEntitlement - manualTotal)));
        const deduction = deductionInput == null || deductionInput === ''
            ? cap
            : roundMoney(Math.min(cap, Math.max(0, Number(deductionInput) || 0)));
        const excess = roundMoney(Math.max(0, deduction + manualTotal - cashEntitlement));
        return {
            period, pay, acct, paidBonuses: roundMoney(paidBonuses), cashEntitlement,
            debt, cap, deduction, manualItems, manualTotal, excess,
            amountOwed: roundMoney((Number(pay.amountOwed) || 0) + excess),
            cashPaid: roundMoney(Math.max(0, cashEntitlement - deduction - manualTotal)),
            balanceBefore: roundMoney(acct.balance),
            balanceAfter: roundMoney(acct.balance - deduction)
        };
    }
    // تعديل صرف مسجل: الحساب من لقطة الصرف نفسها، والدين قبل الخصم =
    // الرصيد الحالي + الخصم المسجل (لأن سند التسوية قلّله أصلاً).
    function salaryPayoutEditCalc(emp, payout, deductionInput, manualInput) {
        const period = { preset: 'custom', from: payout.period_from, to: payout.period_to, label: payout.period_label || '' };
        const acct = accountPeriod(emp, period);
        const cashEntitlement = roundMoney(Math.max(0,
            (Number(payout.total_due) || 0) - (Number(payout.paid_bonuses) || 0)));
        const balanceBefore = roundMoney(acct.balance + (Number(payout.purchases_deduction) || 0));
        const debt = roundMoney(Math.max(0, balanceBefore));
        const manualItems = manualInput === undefined
            ? payoutManualItems(payout) : normalizeManualPurchaseItems(manualInput);
        const manualTotal = manualPurchaseTotal(manualItems);
        const cap = roundMoney(Math.min(debt, Math.max(0, cashEntitlement - manualTotal)));
        const deduction = deductionInput == null || deductionInput === ''
            ? roundMoney(Math.min(cap, Number(payout.purchases_deduction) || 0))
            : roundMoney(Math.min(cap, Math.max(0, Number(deductionInput) || 0)));
        const excess = roundMoney(Math.max(0, deduction + manualTotal - cashEntitlement));
        const oldManualTotal = manualPurchaseTotal(payoutManualItems(payout));
        const oldExcess = roundMoney(Math.max(0,
            (Number(payout.purchases_deduction) || 0) + oldManualTotal - cashEntitlement));
        const baseAmountOwed = roundMoney(Math.max(0, (Number(payout.amount_owed) || 0) - oldExcess));
        return {
            period, acct, cashEntitlement, debt, cap, deduction, manualItems, manualTotal, excess,
            amountOwed: roundMoney(baseAmountOwed + excess),
            cashPaid: roundMoney(Math.max(0, cashEntitlement - deduction - manualTotal)),
            balanceBefore, balanceAfter: roundMoney(balanceBefore - deduction)
        };
    }
    function payoutVoucherKey(payoutId, kind) { return 'emp-pay-' + String(payoutId) + '-' + kind; }
    function findPayoutTx(key) {
        const cols = transactionsColumns();
        if (!key || !cols.includes('raw_json')) return null;
        const rows = query(
            "SELECT * FROM transactions WHERE json_extract(raw_json, '$.employeePayoutKey') = ? LIMIT 1;", [key]);
        return rows.length ? rows[0] : null;
    }
    function allocatePayoutInvoiceId(kind, key) {
        let candidate = null;
        try {
            if (typeof window.getNextSequence === 'function') candidate = window.getNextSequence(kind);
            else if (typeof getNextSequence === 'function') candidate = getNextSequence(kind);
        } catch (e) { }
        const taken = (invoiceId) => query(
            'SELECT raw_json FROM transactions WHERE CAST(invoiceId AS TEXT) = ? AND type LIKE ? LIMIT 5;',
            [String(invoiceId), kind + '%']).some(r => {
                let k = null;
                try { k = r.raw_json ? JSON.parse(r.raw_json).employeePayoutKey : null; } catch (e) { }
                return k !== key;
            });
        if (candidate == null || String(candidate).trim() === '') {
            const rows = query('SELECT invoiceId FROM transactions WHERE type LIKE ?;', [kind + '%']);
            let max = 0;
            rows.forEach(r => {
                const m = String(r.invoiceId || '').match(/\d+/);
                if (m) max = Math.max(max, parseInt(m[0], 10) || 0);
            });
            candidate = max + 1;
        }
        candidate = String(candidate);
        let guard = 0;
        while (taken(candidate) && guard++ < 10000) {
            const m = candidate.match(/^(.*?)(\d+)$/);
            candidate = m ? m[1] + (parseInt(m[2], 10) + 1) : candidate + '-1';
        }
        try {
            if (typeof window.updateLastSavedSequence === 'function') window.updateLastSavedSequence(kind, candidate);
        } catch (e) { }
        return candidate;
    }
    function buildPayoutVoucherRow(emp, payout, kind, amount, invoiceId, existingTx) {
        const isCash = kind === 'cash';
        let existing = {};
        if (existingTx && existingTx.raw_json) {
            try { existing = JSON.parse(existingTx.raw_json) || {}; } catch (e) { existing = {}; }
        }
        const time = existing.timeISO || (existingTx && existingTx.time) ||
            (payout.pay_date === todayStr() ? nowTime() : '12:00');
        const dateObj = new Date(payout.pay_date + 'T' + time);
        const user = currentAppUser();
        const tInfo = (window.BayanNetworkHub && typeof window.BayanNetworkHub.getTerminalInfo === 'function')
            ? window.BayanNetworkHub.getTerminalInfo()
            : { terminal: existing.terminal || 'الجهاز الرئيسي 💻', terminalLetter: existing.terminalLetter || 'MASTER', terminalOrder: existing.terminalOrder || 0, terminalId: existing.terminalId || '' };
        const label = isCash ? 'صرف مرتب موظف' : 'خصم مشتريات من المرتب';
        return {
            id: 'EMP-PAY-' + (isCash ? 'CASH-' : 'REC-') + String(payout.id),
            date: isNaN(dateObj.getTime()) ? payout.pay_date : dateObj.toLocaleString('ar-EG'),
            dateISO: payout.pay_date,
            time, timeISO: time,
            type: isCash ? 'صرف 📤' : 'قبض 📥',
            isInvoiceHead: true,
            voucherCategory: label,
            // الكاش نقدية فعلاً من الدرج؛ خصم المشتريات تسوية حساب بمدفوع نقدي
            // صفر وطريقة آجل/حساب، فلا يدخل كاش الدرج في اليومية ولا الخزنة.
            method: isCash ? 'نقدية' : 'خصم من المرتب (آجل حساب)',
            invoiceId: String(invoiceId),
            product: label + ' — ' + emp.name + ' (' + (payout.period_label || (payout.period_from + ' إلى ' + payout.period_to)) + ')',
            notes: payout.note || '',
            qty: 1,
            price: amount,
            cost: 0, profit: 0,
            total: amount,
            paidAmount: isCash ? amount : 0,
            remaining: isCash ? 0 : amount,
            partner: isCash ? 'موظف: ' + emp.name : payout.account_name,
            partnerId: null,
            warehouse: (existingTx && existingTx.warehouse) || existing.warehouse ||
                ((user && user.warehouseName) ? String(user.warehouseName).trim() : 'المخزن الرئيسي'),
            terminal: tInfo.terminal,
            terminalLetter: tInfo.terminalLetter,
            terminalOrder: tInfo.terminalOrder,
            terminalId: tInfo.terminalId,
            user: actorName() || existing.user || '-',
            cashier: actorName() || (existingTx && existingTx.cashier) || '-',
            salesperson: '',
            status: '',
            source: 'employee_card',
            employeePayoutKey: payoutVoucherKey(payout.id, kind),
            employeePayoutId: payout.id,
            employeeId: emp.id,
            employeePayoutKind: kind
        };
    }
    // مزامنة سندي صرف واحد في قاعدة البيانات: مبلغ صفر = السند يتحذف،
    // ورقم السند يفضل محفوظاً في سجل الصرف لو رجع المبلغ أكبر من صفر بالتعديل.
    function syncPayoutVouchersDb(emp, payout) {
        const rows = [];
        const specs = [
            { kind: 'cash', seqKind: 'صرف', amount: roundMoney(payout.cash_paid),
              keyCol: 'cash_voucher_key', invCol: 'cash_voucher_invoice_id' },
            { kind: 'receipt', seqKind: 'قبض', amount: roundMoney(payout.purchases_deduction),
              keyCol: 'receipt_voucher_key', invCol: 'receipt_voucher_invoice_id' }
        ];
        specs.forEach(spec => {
            const key = payout[spec.keyCol] || payoutVoucherKey(payout.id, spec.kind);
            payout[spec.keyCol] = key;
            const existingTx = findPayoutTx(key);
            if (!(spec.amount > 0)) {
                if (existingTx) {
                    db().run('DELETE FROM transactions WHERE id = ?;', [existingTx.id]);
                    try { db().run('DELETE FROM transaction_items WHERE tx_id = ?;', [existingTx.id]); } catch (e) { }
                }
                rows.push({ key, row: null, partner: spec.kind === 'receipt' ? payout.account_name : null });
                return;
            }
            let invoiceId = payout[spec.invCol] ? String(payout[spec.invCol]) : null;
            if (!invoiceId && existingTx && existingTx.invoiceId) invoiceId = String(existingTx.invoiceId);
            if (!invoiceId) invoiceId = allocatePayoutInvoiceId(spec.seqKind, key);
            payout[spec.invCol] = invoiceId;
            const row = buildPayoutVoucherRow(emp, payout, spec.kind, spec.amount, invoiceId, existingTx);
            upsertVoucherTxDb(row);
            rows.push({ key, row, partner: row.partner });
        });
        db().run(
            'UPDATE employee_salary_payouts SET cash_voucher_key=?, cash_voucher_invoice_id=?, ' +
            'receipt_voucher_key=?, receipt_voucher_invoice_id=? WHERE id=?;',
            [payout.cash_voucher_key, payout.cash_voucher_invoice_id || null,
             payout.receipt_voucher_key, payout.receipt_voucher_invoice_id || null, payout.id]);
        return rows;
    }
    function applyPayoutVoucherRows(rows) {
        (rows || []).forEach(item => {
            if (item.row) applyVoucherToMemory(item.row);
            else removePayoutVoucherFromMemory(item.key, item.partner);
        });
    }
    function deletePayoutVouchersDb(payout) {
        ['cash', 'receipt'].forEach(kind => {
            const key = payout[kind === 'cash' ? 'cash_voucher_key' : 'receipt_voucher_key'] ||
                payoutVoucherKey(payout.id, kind);
            const cols = transactionsColumns();
            if (cols.includes('raw_json')) {
                db().run("DELETE FROM transactions WHERE json_extract(raw_json, '$.employeePayoutKey') = ?;", [key]);
            }
        });
    }
    function saveSalaryPayoutRecord(empId, periodInput, data) {
        if (!ensureTables()) throw new Error('قاعدة البيانات لسه بتجهز');
        const emp = getEmp(empId);
        if (!emp) throw new Error('الموظف مش موجود');
        const period = normalizePeriod(periodInput, emp);
        if (getSalaryPayout(empId, period)) {
            throw new Error('مرتب الفترة دي اتسجل صرفه قبل كده، عدّل تسجيل الصرف أو احذفه بدل ما تصرف تاني.');
        }
        const calc = salaryPayoutCalc(emp, period, data && data.deduction, data && data.manualItems);
        if (calc.deduction > 0 && (!calc.acct.linked || !calc.acct.exists)) {
            throw new Error('حساب المشتريات المرتبط مش موجود في قسم الحسابات.');
        }
        const payDate = (data && /^\d{4}-\d{2}-\d{2}$/.test(data.payDate || '')) ? data.payDate : todayStr();
        const now = new Date().toISOString();
        const rep = calc.pay.rep;
        let saved = null;
        const voucherRows = runAtomic(() => {
            db().run(
                'INSERT INTO employee_salary_payouts (employee_id,period_from,period_to,period_label,pay_date,' +
                'base_salary,absence_deduction,late_deduction,approved_total,commission,bonuses,advances,' +
                'paid_bonuses,total_due,amount_owed,present_days,absent_days,leave_days,late_minutes,worked_minutes,' +
                'purchases_deduction,manual_purchase_items,manual_purchase_total,cash_paid,account_name,account_balance_before,account_balance_after,note,created_by,created_at,updated_at) ' +
                'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?);',
                [empId, period.from, period.to, period.label, payDate,
                 roundMoney(rep.baseSalary), roundMoney(rep.absentDeduction), roundMoney(rep.lateDeduction),
                 roundMoney(rep.approvedTotal), roundMoney(calc.pay.sales.commission),
                 roundMoney(calc.pay.adj.bonuses), roundMoney(calc.pay.adj.advances), calc.paidBonuses,
                 roundMoney(calc.pay.totalDue), calc.amountOwed,
                 rep.presentDays, rep.absentDays, rep.leaveDays + rep.weeklyOffDays,
                 rep.lateTotal, rep.workedMinutes, calc.deduction, JSON.stringify(calc.manualItems), calc.manualTotal, calc.cashPaid,
                 calc.acct.linked ? calc.acct.name : null, calc.balanceBefore, calc.balanceAfter,
                 (data && data.note) || null, actorName() || null, now, now]);
            const idRows = query('SELECT last_insert_rowid() AS id;');
            saved = query('SELECT * FROM employee_salary_payouts WHERE id = ?;', [idRows[0].id])[0];
            return syncPayoutVouchersDb(emp, saved);
        });
        applyPayoutVoucherRows(voucherRows);
        markDirty();
        return query('SELECT * FROM employee_salary_payouts WHERE id = ?;', [saved.id])[0];
    }
    function updateSalaryPayoutRecord(empId, payoutId, data) {
        if (!ensureTables()) throw new Error('قاعدة البيانات لسه بتجهز');
        const emp = getEmp(empId);
        if (!emp) throw new Error('الموظف مش موجود');
        const payout = query('SELECT * FROM employee_salary_payouts WHERE id = ? AND employee_id = ?;',
            [payoutId, empId])[0];
        if (!payout) throw new Error('تسجيل الصرف مش موجود');
        const calc = salaryPayoutEditCalc(emp, payout, data && data.deduction, data && data.manualItems);
        if (calc.deduction > 0 && (!calc.acct.linked || !calc.acct.exists)) {
            throw new Error('حساب المشتريات المرتبط مش موجود في قسم الحسابات.');
        }
        const payDate = (data && /^\d{4}-\d{2}-\d{2}$/.test(data.payDate || '')) ? data.payDate : payout.pay_date;
        const now = new Date().toISOString();
        const voucherRows = runAtomic(() => {
            db().run(
                'UPDATE employee_salary_payouts SET pay_date=?, purchases_deduction=?, manual_purchase_items=?, ' +
                'manual_purchase_total=?, cash_paid=?, amount_owed=?, ' +
                'account_name=?, account_balance_before=?, account_balance_after=?, note=?, updated_at=? WHERE id=?;',
                [payDate, calc.deduction, JSON.stringify(calc.manualItems), calc.manualTotal,
                 calc.cashPaid, calc.amountOwed,
                 calc.acct.linked ? calc.acct.name : payout.account_name,
                 calc.balanceBefore, calc.balanceAfter,
                 data && data.note !== undefined ? (data.note || null) : payout.note, now, payoutId]);
            const fresh = query('SELECT * FROM employee_salary_payouts WHERE id = ?;', [payoutId])[0];
            return syncPayoutVouchersDb(emp, fresh);
        });
        applyPayoutVoucherRows(voucherRows);
        markDirty();
        return query('SELECT * FROM employee_salary_payouts WHERE id = ?;', [payoutId])[0];
    }
    function deleteSalaryPayoutRecord(empId, payoutId) {
        if (!ensureTables()) return false;
        const payout = query('SELECT * FROM employee_salary_payouts WHERE id = ? AND employee_id = ?;',
            [payoutId, empId])[0];
        if (!payout) return false;
        runAtomic(() => {
            deletePayoutVouchersDb(payout);
            db().run('DELETE FROM employee_salary_payouts WHERE id = ? AND employee_id = ?;', [payoutId, empId]);
        });
        removePayoutVoucherFromMemory(payout.cash_voucher_key || payoutVoucherKey(payout.id, 'cash'), null);
        removePayoutVoucherFromMemory(payout.receipt_voucher_key || payoutVoucherKey(payout.id, 'receipt'),
            payout.account_name);
        markDirty();
        return true;
    }
    // إصلاح سندي صرف ناقصين بعد استعادة، بنفس المفاتيح فلا يتكرروا.
    function reconcileSalaryPayoutVouchers(empId) {
        if (!ensureTables()) return 0;
        const rows = empId == null
            ? query('SELECT p.*, e.name AS emp_name FROM employee_salary_payouts p JOIN employees e ON e.id = p.employee_id;')
            : query('SELECT p.*, e.name AS emp_name FROM employee_salary_payouts p JOIN employees e ON e.id = p.employee_id WHERE p.employee_id = ?;', [empId]);
        if (!rows.length) return 0;
        const all = runAtomic(() => rows.flatMap(payout =>
            syncPayoutVouchersDb({ id: payout.employee_id, name: payout.emp_name }, payout)));
        applyPayoutVoucherRows(all);
        markDirty();
        return rows.length;
    }
    const DAY_NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

    // ---------- الواجهة ----------
    function injectStyles() {
        if (document.getElementById('empCardStyles')) return;
        const st = document.createElement('style');
        st.id = 'empCardStyles';
        st.textContent = `
        #employee-card-section{position:relative;width:100%;flex:1;background:#f1f5f9;display:none;overflow:visible;padding:0;box-sizing:border-box;font-family:inherit}
        #employee-card-section.open{display:block}
        .emp-wrap{max-width:none;width:100%;margin:0;background:#ffffff;color:#0f172a;border-radius:18px;padding:18px;box-shadow:0 20px 60px rgba(0,0,0,.35)}
        body.dark-mode .emp-wrap{background:#0f172a;color:#f1f5f9}
        .emp-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
        .emp-title{font-size:1.35rem;font-weight:950}
        .emp-add-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:14px;padding:12px 14px;border:1.5px solid #bae6fd;border-radius:14px;background:#f0f9ff}
        body.dark-mode .emp-add-bar{background:#082f49;border-color:#0369a1}
        .emp-add-bar-text{font-weight:950;font-size:1rem;line-height:1.5}
        .emp-add-bar .emp-btn{padding:11px 22px;font-size:1rem;white-space:nowrap}
        .emp-search-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px;padding:10px 14px;border:1.5px solid #e2e8f0;border-radius:14px;background:#f8fafc}
        body.dark-mode .emp-search-bar{background:#111c30;border-color:#334155}
        .emp-search-bar label{font-weight:950;white-space:nowrap}
        .emp-search-bar input{flex:1 1 200px;min-width:0;height:48px;padding:10px 12px;border:1.5px solid #cbd5e1;border-radius:10px;font-family:inherit;font-size:1rem;background:#fff;color:#0f172a;box-sizing:border-box}
        body.dark-mode .emp-search-bar input{background:#0f172a;color:#f1f5f9;border-color:#475569}
        .emp-search-bar input:focus-visible{outline:3px solid #38bdf8;outline-offset:2px}
        .emp-search-count{font-weight:900;font-size:.88rem;opacity:.85;white-space:nowrap}
        .emp-history-row{cursor:pointer}
        .emp-history-row:hover td{background:#f0f9ff}
        body.dark-mode .emp-history-row:hover td{background:#082f49}
        .emp-history-current td{background:#f0fdf4;font-weight:900}
        body.dark-mode .emp-history-current td{background:#052e16}
        @media (max-width:560px){.emp-add-bar{align-items:stretch}.emp-add-bar-text{width:100%;text-align:center}.emp-add-bar .emp-btn{width:100%}}
        .emp-btn{border:none;border-radius:10px;padding:9px 16px;font-family:inherit;font-weight:900;cursor:pointer;font-size:.92rem}
        .emp-btn-primary{background:#0284c7;color:#fff}
        .emp-btn-ghost{background:#e2e8f0;color:#0f172a}
        body.dark-mode .emp-btn-ghost{background:#1e293b;color:#f1f5f9}
        .emp-btn-danger{background:#fee2e2;color:#b91c1c}
        body.dark-mode .emp-btn-danger{background:#450a0a;color:#fca5a5}
        .emp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;margin-top:14px}
        .emp-card{border:1.5px solid #e2e8f0;border-radius:14px;padding:14px;background:#f8fafc}
        body.dark-mode .emp-card{background:#1e293b;border-color:#334155}
        .emp-card.off{opacity:.55}
        .emp-name{font-size:1.1rem;font-weight:950;margin-bottom:6px}
        .emp-person{display:flex;align-items:center;gap:11px;margin-bottom:8px;min-width:0}
        .emp-person .emp-name{margin:0;overflow-wrap:anywhere}
        .emp-avatar{width:54px;height:54px;flex:0 0 54px;border-radius:50%;object-fit:cover;border:2.5px solid #38bdf8;background:#e0f2fe}
        .emp-avatar-fallback{display:inline-flex;align-items:center;justify-content:center;color:#0369a1;font-size:1.45rem;font-weight:950}
        body.dark-mode .emp-avatar{background:#082f49}
        body.dark-mode .emp-avatar-fallback{color:#7dd3fc}
        .emp-avatar-lg{width:76px;height:76px;flex-basis:76px;font-size:2rem}
        .emp-photo-field{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
        .emp-photo-field .emp-avatar{width:76px;height:76px;flex-basis:76px}
        .emp-photo-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
        .emp-photo-note{font-size:.82rem;font-weight:800;opacity:.78;line-height:1.6}
        .emp-row{display:flex;justify-content:space-between;gap:8px;font-size:.92rem;padding:3px 0}
        .emp-row b{font-weight:900}
        .emp-actions{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
        .emp-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-top:14px;border:1.5px dashed #38bdf8;border-radius:14px;padding:14px}
        .emp-form label{display:flex;flex-direction:column;gap:5px;font-weight:900;font-size:.9rem}
        .emp-form input,.emp-form select{padding:10px;border-radius:10px;border:1.5px solid #cbd5e1;font-family:inherit;font-size:1rem;background:#fff;color:#0f172a}
        body.dark-mode .emp-form input,body.dark-mode .emp-form select{background:#0f172a;color:#f1f5f9;border-color:#475569}
        .emp-check{flex-direction:row !important;align-items:center;gap:8px}
        .emp-check input{width:22px;height:22px;accent-color:#0284c7}
        .emp-empty{text-align:center;padding:28px;font-weight:900;opacity:.75}
        .emp-detail{margin-top:14px;border:1.5px solid #38bdf8;border-radius:14px;padding:16px}
        .emp-btn-in{background:#16a34a;color:#fff}
        .emp-btn-out{background:#d97706;color:#fff}
        #empAttendancePromptOverlay,#empLogoutAttendanceOverlay,#empBulkHelpOverlay,#empDeleteConfirmOverlay{position:fixed;inset:0;z-index:200000;background:rgba(2,20,14,.62);display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;font-family:inherit}
        .emp-attendance-card{background:#ffffff;color:#0f172a;border-radius:20px;max-width:430px;width:100%;padding:26px 24px;box-shadow:0 24px 60px rgba(0,0,0,.4);text-align:center;direction:rtl;box-sizing:border-box}
        body.dark-mode .emp-attendance-card{background:#0f172a;color:#f1f5f9;border:1.5px solid #334155}
        .emp-attendance-icon{font-size:2.3rem;line-height:1.2}
        .emp-attendance-title{margin:8px 0;font-size:1.25rem;font-weight:950;color:#045c40}
        body.dark-mode .emp-attendance-title{color:#6ee7b7}
        .emp-attendance-text{margin:0 0 18px;color:#334155;font-weight:800;line-height:1.85;font-size:1rem;overflow-wrap:anywhere}
        body.dark-mode .emp-attendance-text{color:#cbd5e1}
        .emp-attendance-actions{display:flex;gap:10px;flex-wrap:wrap}
        .emp-attendance-actions .emp-btn{flex:1 1 150px;min-height:52px;font-size:1rem;border-radius:12px}
        @media (max-width:560px){.emp-attendance-card{padding:22px 18px}.emp-attendance-actions{flex-direction:column}.emp-attendance-actions .emp-btn{width:100%;flex:none}}
        /* نافذة خروج الحضور: واسعة ومضغوطة أفقياً عشان ما تتقصش من فوق على التابلت */
        #empLogoutAttendanceOverlay{padding:12px;overflow-y:auto}
        .emp-logout-card{max-width:min(880px,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow-y:auto;padding:16px 20px;text-align:right}
        .emp-logout-head{display:flex;align-items:center;gap:10px}
        .emp-logout-head .emp-attendance-icon{font-size:1.6rem;line-height:1}
        .emp-logout-head .emp-attendance-title{margin:0;font-size:1.15rem}
        .emp-logout-body{display:grid;grid-template-columns:1.05fr .95fr;gap:14px;align-items:start;margin-top:10px}
        .emp-logout-main .emp-attendance-text{margin:0 0 10px;line-height:1.55;font-size:.96rem}
        .emp-logout-pass{display:block;font-weight:900}
        .emp-logout-pass input{display:block;width:100%;box-sizing:border-box;margin-top:6px;padding:11px;border:1.5px solid #cbd5e1;border-radius:10px;font-family:inherit;font-size:1rem;background:#fff;color:#0f172a}
        body.dark-mode .emp-logout-pass input{background:#020617;color:#f1f5f9;border-color:#475569}
        .emp-logout-actions{flex-direction:column;flex-wrap:nowrap}
        .emp-logout-actions .emp-btn{width:100%;flex:none;min-height:48px;padding:9px 12px;line-height:1.35}
        @media (max-width:639px){
            #empLogoutAttendanceOverlay{padding:8px}
            .emp-logout-card{max-width:calc(100vw - 16px);max-height:calc(100dvh - 16px);padding:14px}
            .emp-logout-body{grid-template-columns:1fr;gap:10px}
            .emp-logout-actions .emp-btn{min-height:46px}
        }
        .emp-table{width:100%;border-collapse:collapse;font-size:.88rem;margin-top:10px}
        .emp-table th,.emp-table td{border:1px solid #cbd5e1;padding:6px;text-align:center}
        body.dark-mode .emp-table th,body.dark-mode .emp-table td{border-color:#475569}
        .emp-table th{background:#e0f2fe}
        body.dark-mode .emp-table th{background:#1e3a5f}
        .emp-absent{color:#b91c1c;font-weight:900}
        body.dark-mode .emp-absent{color:#fca5a5}
        .emp-report-tools{display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-top:12px}
        .emp-report-tools label{display:flex;flex-direction:column;gap:5px;font-weight:900;font-size:.9rem}
        .emp-report-tools input,.emp-report-tools select{padding:9px;border-radius:10px;border:1.5px solid #cbd5e1;font-family:inherit;background:#fff;color:#0f172a}
        body.dark-mode .emp-report-tools input,body.dark-mode .emp-report-tools select{background:#0f172a;color:#f1f5f9;border-color:#475569}
        .emp-totals{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-top:12px}
        .emp-total{border:1.5px solid #bae6fd;border-radius:12px;padding:10px;text-align:center;background:#f0f9ff}
        body.dark-mode .emp-total{background:#082f49;border-color:#0369a1}
        .emp-total .v{font-size:1.25rem;font-weight:950}
        .emp-total .k{font-size:.85rem;font-weight:900;opacity:.85}
        .emp-total.approved{border-color:#16a34a;background:#f0fdf4}
        body.dark-mode .emp-total.approved{background:#052e16}
        .emp-paymode{display:flex;gap:14px;flex-wrap:wrap}
        .emp-paymode label{flex-direction:row !important;align-items:center;gap:7px;cursor:pointer}
        .emp-paymode input{width:22px;height:22px;accent-color:#0284c7}
        /* كارت الموظف: أقسام واضحة وكلام قليل ومساحات مريحة */
        .emp-wrap{max-width:none}
        .emp-card{border-radius:16px;padding:16px}
        .emp-chip{display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:4px 11px;font-size:.82rem;font-weight:950;line-height:1.5;white-space:nowrap}
        .emp-chip-inside{background:#dcfce7;color:#166534}
        .emp-chip-finished{background:#e0f2fe;color:#075985}
        .emp-chip-leave{background:#fef9c3;color:#854d0e}
        .emp-chip-absent{background:#fee2e2;color:#991b1b}
        .emp-chip-notin,.emp-chip-openold{background:#e2e8f0;color:#334155}
        body.dark-mode .emp-chip-inside{background:#052e16;color:#86efac}
        body.dark-mode .emp-chip-finished{background:#082f49;color:#7dd3fc}
        body.dark-mode .emp-chip-leave{background:#422006;color:#fde68a}
        body.dark-mode .emp-chip-absent{background:#450a0a;color:#fca5a5}
        body.dark-mode .emp-chip-notin,body.dark-mode .emp-chip-openold{background:#1e293b;color:#cbd5e1}
        .emp-meta{font-size:.9rem;font-weight:800;line-height:1.9;opacity:.88;overflow-wrap:anywhere}
        .emp-section{margin-top:16px;border:1.5px solid #e2e8f0;border-radius:16px;padding:16px;background:#f8fafc}
        body.dark-mode .emp-section{background:#111c30;border-color:#334155}
        .emp-section-title{font-size:1.02rem;font-weight:950;margin-bottom:10px}
        .emp-section-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}
        .emp-section-head .emp-section-title{margin:0}
        .emp-status-pills{display:flex;gap:8px;flex-wrap:wrap}
        .emp-status-pills label{flex:1 1 100px;display:flex;align-items:center;justify-content:center;gap:7px;min-height:48px;padding:9px 12px;border:1.5px solid #cbd5e1;border-radius:12px;background:#fff;font-weight:950;cursor:pointer}
        body.dark-mode .emp-status-pills label{background:#0f172a;border-color:#475569}
        .emp-status-pills input{width:20px;height:20px;accent-color:#0284c7}
        .emp-status-pills label:has(input:checked){border-color:#0284c7;background:#e0f2fe;color:#075985}
        body.dark-mode .emp-status-pills label:has(input:checked){background:#082f49;color:#7dd3fc}
        .emp-att-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-top:12px}
        .emp-att-grid label{display:flex;flex-direction:column;gap:5px;font-weight:900;font-size:.9rem}
        .emp-att-grid input,.emp-att-grid select{padding:11px;border-radius:10px;border:1.5px solid #cbd5e1;font-family:inherit;font-size:1rem;background:#fff;color:#0f172a;min-height:48px;box-sizing:border-box}
        body.dark-mode .emp-att-grid input,body.dark-mode .emp-att-grid select{background:#0f172a;color:#f1f5f9;border-color:#475569}
        .emp-att-grid input:disabled{opacity:.45}
        .emp-form-section{grid-column:1/-1;font-weight:950;font-size:1rem;margin-top:6px;padding-top:10px;border-top:1.5px solid #e2e8f0}
        body.dark-mode .emp-form-section{border-color:#334155}
        .emp-hint{font-size:.82rem;font-weight:700;opacity:.78;line-height:1.6}
        .emp-table-wrap{overflow:auto;border-radius:12px}
        .emp-table-wrap .emp-table{margin-top:0;min-width:560px}
        .emp-btn{min-height:44px}
        .emp-btn:focus-visible,.emp-form input:focus-visible,.emp-form select:focus-visible,.emp-att-grid input:focus-visible,.emp-att-grid select:focus-visible{outline:3px solid #38bdf8;outline-offset:2px}
        @media (max-width:640px){
            #employee-card-section{padding:8px}
            .emp-wrap{padding:12px;border-radius:14px}
            .emp-grid{grid-template-columns:1fr}
            .emp-actions .emp-btn{flex:1 1 42%}
            .emp-section{padding:13px}
            .emp-totals{grid-template-columns:repeat(auto-fit,minmax(132px,1fr))}
            .emp-report-tools label{flex:1 1 42%}
            .emp-report-tools .emp-btn{flex:1 1 42%}
        }
        /* ===== إعادة تصميم موحدة لكارت الموظف كله: مربعات منتظمة وكلام قليل ===== */
        #employee-card-section *{box-sizing:border-box}
        .emp-wrap{padding:16px}
        .emp-title{font-size:1.25rem}
        #empManagerTools input,#empManagerTools select,#empManagerTools .emp-btn{height:48px;box-sizing:border-box}
        .emp-add-bar{padding:10px 14px}
        .emp-grid{grid-template-columns:repeat(auto-fill,minmax(280px,1fr));align-items:stretch}
        .emp-card{display:flex;flex-direction:column}
        .emp-card .emp-actions{margin-top:auto;padding-top:12px}
        .emp-card .emp-actions .emp-btn{flex:1 1 42%}
        .emp-row{align-items:center;border-bottom:1px dashed #e2e8f0}
        body.dark-mode .emp-row{border-color:#334155}
        .emp-row:last-of-type{border-bottom:0}
        .emp-detail{padding:14px;border-color:#bae6fd}
        body.dark-mode .emp-detail{border-color:#0369a1}
        .emp-section{padding:14px;margin-top:12px}
        .emp-section-title{display:flex;align-items:center;gap:8px;font-size:1rem}
        .emp-section-title::before{content:'';width:4px;height:20px;border-radius:99px;background:#0284c7;flex:0 0 4px}
        .emp-meta{line-height:1.7;font-size:.88rem}
        /* الفورم: أقسام بشبكة واحدة، عنوان فوق ومربع ثابت الارتفاع وتلميح تحت */
        .emp-form{display:block;border-style:solid;border-color:#bae6fd;background:#f8fafc;padding:14px}
        body.dark-mode .emp-form{background:#111c30;border-color:#0369a1}
        .emp-form-group{padding:2px 0 12px}
        .emp-form-group+.emp-form-group{border-top:1.5px solid #e2e8f0;padding-top:12px}
        body.dark-mode .emp-form-group+.emp-form-group{border-color:#334155}
        .emp-form-section{margin:0 0 10px;padding:0;border:0;font-size:.98rem;display:flex;align-items:center;gap:8px}
        .emp-form-section::before{content:'';width:4px;height:19px;border-radius:99px;background:#0284c7;flex:0 0 4px}
        .emp-fields{display:grid;gap:12px;align-items:start}
        .emp-fields-2{grid-template-columns:repeat(2,minmax(0,1fr))}
        .emp-fields-3{grid-template-columns:repeat(3,minmax(0,1fr))}
        .emp-fields-4{grid-template-columns:repeat(4,minmax(0,1fr))}
        .emp-field{display:flex;flex-direction:column;gap:6px;min-width:0;font-weight:900;font-size:.9rem}
        .emp-field-title{display:block;line-height:1.45;min-height:1.45em;overflow-wrap:anywhere}
        .emp-form input,.emp-form select{width:100%;height:48px;padding:10px 12px;box-sizing:border-box}
        .emp-form .emp-hint{display:block;min-height:1.5em;line-height:1.5;font-size:.8rem}
        .emp-paymode{display:grid;grid-template-columns:1fr 1fr;gap:8px;height:48px}
        .emp-paymode label{display:flex;align-items:center;justify-content:center;gap:7px;height:48px;padding:0 10px;border:1.5px solid #cbd5e1;border-radius:10px;background:#fff;cursor:pointer;font-weight:950}
        body.dark-mode .emp-paymode label{background:#0f172a;border-color:#475569}
        .emp-paymode label:has(input:checked){border-color:#0284c7;background:#e0f2fe;color:#075985}
        body.dark-mode .emp-paymode label:has(input:checked){background:#082f49;color:#7dd3fc}
        .emp-paymode input{width:20px;height:20px;flex:0 0 20px}
        .emp-photo-field{height:48px;flex-wrap:nowrap;gap:10px}
        .emp-photo-field .emp-avatar{width:44px;height:44px;flex:0 0 44px;font-size:1.2rem}
        .emp-photo-actions{flex-wrap:nowrap}
        .emp-photo-actions .emp-btn{min-height:44px;display:inline-flex;align-items:center;white-space:nowrap}
        .emp-check-box{display:flex;align-items:center;gap:9px;height:48px;padding:0 12px;border:1.5px solid #cbd5e1;border-radius:10px;background:#fff;cursor:pointer;font-weight:950}
        body.dark-mode .emp-check-box{background:#0f172a;border-color:#475569}
        .emp-check-box input{width:22px;height:22px;flex:0 0 22px;accent-color:#0284c7}
        .emp-check-box .emp-check-txt{flex:1}
        .emp-help-btn{flex:0 0 30px;width:30px;height:30px;border-radius:50%;border:1.5px solid #0284c7;background:#e0f2fe;color:#075985;font-weight:950;font-size:1rem;line-height:1;cursor:pointer;font-family:inherit;padding:0}
        body.dark-mode .emp-help-btn{background:#082f49;color:#7dd3fc;border-color:#38bdf8}
        .emp-form-actions{display:flex;gap:8px;justify-content:flex-start;padding-top:12px;border-top:1.5px solid #e2e8f0}
        body.dark-mode .emp-form-actions{border-color:#334155}
        .emp-form-actions .emp-btn{min-width:130px}
        /* فورم السلفة وصرف المرتب بنفس الشبكة */
        .emp-section .emp-form{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;align-items:start;margin-top:12px}
        .emp-section .emp-form label{display:flex;flex-direction:column;gap:6px;min-width:0}
        .emp-section .emp-form .emp-hint{display:flex;align-items:center;min-height:48px;margin-top:1.45em}
        /* أرقام الأقسام: كروت متساوية */
        .emp-totals{grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
        .emp-total{min-height:78px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:10px 8px}
        .emp-total .v{font-size:1.18rem;line-height:1.35;overflow-wrap:anywhere}
        .emp-total .k{line-height:1.5}
        /* بنود الشراء مربع مستقل بسهم فتح وقفل، منفصل عن مربع صرف المرتب */
        .emp-manual-toggle{display:flex;align-items:center;gap:10px;width:100%;padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer;text-align:right}
        .emp-manual-title{font-weight:950;font-size:1.02rem}
        .emp-manual-header-total{margin-inline-start:auto;font-weight:950;color:#b45309;background:#fef3c7;border:1.5px solid #fcd34d;border-radius:99px;padding:3px 12px;white-space:nowrap}
        body.dark-mode .emp-manual-header-total{background:#451a03;border-color:#b45309;color:#fcd34d}
        .emp-manual-arrow{flex:0 0 auto;font-size:1.05rem;transition:transform .25s ease}
        .emp-manual-section.open .emp-manual-arrow{transform:rotate(180deg)}
        .emp-manual-body{max-height:0;overflow:hidden;opacity:0;transition:max-height .3s ease,opacity .25s ease,margin .3s ease}
        .emp-manual-section.open .emp-manual-body{max-height:1200px;opacity:1;margin-top:12px}
        .emp-manual-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}
        .emp-manual-row{display:grid;grid-template-columns:minmax(110px,1fr) minmax(140px,2fr) minmax(140px,1fr) auto;gap:10px;align-items:end;margin-bottom:10px}
        .emp-manual-row label{display:flex;flex-direction:column;gap:6px;font-weight:900;font-size:.9rem;min-width:0}
        .emp-manual-row input{width:100%;height:48px;padding:10px 12px;box-sizing:border-box}
        .emp-manual-row .emp-btn{height:48px}
        .emp-manual-actions{display:flex;gap:8px;align-items:end}
        .emp-manual-row input[readonly]{opacity:.75;background:#f1f5f9}
        body.dark-mode .emp-manual-row input[readonly]{background:#0f172a}
        .emp-manual-saved{color:#15803d;font-weight:950}
        body.dark-mode .emp-manual-saved{color:#4ade80}
        @media(max-width:640px){.emp-manual-row{grid-template-columns:1fr 1fr}.emp-manual-actions{grid-column:1/-1}.emp-manual-actions .emp-btn{flex:1}}
        /* أقسام زيادة مقفولة بسهم: وش الكارت بسيط واللي يحتاج قسم يفتحه */
        .emp-fold-toggle{display:flex;align-items:center;gap:10px;width:100%;padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer;text-align:right}
        .emp-fold-title{font-weight:950;font-size:1rem;display:flex;align-items:center;gap:8px}
        .emp-fold-title::before{content:'';width:4px;height:20px;border-radius:99px;background:#0284c7;flex:0 0 4px}
        .emp-fold-arrow{margin-inline-start:auto;flex:0 0 auto;font-size:1.05rem;transition:transform .25s ease}
        .emp-fold-section.open .emp-fold-arrow{transform:rotate(180deg)}
        .emp-fold-body{display:none}
        .emp-fold-section.open .emp-fold-body{display:block;margin-top:12px}
        .emp-schedule-line{font-weight:950;background:#e0f2fe;color:#075985;border:1.5px solid #bae6fd;border-radius:12px;padding:9px 12px;margin-bottom:10px;line-height:1.7}
        body.dark-mode .emp-schedule-line{background:#082f49;color:#7dd3fc;border-color:#0369a1}
        .emp-saved-banner{font-weight:950;background:#dcfce7;color:#166534;border:1.5px solid #86efac;border-radius:12px;padding:10px 12px;margin-bottom:10px}
        body.dark-mode .emp-saved-banner{background:#052e16;color:#86efac;border-color:#166534}
        .emp-days-table .emp-col-periods{max-width:150px;font-size:.82rem}
        .emp-table tr.emp-days-total th{background:#fef3c7}
        body.dark-mode .emp-table tr.emp-days-total th{background:#451a03}
        .emp-table tr.emp-salary-remaining th{background:#dcfce7;color:#14532d;font-size:1.05rem}
        body.dark-mode .emp-table tr.emp-salary-remaining th{background:#052e16;color:#86efac}
        .emp-table tr.emp-day-present td{background:#ffffff;color:#0f172a}
        .emp-table tr.emp-day-absent td{background:#166534;color:#ffffff;font-weight:800}
        .emp-table tr.emp-day-leave td{background:#6b21a8;color:#ffffff;font-weight:800}
        .emp-table tr.emp-day-saved td{font-weight:950;box-shadow:inset 0 0 0 3px #f59e0b}
        .emp-days-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}
        /* أدوات الفترة والحضور */
        .emp-report-tools{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;align-items:end}
        .emp-report-tools label{min-width:0}
        .emp-report-tools input,.emp-report-tools select{width:100%;height:48px;box-sizing:border-box}
        .emp-report-tools .emp-btn{height:48px;width:100%}
        .emp-att-grid{grid-template-columns:repeat(4,minmax(0,1fr))}
        .emp-att-grid input,.emp-att-grid select{width:100%}
        .emp-att-grid .emp-check-box{align-self:end;min-height:48px;box-sizing:border-box}
        .emp-table th,.emp-table td{padding:8px 6px;line-height:1.55;overflow-wrap:anywhere}
        .emp-table td .emp-btn{min-height:38px;padding:6px 12px;margin:2px}
        @media (max-width:900px){
            .emp-fields-4,.emp-section .emp-form{grid-template-columns:repeat(2,minmax(0,1fr))}
            .emp-fields-3{grid-template-columns:repeat(2,minmax(0,1fr))}
            .emp-totals{grid-template-columns:repeat(3,minmax(0,1fr))}
            .emp-report-tools,.emp-att-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
        }
        @media (max-width:560px){
            .emp-fields-2,.emp-fields-3,.emp-fields-4,.emp-section .emp-form{grid-template-columns:1fr}
            .emp-totals{grid-template-columns:repeat(2,minmax(0,1fr))}
            .emp-report-tools,.emp-att-grid{grid-template-columns:1fr 1fr}
            .emp-form-actions .emp-btn{flex:1}
            .emp-photo-actions .emp-btn{padding:9px 12px}
            #empManagerTools{width:100%}
            #empManagerTools label{flex:1 1 42%}
            #empManagerTools .emp-btn{flex:1 1 42%}
        }
        /* ===== قسم كامل ملء الشاشة زي باقي أقسام البرنامج ===== */
        #employee-card-section{position:relative;inset:auto;z-index:auto;padding:0;background:#f1f5f9;overflow:visible;width:100%;flex:1}
        body.dark-mode #employee-card-section{background:#020617}
        #employee-card-section .emp-wrap{max-width:none;width:100%;min-height:100%;margin:0;border-radius:0;box-shadow:none;padding:0 22px 26px;background:#f1f5f9}
        body.dark-mode #employee-card-section .emp-wrap{background:#020617}
        .emp-head{position:relative;margin:0 -22px;padding:7px 22px;background:#ffffff;border-bottom:1.5px solid #e2e8f0;box-shadow:0 2px 12px rgba(15,23,42,.06);flex-wrap:nowrap;gap:12px}
        body.dark-mode .emp-head{background:#0f172a;border-color:#334155}
        .emp-title{display:flex;align-items:center;gap:8px;font-size:1.15rem;white-space:nowrap;flex:0 0 auto}
        .emp-title-icon{display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:10px;background:#ffffff;flex:0 0 38px;overflow:hidden}
        .emp-title-icon img{width:100%;height:100%;object-fit:contain}
        #empManagerTools{display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:flex-end;flex:1 1 auto;min-width:0}
        #empManagerTools .emp-tool{display:inline-flex;align-items:center;gap:5px;font-weight:900;font-size:.8rem;white-space:nowrap}
        #empManagerTools input,#empManagerTools select,#empManagerTools .emp-btn{height:38px;box-sizing:border-box}
        #empManagerTools select{width:128px;padding:4px 8px;border-radius:9px;border:1.5px solid #cbd5e1;font-family:inherit;font-size:.85rem}
        #empManagerTools input[type="date"]{width:138px;padding:4px 6px;border-radius:9px;border:1.5px solid #cbd5e1;font-family:inherit;font-size:.85rem}
        body.dark-mode #empManagerTools select,body.dark-mode #empManagerTools input[type="date"]{background:#1e293b;color:#f1f5f9;border-color:#475569}
        #empManagerTools .emp-cols{display:inline-flex;align-items:center;gap:9px;padding:5px 10px;border:1.5px solid #e2e8f0;border-radius:9px;font-weight:900;font-size:.8rem;white-space:nowrap}
        body.dark-mode #empManagerTools .emp-cols{border-color:#334155}
        #empManagerTools .emp-cols label{display:inline-flex;gap:4px;align-items:center;font-weight:800;cursor:pointer}
        #empManagerTools .emp-cols input[type="checkbox"]{width:16px;height:16px;margin:0;accent-color:#0284c7;cursor:pointer}
        #empManagerTools .emp-btn{padding:6px 13px;font-size:.85rem;white-space:nowrap}
        .emp-back-btn{background:linear-gradient(135deg,#f97316,#ea580c);color:#fff;min-width:0}
        body.dark-mode .emp-back-btn{background:linear-gradient(135deg,#f97316,#ea580c);color:#fff}
        .emp-cols-box{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-top:8px;padding:8px 14px;border:1.5px solid #e2e8f0;border-radius:14px;background:#ffffff;font-weight:900;font-size:.88rem}
        body.dark-mode .emp-cols-box{background:#0f172a;border-color:#334155}
        .emp-cols-box label{display:inline-flex;gap:5px;align-items:center;font-weight:800;cursor:pointer;white-space:nowrap}
        .emp-cols-box input[type="checkbox"]{width:17px;height:17px;margin:0;accent-color:#0284c7;cursor:pointer}
        .emp-add-bar{margin-top:8px;padding:6px 12px}
        .emp-add-bar .emp-btn{padding:7px 18px;font-size:.92rem}
        .emp-search-bar{margin-top:8px;padding:6px 12px}
        .emp-search-bar input{height:40px}
        .emp-detail{margin-top:10px;padding:12px}
        .emp-totals{gap:8px;margin-top:9px}
        .emp-total{min-height:62px;padding:7px 6px}
        .emp-fold-section.open .emp-fold-body{margin-top:8px}
        .emp-grid{grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px;margin-top:10px}
        .emp-card{background:#ffffff;box-shadow:0 2px 10px rgba(15,23,42,.05)}
        body.dark-mode .emp-card{background:#0f172a}
        .emp-detail{background:#ffffff;box-shadow:0 2px 10px rgba(15,23,42,.05)}
        body.dark-mode .emp-detail{background:#0f172a}
        .emp-totals{grid-template-columns:repeat(auto-fit,minmax(175px,1fr))}
        .emp-table-wrap .emp-table{min-width:760px}
        .emp-table{font-size:.95rem}
        @media (min-width:1200px){
            .emp-fields-4{grid-template-columns:repeat(4,minmax(0,1fr))}
            .emp-report-tools,.emp-att-grid{grid-template-columns:repeat(4,minmax(0,1fr))}
        }
        @media (max-width:640px){
            #employee-card-section{padding:0}
            #employee-card-section .emp-wrap{padding:0 10px 18px;border-radius:0}
            .emp-head{margin:0 -10px;padding:7px 10px;flex-wrap:wrap}
            .emp-title{font-size:1.05rem}
            #empManagerTools{justify-content:flex-start}
            .emp-grid{grid-template-columns:1fr}
            .emp-table-wrap .emp-table{min-width:640px}
        }
        `;
        document.head.appendChild(st);
    }

    function ensureOverlay() {
        injectStyles();
        let ov = document.getElementById('employee-card-section') || document.getElementById('employee-card-section');
        if (ov) return ov;
        ov = document.createElement('div');
        ov.id = 'employee-card-section';
        ov.className = 'section-view hidden';
        ov.setAttribute('data-emp-card-section', '1');
        ov.innerHTML = `<div class="emp-wrap" dir="rtl">
            <div class="emp-head">
                <div class="emp-title"><span class="emp-title-icon" aria-hidden="true"><img src="data:image/webp;base64,UklGRqgLAABXRUJQVlA4IJwLAACwOACdASrAAJ0APmEqkUUkIqISuZ+AQAYEpu+rYf91ikWL/D57gHaZyv7K/Y+eZf29nGA7H88P/F9Znip9OzzPfsZ6rHSAf3rqiPRJ6ar9qcJc/uXbL/Zeko9U+1nMgZJflf7R+5fsN/hPtA9PdrD/Lf0v9tOHjAB+Ufzv/P/cj6VP+J6JaYD576l3+O9CH/e/yfoM+nP/N/lfgQ/mn9Z/6HYl9DL9mVAS+AHUG+smA+ci75n9aM8+AL7eOs8QGRTFw/Vk620VHeQfANXpiNFw04eVICnld/r3VjFESLMe+uCB4c3NIS9GV+1LojvAaHxI1xTO97eq8RYfGQ+g15Vwr+2ojY8DpDvmWNIn1s9gQ/KpsU5skXpUSdaLjrxi+aVoLWHGNJp1GaMdLBF+8Agwg1CHCM+1DRtT2nxVq+chXyqMTZZP7+9WRuia3C9hzCC6HLJ5tky+Phw5lVeRPbZxat+eHVK+bEzzMaakXCjQKdsu3xoVE+5tV/DHq1iOSA0gQ7S4KIhYPiYrEqWHXn7dFjpWk7BsfBnPWUlkZWwfYnDiJY+4IX4eVvAAQMBKuQxLiOmtwEwY4ZqcZAKQa+S+Juvkj+pz6sCC19IEZAAA/v050AD78as5ExCy69vccnGsCVa/9YECx1PzjGpnoBDvr5Cc8+0TgzeIZjH+nvt7rtTKT/Z65ryIwOMOPpLS5JDSZHfV5DMeFSE3/CFpG+LlnxnLzlShHl687L6gggZ10Z/OfHONf6/toNqj9yAT566JHevsCANvFJf5DlPgD1///IqkJ8oZ6iAp1x2yLdqhDiUz03aynl9nX9UM6HYBLQp3KwyB1uzRyj3c4pMYA1kj4M/uyAa2jWr45u2UbYWKKFTyB/ncn2xydiTP263cUN4ciXZlufcnghby59ycM9NoI0NVPqGyrGqi3hQz8wKpSpqmm0N41cXiQRC3a+eU55QajDAWQUoD/JX8LYYLL0r08nYab1GcbcNeNmtqLfArdBgOiq+GnxBiT3YDCZ4gQ/P1CNm+Ndi4+qPKQGThUiYhVWkYQ72KQmB5KnWRq7ZpY4GhVMr2GPJsbOkpLa04RNsJdioo7JrBVF3PAZesUENz97FG6r+aLNATvaBKtFXhifLyHdUTLVNTiDHmK5hKWE8kC9GjFC74nwcP0S0+ZkpWh54jrlR0TQvS0Sq4lrRyxVkVP4s1936ISgEXnbzXoBl1oOG4C3ZOVBgyj37p/RI60sKaBohkbmz9IJdVcT6m/mLPgS3vzfHh9ZLaG5jIzv/+ovEBeT1S0Z/zBckCDY8joUWm0rt+ZadAQ/mLYTOWm6a5yNAast2JsejAu6098zCL4GQOMEdi16HvIkH0Ye6Y0seg0qosdIPo1qzl8XU6kbWWH7WcwFb6AoKD9I2TeFxQgyNWnBN+CgdjQMvtmE/uIDzrObo04aCPAUeocRuPrVLHUPZYOwEY4BwZsdko2ViBHj6OaOfYLxQ29AcnyuVcIJxJQBuENXjfgKjnB5NaQvPoO8/7vGWqHiqNDylv5y70c4RW69iDqc+Qb0yhZnp5NhaPgh73CltDtFovAql+DcVDftJGyphLpNnIGen/YTjOV0YV4xBs7om0dwJ5hE1PQTy/3i6grRjF8f00dlpgk/2iFQ4JUpklVdZtz0K8K7/NE5IOKDCkUCNsQrZXP5N5G+LT19yGc3M/Nl6RoYV6ZZ8YMqFPOQAZPCNHkSGxf7pZHjAIZilPRbEYw9yPWdrOPr2Mssb3hKGamaXZeZkH3tP43nhI135FKtMycc9Hz5ISB4rFtgAKqr/CAXUVlInKbnjOG4Q4hav1VsBaFmRkGybng8qZOqcDHwCQWUVMzFpZSbZmN5SqsV5Cx7NpyhsZBfoWY//ArcAjU1kLz2HZQthoL0ZXPxnitISaILFHyTBGSh5mpWrv8G59w0BJRJ057dOGw3Jl4zB/RfPnR8BAbWfMoBIqFL0uCAyTRNr0M9wwBatqDwqKkkSX5I/1bv7pCBhqB43AfmA6+2aH3YFJVzUbBC6cvR6JVngKvs+ak/QidX06qaoFQekJK4s6Z19GvLfKM79xA25n8eFxbO6Sb8FUIwJXhXU2EnRpKBYXz1of5Ozhr9gyD+bd92Pag3P8oZEqz2PAPdsQ/IcIALcGsDSQNAHlcXjLaF+iyEWqD9DFN3//Q0RVV4+yYGOS/bS7FUzrGcNnWNFaak3jmXgv82YDD5QXLXn5Kzok20b1ZHhc/AOjvGr9LwedrahXrLpL/M7L3YEmtsLS3eAWyaVWq0uJT69AFAO3/d3FdTEMn3P/rynsX2ZOTuoEAmFsUx60biP4xR/fM2rRRCeZXXYPdj2Y56t2sdSO4DL7isNo++OlyZwmGFEo0zeKxg36cJ8oiAcmmtQ5P/893gaH/yAASZmnJcm0S0R/H3dEwlsSmKEMQ0DnNhZJBsNZ3KMJRYEPYexjD1kkLxsTCKNLHQTT0Zcay1TPYfqInUF8iSt+FsiKQ98ELn8u6e/d6unCghbkueGdVJNAGpYrKQNSYJcGHh4QTniH2e1dNMwD63k5bRXXWKIX8Pk+0f0GmPd0TKRBqLERoAm4Aw42UgcZL+V7ZQ77teiUtvioo91U7nEeSzeaFUoyaPzwuz7xGxwCS7TWzeUIyS8FteJ/9Jy9PjFEq8+uc3A2BhtYS8WGkSzQuni8yGXaFFwTqH+mSX8nhcjwShQ+hYpMzP9O5/Z8dWyCq9RvonhTcNCf8S9gLarOPzMY04/d7DvXFagkLgTI9W3dTmkleRvfo/aGPXCDbxopGu5BXx/S97vX/CcS9V40QfZQnBp6lGtVjVHppSG/xW0X/GL8LNckAZvG2q0FE6QeMWgW/FtuMuMdFR81gR6S72XvN0Ywu6a6iy5ly9tW5MQl7J/1x99ztoUDawLh10xPeA2aiKUOR0D7b+2GxfPgRDnN+O7UXtSMdyiprKVSgKPhmQZk2a7pRdMNAdcpvWkv4QhSerUBhoFaxZAbFEx43w378gkwgmy+LyNE8KyBwMBrT2ax7G+IM2tEnOox53ijpC8sKuHFGWKWT5Ot1IluAD/1kNnfdNJ9BXGeK7IFyTrSWMUfPGDI/x8QjtA9p4r2cqjK5Ff4qGxtd/sO9FS2OrnxjOuuvzAT66ZeeQ7NL8wCfQThKA2ua3t1w/8ivXlqEiAuywHyGPBDSOkuiBUDl8is8KGtpfLbLGSIXUUBxtPQzBBl1jxnRyFjjUtNW87Z31ibcs6eUQaP/f2eglD/89XY8mZpRvYuSSI4pRFosC5jJJaBShDrE7U3kstnsEOKtMfQe5AX8bhfZWXguecyI9AkC+MeswbHuhpyjlMQ3/b4rUAhbLBnwx2nR7CuKlmY//b4i2FDHiP8jOfQ8lhJy3EQmsiGIT068TJQtdTd4WbLo4cYxbKvNk8pyUuJGEZUKkm8Z6KO+8U+7CILkVSWRFXP4xw/FUwHZGcBadfqDzzwxYmcJmS0gE9NSgNnQDZukq6YZep2K/k4GMolxg4zoxELVApWNZL/Z0gaPrTwkh1Id5fnDklOadpWUPTgNHN6kHIg8uE3YCe0TrjuSlsQK9teKjkqz1PyTIXOdPGQFcWEHYvlgwIA3WjWa9zzIcQ4iKLe41AQEAV5MB9wJ8CUtWk46Z4tm2/Eqgz2GrYGPhs70sHzuLJ1CuuGd9KAMBR8UMT+rJ5L+7i78CCBS+hAO/xUO2phqVcw99fR3D0CPGmfmSl0+2dAtv+yeyWxLXCnrKREarZB3+L7jl6UcOTyBg7wXEJjZenjrUWV/WW3HJKYtEBRUZG41adECh5c+6l5qPpBGSRmXlq4eSoTxWEd+Tv8AMagohxl9mwsP955XA0NQvxaPF4F+UwUludSEcozmYCVabaF5RNtHZxB0xsaz/kMfNPc8srzFL4pNzb17Ya+tIVeozWnvxQjjv+q8XjYObBqfe2dXAhDGcwAAA==" alt=""></span>كارت الموظفين</div>
                <div id="empManagerTools"></div>
            </div>
            <div id="empAddEmployeeBar"></div>
            <div id="empSearchBar"></div>
            <div id="empColsBar"></div>
            <div id="empPinBox"></div>
            <div id="empCardForm"></div>
            <div id="empCardDetail"></div>
            <div id="empCardList"></div>
        </div>`;
        let host = null;
        try { host = document.querySelector('.main-container'); } catch (e) { host = null; }
        (host || document.body).appendChild(ov);
        return ov;
    }

    let allPeriodState = monthPeriod(todayStr().slice(0, 7));
    let currentDetailPeriod = monthPeriod(todayStr().slice(0, 7));
    let employeeSearchTerm = '';
    function periodOptions(selected) {
        const opts = [
            ['today', 'اليوم'], ['yesterday', 'أمس'], ['month', 'الشهر الحالي'],
            ['currentYear', 'العام الحالي'], ['previousYear', 'العام السابق'],
            ['all', 'كله'], ['custom', 'فترة مخصصة']
        ];
        return opts.map(o => `<option value="${o[0]}" ${selected === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('');
    }
    function readPeriodControls(prefix, emp) {
        const presetEl = document.getElementById(prefix + 'Preset');
        const fromEl = document.getElementById(prefix + 'From');
        const toEl = document.getElementById(prefix + 'To');
        const preset = presetEl ? presetEl.value : 'month';
        if (preset !== 'custom' && preset !== 'month') return periodPreset(preset, emp);
        if (preset === 'month' && fromEl && fromEl.value) {
            // الشهر الحالي يفضل بمرتبه كاملاً زي التقرير الشهري الأصلي
            const ym = fromEl.value.slice(0, 7);
            const mp = monthPeriod(ym);
            if (fromEl.value === mp.from && toEl && toEl.value === mp.to) return mp;
        }
        return normalizePeriod({
            preset: 'custom',
            from: fromEl ? fromEl.value : todayStr(),
            to: toEl ? toEl.value : todayStr()
        }, emp);
    }
    window.empCardAllPresetChange = function () {
        if (!requireEmployeeCardAccess()) return;
        const presetEl = document.getElementById('empAllPreset');
        if (!presetEl) return;
        allPeriodState = presetEl.value === 'custom'
            ? readPeriodControls('empAll', null)
            : (presetEl.value === 'month' ? monthPeriod(todayStr().slice(0, 7)) : periodPreset(presetEl.value, null));
        renderManagerTools();
    };
    window.empCardDetailPresetChange = function (id) {
        if (!requireEmployeeCardAccess()) return;
        const presetEl = document.getElementById('empPeriodPreset');
        if (!presetEl) return;
        if (presetEl.value === 'custom') return;
        const emp = getEmp(id);
        const period = presetEl.value === 'month'
            ? monthPeriod(todayStr().slice(0, 7))
            : periodPreset(presetEl.value, emp);
        window.empCardDetail(id, period);
    };
    window.empCardDetailPeriodApply = function (id) {
        if (!requireEmployeeCardAccess()) return;
        const emp = getEmp(id);
        window.empCardDetail(id, readPeriodControls('empPeriod', emp));
    };

    // أعمدة اختيارية في تقرير كل الموظفين: كل مدير يختار بمربعات صح، والاختيار محفوظ.
    const EMP_ALL_COLS_KEY = 'bayan_emp_all_report_cols';
    function empAllReportCols() {
        const defaults = { worked: true, inOut: true, owed: true };
        try {
            const workedEl = document.getElementById('empAllShowWorked');
            const inOutEl = document.getElementById('empAllShowInOut');
            const owedEl = document.getElementById('empAllShowOwed');
            if (workedEl && inOutEl && owedEl) {
                return { worked: !!workedEl.checked, inOut: !!inOutEl.checked, owed: !!owedEl.checked };
            }
            const raw = typeof getStore === 'function' ? getStore(EMP_ALL_COLS_KEY) : localStorage.getItem(EMP_ALL_COLS_KEY);
            if (raw) {
                const saved = JSON.parse(raw);
                return { worked: saved.worked !== false, inOut: saved.inOut !== false, owed: saved.owed !== false };
            }
        } catch (e) { }
        return defaults;
    }
    window.empCardAllColsChange = function () {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        const cols = empAllReportCols();
        try {
            if (typeof setStore === 'function') setStore(EMP_ALL_COLS_KEY, JSON.stringify(cols));
            else localStorage.setItem(EMP_ALL_COLS_KEY, JSON.stringify(cols));
        } catch (e) { }
    };
    function renderManagerTools() {
        if (!canViewEmployeeCard()) return;
        const tools = document.getElementById('empManagerTools');
        const addBar = document.getElementById('empAddEmployeeBar');
        if (!tools) return;
        const searchBar = document.getElementById('empSearchBar');
        const colsBar = document.getElementById('empColsBar');
        if (!isManager()) {
            if (addBar) addBar.innerHTML = '';
            if (searchBar) searchBar.innerHTML = '';
            if (colsBar) colsBar.innerHTML = '';
            tools.innerHTML = '<button type="button" class="emp-btn emp-back-btn" onclick="window.empCardClose()">↩️ رجوع</button>';
            return;
        }
        if (addBar) {
            addBar.innerHTML = `<div class="emp-add-bar">
                <div class="emp-add-bar-text">موظف جديد؟</div>
                <button type="button" class="emp-btn emp-btn-primary" onclick="window.empCardShowForm()">➕ إضافة موظف</button>
            </div>`;
        }
        if (searchBar && !document.getElementById('empSearchInput')) {
            searchBar.innerHTML = `<div class="emp-search-bar">
                <label for="empSearchInput">🔎 بحث باسم الموظف</label>
                <input id="empSearchInput" type="search" value="${esc(employeeSearchTerm)}" placeholder="اكتب أول حرف أو جزء من الاسم" oninput="window.empCardSearch(this.value)">
                <span class="emp-search-count" id="empSearchCount"></span>
            </div>`;
        }
        const period = allPeriodState || monthPeriod(todayStr().slice(0, 7));
        tools.innerHTML = `
            <label class="emp-tool">فترة تقرير الكل
                <select id="empAllPreset" onchange="window.empCardAllPresetChange()">${periodOptions(period.preset)}</select>
            </label>
            <label class="emp-tool">من
                <input type="date" id="empAllFrom" value="${esc(period.from)}">
            </label>
            <label class="emp-tool">إلى
                <input type="date" id="empAllTo" value="${esc(period.to)}">
            </label>
            <button type="button" class="emp-btn emp-btn-primary" title="طباعة PDF عرض — تقرير كل الموظفين" onclick="window.empCardPrintAll('landscape')">🖨️ طباعة PDF عرض</button>
            <button type="button" class="emp-btn" onclick="window.empCardPrintAll('portrait')">طباعة عادية</button>
            <button type="button" class="emp-btn emp-back-btn" onclick="window.empCardClose()">↩️ رجوع</button>`;
        if (colsBar) {
            colsBar.innerHTML = `<div class="emp-cols-box">أعمدة التقرير:
                <label><input type="checkbox" id="empAllShowWorked" onchange="window.empCardAllColsChange()" ${empAllReportCols().worked ? 'checked' : ''}> إظهار اشتغلت</label>
                <label><input type="checkbox" id="empAllShowInOut" onchange="window.empCardAllColsChange()" ${empAllReportCols().inOut ? 'checked' : ''}> إظهار دخول/خروج</label>
                <label><input type="checkbox" id="empAllShowOwed" onchange="window.empCardAllColsChange()" ${empAllReportCols().owed ? 'checked' : ''}> إظهار عليه للترحيل</label>
            </div>`;
        }
    }

    function nowStatusChip(empId) {
        const st = todayNowStatus(empId);
        return '<span class="emp-chip emp-chip-' + st.kind.replace('-', '') + '">' + esc(st.label) + '</span>';
    }
    function renderList() {
        if (!canViewEmployeeCard()) {
            const deniedBox = document.getElementById('empCardList');
            if (deniedBox) deniedBox.innerHTML = '';
            return;
        }
        renderManagerTools();
        const box = document.getElementById('empCardList');
        if (!box) return;
        const manager = isManager();
        if (!manager) {
            const form = document.getElementById('empCardForm'); if (form) form.innerHTML = '';
            const detail = document.getElementById('empCardDetail'); if (detail) detail.innerHTML = '';
            if (!ensureTables()) {
                box.innerHTML = '<div class="emp-empty">قاعدة البيانات لسه بتجهز… افتح القسم تاني بعد ثواني.</div>';
                return;
            }
            const own = currentCashierEmployee();
            if (!own) {
                box.innerHTML = `<div class="emp-grid"><div class="emp-card">
                    <div class="emp-name">🪪 تسجيل حضورك</div>
                    <div class="emp-meta">كرتك انت بس، برقمك السري.</div>
                    <div class="emp-actions">
                        <button type="button" class="emp-btn emp-btn-in" onclick="window.empCardCheckIn()">🟢 دخول</button>
                        <button type="button" class="emp-btn emp-btn-out" onclick="window.empCardCheckOut()">🟠 خروج</button>
                    </div>
                </div></div>`;
                return;
            }
            const todayRows = attendanceRows(own.id, todayStr());
            const periodsTxt = attendancePeriodsText(todayRows);
            box.innerHTML = `<div class="emp-grid"><div class="emp-card ${own.is_active ? '' : 'off'}">
                <div class="emp-person">${employeePhotoHtml(own)}<div class="emp-name">${esc(own.name)} ${own.is_active ? '' : '(موقوف)'}</div></div>
                <div>${nowStatusChip(own.id)}</div>
                ${periodsTxt ? `<div class="emp-meta">فترات النهاردة: ${esc(periodsTxt)}</div>` : ''}
                <div class="emp-actions">
                    <button type="button" class="emp-btn emp-btn-in" onclick="window.empCardCheckIn(${own.id})">🟢 دخول</button>
                    <button type="button" class="emp-btn emp-btn-out" onclick="window.empCardCheckOut(${own.id})">🟠 خروج</button>
                </div>
            </div></div>`;
            return;
        }
        const list = listEmployees();
        if (list === null) {
            box.innerHTML = '<div class="emp-empty">قاعدة البيانات لسه بتجهز… افتح القسم تاني بعد ثواني.</div>';
            return;
        }
        if (!list.length) {
            box.innerHTML = '<div class="emp-empty">لسه مفيش موظفين. دوس «إضافة موظف» وابدأ.</div>';
            return;
        }
        const visibleList = filterEmployeesByName(list, employeeSearchTerm);
        const countBox = document.getElementById('empSearchCount');
        if (countBox) countBox.textContent = employeeSearchTerm.trim()
            ? visibleList.length + ' من ' + list.length + ' موظف' : list.length + ' موظف';
        if (!visibleList.length) {
            box.innerHTML = '<div class="emp-empty">مفيش موظف بالاسم ده. امسح البحث أو جرّب جزء تاني من الاسم.</div>';
            return;
        }
        box.innerHTML = '<div class="emp-grid">' + visibleList.map(emp => {
            const r = rates(emp);
            const st = todayNowStatus(emp.id);
            const periodsTxt = attendancePeriodsText(st.rows);
            const payTxt = r.payMode === 'hourly'
                ? 'بالساعة ' + money(r.hourlyRate) + ' جنيه'
                : 'مرتب ' + money(emp.monthly_salary) + ' جنيه';
            const linked = linkedUserIdOf(emp) ? 'حساب مربوط ✓' : 'مش مربوط بحساب';
            const quickBtn = managerPunchButton(emp);
            return `<div class="emp-card ${emp.is_active ? '' : 'off'}">
                <div class="emp-person">${employeePhotoHtml(emp)}<div class="emp-name">${esc(emp.name)} ${emp.is_active ? '' : '(موقوف)'}</div></div>
                <div>${nowStatusChip(emp.id)}</div>
                <div style="margin-top:8px">
                    <div class="emp-row"><span>الحساب</span><b>${esc(payTxt)}</b></div>
                    <div class="emp-row"><span>الحضور</span><b>${esc(fmtTime12(emp.shift_start))} • سماح ${esc(emp.late_grace_minutes == null ? 0 : emp.late_grace_minutes)} دقيقة</b></div>
                    <div class="emp-row"><span>الربط</span><b>${esc(linked)}${Number(emp.commission_pct) > 0 ? ' • عمولة ' + esc(emp.commission_pct) + '%' : ''}</b></div>
                    ${periodsTxt ? `<div class="emp-row"><span>النهاردة</span><b>${esc(periodsTxt)}</b></div>` : ''}
                </div>
                <div class="emp-actions">
                    ${quickBtn}
                    <button type="button" class="emp-btn emp-btn-primary" onclick="window.empCardDetail(${emp.id})">الكارت والتقرير</button>
                    <button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardPrintSlip(${emp.id})">🖨️ كشف مرتب</button>
                    <button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardShowForm(${emp.id})">تعديل</button>
                    <button type="button" class="emp-btn emp-btn-danger" onclick="window.empCardDelete(${emp.id})">حذف</button>
                </div>
            </div>`;
        }).join('') + '</div>';
    }

    window.empCardSearch = function (term) {
        employeeSearchTerm = String(term || '');
        renderList();
        const input = document.getElementById('empSearchInput');
        if (input && document.activeElement !== input) input.focus();
    };
    window.empCardOpenPayoutPeriod = function (id, from, to) {
        window.empCardDetail(id, { preset: 'custom', from, to, label: 'من ' + from + ' إلى ' + to });
    };
    window.empCardPrintPayoutPeriod = function (id, from, to) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        const emp = getEmp(id); if (!emp) return;
        const period = normalizePeriod({ preset: 'custom', from, to }, emp);
        const pay = payrollPeriod(emp, period, true);
        openPrintWindow('كشف مرتب ' + emp.name + ' ' + period.label, buildEmployeeSlipHtml(emp, period, pay));
    };

    // قسم كامل بتبويب «كارت الموظفين» فوق زي البيع والمخازن والفواتير
    window.canViewEmployeeCardSection = canViewEmployeeCard;
    window.renderEmployeeCardSection = function () {
        if (!canViewEmployeeCard()) { clearEmployeeCardDom(); return false; }
        const sec = ensureOverlay();
        sec.classList.add('open');
        sec.classList.remove('hidden');
        const list = document.getElementById('empCardList');
        if (!list || !list.innerHTML) renderList();
        return true;
    };
    window.empCardTabClosed = function () {
        window.empCardPinCancel();
        clearEmployeeCardDom();
    };
    window.openEmployeeCard = function () {
        if (!requireEmployeeCardAccess()) return false;
        // المدير بس يصلح سندات سلف ناقصة بعد استعادة، من غير تكرار.
        if (isManager()) { try { reconcileAdjustmentVouchers(); reconcileSalaryPayoutVouchers(); } catch (e) { console.error('[EmployeeCard voucher reconcile]', e); } }
        ensureOverlay();
        document.getElementById('empCardForm').innerHTML = '';
        document.getElementById('empCardDetail').innerHTML = '';
        window.empCardPinCancel();
        if (typeof window.switchSection === 'function') {
            window.switchSection('employee-card');
        }
        const sec = ensureOverlay();
        sec.classList.add('open');
        sec.classList.remove('hidden');
        renderList();
        return true;
    };
    window.empCardClose = function () {
        window.empCardPinCancel();
        if (typeof window.closeCurrentSectionTab === 'function') {
            window.closeCurrentSectionTab('employee-card');
        } else {
            clearEmployeeCardDom();
        }
    };

    // undefined = الصورة الحالية تفضل، نص = صورة جديدة مصغرة، null = حذف الصورة
    let pendingEmployeePhoto = undefined;
    function setEmployeePhotoPreview(photoData, name) {
        const box = document.getElementById('empPhotoPreview');
        if (!box) return;
        box.innerHTML = employeePhotoHtml({ name: name || 'الموظف', photo_data: photoData }, 'emp-avatar emp-avatar-lg');
        const removeBtn = document.getElementById('empPhotoRemoveBtn');
        if (removeBtn) removeBtn.style.display = validEmployeePhoto(photoData) ? '' : 'none';
    }
    window.empCardPhotoRemove = function () {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        pendingEmployeePhoto = null;
        const input = document.getElementById('empFPhoto');
        if (input) input.value = '';
        const nameEl = document.getElementById('empFName');
        setEmployeePhotoPreview(null, nameEl ? nameEl.value : '');
    };
    window.empCardPhotoChange = async function (input) {
        if (!requireEmployeeCardAccess() || !requireManager()) { if (input) input.value = ''; return; }
        const file = input && input.files && input.files[0];
        if (!file) return;
        if (!/^image\//.test(file.type || '')) {
            alert('اختر ملف صورة بس.');
            input.value = '';
            return;
        }
        if (file.size > 15 * 1024 * 1024) {
            alert('الصورة كبيرة قوي. اختر صورة أقل من 15 ميجا.');
            input.value = '';
            return;
        }
        try {
            let bitmap = null;
            let img = null;
            let objectUrl = '';
            if (typeof createImageBitmap === 'function') {
                try { bitmap = await createImageBitmap(file); } catch (e) { bitmap = null; }
            }
            if (!bitmap) {
                objectUrl = URL.createObjectURL(file);
                img = new Image();
                await new Promise((resolve, reject) => {
                    img.onload = resolve;
                    img.onerror = reject;
                    img.src = objectUrl;
                });
            }
            const source = bitmap || img;
            const srcW = source.width || source.naturalWidth;
            const srcH = source.height || source.naturalHeight;
            if (!srcW || !srcH) throw new Error('bad image size');
            const side = Math.min(srcW, srcH);
            const sx = Math.round((srcW - side) / 2);
            const sy = Math.round((srcH - side) / 2);
            let outSize = 320;
            let dataUrl = '';
            while (outSize >= 160) {
                const canvas = document.createElement('canvas');
                canvas.width = outSize;
                canvas.height = outSize;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, outSize, outSize);
                ctx.drawImage(source, sx, sy, side, side, 0, 0, outSize, outSize);
                dataUrl = canvas.toDataURL('image/jpeg', 0.82);
                if (dataUrl.length <= 300000) break;
                outSize = Math.round(outSize * 0.75);
            }
            if (bitmap && typeof bitmap.close === 'function') bitmap.close();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            if (!validEmployeePhoto(dataUrl)) throw new Error('photo too large');
            pendingEmployeePhoto = dataUrl;
            const nameEl = document.getElementById('empFName');
            setEmployeePhotoPreview(dataUrl, nameEl ? nameEl.value : '');
        } catch (e) {
            console.error('[EmployeeCard photo]', e);
            alert('ما قدرناش نقرأ الصورة دي. جرّب صورة JPG أو PNG تانية.');
            input.value = '';
        }
    };

    // تبسيط النموذج: خانة واحدة بس حسب الحساب المعتمد، من غير تغيير طريقة الحساب.
    function payModeVisibleField(mode) { return mode === 'hourly' ? 'hourly' : 'salary'; }
    function payModeValidationError(mode, salary, hourlyRate) {
        if (mode === 'hourly') {
            return Number(hourlyRate) > 0 ? '' : 'اكتب سعر الساعة، لازم يكون أكبر من صفر عشان الحساب بالساعة يشتغل.';
        }
        return Number(salary) > 0 ? '' : 'اكتب المرتب الشهري، لازم يكون أكبر من صفر عشان الحساب الشهري يشتغل.';
    }
    window.BayanEmployeePayMode = { visibleField: payModeVisibleField, validationError: payModeValidationError };
    window.empCardPayModeChange = function () {
        const checked = document.querySelector('input[name="empFPayMode"]:checked');
        const hourly = !!(checked && checked.value === 'hourly');
        const salaryWrap = document.getElementById('empFSalaryWrap');
        const hourlyWrap = document.getElementById('empFHourlyWrap');
        const salaryInput = document.getElementById('empFSalary');
        const hourlyInput = document.getElementById('empFHourly');
        if (salaryWrap) salaryWrap.style.display = hourly ? 'none' : '';
        if (hourlyWrap) hourlyWrap.style.display = hourly ? '' : 'none';
        // الخانة المخفية لا تطلب قيمة، وقيمتها القديمة تفضل في مكانها ولا تتمسح.
        if (salaryInput) salaryInput.required = !hourly;
        if (hourlyInput) hourlyInput.required = hourly;
    };

    // الحضور والخروج وساعات العمل مربوطين: تغيير أي واحد يظبط الباقي.
    window.empCardShiftSync = function (changed) {
        const startEl = document.getElementById('empFShift');
        const endEl = document.getElementById('empFShiftEnd');
        const hoursEl = document.getElementById('empFHours');
        if (!startEl || !endEl || !hoursEl) return;
        if (changed === 'end') {
            const h = workHoursBetween(startEl.value || '09:00', endEl.value);
            if (h) hoursEl.value = h;
        } else {
            endEl.value = computedShiftEnd(startEl.value || '09:00', parseFloat(hoursEl.value) || 8);
        }
    };

    window.empCardShowForm = function (id) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        ensureOverlay();
        let emp = { name: '', monthly_salary: '', shift_start: '09:00', shift_end: '17:00', work_hours: 8, commission_pct: 0, is_active: 1, late_grace_minutes: 10, weekly_off_day: 5, friday_shift_start: '', friday_shift_end: '', hourly_rate: '', pay_mode: 'monthly', salesperson_name: '', photo_data: null };
        pendingEmployeePhoto = undefined;
        if (id) {
            const rows = query('SELECT * FROM employees WHERE id = ?;', [id]);
            if (rows.length) emp = rows[0];
        }
        // قائمة الربط الصريح: المدير يختار حساب الدخول بدل مطابقة الأسماء.
        const currentLinkedId = linkedUserIdOf(emp);
        const allEmployees = listEmployees() || [];
        const linkOptions = ['<option value="">مش مربوط بحساب</option>'];
        let currentLinkShown = !currentLinkedId;
        linkableUsers().forEach(u => {
            const uid = String(u.id);
            const owner = allEmployees.find(e => linkedUserIdOf(e) === uid && String(e.id) !== String(id || ''));
            let label = userDisplayName(u);
            if (u.isFrozen) label += ' — مجمّد';
            if (owner) label += ' — مربوط بـ«' + owner.name + '»';
            const selected = currentLinkedId === uid;
            if (selected) currentLinkShown = true;
            const disabled = u.isFrozen && !selected;
            linkOptions.push(`<option value="${esc(uid)}" ${selected ? 'selected' : ''} ${disabled ? 'disabled' : ''}>${esc(label)}</option>`);
        });
        const currentAccountName = linkedAccountNameOf(emp);
        const accountOptions = ['<option value="">مش مربوط بحساب مشتريات</option>'];
        let currentAccountShown = !currentAccountName;
        linkableAccounts().forEach(a => {
            const an = String(a.name).trim();
            const owner = allEmployees.find(e => linkedAccountNameOf(e) === an && String(e.id) !== String(id || ''));
            let label = an + (a.type ? ' — ' + a.type : '');
            if (owner) label += ' — مربوط بـ«' + owner.name + '»';
            const selected = currentAccountName === an;
            if (selected) currentAccountShown = true;
            accountOptions.push(`<option value="${esc(an)}" ${selected ? 'selected' : ''}>${esc(label)}</option>`);
        });
        if (!currentAccountShown) {
            accountOptions.push(`<option value="${esc(currentAccountName)}" selected>⚠️ حساب مشتريات مرتبط غير موجود دلوقتي — اختر حساباً أو «مش مربوط»</option>`);
        }
        if (!currentLinkShown) {
            // الحساب المرتبط اتحذف أو بقى مديراً: نعرضه كتحذير والحفظ يطلب اختياراً صحيحاً.
            linkOptions.push(`<option value="${esc(currentLinkedId)}" selected>⚠️ حساب مرتبط غير موجود دلوقتي — اختر حساباً أو «مش مربوط بحساب»</option>`);
        }
        document.getElementById('empCardForm').innerHTML = `
        <form class="emp-form emp-empform" onsubmit="return window.empCardSave(event, ${id || 'null'})">
            <div class="emp-form-group">
                <div class="emp-form-section">البيانات</div>
                <div class="emp-fields emp-fields-2">
                    <label class="emp-field"><span class="emp-field-title">اسم الموظف</span><input id="empFName" required value="${esc(emp.name)}" placeholder="مثال: أحمد"><span class="emp-hint"></span></label>
                    <div class="emp-field">
                        <span class="emp-field-title">الصورة (اختيارية)</span>
                        <div class="emp-photo-field">
                            <span id="empPhotoPreview">${employeePhotoHtml(emp, 'emp-avatar emp-avatar-lg')}</span>
                            <span class="emp-photo-actions">
                                <label class="emp-btn emp-btn-primary" for="empFPhoto" style="cursor:pointer">📷 ${validEmployeePhoto(emp.photo_data) ? 'تغيير' : 'رفع صورة'}</label>
                                <button type="button" id="empPhotoRemoveBtn" class="emp-btn emp-btn-danger" onclick="window.empCardPhotoRemove()" style="${validEmployeePhoto(emp.photo_data) ? '' : 'display:none'}">حذف</button>
                            </span>
                        </div>
                        <input id="empFPhoto" type="file" accept="image/*" onchange="window.empCardPhotoChange(this)" style="display:none">
                        <span class="emp-hint">بتتصغر قبل الحفظ</span>
                    </div>
                </div>
            </div>
            <div class="emp-form-group">
                <div class="emp-form-section">الحساب</div>
                <div class="emp-fields emp-fields-2">
                    <div class="emp-field">
                        <span class="emp-field-title">الحساب المعتمد</span>
                        <div class="emp-paymode">
                            <label><input type="radio" name="empFPayMode" value="monthly" onchange="window.empCardPayModeChange()" ${emp.pay_mode !== 'hourly' ? 'checked' : ''}> مرتب شهري</label>
                            <label><input type="radio" name="empFPayMode" value="hourly" onchange="window.empCardPayModeChange()" ${emp.pay_mode === 'hourly' ? 'checked' : ''}> بالساعة</label>
                        </div>
                        <span class="emp-hint"></span>
                    </div>
                    <label class="emp-field" id="empFSalaryWrap" style="${emp.pay_mode === 'hourly' ? 'display:none' : ''}"><span class="emp-field-title">المرتب الشهري (جنيه)</span><input id="empFSalary" type="number" min="0" step="any" ${emp.pay_mode === 'hourly' ? '' : 'required'} value="${esc(emp.monthly_salary)}" placeholder="4000"><span class="emp-hint"></span></label>
                    <label class="emp-field" id="empFHourlyWrap" style="${emp.pay_mode === 'hourly' ? '' : 'display:none'}"><span class="emp-field-title">سعر الساعة (جنيه)</span><input id="empFHourly" type="number" min="0" step="any" ${emp.pay_mode === 'hourly' ? 'required' : ''} value="${esc(emp.hourly_rate || '')}" placeholder="مثال: 30"><span class="emp-hint"></span></label>
                </div>
            </div>
            <div class="emp-form-group">
                <div class="emp-form-section">الحضور</div>
                <div class="emp-fields emp-fields-4">
                    <label class="emp-field"><span class="emp-field-title">ميعاد الحضور</span><input id="empFShift" type="time" value="${esc(emp.shift_start || '09:00')}" oninput="window.empCardShiftSync('start')"><span class="emp-hint"></span></label>
                    <label class="emp-field"><span class="emp-field-title">ميعاد الخروج</span><input id="empFShiftEnd" type="time" value="${esc(shiftEndFor(emp, null))}" oninput="window.empCardShiftSync('end')"><span class="emp-hint"></span></label>
                    <label class="emp-field"><span class="emp-field-title">ساعات العمل</span><input id="empFHours" type="number" min="1" max="24" step="any" value="${esc(emp.work_hours)}" oninput="window.empCardShiftSync('hours')"><span class="emp-hint"></span></label>
                    <label class="emp-field"><span class="emp-field-title">سماح تأخير (دقيقة)</span><input id="empFGrace" type="number" min="0" step="1" value="${esc(emp.late_grace_minutes == null ? 10 : emp.late_grace_minutes)}"><span class="emp-hint">من غير خصم</span></label>
                    <label class="emp-field"><span class="emp-field-title">الإجازة الأسبوعية</span><select id="empFOff">
                        <option value="-1" ${parseInt(emp.weekly_off_day, 10) === -1 ? 'selected' : ''}>مفيش</option>
                        ${DAY_NAMES.map((n, i) => `<option value="${i}" ${parseInt(emp.weekly_off_day, 10) === i ? 'selected' : ''}>${n}</option>`).join('')}
                    </select><span class="emp-hint"></span></label>
                    <label class="emp-field"><span class="emp-field-title">حضور الجمعة (اختياري)</span><input id="empFFridayIn" type="time" value="${esc(emp.friday_shift_start || '')}"><span class="emp-hint">لو اتكتب، الجمعة يوم شغل بميعادها</span></label>
                    <label class="emp-field"><span class="emp-field-title">خروج الجمعة (اختياري)</span><input id="empFFridayOut" type="time" value="${esc(emp.friday_shift_end || '')}"><span class="emp-hint">مثال: حضور 4 وخروج 9</span></label>
                </div>
            </div>
            <div class="emp-form-group">
                <div class="emp-form-section">اختياري</div>
                <div class="emp-fields emp-fields-3">
                    <label class="emp-field"><span class="emp-field-title">حساب الدخول المرتبط (اختياري)</span><select id="empFLinkedUser">${linkOptions.join('')}</select><span class="emp-hint">للحضور التلقائي، ومن غير ربط عادي</span></label>
                    <label class="emp-field"><span class="emp-field-title">حساب المشتريات (اختياري)</span><select id="empFLinkedAccount">${accountOptions.join('')}</select><span class="emp-hint">للبيع الآجل وخصم المرتب</span></label>
                    <label class="emp-field"><span class="emp-field-title">نسبة العمولة % (اختياري)</span><input id="empFComm" type="number" min="0" max="100" step="any" value="${esc(emp.commission_pct)}"><span class="emp-hint">سيبها صفر لو مفيش عمولة</span></label>
                    <label class="emp-field"><span class="emp-field-title">اسم السيلز على الفاتورة</span><input id="empFSalesName" list="empSalesNames" value="${esc(emp.salesperson_name || '')}" placeholder="نفس الاسم في شاشة البيع"><span class="emp-hint">فاضي يعني اسم الموظف</span>
                    <datalist id="empSalesNames">${(typeof window.getAllSalespeople === 'function' ? window.getAllSalespeople() : []).map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
                    <label class="emp-field"><span class="emp-field-title">الرقم السري للحضور</span><input id="empFPin" type="password" inputmode="numeric" autocomplete="new-password" maxlength="8" placeholder="${emp.attendance_pin_hash ? 'فيه رقم محفوظ ✓' : 'مثال: 1234'}"><span class="emp-hint">4 لـ 8 أرقام${id ? '، فاضي يعني القديم يفضل' : ''}</span></label>
                    <div class="emp-field">
                        <span class="emp-field-title">الحالة</span>
                        <label class="emp-check emp-check-box"><input id="empFActive" type="checkbox" ${emp.is_active ? 'checked' : ''}> مفعّل (الصح يعني شغال)</label>
                        <span class="emp-hint"></span>
                    </div>
                    ${emp.attendance_pin_hash ? '<div class="emp-field"><span class="emp-field-title">الرقم السري الحالي</span><label class="emp-check emp-check-box"><input id="empFClearPin" type="checkbox"> مسحه (الصح يعني امسح)</label><span class="emp-hint"></span></div>' : ''}
                </div>
            </div>
            <div class="emp-form-actions">
                <button type="submit" class="emp-btn emp-btn-primary">💾 حفظ</button>
                <button type="button" class="emp-btn emp-btn-ghost" onclick="document.getElementById('empCardForm').innerHTML=''">إلغاء</button>
            </div>
        </form>`;
        const formBox = document.getElementById('empCardForm');
        if (formBox && formBox.scrollIntoView) formBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const n = document.getElementById('empFName'); if (n) n.focus({ preventScroll: true });
    };

    window.empCardSave = function (ev, id) {
        ev.preventDefault();
        if (!requireEmployeeCardAccess() || !requireManager()) return false;
        if (!ensureTables()) { alert('قاعدة البيانات لسه بتجهز، جرّب تاني بعد ثواني.'); return false; }
        const name = document.getElementById('empFName').value.trim();
        const salaryInputValue = parseFloat(document.getElementById('empFSalary').value) || 0;
        const shift = document.getElementById('empFShift').value || '09:00';
        const shiftEndEl = document.getElementById('empFShiftEnd');
        const shiftEnd = shiftEndEl && shiftEndEl.value ? shiftEndEl.value
            : computedShiftEnd(shift, parseFloat(document.getElementById('empFHours').value) || 8);
        const hoursFromTimes = workHoursBetween(shift, shiftEnd);
        const hours = hoursFromTimes || parseFloat(document.getElementById('empFHours').value) || 8;
        const comm = Math.min(100, Math.max(0, parseFloat(document.getElementById('empFComm').value) || 0));
        const salesName = document.getElementById('empFSalesName').value.trim() || name;
        const graceRaw = document.getElementById('empFGrace').value;
        const grace = graceRaw === '' || graceRaw == null ? (id ? 0 : 10)
            : Math.max(0, parseInt(graceRaw, 10) || 0);
        const offDay = parseInt(document.getElementById('empFOff').value, 10);
        const fridayInEl = document.getElementById('empFFridayIn');
        const fridayOutEl = document.getElementById('empFFridayOut');
        const fridayIn = fridayInEl && fridayInEl.value ? fridayInEl.value : null;
        const fridayOut = fridayOutEl && fridayOutEl.value ? fridayOutEl.value : null;
        if (fridayOut && !fridayIn) { alert('اكتب حضور الجمعة الأول، أو سيب خروج الجمعة فاضي.'); return false; }
        const active = document.getElementById('empFActive').checked ? 1 : 0;
        const hourlyInputValue = Math.max(0, parseFloat(document.getElementById('empFHourly').value) || 0);
        const payModeEl = document.querySelector('input[name="empFPayMode"]:checked');
        const payMode = payModeEl && payModeEl.value === 'hourly' ? 'hourly' : 'monthly';
        // إخفاء خانة لا يمسح قيمتها القديمة من قاعدة البيانات.
        const oldEmpForPay = id ? getEmp(id) : null;
        const salary = payMode === 'monthly' ? salaryInputValue
            : (salaryInputValue || (oldEmpForPay ? Number(oldEmpForPay.monthly_salary) || 0 : 0));
        const hourlyRate = payMode === 'hourly' ? hourlyInputValue
            : (hourlyInputValue || (oldEmpForPay ? Number(oldEmpForPay.hourly_rate) || 0 : 0));
        if (!name) return false;
        const payError = payModeValidationError(payMode, salary, hourlyRate);
        if (payError) {
            alert(payError);
            const bad = document.getElementById(payMode === 'hourly' ? 'empFHourly' : 'empFSalary');
            if (bad && bad.focus) bad.focus();
            return false;
        }
        const pinEl = document.getElementById('empFPin');
        const newPin = pinEl ? pinEl.value.trim() : '';
        const clearPinEl = document.getElementById('empFClearPin');
        const clearPin = !!(clearPinEl && clearPinEl.checked);
        if (newPin && !validPin(newPin)) { alert('الرقم السري لازم يكون من 4 لـ 8 أرقام بس.'); return false; }
        if (newPin && clearPin) { alert('اختر حاجة واحدة: رقم سري جديد أو مسح القديم.'); return false; }
        const newPinHash = newPin ? pinHash(newPin) : null;
        if (newPinHash) {
            const pinDup = query('SELECT id, name FROM employees WHERE id IS NOT ? AND attendance_pin_hash = ?;', [id || -1, newPinHash]);
            if (pinDup.length) { alert('الرقم السري ده مستخدم لموظف تاني. كل موظف لازم رقمه يبقى مختلف.'); return false; }
        }
        const dup = query('SELECT id, name FROM employees WHERE id IS NOT ? AND COALESCE(NULLIF(TRIM(salesperson_name), \'\'), name) = ?;', [id || -1, salesName]);
        if (dup.length && !confirm('اسم السيلز «' + salesName + '» مربوط بالموظف «' + dup[0].name + '» أصلاً، والمبيعات هتتحسب للاتنين. أكمل؟')) return false;
        // الربط الصريح: حساب موجود غير مدير، وحساب واحد لموظف واحد بس.
        const oldEmpForLink = id ? getEmp(id) : null;
        const oldLinkedUserId = linkedUserIdOf(oldEmpForLink);
        const linkedEl = document.getElementById('empFLinkedUser');
        // غياب عنصر الربط من النموذج لا يمسح الربط الحالي.
        const linkedUserId = linkedEl ? (linkedEl.value ? String(linkedEl.value).trim() : null) : oldLinkedUserId;
        if (linkedUserId) {
            const account = linkableUsers().find(u => String(u.id) === linkedUserId);
            if (!account) {
                alert('حساب الدخول المختار مش موجود دلوقتي. اختر حساباً من القائمة أو «مش مربوط بحساب» واحفظ تاني.');
                return false;
            }
            if (account.isFrozen && linkedUserId !== oldLinkedUserId) {
                alert('حساب «' + userDisplayName(account) + '» مجمّد، فمش هنربطه بموظف جديد. فعّل الحساب الأول من الإعدادات > المستخدمين.');
                return false;
            }
            const linkOwner = query(
                'SELECT id, name FROM employees WHERE id IS NOT ? AND linked_user_id = ?;', [id || -1, linkedUserId]);
            if (linkOwner.length) {
                alert('حساب «' + userDisplayName(account) + '» مربوط أصلاً بالموظف «' + linkOwner[0].name +
                    '». حساب واحد ما ينفعش يرتبط بموظفين. فك الربط من كارت «' + linkOwner[0].name + '» الأول لو عايز تنقله.');
                return false;
            }
        }
        const linkedAccountEl = document.getElementById('empFLinkedAccount');
        const linkedAccountName = linkedAccountEl
            ? (linkedAccountEl.value ? String(linkedAccountEl.value).trim() : null)
            : linkedAccountNameOf(oldEmpForLink);
        if (linkedAccountName) {
            const account = linkableAccounts().find(a => String(a.name).trim() === linkedAccountName);
            if (!account) {
                alert('حساب المشتريات المختار مش موجود في قسم الحسابات دلوقتي. اختر حساباً من القائمة أو «مش مربوط بحساب مشتريات» واحفظ تاني.');
                return false;
            }
            const accountOwner = query(
                'SELECT id, name FROM employees WHERE id IS NOT ? AND linked_account_name = ?;', [id || -1, linkedAccountName]);
            if (accountOwner.length) {
                alert('حساب «' + linkedAccountName + '» مربوط أصلاً بالموظف «' + accountOwner[0].name +
                    '». حساب واحد ما ينفعش يرتبط بموظفين. فك الربط من كارت «' + accountOwner[0].name + '» الأول لو عايز تنقله.');
                return false;
            }
        }
        const now = new Date().toISOString();
        const d = db();
        try {
            if (id) {
                const oldEmp = oldEmpForLink;
                const finalPinHash = clearPin ? null : (newPinHash || (oldEmp ? oldEmp.attendance_pin_hash || null : null));
                const finalPhoto = pendingEmployeePhoto === undefined
                    ? (oldEmp && validEmployeePhoto(oldEmp.photo_data) ? oldEmp.photo_data : null)
                    : pendingEmployeePhoto;
                d.run('UPDATE employees SET name=?, monthly_salary=?, shift_start=?, shift_end=?, work_hours=?, commission_pct=?, is_active=?, late_grace_minutes=?, weekly_off_day=?, friday_shift_start=?, friday_shift_end=?, hourly_rate=?, pay_mode=?, salesperson_name=?, attendance_pin_hash=?, photo_data=?, linked_user_id=?, linked_account_name=?, updated_at=? WHERE id=?;',
                    [name, salary, shift, shiftEnd, hours, comm, active, grace, offDay, fridayIn, fridayOut, hourlyRate, payMode, salesName, finalPinHash, finalPhoto, linkedUserId, linkedAccountName, now, id]);
            } else {
                d.run('INSERT INTO employees (name, monthly_salary, shift_start, shift_end, work_hours, commission_pct, is_active, late_grace_minutes, weekly_off_day, friday_shift_start, friday_shift_end, hourly_rate, pay_mode, salesperson_name, attendance_pin_hash, photo_data, linked_user_id, linked_account_name, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?);',
                    [name, salary, shift, shiftEnd, hours, comm, active, grace, offDay, fridayIn, fridayOut, hourlyRate, payMode, salesName, newPinHash, validEmployeePhoto(pendingEmployeePhoto) ? pendingEmployeePhoto : null, linkedUserId, linkedAccountName, now, now]);
            }
        } catch (e) {
            console.error('[EmployeeCard save]', e);
            alert('ما قدرناش نحفظ الموظف. لو اخترت حساب دخول أو حساب مشتريات، اتأكد إنه مش مربوط بموظف تاني وجرّب تاني.');
            return false;
        }
        markDirty();
        // تغيير الحضور/السماح/المرتب/ساعات العمل/الجمعة يعيد حساب تأخير وخصم كل الأيام المحفوظة.
        if (id) { try { const fresh = getEmp(id); if (fresh) recalcAllLate(fresh); } catch (e) { console.error('[EmployeeCard recalc late]', e); } }
        // لو اسم الموظف اتغير، سندات سلفه في اليومية تتحدث بنفس السندات من غير تكرار.
        if (id) { try { reconcileAdjustmentVouchers(id); reconcileSalaryPayoutVouchers(id); } catch (e) { console.error('[EmployeeCard voucher rename]', e); } }
        // يظهر اسم السيلز في قائمة شاشة البيع من غير لمس شاشة البيع
        try {
            const cur = window.BayanSalespeopleDB.list() || [];
            if (!cur.includes(salesName)) window.BayanSalespeopleDB.save([...cur, salesName]);
            if (typeof window.refreshPosSalespersonDropdown === 'function') window.refreshPosSalespersonDropdown();
        } catch (e) { }
        pendingEmployeePhoto = undefined;
        invalidateEmployeeSearchIndex();
        document.getElementById('empCardForm').innerHTML = '';
        renderList();
        return false;
    };

    window.empCardDelete = function (id) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        const emp = getEmp(id);
        if (!emp) return;
        const old = document.getElementById('empDeleteConfirmOverlay');
        if (old) old.remove();
        const ov = document.createElement('div');
        ov.id = 'empDeleteConfirmOverlay';
        ov.innerHTML = '<div class="emp-attendance-card" role="dialog" aria-modal="true" aria-label="تأكيد حذف الموظف">' +
            '<div class="emp-attendance-icon" aria-hidden="true">⚠️</div>' +
            '<h3 class="emp-attendance-title">حذف الموظف «' + esc(emp.name) + '»؟</h3>' +
            '<p class="emp-attendance-text">الحذف هيشيل كارت «' + esc(emp.name) + '» وحضوره وسجل مرتبه وسلفه ومكافآته وبنود شرائه نهائياً، ومش هيرجع.<br>المبيعات على الفواتير هتفضل زي ما هي.</p>' +
            '<div class="emp-attendance-actions">' +
            '<button type="button" class="emp-btn emp-btn-danger" data-emp-delete-yes="1">أيوه احذف</button>' +
            '<button type="button" class="emp-btn emp-btn-primary" data-emp-delete-no="1">لا ارجع</button></div></div>';
        document.body.appendChild(ov);
        const close = () => ov.remove();
        ov.addEventListener('click', e => { if (e.target === ov) close(); });
        const noBtn = ov.querySelector('[data-emp-delete-no]');
        if (noBtn) { noBtn.addEventListener('click', close); noBtn.focus(); }
        const yesBtn = ov.querySelector('[data-emp-delete-yes]');
        if (yesBtn) yesBtn.addEventListener('click', () => { close(); window.empCardDeleteConfirm(id); });
    };
    window.empCardDeleteConfirm = function (id) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        if (!ensureTables()) return;
        const adjustments = query('SELECT * FROM employee_adjustments WHERE employee_id = ?;', [id]);
        runAtomic(() => {
            adjustments.forEach(adj => deleteAdjustmentVoucherDb(adj));
            db().run('DELETE FROM employee_adjustments WHERE employee_id = ?;', [id]);
            db().run('DELETE FROM employee_attendance WHERE employee_id = ?;', [id]);
            db().run('DELETE FROM employee_salary_payouts WHERE employee_id = ?;', [id]);
            db().run('DELETE FROM employee_manual_purchases WHERE employee_id = ?;', [id]);
            db().run('DELETE FROM employees WHERE id = ?;', [id]);
        });
        adjustments.forEach(adj => removeVoucherFromMemory(adj));
        invalidateEmployeeSearchIndex();
        markDirty();
        const detail = document.getElementById('empCardDetail');
        if (detail) detail.innerHTML = '';
        renderList();
    };

    window.empCardFoldToggle = function (btn) {
        const sec = btn && btn.closest ? btn.closest('.emp-fold-section') : null;
        if (!sec) return;
        const open = sec.classList.toggle('open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    let lastSavedAttendance = null;
    let currentDetailId = null;
    window.empCardDetail = function (id, periodInput) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        const emp = getEmp(id);
        const box = document.getElementById('empCardDetail');
        if (!emp || !box) return;
        const period = periodInput === undefined && currentDetailId === id
            ? currentDetailPeriod
            : normalizePeriod(periodInput || monthPeriod(todayStr().slice(0, 7)), emp);
        currentDetailId = id;
        currentDetailPeriod = period;
        const r = rates(emp);
        const pay = payrollPeriod(emp, period, true);
        const rep = pay.rep;
        const sales = pay.sales;
        const adj = pay.adj;
        const totalDue = pay.totalDue;
        const periodPurchases = dayMoneyByDate(emp, period).purchasesTotal;
        const offName = parseInt(emp.weekly_off_day, 10) >= 0 ? DAY_NAMES[parseInt(emp.weekly_off_day, 10)] : 'مفيش';
        const st = todayNowStatus(emp.id);
        const linkedTxt = (() => {
            const lid = linkedUserIdOf(emp);
            if (!lid) return 'مش مربوط بحساب (اختياري)';
            const acc = linkableUsers().find(u => String(u.id) === lid);
            return acc ? 'حساب مربوط: ' + userDisplayName(acc) + ' ✓' : '⚠️ الحساب المرتبط مش موجود';
        })();
        const payTxt = r.payMode === 'hourly'
            ? 'بالساعة ' + money(r.hourlyRate) + ' جنيه • الدقيقة ' + money(r.minute) + ' • اليوم (' + r.workHours + ' ساعة) ' + money(r.dayValue)
            : 'مرتب شهري ' + money(r.salary) + ' جنيه • اليوم ' + money(r.day) + ' • الساعة ' + money(r.hour) + ' • الدقيقة ' + money(r.minute);
        const quickBtn = managerPunchButton(emp);
        box.innerHTML = `<div class="emp-detail">
            <div class="emp-person">${employeePhotoHtml(emp, 'emp-avatar emp-avatar-lg')}
                <div><div class="emp-name">🪪 ${esc(emp.name)} ${emp.is_active ? '' : '(موقوف)'}</div>
                <div style="margin-top:5px">${nowStatusChip(emp.id)}</div></div>
            </div>
            <div class="emp-meta">${esc(payTxt)}<br>${esc(scheduleLine(emp))} • ${esc(emp.work_hours)} ساعة • إجازة أسبوعية ${esc(offName)}${Number(emp.commission_pct) > 0 ? ' • عمولة ' + esc(emp.commission_pct) + '%' : ''}<br>${esc(linkedTxt)}</div>

            <div class="emp-section">
                <div class="emp-section-head"><div class="emp-section-title">تسجيل يوم واحد</div>${quickBtn}</div>
                <div id="empManualForm"></div>
            </div>

            <div class="emp-section emp-fold-section">
                <button type="button" class="emp-fold-toggle" aria-expanded="false" onclick="window.empCardFoldToggle(this)"><span class="emp-fold-title">تسجيل فترة (أيام فاتت دفعة واحدة)</span><span class="emp-fold-arrow">▼</span></button>
                <div class="emp-fold-body"><div id="empBulkForm"></div></div>
            </div>

            <div class="emp-section">
                <div class="emp-section-title">الفترة والحساب</div>
                <div class="emp-report-tools" style="margin-top:0">
                    <label>الفترة<select id="empPeriodPreset" onchange="window.empCardDetailPresetChange(${emp.id})">${periodOptions(period.preset)}</select></label>
                    <label>من<input type="date" id="empPeriodFrom" value="${esc(period.from)}"></label>
                    <label>إلى<input type="date" id="empPeriodTo" value="${esc(period.to)}"></label>
                    <button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardDetailPeriodApply(${emp.id})">تطبيق</button>
                    <button type="button" class="emp-btn emp-btn-primary" onclick="window.empCardPrint(${emp.id})">🖨️ طباعة التقرير</button>
                    <button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardPrintSlip(${emp.id})">🖨️ كشف مرتب</button>
                </div>
                <div class="emp-meta" style="margin-top:8px">الفترة: <b>${esc(period.label)}</b> — من ${esc(period.from)} إلى ${esc(period.to)}</div>
                <div class="emp-totals">
                    <div class="emp-total"><div class="v">${rep.presentDays}</div><div class="k">يوم حاضر</div></div>
                    <div class="emp-total"><div class="v">${rep.absentDays}</div><div class="k">يوم غياب</div></div>
                    <div class="emp-total"><div class="v">${rep.leaveDays + rep.weeklyOffDays}</div><div class="k">يوم إجازة (أسبوعية ${rep.weeklyOffDays})</div></div>
                    <div class="emp-total"><div class="v">${rep.lateTotal} دقيقة</div><div class="k">إجمالي تأخير الفترة (${fmtHours(rep.lateTotal)})</div></div>
                    <div class="emp-total"><div class="v">${fmtHours(rep.workedMinutes)}</div><div class="k">اشتغل فعلياً${rep.incompleteDays ? ' — ' + rep.incompleteDays + ' فترة بلا خروج' : ''}</div></div>
                    <div class="emp-total"><div class="v">${rep.checkInCount} / ${rep.checkOutCount}</div><div class="k">دخول / خروج في الفترة</div></div>
                    ${rep.payMode === 'hourly'
                        ? `<div class="emp-total"><div class="v">${money(rep.hourlyTotal)}</div><div class="k">بالساعة: ${rep.workedHours.toFixed(2)} ساعة × ${money(rep.hourlyRate)}</div></div>`
                        : `<div class="emp-total"><div class="v">${money(rep.baseSalary)}</div><div class="k">مرتب الفترة قبل الخصم</div></div>
                    <div class="emp-total"><div class="v">${money(rep.totalDeduction)}</div><div class="k">إجمالي الخصومات (غياب ${money(rep.absentDeduction)} • تأخير ${money(rep.lateDeduction)})</div></div>`}
                    <div class="emp-total approved"><div class="v">${money(rep.approvedTotal)}</div><div class="k">المعتمد (${rep.payMode === 'hourly' ? 'بالساعة' : 'مرتب شهري'})</div></div>
                    <div class="emp-total"><div class="v">${money(sales.commission)}</div><div class="k">العمولة${Number(sales.pct) > 0 ? ' ' + esc(sales.pct) + '%' : ''}</div></div>
                    <div class="emp-total"><div class="v">${money(adj.bonuses)}</div><div class="k">مكافآت +</div></div>
                    <div class="emp-total"><div class="v">${money(adj.advances)}</div><div class="k">سلف −</div></div>
                    <div class="emp-total"><div class="v">${money(periodPurchases)}</div><div class="k">مشتريات الفترة</div></div>
                    <div class="emp-total approved"><div class="v">${money(totalDue)}</div><div class="k">الصافي المستحق</div></div>
                    ${pay.amountOwed > 0 ? `<div class="emp-total"><div class="v">${money(pay.amountOwed)}</div><div class="k">عليه للترحيل (خصومات/سلف زيادة)</div></div>` : ''}
                </div>
                ${rep.startDate && rep.startDate > period.from ? `<div class="emp-meta" style="margin-top:8px">الحساب من ${esc(rep.startDate)}، واللي قبلها مش غياب.</div>` : ''}
                ${rep.payMode === 'hourly' ? '<div class="emp-meta" style="margin-top:8px">بالساعة على الساعات الفعلية بس، من غير خصم مكرر.</div>' : ''}
                ${pay.amountOwed > 0 ? `<div class="emp-meta" style="margin-top:8px">الزيادة ${money(pay.amountOwed)} جنيه عليه للترحيل.</div>` : ''}
                ${Number(sales.pct) > 0 ? `<div class="emp-meta" style="margin-top:8px">مبيعات الفترة ${money(sales.salesTotal)} • مرتجع ${money(sales.returnsTotal)} • ${sales.netSales >= 0 ? 'صافي ' + money(sales.netSales) : 'مرتجع زيادة عن مبيعات الفترة ' + money(sales.returnsExcess) + ' وعمولتها الزيادة ' + money(sales.commissionExcess) + ' تتخصم من مستحقه'} (${esc(sales.name)})</div>` : ''}
            </div>

            ${(() => { const acct = accountPeriod(emp, period); return acct.linked ? `<div class="emp-section emp-fold-section">
                <button type="button" class="emp-fold-toggle" aria-expanded="false" onclick="window.empCardFoldToggle(this)"><span class="emp-fold-title">🛍️ مشترياته من المحل — حساب «${esc(acct.name)}»</span><span class="emp-fold-arrow">▼</span></button>
                <div class="emp-fold-body">
                ${acct.exists ? `<div class="emp-totals">
                    <div class="emp-total"><div class="v">${money(Math.max(0, acct.balance))}</div><div class="k">رصيده الحالي عليه في الحسابات</div></div>
                    <div class="emp-total"><div class="v">${money(acct.purchases)}</div><div class="k">مشتريات آجل في الفترة</div></div>
                    <div class="emp-total"><div class="v">${money(acct.payments)}</div><div class="k">دفع جزء / دفعات في الفترة</div></div>
                    ${acct.salaryDeductions > 0 ? `<div class="emp-total"><div class="v">${money(acct.salaryDeductions)}</div><div class="k">اتخصم من المرتب في الفترة</div></div>` : ''}
                    <div class="emp-total"><div class="v">${money(acct.returns)}</div><div class="k">مرتجع في الفترة</div></div>
                </div>
                ${acct.list.length ? `<div class="emp-table-wrap"><table class="emp-table">
                    <tr><th>التاريخ</th><th>الحركة</th><th>رقمها</th><th>الإجمالي</th><th>المدفوع</th><th>على الحساب</th></tr>
                    ${acct.list.map(m => `<tr><td>${esc(m.date)}</td><td>${esc(m.type)}</td><td>#${esc(m.invoiceId)}</td><td>${money(m.total)}</td><td>${money(m.paid)}</td><td>${m.effect > 0 ? '+ ' + money(m.effect) : (m.effect < 0 ? '− ' + money(Math.abs(m.effect)) : '—')}</td></tr>`).join('')}
                </table></div>` : '<div class="emp-meta">مفيش حركات على الحساب في الفترة دي.</div>'}
                <div class="emp-meta" style="margin-top:8px">البيع آجل مرة واحدة على الحساب، والخصم من قسم صرف المرتب تحت.</div>`
                : '<div class="emp-meta">⚠️ الحساب المرتبط مش موجود. عدّل الموظف واختر حساباً موجوداً.</div>'}
                </div>
            </div>` : ''; })()}

            ${(() => {
                const payout = getSalaryPayout(emp.id, period);
                const calc = payout ? salaryPayoutEditCalc(emp, payout) : salaryPayoutCalc(emp, period);
                const deductionVal = payout ? Number(payout.purchases_deduction) || 0 : calc.deduction;
                const cashVal = payout ? Number(payout.cash_paid) || 0 : calc.cashPaid;
                const manualItems = payout ? payoutManualItems(payout) : listManualPurchaseDrafts(emp.id, period);
                const manualTotal = manualPurchaseTotal(manualItems);
                return `<div class="emp-section emp-manual-section${manualItems.length ? ' open' : ''}" id="empManualSection">
                <button type="button" class="emp-manual-toggle" aria-expanded="${manualItems.length ? 'true' : 'false'}" onclick="window.empCardManualPurchaseToggle()">
                    <span class="emp-manual-title">🛒 بنود الشراء</span>
                    <span class="emp-manual-header-total" id="empManualHeaderTotal">${manualTotal > 0 ? 'المجموع ' + money(manualTotal) + ' جنيه' : 'مفيش بنود'}</span>
                    <span class="emp-manual-arrow">▼</span>
                </button>
                <div class="emp-manual-body" id="empManualPurchaseBody">
                    <div class="emp-manual-head"><span class="emp-hint">خصم من المرتب بس، منفصل عن مديونية حساب المشتريات.</span>
                    <button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardManualPurchaseAdd(${emp.id}, ${payout ? payout.id : 'null'})">➕ بند شراء</button></div>
                    <div id="empManualPurchaseRows">${manualItems.map(item => `<div class="emp-manual-row" data-saved="1">
                        <label>المبلغ (جنيه)<input class="emp-manual-amount" type="number" min="0" step="any" value="${item.amount}" readonly oninput="window.empCardPayoutPreview()"></label>
                        <label>البيان<input class="emp-manual-note" value="${esc(item.note)}" placeholder="اشترت إيه؟" readonly></label>
                        <label>تاريخ الشراء<input class="emp-manual-date" type="date" value="${esc(item.date || todayStr())}" readonly></label>
                        <div class="emp-manual-actions">
                            <button type="button" class="emp-btn emp-btn-ghost emp-manual-edit" onclick="window.empCardManualPurchaseEdit(this)">✏️ تعديل</button>
                            <button type="button" class="emp-btn emp-btn-primary emp-manual-save" style="display:none" onclick="window.empCardManualPurchaseSave(this, ${emp.id}, ${payout ? payout.id : 'null'})">💾 حفظ</button>
                            <button type="button" class="emp-btn emp-btn-danger" onclick="window.empCardManualPurchaseRemove(this, ${emp.id}, ${payout ? payout.id : 'null'})">حذف</button>
                        </div>
                    </div>`).join('')}</div>
                    <div class="emp-hint emp-manual-saved" id="empManualSaveStatus"></div>
                </div>
            </div>
            <div class="emp-section emp-fold-section${payout ? ' open' : ''}">
                <button type="button" class="emp-fold-toggle" aria-expanded="${payout ? 'true' : 'false'}" onclick="window.empCardFoldToggle(this)"><span class="emp-fold-title">💵 صرف المرتب وخصم المشتريات — ${esc(period.label)}</span><span class="emp-fold-arrow">▼</span></button>
                <div class="emp-fold-body">
                <div class="emp-totals">
                    <div class="emp-total"><div class="v">${money(payout ? payout.total_due : totalDue)}</div><div class="k">الصافي المستحق قبل خصم المشتريات</div></div>
                    ${(payout ? Number(payout.paid_bonuses) || 0 : calc.paidBonuses) > 0 ? `<div class="emp-total"><div class="v">${money(payout ? payout.paid_bonuses : calc.paidBonuses)}</div><div class="k">مكافآت اتصرفت قبل كده −</div></div>` : ''}
                    <div class="emp-total"><div class="v">${money(calc.debt)}</div><div class="k">مديونية المشتريات قبل الخصم</div></div>
                    <div class="emp-total"><div class="v">${money(deductionVal)}</div><div class="k">خصم المشتريات من الحساب</div></div>
                    <div class="emp-total"><div class="v" id="empManualTotalPreview">${money(manualTotal)}</div><div class="k">بنود شراء يدوية −</div></div>
                    <div class="emp-total approved"><div class="v">${money(cashVal)}</div><div class="k">صافي الكاش ${payout ? 'اللي اتقبض' : 'اللي هيقبضه'}</div></div>
                    <div class="emp-total"><div class="v">${money(Math.max(0, calc.balanceAfter))}</div><div class="k">باقي مديونية المشتريات بعد الخصم</div></div>
                    ${(payout ? Number(payout.amount_owed) || 0 : calc.amountOwed) > 0 ? `<div class="emp-total"><div class="v">${money(payout ? payout.amount_owed : calc.amountOwed)}</div><div class="k">عليه للترحيل</div></div>` : ''}
                </div>
                ${payout ? `<div class="emp-meta" style="margin-top:8px">✅ الفترة دي اتصرفت واتقفلت يوم ${esc(payout.pay_date)}${Number(payout.cash_paid) > 0 && payout.cash_voucher_invoice_id ? ' • سند صرف الكاش #' + esc(payout.cash_voucher_invoice_id) + ' باين في تقرير الحركة اليومية والخزنة' : ''}${Number(payout.purchases_deduction) > 0 && payout.receipt_voucher_invoice_id ? ' • سند تسوية خصم المشتريات #' + esc(payout.receipt_voucher_invoice_id) : ''}. نفس الفترة ما تتصرفش تاني؛ عدّل التسجيل أو احذفه لو فيه غلط، والفترة اللي بعدها تبدأ من صفر: حضور وتأخير وغياب وسلف وبنود شراء جديدة.</div>
                <div style="margin-top:8px"><button type="button" class="emp-btn emp-btn-primary" onclick="window.empCardNextPeriod(${emp.id}, '${esc(period.to)}')">▶️ ابدأ الفترة اللي بعدها من صفر</button></div>` : `<div class="emp-meta" style="margin-top:8px">تسجيل الصرف هيعمل سند صرف بصافي الكاش يبان في تقرير الحركة اليومية والخزنة، وبعده الفترة دي تتقفل واللي بعدها تبدأ من صفر.</div>`}
                <form class="emp-form" style="margin-top:10px" onsubmit="return window.empCardPayoutSave(event, ${emp.id}, ${payout ? payout.id : 'null'})">
                    <label>تاريخ الصرف<input id="empPayoutDate" type="date" required value="${esc(payout ? payout.pay_date : todayStr())}"></label>
                    <label>خصم المشتريات (جنيه)<input id="empPayoutDeduction" type="number" min="0" max="${calc.cap}" step="any" value="${deductionVal}" oninput="window.empCardPayoutPreview()" ${calc.cap > 0 ? '' : 'disabled'}></label>
                    <label>ملاحظة<input id="empPayoutNote" value="${esc(payout ? payout.note || '' : '')}" placeholder="اختياري"></label>
                    <div class="emp-hint" style="align-self:end">أقصى خصم من الحساب <b id="empPayoutCapPreview">${money(calc.cap)}</b> جنيه. صافي الكاش: <b id="empPayoutCashPreview" data-entitlement="${calc.cashEntitlement}" data-debt="${calc.debt}">${money(cashVal)}</b> جنيه.</div>
                    <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">
                        <button type="submit" class="emp-btn emp-btn-primary">${payout ? '💾 حفظ تعديل الصرف' : '💵 تسجيل صرف المرتب'}</button>
                        ${payout ? `<button type="button" class="emp-btn emp-btn-danger" onclick="window.empCardPayoutDelete(${emp.id}, ${payout.id})">حذف تسجيل الصرف</button>` : ''}
                    </div>
                </form>
                </div>
            </div>`;
            })()}

            ${(() => {
                const history = listSalaryPayouts(emp.id);
                return `<div class="emp-section emp-fold-section">
                <button type="button" class="emp-fold-toggle" aria-expanded="false" onclick="window.empCardFoldToggle(this)"><span class="emp-fold-title">📚 سجل الشهور اللي فاتت (${history.length} فترة مصروفة)</span><span class="emp-fold-arrow">▼</span></button>
                <div class="emp-fold-body">
                ${history.length ? `<div class="emp-table-wrap"><table class="emp-table">
                    <tr><th>الفترة</th><th>المستحق</th><th>خصم مشتريات وبنود</th><th>صافي الكاش</th><th>تاريخ الصرف</th><th>إجراء</th></tr>
                    ${history.map(h => {
                        const deductions = roundMoney((Number(h.purchases_deduction) || 0) + (Number(h.manual_purchase_total) || 0));
                        const isCurrent = h.period_from === period.from && h.period_to === period.to;
                        return `<tr class="emp-history-row${isCurrent ? ' emp-history-current' : ''}" onclick="window.empCardOpenPayoutPeriod(${emp.id}, '${esc(h.period_from)}', '${esc(h.period_to)}')">
                        <td>${esc(h.period_label || (h.period_from + ' ← ' + h.period_to))}<br><small>${esc(h.period_from)} ← ${esc(h.period_to)}</small></td>
                        <td>${money(h.total_due)}</td>
                        <td>${deductions ? '− ' + money(deductions) : '—'}</td>
                        <td><b>${money(h.cash_paid)}</b>${Number(h.amount_owed) > 0 ? '<br><small>عليه ' + money(h.amount_owed) + ' للترحيل</small>' : ''}</td>
                        <td>${esc(h.pay_date)}</td>
                        <td><button type="button" class="emp-btn emp-btn-ghost" onclick="event.stopPropagation();window.empCardOpenPayoutPeriod(${emp.id}, '${esc(h.period_from)}', '${esc(h.period_to)}')">فتح</button>
                        <button type="button" class="emp-btn emp-btn-ghost" onclick="event.stopPropagation();window.empCardPrintPayoutPeriod(${emp.id}, '${esc(h.period_from)}', '${esc(h.period_to)}')">🖨️ ورقة</button></td>
                    </tr>`; }).join('')}
                </table></div>
                <div class="emp-meta" style="margin-top:8px">دوس على أي فترة تفتح تفاصيلها، وبيانات الشهور القديمة محفوظة زي ما هي.</div>`
                : '<div class="emp-meta">لسه مفيش فترة مصروفة. أول ما تسجل صرف مرتب هتظهر هنا.</div>'}
                </div>
            </div>`;
            })()}

            <div class="emp-section">
                <div class="emp-section-head"><div class="emp-section-title">السلف والمكافآت</div>
                <button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardAdjustmentForm(${emp.id})">➕ سلفة / مكافأة</button></div>
                <div id="empAdjustmentForm"></div>
                ${adj.list.length ? `<div class="emp-table-wrap"><table class="emp-table">
                    <tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>سند الصرف</th><th>ملاحظة</th><th>إجراء</th></tr>
                    ${adj.list.map(a => `<tr>
                        <td>${esc(a.adj_date)}</td>
                        <td>${a.adj_type === 'bonus' ? 'مكافأة +' : 'سلفة −'}</td>
                        <td>${money(Math.abs(Number(a.amount) || 0))}</td>
                        <td>${a.voucher_invoice_id ? '#' + esc(a.voucher_invoice_id) : '—'}</td>
                        <td>${esc(a.note || '—')}</td>
                        <td><button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardAdjustmentForm(${emp.id}, ${a.id})">تعديل</button>
                        <button type="button" class="emp-btn emp-btn-danger" onclick="window.empCardAdjustmentDelete(${emp.id}, ${a.id})">حذف</button></td>
                    </tr>`).join('')}
                </table></div>` : '<div class="emp-meta">مفيش سلف أو مكافآت في الفترة دي.</div>'}
            </div>

            ${pay.monthlyBreakdown.length ? `<div class="emp-section"><div class="emp-section-title">تفاصيل الشهور</div>
            <div class="emp-table-wrap"><table class="emp-table">
                <tr><th>الشهر</th><th>حاضر</th><th>غياب</th><th>إجمالي تأخير الشهر</th><th>اشتغل</th><th>دخول / خروج</th><th>المعتمد</th><th>عمولة</th><th>مكافآت +</th><th>سلف −</th><th>الصافي</th></tr>
                ${pay.monthlyBreakdown.map(m => `<tr>
                    <td>${esc(m.ym)}</td><td>${m.pay.rep.presentDays}</td><td>${m.pay.rep.absentDays}</td>
                    <td>${m.pay.rep.lateTotal} دقيقة</td><td>${fmtHours(m.pay.rep.workedMinutes)}</td>
                    <td>${m.pay.rep.checkInCount} / ${m.pay.rep.checkOutCount}</td>
                    <td>${money(m.pay.rep.approvedTotal)}</td><td>${money(m.pay.sales.commission)}</td>
                    <td>${money(m.pay.adj.bonuses)}</td><td>${money(m.pay.adj.advances)}</td>
                    <td><b>${money(m.pay.totalDue)}</b>${m.pay.amountOwed > 0 ? '<br><small>عليه ' + money(m.pay.amountOwed) + ' للترحيل</small>' : ''}</td>
                </tr>`).join('')}
            </table></div></div>` : `<div class="emp-section" id="empDaysSection"><div class="emp-days-head"><div class="emp-section-title">أيام الفترة</div><button type="button" class="emp-btn emp-btn-primary" onclick="window.empCardPrintDays(${emp.id})">🖨️ طباعة الجدول</button></div>
            <div class="emp-schedule-line">${esc(scheduleLine(emp))}</div>
            ${lastSavedAttendance && String(lastSavedAttendance.empId) === String(emp.id) && lastSavedAttendance.date >= period.from && lastSavedAttendance.date <= period.to
                ? `<div class="emp-saved-banner">✅ اتحفظ يوم ${esc(lastSavedAttendance.date)} ${esc(lastSavedAttendance.label)} — الصف مميز تحت في الجدول.</div>` : ''}
            <div class="emp-table-wrap"><table class="emp-table emp-days-table">
                <tr><th>التاريخ</th><th>اليوم</th><th>الحالة</th><th class="emp-col-periods">فترات الحضور</th><th>تأخير اليوم</th><th>خصم</th><th>مشتريات</th><th>سلفة</th></tr>
                ${(() => { const dm = dayMoneyByDate(emp, period); return rep.days.map(d => { const m = dm.byDate[d.date] || {}; return `<tr id="empDay-${esc(d.date)}" class="${dayRowClass(d.status)}${lastSavedAttendance && String(lastSavedAttendance.empId) === String(emp.id) && lastSavedAttendance.date === d.date ? ' emp-day-saved' : ''}">
                    <td>${esc(d.date)}</td><td>${DAY_NAMES[d.dow]}</td>
                    <td>${esc(d.statusText || d.status)}</td>
                    <td class="emp-col-periods">${esc(d.periodsText || '—')}</td>
                    <td>${d.late ? d.late + ' دقيقة' : '—'}</td>
                    <td>${deductionText(d)}</td>
                    <td>${m.purchases ? money(m.purchases) : '—'}</td>
                    <td>${m.advance ? money(m.advance) : '—'}</td>
                </tr>`; }).join('') +
                deductionTotalsRows(rep, dm, 'emp-days-total', salaryRemainingBreakdown(emp, period, pay)); })()}
            </table></div></div>`}
            ${!pay.monthlyBreakdown.length && Number(sales.pct) > 0 && sales.list.length ? `<div class="emp-section"><div class="emp-section-title">فواتير العمولة</div>
            <div class="emp-table-wrap"><table class="emp-table">
                <tr><th>فاتورة بيع</th><th>التاريخ</th><th>العميل</th><th>الإجمالي</th></tr>
                ${sales.list.map(inv => `<tr><td>#${esc(inv.invoiceId)}</td><td>${esc(inv.date)}</td><td>${esc(inv.partner || 'عميل نقدي')}</td><td>${money(inv.total)}</td></tr>`).join('')}
            </table></div></div>` : ''}
        </div>`;
        if (typeof window.empCardManual === 'function') window.empCardManual(id);
        if (typeof window.empCardBulk === 'function') window.empCardBulk(id);
        const savedRow = lastSavedAttendance && String(lastSavedAttendance.empId) === String(id)
            ? document.getElementById('empDay-' + lastSavedAttendance.date) : null;
        if (savedRow && savedRow.scrollIntoView) savedRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
        else box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };

    window.empCardManualStatusChange = function () {
        const checked = document.querySelector('input[name="empMStatus"]:checked');
        const present = !checked || checked.value === 'present';
        ['empMIn', 'empMOut', 'empMRecord'].forEach(elId => {
            const el = document.getElementById(elId);
            if (el) el.disabled = !present;
        });
    };
    window.empCardManual = function (id, dateValue, recordValue) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        const box = document.getElementById('empManualForm');
        if (!box) return;
        const date = dateValue || todayStr();
        const dayRows = attendanceRows(id, date);
        const presentRows = dayRows.filter(r => r.status === 'present' && r.check_in);
        const selected = recordValue != null ? String(recordValue)
            : (presentRows.length ? String(presentRows[presentRows.length - 1].id) : 'new');
        const selectedRow = presentRows.find(r => String(r.id) === selected) || null;
        const dayStatus = presentRows.length ? 'present'
            : (dayRows.some(r => r.status === 'leave') ? 'leave'
            : (dayRows.some(r => r.status === 'absent') ? 'absent' : 'present'));
        const empForDay = getEmp(id) || {};
        const lateToday = presentRows.length
            ? lateCalc(empForDay, presentRows.slice().sort((a, b) =>
                String(a.check_in).localeCompare(String(b.check_in)))[0].check_in, date).late
            : 0;
        const fridayPrefill = !selectedRow && dateDow(date) === 5 && fridayShift(empForDay)
            ? { inn: shiftStartFor(empForDay, date), out: shiftEndFor(empForDay, date) } : null;
        box.innerHTML = `<form onsubmit="return window.empCardManualSave(event, ${id})">
            <div class="emp-status-pills" role="radiogroup" aria-label="حالة اليوم">
                <label><input type="radio" name="empMStatus" value="present" onchange="window.empCardManualStatusChange()" ${dayStatus === 'present' ? 'checked' : ''}> حاضر</label>
                <label><input type="radio" name="empMStatus" value="absent" onchange="window.empCardManualStatusChange()" ${dayStatus === 'absent' ? 'checked' : ''}> غايب</label>
                <label><input type="radio" name="empMStatus" value="leave" onchange="window.empCardManualStatusChange()" ${dayStatus === 'leave' ? 'checked' : ''}> إجازة</label>
            </div>
            <div class="emp-att-grid">
                <label>التاريخ<input id="empMDate" type="date" required value="${esc(date)}" onchange="window.empCardManual(${id}, this.value)"></label>
                <label>الفترة<select id="empMRecord" onchange="window.empCardManual(${id}, document.getElementById('empMDate').value, this.value)" ${dayStatus !== 'present' ? 'disabled' : ''}>
                    ${presentRows.map((r, i) => `<option value="${r.id}" ${String(r.id) === selected ? 'selected' : ''}>فترة ${i + 1}: ${esc(fmtTime12(r.check_in))} ← ${esc(r.check_out ? fmtTime12(r.check_out) : 'لسه شغال')}</option>`).join('')}
                    <option value="new" ${selected === 'new' ? 'selected' : ''}>➕ فترة جديدة</option>
                </select></label>
                <label>وقت الدخول<input id="empMIn" type="time" value="${esc(selectedRow ? selectedRow.check_in || '' : (fridayPrefill ? fridayPrefill.inn : ''))}" ${dayStatus !== 'present' ? 'disabled' : ''}></label>
                <label>وقت الخروج<input id="empMOut" type="time" value="${esc(selectedRow ? selectedRow.check_out || '' : (fridayPrefill ? fridayPrefill.out : ''))}" ${dayStatus !== 'present' ? 'disabled' : ''}></label>
            </div>
            ${fridayPrefill ? `<div class="emp-meta" style="margin-top:8px">الجمعة بميعادها الخاص: حضور ${esc(fmtTime12(fridayPrefill.inn))} وخروج ${esc(fmtTime12(fridayPrefill.out))}.</div>` : ''}
            ${presentRows.length ? `<div class="emp-meta" style="margin-top:8px">فترات اليوم: ${esc(attendancePeriodsText(presentRows))} • تأخير اليوم: ${lateToday} دقيقة</div>` : ''}
            <div class="emp-actions">
                <button type="submit" class="emp-btn emp-btn-primary">💾 حفظ مباشر</button>
                ${selectedRow ? `<button type="button" class="emp-btn emp-btn-danger" onclick="window.empCardManualDelete(${id}, '${esc(date)}', ${selectedRow.id})">حذف الفترة دي</button>` : ''}
            </div>
        </form>`;
    };
    window.empCardManualDelete = function (id, date, recordId) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        if (!confirm('حذف فترة الحضور دي؟')) return;
        const emp = getEmp(id); if (!emp) return;
        deleteAttendancePeriod(emp, date, recordId);
        renderList();
        window.empCardDetail(id);
        window.empCardManual(id, date);
    };
    window.empCardManualSave = function (ev, id) {
        ev.preventDefault();
        if (!requireEmployeeCardAccess() || !requireManager()) return false;
        const emp = getEmp(id); if (!emp) return false;
        const date = document.getElementById('empMDate').value;
        const checked = document.querySelector('input[name="empMStatus"]:checked');
        const statusEl = document.getElementById('empMStatus');
        const status = checked ? checked.value : (statusEl ? statusEl.value : 'present');
        const recordEl = document.getElementById('empMRecord');
        const recordValue = recordEl ? recordEl.value : 'new';
        const inn = document.getElementById('empMIn').value || null;
        const out = document.getElementById('empMOut').value || null;
        if (!date) return false;
        if (status === 'present' && !inn) { alert('اكتب وقت الدخول أو اختر غايب/إجازة.'); return false; }
        if (status !== 'present' && attendanceRows(id, date).some(r => r.status === 'present' && r.check_in) &&
            !confirm((status === 'leave' ? 'إجازة' : 'غياب') + ' اليوم كله هيمسح فترات الحضور المسجلة في اليوم ده. أكمل؟')) return false;
        if (status === 'present' && inn && out && timeToMin(out) <= timeToMin(inn) &&
            !confirm('الخروج قبل الدخول أو زيه، هيتحسب وردية ليلية لليوم اللي بعده. أكمل؟')) return false;
        const saved = saveAttendance(emp, date, inn, out, status, 'تعديل المدير',
            status === 'present' && recordValue !== 'new' ? recordValue : null);
        if (!saved) { alert('فيه وردية مفتوحة أصلاً، اقفلها أو عدّلها هي بدل ما تعمل فترة مفتوحة تانية.'); return false; }
        lastSavedAttendance = { empId: id, date, status,
            label: status === 'absent' ? 'غايب' : (status === 'leave' ? 'إجازة' : 'حاضر') };
        renderList();
        if (currentDetailPeriod && (date < currentDetailPeriod.from || date > currentDetailPeriod.to)) {
            window.empCardDetail(id, monthPeriod(date.slice(0, 7)));
        } else window.empCardDetail(id);
        window.empCardManual(id, date, status === 'present' && recordValue !== 'new' ? recordValue : undefined);
        return false;
    };


    function bulkDefaultOut(emp) {
        const inn = timeToMin(emp.shift_start || '09:00');
        const hours = Number(emp.work_hours) > 0 ? Math.min(24, Number(emp.work_hours)) : 8;
        const out = ((inn === null ? 540 : inn) + Math.round(hours * 60)) % (24 * 60);
        return String(Math.floor(out / 60)).padStart(2, '0') + ':' + String(out % 60).padStart(2, '0');
    }
    window.empCardBulk = function (id) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        const box = document.getElementById('empBulkForm');
        const emp = getEmp(id);
        if (!box || !emp) return;
        const period = currentDetailPeriod || monthPeriod(todayStr().slice(0, 7));
        const to = period.to > todayStr() ? todayStr() : period.to;
        const offName = parseInt(emp.weekly_off_day, 10) >= 0 ? DAY_NAMES[parseInt(emp.weekly_off_day, 10)] : 'مفيش';
        box.innerHTML = `<form onsubmit="return window.empCardBulkSave(event, ${id})">
            <div class="emp-att-grid">
                <label>من تاريخ<input id="empBulkFrom" type="date" required value="${esc(period.from)}" onchange="window.empCardBulkPreview(${id})"></label>
                <label>إلى تاريخ<input id="empBulkTo" type="date" required value="${esc(to)}" onchange="window.empCardBulkPreview(${id})"></label>
                <label>وقت الدخول<input id="empBulkIn" type="time" required value="${esc(emp.shift_start || '09:00')}" onchange="window.empCardBulkPreview(${id})"></label>
                <label>وقت الخروج<input id="empBulkOut" type="time" required value="${esc(bulkDefaultOut(emp))}" onchange="window.empCardBulkPreview(${id})"></label>
                <label class="emp-check emp-check-box"><input id="empBulkIncludeOff" type="checkbox" onchange="window.empCardBulkPreview(${id})"><span class="emp-check-txt">سجّل الإجازة الأسبوعية (${esc(offName)}) برضه</span><button type="button" class="emp-help-btn" aria-label="شرح الإجازة الأسبوعية" onclick="return window.empCardBulkHelp('off','${esc(offName)}',event)">؟</button></label>
                <label class="emp-check emp-check-box"><input id="empBulkReplace" type="checkbox" onchange="window.empCardBulkPreview(${id})"><span class="emp-check-txt">استبدال الأيام المسجلة</span><button type="button" class="emp-help-btn" aria-label="شرح استبدال الأيام المسجلة" onclick="return window.empCardBulkHelp('replace','',event)">؟</button></label>
            </div>
            <div class="emp-meta" id="empBulkPreview" style="margin-top:10px"></div>
            <div class="emp-actions">
                <button type="submit" class="emp-btn emp-btn-primary">💾 تسجيل الأيام دي حاضر</button>
            </div>
        </form>`;
        window.empCardBulkPreview(id);
    };
    // شرح مبسط للمربعين من نافذة التطبيق نفسه، والدوس على ؟ ما يعلّمش على المربع.
    window.empCardBulkHelp = function (kind, offName, ev) {
        if (ev) { ev.preventDefault(); ev.stopPropagation(); }
        const old = document.getElementById('empBulkHelpOverlay');
        if (old) old.remove();
        const isOff = kind === 'off';
        const title = isOff ? 'سجّل الإجازة الأسبوعية برضه' : 'استبدال الأيام المسجلة';
        const text = isOff
            ? 'لو علّمت صح: يوم الإجازة الأسبوعية (' + esc(offName || 'الجمعة') + ') هيتسجل حاضر برضه زي باقي الأيام.<br>لو ما علّمتش: يوم الإجازة هيتخطى ومش هيتسجل.<br><b>مثال:</b> الفترة فيها جمعة والموظفة اشتغلتها فعلاً، علّم صح عشان تتسجل.'
            : 'لو علّمت صح: الأيام المسجلة قبل كده في الفترة دي هتتكتب فوقها بالمواعيد الجديدة اللي اخترتها.<br>لو ما علّمتش: الأيام المسجلة هتتخطى وتفضل زي ما هي.<br><b>مثال:</b> يوم مسجل دخوله ' + fmtTime12('10:00') + ' وانت مسجل الفترة دخول ' + fmtTime12('09:00') + '، بالاستبدال هيبقى ' + fmtTime12('09:00') + '، ومن غيره يفضل ' + fmtTime12('10:00') + '.';
        const ov = document.createElement('div');
        ov.id = 'empBulkHelpOverlay';
        ov.innerHTML = '<div class="emp-attendance-card" role="dialog" aria-modal="true" aria-label="' + title + '">' +
            '<div class="emp-attendance-icon" aria-hidden="true">؟</div>' +
            '<h3 class="emp-attendance-title">' + title + '</h3>' +
            '<p class="emp-attendance-text">' + text + '</p>' +
            '<div class="emp-attendance-actions"><button type="button" class="emp-btn emp-btn-primary" data-emp-help-close="1">فهمت</button></div></div>';
        document.body.appendChild(ov);
        ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
        const closeBtn = ov.querySelector('[data-emp-help-close]');
        if (closeBtn) { closeBtn.addEventListener('click', () => ov.remove()); closeBtn.focus(); }
        return false;
    };
    window.empCardBulkPreview = function (id) {
        const emp = getEmp(id);
        const box = document.getElementById('empBulkPreview');
        if (!emp || !box) return null;
        const plan = bulkAttendancePlan(emp,
            document.getElementById('empBulkFrom').value,
            document.getElementById('empBulkTo').value, {
                includeWeeklyOff: document.getElementById('empBulkIncludeOff').checked,
                replaceExisting: document.getElementById('empBulkReplace').checked
            });
        if (!plan) { box.textContent = 'اختار فترة صح، من تاريخ قبل إلى تاريخ.'; return null; }
        if (plan.error) { box.textContent = plan.error; return plan; }
        box.innerHTML = 'هيتسجل <b>' + plan.willSave + ' يوم</b> حاضر' +
            (plan.replaceDays.length ? ' (منهم ' + plan.replaceDays.length + ' استبدال)' : '') +
            ' • إجازة أسبوعية هتتخطى: <b>' + plan.weeklySkipped + '</b>' +
            ' • مسجل قبل كده وهيتخطى: <b>' + plan.existingSkipped + '</b>' +
            (plan.fridayWorkDays ? ' • جمعة بميعادها الخاص: <b>' + plan.fridayWorkDays + ' يوم</b>' : '');
        return plan;
    };
    window.empCardBulkSave = function (ev, id) {
        ev.preventDefault();
        if (!requireEmployeeCardAccess() || !requireManager()) return false;
        const emp = getEmp(id); if (!emp) return false;
        const from = document.getElementById('empBulkFrom').value;
        const to = document.getElementById('empBulkTo').value;
        const inn = document.getElementById('empBulkIn').value;
        const out = document.getElementById('empBulkOut').value;
        if (!from || !to || !inn || !out) { alert('كمّل الفترة ووقت الدخول والخروج.'); return false; }
        if (timeToMin(out) <= timeToMin(inn) &&
            !confirm('الخروج قبل الدخول أو زيه، هيتحسب وردية ليلية لليوم اللي بعده. أكمل؟')) return false;
        const plan = window.empCardBulkPreview(id);
        if (!plan || plan.error) { alert(plan && plan.error ? plan.error : 'اختار فترة صح.'); return false; }
        if (!plan.willSave) { alert('مفيش أيام جديدة تتسجل في الفترة دي.'); return false; }
        if (!confirm('تسجيل ' + plan.willSave + ' يوم حاضر لـ' + emp.name + ' من ' + from + ' إلى ' + to + '؟')) return false;
        try {
            saveBulkAttendance(emp, from, to, inn, out, {
                includeWeeklyOff: document.getElementById('empBulkIncludeOff').checked,
                replaceExisting: document.getElementById('empBulkReplace').checked
            });
        } catch (e) {
            console.error('[EmployeeCard bulk attendance]', e);
            alert('ما قدرناش نسجل الأيام، فما اتسجلش حاجة. جرّب تاني.');
            return false;
        }
        renderList();
        window.empCardDetail(id);
        return false;
    };

    window.empCardAdjustmentForm = function (empId, adjId) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        const box = document.getElementById('empAdjustmentForm');
        if (!box) return;
        let adj = { adj_date: todayStr(), adj_type: 'advance', amount: '', note: '' };
        if (adjId) {
            const rows = query('SELECT * FROM employee_adjustments WHERE id = ? AND employee_id = ?;', [adjId, empId]);
            if (rows.length) adj = rows[0];
        }
        box.innerHTML = `<form class="emp-form" onsubmit="return window.empCardAdjustmentSave(event, ${empId}, ${adjId || 'null'})">
            <label>النوع<select id="empAdjType" required>
                <option value="advance" ${adj.adj_type !== 'bonus' ? 'selected' : ''}>سلفة (تتخصم)</option>
                <option value="bonus" ${adj.adj_type === 'bonus' ? 'selected' : ''}>مكافأة (تتزود)</option>
            </select></label>
            <label>التاريخ<input id="empAdjDate" type="date" required value="${esc(adj.adj_date)}"></label>
            <label>المبلغ (جنيه)<input id="empAdjAmount" type="number" min="0.01" step="any" required value="${esc(adj.amount)}" placeholder="مثال: 500"></label>
            <label>ملاحظة<input id="empAdjNote" value="${esc(adj.note || '')}" placeholder="سبب السلفة أو المكافأة"></label>
            <div class="emp-hint" style="align-self:end">سند صرف في اليومية والخزينة${adj.voucher_invoice_id ? ' (سند #' + esc(adj.voucher_invoice_id) + ')' : ''}.</div>
            <div style="display:flex;gap:8px;align-items:end">
                <button type="submit" class="emp-btn emp-btn-primary">💾 حفظ</button>
                <button type="button" class="emp-btn emp-btn-ghost" onclick="document.getElementById('empAdjustmentForm').innerHTML=''">إلغاء</button>
            </div>
        </form>`;
        const amount = document.getElementById('empAdjAmount'); if (amount) amount.focus();
    };
    window.empCardAdjustmentSave = function (ev, empId, adjId) {
        ev.preventDefault();
        if (!requireEmployeeCardAccess() || !requireManager()) return false;
        const type = document.getElementById('empAdjType').value === 'bonus' ? 'bonus' : 'advance';
        const date = document.getElementById('empAdjDate').value;
        const amount = Math.abs(parseFloat(document.getElementById('empAdjAmount').value) || 0);
        const note = document.getElementById('empAdjNote').value.trim() || null;
        if (!date || !(amount > 0)) { alert('اكتب التاريخ ومبلغ أكبر من صفر.'); return false; }
        // سند صرف جديد يخضع لنفس حد الباقة زي أي سند صرف، وتعديل سند موجود لا.
        const before = adjId
            ? query('SELECT voucher_key FROM employee_adjustments WHERE id = ? AND employee_id = ?;', [adjId, empId])[0]
            : null;
        if ((!before || !before.voucher_key) && typeof window.enforceSubscriptionCheck === 'function' &&
            !window.enforceSubscriptionCheck('disbursement')) return false;
        try {
            saveAdjustmentRecord(empId, adjId, { type, date, amount, note });
        } catch (e) {
            console.error('[EmployeeCard adjustment save]', e);
            alert('ما قدرناش نحفظ السلفة/المكافأة وسند صرفها مع بعض، فما اتحفظش حاجة. جرّب تاني.');
            return false;
        }
        renderList();
        window.empCardDetail(empId, date.slice(0, 7));
        return false;
    };
    window.empCardAdjustmentDelete = function (empId, adjId) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        if (!confirm('حذف السلفة / المكافأة دي وسند صرفها من اليومية والخزينة؟')) return;
        try {
            deleteAdjustmentRecord(empId, adjId);
        } catch (e) {
            console.error('[EmployeeCard adjustment delete]', e);
            alert('ما قدرناش نحذف السجل وسنده مع بعض، فما اتحذفش حاجة. جرّب تاني.');
            return;
        }
        renderList();
        window.empCardDetail(empId);
    };

    function collectManualPurchaseItems() {
        const rows = document.querySelectorAll ? document.querySelectorAll('.emp-manual-row') : [];
        return Array.from(rows || []).map(row => {
            const dateEl = row.querySelector('.emp-manual-date');
            return {
                amount: parseFloat(row.querySelector('.emp-manual-amount').value) || 0,
                note: row.querySelector('.emp-manual-note').value.trim(),
                date: dateEl && dateEl.value ? dateEl.value : todayStr()
            };
        }).filter(item => item.amount > 0 || item.note);
    }
    window.empCardManualPurchaseToggle = function (forceOpen) {
        const section = document.getElementById('empManualSection');
        if (!section || !section.classList) return;
        const open = typeof forceOpen === 'boolean' ? forceOpen : !section.classList.contains('open');
        if (open) section.classList.add('open'); else section.classList.remove('open');
        const toggle = section.querySelector ? section.querySelector('.emp-manual-toggle') : null;
        if (toggle && toggle.setAttribute) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    function setManualRowEditing(row, editing) {
        if (!row) return;
        row.setAttribute('data-saved', editing ? '0' : '1');
        row.querySelectorAll('input').forEach(input => { input.readOnly = !editing; });
        const editBtn = row.querySelector('.emp-manual-edit');
        const saveBtn = row.querySelector('.emp-manual-save');
        if (editBtn) editBtn.style.display = editing ? 'none' : '';
        if (saveBtn) saveBtn.style.display = editing ? '' : 'none';
    }
    function persistManualPurchaseItems(empId, payoutId) {
        const emp = getEmp(empId); if (!emp) throw new Error('الموظف مش موجود');
        const period = currentDetailId === empId && currentDetailPeriod
            ? currentDetailPeriod : normalizePeriod(null, emp);
        const raw = collectManualPurchaseItems();
        if (raw.some(item => !(item.amount > 0))) throw new Error('اكتب مبلغ كل بند شراء أو احذف البند الفاضي.');
        const items = normalizeManualPurchaseItems(raw);
        if (payoutId) {
            const deductionEl = document.getElementById('empPayoutDeduction');
            const dateEl = document.getElementById('empPayoutDate');
            const noteEl = document.getElementById('empPayoutNote');
            const payout = getSalaryPayout(empId, period);
            updateSalaryPayoutRecord(empId, payoutId, {
                payDate: dateEl && dateEl.value ? dateEl.value : (payout && payout.pay_date),
                deduction: deductionEl && !deductionEl.disabled ? parseFloat(deductionEl.value) || 0 : 0,
                manualItems: items,
                note: noteEl ? noteEl.value.trim() || null : (payout && payout.note)
            });
        } else {
            saveManualPurchaseDrafts(empId, period, items);
        }
        const status = document.getElementById('empManualSaveStatus');
        if (status) status.textContent = '✅ اتحفظ في قاعدة البيانات';
        window.empCardPayoutPreview();
        return items;
    }
    window.empCardManualPurchaseAdd = function (empId, payoutId) {
        const wrap = document.getElementById('empManualPurchaseRows');
        if (!wrap) return;
        window.empCardManualPurchaseToggle(true);
        const row = document.createElement('div');
        row.className = 'emp-manual-row';
        row.setAttribute('data-saved', '0');
        row.innerHTML = '<label>المبلغ (جنيه)<input class="emp-manual-amount" type="number" min="0" step="any" placeholder="0" oninput="window.empCardPayoutPreview()"></label>' +
            '<label>البيان<input class="emp-manual-note" placeholder="اشترت إيه؟"></label>' +
            '<label>تاريخ الشراء<input class="emp-manual-date" type="date" value="' + todayStr() + '"></label>' +
            '<div class="emp-manual-actions">' +
            '<button type="button" class="emp-btn emp-btn-ghost emp-manual-edit" style="display:none" onclick="window.empCardManualPurchaseEdit(this)">✏️ تعديل</button>' +
            '<button type="button" class="emp-btn emp-btn-primary emp-manual-save" onclick="window.empCardManualPurchaseSave(this, ' + (empId || 'null') + ', ' + (payoutId || 'null') + ')">💾 حفظ</button>' +
            '<button type="button" class="emp-btn emp-btn-danger" onclick="window.empCardManualPurchaseRemove(this, ' + (empId || 'null') + ', ' + (payoutId || 'null') + ')">حذف</button></div>';
        wrap.appendChild(row);
        const amount = row.querySelector('.emp-manual-amount');
        if (amount && amount.focus) amount.focus();
    };
    window.empCardManualPurchaseEdit = function (btn) {
        const row = btn && btn.closest ? btn.closest('.emp-manual-row') : null;
        setManualRowEditing(row, true);
        const amount = row && row.querySelector('.emp-manual-amount');
        if (amount && amount.focus) amount.focus();
    };
    window.empCardManualPurchaseSave = function (btn, empId, payoutId) {
        const row = btn && btn.closest ? btn.closest('.emp-manual-row') : null;
        try {
            persistManualPurchaseItems(empId, payoutId);
        } catch (e) {
            alert(e && e.message ? e.message : 'ما قدرناش نحفظ بند الشراء في قاعدة البيانات، جرّب تاني.');
            return;
        }
        document.querySelectorAll('.emp-manual-row').forEach(r => setManualRowEditing(r, false));
        if (row) setManualRowEditing(row, false);
    };
    window.empCardManualPurchaseRemove = function (btn, empId, payoutId) {
        const row = btn && btn.closest ? btn.closest('.emp-manual-row') : null;
        if (!row) return;
        const wasSaved = row.getAttribute('data-saved') === '1';
        row.remove();
        if (wasSaved && empId) {
            try { persistManualPurchaseItems(empId, payoutId); }
            catch (e) { alert(e && e.message ? e.message : 'ما قدرناش نحذف بند الشراء من قاعدة البيانات، جرّب تاني.'); }
        } else {
            window.empCardPayoutPreview();
        }
    };
    window.empCardPayoutPreview = function () {
        const input = document.getElementById('empPayoutDeduction');
        const preview = document.getElementById('empPayoutCashPreview');
        if (!preview) return;
        const entitlement = Number(preview.getAttribute('data-entitlement')) || 0;
        const debt = Number(preview.getAttribute('data-debt')) || 0;
        const manualTotal = manualPurchaseTotal(collectManualPurchaseItems());
        const cap = Math.min(debt, Math.max(0, entitlement - manualTotal));
        let deduction = 0;
        if (input) {
            input.max = cap;
            input.disabled = !(cap > 0);
            deduction = Math.min(cap, Math.max(0, parseFloat(input.value) || 0));
            if ((parseFloat(input.value) || 0) > cap) input.value = deduction;
        }
        const capPreview = document.getElementById('empPayoutCapPreview');
        if (capPreview) capPreview.textContent = money(cap);
        const manualPreview = document.getElementById('empManualTotalPreview');
        if (manualPreview) manualPreview.textContent = money(manualTotal);
        const manualHeader = document.getElementById('empManualHeaderTotal');
        if (manualHeader) manualHeader.textContent = manualTotal > 0 ? 'المجموع ' + money(manualTotal) + ' جنيه' : 'مفيش بنود';
        preview.textContent = money(Math.max(0, entitlement - deduction - manualTotal));
    };
    window.empCardPayoutSave = function (ev, empId, payoutId) {
        ev.preventDefault();
        if (!requireEmployeeCardAccess() || !requireManager()) return false;
        const emp = getEmp(empId); if (!emp) return false;
        const period = currentDetailId === empId && currentDetailPeriod
            ? currentDetailPeriod : normalizePeriod(null, emp);
        const deductionEl = document.getElementById('empPayoutDeduction');
        const manualRaw = collectManualPurchaseItems();
        if (manualRaw.some(item => !(item.amount > 0))) { alert('اكتب مبلغ كل بند شراء أو احذف البند الفاضي.'); return false; }
        const data = {
            payDate: document.getElementById('empPayoutDate').value,
            deduction: deductionEl && !deductionEl.disabled ? parseFloat(deductionEl.value) || 0 : 0,
            manualItems: normalizeManualPurchaseItems(manualRaw),
            note: document.getElementById('empPayoutNote').value.trim() || null
        };
        if (!data.payDate) { alert('اكتب تاريخ الصرف.'); return false; }
        if (!payoutId) {
            const calc = salaryPayoutCalc(emp, period, data.deduction, data.manualItems);
            const msg = 'تسجيل صرف مرتب ' + period.label + '؟\n' +
                'صافي الكاش اللي هيقبضه: ' + money(calc.cashPaid) + ' جنيه' +
                (calc.deduction > 0 ? '\nخصم مشتريات من حسابه: ' + money(calc.deduction) + ' جنيه، والباقي عليه ' + money(Math.max(0, calc.balanceAfter)) + ' جنيه' : '') +
                (calc.manualTotal > 0 ? '\nبنود شراء يدوية: ' + money(calc.manualTotal) + ' جنيه' : '') +
                (calc.amountOwed > 0 ? '\nعليه للترحيل: ' + money(calc.amountOwed) + ' جنيه' : '') +
                '\nهيتسجل سند صرف بصافي الكاش في تقرير الحركة اليومية والخزنة، والفترة دي تتقفل واللي بعدها تبدأ من صفر.';
            if (!confirm(msg)) return false;
            if (calc.cashPaid > 0 && typeof window.enforceSubscriptionCheck === 'function' &&
                !window.enforceSubscriptionCheck('disbursement')) return false;
            if (calc.deduction > 0 && typeof window.enforceSubscriptionCheck === 'function' &&
                !window.enforceSubscriptionCheck('receipt')) return false;
        }
        try {
            if (payoutId) updateSalaryPayoutRecord(empId, payoutId, data);
            else saveSalaryPayoutRecord(empId, period, data);
            saveManualPurchaseDrafts(empId, period, []);
        } catch (e) {
            console.error('[EmployeeCard payout save]', e);
            alert(e && e.message ? e.message : 'ما قدرناش نسجل صرف المرتب وسنداته مع بعض، فما اتحفظش حاجة. جرّب تاني.');
            return false;
        }
        renderList();
        window.empCardDetail(empId, period);
        return false;
    };
    // بعد قفل فترة بالصرف: الفترة اللي بعدها شهر جديد يبدأ من صفر،
    // لأن الحضور والسلف وبنود الشراء كلها مربوطة بفترتها.
    window.empCardNextPeriod = function (empId, periodTo) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        const base = /^\d{4}-\d{2}-\d{2}$/.test(periodTo || '') ? periodTo : todayStr();
        const d = parseDateStr(addDaysStr(base, 1));
        const next = monthPeriod(d.getFullYear() + '-' + pad(d.getMonth() + 1));
        renderList();
        window.empCardDetail(empId, next);
    };
    window.empCardPayoutDelete = function (empId, payoutId) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        if (!confirm('حذف تسجيل صرف المرتب ده وسند صرف الكاش وسند تسوية خصم المشتريات؟ الحساب والخزنة هيرجعوا زي ما كانوا قبل الصرف.')) return;
        const empForDraft = getEmp(empId);
        const periodForDraft = currentDetailId === empId && currentDetailPeriod
            ? currentDetailPeriod : (empForDraft ? normalizePeriod(null, empForDraft) : null);
        const payoutForDraft = periodForDraft ? getSalaryPayout(empId, periodForDraft) : null;
        const manualForDraft = payoutForDraft ? payoutManualItems(payoutForDraft) : [];
        try {
            deleteSalaryPayoutRecord(empId, payoutId);
            if (periodForDraft) saveManualPurchaseDrafts(empId, periodForDraft, manualForDraft);
        } catch (e) {
            console.error('[EmployeeCard payout delete]', e);
            alert('ما قدرناش نحذف تسجيل الصرف وسنداته مع بعض، فما اتحذفش حاجة. جرّب تاني.');
            return;
        }
        renderList();
        window.empCardDetail(empId);
    };

    function openPrintWindow(title, bodyHtml, options) {
        // فاتورة مرتبات الموظفين أعمدتها كتير فبتطبع PDF عرض (landscape) تلقائياً
        // عشان الكلام ما يتكسّرش، والمدير يقدر يختار الطباعة العادية لو عايز.
        const landscape = !!(options && options.orientation === 'landscape');
        const w = window.open('', '_blank');
        if (!w) { alert('المتصفح منع نافذة الطباعة، اسمح بالنوافذ المنبثقة وجرّب تاني.'); return false; }
        w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
            <title>${esc(title)}</title>
            <style>*{box-sizing:border-box}body{font-family:Cairo,Tahoma,sans-serif;padding:14px;color:#0f172a;line-height:1.6;font-size:16px}
            table{width:100%;border-collapse:collapse;font-size:15.5px;margin:6px 0 14px;font-variant-numeric:tabular-nums}th,td{border:1.5px solid #64748b;padding:8px 7px;text-align:center;line-height:1.55;overflow-wrap:normal;word-break:normal}th{font-size:15.5px}h3{margin:16px 0 6px;font-size:17px}
            th{background:#e0f2fe}h2{margin:0 0 4px}.sum{font-weight:900;margin:8px 0}
            tr.emp-day-present td{background:#ffffff;color:#0f172a}
            tr.emp-day-absent td{background:#166534;color:#ffffff;font-weight:800}
            tr.emp-day-leave td{background:#6b21a8;color:#ffffff;font-weight:800}
            td,th{-webkit-print-color-adjust:exact;print-color-adjust:exact}
            .slip{width:100%;max-width:780px;margin:0 auto;border:2.5px solid #0f172a;border-radius:14px;padding:20px;box-sizing:border-box}
            .slip-head{text-align:center;border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:12px}
            .slip-head h2{font-size:29px;line-height:1.4;margin:0}
            .slip-name{font-size:21px;font-weight:900;margin-top:4px}
            .slip-photo{width:76px;height:76px;border-radius:50%;object-fit:cover;border:2.5px solid #0284c7;display:block;margin:0 auto 7px}
            .slip-group{font-size:18px;font-weight:950;margin:16px 0 8px}
            .slip-meta,.slip-stats,.slip-money{display:grid;gap:8px}
            .slip-meta{grid-template-columns:2fr 1fr 1fr}
            .slip-stats{grid-template-columns:repeat(4,1fr)}
            .slip-money{grid-template-columns:repeat(2,1fr)}
            .slip-info{border:1.5px solid #94a3b8;border-radius:10px;background:#f8fafc;padding:11px 12px;min-width:0}
            .slip-info .k{display:block;color:#334155;font-size:13.5px;font-weight:900;margin-bottom:3px}
            .slip-info .v{display:block;font-size:18px;font-weight:950;line-height:1.5;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
            .slip-info .sub{display:block;color:#334155;font-size:13px;font-weight:800;line-height:1.6}
            .sign{margin-top:26px;border-top:2px solid #0f172a;padding-top:14px}
            .sign-statement{font-size:16.5px;font-weight:900;line-height:1.9;margin-bottom:22px}
            .sign-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px 28px}
            .sign-box{font-weight:950;font-size:16px;line-height:1.8}
            .sign-line{display:block;border-bottom:2px solid #334155;min-height:46px;margin-top:6px}
            @media(max-width:600px){.sign-grid{grid-template-columns:1fr}}
            .slip-report{margin-top:18px}.slip-report table{margin-top:8px}.slip-report .slip-stats{margin-bottom:4px}
            .invoice{width:100%;max-width:860px;margin:0 auto;border:2.5px solid #0f172a;border-radius:8px;padding:18px 18px 14px;background:#fff}
            .invoice-head{text-align:center;border-bottom:3px double #0f172a;padding-bottom:10px;margin-bottom:10px}
            .invoice-head h2{font-size:27px;margin:0}
            .invoice-meta{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-weight:900;border-bottom:1.5px dashed #64748b;padding:8px 2px;margin-bottom:8px}
            .invoice table{margin:8px 0}
            .invoice tfoot th{background:#dcfce7;font-size:16.5px}
            .invoice-total{display:flex;justify-content:space-between;gap:12px;border:2px solid #0f172a;border-radius:8px;background:#f0fdf4;padding:12px 14px;font-size:19px;font-weight:950;margin-top:10px}
            .invoice-note{border-top:1.5px dashed #64748b;margin-top:12px;padding-top:8px;font-weight:800;text-align:center}
            @media(max-width:600px){body{padding:10px}.slip{padding:14px}.slip-meta{grid-template-columns:1fr 1fr}
            .slip-period{grid-column:1/-1}.slip-stats{grid-template-columns:1fr 1fr}.slip-money{grid-template-columns:1fr}}
            body.landscape .invoice{max-width:none;padding:12px}
            .invoice table.invoice-main{table-layout:fixed}
            .invoice table.invoice-main th,.invoice table.invoice-main td{overflow-wrap:normal;word-break:normal;hyphens:none;white-space:nowrap}
            .invoice table.invoice-main td:first-child{white-space:normal}
            body.landscape .invoice table.invoice-main{font-size:15px}
            body.landscape .invoice table.invoice-main th,body.landscape .invoice table.invoice-main td{padding:8px 6px;line-height:1.5}
            body.landscape .invoice tfoot th{font-size:15.5px}
            body.portrait .invoice table.invoice-main{font-size:12.5px}
            body.portrait .invoice table.invoice-main th,body.portrait .invoice table.invoice-main td{padding:6px 4px;line-height:1.5}
            @page{size:${landscape ? 'A4 landscape' : 'A4'};margin:${landscape ? '8mm' : '10mm'}}@media print{body{padding:0}.slip{border-color:#000;max-width:none}.invoice{max-width:none}.slip-info,.sign,.slip-meta,.slip-stats{break-inside:avoid}tr{break-inside:avoid}thead{display:table-header-group}.slip-info{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body class="${landscape ? 'landscape' : 'portrait'}">${bodyHtml}</body></html>`);
        w.document.close();
        w.focus();
        setTimeout(() => w.print(), 300);
        return true;
    }
    function selectedPrintPeriod(emp) {
        if (currentDetailId && emp && currentDetailId === emp.id && document.getElementById('empPeriodPreset')) {
            return readPeriodControls('empPeriod', emp);
        }
        if (document.getElementById('empAllPreset')) return readPeriodControls('empAll', emp);
        return currentDetailPeriod || monthPeriod(todayStr().slice(0, 7));
    }
    // مصدر واحد لتصميم كشف المرتب وطباعة التقرير، عشان الشكل ما يتكررش ولا يرجع قديم في مكان منهم.
    function buildEmployeeSlipHtml(emp, period, pay, options) {
        const opts = options || {};
        const rep = pay.rep, sales = pay.sales, adj = pay.adj;
        const acct = accountPeriod(emp, period);
        const payout = getSalaryPayout(emp.id, period);
        let slipManualItems = payout ? payoutManualItems(payout) : [];
        if (!payout) {
            try { slipManualItems = normalizeManualPurchaseItems(collectManualPurchaseItems()); } catch (e) { }
        }
        const payoutCalc = payout ? salaryPayoutEditCalc(emp, payout)
            : salaryPayoutCalc(emp, period, null, slipManualItems);
        const payoutDeduction = payout ? Number(payout.purchases_deduction) || 0 : payoutCalc.deduction;
        const payoutCash = payout ? Number(payout.cash_paid) || 0 : payoutCalc.cashPaid;
        const slipManualTotal = manualPurchaseTotal(slipManualItems);
        const slipAmountOwed = payout ? Number(payout.amount_owed) || 0 : payoutCalc.amountOwed;
        const paidBonuses = payout ? Number(payout.paid_bonuses) || 0 : payoutCalc.paidBonuses;
        const adjRows = adj.list.length ? adj.list.map(a => `<tr>
            <td>${esc(a.adj_date)}</td><td>${a.adj_type === 'bonus' ? 'مكافأة' : 'سلفة'}</td>
            <td>${a.adj_type === 'bonus' ? '+' : '−'} ${money(Math.abs(Number(a.amount) || 0))}</td>
            <td>${a.voucher_invoice_id ? 'سند صرف #' + esc(a.voucher_invoice_id) : '—'}</td>
            <td>${esc(a.note || '—')}</td></tr>`).join('')
            : '<tr><td colspan="5">مفيش سلف أو مكافآت في الفترة دي</td></tr>';
        return `<div class="slip">
            <div class="slip-head">
                ${validEmployeePhoto(emp.photo_data) ? `<img class="slip-photo" src="${emp.photo_data}" alt="صورة ${esc(emp.name)}">` : ''}
                <h2>${esc(opts.title || 'كشف مرتب')}</h2>
                <div class="slip-name">الموظف: ${esc(emp.name)}</div>
            </div>
            <div class="slip-meta">
                <div class="slip-info slip-period"><span class="k">الفترة</span><span class="v">${esc(period.label)}</span>
                    <span class="sub">من <span dir="ltr">${esc(period.from)}</span> إلى <span dir="ltr">${esc(period.to)}</span></span></div>
                <div class="slip-info"><span class="k">الحالة</span><span class="v">${emp.is_active ? 'مفعّل' : 'موقوف'}</span></div>
                <div class="slip-info"><span class="k">الحساب المعتمد</span><span class="v">${rep.payMode === 'hourly' ? 'بالساعة' : 'مرتب شهري'}</span>${rep.startDate && rep.startDate > period.from ? '<span class="sub">بداية الحساب من ' + esc(rep.startDate) + '، واللي قبلها مش غياب</span>' : ''}</div>
            </div>
            <div class="sum">${esc(scheduleLine(emp))}</div>
            <div class="slip-group">الحضور</div>
            <div class="slip-stats">
                <div class="slip-info"><span class="k">حاضر</span><span class="v">${rep.presentDays} يوم</span></div>
                <div class="slip-info"><span class="k">غياب</span><span class="v">${rep.absentDays} يوم</span></div>
                <div class="slip-info"><span class="k">إجازة</span><span class="v">${rep.leaveDays} يوم</span><span class="sub">أسبوعية ${rep.weeklyOffDays} يوم</span></div>
                <div class="slip-info"><span class="k">التأخير</span><span class="v">${rep.lateTotal} دقيقة</span><span class="sub">${fmtHours(rep.lateTotal)}</span></div>
                <div class="slip-info"><span class="k">ساعات الشغل</span><span class="v">${fmtHours(rep.workedMinutes)}</span></div>
                <div class="slip-info"><span class="k">دخول</span><span class="v">${rep.checkInCount} مرة</span></div>
                <div class="slip-info"><span class="k">خروج</span><span class="v">${rep.checkOutCount} مرة</span></div>
                <div class="slip-info"><span class="k">فترات بلا خروج</span><span class="v">${rep.incompleteDays}</span></div>
                <div class="slip-info"><span class="k">إجمالي الخصومات${rep.payMode === 'hourly' ? ' (مش مخصومة تاني من الساعات)' : ''}</span><span class="v">${money(rep.totalDeduction)} جنيه</span><span class="sub">غياب ${money(rep.absentDeduction)} • تأخير ${money(rep.lateDeduction)}</span></div>
            </div>
            <div class="slip-group">بنود المرتب</div>
            <table>
                <tr><th>البند</th><th>المبلغ (جنيه)</th></tr>
                ${rep.payMode === 'hourly'
                    ? `<tr><td>سعر الساعة</td><td>${money(rep.hourlyRate)}</td></tr>
                <tr><td>الحساب بالساعة (${rep.workedHours.toFixed(2)} ساعة × ${money(rep.hourlyRate)})</td><td>${money(rep.hourlyTotal)}</td></tr>`
                    : `<tr><td>المرتب الشهري</td><td>${money(Math.max(0, Number(emp.monthly_salary) || 0))}</td></tr>
                <tr><td>مرتب الفترة قبل الخصم</td><td>${money(rep.baseSalary)}</td></tr>
                <tr><td>خصم التأخير (${rep.lateTotal} دقيقة)</td><td>− ${money(rep.lateDeduction)}</td></tr>
                <tr><td>خصم الغياب (${rep.absentDays} يوم)</td><td>− ${money(rep.absentDeduction)}</td></tr>
                <tr><td>إجمالي الخصومات كلها</td><td>− ${money(rep.totalDeduction)}</td></tr>`}
                <tr><td>الإجمالي المعتمد (${rep.payMode === 'hourly' ? 'بالساعة' : 'مرتب شهري'})</td><td>${money(rep.approvedTotal)}</td></tr>
                ${rep.deductionExcess > 0 ? `<tr><td>خصومات زيادة عن مرتب الفترة</td><td>− ${money(rep.deductionExcess)}</td></tr>` : ''}
                <tr><td>العمولة</td><td>+ ${money(sales.commission)}</td></tr>
                ${sales.commissionExcess > 0 ? `<tr><td>عمولة زيادة تتخصم</td><td>− ${money(sales.commissionExcess)}</td></tr>` : ''}
                <tr><td>المكافآت</td><td>+ ${money(adj.bonuses)}</td></tr>
                <tr><td>السلف</td><td>− ${money(adj.advances)}</td></tr>
                <tr><th>الصافي المستحق قبل خصم المشتريات</th><th>${money(pay.totalDue)}</th></tr>
                ${paidBonuses > 0 ? `<tr><td>مكافآت اتصرفت قبل كده</td><td>− ${money(paidBonuses)}</td></tr>` : ''}
                ${acct.linked && acct.exists ? `<tr><td>مشتريات آجل في الفترة</td><td>${money(acct.purchases)}</td></tr>
                <tr><td>دفع جزء / دفعات في الفترة</td><td>${money(acct.payments)}</td></tr>
                <tr><td>خصم المشتريات من المرتب${payout ? '' : ' (مقترح)'}</td><td>− ${money(payoutDeduction)}</td></tr>
                <tr><td>باقي مديونية المشتريات بعد الخصم</td><td>${money(Math.max(0, payoutCalc.balanceAfter))}</td></tr>` : ''}
                ${slipManualItems.map(item => `<tr><td>بند شراء — ${esc(item.note)}${item.date ? ' (' + esc(item.date) + ')' : ''}</td><td>− ${money(item.amount)}</td></tr>`).join('')}
                ${slipManualTotal > 0 ? `<tr><td>مجموع بنود الشراء اليدوية</td><td>− ${money(slipManualTotal)}</td></tr>` : ''}
                <tr><th>صافي الكاش ${payout ? 'اللي اتقبض يوم ' + esc(payout.pay_date) : 'اللي هيقبضه'}</th><th>${money(payoutCash)}</th></tr>
                ${slipAmountOwed > 0 ? `<tr><th>عليه للترحيل</th><th>${money(slipAmountOwed)}</th></tr>` : ''}
            </table>
            ${slipAmountOwed > 0 ? '<div class="sum">الصافي المستحق صفر ومش بالسالب، والزيادة عليه للترحيل.</div>' : ''}
            ${(() => { return acct.linked && acct.exists ? `<h3>مشترياته من المحل — حساب «${esc(acct.name)}»</h3>
            <table><tr><th>رصيده الحالي عليه</th><th>مشتريات آجل في الفترة</th><th>دفع جزء / دفعات في الفترة</th><th>اتخصم من المرتب في الفترة</th><th>مرتجع في الفترة</th></tr>
            <tr><td>${money(Math.max(0, acct.balance))} جنيه</td><td>${money(acct.purchases)} جنيه</td><td>${money(acct.payments)} جنيه</td><td>${money(acct.salaryDeductions)} جنيه</td><td>${money(acct.returns)} جنيه</td></tr></table>
            ${acct.list.length ? `<table><tr><th>التاريخ</th><th>الحركة</th><th>رقمها</th><th>الإجمالي</th><th>المدفوع</th><th>على الحساب</th></tr>
            ${acct.list.map(m => `<tr><td>${esc(m.date)}</td><td>${esc(m.type)}</td><td>#${esc(m.invoiceId)}</td><td>${money(m.total)}</td><td>${money(m.paid)}</td><td>${m.effect > 0 ? '+ ' + money(m.effect) : (m.effect < 0 ? '− ' + money(Math.abs(m.effect)) : '—')}</td></tr>`).join('')}</table>` : ''}` : ''; })()}
            <h3>السلف والمكافآت</h3>
            <table><tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>سند الصرف</th><th>ملاحظة</th></tr>${adjRows}</table>
            ${opts.extraHtml || ''}
            <div class="sign">
                <div class="sign-statement">أقر أنا <b>${esc(emp.name)}</b> إني استلمت صافي مرتبي عن فترة ${esc(period.label)} وقدره <b>${money(payoutCash)} جنيه</b>${payout ? ' يوم ' + esc(payout.pay_date) : ''}.</div>
                <div class="sign-grid">
                    <div class="sign-box">اسم الموظف: ${esc(emp.name)}<span class="sign-line">التوقيع:</span></div>
                    <div class="sign-box">التاريخ: ${esc(payout ? payout.pay_date : todayStr())}<span class="sign-line">توقيع المدير:</span></div>
                </div>
            </div>
        </div>`;
    }
    // جدول أيام الفترة كامل للطباعة/PDF بنفس خانات الشاشة وصف الإجمالي وسطر المواعيد.
    function buildEmployeeDaysPrintHtml(emp, period, pay) {
        const rep = pay.rep;
        const dm = dayMoneyByDate(emp, period);
        const bd = salaryRemainingBreakdown(emp, period, pay, { savedManualOnly: true });
        const rows = rep.days.map(d => { const m = dm.byDate[d.date] || {}; return `<tr class="${dayRowClass(d.status)}">
            <td>${esc(d.date)}</td><td>${DAY_NAMES[d.dow]}</td><td>${esc(d.statusText || d.status)}</td>
            <td>${esc(d.periodsText || (d.check_in ? fmtTime12(d.check_in) + ' ← ' + fmtTime12(d.check_out) : '—'))}</td>
            <td>${d.late ? d.late + ' دقيقة' : '—'}</td><td>${deductionText(d)}</td>
            <td>${m.purchases ? money(m.purchases) : '—'}</td><td>${m.advance ? money(m.advance) : '—'}</td></tr>`; }).join('');
        return `<div class="slip">
            <div class="slip-head"><h2>جدول أيام الفترة</h2>
            <div class="slip-name">الموظف: ${esc(emp.name)}</div></div>
            <div class="sum">الفترة: ${esc(period.label)} — من ${esc(period.from)} إلى ${esc(period.to)}</div>
            <div class="sum">${esc(scheduleLine(emp))}</div>
            <table><thead><tr><th>التاريخ</th><th>اليوم</th><th>الحالة</th><th>فترات الحضور</th><th>تأخير اليوم</th><th>خصم</th><th>مشتريات</th><th>سلفة</th></tr></thead>
            <tbody>${rows}
            ${deductionTotalsRows(rep, dm, '', bd)}
            </tbody></table>
            ${salaryBreakdownHtml(bd)}
        </div>`;
    }
    window.empCardPrintDays = function (id) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        const emp = getEmp(id); if (!emp) return;
        const period = selectedPrintPeriod(emp);
        const pay = payrollPeriod(emp, period, true);
        openPrintWindow('جدول أيام ' + emp.name + ' ' + period.label, buildEmployeeDaysPrintHtml(emp, period, pay));
    };
    window.empCardPrintSlip = function (id) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        const emp = getEmp(id); if (!emp) return;
        const period = selectedPrintPeriod(emp);
        const pay = payrollPeriod(emp, period, true);
        openPrintWindow('كشف مرتب ' + emp.name + ' ' + period.label, buildEmployeeSlipHtml(emp, period, pay));
    };
    window.empCardPrintAll = function (orientation) {
        // الافتراضي PDF عرض، والطباعة العادية اختيار صريح من المدير.
        const printOrientation = orientation === 'portrait' ? 'portrait' : 'landscape';
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        const list = listEmployees();
        if (!list || !list.length) { alert('لسه مفيش موظفين لطباعة تقريرهم.'); return; }
        const period = readPeriodControls('empAll', null);
        allPeriodState = period;
        const cols = empAllReportCols();
        // تقرير كل الموظفين زي الفاتورة ومتفنط: إجمالي المرتب اللي المدير حدده،
        // خصومات التأخير والغياب، صافي بعد الخصم، العمولة والمكافآت والسلفة
        // والمشتريات، والمتبقي بعد كل بند لحد الصافي النهائي. أعمدة اشتغلت
        // ودخول/خروج وعليه للترحيل اختيار بمربعات صح محفوظة، مش محذوفة للكل.
        // الحساب من payrollPeriod وsalaryRemainingBreakdown زي ما هو، من غير ازدواج.
        const totals = { gross: 0, deductions: 0, netAfterDeduction: 0, commission: 0, bonuses: 0, advances: 0, purchases: 0, due: 0, owed: 0 };
        const breakdowns = [];
        const rows = list.map(emp => {
            const pay = payrollPeriod(emp, period, false);
            const bd = salaryRemainingBreakdown(emp, period, pay);
            const grossSalary = bd.hourly
                ? Math.max(0, Number(pay.rep.hourlyTotal) || 0)
                : Math.max(0, Number(emp.monthly_salary) || 0);
            totals.gross += grossSalary;
            totals.deductions += pay.rep.totalDeduction;
            totals.netAfterDeduction += pay.rep.approvedTotal;
            totals.commission += pay.sales.commission;
            totals.bonuses += pay.adj.bonuses;
            totals.advances += pay.adj.advances;
            totals.purchases += bd.purchasesPeriod;
            totals.due += bd.remainingSalary;
            totals.owed += bd.amountOwed;
            // حساب متفنط بالمتبقي بعد كل بند، زي: مرتب 5، مشتريات 2 يبقى 3، وهكذا.
            let running = bd.baseSalary;
            const step = (label, delta, bold) => {
                if (delta != null) running = roundMoney(running + delta);
                const sign = delta == null ? '' : (delta > 0 ? '+ ' : (delta < 0 ? '− ' : ''));
                const amount = delta == null ? money(running) : sign + money(Math.abs(delta));
                const tag = bold ? 'th' : 'td';
                return `<tr><${tag}>${label}</${tag}><${tag}>${amount}</${tag}><${tag}>${money(Math.max(0, running))}</${tag}></tr>`;
            };
            let steps = step(bd.hourly ? 'الحساب بالساعة' : 'إجمالي المرتب اللي المدير حدده' +
                (Math.abs(grossSalary - bd.baseSalary) > 0.005 ? ' (' + money(grossSalary) + ') — مرتب الفترة' : ''), null, true);
            if (!bd.hourly) {
                steps += step('خصم التأخير (' + bd.lateMinutes + ' دقيقة)', -bd.lateDeduction);
                steps += step('خصم الغياب (' + bd.absentDays + ' يوم)', -bd.absentDeduction);
                steps += step('صافي بعد الخصم', null, true);
            }
            if (bd.commission) steps += step('العمولة', bd.commission);
            if (bd.commissionExcess) steps += step('عمولة زيادة تتخصم', -bd.commissionExcess);
            if (bd.bonuses) steps += step('المكافآت', bd.bonuses);
            steps += step('السلفة', -bd.advances);
            if (bd.paidBonuses) steps += step('مكافآت اتصرفت قبل كده', -bd.paidBonuses);
            if (bd.purchasesPeriod) steps += `<tr><td>مشتريات اشتراها في الفترة</td><td>${money(bd.purchasesPeriod)}</td><td>${money(Math.max(0, running))}</td></tr>`;
            if (bd.purchasesDeduction) steps += step('خصم المشتريات من المرتب', -bd.purchasesDeduction);
            bd.manualItems.forEach(item => {
                steps += step('بند شراء — ' + esc(item.note) + (item.date ? ' (' + esc(item.date) + ')' : ''), -item.amount);
            });
            running = bd.remainingSalary;
            steps += step('الصافي النهائي اللي هيقبضه', null, true);
            if (cols.owed && bd.amountOwed > 0) {
                steps += `<tr><th>عليه للترحيل</th><th>${money(bd.amountOwed)}</th><th>${money(bd.amountOwed)}</th></tr>`;
            }
            // اشتغلت ودخول/خروج وعليه للترحيل اختيار المدير، وبيظهروا في الحساب
            // المتفنط تحت مش في الجدول العلوي، عشان العلوي يفضل واسع ومش متاكل.
            let infoRows = '';
            if (cols.worked) infoRows += `<tr><td>اشتغلت</td><td>${fmtHours(pay.rep.workedMinutes)}</td><td>—</td></tr>`;
            if (cols.inOut) infoRows += `<tr><td>دخول / خروج</td><td>${pay.rep.checkInCount} / ${pay.rep.checkOutCount}</td><td>—</td></tr>`;
            breakdowns.push(`<h3>حساب ${esc(emp.name)} متفنط</h3>
                <table><thead><tr><th>البند</th><th>المبلغ (جنيه)</th><th>المتبقي (جنيه)</th></tr></thead>
                <tbody>${steps}${infoRows}</tbody></table>`);
            // الجدول العلوي مختصر وواسع بس: باقي البنود (عمولة ومكافآت وسلفة
            // ومشتريات وصافي بعد الخصم) موجودة في الحساب المتفنط تحت، فتكرارها
            // فوق كان بياكل الأعمدة ويكسّر الكلام.
            return `<tr>
                <td>${esc(emp.name)}${emp.is_active ? '' : ' (موقوف)'}</td>
                <td>${pay.rep.presentDays}</td><td>${pay.rep.absentDays}</td>
                <td>${pay.rep.leaveDays + pay.rep.weeklyOffDays}</td><td>${pay.rep.lateTotal} دقيقة</td>
                <td>${money(grossSalary)}${bd.hourly ? ' (بالساعة)' : ''}</td>
                <td>${money(pay.rep.totalDeduction)}</td>
                <th>${money(bd.remainingSalary)}</th>
            </tr>`;
        }).join('');
        openPrintWindow('تقرير كل الموظفين ' + period.label, `
            <div class="invoice">
            <div class="invoice-head"><h2>فاتورة مرتبات الموظفين</h2>
            <div>تقرير كل الموظفين — ${esc(period.label)}</div></div>
            <div class="invoice-meta"><span>من ${esc(period.from)} إلى ${esc(period.to)}</span>
            <span>عدد الموظفين: ${list.length}</span></div>
            <table class="invoice-main">
                <colgroup><col style="width:18%"><col style="width:8%"><col style="width:8%"><col style="width:8%"><col style="width:16%"><col style="width:14%"><col style="width:11%"><col style="width:17%"></colgroup>
                <thead><tr><th>الموظف</th><th>حاضر</th><th>غياب</th><th>إجازة</th><th>إجمالي التأخير</th><th>إجمالي المرتب</th><th>الخصومات</th><th>الصافي المستحق</th></tr></thead>
                <tbody>${rows}</tbody>
                <tfoot><tr><th>الإجمالي</th><th colspan="4"></th><th>${money(totals.gross)}</th>
                <th>${money(totals.deductions)}</th><th>${money(totals.due)}</th></tr></tfoot>
            </table>
            ${breakdowns.join('')}
            <div class="invoice-total"><span>الصافي المستحق للكل</span><span>${money(totals.due)} جنيه</span></div>
            <div class="invoice-note">إجمالي المرتب هو اللي المدير حدده في كارت الموظف، وصافي بعد الخصم بعد خصومات التأخير والغياب، وبعده العمولة والمكافآت والسلفة والمشتريات والمتبقي بعد كل بند لحد الصافي النهائي.</div>
            </div>`, { orientation: printOrientation });
    };

    window.empCardPrint = function (id) {
        if (!requireEmployeeCardAccess() || !requireManager()) return;
        const emp = getEmp(id); if (!emp) return;
        const period = selectedPrintPeriod(emp);
        const pay = payrollPeriod(emp, period, true);
        const rep = pay.rep;
        const detailTable = pay.monthlyBreakdown.length ? `<table>
                <tr><th>الشهر</th><th>حاضر</th><th>غياب</th><th>إجمالي تأخير الشهر</th><th>اشتغل</th><th>دخول / خروج</th><th>المعتمد</th><th>عمولة</th><th>مكافآت +</th><th>سلف −</th><th>الصافي</th></tr>
                ${pay.monthlyBreakdown.map(m => `<tr><td>${esc(m.ym)}</td><td>${m.pay.rep.presentDays}</td><td>${m.pay.rep.absentDays}</td>
                    <td>${m.pay.rep.lateTotal} دقيقة</td><td>${fmtHours(m.pay.rep.workedMinutes)}</td>
                    <td>${m.pay.rep.checkInCount} / ${m.pay.rep.checkOutCount}</td>
                    <td>${money(m.pay.rep.approvedTotal)}</td><td>${money(m.pay.sales.commission)}</td>
                    <td>${money(m.pay.adj.bonuses)}</td><td>${money(m.pay.adj.advances)}</td>
                    <td><b>${money(m.pay.totalDue)}</b>${m.pay.amountOwed > 0 ? '<br><small>عليه ' + money(m.pay.amountOwed) + ' للترحيل</small>' : ''}</td></tr>`).join('')}
            </table>` : (() => { const dm = dayMoneyByDate(emp, period); return `<table><tr><th>التاريخ</th><th>اليوم</th><th>الحالة</th><th>فترات الحضور</th><th>تأخير اليوم</th><th>خصم</th><th>مشتريات</th><th>سلفة</th></tr>
            ${rep.days.map(d => { const m = dm.byDate[d.date] || {}; return `<tr class="${dayRowClass(d.status)}"><td>${esc(d.date)}</td><td>${DAY_NAMES[d.dow]}</td><td>${esc(d.statusText || d.status)}</td>
                <td>${esc(d.periodsText || (d.check_in ? fmtTime12(d.check_in) + ' ← ' + fmtTime12(d.check_out) : '—'))}</td>
                <td>${d.late ? d.late + ' دقيقة' : '—'}</td><td>${deductionText(d)}</td>
                <td>${m.purchases ? money(m.purchases) : '—'}</td><td>${m.advance ? money(m.advance) : '—'}</td></tr>`; }).join('')}
            ${deductionTotalsRows(rep, dm, '', salaryRemainingBreakdown(emp, period, pay))}
            </table>`; })();
        const extraHtml = `<div class="slip-report">
            <div class="slip-group">تفاصيل التقرير</div>
            <div class="slip-stats">
                <div class="slip-info"><span class="k">المواعيد</span><span class="v">${esc(scheduleLine(emp))}</span></div>
                ${rep.payMode === 'hourly'
                    ? `<div class="slip-info"><span class="k">الحساب بالساعة</span><span class="v">${rep.workedHours.toFixed(2)} ساعة</span><span class="sub">× ${money(rep.hourlyRate)} = ${money(rep.hourlyTotal)} جنيه</span></div>`
                    : `<div class="slip-info"><span class="k">باقي مرتب الفترة</span><span class="v">${money(rep.remaining)} جنيه</span></div>`}
            </div>
            <div class="slip-group">${pay.monthlyBreakdown.length ? 'تفاصيل الشهور' : 'تفاصيل أيام الفترة'}</div>
            ${detailTable}
        </div>`;
        openPrintWindow('تقرير موظف ' + emp.name + ' ' + period.label,
            buildEmployeeSlipHtml(emp, period, pay, { title: 'تقرير كارت موظف', extraHtml }));
    };

    // زر القسم يُحقن ديناميكياً جنب زر الإعدادات في الشاشة الرئيسية
    function syncEmployeeCardTileVisibility() {
        const tile = document.getElementById('empCardTile');
        if (!tile) return false;
        const visible = canViewEmployeeCard();
        tile.style.setProperty('display', visible ? '' : 'none', 'important');
        tile.setAttribute('aria-hidden', visible ? 'false' : 'true');
        if (!visible) clearEmployeeCardDom();
        return visible;
    }
    window.syncEmployeeCardTileVisibility = syncEmployeeCardTileVisibility;
    function injectTile() {
        if (document.getElementById('empCardTile')) {
            syncEmployeeCardTileVisibility();
            return true;
        }
        const settingsTile = document.querySelector('.dm-sec-settings');
        if (!settingsTile || !settingsTile.parentNode) return false;
        const tile = document.createElement('div');
        tile.id = 'empCardTile';
        tile.className = 'dm-mid-tile';
        tile.setAttribute('style', 'flex:1;height:95px;min-width:0;cursor:pointer;position:relative');
        tile.innerHTML = `<span aria-label="جديد" style="position:absolute;top:6px;inset-inline-start:6px;background:linear-gradient(135deg,#ef4444,#dc2626);color:#fff;font-size:0.6rem;font-weight:900;letter-spacing:0.06em;line-height:1;padding:3px 7px;border-radius:999px;box-shadow:0 2px 6px rgba(220,38,38,0.45);pointer-events:none">NEW</span>
            <span class="icon" style="line-height:1"><img src="data:image/webp;base64,UklGRqgLAABXRUJQVlA4IJwLAACwOACdASrAAJ0APmEqkUUkIqISuZ+AQAYEpu+rYf91ikWL/D57gHaZyv7K/Y+eZf29nGA7H88P/F9Znip9OzzPfsZ6rHSAf3rqiPRJ6ar9qcJc/uXbL/Zeko9U+1nMgZJflf7R+5fsN/hPtA9PdrD/Lf0v9tOHjAB+Ufzv/P/cj6VP+J6JaYD576l3+O9CH/e/yfoM+nP/N/lfgQ/mn9Z/6HYl9DL9mVAS+AHUG+smA+ci75n9aM8+AL7eOs8QGRTFw/Vk620VHeQfANXpiNFw04eVICnld/r3VjFESLMe+uCB4c3NIS9GV+1LojvAaHxI1xTO97eq8RYfGQ+g15Vwr+2ojY8DpDvmWNIn1s9gQ/KpsU5skXpUSdaLjrxi+aVoLWHGNJp1GaMdLBF+8Agwg1CHCM+1DRtT2nxVq+chXyqMTZZP7+9WRuia3C9hzCC6HLJ5tky+Phw5lVeRPbZxat+eHVK+bEzzMaakXCjQKdsu3xoVE+5tV/DHq1iOSA0gQ7S4KIhYPiYrEqWHXn7dFjpWk7BsfBnPWUlkZWwfYnDiJY+4IX4eVvAAQMBKuQxLiOmtwEwY4ZqcZAKQa+S+Juvkj+pz6sCC19IEZAAA/v050AD78as5ExCy69vccnGsCVa/9YECx1PzjGpnoBDvr5Cc8+0TgzeIZjH+nvt7rtTKT/Z65ryIwOMOPpLS5JDSZHfV5DMeFSE3/CFpG+LlnxnLzlShHl687L6gggZ10Z/OfHONf6/toNqj9yAT566JHevsCANvFJf5DlPgD1///IqkJ8oZ6iAp1x2yLdqhDiUz03aynl9nX9UM6HYBLQp3KwyB1uzRyj3c4pMYA1kj4M/uyAa2jWr45u2UbYWKKFTyB/ncn2xydiTP263cUN4ciXZlufcnghby59ycM9NoI0NVPqGyrGqi3hQz8wKpSpqmm0N41cXiQRC3a+eU55QajDAWQUoD/JX8LYYLL0r08nYab1GcbcNeNmtqLfArdBgOiq+GnxBiT3YDCZ4gQ/P1CNm+Ndi4+qPKQGThUiYhVWkYQ72KQmB5KnWRq7ZpY4GhVMr2GPJsbOkpLa04RNsJdioo7JrBVF3PAZesUENz97FG6r+aLNATvaBKtFXhifLyHdUTLVNTiDHmK5hKWE8kC9GjFC74nwcP0S0+ZkpWh54jrlR0TQvS0Sq4lrRyxVkVP4s1936ISgEXnbzXoBl1oOG4C3ZOVBgyj37p/RI60sKaBohkbmz9IJdVcT6m/mLPgS3vzfHh9ZLaG5jIzv/+ovEBeT1S0Z/zBckCDY8joUWm0rt+ZadAQ/mLYTOWm6a5yNAast2JsejAu6098zCL4GQOMEdi16HvIkH0Ye6Y0seg0qosdIPo1qzl8XU6kbWWH7WcwFb6AoKD9I2TeFxQgyNWnBN+CgdjQMvtmE/uIDzrObo04aCPAUeocRuPrVLHUPZYOwEY4BwZsdko2ViBHj6OaOfYLxQ29AcnyuVcIJxJQBuENXjfgKjnB5NaQvPoO8/7vGWqHiqNDylv5y70c4RW69iDqc+Qb0yhZnp5NhaPgh73CltDtFovAql+DcVDftJGyphLpNnIGen/YTjOV0YV4xBs7om0dwJ5hE1PQTy/3i6grRjF8f00dlpgk/2iFQ4JUpklVdZtz0K8K7/NE5IOKDCkUCNsQrZXP5N5G+LT19yGc3M/Nl6RoYV6ZZ8YMqFPOQAZPCNHkSGxf7pZHjAIZilPRbEYw9yPWdrOPr2Mssb3hKGamaXZeZkH3tP43nhI135FKtMycc9Hz5ISB4rFtgAKqr/CAXUVlInKbnjOG4Q4hav1VsBaFmRkGybng8qZOqcDHwCQWUVMzFpZSbZmN5SqsV5Cx7NpyhsZBfoWY//ArcAjU1kLz2HZQthoL0ZXPxnitISaILFHyTBGSh5mpWrv8G59w0BJRJ057dOGw3Jl4zB/RfPnR8BAbWfMoBIqFL0uCAyTRNr0M9wwBatqDwqKkkSX5I/1bv7pCBhqB43AfmA6+2aH3YFJVzUbBC6cvR6JVngKvs+ak/QidX06qaoFQekJK4s6Z19GvLfKM79xA25n8eFxbO6Sb8FUIwJXhXU2EnRpKBYXz1of5Ozhr9gyD+bd92Pag3P8oZEqz2PAPdsQ/IcIALcGsDSQNAHlcXjLaF+iyEWqD9DFN3//Q0RVV4+yYGOS/bS7FUzrGcNnWNFaak3jmXgv82YDD5QXLXn5Kzok20b1ZHhc/AOjvGr9LwedrahXrLpL/M7L3YEmtsLS3eAWyaVWq0uJT69AFAO3/d3FdTEMn3P/rynsX2ZOTuoEAmFsUx60biP4xR/fM2rRRCeZXXYPdj2Y56t2sdSO4DL7isNo++OlyZwmGFEo0zeKxg36cJ8oiAcmmtQ5P/893gaH/yAASZmnJcm0S0R/H3dEwlsSmKEMQ0DnNhZJBsNZ3KMJRYEPYexjD1kkLxsTCKNLHQTT0Zcay1TPYfqInUF8iSt+FsiKQ98ELn8u6e/d6unCghbkueGdVJNAGpYrKQNSYJcGHh4QTniH2e1dNMwD63k5bRXXWKIX8Pk+0f0GmPd0TKRBqLERoAm4Aw42UgcZL+V7ZQ77teiUtvioo91U7nEeSzeaFUoyaPzwuz7xGxwCS7TWzeUIyS8FteJ/9Jy9PjFEq8+uc3A2BhtYS8WGkSzQuni8yGXaFFwTqH+mSX8nhcjwShQ+hYpMzP9O5/Z8dWyCq9RvonhTcNCf8S9gLarOPzMY04/d7DvXFagkLgTI9W3dTmkleRvfo/aGPXCDbxopGu5BXx/S97vX/CcS9V40QfZQnBp6lGtVjVHppSG/xW0X/GL8LNckAZvG2q0FE6QeMWgW/FtuMuMdFR81gR6S72XvN0Ywu6a6iy5ly9tW5MQl7J/1x99ztoUDawLh10xPeA2aiKUOR0D7b+2GxfPgRDnN+O7UXtSMdyiprKVSgKPhmQZk2a7pRdMNAdcpvWkv4QhSerUBhoFaxZAbFEx43w378gkwgmy+LyNE8KyBwMBrT2ax7G+IM2tEnOox53ijpC8sKuHFGWKWT5Ot1IluAD/1kNnfdNJ9BXGeK7IFyTrSWMUfPGDI/x8QjtA9p4r2cqjK5Ff4qGxtd/sO9FS2OrnxjOuuvzAT66ZeeQ7NL8wCfQThKA2ua3t1w/8ivXlqEiAuywHyGPBDSOkuiBUDl8is8KGtpfLbLGSIXUUBxtPQzBBl1jxnRyFjjUtNW87Z31ibcs6eUQaP/f2eglD/89XY8mZpRvYuSSI4pRFosC5jJJaBShDrE7U3kstnsEOKtMfQe5AX8bhfZWXguecyI9AkC+MeswbHuhpyjlMQ3/b4rUAhbLBnwx2nR7CuKlmY//b4i2FDHiP8jOfQ8lhJy3EQmsiGIT068TJQtdTd4WbLo4cYxbKvNk8pyUuJGEZUKkm8Z6KO+8U+7CILkVSWRFXP4xw/FUwHZGcBadfqDzzwxYmcJmS0gE9NSgNnQDZukq6YZep2K/k4GMolxg4zoxELVApWNZL/Z0gaPrTwkh1Id5fnDklOadpWUPTgNHN6kHIg8uE3YCe0TrjuSlsQK9teKjkqz1PyTIXOdPGQFcWEHYvlgwIA3WjWa9zzIcQ4iKLe41AQEAV5MB9wJ8CUtWk46Z4tm2/Eqgz2GrYGPhs70sHzuLJ1CuuGd9KAMBR8UMT+rJ5L+7i78CCBS+hAO/xUO2phqVcw99fR3D0CPGmfmSl0+2dAtv+yeyWxLXCnrKREarZB3+L7jl6UcOTyBg7wXEJjZenjrUWV/WW3HJKYtEBRUZG41adECh5c+6l5qPpBGSRmXlq4eSoTxWEd+Tv8AMagohxl9mwsP955XA0NQvxaPF4F+UwUludSEcozmYCVabaF5RNtHZxB0xsaz/kMfNPc8srzFL4pNzb17Ya+tIVeozWnvxQjjv+q8XjYObBqfe2dXAhDGcwAAA==" alt="" style="height:46px;width:auto;object-fit:contain"></span>
            <span class="label" style="font-size:0.95rem;font-weight:800">كارت الموظفين</span>`;
        tile.addEventListener('click', window.openEmployeeCard);
        settingsTile.parentNode.insertBefore(tile, settingsTile);
        syncEmployeeCardTileVisibility();
        return true;
    }

    function boot() {
        injectTile();
        if (ensureTables()) syncSalespeople();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
    // إعادة محاولة خفيفة لحد ما الشاشة الرئيسية وقاعدة البيانات يجهزوا
    let tries = 0;
    const timer = setInterval(() => {
        tries++;
        const okTile = injectTile();
        const okDb = ensureTables();
        if (okDb && !salesSynced) syncSalespeople();
        if ((okTile && okDb) || tries > 30) clearInterval(timer);
    }, 1000);
})();
