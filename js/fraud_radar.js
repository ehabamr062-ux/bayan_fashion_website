// =========================================================================
// 🛡️ رادار رقابة الكاشير ومنع التلاعب (Anti-Fraud & Cashier Audit Radar)
// مخصص للمدير فقط - يعمل بصمت تام في الخلفية بدون أي تعطيل أو تنبيه للكاشير
// الإصدار: V5.2.3
// =========================================================================
(function () {
    'use strict';

    const STORAGE_KEY_EVENTS = 'bayan_fraud_radar_events_v1';
    const STORAGE_KEY_CONFIG = 'bayan_fraud_radar_config_v1';
    const MAX_EVENTS = 1500;

    const DEFAULT_CONFIG = {
        warnDeleteCount: 4,          // عدد محذوفات السلة لبدء التنبيه الأصفر
        criticalDeleteCount: 8,      // عدد محذوفات السلة للتنبيه الأحمر
        highValueThreshold: 500,     // قيمة الصنف المحذوف المريب (ج.م)
        criticalValueTotal: 2000,    // إجمالي قيمة المحذوفات للتنبيه الأحمر (ج.م)
        maxDiscountPct: 15,          // نسبة الخصم اليدوي المريبة (%)
        maxDiscountAmount: 200,      // مبلغ الخصم اليدوي المريب (ج.م)
        trackAdminActions: false     // هل يتم رصد حركات المدير نفسه؟ (افتراضي: لا، الكاشيرات فقط)
    };

    let _eventsCache = null;
    let _configCache = null;
    let _loadedFromDb = false;

    function isRadarAdmin() {
        try {
            const u = window.currentUser;
            if (!u) return false;
            return (
                u.role === 'admin' ||
                u.isAdmin === true ||
                u.id === 'admin' ||
                String(u.role || '').toLowerCase() === 'manager' ||
                String(u.role || '').toLowerCase() === 'owner'
            );
        } catch (_) {
            return false;
        }
    }

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function getTodayISO() {
        return new Date().toLocaleDateString('en-CA');
    }

    function loadSyncFromLocal() {
        if (!_eventsCache) {
            try {
                const raw = localStorage.getItem(STORAGE_KEY_EVENTS);
                const parsed = raw ? JSON.parse(raw) : [];
                _eventsCache = Array.isArray(parsed) ? parsed : [];
            } catch (_) {
                _eventsCache = [];
            }
        }
        if (!_configCache) {
            try {
                const raw = localStorage.getItem(STORAGE_KEY_CONFIG);
                const parsed = raw ? JSON.parse(raw) : {};
                _configCache = Object.assign({}, DEFAULT_CONFIG, parsed || {});
            } catch (_) {
                _configCache = Object.assign({}, DEFAULT_CONFIG);
            }
        }
    }

    function parseStoredValue(raw) {
        if (raw == null) return null;
        if (typeof raw === 'string') {
            try { return JSON.parse(raw); } catch (_) { return null; }
        }
        return raw;
    }

    async function hydrateFromDb() {
        loadSyncFromLocal();
        const dbReady = (typeof db !== 'undefined' && db && db.settings && typeof db.settings.get === 'function');
        const sqliteReady = (window.BayanSQLite && window.BayanSQLite.db);
        if (_loadedFromDb) return;
        if (!dbReady && !sqliteReady) return; // سنعيد المحاولة فور جاهزية قاعدة البيانات
        _loadedFromDb = true;
        try {
            let evRow = null;
            let cfgRow = null;
            if (dbReady) {
                evRow = await db.settings.get(STORAGE_KEY_EVENTS).catch(() => null);
                cfgRow = await db.settings.get(STORAGE_KEY_CONFIG).catch(() => null);
            } else if (sqliteReady && typeof window.BayanSQLite.get === 'function') {
                evRow = window.BayanSQLite.get('settings', STORAGE_KEY_EVENTS);
                cfgRow = window.BayanSQLite.get('settings', STORAGE_KEY_CONFIG);
            }
            const parsedEv = parseStoredValue(evRow && evRow.value !== undefined ? evRow.value : evRow);
            if (Array.isArray(parsedEv) && parsedEv.length > 0) {
                // دمج آمن مع ما في localStorage دون فقدان أحدث الأحداث
                const map = new Map();
                parsedEv.forEach(e => { if (e && e.id) map.set(e.id, e); });
                (_eventsCache || []).forEach(e => { if (e && e.id) map.set(e.id, e); });
                _eventsCache = Array.from(map.values())
                    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
                    .slice(0, MAX_EVENTS);
                try { localStorage.setItem(STORAGE_KEY_EVENTS, JSON.stringify(_eventsCache)); } catch (_) { }
            }
            const parsedCfg = parseStoredValue(cfgRow && cfgRow.value !== undefined ? cfgRow.value : cfgRow);
            if (parsedCfg && typeof parsedCfg === 'object' && !Array.isArray(parsedCfg)) {
                _configCache = Object.assign({}, DEFAULT_CONFIG, parsedCfg);
                try { localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(_configCache)); } catch (_) { }
            }
        } catch (_) { }
    }

    function persistEvents() {
        const data = _eventsCache || [];
        try {
            localStorage.setItem(STORAGE_KEY_EVENTS, JSON.stringify(data));
        } catch (_) { }
        try {
            if (typeof db !== 'undefined' && db && db.settings && typeof db.settings.put === 'function') {
                db.settings.put({ id: STORAGE_KEY_EVENTS, value: data }).catch(() => { });
            } else if (window.BayanSQLite && window.BayanSQLite.db && typeof window.BayanSQLite.put === 'function') {
                window.BayanSQLite.put('settings', { id: STORAGE_KEY_EVENTS, value: data });
            }
            if (window.BayanSQLite && typeof window.BayanSQLite.schedulePersist === 'function') {
                window.BayanSQLite.schedulePersist(50);
            }
        } catch (_) { }
    }

    function persistConfig() {
        const cfg = _configCache || DEFAULT_CONFIG;
        try {
            localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(cfg));
        } catch (_) { }
        try {
            if (typeof db !== 'undefined' && db && db.settings && typeof db.settings.put === 'function') {
                db.settings.put({ id: STORAGE_KEY_CONFIG, value: cfg }).catch(() => { });
            } else if (window.BayanSQLite && window.BayanSQLite.db && typeof window.BayanSQLite.put === 'function') {
                window.BayanSQLite.put('settings', { id: STORAGE_KEY_CONFIG, value: cfg });
            }
            if (window.BayanSQLite && typeof window.BayanSQLite.schedulePersist === 'function') {
                window.BayanSQLite.schedulePersist(50);
            }
        } catch (_) { }
    }

    function getActiveUserInfo() {
        const u = window.currentUser || {};
        return {
            name: String(u.name || u.username || 'مستخدم غير محدد').trim(),
            id: String(u.id || u.username || 'unknown'),
            role: String(u.role || 'cashier'),
            isAdmin: isRadarAdmin(),
            warehouse: (typeof window.getCurrentActiveWarehouse === 'function'
                ? window.getCurrentActiveWarehouse()
                : (document.getElementById('posWarehouse')?.value || 'المخزن الرئيسي'))
        };
    }

    // 🔇 دالة الرصد الصامت — لا تُظهر أي إشعار أو تعطيل للكاشير نهائياً
    function recordEvent(type, payload = {}) {
        try {
            loadSyncFromLocal();
            const user = getActiveUserInfo();
            const cfg = _configCache || DEFAULT_CONFIG;

            // لا نرصد حركات المدير إلا إذا فعّل الخيار بنفسه
            if (user.isAdmin && !cfg.trackAdminActions) return;

            const now = new Date();
            const amount = parseFloat(payload.amount) || 0;
            let severity = payload.severity || 'low';

            if (type === 'cart_item_delete') {
                if (amount >= (cfg.highValueThreshold || 500)) severity = 'high';
                else severity = 'low';
            } else if (type === 'cart_clear') {
                severity = amount >= (cfg.highValueThreshold || 500) ? 'high' : 'medium';
            } else if (type === 'high_discount') {
                severity = 'high';
            } else if (type === 'invoice_delete') {
                severity = 'high';
            } else if (type === 'sales_return') {
                severity = amount >= (cfg.highValueThreshold || 500) ? 'medium' : 'low';
            }

            const evt = {
                id: 'FR_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
                timestamp: now.getTime(),
                dateISO: now.toLocaleDateString('en-CA'),
                time: now.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
                cashier: user.name,
                cashierId: user.id,
                role: user.role,
                warehouse: payload.warehouse || user.warehouse,
                type: type,
                severity: severity,
                title: payload.title || getTypeMeta(type).label,
                product: payload.product || '',
                size: payload.size || '',
                color: payload.color || '',
                qty: parseFloat(payload.qty) || 0,
                amount: amount,
                details: payload.details || '',
                invoiceId: payload.invoiceId || ''
            };

            _eventsCache.unshift(evt);
            if (_eventsCache.length > MAX_EVENTS) {
                _eventsCache = _eventsCache.slice(0, MAX_EVENTS);
            }
            persistEvents();
            updateAdminBadge();
        } catch (_) {
            // صمت تام — لا نسمح أبداً لأي خطأ في الرادار بتعطيل شاشة البيع
        }
    }

    function getTypeMeta(type) {
        switch (type) {
            case 'cart_item_delete':
                return { label: 'حذف صنف من السلة', icon: '🗑️', color: '#dc2626', bg: '#fef2f2' };
            case 'cart_clear':
                return { label: 'تفريغ/إلغاء سلة بيع', icon: '🧹', color: '#ea580c', bg: '#fff7ed' };
            case 'high_discount':
                return { label: 'خصم يدوي مرتفع', icon: '🏷️', color: '#d97706', bg: '#fffbeb' };
            case 'sales_return':
                return { label: 'مرتجع مبيعات', icon: '🔄', color: '#7c3aed', bg: '#f5f3ff' };
            case 'invoice_delete':
                return { label: 'حذف فاتورة مسجلة', icon: '⚠️', color: '#b91c1c', bg: '#fef2f2' };
            default:
                return { label: 'تنبيه رقابي', icon: '🛡️', color: '#475569', bg: '#f8fafc' };
        }
    }

    function filterEvents(rangeKey, cashierFilter, typeFilter, searchText) {
        loadSyncFromLocal();
        const today = getTodayISO();
        let minDate = '';
        if (rangeKey === 'today') {
            minDate = today;
        } else if (rangeKey === '7d') {
            const d = new Date();
            d.setDate(d.getDate() - 6);
            minDate = d.toLocaleDateString('en-CA');
        } else if (rangeKey === '30d') {
            const d = new Date();
            d.setDate(d.getDate() - 29);
            minDate = d.toLocaleDateString('en-CA');
        }

        const q = String(searchText || '').trim().toLowerCase();
        return (_eventsCache || []).filter(e => {
            if (!e) return false;
            if (minDate && (e.dateISO || '') < minDate) return false;
            if (cashierFilter && cashierFilter !== 'all' && e.cashier !== cashierFilter) return false;
            if (typeFilter && typeFilter !== 'all' && e.type !== typeFilter) return false;
            if (q) {
                const hay = `${e.cashier} ${e.product} ${e.details} ${e.invoiceId} ${e.title}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }

    function computeCashierScores(events) {
        const cfg = _configCache || DEFAULT_CONFIG;
        const map = new Map();
        events.forEach(e => {
            const key = e.cashier || 'غير محدد';
            if (!map.has(key)) {
                map.set(key, {
                    cashier: key,
                    cartDeletes: 0,
                    cartDeleteValue: 0,
                    cartClears: 0,
                    highDiscounts: 0,
                    salesReturns: 0,
                    invoiceDeletes: 0,
                    highSeverityCount: 0,
                    totalEvents: 0
                });
            }
            const s = map.get(key);
            s.totalEvents++;
            if (e.severity === 'high') s.highSeverityCount++;
            if (e.type === 'cart_item_delete') {
                s.cartDeletes++;
                s.cartDeleteValue += (parseFloat(e.amount) || 0);
            } else if (e.type === 'cart_clear') {
                s.cartClears++;
                s.cartDeleteValue += (parseFloat(e.amount) || 0);
            } else if (e.type === 'high_discount') {
                s.highDiscounts++;
            } else if (e.type === 'sales_return') {
                s.salesReturns++;
            } else if (e.type === 'invoice_delete') {
                s.invoiceDeletes++;
            }
        });

        return Array.from(map.values()).map(s => {
            let status = 'safe';
            let statusLabel = '🟢 سليم';
            let statusColor = '#059669';
            let statusBg = '#ecfdf5';

            const isCritical =
                s.cartDeletes >= (cfg.criticalDeleteCount || 8) ||
                s.cartDeleteValue >= (cfg.criticalValueTotal || 2000) ||
                s.invoiceDeletes >= 1 ||
                s.highSeverityCount >= 3;

            const isWarn =
                s.cartDeletes >= (cfg.warnDeleteCount || 4) ||
                s.cartClears >= 2 ||
                s.highDiscounts >= 1 ||
                s.highSeverityCount >= 1;

            if (isCritical) {
                status = 'critical';
                statusLabel = '🔴 تنبيه عالي';
                statusColor = '#dc2626';
                statusBg = '#fef2f2';
            } else if (isWarn) {
                status = 'warn';
                statusLabel = '🟡 يحتاج مراجعة';
                statusColor = '#d97706';
                statusBg = '#fffbeb';
            }

            return Object.assign(s, { status, statusLabel, statusColor, statusBg });
        }).sort((a, b) => {
            const rank = { critical: 3, warn: 2, safe: 1 };
            return (rank[b.status] - rank[a.status]) || (b.cartDeleteValue - a.cartDeleteValue);
        });
    }

    function updateAdminBadge() {
        try {
            const tile = document.getElementById('dmTileFraudRadar');
            const badge = document.getElementById('dmFraudRadarBadge');
            const admin = isRadarAdmin();

            if (tile) {
                tile.style.display = admin ? '' : 'none';
            }
            if (!admin) return;
            // لو كارت الرادار مش باين على الشاشة مفيش داعي نحسب كل 15 ثانية
            if (tile && tile.offsetParent === null) return;

            const todayEvents = filterEvents('today', 'all', 'all', '');
            const scores = computeCashierScores(todayEvents);
            const alertCount = scores.filter(s => s.status !== 'safe').length;
            if (badge) {
                if (alertCount > 0) {
                    badge.textContent = alertCount;
                    badge.style.display = 'inline-flex';
                } else {
                    badge.style.display = 'none';
                }
            }
        } catch (_) { }
    }

    function ensureModalExists() {
        if (document.getElementById('fraudRadarModal')) return;

        const modalHtml = `
        <div id="fraudRadarModal" class="modal" style="display:none; position:fixed; inset:0; background:rgba(15,23,42,0.72); backdrop-filter:blur(4px); z-index:99990; align-items:center; justify-content:center; padding:16px;">
            <div style="background:#ffffff; width:min(1140px, 96vw); max-height:92vh; border-radius:20px; overflow:hidden; display:flex; flex-direction:column; box-shadow:0 25px 60px rgba(0,0,0,0.35); border:1.5px solid #cbd5e1; direction:rtl;">
                <!-- الهيدر -->
                <div style="background:linear-gradient(135deg, #0f172a 0%, #1e293b 55%, #7f1d1d 100%); color:#ffffff; padding:16px 22px; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
                    <div style="display:flex; align-items:center; gap:12px;">
                        <div style="width:44px; height:44px; border-radius:14px; background:rgba(239,68,68,0.2); border:1.5px solid rgba(248,113,113,0.5); display:flex; align-items:center; justify-content:center; font-size:1.5rem;">🛡️</div>
                        <div>
                            <div style="font-size:1.15rem; font-weight:900; display:flex; align-items:center; gap:8px;">
                                <span>رادار رقابة الكاشير ومنع التلاعب</span>
                                <span style="font-size:0.7rem; background:#dc2626; color:#fff; padding:2px 8px; border-radius:6px; font-weight:800;">للمدير فقط 🔒</span>
                            </div>
                            <div style="font-size:0.78rem; color:#cbd5e1; margin-top:2px;">رصد صامت في الخلفية لحذف أصناف السلة، تفريغ الفواتير، الخصومات المرتفعة، والمرتجعات</div>
                        </div>
                    </div>
                    <div style="display:flex; align-items:center; gap:8px;">
                        <button type="button" onclick="window.BayanFraudRadar.printReport()" style="background:#0ea5e9; color:#fff; border:none; border-radius:10px; padding:8px 14px; font-weight:800; font-size:0.82rem; cursor:pointer;">🖨️ طباعة التقرير</button>
                        <button type="button" onclick="window.BayanFraudRadar.closeModal()" style="background:rgba(255,255,255,0.14); color:#fff; border:1px solid rgba(255,255,255,0.25); border-radius:10px; padding:8px 14px; font-weight:900; font-size:0.85rem; cursor:pointer;">✕ إغلاق</button>
                    </div>
                </div>

                <!-- شريط الفلاتر والتبويبات -->
                <div style="background:#f8fafc; padding:12px 20px; border-bottom:1px solid #e2e8f0; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                        <button type="button" id="frTabBtnSummary" onclick="window.BayanFraudRadar.switchTab('summary')" style="padding:7px 14px; border-radius:10px; border:1.5px solid #0f172a; background:#0f172a; color:#fff; font-weight:800; font-size:0.82rem; cursor:pointer;">👥 تقييم الكاشيرات</button>
                        <button type="button" id="frTabBtnTimeline" onclick="window.BayanFraudRadar.switchTab('timeline')" style="padding:7px 14px; border-radius:10px; border:1.5px solid #cbd5e1; background:#fff; color:#334155; font-weight:800; font-size:0.82rem; cursor:pointer;">🕒 الخط الزمني للوقائع</button>
                        <button type="button" id="frTabBtnConfig" onclick="window.BayanFraudRadar.switchTab('config')" style="padding:7px 14px; border-radius:10px; border:1.5px solid #cbd5e1; background:#fff; color:#334155; font-weight:800; font-size:0.82rem; cursor:pointer;">⚙️ حدود التنبيه</button>
                    </div>

                    <div id="frFilterControls" style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                        <select id="frRangeFilter" onchange="window.BayanFraudRadar.render()" style="padding:6px 10px; border-radius:8px; border:1px solid #cbd5e1; font-weight:700; font-size:0.8rem; background:#fff;">
                            <option value="today">اليوم</option>
                            <option value="7d" selected>آخر 7 أيام</option>
                            <option value="30d">آخر 30 يوم</option>
                            <option value="all">كل السجل</option>
                        </select>
                        <select id="frCashierFilter" onchange="window.BayanFraudRadar.render()" style="padding:6px 10px; border-radius:8px; border:1px solid #cbd5e1; font-weight:700; font-size:0.8rem; background:#fff;">
                            <option value="all">كل الكاشيرات</option>
                        </select>
                        <select id="frTypeFilter" onchange="window.BayanFraudRadar.render()" style="padding:6px 10px; border-radius:8px; border:1px solid #cbd5e1; font-weight:700; font-size:0.8rem; background:#fff;">
                            <option value="all">كل الأحداث</option>
                            <option value="cart_item_delete">🗑️ حذف من السلة</option>
                            <option value="cart_clear">🧹 تفريغ سلة</option>
                            <option value="high_discount">🏷️ خصم يدوي عالي</option>
                            <option value="sales_return">🔄 مرتجع مبيعات</option>
                            <option value="invoice_delete">⚠️ حذف فاتورة</option>
                        </select>
                        <input type="text" id="frSearchInput" oninput="window.BayanFraudRadar.render()" placeholder="بحث بالصنف أو الكاشير..." style="padding:6px 10px; border-radius:8px; border:1px solid #cbd5e1; font-size:0.8rem; width:170px;">
                    </div>
                </div>

                <!-- بطاقات الإحصائيات -->
                <div id="frKpiStrip" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:10px; padding:12px 20px; background:#ffffff; border-bottom:1px solid #e2e8f0;"></div>

                <!-- المحتوى الرئيسي -->
                <div id="frMainContent" style="padding:16px 20px; overflow-y:auto; flex:1; background:#f8fafc;"></div>
            </div>
        </div>`;

        document.body.insertAdjacentHTML('beforeend', modalHtml);
    }

    let _activeTab = 'summary';

    function switchTab(tab) {
        _activeTab = tab || 'summary';
        const tabs = { summary: 'frTabBtnSummary', timeline: 'frTabBtnTimeline', config: 'frTabBtnConfig' };
        Object.entries(tabs).forEach(([k, id]) => {
            const btn = document.getElementById(id);
            if (!btn) return;
            const active = (k === _activeTab);
            btn.style.background = active ? '#0f172a' : '#fff';
            btn.style.color = active ? '#fff' : '#334155';
            btn.style.borderColor = active ? '#0f172a' : '#cbd5e1';
        });
        const fc = document.getElementById('frFilterControls');
        const kpi = document.getElementById('frKpiStrip');
        if (fc) fc.style.display = (_activeTab === 'config') ? 'none' : 'flex';
        if (kpi) kpi.style.display = (_activeTab === 'config') ? 'none' : 'grid';
        render();
    }

    function render() {
        loadSyncFromLocal();
        const rangeKey = document.getElementById('frRangeFilter')?.value || '7d';
        const cashierEl = document.getElementById('frCashierFilter');
        const currentCashier = cashierEl ? cashierEl.value : 'all';
        const typeFilter = document.getElementById('frTypeFilter')?.value || 'all';
        const searchText = document.getElementById('frSearchInput')?.value || '';

        // تحديث قائمة الكاشيرات المتاحة
        if (cashierEl) {
            const uniqueCashiers = Array.from(new Set((_eventsCache || []).map(e => e.cashier).filter(Boolean))).sort();
            const opts = ['<option value="all">كل الكاشيرات</option>']
                .concat(uniqueCashiers.map(c => `<option value="${escapeHtml(c)}" ${c === currentCashier ? 'selected' : ''}>${escapeHtml(c)}</option>`));
            cashierEl.innerHTML = opts.join('');
        }

        const events = filterEvents(rangeKey, currentCashier, typeFilter, searchText);
        const scores = computeCashierScores(events);

        // 1. بطاقات KPI
        const kpiStrip = document.getElementById('frKpiStrip');
        if (kpiStrip && _activeTab !== 'config') {
            const delEvents = events.filter(e => e.type === 'cart_item_delete');
            const delValue = delEvents.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
            const clearCount = events.filter(e => e.type === 'cart_clear').length;
            const highDiscCount = events.filter(e => e.type === 'high_discount').length;
            const flaggedCashiers = scores.filter(s => s.status !== 'safe').length;

            kpiStrip.innerHTML = `
                <div style="background:#fef2f2; border:1px solid #fecaca; border-radius:12px; padding:10px 14px;">
                    <div style="font-size:0.75rem; color:#991b1b; font-weight:800;">🗑️ محذوفات من سلة البيع</div>
                    <div style="font-size:1.25rem; font-weight:900; color:#dc2626; margin-top:2px;">${delEvents.length} حركة <span style="font-size:0.78rem; color:#7f1d1d;">(${delValue.toFixed(2)} ج.م)</span></div>
                </div>
                <div style="background:#fff7ed; border:1px solid #fed7aa; border-radius:12px; padding:10px 14px;">
                    <div style="font-size:0.75rem; color:#9a3412; font-weight:800;">🧹 تفريغ سلة قبل الحفظ</div>
                    <div style="font-size:1.25rem; font-weight:900; color:#ea580c; margin-top:2px;">${clearCount} مرة</div>
                </div>
                <div style="background:#fffbeb; border:1px solid #fde68a; border-radius:12px; padding:10px 14px;">
                    <div style="font-size:0.75rem; color:#92400e; font-weight:800;">🏷️ خصومات يدوية مرتفعة</div>
                    <div style="font-size:1.25rem; font-weight:900; color:#d97706; margin-top:2px;">${highDiscCount} فاتورة</div>
                </div>
                <div style="background:${flaggedCashiers > 0 ? '#fef2f2' : '#ecfdf5'}; border:1px solid ${flaggedCashiers > 0 ? '#fecaca' : '#a7f3d0'}; border-radius:12px; padding:10px 14px;">
                    <div style="font-size:0.75rem; color:${flaggedCashiers > 0 ? '#991b1b' : '#065f46'}; font-weight:800;">👥 كاشيرات تحت المراجعة</div>
                    <div style="font-size:1.25rem; font-weight:900; color:${flaggedCashiers > 0 ? '#dc2626' : '#059669'}; margin-top:2px;">${flaggedCashiers} كاشير</div>
                </div>
            `;
        }

        const main = document.getElementById('frMainContent');
        if (!main) return;

        if (_activeTab === 'config') {
            const cfg = _configCache || DEFAULT_CONFIG;
            main.innerHTML = `
                <div style="background:#fff; border:1px solid #e2e8f0; border-radius:14px; padding:18px; max-width:680px; margin:0 auto;">
                    <h3 style="margin:0 0 12px; font-size:1rem; font-weight:900; color:#0f172a;">⚙️ تخصيص حدود التنبيه الرقابي</h3>
                    <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
                        <div>
                            <label style="display:block; font-size:0.8rem; font-weight:800; color:#334155; margin-bottom:4px;">عدد محذوفات السلة للتنبيه الأصفر</label>
                            <input type="number" id="frCfgWarnDel" value="${cfg.warnDeleteCount}" min="1" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:8px; font-weight:700;">
                        </div>
                        <div>
                            <label style="display:block; font-size:0.8rem; font-weight:800; color:#334155; margin-bottom:4px;">عدد محذوفات السلة للتنبيه الأحمر</label>
                            <input type="number" id="frCfgCritDel" value="${cfg.criticalDeleteCount}" min="2" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:8px; font-weight:700;">
                        </div>
                        <div>
                            <label style="display:block; font-size:0.8rem; font-weight:800; color:#334155; margin-bottom:4px;">قيمة الصنف المحذوف المريب (ج.م)</label>
                            <input type="number" id="frCfgHighVal" value="${cfg.highValueThreshold}" min="10" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:8px; font-weight:700;">
                        </div>
                        <div>
                            <label style="display:block; font-size:0.8rem; font-weight:800; color:#334155; margin-bottom:4px;">إجمالي قيمة المحذوفات للتنبيه الأحمر (ج.م)</label>
                            <input type="number" id="frCfgCritVal" value="${cfg.criticalValueTotal}" min="50" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:8px; font-weight:700;">
                        </div>
                        <div>
                            <label style="display:block; font-size:0.8rem; font-weight:800; color:#334155; margin-bottom:4px;">نسبة الخصم اليدوي المريبة (%)</label>
                            <input type="number" id="frCfgMaxDiscPct" value="${cfg.maxDiscountPct}" min="1" max="100" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:8px; font-weight:700;">
                        </div>
                        <div>
                            <label style="display:block; font-size:0.8rem; font-weight:800; color:#334155; margin-bottom:4px;">مبلغ الخصم اليدوي المريب (ج.م)</label>
                            <input type="number" id="frCfgMaxDiscAmt" value="${cfg.maxDiscountAmount}" min="10" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:8px; font-weight:700;">
                        </div>
                    </div>
                    <label style="display:flex; align-items:center; gap:8px; margin-top:14px; font-size:0.83rem; font-weight:800; color:#334155; cursor:pointer;">
                        <input type="checkbox" id="frCfgTrackAdmin" ${cfg.trackAdminActions ? 'checked' : ''}>
                        <span>رصد حركات حساب المدير أيضاً (مفيد للاختبار والتجربة)</span>
                    </label>
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:18px; padding-top:12px; border-top:1px solid #e2e8f0;">
                        <button type="button" onclick="window.BayanFraudRadar.pruneOldEvents(30)" style="background:#fee2e2; color:#b91c1c; border:1px solid #fecaca; border-radius:10px; padding:8px 14px; font-weight:800; font-size:0.8rem; cursor:pointer;">🧹 مسح السجلات الأقدم من 30 يوم</button>
                        <button type="button" onclick="window.BayanFraudRadar.saveConfigFromUI()" style="background:#059669; color:#fff; border:none; border-radius:10px; padding:9px 20px; font-weight:900; font-size:0.85rem; cursor:pointer;">💾 حفظ الإعدادات</button>
                    </div>
                </div>
            `;
            return;
        }

        if (_activeTab === 'summary') {
            if (scores.length === 0) {
                main.innerHTML = `
                    <div style="background:#fff; border:1px solid #e2e8f0; border-radius:14px; padding:36px; text-align:center; color:#64748b;">
                        <div style="font-size:2.4rem; margin-bottom:8px;">✅</div>
                        <div style="font-weight:900; font-size:1rem; color:#0f172a;">لا توجد أي تنبيهات أو وقائع مسجلة في هذه الفترة</div>
                        <div style="font-size:0.82rem; margin-top:4px;">الرادار يعمل بصمت في الخلفية وسيسجل تلقائياً أي حذف من السلة أو خصم مرتفع أو تفريغ فاتورة.</div>
                    </div>`;
                return;
            }
            main.innerHTML = `
                <div style="background:#fff; border:1px solid #e2e8f0; border-radius:14px; overflow:hidden;">
                    <table style="width:100%; border-collapse:collapse; font-size:0.84rem;">
                        <thead>
                            <tr style="background:#0f172a; color:#fff;">
                                <th style="padding:10px; text-align:right;">الكاشير</th>
                                <th style="padding:10px; text-align:center;">حذف من السلة</th>
                                <th style="padding:10px; text-align:center;">تفريغ سلة</th>
                                <th style="padding:10px; text-align:center;">قيمة المحذوفات</th>
                                <th style="padding:10px; text-align:center;">خصومات عالية</th>
                                <th style="padding:10px; text-align:center;">مرتجعات</th>
                                <th style="padding:10px; text-align:center;">حذف فواتير</th>
                                <th style="padding:10px; text-align:center;">تقييم الأمان</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${scores.map(s => `
                                <tr style="border-bottom:1px solid #e2e8f0;">
                                    <td style="padding:10px; font-weight:900; color:#0f172a;">👤 ${escapeHtml(s.cashier)}</td>
                                    <td style="padding:10px; text-align:center; font-weight:800; color:${s.cartDeletes > 0 ? '#dc2626' : '#64748b'};">${s.cartDeletes}</td>
                                    <td style="padding:10px; text-align:center; font-weight:800; color:${s.cartClears > 0 ? '#ea580c' : '#64748b'};">${s.cartClears}</td>
                                    <td style="padding:10px; text-align:center; font-weight:900; color:#b91c1c;">${s.cartDeleteValue.toFixed(2)} ج.م</td>
                                    <td style="padding:10px; text-align:center; font-weight:800; color:${s.highDiscounts > 0 ? '#d97706' : '#64748b'};">${s.highDiscounts}</td>
                                    <td style="padding:10px; text-align:center; font-weight:800; color:${s.salesReturns > 0 ? '#7c3aed' : '#64748b'};">${s.salesReturns}</td>
                                    <td style="padding:10px; text-align:center; font-weight:800; color:${s.invoiceDeletes > 0 ? '#b91c1c' : '#64748b'};">${s.invoiceDeletes}</td>
                                    <td style="padding:10px; text-align:center;">
                                        <span style="display:inline-block; padding:4px 10px; border-radius:8px; font-weight:900; font-size:0.78rem; background:${s.statusBg}; color:${s.statusColor}; border:1px solid ${s.statusColor}33;">${s.statusLabel}</span>
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>`;
            return;
        }

        // تبويب الخط الزمني
        if (events.length === 0) {
            main.innerHTML = `
                <div style="background:#fff; border:1px solid #e2e8f0; border-radius:14px; padding:36px; text-align:center; color:#64748b;">
                    <div style="font-size:2rem; margin-bottom:6px;">🕒</div>
                    <div style="font-weight:900; color:#0f172a;">لا توجد وقائع مطابقة للبحث في هذه الفترة</div>
                </div>`;
            return;
        }

        main.innerHTML = `
            <div style="background:#fff; border:1px solid #e2e8f0; border-radius:14px; overflow:hidden;">
                <table style="width:100%; border-collapse:collapse; font-size:0.82rem;">
                    <thead>
                        <tr style="background:#0f172a; color:#fff;">
                            <th style="padding:9px; text-align:right;">التاريخ والوقت</th>
                            <th style="padding:9px; text-align:right;">الكاشير</th>
                            <th style="padding:9px; text-align:center;">نوع الحدث</th>
                            <th style="padding:9px; text-align:right;">التفاصيل والصنف</th>
                            <th style="padding:9px; text-align:center;">القيمة</th>
                            <th style="padding:9px; text-align:center;">الخطورة</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${events.slice(0, 250).map(e => {
                            const meta = getTypeMeta(e.type);
                            const sevBadge = e.severity === 'high'
                                ? '<span style="background:#fef2f2;color:#dc2626;padding:2px 8px;border-radius:6px;font-weight:900;">🔴 عالي</span>'
                                : (e.severity === 'medium'
                                    ? '<span style="background:#fffbeb;color:#d97706;padding:2px 8px;border-radius:6px;font-weight:900;">🟡 متوسط</span>'
                                    : '<span style="background:#f1f5f9;color:#475569;padding:2px 8px;border-radius:6px;font-weight:800;">⚪ عادي</span>');
                            const variantTxt = (e.size || e.color) ? ` (${[e.size, e.color].filter(Boolean).join(' / ')})` : '';
                            const desc = [
                                e.product ? `<strong>${escapeHtml(e.product)}${escapeHtml(variantTxt)}</strong>` : '',
                                e.qty > 0 ? `× ${e.qty}` : '',
                                e.details ? escapeHtml(e.details) : ''
                            ].filter(Boolean).join(' — ');
                            return `
                                <tr style="border-bottom:1px solid #e2e8f0;">
                                    <td style="padding:8px 9px; white-space:nowrap; color:#475569; font-weight:700;">${escapeHtml(e.dateISO)} <span style="color:#0f172a;">${escapeHtml(e.time)}</span></td>
                                    <td style="padding:8px 9px; font-weight:900; color:#0f172a;">${escapeHtml(e.cashier)}</td>
                                    <td style="padding:8px 9px; text-align:center;">
                                        <span style="display:inline-block; padding:3px 9px; border-radius:7px; background:${meta.bg}; color:${meta.color}; font-weight:800; font-size:0.76rem;">${meta.icon} ${meta.label}</span>
                                    </td>
                                    <td style="padding:8px 9px; color:#334155;">${desc || '-'}</td>
                                    <td style="padding:8px 9px; text-align:center; font-weight:900; color:#b91c1c;">${(parseFloat(e.amount) || 0).toFixed(2)} ج.م</td>
                                    <td style="padding:8px 9px; text-align:center;">${sevBadge}</td>
                                </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>`;
    }

    function saveConfigFromUI() {
        if (!isRadarAdmin()) return;
        loadSyncFromLocal();
        _configCache = {
            warnDeleteCount: Math.max(1, parseInt(document.getElementById('frCfgWarnDel')?.value, 10) || 4),
            criticalDeleteCount: Math.max(2, parseInt(document.getElementById('frCfgCritDel')?.value, 10) || 8),
            highValueThreshold: Math.max(10, parseFloat(document.getElementById('frCfgHighVal')?.value) || 500),
            criticalValueTotal: Math.max(50, parseFloat(document.getElementById('frCfgCritVal')?.value) || 2000),
            maxDiscountPct: Math.max(1, parseFloat(document.getElementById('frCfgMaxDiscPct')?.value) || 15),
            maxDiscountAmount: Math.max(10, parseFloat(document.getElementById('frCfgMaxDiscAmt')?.value) || 200),
            trackAdminActions: !!document.getElementById('frCfgTrackAdmin')?.checked
        };
        persistConfig();
        updateAdminBadge();
        if (typeof showToast === 'function') showToast('✅ تم حفظ إعدادات رادار الرقابة بنجاح', 'success');
    }

    function pruneOldEvents(days) {
        if (!isRadarAdmin()) return;
        loadSyncFromLocal();
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - (days || 30));
        const cutoffISO = cutoff.toLocaleDateString('en-CA');
        const before = (_eventsCache || []).length;
        _eventsCache = (_eventsCache || []).filter(e => (e.dateISO || '') >= cutoffISO);
        persistEvents();
        render();
        updateAdminBadge();
        if (typeof showToast === 'function') {
            showToast(`🧹 تم تنظيف ${before - _eventsCache.length} سجل قديم بنجاح`, 'info');
        }
    }

    function printReport() {
        if (!isRadarAdmin()) return;
        const rangeKey = document.getElementById('frRangeFilter')?.value || '7d';
        const cashierFilter = document.getElementById('frCashierFilter')?.value || 'all';
        const events = filterEvents(rangeKey, cashierFilter, 'all', '');
        const scores = computeCashierScores(events);
        const shopName = (window.appSettings && window.appSettings.shopName) || 'بَيَان POS';

        const html = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>تقرير رادار رقابة الكاشير</title>
        <style>body{font-family:Cairo,Tahoma,sans-serif;padding:20px;color:#0f172a}h2{margin:0 0 6px}table{width:100%;border-collapse:collapse;margin-top:14px;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:center}th{background:#0f172a;color:#fff}</style></head>
        <body>
        <h2>🛡️ تقرير رادار رقابة الكاشير — ${escapeHtml(shopName)}</h2>
        <div style="font-size:12px;color:#475569;">تاريخ الطباعة: ${new Date().toLocaleString('ar-EG')} | عدد الوقائع: ${events.length}</div>
        <table><thead><tr><th>الكاشير</th><th>حذف من السلة</th><th>تفريغ سلة</th><th>قيمة المحذوفات</th><th>خصومات عالية</th><th>مرتجعات</th><th>حذف فواتير</th><th>التقييم</th></tr></thead>
        <tbody>${scores.map(s => `<tr><td>${escapeHtml(s.cashier)}</td><td>${s.cartDeletes}</td><td>${s.cartClears}</td><td>${s.cartDeleteValue.toFixed(2)}</td><td>${s.highDiscounts}</td><td>${s.salesReturns}</td><td>${s.invoiceDeletes}</td><td>${s.statusLabel}</td></tr>`).join('')}</tbody></table>
        </body></html>`;

        const w = window.open('', '_blank', 'width=900,height=700');
        if (w) {
            w.document.write(html);
            w.document.close();
            setTimeout(() => { try { w.print(); } catch (_) { } }, 250);
        }
    }

    async function openModal() {
        if (!isRadarAdmin()) {
            if (typeof showToast === 'function') showToast('🔒 رادار الرقابة متاح لحساب المدير فقط', 'warning');
            return;
        }
        await hydrateFromDb();
        ensureModalExists();
        const modal = document.getElementById('fraudRadarModal');
        if (modal) modal.style.display = 'flex';
        switchTab(_activeTab || 'summary');
    }

    function closeModal() {
        const modal = document.getElementById('fraudRadarModal');
        if (modal) modal.style.display = 'none';
    }

    window.BayanFraudRadar = {
        recordEvent,
        openModal,
        closeModal,
        switchTab,
        render,
        saveConfigFromUI,
        pruneOldEvents,
        printReport,
        updateAdminBadge,
        getConfig: () => { loadSyncFromLocal(); return Object.assign({}, _configCache || DEFAULT_CONFIG); },
        isAdmin: isRadarAdmin
    };
    window.openFraudRadarModal = openModal;

    // تهيئة أولية وتحديث ظهور الكارت للمدير فقط بعد تسجيل الدخول
    document.addEventListener('DOMContentLoaded', () => {
        setTimeout(() => {
            hydrateFromDb().then(updateAdminBadge);
        }, 1200);
        setInterval(() => { if (document.visibilityState === 'visible') updateAdminBadge(); }, 15000);
    });
})();
