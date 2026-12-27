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
    function actorName() {
        const u = currentAppUser();
        return u && (u.name || u.username) ? String(u.name || u.username) : '';
    }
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
        const salary = Number(emp.monthly_salary) || 0;
        const hours = Number(emp.work_hours) > 0 ? Number(emp.work_hours) : 8;
        const day = salary / 30;
        const derivedHour = day / hours;
        const manualHour = Number(emp.hourly_rate) > 0 ? Number(emp.hourly_rate) : 0;
        const hourlyRate = manualHour || derivedHour;
        const payMode = emp.pay_mode === 'hourly' ? 'hourly' : 'monthly';
        // قيمة الدقيقة للخصم تتبع الحساب المعتمد
        const minute = (payMode === 'hourly' ? hourlyRate : derivedHour) / 60;
        const hour = derivedHour;
        const dayValue = payMode === 'hourly' ? hourlyRate * hours : day;
        return { day, hour, minute, derivedHour, manualHour, hourlyRate, payMode, dayValue, workHours: hours };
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
    // خصم التأخير: دقائق بعد ميعاد الحضور + السماح × قيمة الدقيقة
    function lateCalc(emp, checkIn) {
        const shift = timeToMin(emp.shift_start || '09:00');
        const inn = timeToMin(checkIn);
        if (shift === null || inn === null) return { late: 0, deduction: 0 };
        const grace = Math.max(0, parseInt(emp.late_grace_minutes, 10) || 0);
        const late = Math.max(0, inn - shift - grace);
        return { late, deduction: late * rates(emp).minute };
    }
    function getEmp(id) {
        const rows = query('SELECT * FROM employees WHERE id = ?;', [id]);
        return rows.length ? rows[0] : null;
    }
    function getAttendance(empId, date) {
        const rows = query('SELECT * FROM employee_attendance WHERE employee_id = ? AND work_date = ? ORDER BY id DESC LIMIT 1;', [empId, date]);
        return rows.length ? rows[0] : null;
    }
    function saveAttendance(emp, date, checkIn, checkOut, status, note) {
        if (!ensureTables()) return false;
        const calc = status === 'present' ? lateCalc(emp, checkIn) : { late: 0, deduction: 0 };
        const existing = getAttendance(emp.id, date);
        const d = db();
        if (existing) {
            d.run('UPDATE employee_attendance SET check_in=?, check_out=?, late_minutes=?, deduction=?, status=?, note=? WHERE id=?;',
                [checkIn || null, checkOut || null, calc.late, calc.deduction, status, note || null, existing.id]);
        } else {
            d.run('INSERT INTO employee_attendance (employee_id, work_date, check_in, check_out, late_minutes, deduction, status, note) VALUES (?,?,?,?,?,?,?,?);',
                [emp.id, date, checkIn || null, checkOut || null, calc.late, calc.deduction, status, note || null]);
        }
        markDirty();
        return true;
    }

    // الدخول والخروج لا يتمّان إلا برقم الموظف السري نفسه
    let pendingPinAction = null;
    const pinAttempts = {};
    function requestPin(id, action) {
        const emp = getEmp(id); if (!emp) return;
        if (!emp.attendance_pin_hash) {
            alert('الموظف ده لسه ما عندوش رقم سري للحضور. المدير يضبطه من «تعديل» الموظف الأول.');
            return;
        }
        const lock = pinAttempts[id];
        if (lock && lock.until > Date.now()) {
            alert('محاولات غلط كتير. استنى دقيقة وجرّب تاني.');
            return;
        }
        pendingPinAction = { id, action };
        ensureOverlay();
        const box = document.getElementById('empPinBox');
        if (!box) return;
        box.innerHTML = `<form class="emp-form" style="border-style:solid" onsubmit="return window.empCardPinSubmit(event)">
            <label>${action === 'in' ? '🟢 تسجيل دخول' : '🟠 تسجيل خروج'} — ${esc(emp.name)}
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
        if (!pendingPinAction) return false;
        const emp = getEmp(pendingPinAction.id);
        const input = document.getElementById('empPinInput');
        const pin = input ? input.value.trim() : '';
        if (!emp || !emp.attendance_pin_hash || pinHash(pin) !== emp.attendance_pin_hash) {
            const rec = pinAttempts[pendingPinAction.id] || { count: 0, until: 0 };
            rec.count++;
            if (rec.count >= 5) { rec.until = Date.now() + 60000; rec.count = 0; }
            pinAttempts[pendingPinAction.id] = rec;
            alert('الرقم السري غلط. كل موظف يسجل برقمه هو بس.');
            if (input) { input.value = ''; input.focus(); }
            return false;
        }
        delete pinAttempts[pendingPinAction.id];
        const action = pendingPinAction.action;
        const id = pendingPinAction.id;
        window.empCardPinCancel();
        if (action === 'in') doCheckIn(id); else doCheckOut(id);
        return false;
    };
    window.empCardCheckIn = function (id) { requestPin(id, 'in'); };
    window.empCardCheckOut = function (id) { requestPin(id, 'out'); };

    function doCheckIn(id) {
        const emp = getEmp(id); if (!emp) return;
        if (!emp.is_active) { alert(emp.name + ' موقوف، فعّله الأول من تعديل الموظف.'); return; }
        const today = todayStr();
        const att = getAttendance(id, today);
        if (att && att.status === 'leave') { alert(emp.name + ' متعلم إجازة النهاردة. التغيير من «تعديل يدوي» في الكارت.'); return; }
        if (att && att.check_in && !att.check_out) { alert(emp.name + ' مسجل دخول النهاردة الساعة ' + att.check_in + ' ولسه ما سجلش خروج.'); return; }
        if (att && att.check_in && att.check_out) { alert(emp.name + ' خلص يومه النهاردة (دخول ' + att.check_in + ' / خروج ' + att.check_out + '). التعديل من «تعديل يدوي» في الكارت.'); return; }
        saveAttendance(emp, today, nowTime(), null, 'present', null);
        renderList();
        if (isManager() && document.getElementById('empCardDetail').innerHTML) window.empCardDetail(id);
    };
    function doCheckOut(id) {
        const emp = getEmp(id); if (!emp) return;
        const today = todayStr();
        let att = getAttendance(id, today);
        let attDate = today;
        if (!att || !att.check_in) {
            // وردية ليلية: دخول امبارح ولسه مفتوح، الخروج يقفله
            const y = new Date(); y.setDate(y.getDate() - 1);
            const yAtt = getAttendance(id, todayStr(y));
            if (yAtt && yAtt.check_in && !yAtt.check_out) { att = yAtt; attDate = todayStr(y); }
            else { alert(emp.name + ' لسه ما سجلش دخول النهاردة.'); return; }
        }
        if (att.check_out) { alert(emp.name + ' مسجل خروج النهاردة الساعة ' + att.check_out + ' بالفعل.'); return; }
        saveAttendance(emp, attDate, att.check_in, nowTime(), 'present', att.note);
        renderList();
        if (isManager() && document.getElementById('empCardDetail').innerHTML) window.empCardDetail(id);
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
    function earliestEmployeeDate(emp) {
        const candidates = [];
        const push = v => { const d = String(v || '').slice(0, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(d)) candidates.push(d); };
        if (emp) {
            push(emp.created_at);
            const rows = query(
                "SELECT MIN(d) AS d FROM (" +
                "SELECT MIN(work_date) AS d FROM employee_attendance WHERE employee_id = ? " +
                "UNION ALL SELECT MIN(adj_date) AS d FROM employee_adjustments WHERE employee_id = ?);",
                [emp.id, emp.id]);
            if (rows.length) push(rows[0].d);
            const name = linkName(emp);
            if (name) {
                const sales = query('SELECT MIN(substr(dateISO,1,10)) AS d FROM transactions WHERE salesperson = ?;', [name]);
                if (sales.length) push(sales[0].d);
            }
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
    // مرتب الفترة: الشهر الكامل بمرتبه كاملاً، وأي فترة تانية تتقسم على شهورها حتى اليوم
    function periodBaseSalary(emp, period) {
        const salary = Number(emp.monthly_salary) || 0;
        const end = period.fullBase ? period.to : (period.to > todayStr() ? todayStr() : period.to);
        if (period.from > end) return 0;
        let total = 0;
        let cursor = parseDateStr(period.from);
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
            byDate[r.work_date] = r;
            if (r.check_in) checkInCount++;
            if (r.check_out) checkOutCount++;
        });
        const r = rates(emp);
        const today = todayStr();
        const weeklyOff = (emp.weekly_off_day === null || emp.weekly_off_day === undefined) ? 5 : parseInt(emp.weekly_off_day, 10);
        const days = [];
        let totalDeduction = 0, presentDays = 0, absentDays = 0, leaveDays = 0, lateTotal = 0;
        let weeklyOffDays = 0, workedMinutes = 0, incompleteDays = 0;
        let cursor = parseDateStr(period.from);
        const endDate = parseDateStr(period.to);
        while (cursor && endDate && cursor <= endDate) {
            const date = todayStr(cursor);
            const dow = cursor.getDay();
            const att = byDate[date];
            let status, deduction = 0, late = 0, worked = 0;
            if (att && att.status === 'leave') { status = 'إجازة'; leaveDays++; }
            else if (att && att.check_in) {
                status = 'حاضر'; presentDays++;
                const calc = lateCalc(emp, att.check_in);
                late = calc.late; deduction = calc.deduction; lateTotal += late;
                const inn = timeToMin(att.check_in), out = timeToMin(att.check_out);
                if (inn !== null && out !== null) { worked = out - inn; if (worked < 0) worked += 24 * 60; workedMinutes += worked; }
                else incompleteDays++;
            } else if (date > today) { status = '—'; }
            else if (weeklyOff >= 0 && dow === weeklyOff) { status = 'إجازة أسبوعية'; weeklyOffDays++; }
            else if (date === today) { status = 'لسه ما حضرش'; }
            else { status = 'غياب'; absentDays++; deduction = r.dayValue; }
            totalDeduction += deduction;
            days.push({ date, dow, status, check_in: att ? att.check_in : null, check_out: att ? att.check_out : null, late, deduction, workedMinutes: worked });
            cursor.setDate(cursor.getDate() + 1);
        }
        const hourlyTotal = (workedMinutes / 60) * r.hourlyRate;
        const baseSalary = periodBaseSalary(emp, period);
        const remaining = baseSalary - totalDeduction;
        return {
            period, days, totalDeduction, presentDays, absentDays, leaveDays, weeklyOffDays,
            lateTotal, lateHours: lateTotal / 60, workedMinutes, workedHours: workedMinutes / 60,
            incompleteDays, checkInCount, checkOutCount,
            hourlyRate: r.hourlyRate, hourlyTotal, baseSalary, remaining,
            approvedTotal: r.payMode === 'hourly' ? hourlyTotal : remaining, payMode: r.payMode
        };
    }
    function monthReport(emp, ym) { return periodReport(emp, monthPeriod(ym)); }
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
        const empty = { name, pct, invoices: 0, salesTotal: 0, returnsCount: 0, returnsTotal: 0, netSales: 0, commission: 0, list: [], returnsList: [] };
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
        return {
            name, pct, invoices: saleRows.length, salesTotal,
            returnsCount: returnRows.length, returnsTotal, netSales,
            commission: netSales * pct / 100,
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
    // حساب الفترة الكامل من مصدر واحد حتى لا تختلف الشاشة عن الطباعة
    function payrollPeriod(emp, periodInput, withMonthlyBreakdown) {
        const period = normalizePeriod(periodInput, emp);
        const rep = periodReport(emp, period);
        const sales = salesPeriod(emp, period);
        const adj = adjustmentsPeriod(emp, period);
        const totalDue = rep.approvedTotal + sales.commission + adj.bonuses - adj.advances;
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
        return { period, rep, sales, adj, totalDue, effectiveHourlyCost, approvedHourlyCost, monthlyBreakdown };
    }
    function payrollMonth(emp, ym) { return payrollPeriod(emp, monthPeriod(ym), false); }
    const DAY_NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

    // ---------- الواجهة ----------
    function injectStyles() {
        if (document.getElementById('empCardStyles')) return;
        const st = document.createElement('style');
        st.id = 'empCardStyles';
        st.textContent = `
        #empCardOverlay{position:fixed;inset:0;z-index:99990;background:rgba(2,6,23,.55);display:none;overflow:auto;padding:14px;box-sizing:border-box;font-family:inherit}
        #empCardOverlay.open{display:block}
        .emp-wrap{max-width:980px;margin:0 auto;background:#ffffff;color:#0f172a;border-radius:18px;padding:18px;box-shadow:0 20px 60px rgba(0,0,0,.35)}
        body.dark-mode .emp-wrap{background:#0f172a;color:#f1f5f9}
        .emp-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
        .emp-title{font-size:1.35rem;font-weight:950}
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
        `;
        document.head.appendChild(st);
    }

    function ensureOverlay() {
        injectStyles();
        let ov = document.getElementById('empCardOverlay');
        if (ov) return ov;
        ov = document.createElement('div');
        ov.id = 'empCardOverlay';
        ov.innerHTML = `<div class="emp-wrap" dir="rtl">
            <div class="emp-head">
                <div class="emp-title">🪪 كارت موظف</div>
                <div id="empManagerTools" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end"></div>
            </div>
            <div id="empPinBox"></div>
            <div id="empCardForm"></div>
            <div id="empCardDetail"></div>
            <div id="empCardList"></div>
        </div>`;
        document.body.appendChild(ov);
        return ov;
    }

    let allPeriodState = monthPeriod(todayStr().slice(0, 7));
    let currentDetailPeriod = monthPeriod(todayStr().slice(0, 7));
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
        const presetEl = document.getElementById('empAllPreset');
        if (!presetEl) return;
        allPeriodState = presetEl.value === 'custom'
            ? readPeriodControls('empAll', null)
            : (presetEl.value === 'month' ? monthPeriod(todayStr().slice(0, 7)) : periodPreset(presetEl.value, null));
        renderManagerTools();
    };
    window.empCardDetailPresetChange = function (id) {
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
        const emp = getEmp(id);
        window.empCardDetail(id, readPeriodControls('empPeriod', emp));
    };

    function renderManagerTools() {
        const tools = document.getElementById('empManagerTools');
        if (!tools) return;
        if (!isManager()) {
            tools.innerHTML = '<button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardClose()">✕ إغلاق</button>';
            return;
        }
        const period = allPeriodState || monthPeriod(todayStr().slice(0, 7));
        tools.innerHTML = `
            <button type="button" class="emp-btn emp-btn-primary" onclick="window.empCardShowForm()">➕ إضافة موظف</button>
            <label style="display:flex;flex-direction:column;gap:4px;font-weight:900;font-size:.85rem">فترة تقرير الكل
                <select id="empAllPreset" onchange="window.empCardAllPresetChange()" style="padding:8px;border-radius:10px;border:1.5px solid #cbd5e1;font-family:inherit">${periodOptions(period.preset)}</select>
            </label>
            <label style="display:flex;flex-direction:column;gap:4px;font-weight:900;font-size:.85rem">من
                <input type="date" id="empAllFrom" value="${esc(period.from)}" style="padding:8px;border-radius:10px;border:1.5px solid #cbd5e1;font-family:inherit">
            </label>
            <label style="display:flex;flex-direction:column;gap:4px;font-weight:900;font-size:.85rem">إلى
                <input type="date" id="empAllTo" value="${esc(period.to)}" style="padding:8px;border-radius:10px;border:1.5px solid #cbd5e1;font-family:inherit">
            </label>
            <button type="button" class="emp-btn emp-btn-primary" onclick="window.empCardPrintAll()">🖨️ تقرير كل الموظفين</button>
            <button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardClose()">✕ إغلاق</button>`;
    }

    function renderList() {
        renderManagerTools();
        const box = document.getElementById('empCardList');
        if (!box) return;
        const manager = isManager();
        if (!manager) {
            const form = document.getElementById('empCardForm'); if (form) form.innerHTML = '';
            const detail = document.getElementById('empCardDetail'); if (detail) detail.innerHTML = '';
        }
        const list = listEmployees();
        if (list === null) {
            box.innerHTML = '<div class="emp-empty">قاعدة البيانات لسه بتجهز… افتح القسم تاني بعد ثواني.</div>';
            return;
        }
        if (!list.length) {
            box.innerHTML = '<div class="emp-empty">' + (manager ? 'لسه مفيش موظفين. دوس «إضافة موظف» وابدأ.' : 'لسه مفيش موظفين. المدير يضيفهم الأول.') + '</div>';
            return;
        }
        box.innerHTML = '<div class="emp-grid">' + list.map(emp => {
            const r = rates(emp);
            const att = getAttendance(emp.id, todayStr());
            const todayTxt = !att || !att.check_in ? 'لسه ما حضرش النهاردة'
                : 'دخول ' + att.check_in + (att.check_out ? ' / خروج ' + att.check_out : ' / لسه شغال');
            if (!manager) {
                return `<div class="emp-card ${emp.is_active ? '' : 'off'}">
                    <div class="emp-name">${esc(emp.name)} ${emp.is_active ? '' : '(موقوف)'}</div>
                    <div class="emp-row"><span>النهاردة</span><b>${esc(todayTxt)}</b></div>
                    <div class="emp-row"><span>الرقم السري</span><b>${emp.attendance_pin_hash ? 'محفوظ ✓' : 'لسه ما اتضبطش'}</b></div>
                    <div class="emp-actions">
                        <button type="button" class="emp-btn emp-btn-in" onclick="window.empCardCheckIn(${emp.id})">🟢 دخول</button>
                        <button type="button" class="emp-btn emp-btn-out" onclick="window.empCardCheckOut(${emp.id})">🟠 خروج</button>
                    </div>
                </div>`;
            }
            return `<div class="emp-card ${emp.is_active ? '' : 'off'}">
                <div class="emp-name">${esc(emp.name)} ${emp.is_active ? '' : '(موقوف)'}</div>
                <div class="emp-row"><span>المرتب الشهري</span><b>${money(emp.monthly_salary)} جنيه</b></div>
                <div class="emp-row"><span>الحساب المعتمد</span><b>${r.payMode === 'hourly' ? 'بالساعة' : 'مرتب شهري'} — الساعة ${money(r.hourlyRate)} جنيه${r.manualHour ? ' (يدوي)' : ' (من المرتب)'}</b></div>
                <div class="emp-row"><span>ميعاد الحضور</span><b>${esc(emp.shift_start || '—')}</b></div>
                <div class="emp-row"><span>ساعات العمل</span><b>${esc(emp.work_hours)} ساعة</b></div>
                <div class="emp-row"><span>نسبة العمولة</span><b>${esc(emp.commission_pct)}%</b></div>
                <div class="emp-row"><span>اليوم / الساعة / الدقيقة</span><b>${money(r.day)} / ${money(r.hour)} / ${money(r.minute)}</b></div>
                <div class="emp-row"><span>النهاردة</span><b>${esc(todayTxt)}</b></div>
                <div class="emp-row"><span>رقم الحضور السري</span><b>${emp.attendance_pin_hash ? 'محفوظ ✓' : 'لسه ما اتضبطش'}</b></div>
                <div class="emp-actions">
                    <button type="button" class="emp-btn emp-btn-in" onclick="window.empCardCheckIn(${emp.id})">🟢 دخول</button>
                    <button type="button" class="emp-btn emp-btn-out" onclick="window.empCardCheckOut(${emp.id})">🟠 خروج</button>
                    <button type="button" class="emp-btn emp-btn-primary" onclick="window.empCardDetail(${emp.id})">الكارت والتقرير</button>
                    <button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardPrintSlip(${emp.id})">🖨️ كشف مرتب</button>
                    <button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardShowForm(${emp.id})">تعديل</button>
                    <button type="button" class="emp-btn emp-btn-danger" onclick="window.empCardDelete(${emp.id})">حذف</button>
                </div>
            </div>`;
        }).join('') + '</div>';
    }

    window.openEmployeeCard = function () {
        ensureOverlay().classList.add('open');
        document.getElementById('empCardForm').innerHTML = '';
        document.getElementById('empCardDetail').innerHTML = '';
        window.empCardPinCancel();
        renderList();
    };
    window.empCardClose = function () {
        window.empCardPinCancel();
        const ov = document.getElementById('empCardOverlay');
        if (ov) ov.classList.remove('open');
    };

    window.empCardShowForm = function (id) {
        if (!requireManager()) return;
        ensureOverlay();
        let emp = { name: '', monthly_salary: '', shift_start: '09:00', work_hours: 8, commission_pct: 0, is_active: 1, late_grace_minutes: 0, weekly_off_day: 5, hourly_rate: '', pay_mode: 'monthly', salesperson_name: '' };
        if (id) {
            const rows = query('SELECT * FROM employees WHERE id = ?;', [id]);
            if (rows.length) emp = rows[0];
        }
        document.getElementById('empCardForm').innerHTML = `
        <form class="emp-form" onsubmit="return window.empCardSave(event, ${id || 'null'})">
            <label>اسم الموظف<input id="empFName" required value="${esc(emp.name)}" placeholder="مثال: أحمد"></label>
            <label>المرتب الشهري (جنيه)<input id="empFSalary" type="number" min="0" step="any" required value="${esc(emp.monthly_salary)}" placeholder="4000"></label>
            <label>سعر الساعة يدوياً (جنيه) — فاضي يعني من المرتب<input id="empFHourly" type="number" min="0" step="any" value="${esc(emp.hourly_rate || '')}" placeholder="مثال: 25"></label>
            <div>
                <div style="font-weight:900;font-size:.9rem;margin-bottom:5px">الحساب المعتمد (اختر واحد)</div>
                <div class="emp-paymode">
                    <label><input type="radio" name="empFPayMode" value="monthly" ${emp.pay_mode !== 'hourly' ? 'checked' : ''}> مرتب شهري</label>
                    <label><input type="radio" name="empFPayMode" value="hourly" ${emp.pay_mode === 'hourly' ? 'checked' : ''}> بالساعة</label>
                </div>
            </div>
            <label>ميعاد الحضور<input id="empFShift" type="time" value="${esc(emp.shift_start || '09:00')}"></label>
            <label>ساعات العمل<input id="empFHours" type="number" min="1" max="24" step="any" value="${esc(emp.work_hours)}"></label>
            <label>نسبة العمولة %<input id="empFComm" type="number" min="0" max="100" step="any" value="${esc(emp.commission_pct)}"></label>
            <label>اسم السيلز على الفاتورة (فاضي يعني اسم الموظف)<input id="empFSalesName" list="empSalesNames" value="${esc(emp.salesperson_name || '')}" placeholder="نفس الاسم في شاشة البيع">
            <datalist id="empSalesNames">${(typeof window.getAllSalespeople === 'function' ? window.getAllSalespeople() : []).map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
            <label>سماح تأخير (دقيقة)<input id="empFGrace" type="number" min="0" step="1" value="${esc(emp.late_grace_minutes || 0)}"></label>
            <label>الإجازة الأسبوعية<select id="empFOff" style="padding:10px;border-radius:10px;border:1.5px solid #cbd5e1;font-family:inherit;font-size:1rem">
                <option value="-1" ${parseInt(emp.weekly_off_day, 10) === -1 ? 'selected' : ''}>مفيش</option>
                ${DAY_NAMES.map((n, i) => `<option value="${i}" ${parseInt(emp.weekly_off_day, 10) === i ? 'selected' : ''}>${n}</option>`).join('')}
            </select></label>
            <label>الرقم السري للحضور (4 لـ 8 أرقام)${id ? ' — فاضي يعني القديم يفضل' : ''}<input id="empFPin" type="password" inputmode="numeric" autocomplete="new-password" maxlength="8" placeholder="${emp.attendance_pin_hash ? 'فيه رقم محفوظ ✓' : 'مثال: 1234'}"></label>
            ${emp.attendance_pin_hash ? '<label class="emp-check"><input id="empFClearPin" type="checkbox"> مسح الرقم السري الحالي (الصح يعني امسح)</label>' : ''}
            <label class="emp-check"><input id="empFActive" type="checkbox" ${emp.is_active ? 'checked' : ''}> مفعّل (الصح يعني شغال)</label>
            <div style="display:flex;gap:8px;align-items:end">
                <button type="submit" class="emp-btn emp-btn-primary">💾 حفظ</button>
                <button type="button" class="emp-btn emp-btn-ghost" onclick="document.getElementById('empCardForm').innerHTML=''">إلغاء</button>
            </div>
        </form>`;
        const n = document.getElementById('empFName'); if (n) n.focus();
    };

    window.empCardSave = function (ev, id) {
        ev.preventDefault();
        if (!requireManager()) return false;
        if (!ensureTables()) { alert('قاعدة البيانات لسه بتجهز، جرّب تاني بعد ثواني.'); return false; }
        const name = document.getElementById('empFName').value.trim();
        const salary = parseFloat(document.getElementById('empFSalary').value) || 0;
        const shift = document.getElementById('empFShift').value || '09:00';
        const hours = parseFloat(document.getElementById('empFHours').value) || 8;
        const comm = Math.min(100, Math.max(0, parseFloat(document.getElementById('empFComm').value) || 0));
        const salesName = document.getElementById('empFSalesName').value.trim() || name;
        const grace = Math.max(0, parseInt(document.getElementById('empFGrace').value, 10) || 0);
        const offDay = parseInt(document.getElementById('empFOff').value, 10);
        const active = document.getElementById('empFActive').checked ? 1 : 0;
        const hourlyRate = Math.max(0, parseFloat(document.getElementById('empFHourly').value) || 0);
        const payModeEl = document.querySelector('input[name="empFPayMode"]:checked');
        const payMode = payModeEl && payModeEl.value === 'hourly' ? 'hourly' : 'monthly';
        if (!name) return false;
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
        const now = new Date().toISOString();
        const d = db();
        if (id) {
            const oldEmp = getEmp(id);
            const finalPinHash = clearPin ? null : (newPinHash || (oldEmp ? oldEmp.attendance_pin_hash || null : null));
            d.run('UPDATE employees SET name=?, monthly_salary=?, shift_start=?, work_hours=?, commission_pct=?, is_active=?, late_grace_minutes=?, weekly_off_day=?, hourly_rate=?, pay_mode=?, salesperson_name=?, attendance_pin_hash=?, updated_at=? WHERE id=?;',
                [name, salary, shift, hours, comm, active, grace, offDay, hourlyRate, payMode, salesName, finalPinHash, now, id]);
        } else {
            d.run('INSERT INTO employees (name, monthly_salary, shift_start, work_hours, commission_pct, is_active, late_grace_minutes, weekly_off_day, hourly_rate, pay_mode, salesperson_name, attendance_pin_hash, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?);',
                [name, salary, shift, hours, comm, active, grace, offDay, hourlyRate, payMode, salesName, newPinHash, now, now]);
        }
        markDirty();
        // يظهر اسم السيلز في قائمة شاشة البيع من غير لمس شاشة البيع
        try {
            const cur = window.BayanSalespeopleDB.list() || [];
            if (!cur.includes(salesName)) window.BayanSalespeopleDB.save([...cur, salesName]);
            if (typeof window.refreshPosSalespersonDropdown === 'function') window.refreshPosSalespersonDropdown();
        } catch (e) { }
        document.getElementById('empCardForm').innerHTML = '';
        renderList();
        return false;
    };

    window.empCardDelete = function (id) {
        if (!requireManager()) return;
        if (!confirm('حذف الموظف ده نهائياً مع سجل حضوره وسلفه ومكافآته؟ المبيعات على الفواتير هتفضل زي ما هي.')) return;
        if (!ensureTables()) return;
        db().run('DELETE FROM employee_adjustments WHERE employee_id = ?;', [id]);
        db().run('DELETE FROM employee_attendance WHERE employee_id = ?;', [id]);
        db().run('DELETE FROM employees WHERE id = ?;', [id]);
        markDirty();
        document.getElementById('empCardDetail').innerHTML = '';
        renderList();
    };

    let currentDetailId = null;
    window.empCardDetail = function (id, periodInput) {
        if (!requireManager()) return;
        const emp = getEmp(id);
        const box = document.getElementById('empCardDetail');
        if (!emp || !box) return;
        const period = periodInput === undefined && currentDetailId === id
            ? currentDetailPeriod
            : normalizePeriod(periodInput || monthPeriod(todayStr().slice(0, 7)), emp);
        currentDetailId = id;
        currentDetailPeriod = period;
        const ym = period.from.slice(0, 7);
        const r = rates(emp);
        const pay = payrollPeriod(emp, period, true);
        const rep = pay.rep;
        const sales = pay.sales;
        const adj = pay.adj;
        const totalDue = pay.totalDue;
        const offName = parseInt(emp.weekly_off_day, 10) >= 0 ? DAY_NAMES[parseInt(emp.weekly_off_day, 10)] : 'مفيش';
        box.innerHTML = `<div class="emp-detail">
            <div class="emp-name">🪪 كارت ${esc(emp.name)}</div>
            <div class="emp-row"><span>الحالة</span><b>${emp.is_active ? 'مفعّل ✓' : 'موقوف'}</b></div>
            <div class="emp-row"><span>المرتب الشهري</span><b>${money(emp.monthly_salary)} جنيه</b></div>
            <div class="emp-row"><span>قيمة اليوم (المرتب ÷ 30) / الساعة / الدقيقة</span><b>${money(r.day)} / ${money(r.hour)} / ${money(r.minute)} جنيه</b></div>
            <div class="emp-row"><span>سعر الساعة / الحساب المعتمد</span><b>${money(r.hourlyRate)} جنيه${r.manualHour ? ' (يدوي)' : ' (مشتق من المرتب)'} / ${r.payMode === 'hourly' ? 'بالساعة' : 'مرتب شهري'}</b></div>
            <div class="emp-row"><span>ميعاد الحضور / ساعات العمل / سماح التأخير</span><b>${esc(emp.shift_start)} / ${esc(emp.work_hours)} ساعة / ${esc(emp.late_grace_minutes || 0)} دقيقة</b></div>
            <div class="emp-row"><span>الإجازة الأسبوعية / نسبة العمولة</span><b>${esc(offName)} / ${esc(emp.commission_pct)}%</b></div>
            <div class="emp-row"><span>رقم الحضور السري</span><b>${emp.attendance_pin_hash ? 'محفوظ ✓' : 'لسه ما اتضبطش'}</b></div>
            <div class="emp-actions">
                <button type="button" class="emp-btn emp-btn-in" onclick="window.empCardCheckIn(${emp.id})">🟢 تسجيل دخول</button>
                <button type="button" class="emp-btn emp-btn-out" onclick="window.empCardCheckOut(${emp.id})">🟠 تسجيل خروج</button>
                <button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardManual(${emp.id})">✏️ تعديل يدوي / إجازة</button>
            </div>
            <div id="empManualForm"></div>
            <div class="emp-report-tools">
                <label>الفترة<select id="empPeriodPreset" onchange="window.empCardDetailPresetChange(${emp.id})">${periodOptions(period.preset)}</select></label>
                <label>من<input type="date" id="empPeriodFrom" value="${esc(period.from)}"></label>
                <label>إلى<input type="date" id="empPeriodTo" value="${esc(period.to)}"></label>
                <button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardDetailPeriodApply(${emp.id})">تطبيق الفترة</button>
                <button type="button" class="emp-btn emp-btn-primary" onclick="window.empCardPrint(${emp.id})">🖨️ طباعة التقرير</button>
                <button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardPrintSlip(${emp.id})">🖨️ طباعة كشف مرتب</button>
                <button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardAdjustmentForm(${emp.id})">➕ سلفة / مكافأة</button>
            </div>
            <div style="margin-top:8px;font-weight:950">الفترة المختارة: ${esc(period.label)} (${esc(period.from)} إلى ${esc(period.to)})</div>
            <div class="emp-totals">
                <div class="emp-total"><div class="v">${rep.presentDays}</div><div class="k">يوم حاضر</div></div>
                <div class="emp-total"><div class="v">${rep.absentDays}</div><div class="k">يوم غياب</div></div>
                <div class="emp-total"><div class="v">${rep.leaveDays + rep.weeklyOffDays}</div><div class="k">يوم إجازة (منها أسبوعية ${rep.weeklyOffDays})</div></div>
                <div class="emp-total"><div class="v">${rep.lateTotal} دقيقة</div><div class="k">إجمالي التأخير (${fmtHours(rep.lateTotal)})</div></div>
                <div class="emp-total"><div class="v">${fmtHours(rep.workedMinutes)}</div><div class="k">اشتغل فعلياً في الفترة${rep.incompleteDays ? ' — ' + rep.incompleteDays + ' يوم بلا خروج' : ''}</div></div>
                <div class="emp-total"><div class="v">${rep.checkInCount} دخول / ${rep.checkOutCount} خروج</div><div class="k">مرات الدخول والخروج في الفترة</div></div>
                <div class="emp-total"><div class="v">${money(rep.hourlyRate)}</div><div class="k">مرتبه واقف في الساعة (جنيه)</div></div>
                <div class="emp-total"><div class="v">${money(pay.effectiveHourlyCost)}</div><div class="k">تكلفة ساعة شغله الفعلية بالمستحق كله (جنيه)</div></div>
                <div class="emp-total"><div class="v">${money(rep.baseSalary)}</div><div class="k">مرتب الفترة قبل الخصم (جنيه)</div></div>
                <div class="emp-total"><div class="v">${money(rep.totalDeduction)}</div><div class="k">إجمالي الخصومات (جنيه)</div></div>
                <div class="emp-total"><div class="v">${money(rep.remaining)}</div><div class="k">باقي المرتب الشهري (جنيه)</div></div>
                <div class="emp-total"><div class="v">${money(rep.hourlyTotal)}</div><div class="k">بالساعة: ${rep.workedHours.toFixed(2)} ساعة × ${money(rep.hourlyRate)} جنيه</div></div>
                <div class="emp-total approved"><div class="v">${money(rep.approvedTotal)}</div><div class="k">الإجمالي المعتمد (${rep.payMode === 'hourly' ? 'بالساعة' : 'مرتب شهري'}) جنيه</div></div>
                <div class="emp-total"><div class="v">${sales.invoices} فاتورة</div><div class="k">باع في الفترة (${esc(sales.name)})</div></div>
                <div class="emp-total"><div class="v">${money(sales.salesTotal)}</div><div class="k">إجمالي مبيعاته (جنيه)</div></div>
                <div class="emp-total"><div class="v">${money(sales.returnsTotal)}</div><div class="k">مرتجع من فواتيره (${sales.returnsCount}) يخصم من العمولة</div></div>
                <div class="emp-total"><div class="v">${money(sales.netSales)}</div><div class="k">صافي المبيعات بعد المرتجع (جنيه)</div></div>
                <div class="emp-total"><div class="v">${money(sales.commission)}</div><div class="k">عمولته ${esc(sales.pct)}% من الصافي (جنيه)</div></div>
                <div class="emp-total"><div class="v">${money(adj.bonuses)}</div><div class="k">مكافآت الفترة (جنيه) +</div></div>
                <div class="emp-total"><div class="v">${money(adj.advances)}</div><div class="k">سلف الفترة (جنيه) −</div></div>
                <div class="emp-total approved"><div class="v">${money(totalDue)}</div><div class="k">إجمالي المستحق: المعتمد + العمولة + المكافآت − السلف (جنيه)</div></div>
            </div>
            <div id="empAdjustmentForm"></div>
            ${adj.list.length ? `<div style="overflow:auto"><table class="emp-table">
                <tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>ملاحظة</th><th>سجلها</th><th>إجراء</th></tr>
                ${adj.list.map(a => `<tr>
                    <td>${esc(a.adj_date)}</td>
                    <td>${a.adj_type === 'bonus' ? 'مكافأة +' : 'سلفة −'}</td>
                    <td>${money(Math.abs(Number(a.amount) || 0))}</td>
                    <td>${esc(a.note || '—')}</td>
                    <td>${esc(a.created_by || '—')}</td>
                    <td><button type="button" class="emp-btn emp-btn-ghost" onclick="window.empCardAdjustmentForm(${emp.id}, ${a.id})">تعديل</button>
                    <button type="button" class="emp-btn emp-btn-danger" onclick="window.empCardAdjustmentDelete(${emp.id}, ${a.id})">حذف</button></td>
                </tr>`).join('')}
            </table></div>` : '<div style="margin-top:8px;opacity:.8;font-weight:800">مفيش سلف أو مكافآت في الفترة دي.</div>'}
            ${pay.monthlyBreakdown.length ? `<div style="overflow:auto"><table class="emp-table">
                <tr><th>الشهر</th><th>حاضر</th><th>غياب</th><th>تأخير</th><th>اشتغل</th><th>دخول / خروج</th><th>المعتمد</th><th>عمولة</th><th>مكافآت +</th><th>سلف −</th><th>المستحق</th></tr>
                ${pay.monthlyBreakdown.map(m => `<tr>
                    <td>${esc(m.ym)}</td><td>${m.pay.rep.presentDays}</td><td>${m.pay.rep.absentDays}</td>
                    <td>${m.pay.rep.lateTotal} دقيقة</td><td>${fmtHours(m.pay.rep.workedMinutes)}</td>
                    <td>${m.pay.rep.checkInCount} / ${m.pay.rep.checkOutCount}</td>
                    <td>${money(m.pay.rep.approvedTotal)}</td><td>${money(m.pay.sales.commission)}</td>
                    <td>${money(m.pay.adj.bonuses)}</td><td>${money(m.pay.adj.advances)}</td>
                    <td><b>${money(m.pay.totalDue)}</b></td>
                </tr>`).join('')}
            </table></div>` : ''}
            ${!pay.monthlyBreakdown.length && sales.list.length ? `<div style="overflow:auto"><table class="emp-table">
                <tr><th>فاتورة بيع</th><th>التاريخ</th><th>العميل</th><th>الإجمالي</th></tr>
                ${sales.list.map(inv => `<tr><td>#${esc(inv.invoiceId)}</td><td>${esc(inv.date)}</td><td>${esc(inv.partner || 'عميل نقدي')}</td><td>${money(inv.total)}</td></tr>`).join('')}
            </table></div>` : (pay.monthlyBreakdown.length ? '' : '<div style="margin-top:8px;opacity:.8;font-weight:800">مفيش فواتير بيع باسم السيلز ده في الفترة دي.</div>')}
            ${pay.monthlyBreakdown.length ? '' : `<div style="overflow:auto"><table class="emp-table">
                <tr><th>التاريخ</th><th>اليوم</th><th>الحالة</th><th>دخول</th><th>خروج</th><th>ساعات فعلية</th><th>تأخير</th><th>خصم</th></tr>
                ${rep.days.map(d => `<tr>
                    <td>${esc(d.date)}</td><td>${DAY_NAMES[d.dow]}</td>
                    <td class="${d.status === 'غياب' ? 'emp-absent' : ''}">${esc(d.status)}</td>
                    <td>${esc(d.check_in || '—')}</td><td>${esc(d.check_out || '—')}</td>
                    <td>${d.workedMinutes ? fmtHours(d.workedMinutes) : '—'}</td>
                    <td>${d.late ? d.late + ' دقيقة' : '—'}</td>
                    <td>${d.deduction ? money(d.deduction) : '—'}</td>
                </tr>`).join('')}
            </table></div>`}
            <div style="margin-top:8px;opacity:.8;font-weight:800">العمولة على صافي المبيعات بعد المرتجع، والمرتجع مربوط بفاتورته الأصلية.</div>
        </div>`;
        box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };

    window.empCardManual = function (id) {
        if (!requireManager()) return;
        const box = document.getElementById('empManualForm');
        if (!box) return;
        box.innerHTML = `<form class="emp-form" onsubmit="return window.empCardManualSave(event, ${id})">
            <label>التاريخ<input id="empMDate" type="date" required value="${todayStr()}"></label>
            <label>الحالة<select id="empMStatus" style="padding:10px;border-radius:10px;border:1.5px solid #cbd5e1;font-family:inherit;font-size:1rem">
                <option value="present">حاضر</option><option value="leave">إجازة (من غير خصم)</option>
            </select></label>
            <label>وقت الدخول<input id="empMIn" type="time"></label>
            <label>وقت الخروج<input id="empMOut" type="time"></label>
            <div style="display:flex;gap:8px;align-items:end">
                <button type="submit" class="emp-btn emp-btn-primary">💾 حفظ اليوم</button>
                <button type="button" class="emp-btn emp-btn-ghost" onclick="document.getElementById('empManualForm').innerHTML=''">إلغاء</button>
            </div>
        </form>`;
    };
    window.empCardManualSave = function (ev, id) {
        ev.preventDefault();
        if (!requireManager()) return false;
        const emp = getEmp(id); if (!emp) return false;
        const date = document.getElementById('empMDate').value;
        const status = document.getElementById('empMStatus').value;
        const inn = document.getElementById('empMIn').value || null;
        const out = document.getElementById('empMOut').value || null;
        if (!date) return false;
        if (status === 'present' && !inn) { alert('اكتب وقت الدخول أو اختر إجازة.'); return false; }
        if (status === 'present' && inn && out && timeToMin(out) <= timeToMin(inn) &&
            !confirm('الخروج قبل الدخول أو زيه، هيتحسب وردية ليلية لليوم اللي بعده. أكمل؟')) return false;
        saveAttendance(emp, date, inn, out, status, 'تعديل يدوي');
        renderList();
        window.empCardDetail(id, date.slice(0, 7));
        return false;
    };

    window.empCardAdjustmentForm = function (empId, adjId) {
        if (!requireManager()) return;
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
            <div style="display:flex;gap:8px;align-items:end">
                <button type="submit" class="emp-btn emp-btn-primary">💾 حفظ</button>
                <button type="button" class="emp-btn emp-btn-ghost" onclick="document.getElementById('empAdjustmentForm').innerHTML=''">إلغاء</button>
            </div>
        </form>`;
        const amount = document.getElementById('empAdjAmount'); if (amount) amount.focus();
    };
    window.empCardAdjustmentSave = function (ev, empId, adjId) {
        ev.preventDefault();
        if (!requireManager()) return false;
        if (!ensureTables() || !getEmp(empId)) return false;
        const type = document.getElementById('empAdjType').value === 'bonus' ? 'bonus' : 'advance';
        const date = document.getElementById('empAdjDate').value;
        const amount = Math.abs(parseFloat(document.getElementById('empAdjAmount').value) || 0);
        const note = document.getElementById('empAdjNote').value.trim() || null;
        if (!date || !(amount > 0)) { alert('اكتب التاريخ ومبلغ أكبر من صفر.'); return false; }
        const now = new Date().toISOString();
        const d = db();
        if (adjId) {
            d.run('UPDATE employee_adjustments SET adj_date=?, adj_type=?, amount=?, note=?, updated_at=? WHERE id=? AND employee_id=?;',
                [date, type, amount, note, now, adjId, empId]);
        } else {
            d.run('INSERT INTO employee_adjustments (employee_id, adj_date, adj_type, amount, note, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?);',
                [empId, date, type, amount, note, actorName() || null, now, now]);
        }
        markDirty();
        renderList();
        window.empCardDetail(empId, date.slice(0, 7));
        return false;
    };
    window.empCardAdjustmentDelete = function (empId, adjId) {
        if (!requireManager()) return;
        if (!confirm('حذف السلفة / المكافأة دي؟')) return;
        if (!ensureTables()) return;
        db().run('DELETE FROM employee_adjustments WHERE id = ? AND employee_id = ?;', [adjId, empId]);
        markDirty();
        renderList();
        window.empCardDetail(empId);
    };

    function openPrintWindow(title, bodyHtml) {
        const w = window.open('', '_blank');
        if (!w) { alert('المتصفح منع نافذة الطباعة، اسمح بالنوافذ المنبثقة وجرّب تاني.'); return false; }
        w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
            <title>${esc(title)}</title>
            <style>body{font-family:Cairo,Tahoma,sans-serif;padding:20px;color:#0f172a}
            table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid #94a3b8;padding:5px;text-align:center}
            th{background:#e0f2fe}h2{margin:0 0 4px}.sum{font-weight:900;margin:8px 0}
            .slip{max-width:760px;margin:0 auto;border:2px solid #0f172a;border-radius:14px;padding:20px}
            .sign{display:flex;justify-content:space-between;gap:30px;margin-top:42px;font-weight:900}
            @media print{body{padding:0}.slip{border-color:#000}}</style></head><body>${bodyHtml}</body></html>`);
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
    window.empCardPrintSlip = function (id) {
        if (!requireManager()) return;
        const emp = getEmp(id); if (!emp) return;
        const period = selectedPrintPeriod(emp);
        const pay = payrollPeriod(emp, period, true);
        const rep = pay.rep, sales = pay.sales, adj = pay.adj;
        const adjRows = adj.list.length ? adj.list.map(a => `<tr>
            <td>${esc(a.adj_date)}</td><td>${a.adj_type === 'bonus' ? 'مكافأة' : 'سلفة'}</td>
            <td>${a.adj_type === 'bonus' ? '+' : '−'} ${money(Math.abs(Number(a.amount) || 0))}</td>
            <td>${esc(a.note || '—')}</td></tr>`).join('')
            : '<tr><td colspan="4">مفيش سلف أو مكافآت في الفترة دي</td></tr>';
        openPrintWindow('كشف مرتب ' + emp.name + ' ' + period.label, `<div class="slip">
            <h2>🧾 كشف مرتب — ${esc(emp.name)}</h2>
            <div>الفترة: ${esc(period.label)} (${esc(period.from)} إلى ${esc(period.to)}) | الحالة: ${emp.is_active ? 'مفعّل' : 'موقوف'} | الحساب المعتمد: ${rep.payMode === 'hourly' ? 'بالساعة' : 'مرتب شهري'}</div>
            <div class="sum">حاضر ${rep.presentDays} يوم | غياب ${rep.absentDays} يوم | إجازة ${rep.leaveDays + rep.weeklyOffDays} يوم |
            إجمالي التأخير ${rep.lateTotal} دقيقة (${fmtHours(rep.lateTotal)}) | اشتغل فعلياً ${fmtHours(rep.workedMinutes)} |
            دخول ${rep.checkInCount} مرة | خروج ${rep.checkOutCount} مرة${rep.incompleteDays ? ' | ' + rep.incompleteDays + ' يوم بلا خروج' : ''}</div>
            <div class="sum">مرتبه واقف في الساعة ${money(rep.hourlyRate)} جنيه |
            تكلفة ساعة شغله الفعلية بالمستحق كله ${money(pay.effectiveHourlyCost)} جنيه</div>
            <table>
                <tr><th>البند</th><th>المبلغ (جنيه)</th></tr>
                <tr><td>المرتب الشهري</td><td>${money(emp.monthly_salary)}</td></tr>
                <tr><td>مرتب الفترة قبل الخصم</td><td>${money(rep.baseSalary)}</td></tr>
                <tr><td>إجمالي الخصومات</td><td>− ${money(rep.totalDeduction)}</td></tr>
                <tr><td>الإجمالي المعتمد (${rep.payMode === 'hourly' ? 'بالساعة' : 'مرتب شهري'})</td><td>${money(rep.approvedTotal)}</td></tr>
                <tr><td>عمولة المبيعات ${esc(sales.pct)}% من صافي ${money(sales.netSales)}</td><td>+ ${money(sales.commission)}</td></tr>
                <tr><td>المكافآت</td><td>+ ${money(adj.bonuses)}</td></tr>
                <tr><td>السلف</td><td>− ${money(adj.advances)}</td></tr>
                <tr><th>إجمالي المستحق</th><th>${money(pay.totalDue)}</th></tr>
            </table>
            <h3>تفاصيل السلف والمكافآت</h3>
            <table><tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>ملاحظة</th></tr>${adjRows}</table>
            <div class="sign"><span>توقيع الموظف: ....................</span><span>توقيع المدير: ....................</span></div>
        </div>`);
    };
    window.empCardPrintAll = function () {
        if (!requireManager()) return;
        const list = listEmployees();
        if (!list || !list.length) { alert('لسه مفيش موظفين لطباعة تقريرهم.'); return; }
        const period = readPeriodControls('empAll', null);
        allPeriodState = period;
        const totals = { approved: 0, commission: 0, bonuses: 0, advances: 0, due: 0 };
        const rows = list.map(emp => {
            const pay = payrollPeriod(emp, period, false);
            totals.approved += pay.rep.approvedTotal;
            totals.commission += pay.sales.commission;
            totals.bonuses += pay.adj.bonuses;
            totals.advances += pay.adj.advances;
            totals.due += pay.totalDue;
            return `<tr>
                <td>${esc(emp.name)}${emp.is_active ? '' : ' (موقوف)'}</td>
                <td>${pay.rep.presentDays}</td><td>${pay.rep.absentDays}</td>
                <td>${pay.rep.leaveDays + pay.rep.weeklyOffDays}</td><td>${pay.rep.lateTotal}</td>
                <td>${fmtHours(pay.rep.workedMinutes)}</td><td>${pay.rep.checkInCount} / ${pay.rep.checkOutCount}</td>
                <td>${money(pay.rep.hourlyRate)}</td><td>${money(pay.effectiveHourlyCost)}</td>
                <td>${money(pay.rep.totalDeduction)}</td><td>${money(pay.rep.approvedTotal)}</td>
                <td>${money(pay.sales.commission)}</td><td>${money(pay.adj.bonuses)}</td>
                <td>${money(pay.adj.advances)}</td><th>${money(pay.totalDue)}</th>
            </tr>`;
        }).join('');
        openPrintWindow('تقرير كل الموظفين ' + period.label, `
            <h2>🪪 تقرير كل الموظفين — ${esc(period.label)}</h2>
            <div>من ${esc(period.from)} إلى ${esc(period.to)}</div>
            <div class="sum">عدد الموظفين ${list.length} | إجمالي المستحق للكل ${money(totals.due)} جنيه</div>
            <table>
                <tr><th>الموظف</th><th>حاضر</th><th>غياب</th><th>إجازة</th><th>تأخير (دقيقة)</th>
                <th>اشتغل</th><th>دخول / خروج</th><th>سعر الساعة</th><th>تكلفة ساعة الشغل</th>
                <th>خصومات</th><th>المعتمد</th><th>عمولة</th><th>مكافآت +</th><th>سلف −</th><th>المستحق</th></tr>
                ${rows}
                <tr><th>الإجمالي</th><th colspan="9"></th><th>${money(totals.approved)}</th>
                <th>${money(totals.commission)}</th><th>${money(totals.bonuses)}</th>
                <th>${money(totals.advances)}</th><th>${money(totals.due)}</th></tr>
            </table>
            <div class="sum">المستحق لكل موظف = المعتمد + العمولة + المكافآت − السلف.</div>`);
    };

    window.empCardPrint = function (id) {
        if (!requireManager()) return;
        const emp = getEmp(id); if (!emp) return;
        const period = selectedPrintPeriod(emp);
        const pay = payrollPeriod(emp, period, true);
        const rep = pay.rep;
        const sales = pay.sales;
        const adj = pay.adj;
        const totalDue = pay.totalDue;
        const w = window.open('', '_blank');
        if (!w) { alert('المتصفح منع نافذة الطباعة، اسمح بالنوافذ المنبثقة وجرّب تاني.'); return; }
        w.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
            <title>تقرير موظف ${esc(emp.name)} ${esc(period.label)}</title>
            <style>body{font-family:Cairo,Tahoma,sans-serif;padding:20px;color:#0f172a}
            table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid #94a3b8;padding:5px;text-align:center}
            th{background:#e0f2fe}h2{margin:0 0 4px}.sum{font-weight:900;margin:8px 0}</style></head><body>
            <h2>🪪 تقرير كارت موظف — ${esc(emp.name)}</h2>
            <div>الفترة: ${esc(period.label)} (${esc(period.from)} إلى ${esc(period.to)}) | المرتب الشهري ${money(emp.monthly_salary)} جنيه | مرتب الفترة قبل الخصم ${money(rep.baseSalary)} جنيه | سعر الساعة ${money(rep.hourlyRate)} جنيه | تكلفة ساعة الشغل الفعلية ${money(pay.effectiveHourlyCost)} جنيه |
            الحساب المعتمد: ${rep.payMode === 'hourly' ? 'بالساعة' : 'مرتب شهري'} | ميعاد الحضور ${esc(emp.shift_start)}</div>
            <div class="sum">حاضر ${rep.presentDays} يوم | غياب ${rep.absentDays} يوم | إجازة ${rep.leaveDays + rep.weeklyOffDays} يوم (أسبوعية ${rep.weeklyOffDays}) |
            إجمالي التأخير ${rep.lateTotal} دقيقة (${fmtHours(rep.lateTotal)}) | اشتغل فعلياً ${fmtHours(rep.workedMinutes)} |
            دخول ${rep.checkInCount} مرة | خروج ${rep.checkOutCount} مرة${rep.incompleteDays ? ' | ' + rep.incompleteDays + ' يوم بلا خروج' : ''}</div>
            <div class="sum">إجمالي الخصومات ${money(rep.totalDeduction)} جنيه | باقي مرتب الفترة ${money(rep.remaining)} جنيه |
            بالساعة ${rep.workedHours.toFixed(2)} ساعة × ${money(rep.hourlyRate)} = ${money(rep.hourlyTotal)} جنيه |
            الإجمالي المعتمد ${money(rep.approvedTotal)} جنيه</div>
            <div class="sum">المبيعات باسم «${esc(sales.name)}»: ${sales.invoices} فاتورة بإجمالي ${money(sales.salesTotal)} جنيه |
            مرتجع ${sales.returnsCount} بإجمالي ${money(sales.returnsTotal)} جنيه يخصم من العمولة |
            صافي ${money(sales.netSales)} جنيه | عمولة ${esc(sales.pct)}% = ${money(sales.commission)} جنيه |
            مكافآت ${money(adj.bonuses)} جنيه | سلف ${money(adj.advances)} جنيه |
            إجمالي المستحق (المعتمد + العمولة + المكافآت − السلف) ${money(totalDue)} جنيه</div>
            ${adj.list.length ? `<table style="margin-bottom:12px"><tr><th>تاريخ السلفة / المكافأة</th><th>النوع</th><th>المبلغ</th><th>ملاحظة</th></tr>
            ${adj.list.map(a => `<tr><td>${esc(a.adj_date)}</td><td>${a.adj_type === 'bonus' ? 'مكافأة +' : 'سلفة −'}</td><td>${money(Math.abs(Number(a.amount) || 0))}</td><td>${esc(a.note || '—')}</td></tr>`).join('')}
            </table>` : ''}
            ${pay.monthlyBreakdown.length ? `<table>
                <tr><th>الشهر</th><th>حاضر</th><th>غياب</th><th>تأخير</th><th>اشتغل</th><th>دخول / خروج</th><th>المعتمد</th><th>عمولة</th><th>مكافآت +</th><th>سلف −</th><th>المستحق</th></tr>
                ${pay.monthlyBreakdown.map(m => `<tr><td>${esc(m.ym)}</td><td>${m.pay.rep.presentDays}</td><td>${m.pay.rep.absentDays}</td>
                    <td>${m.pay.rep.lateTotal} دقيقة</td><td>${fmtHours(m.pay.rep.workedMinutes)}</td>
                    <td>${m.pay.rep.checkInCount} / ${m.pay.rep.checkOutCount}</td>
                    <td>${money(m.pay.rep.approvedTotal)}</td><td>${money(m.pay.sales.commission)}</td>
                    <td>${money(m.pay.adj.bonuses)}</td><td>${money(m.pay.adj.advances)}</td>
                    <td><b>${money(m.pay.totalDue)}</b></td></tr>`).join('')}
            </table>` : `<table><tr><th>التاريخ</th><th>اليوم</th><th>الحالة</th><th>دخول</th><th>خروج</th><th>ساعات فعلية</th><th>تأخير</th><th>خصم</th></tr>
            ${rep.days.map(d => `<tr><td>${esc(d.date)}</td><td>${DAY_NAMES[d.dow]}</td><td>${esc(d.status)}</td>
                <td>${esc(d.check_in || '—')}</td><td>${esc(d.check_out || '—')}</td>
                <td>${d.workedMinutes ? fmtHours(d.workedMinutes) : '—'}</td>
                <td>${d.late ? d.late + ' دقيقة' : '—'}</td><td>${d.deduction ? money(d.deduction) : '—'}</td></tr>`).join('')}
            </table>`}</body></html>`);
        w.document.close();
        w.focus();
        setTimeout(() => w.print(), 300);
    };

    // زر القسم يُحقن ديناميكياً جنب زر الإعدادات في الشاشة الرئيسية
    function injectTile() {
        if (document.getElementById('empCardTile')) return true;
        const settingsTile = document.querySelector('.dm-sec-settings');
        if (!settingsTile || !settingsTile.parentNode) return false;
        const tile = document.createElement('div');
        tile.id = 'empCardTile';
        tile.className = 'dm-mid-tile';
        tile.setAttribute('style', 'flex:1;height:95px;min-width:0;cursor:pointer;position:relative');
        tile.innerHTML = `<span aria-label="جديد" style="position:absolute;top:6px;inset-inline-start:6px;background:linear-gradient(135deg,#ef4444,#dc2626);color:#fff;font-size:0.6rem;font-weight:900;letter-spacing:0.06em;line-height:1;padding:3px 7px;border-radius:999px;box-shadow:0 2px 6px rgba(220,38,38,0.45);pointer-events:none">NEW</span>
            <span class="icon" style="font-size:26px;line-height:1">🪪</span>
            <span class="label" style="font-size:0.95rem;font-weight:800">كارت موظف</span>`;
        tile.addEventListener('click', window.openEmployeeCard);
        settingsTile.parentNode.insertBefore(tile, settingsTile);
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
