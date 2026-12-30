// =========================================================================
// 🔖 نظام الحجز والعربون (Layaway & Deposit Booking System)
// - حجز فوري من المخزون عند دفع العربون
// - ترحيل العربون لتقرير الحركة اليومية وخزينة يوم الدفع الفعلي
// - ترحيل المتبقي فقط لخزينة يوم استكمال البيع بدون تكرار أو عجز وهمي
// - فك الحجز وإعادة المخزون مع خيار رد العربون من خزينة يوم الإلغاء
// - حجز مستقبلي (للمدير فقط): اختيار صنف متسجل أصلاً في البضاعة حتى لو كميته
//   صفر (مع بقاء مربعات البيانات ظاهرة وقابلة للتعديل)، من غير خصم مخزون
//   عند الإنشاء أو الإلغاء؛ الخصم عند الاستكمال بس، من نفس المقاس واللون،
//   بعد ما الحاجة تدخل شراء الأول
// الإصدار: V5.2.3
// =========================================================================
(function () {
    'use strict';

    const STORAGE_KEY = 'bayan_layaway_bookings_v1';
    let _bookingsCache = null;
    let _loadedFromDb = false;
    let _activeTab = 'active';
    let _isSubmitting = false;
    let _futureSelection = null;
    let _futureSearchResults = [];

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    // 🔐 المدير فقط يقدر يعمل حجز مستقبلي. نفس تعريف المدير في باقي البرنامج
    // (currentUser.role)، وبنراجع أحدث نسخة من المستخدم في مصفوفة users حتى لو
    // اتغيرت رتبته أو اتجمد أثناء الجلسة، فالكاشير ما يقدرش ينشئه برمجياً.
    function isLayawayManager() {
        try {
            let u = window.currentUser || null;
            if (!u) return false;
            const list = (Array.isArray(window.users)) ? window.users : null;
            if (list && u.id != null) {
                const fresh = list.find(x => x && x.id != null && String(x.id) === String(u.id));
                if (fresh) u = fresh;
            }
            if (u.isFrozen) return false;
            const role = String(u.role || '').toLowerCase().trim();
            return role === 'admin' || role === 'manager' || role === 'owner' ||
                role === 'مدير' || role === 'مدير النظام' ||
                u.isAdmin === true || String(u.id) === 'admin' || String(u.id) === '1';
        } catch (_) {
            return false;
        }
    }

    function isFutureBooking(booking) {
        return !!booking && (booking.bookingType === 'future' || booking.isFutureBooking === true);
    }

    // ترحيل آمن: الحجوزات القديمة ما عندهاش نوع، فتتوسم «من المخزون» زي ما كانت
    // بالظبط، من غير ما نمس أي حقل تاني. الحقول الجديدة بتتحفظ مع أول حفظ جاي
    // (نفس مفتاح settings اللي النسخ الاحتياطي بياخده كله).
    // بيرجع true لو عدّل حاجة (عشان نعرف إن الترحيل محتاج يتحفظ)
    function normalizeBooking(booking) {
        if (!booking || typeof booking !== 'object') return false;
        let changed = false;
        if (booking.bookingType !== 'future' && booking.bookingType !== 'stock') {
            booking.bookingType = booking.isFutureBooking === true ? 'future' : 'stock';
            changed = true;
        }
        const future = booking.bookingType === 'future';
        if (booking.isFutureBooking !== future) {
            booking.isFutureBooking = future;
            changed = true;
        }
        if (Array.isArray(booking.items)) {
            booking.items.forEach(it => {
                if (it && typeof it === 'object' && typeof it.isFuture !== 'boolean') {
                    it.isFuture = future;
                    changed = true;
                }
            });
        }
        return changed;
    }

    function normalizeBookings(list) {
        let changed = false;
        if (Array.isArray(list)) list.forEach(b => { if (normalizeBooking(b)) changed = true; });
        return changed;
    }

    function canCancelLayaway() {
        try {
            const u = window.currentUser;
            if (!u) return false;
            if (u.role === 'admin' || u.isAdmin === true || u.id === 'admin') return true;
            if (typeof checkPermission === 'function') {
                return !!(checkPermission('vouchers_disburse') || checkPermission('sales_return') || checkPermission('docs_delete'));
            }
            return false;
        } catch (_) {
            return false;
        }
    }

    function getTodayISO() {
        return new Date().toLocaleDateString('en-CA');
    }

    function getFutureDateISO(daysAhead) {
        const d = new Date();
        d.setDate(d.getDate() + (daysAhead || 3));
        return d.toLocaleDateString('en-CA');
    }

    function loadSync() {
        if (!_bookingsCache) {
            try {
                const raw = localStorage.getItem(STORAGE_KEY);
                const parsed = raw ? JSON.parse(raw) : [];
                _bookingsCache = Array.isArray(parsed) ? parsed : [];
                normalizeBookings(_bookingsCache);
            } catch (_) {
                _bookingsCache = [];
            }
        }
        return _bookingsCache;
    }

    function parseStoredValue(raw) {
        if (raw == null) return null;
        if (typeof raw === 'string') {
            try { return JSON.parse(raw); } catch (_) { return null; }
        }
        return raw;
    }

    async function hydrateFromDb() {
        loadSync();
        const dbReady = (typeof db !== 'undefined' && db && db.settings && typeof db.settings.get === 'function');
        const sqliteReady = (window.BayanSQLite && window.BayanSQLite.db);
        if (_loadedFromDb) return _bookingsCache;
        if (!dbReady && !sqliteReady) return _bookingsCache; // سنعيد المحاولة فور جاهزية قاعدة البيانات
        _loadedFromDb = true;
        try {
            let row = null;
            if (dbReady) {
                row = await db.settings.get(STORAGE_KEY).catch(() => null);
            } else if (sqliteReady && typeof window.BayanSQLite.get === 'function') {
                row = window.BayanSQLite.get('settings', STORAGE_KEY);
            }
            const parsed = parseStoredValue(row && row.value !== undefined ? row.value : row);
            if (Array.isArray(parsed) && parsed.length > 0) {
                const map = new Map();
                parsed.forEach(b => { if (b && b.id) map.set(b.id, b); });
                (_bookingsCache || []).forEach(b => { if (b && b.id) map.set(b.id, b); });
                _bookingsCache = Array.from(map.values()).sort((a, b) => (b.createdTs || 0) - (a.createdTs || 0));
                const migrated = normalizeBookings(_bookingsCache);
                try { localStorage.setItem(STORAGE_KEY, JSON.stringify(_bookingsCache)); } catch (_) { }
                // الترحيل يتحفظ في قاعدة البيانات نفسها مرة واحدة، مش في المتصفح بس
                if (migrated) { try { await persistBookings(); } catch (_) { } }
            }
        } catch (_) { }
        return _bookingsCache;
    }

    // محرك المخزون بيسوّي الخصم المعلق وبيحدّث التخزين؛ هنا بنزامن كاش
    // الذاكرة عشان أي حفظ جاي ما يرجعش المعلق بعد ما اتخصم.
    function refreshBookingsFromStorage() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : null;
            if (Array.isArray(parsed)) {
                _bookingsCache = parsed;
                normalizeBookings(_bookingsCache);
            }
        } catch (_) { }
        return _bookingsCache;
    }

    async function persistBookings() {
        const data = _bookingsCache || [];
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        } catch (_) { }
        try {
            if (typeof db !== 'undefined' && db && db.settings && typeof db.settings.put === 'function') {
                await db.settings.put({ id: STORAGE_KEY, value: data }).catch(() => { });
            } else if (window.BayanSQLite && window.BayanSQLite.db && typeof window.BayanSQLite.put === 'function') {
                window.BayanSQLite.put('settings', { id: STORAGE_KEY, value: data });
            }
            if (window.BayanSQLite && typeof window.BayanSQLite.schedulePersist === 'function') {
                window.BayanSQLite.schedulePersist(50);
            }
        } catch (_) { }
    }

    function getPaymentMethodOptionsHtml(selectedVal) {
        const defaults = ['كاش (نقدي)', 'فودافون كاش', 'إنستاباي', 'فيزا / كارت بنكي', 'تحويل بنكي'];
        const list = [];
        try {
            const posSel = document.getElementById('posPaymentMethod') || document.getElementById('paymentMethod');
            if (posSel && posSel.options && posSel.options.length > 0) {
                Array.from(posSel.options).forEach(opt => {
                    const v = String(opt.value || opt.text || '').trim();
                    if (v && !v.includes('آجل') && !v.includes('اجل') && !list.includes(v)) {
                        list.push(v);
                    }
                });
            }
        } catch (_) { }
        const finalMethods = list.length > 0 ? list : defaults;
        return finalMethods.map(m => `<option value="${escapeHtml(m)}" ${m === selectedVal ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('');
    }

    function getCurrentWarehouse() {
        try {
            if (typeof window.getCurrentActiveWarehouse === 'function') return window.getCurrentActiveWarehouse();
            const el = document.getElementById('posWarehouse') || document.getElementById('headerWarehouseSelect');
            if (el && el.value) return el.value;
        } catch (_) { }
        return 'المخزن الرئيسي';
    }

    function getCurrentTreasury() {
        try {
            const el = document.getElementById('posTreasurySelect') || document.getElementById('dailyReportTreasurySelect');
            if (el && el.value && el.value !== 'all') return el.value;
        } catch (_) { }
        return 'الخزينة الرئيسية';
    }

    function getNextBookingNumber() {
        const list = loadSync();
        let maxNum = 0;
        list.forEach(b => {
            if (!b) return;
            const n = parseInt(String(b.id || '').replace(/\D+/g, ''), 10);
            // نتجاهل الأرقام القديمة الطويلة (مثل 202612064821) حتى يبدأ التسلسل النظيف من 1، 2، 3...
            if (!isNaN(n) && n > 0 && n < 1000000 && n > maxNum) {
                maxNum = n;
            }
        });
        return String(maxNum + 1);
    }

    function getNextSystemSeq(typeName, fallbackNum) {
        try {
            if (typeof getNextSequence === 'function') {
                const seq = getNextSequence(typeName);
                if (seq != null && String(seq).trim() !== '') return seq;
            }
        } catch (_) { }
        return fallbackNum || 1;
    }

    function normalizeArabicName(str) {
        if (typeof window.cleanAr === 'function') return window.cleanAr(str || '');
        return String(str || '').trim().toLowerCase()
            .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىي]/g, 'ي').replace(/\s+/g, ' ');
    }

    function getAllCustomerAccounts() {
        const list = (typeof accounts !== 'undefined' && Array.isArray(accounts))
            ? accounts
            : (Array.isArray(window.accounts) ? window.accounts : []);
        return list.filter(a => a && a.name && (!a.type || a.type === 'عميل' || a.type === 'عميل ومورد'));
    }

    // 📒 ربط أو إنشاء حساب العميل تلقائياً في قسم الحسابات وتصنيفه (عميل حجز / عربون)
    async function ensureLayawayCustomerAccount(custName, custPhone) {
        const cleanTarget = normalizeArabicName(custName);
        if (!cleanTarget) return null;

        const accArr = (typeof accounts !== 'undefined' && Array.isArray(accounts))
            ? accounts
            : (Array.isArray(window.accounts) ? window.accounts : null);
        if (!accArr) return null;

        let existing = accArr.find(a => a && normalizeArabicName(a.name) === cleanTarget);
        let modified = false;

        if (existing) {
            if (custPhone && !existing.mobile) {
                existing.mobile = custPhone;
                modified = true;
            }
            if (!existing.category || existing.category === 'عام') {
                existing.category = 'عميل حجز / عربون';
                modified = true;
            }
        } else {
            existing = {
                id: Date.now() + Math.floor(Math.random() * 1000),
                name: custName,
                type: 'عميل',
                image: '',
                debit: 0,
                credit: 0,
                balance: 0,
                balanceDate: getTodayISO(),
                mobile: custPhone || '',
                landline: '',
                email: '',
                address: '',
                code: '',
                tax: '',
                category: 'عميل حجز / عربون',
                discount: 0,
                maxDebt: 0,
                priceLevel: 'retail',
                remind: false,
                inactive: false,
                notes: '🔖 تم تسجيله تلقائياً عبر نظام الحجز والعربون',
                createdAt: Date.now()
            };
            accArr.push(existing);
            modified = true;
        }

        if (modified) {
            try {
                if (typeof db !== 'undefined' && db && db.accounts && typeof db.accounts.put === 'function') {
                    await db.accounts.put(existing).catch(() => { });
                } else if (window.BayanSQLite && window.BayanSQLite.db && typeof window.BayanSQLite.put === 'function') {
                    window.BayanSQLite.put('accounts', existing);
                }
                if (window.BayanSQLite && typeof window.BayanSQLite.schedulePersist === 'function') {
                    window.BayanSQLite.schedulePersist(50);
                }
            } catch (_) { }
            try { if (typeof renderAccountsTable === 'function') renderAccountsTable(); } catch (_) { }
            try { if (typeof updateDatalists === 'function') updateDatalists(); } catch (_) { }
        }
        return existing;
    }

    const PHONE_REQ_KEY = 'bayan_layaway_phone_required_v1';

    function isPhoneRequiredPref() {
        try {
            return localStorage.getItem(PHONE_REQ_KEY) === '1';
        } catch (_) {
            return false;
        }
    }

    function setPhoneRequiredPref(req) {
        const isReq = !!req;
        try { localStorage.setItem(PHONE_REQ_KEY, isReq ? '1' : '0'); } catch (_) { }
        try {
            if (typeof db !== 'undefined' && db && db.settings && typeof db.settings.put === 'function') {
                db.settings.put({ id: PHONE_REQ_KEY, value: isReq ? '1' : '0' }).catch(() => { });
            }
            if (window.BayanSQLite && typeof window.BayanSQLite.schedulePersist === 'function') {
                window.BayanSQLite.schedulePersist(50);
            }
        } catch (_) { }
        const optBtn = document.getElementById('layPhoneOptBtn');
        const reqBtn = document.getElementById('layPhoneReqBtn');
        const phoneInp = document.getElementById('layCustPhone');
        if (optBtn && reqBtn) {
            optBtn.style.background = !isReq ? '#0f766e' : '#f1f5f9';
            optBtn.style.color = !isReq ? '#ffffff' : '#475569';
            optBtn.style.borderColor = !isReq ? '#0f766e' : '#cbd5e1';
            reqBtn.style.background = isReq ? '#dc2626' : '#f1f5f9';
            reqBtn.style.color = isReq ? '#ffffff' : '#475569';
            reqBtn.style.borderColor = isReq ? '#dc2626' : '#cbd5e1';
        }
        if (phoneInp) {
            phoneInp.placeholder = isReq ? '01xxxxxxxxx (مطلوب *)' : '01xxxxxxxxx (اختياري)';
            phoneInp.style.borderColor = isReq ? '#fca5a5' : '#cbd5e1';
        }
    }

    function selectCustomerFromDropdown(name, mobile) {
        const nameEl = document.getElementById('layCustName');
        const phoneEl = document.getElementById('layCustPhone');
        const dd = document.getElementById('layCustDropdown');
        if (nameEl) nameEl.value = name || '';
        if (phoneEl && mobile) phoneEl.value = mobile;
        if (dd) dd.style.display = 'none';
        onCustomerNameInputChange(name || '', false);
    }

    function onCustomerNameInputChange(val, showDropdown = true) {
        const raw = String(val || '').trim();
        const clean = normalizeArabicName(raw);
        const allAccs = getAllCustomerAccounts();
        const exactMatch = clean ? allAccs.find(a => normalizeArabicName(a.name) === clean) : null;

        const phoneEl = document.getElementById('layCustPhone');
        if (exactMatch && exactMatch.mobile && phoneEl && !phoneEl.value.trim()) {
            phoneEl.value = exactMatch.mobile;
        }

        const badge = document.getElementById('layCustStatusBadge');
        if (badge) {
            if (!raw) {
                badge.style.display = 'none';
                badge.textContent = '';
            } else if (exactMatch) {
                badge.style.display = 'inline-block';
                badge.style.background = '#ecfdf5';
                badge.style.color = '#047857';
                badge.style.border = '1px solid #a7f3d0';
                badge.textContent = '✅ عميل مسجل في الحسابات';
            } else {
                badge.style.display = 'inline-block';
                badge.style.background = '#eff6ff';
                badge.style.color = '#1d4ed8';
                badge.style.border = '1px solid #bfdbfe';
                badge.textContent = '🆕 هذا الحساب جديد — سيتم إضافته لقسم الحسابات';
            }
        }

        const dd = document.getElementById('layCustDropdown');
        if (!dd) return;
        if (!showDropdown) {
            dd.style.display = 'none';
            return;
        }

        const matches = allAccs.filter(a => {
            if (!clean) return true;
            return normalizeArabicName(a.name).includes(clean) || String(a.mobile || '').includes(raw);
        }).slice(0, 8);

        if (matches.length === 0) {
            dd.style.display = 'none';
            return;
        }

        dd.innerHTML = matches.map(a => `
            <div onmousedown="window.BayanLayaway.selectCustomerFromDropdown('${escapeHtml(a.name).replace(/'/g, "\\'")}', '${escapeHtml(a.mobile || '').replace(/'/g, "\\'")}')"
                style="padding:8px 12px; cursor:pointer; border-bottom:1px solid #f1f5f9; display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:0.82rem;"
                onmouseover="this.style.background='#f0fdfa'" onmouseout="this.style.background='#ffffff'">
                <span style="font-weight:800; color:#0f172a;">👤 ${escapeHtml(a.name)}</span>
                <span style="font-size:0.75rem; color:#64748b; font-weight:700;">${a.mobile ? '📱 ' + escapeHtml(a.mobile) : (a.category ? escapeHtml(a.category) : '')}</span>
            </div>
        `).join('');
        dd.style.display = 'block';
    }

    function getCurrentUserName() {
        try {
            if (window.currentUser && (window.currentUser.name || window.currentUser.username)) {
                return String(window.currentUser.name || window.currentUser.username).trim();
            }
        } catch (_) { }
        return 'الكاشير';
    }

    async function persistAffectedProducts(affectedProducts) {
        if (!affectedProducts || affectedProducts.length === 0) return;
        try {
            if (typeof db !== 'undefined' && db && db.products && typeof db.products.bulkPut === 'function') {
                await db.products.bulkPut(affectedProducts);
            }
        } catch (_) { }
        try {
            if (window.BayanSQLite && typeof window.BayanSQLite.bulkPut === 'function') {
                window.BayanSQLite.bulkPut('products', affectedProducts);
                if (typeof window.BayanSQLite.schedulePersist === 'function') window.BayanSQLite.schedulePersist(50);
            }
        } catch (_) { }
        if (typeof window.invalidateStockCache === 'function') window.invalidateStockCache();
        window._inventoryNeedsRefresh = true;
    }

    // =========================================================================
    // 📦 ضبط المخزون (خصم عند الحجز / إرجاع عند الإلغاء)
    // =========================================================================
    async function adjustStockForBookingItems(items, directionSign, warehouseName) {
        // directionSign: -1 للحجز (خصم من المتاح)، +1 لفك الحجز (إرجاع للمتاح)
        const affectedProducts = [];
        const dbProds = (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB : (window.productsDB || []);
        const targetWh = (window.FashionStockEngine && typeof window.FashionStockEngine.resolveWarehouse === 'function')
            ? window.FashionStockEngine.resolveWarehouse(warehouseName)
            : (warehouseName || 'المخزن الرئيسي');

        for (const it of (items || [])) {
            // الحجز المستقبلي ما يلمسش المخزون عند الإنشاء أو الإلغاء، حتى لو
            // اسمه صادف صنفاً موجوداً. خصمه عند الاستكمال له مسار دقيق منفصل
            // تحت (نفس الصنف والمقاس واللون بس، من غير مطابقة بالاسم).
            if (it && it.isFuture === true) continue;
            const qty = (parseFloat(it.qty) || 1) * (parseFloat(it.unitFactor) || 1);
            if (qty <= 0) continue;

            const prod = dbProds.find(p =>
                p && (
                    (it.id && String(p.id) === String(it.id)) ||
                    (it.productId && String(p.id) === String(it.productId)) ||
                    (it.name && p.name === it.name)
                )
            );
            if (!prod) continue;

            const delta = directionSign * qty;
            if (window.FashionStockEngine && typeof window.FashionStockEngine.applyMovement === 'function') {
                window.FashionStockEngine.applyMovement({
                    product: prod,
                    variantRef: {
                        barcode: it.barcode || it.variantBarcode || '',
                        size: it.size || it.selectedSize || '',
                        color: it.color || it.selectedColor || ''
                    },
                    qtyDelta: delta,
                    warehouseName: targetWh,
                    allowCreateVariant: false
                });
            } else {
                if (!prod.warehouseStocks || typeof prod.warehouseStocks !== 'object') prod.warehouseStocks = {};
                const cur = parseFloat(prod.warehouseStocks[targetWh]) || 0;
                prod.warehouseStocks[targetWh] = cur + delta;
                prod.stock = (parseFloat(prod.stock) || 0) + delta;
            }
            if (!affectedProducts.includes(prod)) affectedProducts.push(prod);
        }

        await persistAffectedProducts(affectedProducts);
        return affectedProducts;
    }

    async function saveTransactionsToStorage(txRows, affectedProducts = []) {
        if (!Array.isArray(txRows) || txRows.length === 0) return;

        if (typeof transactions !== 'undefined' && Array.isArray(transactions)) {
            transactions.push(...txRows);
        } else if (Array.isArray(window.transactions)) {
            window.transactions.push(...txRows);
        }

        try {
            if (typeof window.saveTransactionChanges === 'function') {
                await window.saveTransactionChanges({
                    newTransactions: txRows,
                    modifiedTransactions: [],
                    modifiedProducts: affectedProducts,
                    modifiedAccounts: []
                });
            } else if (typeof saveData === 'function') {
                await saveData();
            }
        } catch (e) {
            console.warn('[Layaway] saveTransactionChanges fallback:', e);
        }

        try {
            if (window.BayanSQLite && typeof window.BayanSQLite.bulkPut === 'function') {
                window.BayanSQLite.bulkPut('transactions', txRows);
                if (affectedProducts.length > 0) window.BayanSQLite.bulkPut('products', affectedProducts);
                if (typeof window.BayanSQLite.schedulePersist === 'function') window.BayanSQLite.schedulePersist(50);
            }
        } catch (_) { }

        window._bayanLastDataChangeTime = Date.now();
        window._dailyReportNeedsRefresh = true;
    }

    function refreshAllRelatedViews(customerName) {
        try {
            if (typeof window.invalidateAccountBalancesCache === 'function') {
                window.invalidateAccountBalancesCache(customerName || null);
            }
        } catch (_) { }
        try { updateDashboardBadge(); } catch (_) { }
        try { if (typeof renderInventoryTable === 'function') renderInventoryTable(); } catch (_) { }
        try { if (typeof renderInvoicesTable === 'function') renderInvoicesTable(); } catch (_) { }
        try { if (typeof renderAccountsTable === 'function') renderAccountsTable(); } catch (_) { }
        try { if (typeof generateDailyReport === 'function' && document.getElementById('opsSummaryBody')) generateDailyReport(); } catch (_) { }
        try { if (typeof updateTreasuryAuditStats === 'function' && document.getElementById('trSalesTotal')) updateTreasuryAuditStats(); } catch (_) { }
    }

    // =========================================================================
    // 1️⃣ نافذة إنشاء حجز جديد من سلة البيع (POS)
    // =========================================================================
    function openCreateBookingModal() {
        const currentCart = (typeof cart !== 'undefined' && Array.isArray(cart)) ? cart : (window.cart || []);
        if (!currentCart || currentCart.length === 0) {
            // المدير بس: سلة فاضية يعني الحاجة مش موجودة، فيفتح الحجز المستقبلي.
            // الكاشير يشوف نفس التحذير القديم بالظبط وما يشوفش أي خيار مستقبلي.
            if (isLayawayManager()) return openCreateFutureBookingModal();
            if (typeof showToast === 'function') showToast('⚠️ أضف صنفاً واحداً على الأقل إلى سلة البيع أولاً لعمل حجز بعربون!', 'warning');
            return;
        }

        const totalAmt = currentCart.reduce((s, it) => s + ((parseFloat(it.qty) || 1) * (parseFloat(it.price) || 0)), 0);
        if (totalAmt <= 0) {
            if (typeof showToast === 'function') showToast('⚠️ إجمالي السلة يجب أن يكون أكبر من الصفر', 'warning');
            return;
        }

        const existingCustName = document.getElementById('customerName')?.value?.trim() ||
            document.getElementById('posCustomerName')?.value?.trim() || '';
        const existingCustPhone = document.getElementById('customerPhone')?.value?.trim() || '';

        const old = document.getElementById('layawayCreateModal');
        if (old) old.remove();

        const phoneReq = isPhoneRequiredPref();

        const modalHtml = `
        <div id="layawayCreateModal" class="modal" style="display:flex; position:fixed; inset:0; background:rgba(15,23,42,0.7); backdrop-filter:blur(4px); z-index:99995; align-items:center; justify-content:center; padding:16px;">
            <div style="background:#fff; width:min(680px, 95vw); border-radius:20px; overflow:visible; box-shadow:0 25px 60px rgba(0,0,0,0.35); border:1.5px solid #cbd5e1; direction:rtl;">
                <div style="background:linear-gradient(135deg, #0f766e, #0d9488); color:#fff; padding:16px 22px; border-radius:18px 18px 0 0; display:flex; align-items:center; justify-content:space-between;">
                    <div style="font-size:1.08rem; font-weight:900;">🔖 حجز بضاعة بعربون مقدم (مربوط بقسم الحسابات)</div>
                    <button type="button" onclick="document.getElementById('layawayCreateModal').remove()" style="background:rgba(255,255,255,0.2); color:#fff; border:none; border-radius:8px; padding:5px 10px; font-weight:900; cursor:pointer;">✕</button>
                </div>
                <div style="padding:20px 24px;">
                    <div style="background:#f0fdfa; border:1px solid #99f6e4; border-radius:12px; padding:11px 16px; margin-bottom:16px; display:flex; justify-content:space-between; align-items:center;">
                        <span style="font-weight:800; color:#115e59; font-size:0.88rem;">عدد الأصناف بالسلة: <strong>${currentCart.length}</strong></span>
                        <span style="font-weight:900; color:#0f766e; font-size:1.08rem;">الإجمالي: ${totalAmt.toFixed(2)} ج.م</span>
                    </div>

                    <div style="display:grid; grid-template-columns:1fr 1fr; gap:14px;">
                        <div style="position:relative;">
                            <label style="display:block; font-size:0.82rem; font-weight:800; color:#334155; margin-bottom:5px;">👤 اسم العميل (بحث من الحسابات أو جديد) *</label>
                            <input type="text" id="layCustName" autocomplete="off" value="${escapeHtml(existingCustName)}"
                                onfocus="window.BayanLayaway.onCustomerNameInputChange(this.value, true)"
                                oninput="window.BayanLayaway.onCustomerNameInputChange(this.value, true)"
                                onblur="setTimeout(()=>{ const d=document.getElementById('layCustDropdown'); if(d) d.style.display='none'; }, 180)"
                                placeholder="اكتب للبحث في الحسابات أو عميل جديد..." style="width:100%; padding:10px 12px; border:1.5px solid #cbd5e1; border-radius:10px; font-weight:700; box-sizing:border-box;">
                            <div id="layCustDropdown" style="display:none; position:absolute; top:100%; right:0; left:0; background:#ffffff; border:1.5px solid #14b8a6; border-radius:10px; box-shadow:0 12px 28px rgba(15,23,42,0.18); max-height:190px; overflow-y:auto; z-index:99999; margin-top:4px;"></div>
                            <div id="layCustStatusBadge" style="display:none; margin-top:5px; padding:3px 9px; border-radius:7px; font-size:0.74rem; font-weight:800;"></div>
                        </div>
                        <div>
                            <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom:5px;">
                                <label style="font-size:0.82rem; font-weight:800; color:#334155; margin:0;">📱 رقم التليفون</label>
                                <div style="display:inline-flex; gap:4px;">
                                    <button type="button" id="layPhoneOptBtn" onclick="window.BayanLayaway.setPhoneRequiredPref(false)"
                                        style="padding:2px 9px; border-radius:999px; font-size:0.7rem; font-weight:800; cursor:pointer; border:1px solid ${!phoneReq ? '#0f766e' : '#cbd5e1'}; background:${!phoneReq ? '#0f766e' : '#f1f5f9'}; color:${!phoneReq ? '#ffffff' : '#475569'};">اختياري</button>
                                    <button type="button" id="layPhoneReqBtn" onclick="window.BayanLayaway.setPhoneRequiredPref(true)"
                                        style="padding:2px 9px; border-radius:999px; font-size:0.7rem; font-weight:800; cursor:pointer; border:1px solid ${phoneReq ? '#dc2626' : '#cbd5e1'}; background:${phoneReq ? '#dc2626' : '#f1f5f9'}; color:${phoneReq ? '#ffffff' : '#475569'};">إجباري</button>
                                </div>
                            </div>
                            <input type="text" id="layCustPhone" value="${escapeHtml(existingCustPhone)}" placeholder="${phoneReq ? '01xxxxxxxxx (مطلوب *)' : '01xxxxxxxxx (اختياري)'}" style="width:100%; padding:10px 12px; border:1.5px solid ${phoneReq ? '#fca5a5' : '#cbd5e1'}; border-radius:10px; font-weight:700; box-sizing:border-box;">
                        </div>
                        <div>
                            <label style="display:block; font-size:0.82rem; font-weight:800; color:#0f766e; margin-bottom:5px;">💵 مبلغ العربون / الدفعة المدفوعة اليوم *</label>
                            <input type="number" id="layDepositAmt" step="0.01" min="1" placeholder="أدخل المبلغ المدفوع..." oninput="window.BayanLayaway.updateCreateRemainingPreview(${totalAmt})" style="width:100%; padding:10px 12px; border:2px solid #14b8a6; border-radius:10px; font-weight:900; font-size:0.98rem; color:#0f766e; box-sizing:border-box;">
                        </div>
                        <div>
                            <label style="display:block; font-size:0.82rem; font-weight:800; color:#334155; margin-bottom:5px;">💳 طريقة دفع العربون</label>
                            <select id="layDepositMethod" style="width:100%; padding:10px 12px; border:1.5px solid #cbd5e1; border-radius:10px; font-weight:700; background:#fff; box-sizing:border-box;">
                                ${getPaymentMethodOptionsHtml('كاش (نقدي)')}
                            </select>
                        </div>
                        <div>
                            <label style="display:block; font-size:0.82rem; font-weight:800; color:#334155; margin-bottom:5px;">📅 تاريخ انتهاء الحجز</label>
                            <input type="date" id="layExpireDate" value="${getFutureDateISO(3)}" min="${getTodayISO()}" style="width:100%; padding:10px 12px; border:1.5px solid #cbd5e1; border-radius:10px; font-weight:700; box-sizing:border-box;">
                        </div>
                        <div id="layRemainingBox" style="display:flex; flex-direction:column; justify-content:center; background:#fffbeb; border:1px solid #fde68a; border-radius:10px; padding:9px 14px;">
                            <span id="layRemainingLabel" style="font-size:0.76rem; color:#92400e; font-weight:800;">المتبقي عند الاستلام:</span>
                            <span id="layRemainingPreview" style="font-size:1.08rem; font-weight:900; color:#b45309;">${totalAmt.toFixed(2)} ج.م</span>
                        </div>
                    </div>

                    <div style="margin-top:12px;">
                        <label style="display:block; font-size:0.82rem; font-weight:800; color:#334155; margin-bottom:5px;">📝 ملاحظات (اختياري)</label>
                        <input type="text" id="layNotes" placeholder="مثال: سيستلم يوم الخميس مساءً..." style="width:100%; padding:9px 12px; border:1.5px solid #cbd5e1; border-radius:10px; font-weight:600; box-sizing:border-box;">
                    </div>

                    <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:9px 14px; margin-top:12px; font-size:0.79rem; color:#475569; line-height:1.65;">
                        ✅ سيتم <b>ربط العميل تلقائياً بقسم الحسابات (تصنيف: عميل حجز / عربون)</b> وحجز القطع من المخزون وإدراج المبلغ في خزينة اليوم. ولو دفع العميل مبلغاً أكبر من قيمة البضاعة يُرحّل الفائض تلقائياً كـ <b>رصيد دائن (له عندنا)</b> في حسابه!
                    </div>

                    ${isLayawayManager() ? `
                    <div style="margin-top:12px; text-align:center;">
                        <button type="button" onclick="window.BayanLayaway.openCreateFutureBookingModal()" style="background:#f5f3ff; color:#6d28d9; border:1.5px dashed #a78bfa; border-radius:10px; padding:9px 16px; font-weight:900; cursor:pointer;">🔮 أو حجز مستقبلي لصنف متسجل — الخصم عند الاستكمال (للمدير فقط)</button>
                    </div>` : ''}

                    <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:16px;">
                        <button type="button" onclick="document.getElementById('layawayCreateModal').remove()" style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; border-radius:10px; padding:10px 18px; font-weight:800; cursor:pointer;">إلغاء</button>
                        <button type="button" onclick="window.BayanLayaway.confirmCreateBooking()" style="background:#0d9488; color:#fff; border:none; border-radius:10px; padding:10px 22px; font-weight:900; cursor:pointer;">🔖 تأكيد الحجز وطباعة إيصال العربون</button>
                    </div>
                </div>
            </div>
        </div>`;

        document.body.insertAdjacentHTML('beforeend', modalHtml);
        if (existingCustName) onCustomerNameInputChange(existingCustName, false);
        setTimeout(() => { document.getElementById('layCustName')?.focus(); }, 60);
    }

    function updateCreateRemainingPreview(totalAmt) {
        const dep = parseFloat(document.getElementById('layDepositAmt')?.value) || 0;
        const box = document.getElementById('layRemainingBox');
        const lbl = document.getElementById('layRemainingLabel');
        const el = document.getElementById('layRemainingPreview');
        if (!el) return;

        if (dep > totalAmt) {
            const excess = dep - totalAmt;
            if (box) { box.style.background = '#ecfdf5'; box.style.borderColor = '#6ee7b7'; }
            if (lbl) { lbl.textContent = '💎 فائض رصيد دائن للعميل (له عندنا):'; lbl.style.color = '#065f46'; }
            el.textContent = `+${excess.toFixed(2)} ج.م`;
            el.style.color = '#059669';
        } else if (Math.abs(dep - totalAmt) < 0.005 && dep > 0) {
            if (box) { box.style.background = '#ecfdf5'; box.style.borderColor = '#a7f3d0'; }
            if (lbl) { lbl.textContent = '✅ مغطى بالكامل (المتبقي):'; lbl.style.color = '#065f46'; }
            el.textContent = '0.00 ج.م';
            el.style.color = '#059669';
        } else {
            const rem = Math.max(0, totalAmt - dep);
            if (box) { box.style.background = '#fffbeb'; box.style.borderColor = '#fde68a'; }
            if (lbl) { lbl.textContent = 'المتبقي عند الاستلام:'; lbl.style.color = '#92400e'; }
            el.textContent = `${rem.toFixed(2)} ج.م`;
            el.style.color = '#b45309';
        }
    }

    async function confirmCreateBooking() {
        if (_isSubmitting) return;
        const currentCart = (typeof cart !== 'undefined' && Array.isArray(cart)) ? cart : (window.cart || []);
        if (!currentCart || currentCart.length === 0) return;

        const custName = String(document.getElementById('layCustName')?.value || '').trim();
        const custPhone = String(document.getElementById('layCustPhone')?.value || '').trim();
        const depositAmt = parseFloat(document.getElementById('layDepositAmt')?.value) || 0;
        const depositMethod = String(document.getElementById('layDepositMethod')?.value || 'كاش (نقدي)').trim();
        const expireDate = String(document.getElementById('layExpireDate')?.value || getFutureDateISO(3)).trim();
        const notes = String(document.getElementById('layNotes')?.value || '').trim();

        const totalAmt = currentCart.reduce((s, it) => s + ((parseFloat(it.qty) || 1) * (parseFloat(it.price) || 0)), 0);

        if (!custName) {
            if (typeof showToast === 'function') showToast('⚠️ يرجى إدخال اسم العميل', 'warning');
            document.getElementById('layCustName')?.focus();
            return;
        }
        if (isPhoneRequiredPref() && !custPhone) {
            if (typeof showToast === 'function') showToast('⚠️ رقم التليفون إجباري — يرجى إدخال رقم تليفون العميل أو التبديل إلى «اختياري»', 'warning');
            document.getElementById('layCustPhone')?.focus();
            return;
        }
        if (depositAmt <= 0) {
            if (typeof showToast === 'function') showToast('⚠️ يرجى إدخال مبلغ عربون صحيح أكبر من الصفر', 'warning');
            return;
        }

        _isSubmitting = true;
        try {

        const remainingAmt = Math.max(0, totalAmt - depositAmt);
        const overpaymentCredit = Math.max(0, depositAmt - totalAmt);

        // 0. ربط أو تسجيل العميل تلقائياً في قسم الحسابات بتصنيف (عميل حجز / عربون)
        const linkedAcc = await ensureLayawayCustomerAccount(custName, custPhone);
        const finalCustName = (linkedAcc && linkedAcc.name) ? linkedAcc.name : custName;

        await hydrateFromDb();
        const now = new Date();
        const todayISO = getTodayISO();
        const nowTime = now.toTimeString().slice(0, 5);
        const nowFull = now.toLocaleString('ar-EG');
        const bookingId = getNextBookingNumber();
        const depositVoucherNo = getNextSystemSeq('قبض', bookingId);
        const warehouse = getCurrentWarehouse();
        const treasury = getCurrentTreasury();
        const cashier = getCurrentUserName();

        const clonedItems = currentCart.map(it => ({
            id: it.id || null,
            productId: it.id || it.productId || null,
            name: it.name || it.product || 'صنف',
            barcode: it.barcode || it.variantBarcode || it.code || '',
            size: it.size || it.selectedSize || '',
            color: it.color || it.selectedColor || '',
            qty: parseFloat(it.qty) || 1,
            unit: it.unit || it.unitName || 'قطعة',
            unitFactor: parseFloat(it.unitFactor) || 1,
            price: parseFloat(it.price) || 0,
            cost: parseFloat(it.cost) || 0,
            isFuture: false,
            total: (parseFloat(it.qty) || 1) * (parseFloat(it.price) || 0)
        }));

        // 1. خصم وحجز المخزون فوراً
        const affectedProducts = await adjustStockForBookingItems(clonedItems, -1, warehouse);

        // 2. تسجيل حركة سند قبض العربون في تاريخ اليوم الفعلي بتسلسل سندات القبض الرسمي
        const itemsPreview = clonedItems.slice(0, 2).map(x => x.name).join('، ') + (clonedItems.length > 2 ? '...' : '');
        const depositTx = {
            id: 'LAY_DEP_' + Date.now(),
            invoiceId: depositVoucherNo,
            isInvoiceHead: true,
            date: nowFull,
            dateISO: todayISO,
            time: nowTime,
            timeISO: nowTime,
            type: 'سند قبض - عربون حجز 🔖',
            voucherCategory: 'عربون حجز',
            category: 'عربون حجز',
            product: `عربون حجز #${bookingId} (${itemsPreview})`,
            partner: finalCustName,
            accountId: linkedAcc ? linkedAcc.id : null,
            phone: custPhone,
            qty: 1,
            price: depositAmt,
            total: depositAmt,
            paidAmount: depositAmt,
            method: depositMethod,
            treasury: treasury,
            warehouse: warehouse,
            user: cashier,
            notes: `عربون حجز #${bookingId} | إجمالي البضاعة: ${totalAmt.toFixed(2)} | ${overpaymentCredit > 0 ? 'فائض رصيد دائن للعميل: +' + overpaymentCredit.toFixed(2) : 'متبقي: ' + remainingAmt.toFixed(2)} | ينتهي: ${expireDate}${notes ? ' | ' + notes : ''}`,
            bookingId: bookingId
        };

        await saveTransactionsToStorage([depositTx], affectedProducts);

        // 3. حفظ سجل الحجز
        const bookingObj = {
            id: bookingId,
            bookingType: 'stock',
            isFutureBooking: false,
            status: 'active',
            createdTs: now.getTime(),
            createdAt: nowFull,
            createdDateISO: todayISO,
            expiresDateISO: expireDate,
            customerName: finalCustName,
            accountId: linkedAcc ? linkedAcc.id : null,
            customerPhone: custPhone,
            warehouse: warehouse,
            treasury: treasury,
            cashier: cashier,
            items: clonedItems,
            totalAmount: totalAmt,
            depositPaid: depositAmt,
            depositMethod: depositMethod,
            remainingAmount: remainingAmt,
            overpaymentCredit: overpaymentCredit,
            notes: notes,
            depositTxId: depositTx.id,
            depositVoucherNo: depositVoucherNo
        };

        _bookingsCache.unshift(bookingObj);
        await persistBookings();

        // 4. إغلاق النافذة وتفريغ السلة بصمت بدون إثارة رادار الرقابة
        document.getElementById('layawayCreateModal')?.remove();
        window._bayanSuppressCartClearRadar = true;
        try {
            if (typeof resetBill === 'function') resetBill();
        } finally {
            window._bayanSuppressCartClearRadar = false;
        }

        refreshAllRelatedViews(finalCustName);
        if (typeof showToast === 'function') {
            showToast(`🔖 تم تأكيد الحجز #${bookingId} وحجز القطع وتسجيل العربون (${depositAmt.toFixed(2)} ج.م) في خزينة اليوم!`, 'success');
        }
        printBookingReceipt(bookingObj, 'deposit');
        } finally {
            _isSubmitting = false;
        }
    }

    // =========================================================================
    // 🔮 الحجز المستقبلي (للمدير فقط): صنف متسجل في البضاعة حتى لو كميته صفر
    // - لا يخصم مخزوناً عند الإنشاء أو الإلغاء؛ الخصم عند الاستكمال بس من
    //   نفس الصنف والمقاس واللون بعد دخول الحاجة شراء، ولو الرصيد مش كفاية
    //   الاستكمال يقف والحجز يفضل زي ما هو
    // - العربون اختياري: لو اتدفع يترحّل لخزينة اليوم زي الحجز العادي، ولو صفر
    //   ما يتعملش سند قبض أصلاً
    // - الحارس هنا في قلب الإنشاء نفسه، فالكاشير ما يقدرش ينشئه برمجياً كمان
    // =========================================================================

    // =========================================================================
    // 🔎 اختيار صنف متسجل للحجز المستقبلي (حتى لو كميته صفر)
    // البحث يملأ مربعات الاسم/المقاس/اللون/السعر، والمربعات نفسها تفضل ظاهرة
    // وقابلة للتعديل؛ اختيارات variants تملأ المربعات ولا تستبدلها أو تخفيها.
    // =========================================================================
    function getProductsList() {
        return (typeof productsDB !== 'undefined' && Array.isArray(productsDB))
            ? productsDB
            : (Array.isArray(window.productsDB) ? window.productsDB : []);
    }

    function normalizeFuturePriceType(value) {
        const v = String(value || '').trim().toLowerCase();
        if (v === 'wholesale' || v === 'جملة' || v === 'جمله') return 'wholesale';
        if (v === 'cost' || v === 'purchase' || v === 'شراء' || v === 'تكلفة' || v === 'تكلفه') return 'cost';
        return 'retail';
    }

    function positiveNumber(value) {
        const n = parseFloat(value);
        return (isFinite(n) && n > 0) ? n : 0;
    }

    // سعر الـvariant لو متسجل، وإلا سعر الصنف نفسه: قطاعي p.price،
    // جملة p.wholesale، شراء p.cost.
    function futurePriceFor(product, variant, priceType) {
        if (!product) return 0;
        const type = normalizeFuturePriceType(priceType);
        if (type === 'wholesale') {
            return positiveNumber(variant && (variant.wholesale || variant.wholesalePrice)) ||
                positiveNumber(product.wholesale || product.wholesalePrice);
        }
        if (type === 'cost') {
            return positiveNumber(variant && variant.cost) || positiveNumber(product.cost);
        }
        return positiveNumber(variant && variant.price) || positiveNumber(product.price);
    }

    function futureCostFor(product, variant) {
        if (!product) return 0;
        return positiveNumber(variant && variant.cost) || positiveNumber(product.cost);
    }

    function futureBarcodeFor(product, variant) {
        return String((variant && (variant.barcode || variant.code)) ||
            (product && (product.barcode || product.code)) || '').trim();
    }

    function findFutureProduct(productId) {
        if (productId == null || productId === '') return null;
        return getProductsList().find(p => p && p.id != null && String(p.id) === String(productId)) || null;
    }

    function findFutureVariant(product, data) {
        if (!product || !Array.isArray(product.variants) || product.variants.length === 0) return null;
        const d = data || {};
        if (d.variantIndex != null && d.variantIndex !== '') {
            const byIndex = product.variants[parseInt(d.variantIndex, 10)];
            if (byIndex) return byIndex;
        }
        const barcode = String(d.barcode || d.variantBarcode || '').trim();
        if (barcode) {
            const byBarcode = product.variants.find(v => v && String(v.barcode || v.code || '').trim() === barcode);
            if (byBarcode) return byBarcode;
        }
        const size = String(d.size || '').trim();
        const color = String(d.color || '').trim();
        if (size || color) {
            return product.variants.find(v => v &&
                (!size || String(v.size || '').trim() === size) &&
                (!color || String(v.color || '').trim() === color)) || null;
        }
        return null;
    }

    function futureStockForDisplay(product, variant) {
        const source = variant || product;
        if (!source) return 0;
        if (source.stock != null && source.stock !== '' && isFinite(parseFloat(source.stock))) {
            return parseFloat(source.stock) || 0;
        }
        if (source.warehouseStocks && typeof source.warehouseStocks === 'object') {
            return Object.values(source.warehouseStocks).reduce((sum, v) => sum + (parseFloat(v) || 0), 0);
        }
        if (!variant && Array.isArray(product.variants) && product.variants.length > 0) {
            return product.variants.reduce((sum, v) => sum + (parseFloat(v && v.stock) || 0), 0);
        }
        return 0;
    }

    // =========================================================================
    // 📦 خصم الحجز المستقبلي عند الاستكمال (بعد دخول الحاجة شراء)
    // مطابقة دقيقة: نفس الصنف بالـid ونفس المقاس واللون. ممنوع الرجوع
    // لمقاس تاني أو المطابقة بالاسم، وممنوع الرصيد يبقى بالسالب.
    // =========================================================================
    function cleanVariantText(value) {
        let text = String(value == null ? '' : value).trim().toLowerCase()
            .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىي]/g, 'ي')
            .replace(/\s+/g, ' ');
        if (text === 'قياسي' || text === 'موحد' || text === 'عام' || text === '-') text = '';
        return text;
    }

    function exactFutureVariant(product, item) {
        if (!product || !Array.isArray(product.variants) || product.variants.length === 0) return null;
        const size = cleanVariantText(item && (item.size || item.selectedSize));
        const color = cleanVariantText(item && (item.color || item.selectedColor));
        const variantBarcode = String((item && item.variantBarcode) || '').trim();

        if (variantBarcode) {
            const byBarcode = product.variants.find(v => v &&
                String(v.barcode || v.code || '').trim() === variantBarcode) || null;
            if (!byBarcode) return null;
            // لو المقاس/اللون اتعدلوا بعد اختيار الـvariant، الباركود القديم
            // ما يخصمش من مقاس تاني: لازم يطابقوا نفس الـvariant بالظبط.
            if ((size && cleanVariantText(byBarcode.size) !== size) ||
                (color && cleanVariantText(byBarcode.color) !== color)) return null;
            return byBarcode;
        }
        if (size && color) {
            return product.variants.find(v => v &&
                cleanVariantText(v.size) === size &&
                cleanVariantText(v.color) === color) || null;
        }
        if (size || color) {
            // بُعد واحد بس متحدد: نمشي لو المطابقة وحيدة، ونقف لو أكتر من
            // مقاس/لون محتمل عشان ما نخصمش من واحد غلط.
            const matches = product.variants.filter(v => v &&
                (!size || cleanVariantText(v.size) === size) &&
                (!color || cleanVariantText(v.color) === color));
            return matches.length === 1 ? matches[0] : null;
        }
        return product.variants.length === 1 ? product.variants[0] : null;
    }

    function futureAvailableStock(product, variant, warehouseName) {
        const targetWh = (window.FashionStockEngine && typeof window.FashionStockEngine.resolveWarehouse === 'function')
            ? window.FashionStockEngine.resolveWarehouse(warehouseName)
            : (warehouseName || 'المخزن الرئيسي');
        if (window.FashionStockEngine) {
            if (variant && typeof window.FashionStockEngine.getVariantStock === 'function') {
                return parseFloat(window.FashionStockEngine.getVariantStock(variant, targetWh)) || 0;
            }
            if (!variant && typeof window.FashionStockEngine.getProductStock === 'function') {
                return parseFloat(window.FashionStockEngine.getProductStock(product, targetWh)) || 0;
            }
        }
        const source = variant || product;
        if (!source) return 0;
        if (source.warehouseStocks && typeof source.warehouseStocks === 'object' &&
            Object.keys(source.warehouseStocks).length > 0) {
            const val = parseFloat(source.warehouseStocks[targetWh]);
            return isNaN(val) ? 0 : val;
        }
        if (targetWh === 'المخزن الرئيسي') return parseFloat(source.stock) || 0;
        return 0;
    }

    function futureItemLabel(item) {
        const parts = [item && item.name, item && (item.size || item.selectedSize),
            item && (item.color || item.selectedColor)].filter(Boolean);
        return parts.join(' / ') || 'القطعة';
    }

    // خطة استكمال ضد النسيان: المتاح من نفس المقاس واللون يتخصم دلوقتي،
    // والباقي يتسجل خصماً معلقاً على نفس الصنف والمقاس واللون، يتخصم
    // تلقائياً أول ما الرصيد يزيد (شراء أو تظبيط كارت صنف أو تسوية).
    // الاستكمال ما يقفش عشان العميل نسي يدخل الشراء الأول.
    function planFutureCompletionStock(booking) {
        const warehouseName = (booking && booking.warehouse) || getCurrentWarehouse();
        const plansByKey = new Map();
        for (const item of ((booking && booking.items) || [])) {
            const qty = (parseFloat(item && item.qty) || 0) * (parseFloat(item && item.unitFactor) || 1);
            if (qty <= 0) continue;
            const productId = item && (item.productId != null && item.productId !== '' ? item.productId : item.id);
            const product = productId != null ? findFutureProduct(productId) : null;
            if (!product) {
                return {
                    ok: false, plans: [],
                    message: `⚠️ القطعة «${futureItemLabel(item)}» مش مربوطة بصنف متسجل، فمش هعرف أخصمها من المخزون. اربط الحجز بصنف متسجل الأول — الحجز زي ما هو.`
                };
            }
            const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;
            const size = cleanVariantText(item.size || item.selectedSize);
            const color = cleanVariantText(item.color || item.selectedColor);
            const variant = hasVariants ? exactFutureVariant(product, item) : null;
            if (hasVariants && !variant && !size && !color && product.variants.length > 1) {
                return {
                    ok: false, plans: [],
                    message: `⚠️ الحجز «${futureItemLabel(item)}» مش محدد مقاس ولون، فمش هعرف أخصم من أنهي مقاس. حدد المقاس واللون في الحجز الأول — الحجز زي ما هو.`
                };
            }
            // variant مش موجود لسه (مقاس جديد هيدخل شراء): الخطة بلا variant
            // والكمية كلها معلقة، ولما المقاس يتنشأ بالشراء التسوية تلاقيه
            // بنفس المقاس واللون وتخصم منه.
            const key = String(product.id) + '|' + (variant
                ? String(variant.barcode || variant.code || (cleanVariantText(variant.size) + '/' + cleanVariantText(variant.color)))
                : (size + '/' + color));
            if (!plansByKey.has(key)) {
                plansByKey.set(key, {
                    item, product, variant, qty: 0,
                    available: variant || !hasVariants
                        ? futureAvailableStock(product, variant, warehouseName) : 0
                });
            }
            plansByKey.get(key).qty += qty;
        }
        const plans = Array.from(plansByKey.values());
        let pendingQty = 0;
        plans.forEach(plan => {
            plan.deductQty = Math.max(0, Math.min(plan.available, plan.qty));
            plan.pendingQty = Math.round((plan.qty - plan.deductQty) * 1000) / 1000;
            pendingQty += plan.pendingQty;
        });
        return { ok: true, plans, warehouseName, pendingQty };
    }

    async function deductFutureCompletionStock(plans, warehouseName) {
        const targetWh = (window.FashionStockEngine && typeof window.FashionStockEngine.resolveWarehouse === 'function')
            ? window.FashionStockEngine.resolveWarehouse(warehouseName)
            : (warehouseName || 'المخزن الرئيسي');
        const affectedProducts = [];
        for (const plan of (plans || [])) {
            const { product, variant } = plan;
            const qty = parseFloat(plan.deductQty) || 0;
            if (qty <= 0) continue;
            if (window.FashionStockEngine && typeof window.FashionStockEngine.applyMovement === 'function') {
                // تمرير كائن الـvariant نفسه يخلي المحرك يخصم منه هو بالظبط،
                // من غير مطابقة مرنة ترجع لمقاس تاني عنده رصيد.
                window.FashionStockEngine.applyMovement({
                    product,
                    variantRef: variant || {
                        barcode: plan.item.barcode || '',
                        size: plan.item.size || plan.item.selectedSize || '',
                        color: plan.item.color || plan.item.selectedColor || ''
                    },
                    qtyDelta: -qty,
                    warehouseName: targetWh,
                    allowCreateVariant: false
                });
            } else if (variant) {
                if (!variant.warehouseStocks || typeof variant.warehouseStocks !== 'object') variant.warehouseStocks = {};
                if (variant.warehouseStocks[targetWh] == null) {
                    variant.warehouseStocks[targetWh] = targetWh === 'المخزن الرئيسي'
                        ? (parseFloat(variant.stock) || 0) : 0;
                }
                variant.warehouseStocks[targetWh] = (parseFloat(variant.warehouseStocks[targetWh]) || 0) - qty;
                variant.stock = (parseFloat(variant.stock) || 0) - qty;
                if (!product.warehouseStocks || typeof product.warehouseStocks !== 'object') product.warehouseStocks = {};
                if (product.warehouseStocks[targetWh] == null) {
                    product.warehouseStocks[targetWh] = targetWh === 'المخزن الرئيسي'
                        ? (parseFloat(product.stock) || 0) : 0;
                }
                product.warehouseStocks[targetWh] = (parseFloat(product.warehouseStocks[targetWh]) || 0) - qty;
                product.stock = (parseFloat(product.stock) || 0) - qty;
            } else {
                if (!product.warehouseStocks || typeof product.warehouseStocks !== 'object') product.warehouseStocks = {};
                if (product.warehouseStocks[targetWh] == null) {
                    product.warehouseStocks[targetWh] = targetWh === 'المخزن الرئيسي'
                        ? (parseFloat(product.stock) || 0) : 0;
                }
                product.warehouseStocks[targetWh] = (parseFloat(product.warehouseStocks[targetWh]) || 0) - qty;
                product.stock = (parseFloat(product.stock) || 0) - qty;
            }
            if (!affectedProducts.includes(product)) affectedProducts.push(product);
        }
        await persistAffectedProducts(affectedProducts);
        return affectedProducts;
    }

    // البحث في كل البضاعة المتسجلة من غير أي شرط على الكمية، فالصفر يظهر عادي.
    function searchFutureProducts(query) {
        if (!isLayawayManager()) return [];
        const raw = String(query || '').trim();
        if (!raw) return [];
        const clean = normalizeArabicName(raw);
        const scored = [];
        getProductsList().forEach(p => {
            if (!p || !p.name) return;
            const name = normalizeArabicName(p.name);
            const barcode = String(p.barcode || p.code || '').trim();
            const variantBarcodeHit = Array.isArray(p.variants) && p.variants.some(v =>
                v && String(v.barcode || v.code || '').trim().includes(raw));
            let score = -1;
            if (clean && name.startsWith(clean)) score = 0;
            else if (clean && name.includes(clean)) score = 1;
            else if (barcode.includes(raw) || variantBarcodeHit) score = 2;
            if (score >= 0) scored.push({ product: p, score });
        });
        return scored
            .sort((a, b) => a.score - b.score || String(a.product.name).localeCompare(String(b.product.name), 'ar'))
            .slice(0, 12)
            .map(x => x.product);
    }

    function updateFutureSelectedInfo() {
        const info = document.getElementById('layFutureSelectedInfo');
        if (!info) return;
        if (!_futureSelection) {
            info.style.display = 'none';
            info.innerHTML = '';
            return;
        }
        const product = findFutureProduct(_futureSelection.productId);
        if (!product) {
            info.style.display = 'none';
            info.innerHTML = '';
            return;
        }
        const variant = (_futureSelection.variantIndex != null && Array.isArray(product.variants))
            ? product.variants[_futureSelection.variantIndex] : null;
        const barcode = futureBarcodeFor(product, variant);
        info.style.display = 'block';
        info.innerHTML = `✅ صنف متسجل: <b>${escapeHtml(product.name)}</b>` +
            `${barcode ? ' | باركود: <b>' + escapeHtml(barcode) + '</b>' : ''}` +
            ` | الكمية الحالية: <b>${futureStockForDisplay(product, variant)}</b>` +
            ` | قطاعي: <b>${futurePriceFor(product, variant, 'retail').toFixed(2)}</b>` +
            ` | جملة: <b>${futurePriceFor(product, variant, 'wholesale').toFixed(2)}</b>` +
            ` | شراء: <b>${futurePriceFor(product, variant, 'cost').toFixed(2)}</b>` +
            `<br>المربعات اللي تحت ظاهرة وقابلة للتعديل، والحجز مش هيخصم مخزون دلوقتي — الخصم عند الاستكمال بعد دخولها شراء.`;
    }

    function renderFutureVariantChoices() {
        const box = document.getElementById('layFutureVariantChoices');
        if (!box) return;
        const product = _futureSelection ? findFutureProduct(_futureSelection.productId) : null;
        const variants = (product && Array.isArray(product.variants)) ? product.variants.map((v, idx) => ({ v, idx })).filter(x => x.v) : [];
        if (!product || variants.length === 0) {
            box.style.display = 'none';
            box.innerHTML = '';
            return;
        }
        box.style.display = 'block';
        box.innerHTML = `<div style="font-size:0.82rem; font-weight:900; color:#5b21b6; margin-bottom:7px;">📏🎨 اختر مقاس / لون متسجل (هيملأ مربعات المقاس واللون اللي تحت، والمربعات هتفضل ظاهرة):</div>` +
            `<div style="display:flex; flex-wrap:wrap; gap:7px;">` +
            variants.map(({ v, idx }) => {
                const selected = _futureSelection.variantIndex === idx;
                const label = [v.size, v.color].filter(Boolean).join(' / ') || ('اختيار ' + (idx + 1));
                const prices = [
                    futurePriceFor(product, v, 'retail') > 0 ? 'قطاعي ' + futurePriceFor(product, v, 'retail').toFixed(2) : '',
                    futurePriceFor(product, v, 'wholesale') > 0 ? 'جملة ' + futurePriceFor(product, v, 'wholesale').toFixed(2) : '',
                    futurePriceFor(product, v, 'cost') > 0 ? 'شراء ' + futurePriceFor(product, v, 'cost').toFixed(2) : ''
                ].filter(Boolean).join(' | ');
                return `<button type="button" class="lay-future-variant-btn" onclick="window.BayanLayaway.selectFutureVariant(${idx})"
                    style="text-align:right; border:1.5px solid ${selected ? '#7c3aed' : '#ddd6fe'}; background:${selected ? '#ede9fe' : '#ffffff'}; color:#4c1d95; border-radius:10px; padding:8px 11px; font-weight:800; cursor:pointer;">
                    ${selected ? '✅ ' : ''}${escapeHtml(label)}
                    <span style="display:block; font-size:0.72rem; color:#6d28d9; font-weight:700;">الكمية: ${futureStockForDisplay(product, v)}${v.barcode ? ' | ' + escapeHtml(v.barcode) : ''}${prices ? ' | ' + escapeHtml(prices) : ''}</span>
                </button>`;
            }).join('') + `</div>`;
    }

    function clearFutureSelection() {
        _futureSelection = null;
        renderFutureVariantChoices();
        updateFutureSelectedInfo();
    }

    function onFutureProductSearchInput(value, showDropdown = true) {
        const raw = String(value || '');
        if (_futureSelection) {
            const selected = findFutureProduct(_futureSelection.productId);
            if (!selected || raw.trim() !== String(selected.name || '').trim()) clearFutureSelection();
        }
        const dd = document.getElementById('layFutureProductDropdown');
        if (!dd) return [];
        if (!showDropdown || !raw.trim()) {
            dd.style.display = 'none';
            _futureSearchResults = [];
            return [];
        }
        _futureSearchResults = searchFutureProducts(raw);
        if (_futureSearchResults.length === 0) {
            dd.innerHTML = `<div class="lay-future-empty" style="padding:10px 12px; font-size:0.82rem; font-weight:800; color:#64748b;">لا توجد أصناف متسجلة مطابقة في البضاعة</div>`;
            dd.style.display = 'block';
            return [];
        }
        dd.innerHTML = _futureSearchResults.map((p, idx) => `
            <div class="lay-future-result" onmousedown="window.BayanLayaway.selectFutureProductByIndex(${idx})"
                style="padding:9px 12px; cursor:pointer; border-bottom:1px solid #f5f3ff; display:flex; justify-content:space-between; align-items:center; gap:10px; font-size:0.82rem;">
                <span class="lay-future-result-name" style="font-weight:900; color:#0f172a;">📦 ${escapeHtml(p.name)}
                    <span class="lay-future-result-meta" style="display:block; font-size:0.72rem; color:#64748b; font-weight:700;">${p.barcode || p.code ? 'باركود: ' + escapeHtml(p.barcode || p.code) + ' | ' : ''}الكمية الحالية: ${futureStockForDisplay(p, null)}${Array.isArray(p.variants) && p.variants.length ? ' | ' + p.variants.length + ' مقاس/لون' : ''}</span>
                </span>
                <span class="lay-future-result-prices" style="font-size:0.74rem; color:#6d28d9; font-weight:900; white-space:nowrap;">قطاعي ${futurePriceFor(p, null, 'retail').toFixed(2)}<br>جملة ${futurePriceFor(p, null, 'wholesale').toFixed(2)} | شراء ${futurePriceFor(p, null, 'cost').toFixed(2)}</span>
            </div>`).join('');
        dd.style.display = 'block';
        return _futureSearchResults;
    }

    function selectFutureProduct(productId) {
        if (!isLayawayManager()) return false;
        const product = findFutureProduct(productId);
        if (!product) return false;
        _futureSelection = {
            productId: product.id,
            variantIndex: null,
            barcode: futureBarcodeFor(product, null),
            priceType: 'retail',
            cost: futureCostFor(product, null)
        };
        const nameEl = document.getElementById('layFutureName');
        const sizeEl = document.getElementById('layFutureSize');
        const colorEl = document.getElementById('layFutureColor');
        const priceTypeEl = document.getElementById('layFuturePriceType');
        const priceEl = document.getElementById('layFuturePrice');
        const dd = document.getElementById('layFutureProductDropdown');
        if (nameEl) nameEl.value = product.name || '';
        if (sizeEl) sizeEl.value = product.size || '';
        if (colorEl) colorEl.value = product.color || '';
        if (priceTypeEl) priceTypeEl.value = 'retail';
        if (priceEl) priceEl.value = futurePriceFor(product, null, 'retail') || '';
        if (dd) dd.style.display = 'none';
        renderFutureVariantChoices();
        updateFutureSelectedInfo();
        updateFuturePreview();
        return true;
    }

    function selectFutureProductByIndex(index) {
        const product = _futureSearchResults[parseInt(index, 10)];
        return product ? selectFutureProduct(product.id) : false;
    }

    function selectFutureVariant(index) {
        if (!isLayawayManager() || !_futureSelection) return false;
        const product = findFutureProduct(_futureSelection.productId);
        const idx = parseInt(index, 10);
        const variant = (product && Array.isArray(product.variants)) ? product.variants[idx] : null;
        if (!product || !variant) return false;
        const priceType = normalizeFuturePriceType(document.getElementById('layFuturePriceType')?.value || _futureSelection.priceType);
        _futureSelection.variantIndex = idx;
        _futureSelection.barcode = futureBarcodeFor(product, variant);
        _futureSelection.priceType = priceType;
        _futureSelection.cost = futureCostFor(product, variant);
        const sizeEl = document.getElementById('layFutureSize');
        const colorEl = document.getElementById('layFutureColor');
        const priceEl = document.getElementById('layFuturePrice');
        // الاختيار يملأ المربعات بس؛ المربعات نفسها تفضل ظاهرة وقابلة للتعديل.
        if (sizeEl) sizeEl.value = variant.size || '';
        if (colorEl) colorEl.value = variant.color || '';
        if (priceEl) priceEl.value = futurePriceFor(product, variant, priceType) || '';
        renderFutureVariantChoices();
        updateFutureSelectedInfo();
        updateFuturePreview();
        return true;
    }

    function onFuturePriceTypeChange() {
        const priceType = normalizeFuturePriceType(document.getElementById('layFuturePriceType')?.value);
        if (_futureSelection) {
            const product = findFutureProduct(_futureSelection.productId);
            const variant = (product && _futureSelection.variantIndex != null && Array.isArray(product.variants))
                ? product.variants[_futureSelection.variantIndex] : null;
            _futureSelection.priceType = priceType;
            const priceEl = document.getElementById('layFuturePrice');
            if (product && priceEl) priceEl.value = futurePriceFor(product, variant, priceType) || '';
        }
        updateFuturePreview();
        return priceType;
    }

    // تعديل المقاس/اللون يدوياً يلغي ربط الـvariant وباركوده بس، ويفضل الصنف
    // المتسجل والمربعات زي ما هي ظاهرة وقابلة للتعديل.
    function onFutureVariantBoxInput() {
        if (!_futureSelection || _futureSelection.variantIndex == null) return;
        const product = findFutureProduct(_futureSelection.productId);
        _futureSelection.variantIndex = null;
        _futureSelection.barcode = futureBarcodeFor(product, null);
        _futureSelection.cost = futureCostFor(product, null);
        renderFutureVariantChoices();
        updateFutureSelectedInfo();
    }

    function getFutureSelection() {
        return _futureSelection ? { ..._futureSelection } : null;
    }

    async function createFutureBooking(input) {
        if (!isLayawayManager()) {
            if (typeof showToast === 'function') showToast('🔒 الحجز المستقبلي للمدير فقط — الكاشير يحجز الموجود في المخزون فقط', 'warning');
            return null;
        }
        if (_isSubmitting) return null;
        const data = input || {};
        const priceType = normalizeFuturePriceType(data.priceType);
        const requestedProductId = (data.productId != null && data.productId !== '') ? data.productId : null;
        const selectedProduct = requestedProductId != null ? findFutureProduct(requestedProductId) : null;
        if (requestedProductId != null && !selectedProduct) {
            if (typeof showToast === 'function') showToast('⚠️ اختر صنفاً متسجلاً من نتائج البحث أولاً', 'warning');
            return null;
        }
        const selectedVariant = selectedProduct ? findFutureVariant(selectedProduct, data) : null;
        const itemName = String(data.name || data.description || (selectedProduct && selectedProduct.name) || '').trim();
        const itemSize = String(data.size || '').trim() || String((selectedVariant && selectedVariant.size) || (selectedProduct && selectedProduct.size) || '').trim();
        const itemColor = String(data.color || '').trim() || String((selectedVariant && selectedVariant.color) || (selectedProduct && selectedProduct.color) || '').trim();
        const enteredPrice = parseFloat(data.price) || 0;
        const price = enteredPrice > 0 ? enteredPrice : futurePriceFor(selectedProduct, selectedVariant, priceType);
        const itemBarcode = selectedProduct
            ? futureBarcodeFor(selectedProduct, selectedVariant)
            : String(data.barcode || '').trim();
        const itemCost = selectedProduct
            ? futureCostFor(selectedProduct, selectedVariant)
            : (parseFloat(data.cost) || 0);
        const qty = parseFloat(data.qty) || 0;
        const custName = String(data.customerName || '').trim();
        const custPhone = String(data.customerPhone || '').trim();
        const depositAmt = Math.max(0, parseFloat(data.depositPaid) || 0);
        const depositMethod = String(data.depositMethod || 'كاش (نقدي)').trim();
        const expireDate = String(data.expiresDateISO || getFutureDateISO(3)).trim();
        const notes = String(data.notes || '').trim();

        if (!itemName) {
            if (typeof showToast === 'function') showToast('⚠️ اكتب وصف / اسم الحاجة المطلوبة', 'warning');
            return null;
        }
        if (price <= 0) {
            if (typeof showToast === 'function') showToast('⚠️ اكتب سعراً صحيحاً أكبر من الصفر', 'warning');
            return null;
        }
        if (qty <= 0) {
            if (typeof showToast === 'function') showToast('⚠️ اكتب كمية صحيحة أكبر من الصفر', 'warning');
            return null;
        }
        if (!custName) {
            if (typeof showToast === 'function') showToast('⚠️ يرجى إدخال اسم العميل', 'warning');
            return null;
        }
        if (isPhoneRequiredPref() && !custPhone) {
            if (typeof showToast === 'function') showToast('⚠️ رقم التليفون إجباري — يرجى إدخال رقم تليفون العميل أو التبديل إلى «اختياري»', 'warning');
            return null;
        }

        _isSubmitting = true;
        try {
            const totalAmt = Math.round(price * qty * 100) / 100;
            const remainingAmt = Math.max(0, totalAmt - depositAmt);
            const overpaymentCredit = Math.max(0, depositAmt - totalAmt);

            const linkedAcc = await ensureLayawayCustomerAccount(custName, custPhone);
            const finalCustName = (linkedAcc && linkedAcc.name) ? linkedAcc.name : custName;

            await hydrateFromDb();
            const now = new Date();
            const todayISO = getTodayISO();
            const nowTime = now.toTimeString().slice(0, 5);
            const nowFull = now.toLocaleString('ar-EG');
            const bookingId = getNextBookingNumber();
            const warehouse = getCurrentWarehouse();
            const treasury = getCurrentTreasury();
            const cashier = getCurrentUserName();

            const manualItem = {
                id: selectedProduct ? selectedProduct.id : null,
                productId: selectedProduct ? selectedProduct.id : null,
                name: itemName,
                barcode: itemBarcode,
                variantBarcode: selectedVariant ? String(selectedVariant.barcode || selectedVariant.code || '').trim() : '',
                size: itemSize,
                color: itemColor,
                selectedSize: itemSize,
                selectedColor: itemColor,
                qty: qty,
                unit: String(data.unit || (selectedProduct && selectedProduct.unit) || 'قطعة'),
                unitFactor: parseFloat(data.unitFactor) || parseFloat(selectedProduct && selectedProduct.unitFactor) || 1,
                price: price,
                priceType: priceType,
                cost: itemCost,
                isFuture: true,
                total: totalAmt
            };

            // لا خصم مخزون هنا أبداً، حتى لو الصنف متسجل وكميته صفر أو موجودة.
            let depositTx = null;
            let depositVoucherNo = null;
            if (depositAmt > 0) {
                depositVoucherNo = getNextSystemSeq('قبض', bookingId);
                depositTx = {
                    id: 'LAY_DEP_' + Date.now(),
                    invoiceId: depositVoucherNo,
                    isInvoiceHead: true,
                    date: nowFull,
                    dateISO: todayISO,
                    time: nowTime,
                    timeISO: nowTime,
                    type: 'سند قبض - عربون حجز مستقبلي 🔮',
                    voucherCategory: 'عربون حجز',
                    category: 'عربون حجز',
                    product: `عربون حجز مستقبلي #${bookingId} (${itemName})`,
                    partner: finalCustName,
                    accountId: linkedAcc ? linkedAcc.id : null,
                    phone: custPhone,
                    qty: 1,
                    price: depositAmt,
                    total: depositAmt,
                    paidAmount: depositAmt,
                    method: depositMethod,
                    treasury: treasury,
                    warehouse: warehouse,
                    user: cashier,
                    notes: `عربون حجز مستقبلي #${bookingId} (${selectedProduct ? 'صنف متسجل — الخصم عند الاستكمال' : 'بيانات يدوية — الخصم عند الاستكمال'}) | إجمالي المطلوب: ${totalAmt.toFixed(2)} | ${overpaymentCredit > 0 ? 'فائض رصيد دائن للعميل: +' + overpaymentCredit.toFixed(2) : 'متبقي: ' + remainingAmt.toFixed(2)} | ينتهي: ${expireDate}${notes ? ' | ' + notes : ''}`,
                    bookingId: bookingId,
                    bookingType: 'future'
                };
                await saveTransactionsToStorage([depositTx], []);
            }

            const bookingObj = {
                id: bookingId,
                bookingType: 'future',
                isFutureBooking: true,
                status: 'active',
                createdTs: now.getTime(),
                createdAt: nowFull,
                createdDateISO: todayISO,
                expiresDateISO: expireDate,
                customerName: finalCustName,
                accountId: linkedAcc ? linkedAcc.id : null,
                customerPhone: custPhone,
                warehouse: warehouse,
                treasury: treasury,
                cashier: cashier,
                items: [manualItem],
                totalAmount: totalAmt,
                depositPaid: depositAmt,
                depositMethod: depositMethod,
                remainingAmount: remainingAmt,
                overpaymentCredit: overpaymentCredit,
                notes: notes,
                depositTxId: depositTx ? depositTx.id : null,
                depositVoucherNo: depositVoucherNo
            };

            _bookingsCache.unshift(bookingObj);
            await persistBookings();

            document.getElementById('layawayFutureModal')?.remove();
            refreshAllRelatedViews(finalCustName);
            try { renderModal(); } catch (_) { }
            if (typeof showToast === 'function') {
                showToast(depositAmt > 0
                    ? `🔮 تم تأكيد الحجز المستقبلي #${bookingId} وتسجيل العربون (${depositAmt.toFixed(2)} ج.م) في خزينة اليوم — الخصم عند الاستكمال بعد دخولها شراء!`
                    : `🔮 تم تأكيد الحجز المستقبلي #${bookingId} من غير عربون — الخصم عند الاستكمال بعد دخولها شراء!`, 'success');
            }
            try { Promise.resolve(printBookingReceipt(bookingObj, 'deposit')).catch(() => { }); } catch (_) { }
            return bookingObj;
        } finally {
            _isSubmitting = false;
        }
    }

    function updateFuturePreview() {
        const price = parseFloat(document.getElementById('layFuturePrice')?.value) || 0;
        const qty = parseFloat(document.getElementById('layFutureQty')?.value) || 0;
        const dep = parseFloat(document.getElementById('layFutureDeposit')?.value) || 0;
        const total = Math.max(0, price * qty);
        const totalEl = document.getElementById('layFutureTotalPreview');
        const remEl = document.getElementById('layFutureRemainingPreview');
        if (totalEl) totalEl.textContent = `${total.toFixed(2)} ج.م`;
        if (remEl) {
            remEl.textContent = dep > total
                ? `+${(dep - total).toFixed(2)} ج.م رصيد دائن للعميل`
                : `${Math.max(0, total - dep).toFixed(2)} ج.م`;
        }
    }

    function openCreateFutureBookingModal() {
        if (!isLayawayManager()) {
            if (typeof showToast === 'function') showToast('🔒 الحجز المستقبلي للمدير فقط — الكاشير يحجز الموجود في المخزون فقط', 'warning');
            return false;
        }
        document.getElementById('layawayCreateModal')?.remove();
        document.getElementById('layawayFutureModal')?.remove();
        _futureSelection = null;
        _futureSearchResults = [];

        const existingCustName = document.getElementById('customerName')?.value?.trim() ||
            document.getElementById('posCustomerName')?.value?.trim() || '';
        const existingCustPhone = document.getElementById('customerPhone')?.value?.trim() || '';
        const phoneReq = isPhoneRequiredPref();
        const inputStyle = 'width:100%; height:44px; min-height:44px; padding:9px 12px; font-size:16px; line-height:1.35; border:1.5px solid #cbd5e1; border-radius:10px; font-weight:700; box-sizing:border-box;';
        const labelStyle = 'display:block; font-size:0.82rem; font-weight:800; color:#334155; margin-bottom:5px;';

        const modalHtml = `
        <style>
            #layawayFutureModal{z-index:99995!important;box-sizing:border-box}
            #layawayFutureModal .lay-future-card{position:relative;z-index:1;display:flex;flex-direction:column;width:min(760px,96vw);max-height:calc(100dvh - 24px);overflow:visible}
            #layawayFutureModal .lay-future-head{flex:0 0 auto;position:relative;z-index:2}
            #layawayFutureModal .lay-future-body{position:relative;z-index:1;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
            #layawayFutureModal .lay-future-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px 14px;align-items:start}
            #layawayFutureModal .lay-future-field{min-width:0}
            #layawayFutureModal .lay-future-span-6{grid-column:span 6}
            #layawayFutureModal .lay-future-span-3{grid-column:span 3}
            #layawayFutureModal .lay-future-span-2{grid-column:span 2}
            #layawayFutureModal .lay-future-search-field{position:relative;z-index:60}
            #layawayFutureModal .lay-future-customer-field{position:relative;z-index:50}
            #layawayFutureModal .lay-future-search-wrap{position:relative;z-index:61}
            #layawayFutureModal #layFutureProductDropdown,#layawayFutureModal #layCustDropdown{position:absolute!important;top:calc(100% + 4px)!important;inset-inline:0;z-index:1000!important;max-height:min(320px,45dvh)!important;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
            #layawayFutureModal .lay-future-result:hover{background:#f5f3ff}
            #layawayFutureModal input,#layawayFutureModal select{max-width:100%}
            @media (max-width:720px){
                #layawayFutureModal{padding:10px!important}
                #layawayFutureModal .lay-future-card{width:min(680px,100%);max-height:calc(100dvh - 20px)}
                #layawayFutureModal .lay-future-body{padding:16px!important}
                #layawayFutureModal .lay-future-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:11px 12px}
                #layawayFutureModal .lay-future-span-6{grid-column:span 2}
                #layawayFutureModal .lay-future-span-3,#layawayFutureModal .lay-future-span-2{grid-column:span 1}
                #layawayFutureModal .lay-future-qty{grid-column:span 2}
            }
            @media (max-width:520px){
                #layawayFutureModal .lay-future-head{padding:13px 15px!important}
                #layawayFutureModal .lay-future-body{padding:14px 12px!important}
                #layawayFutureModal .lay-future-customer-field,#layawayFutureModal .lay-future-phone-field,#layawayFutureModal .lay-future-deposit-field,#layawayFutureModal .lay-future-method-field,#layawayFutureModal .lay-future-expiry-field,#layawayFutureModal .lay-future-summary{grid-column:span 2}
                #layawayFutureModal .lay-future-actions{flex-direction:column-reverse}
                #layawayFutureModal .lay-future-actions button{width:100%}
            }
            body.dark-mode #layawayFutureModal .lay-future-card{background:#111827!important;color:#f8fafc!important;border-color:#7c3aed!important}
            body.dark-mode #layawayFutureModal label{color:#e2e8f0!important}
            body.dark-mode #layawayFutureModal input,body.dark-mode #layawayFutureModal select{background:#1f2937!important;color:#f8fafc!important;border-color:#475569!important}
            body.dark-mode #layawayFutureModal .lay-future-note,body.dark-mode #layawayFutureModal #layFutureSelectedInfo,body.dark-mode #layawayFutureModal #layFutureVariantChoices,body.dark-mode #layawayFutureModal .lay-future-summary{background:#24153f!important;color:#ddd6fe!important;border-color:#6d28d9!important}
            body.dark-mode #layawayFutureModal #layFutureProductDropdown,body.dark-mode #layawayFutureModal #layCustDropdown{background:#111827!important;border-color:#8b5cf6!important}
            body.dark-mode #layawayFutureModal .lay-future-result{border-bottom-color:#334155!important}
            body.dark-mode #layawayFutureModal .lay-future-result:hover{background:#2e1065!important}
            body.dark-mode #layawayFutureModal .lay-future-result-name{color:#f8fafc!important}
            body.dark-mode #layawayFutureModal .lay-future-result-meta,body.dark-mode #layawayFutureModal .lay-future-empty{color:#cbd5e1!important}
            body.dark-mode #layawayFutureModal .lay-future-result-prices{color:#c4b5fd!important}
            body.dark-mode #layawayFutureModal .lay-future-variant-btn{background:#1f2937!important;color:#ede9fe!important;border-color:#6d28d9!important}
        </style>
        <div id="layawayFutureModal" class="modal" style="display:flex; position:fixed; inset:0; background:rgba(15,23,42,0.7); backdrop-filter:blur(4px); z-index:99995; align-items:center; justify-content:center; padding:12px;">
            <div class="lay-future-card" style="background:#fff; border-radius:20px; box-shadow:0 25px 60px rgba(0,0,0,0.35); border:1.5px solid #c4b5fd; direction:rtl;">
                <div class="lay-future-head" style="background:linear-gradient(135deg, #5b21b6, #7c3aed); color:#fff; padding:15px 20px; border-radius:18px 18px 0 0; display:flex; align-items:center; justify-content:space-between;">
                    <div style="font-size:1.08rem; font-weight:900;">🔮 حجز مستقبلي — صنف متسجل، الخصم عند الاستكمال (للمدير فقط)</div>
                    <button type="button" onclick="document.getElementById('layawayFutureModal').remove()" style="background:rgba(255,255,255,0.2); color:#fff; border:none; border-radius:8px; padding:5px 10px; font-weight:900; cursor:pointer;">✕</button>
                </div>
                <div class="lay-future-body" style="padding:18px 22px;">
                    <div class="lay-future-note" style="background:#f5f3ff; border:1px solid #ddd6fe; border-radius:12px; padding:10px 14px; margin-bottom:14px; font-size:0.85rem; font-weight:800; color:#5b21b6;">
                        ابحث واختر صنفاً <b>متسجلاً أصلاً في البضاعة حتى لو كميته صفر</b>. البحث هيملأ البيانات، ومربعات المقاس واللون وباقي البيانات هتفضل <b>ظاهرة وقابلة للتعديل</b>. الحجز ده <b>مش هيخصم مخزون دلوقتي</b>؛ الخصم عند الاستكمال من نفس المقاس واللون، ولو لسه ما دخلتش شراء هيتسجل خصم معلق يتخصم تلقائياً أول ما الرصيد يزيد.
                    </div>

                    <div class="lay-future-grid">
                        <div class="lay-future-field lay-future-span-6 lay-future-search-field">
                            <label style="${labelStyle}">🔎 ابحث واختر صنفاً متسجلاً في البضاعة (حتى لو كميته صفر) *</label>
                            <div class="lay-future-search-wrap">
                            <input type="text" id="layFutureName" autocomplete="off"
                                onfocus="window.BayanLayaway.onFutureProductSearchInput(this.value, true)"
                                oninput="window.BayanLayaway.onFutureProductSearchInput(this.value, true)"
                                onblur="setTimeout(()=>{ const d=document.getElementById('layFutureProductDropdown'); if(d) d.style.display='none'; }, 180)"
                                placeholder="اكتب أول حرف من اسم الصنف أو الباركود..." style="${inputStyle}">
                            <div id="layFutureProductDropdown" style="display:none; background:#ffffff; border:1.5px solid #a78bfa; border-radius:10px; box-shadow:0 12px 28px rgba(15,23,42,0.18);"></div>
                            </div>
                            <div id="layFutureSelectedInfo" style="display:none; margin-top:7px; background:#f5f3ff; border:1px solid #ddd6fe; border-radius:10px; padding:8px 11px; font-size:0.78rem; font-weight:700; color:#5b21b6; line-height:1.7;"></div>
                        </div>
                        <div id="layFutureVariantChoices" class="lay-future-field lay-future-span-6" style="display:none; background:#faf5ff; border:1px solid #ede9fe; border-radius:12px; padding:11px 12px;"></div>
                        <div class="lay-future-field lay-future-span-3">
                            <label style="${labelStyle}">📏 المقاس</label>
                            <input type="text" id="layFutureSize" placeholder="مثال: XL أو 42" oninput="window.BayanLayaway.onFutureVariantBoxInput()" style="${inputStyle}">
                        </div>
                        <div class="lay-future-field lay-future-span-3">
                            <label style="${labelStyle}">🎨 اللون</label>
                            <input type="text" id="layFutureColor" placeholder="مثال: أسود" oninput="window.BayanLayaway.onFutureVariantBoxInput()" style="${inputStyle}">
                        </div>
                        <div class="lay-future-field lay-future-span-2">
                            <label style="${labelStyle}">🏷️ نوع السعر</label>
                            <select id="layFuturePriceType" onchange="window.BayanLayaway.onFuturePriceTypeChange()" style="${inputStyle} background:#fff;">
                                <option value="retail" selected>قطاعي</option>
                                <option value="wholesale">جملة</option>
                                <option value="cost">شراء</option>
                            </select>
                        </div>
                        <div class="lay-future-field lay-future-span-2">
                            <label style="${labelStyle}">💰 السعر للقطعة *</label>
                            <input type="number" id="layFuturePrice" step="0.01" min="0" placeholder="0.00" oninput="window.BayanLayaway.updateFuturePreview()" style="${inputStyle}">
                        </div>
                        <div class="lay-future-field lay-future-span-2 lay-future-qty">
                            <label style="${labelStyle}">🔢 الكمية *</label>
                            <input type="number" id="layFutureQty" step="1" min="1" value="1" oninput="window.BayanLayaway.updateFuturePreview()" style="${inputStyle}">
                        </div>
                        <div class="lay-future-field lay-future-span-3 lay-future-customer-field">
                            <label style="${labelStyle}">👤 اسم العميل (بحث من الحسابات أو جديد) *</label>
                            <div class="lay-future-search-wrap">
                            <input type="text" id="layCustName" autocomplete="off" value="${escapeHtml(existingCustName)}"
                                onfocus="window.BayanLayaway.onCustomerNameInputChange(this.value, true)"
                                oninput="window.BayanLayaway.onCustomerNameInputChange(this.value, true)"
                                onblur="setTimeout(()=>{ const d=document.getElementById('layCustDropdown'); if(d) d.style.display='none'; }, 180)"
                                placeholder="اكتب للبحث في الحسابات أو عميل جديد..." style="${inputStyle}">
                            <div id="layCustDropdown" style="display:none; background:#ffffff; border:1.5px solid #a78bfa; border-radius:10px; box-shadow:0 12px 28px rgba(15,23,42,0.18);"></div>
                            </div>
                            <div id="layCustStatusBadge" style="display:none; margin-top:5px; padding:3px 9px; border-radius:7px; font-size:0.74rem; font-weight:800;"></div>
                        </div>
                        <div class="lay-future-field lay-future-span-3 lay-future-phone-field">
                            <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom:5px;">
                                <label style="font-size:0.82rem; font-weight:800; color:#334155; margin:0;">📱 رقم التليفون</label>
                                <div style="display:inline-flex; gap:4px;">
                                    <button type="button" id="layPhoneOptBtn" onclick="window.BayanLayaway.setPhoneRequiredPref(false)"
                                        style="padding:2px 9px; border-radius:999px; font-size:0.7rem; font-weight:800; cursor:pointer; border:1px solid ${!phoneReq ? '#0f766e' : '#cbd5e1'}; background:${!phoneReq ? '#0f766e' : '#f1f5f9'}; color:${!phoneReq ? '#ffffff' : '#475569'};">اختياري</button>
                                    <button type="button" id="layPhoneReqBtn" onclick="window.BayanLayaway.setPhoneRequiredPref(true)"
                                        style="padding:2px 9px; border-radius:999px; font-size:0.7rem; font-weight:800; cursor:pointer; border:1px solid ${phoneReq ? '#dc2626' : '#cbd5e1'}; background:${phoneReq ? '#dc2626' : '#f1f5f9'}; color:${phoneReq ? '#ffffff' : '#475569'};">إجباري</button>
                                </div>
                            </div>
                            <input type="text" id="layCustPhone" value="${escapeHtml(existingCustPhone)}" placeholder="${phoneReq ? '01xxxxxxxxx (مطلوب *)' : '01xxxxxxxxx (اختياري)'}" style="${inputStyle} border-color:${phoneReq ? '#fca5a5' : '#cbd5e1'};">
                        </div>
                        <div class="lay-future-field lay-future-span-3 lay-future-deposit-field">
                            <label style="display:block; font-size:0.82rem; font-weight:800; color:#6d28d9; margin-bottom:5px;">💵 العربون المدفوع اليوم (اختياري)</label>
                            <input type="number" id="layFutureDeposit" step="0.01" min="0" placeholder="0 لو لسه ما دفعش" oninput="window.BayanLayaway.updateFuturePreview()" style="${inputStyle} border:2px solid #a78bfa; font-weight:900; color:#6d28d9;">
                        </div>
                        <div class="lay-future-field lay-future-span-3 lay-future-method-field">
                            <label style="${labelStyle}">💳 طريقة دفع العربون</label>
                            <select id="layDepositMethod" style="${inputStyle} background:#fff;">
                                ${getPaymentMethodOptionsHtml('كاش (نقدي)')}
                            </select>
                        </div>
                        <div class="lay-future-field lay-future-span-3 lay-future-expiry-field">
                            <label style="${labelStyle}">📅 تاريخ انتهاء الحجز</label>
                            <input type="date" id="layExpireDate" value="${getFutureDateISO(3)}" min="${getTodayISO()}" style="${inputStyle}">
                        </div>
                        <div class="lay-future-field lay-future-span-3 lay-future-summary" style="display:flex; flex-direction:column; justify-content:center; min-height:74px; background:#f5f3ff; border:1px solid #ddd6fe; border-radius:10px; padding:9px 14px;">
                            <span style="font-size:0.76rem; color:#5b21b6; font-weight:800;">الإجمالي: <span id="layFutureTotalPreview">0.00 ج.م</span></span>
                            <span style="font-size:0.76rem; color:#92400e; font-weight:800;">المتبقي عند الاستلام:</span>
                            <span id="layFutureRemainingPreview" style="font-size:1.08rem; font-weight:900; color:#b45309;">0.00 ج.م</span>
                        </div>
                    </div>

                    <div class="lay-future-field" style="margin-top:12px;">
                        <label style="${labelStyle}">📝 ملاحظات (اختياري)</label>
                        <input type="text" id="layNotes" placeholder="مثال: هييجي مع شحنة الأسبوع الجاي..." style="${inputStyle}">
                    </div>

                    <div class="lay-future-actions" style="display:flex; justify-content:flex-end; gap:10px; margin-top:16px;">
                        <button type="button" onclick="document.getElementById('layawayFutureModal').remove()" style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; border-radius:10px; padding:10px 18px; font-weight:800; cursor:pointer;">إلغاء</button>
                        <button type="button" onclick="window.BayanLayaway.confirmCreateFutureBooking()" style="background:#7c3aed; color:#fff; border:none; border-radius:10px; padding:10px 22px; font-weight:900; cursor:pointer;">🔮 تأكيد الحجز المستقبلي وطباعة الإيصال</button>
                    </div>
                </div>
            </div>
        </div>`;

        document.body.insertAdjacentHTML('beforeend', modalHtml);
        if (existingCustName) onCustomerNameInputChange(existingCustName, false);
        setTimeout(() => { document.getElementById('layFutureName')?.focus(); }, 60);
        return true;
    }

    async function confirmCreateFutureBooking() {
        const selection = getFutureSelection();
        if (!selection) {
            if (typeof showToast === 'function') showToast('⚠️ ابحث واختر صنفاً متسجلاً من النتائج أولاً — بعد الاختيار المربعات تفضل ظاهرة وقابلة للتعديل', 'warning');
            document.getElementById('layFutureName')?.focus();
            return null;
        }
        const booking = await createFutureBooking({
            productId: selection ? selection.productId : null,
            variantIndex: selection ? selection.variantIndex : null,
            barcode: selection ? selection.barcode : '',
            priceType: document.getElementById('layFuturePriceType')?.value || (selection ? selection.priceType : 'retail'),
            cost: selection ? selection.cost : 0,
            name: document.getElementById('layFutureName')?.value || '',
            size: document.getElementById('layFutureSize')?.value || '',
            color: document.getElementById('layFutureColor')?.value || '',
            price: document.getElementById('layFuturePrice')?.value || '',
            qty: document.getElementById('layFutureQty')?.value || '',
            customerName: document.getElementById('layCustName')?.value || '',
            customerPhone: document.getElementById('layCustPhone')?.value || '',
            depositPaid: document.getElementById('layFutureDeposit')?.value || '',
            depositMethod: document.getElementById('layDepositMethod')?.value || 'كاش (نقدي)',
            expiresDateISO: document.getElementById('layExpireDate')?.value || getFutureDateISO(3),
            notes: document.getElementById('layNotes')?.value || ''
        });
        return booking;
    }

    // =========================================================================
    // 2️⃣ استكمال الحجز وتحويله لفاتورة بيع (يدخل المتبقي فقط في خزينة يوم الاستكمال)
    // =========================================================================
    function openCompleteModal(bookingId) {
        const booking = loadSync().find(b => b.id === bookingId);
        if (!booking || booking.status !== 'active') return;

        const old = document.getElementById('layawayActionModal');
        if (old) old.remove();

        const remainingAmt = Math.max(0, parseFloat(booking.remainingAmount) || 0);
        const excessAmt = Math.max(0, (parseFloat(booking.depositPaid) || 0) - (parseFloat(booking.totalAmount) || 0));

        const modalHtml = `
        <div id="layawayActionModal" class="modal" style="display:flex; position:fixed; inset:0; background:rgba(15,23,42,0.72); z-index:99996; align-items:center; justify-content:center; padding:16px;">
            <div style="background:#fff; width:min(460px, 95vw); border-radius:18px; overflow:hidden; box-shadow:0 20px 50px rgba(0,0,0,0.35); direction:rtl;">
                <div style="background:linear-gradient(135deg, #059669, #10b981); color:#fff; padding:14px 18px; font-weight:900; display:flex; justify-content:space-between; align-items:center;">
                    <span>✅ استكمال البيع للحجز #${escapeHtml(booking.id)}</span>
                    <button type="button" onclick="document.getElementById('layawayActionModal').remove()" style="background:rgba(255,255,255,0.2);color:#fff;border:none;border-radius:7px;padding:4px 9px;font-weight:900;cursor:pointer;">✕</button>
                </div>
                <div style="padding:16px 18px; font-size:0.86rem;">
                    <div style="margin-bottom:8px;"><b>👤 العميل:</b> ${escapeHtml(booking.customerName)} ${booking.customerPhone ? '(' + escapeHtml(booking.customerPhone) + ')' : ''}</div>
                    ${isFutureBooking(booking) ? `<div style="margin-bottom:8px; background:#f5f3ff; border:1px solid #ddd6fe; border-radius:8px; padding:7px 10px; color:#5b21b6; font-weight:800;">🔮 حجز مستقبلي — عند الاستكمال هيتخصم نفس المقاس واللون من المخزون. لو القطعة لسه ما دخلتش شراء أو رصيدها مش كفاية، الاستكمال هيتم وهيتسجل خصم معلق يتخصم تلقائياً أول ما الرصيد يزيد، من غير خصم من مقاس تاني.</div>` : ''}
                    <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:10px 12px; margin-bottom:12px; line-height:1.8;">
                        <div>💰 إجمالي الفاتورة: <strong>${booking.totalAmount.toFixed(2)} ج.م</strong></div>
                        <div style="color:#0f766e;">🔖 الدفعة/العربون المسدد سابقاً (${escapeHtml(booking.createdDateISO)}): <strong>-${booking.depositPaid.toFixed(2)} ج.م</strong></div>
                        ${excessAmt > 0
                            ? `<div style="color:#059669; font-size:1rem; border-top:1px dashed #cbd5e1; margin-top:6px; padding-top:6px;">✅ مغطى بالكامل — المطلوب اليوم: <strong>0.00 ج.م</strong></div>
                               <div style="color:#0284c7; font-size:0.84rem; font-weight:800;">💎 يتبقى للعميل رصيد دائن في قسم الحسابات: <strong>+${excessAmt.toFixed(2)} ج.م</strong></div>`
                            : `<div style="color:#059669; font-size:1.05rem; border-top:1px dashed #cbd5e1; margin-top:6px; padding-top:6px;">💵 المطلوب تحصيله اليوم: <strong>${remainingAmt.toFixed(2)} ج.م</strong></div>`}
                    </div>
                    ${remainingAmt > 0 ? `
                    <div>
                        <label style="display:block; font-size:0.8rem; font-weight:800; color:#334155; margin-bottom:4px;">💳 طريقة سداد المتبقي اليوم</label>
                        <select id="layCompleteMethod" style="width:100%; padding:9px; border:1.5px solid #cbd5e1; border-radius:9px; font-weight:700; background:#fff;">
                            ${getPaymentMethodOptionsHtml(booking.depositMethod || 'كاش (نقدي)')}
                        </select>
                    </div>` : `<input type="hidden" id="layCompleteMethod" value="مسدد من رصيد العربون (حساب)">`}
                    <div style="font-size:0.76rem; color:#475569; margin-top:10px; background:#ecfdf5; border:1px solid #a7f3d0; border-radius:8px; padding:8px;">
                        📌 سيدخل <b>${remainingAmt.toFixed(2)} ج.م فقط</b> في خزينة وتقرير حركة اليوم (${getTodayISO()}) دون تكرار العربون السابق، ويُسوّى رصيد العميل تلقائياً في <b>قسم الحسابات</b>.
                    </div>
                    <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:14px;">
                        <button type="button" onclick="document.getElementById('layawayActionModal').remove()" style="background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;border-radius:9px;padding:8px 14px;font-weight:800;cursor:pointer;">إلغاء</button>
                        <button type="button" onclick="window.BayanLayaway.confirmCompleteBooking('${escapeHtml(booking.id)}')" style="background:#059669;color:#fff;border:none;border-radius:9px;padding:8px 18px;font-weight:900;cursor:pointer;">✅ تأكيد الاستلام وإصدار الفاتورة</button>
                    </div>
                </div>
            </div>
        </div>`;

        document.body.insertAdjacentHTML('beforeend', modalHtml);
    }

    async function confirmCompleteBooking(bookingId) {
        if (_isSubmitting) return;
        _isSubmitting = true;
        try {
        const list = await hydrateFromDb();
        const booking = list.find(b => b.id === bookingId);
        if (!booking || booking.status !== 'active') return;

        // الحجز المستقبلي ضد النسيان: الخصم عند الاستكمال من نفس المقاس
        // واللون على قد المتاح، والباقي خصم معلق يتخصم تلقائياً أول ما
        // الرصيد يزيد (شراء/تظبيط كارت صنف/تسوية). _isSubmitting + حالة
        // completed بيمنعوا الخصم مرتين لو الاستكمال اتداس مرتين.
        let futureStockCheck = null;
        if (isFutureBooking(booking)) {
            futureStockCheck = planFutureCompletionStock(booking);
            if (!futureStockCheck.ok) {
                if (typeof showToast === 'function') showToast(futureStockCheck.message, 'warning');
                return null;
            }
        }

        const remainingAmt = Math.max(0, parseFloat(booking.remainingAmount) || 0);
        const remainingMethod = remainingAmt > 0
            ? String(document.getElementById('layCompleteMethod')?.value || 'كاش (نقدي)').trim()
            : 'مسدد من رصيد العربون (حساب)';
        const now = new Date();
        const todayISO = getTodayISO();
        const nowTime = now.toTimeString().slice(0, 5);
        const nowFull = now.toLocaleString('ar-EG');
        const cashier = getCurrentUserName();
        const invId = getNextSystemSeq('بيع', 1);

        // تسجيل فاتورة البيع الرسمية بتاريخ يوم الاستكمال وبقيمة paidAmount = المتبقي فقط مع حساب الربح الدقيق!
        const saleRows = (booking.items || []).map((it, idx) => {
            const itQty = parseFloat(it.qty) || 1;
            const itPrice = parseFloat(it.price) || 0;
            const itCost = parseFloat(it.cost) || 0;
            const itTotal = parseFloat(it.total) || (itQty * itPrice);
            const itProfit = Math.round(((itPrice - itCost) * itQty) * 100) / 100;
            return {
                id: 'LAY_SALE_' + Date.now() + '_' + idx,
                invoiceId: invId,
                isInvoiceHead: idx === 0,
                date: nowFull,
                dateISO: todayISO,
                time: nowTime,
                timeISO: nowTime,
                type: 'بيع 🛍️',
                productId: it.productId || it.id || null,
                product: it.name,
                barcode: it.barcode || '',
                variantBarcode: it.variantBarcode || '',
                code: it.barcode || '',
                size: it.size || '',
                color: it.color || '',
                selectedSize: it.size || '',
                selectedColor: it.color || '',
                qty: itQty,
                unit: it.unit || 'قطعة',
                unitFactor: parseFloat(it.unitFactor) || 1,
                price: itPrice,
                priceType: it.priceType || null,
                cost: itCost,
                total: itTotal,
                profit: itProfit,
                paidAmount: idx === 0 ? remainingAmt : 0,
                remaining: 0,
                depositAlreadyPaid: idx === 0 ? booking.depositPaid : 0,
                isLayawayCompletion: true,
                bookingType: isFutureBooking(booking) ? 'future' : 'stock',
                isFutureBooking: isFutureBooking(booking),
                // علامة الخصم: للعادي اتخصم عند الحجز، وللمستقبلي المتاح
                // اتخصم عند الاستكمال والباقي معلق. تعديل/حذف الفاتورة أو
                // مرتجع البيع بيرجّع رصيداً، وأي زيادة بتسوّي المعلق مرة
                // واحدة بمنطق محرك المخزون، فمفيش تكرار.
                stockDeducted: !isFutureBooking(booking) || !(futureStockCheck && futureStockCheck.pendingQty > 0),
                stockDeductedAtCompletion: isFutureBooking(booking) && !(futureStockCheck && futureStockCheck.pendingQty > 0),
                pendingStockDeductionQty: isFutureBooking(booking) && futureStockCheck ? futureStockCheck.pendingQty : 0,
                bookingId: booking.id,
                method: remainingMethod,
                partner: booking.customerName,
                accountId: booking.accountId || null,
                phone: booking.customerPhone || '',
                warehouse: booking.warehouse || getCurrentWarehouse(),
                treasury: booking.treasury || getCurrentTreasury(),
                user: cashier,
                notes: `استكمال حجز #${booking.id} (عربون سابق: ${booking.depositPaid.toFixed(2)} ج.م بتاريخ ${booking.createdDateISO} | مسدد اليوم: ${remainingAmt.toFixed(2)} ج.م)`
            };
        });

        const affectedProducts = futureStockCheck
            ? await deductFutureCompletionStock(futureStockCheck.plans, futureStockCheck.warehouseName)
            : [];
        await saveTransactionsToStorage(saleRows, affectedProducts);

        booking.status = 'completed';
        booking.completedAt = nowFull;
        booking.completedDateISO = todayISO;
        booking.completedInvoiceId = invId;
        booking.remainingMethod = remainingMethod;
        booking.completedBy = cashier;
        if (isFutureBooking(booking) && futureStockCheck) {
            booking.pendingStockDeductions = futureStockCheck.plans
                .filter(plan => plan.pendingQty > 0)
                .map((plan, idx) => ({
                    id: 'PEND_' + booking.id + '_' + idx,
                    productId: plan.product.id,
                    variantBarcode: plan.variant
                        ? String(plan.variant.barcode || plan.variant.code || '')
                        : String(plan.item.variantBarcode || ''),
                    size: plan.item.size || plan.item.selectedSize || '',
                    color: plan.item.color || plan.item.selectedColor || '',
                    warehouse: futureStockCheck.warehouseName,
                    qty: plan.pendingQty,
                    qtyRemaining: plan.pendingQty,
                    qtySettled: 0,
                    status: 'pending',
                    createdAt: nowFull,
                    bookingId: booking.id,
                    invoiceId: invId
                }));
            booking.pendingStockDeductionQty = futureStockCheck.pendingQty;
            booking.stockDeductedAtCompletion = futureStockCheck.pendingQty <= 0;
            booking.stockDeductedAt = nowFull;
        }
        await persistBookings();

        document.getElementById('layawayActionModal')?.remove();
        refreshAllRelatedViews(booking.customerName);
        renderModal();

        if (typeof showToast === 'function') {
            showToast(`🎉 تم استكمال الحجز #${booking.id} وإصدار الفاتورة #${invId} بنجاح!`, 'success');
            if (futureStockCheck && futureStockCheck.pendingQty > 0) {
                showToast(`⏳ تنبيه: فيه ${futureStockCheck.pendingQty} قطعة محجوزة مستنية دخول شراء — هتتخصم تلقائياً من نفس المقاس واللون أول ما الرصيد يزيد، من غير خصم من مقاس تاني.`, 'warning');
            }
        }
        printBookingReceipt(booking, 'completed');
        } finally {
            _isSubmitting = false;
        }
    }

    // =========================================================================
    // 3️⃣ إلغاء الحجز وفك المخزون (مع خيار رد العربون من خزينة يوم الإلغاء)
    // =========================================================================
    function openCancelModal(bookingId) {
        if (!canCancelLayaway()) {
            if (typeof showToast === 'function') showToast('🔒 إلغاء الحجز ورد العربون يتطلب صلاحية المدير أو صلاحية الصرف/المرتجعات', 'warning');
            return;
        }
        const booking = loadSync().find(b => b.id === bookingId);
        if (!booking || booking.status !== 'active') return;

        const old = document.getElementById('layawayActionModal');
        if (old) old.remove();

        const modalHtml = `
        <div id="layawayActionModal" class="modal" style="display:flex; position:fixed; inset:0; background:rgba(15,23,42,0.72); z-index:99996; align-items:center; justify-content:center; padding:16px;">
            <div style="background:#fff; width:min(450px, 95vw); border-radius:18px; overflow:hidden; box-shadow:0 20px 50px rgba(0,0,0,0.35); direction:rtl;">
                <div style="background:linear-gradient(135deg, #dc2626, #ef4444); color:#fff; padding:14px 18px; font-weight:900; display:flex; justify-content:space-between; align-items:center;">
                    <span>❌ إلغاء ${isFutureBooking(booking) ? 'الحجز المستقبلي' : 'الحجز وفك القطع'} #${escapeHtml(booking.id)}</span>
                    <button type="button" onclick="document.getElementById('layawayActionModal').remove()" style="background:rgba(255,255,255,0.2);color:#fff;border:none;border-radius:7px;padding:4px 9px;font-weight:900;cursor:pointer;">✕</button>
                </div>
                <div style="padding:16px 18px; font-size:0.85rem;">
                    <div style="margin-bottom:10px;">${isFutureBooking(booking)
                        ? '🔮 ده حجز مستقبلي لسه ما اتخصمش مخزونه (الخصم كان هيبقى عند الاستكمال)، فالإلغاء <b>مش هيرجع أي مخزون</b>.'
                        : `سيتم فك الحجز وإعادة كافة القطع تلقائياً إلى رصيد <b>${escapeHtml(booking.warehouse)}</b>.`}</div>
                    ${booking.depositPaid > 0 ? `
                    <label style="display:flex; align-items:center; gap:8px; background:#fef2f2; border:1px solid #fecaca; border-radius:10px; padding:10px 12px; cursor:pointer; font-weight:800; color:#991b1b;">
                        <input type="checkbox" id="layRefundDepositChk" checked>
                        <span>رد مبلغ العربون (${booking.depositPaid.toFixed(2)} ج.م) للعميل من خزينة اليوم</span>
                    </label>
                    <div style="margin-top:10px;">
                        <label style="display:block; font-size:0.78rem; font-weight:800; color:#334155; margin-bottom:4px;">💳 طريقة رد العربون (في حال الرد)</label>
                        <select id="layRefundMethod" style="width:100%; padding:8px; border:1.5px solid #cbd5e1; border-radius:9px; font-weight:700; background:#fff;">
                            ${getPaymentMethodOptionsHtml(booking.depositMethod || 'كاش (نقدي)')}
                        </select>
                    </div>` : `<div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:10px 12px; font-weight:800; color:#475569;">ما فيش عربون مدفوع، فما فيش حاجة تترد.</div>`}
                    <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:14px;">
                        <button type="button" onclick="document.getElementById('layawayActionModal').remove()" style="background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;border-radius:9px;padding:8px 14px;font-weight:800;cursor:pointer;">تراجع</button>
                        <button type="button" onclick="window.BayanLayaway.confirmCancelBooking('${escapeHtml(booking.id)}')" style="background:#dc2626;color:#fff;border:none;border-radius:9px;padding:8px 18px;font-weight:900;cursor:pointer;">❌ تأكيد الإلغاء${isFutureBooking(booking) ? '' : ' وفك المخزون'}</button>
                    </div>
                </div>
            </div>
        </div>`;

        document.body.insertAdjacentHTML('beforeend', modalHtml);
    }

    async function confirmCancelBooking(bookingId) {
        if (_isSubmitting) return;
        if (!canCancelLayaway()) {
            if (typeof showToast === 'function') showToast('🔒 غير مصرح لك بإلغاء الحجز أو رد العربون', 'warning');
            return;
        }
        _isSubmitting = true;
        try {
        const list = await hydrateFromDb();
        const booking = list.find(b => b.id === bookingId);
        if (!booking || booking.status !== 'active') return;

        const doRefund = !!document.getElementById('layRefundDepositChk')?.checked;
        const refundMethod = String(document.getElementById('layRefundMethod')?.value || 'كاش (نقدي)').trim();
        const now = new Date();
        const todayISO = getTodayISO();
        const nowTime = now.toTimeString().slice(0, 5);
        const nowFull = now.toLocaleString('ar-EG');
        const cashier = getCurrentUserName();

        // 1. إعادة القطع المحجوزة لرصيد المخزن
        const affectedProducts = await adjustStockForBookingItems(booking.items, +1, booking.warehouse);

        // 2. تسوية العربون مالياً ومحاسبياً (رد من الخزينة أو مصادرة/تسوية لإغلاق رصيد العميل على 0.00)
        if (doRefund && booking.depositPaid > 0) {
            const refundVoucherNo = getNextSystemSeq('صرف', 1);
            const refundTx = {
                id: 'LAY_REF_' + Date.now(),
                invoiceId: refundVoucherNo,
                isInvoiceHead: true,
                date: nowFull,
                dateISO: todayISO,
                time: nowTime,
                timeISO: nowTime,
                type: 'سند صرف - رد عربون حجز 🔖',
                voucherCategory: 'رد عربون حجز',
                category: 'رد عربون حجز',
                product: `رد عربون إلغاء حجز #${booking.id}`,
                partner: booking.customerName,
                accountId: booking.accountId || null,
                qty: 1,
                price: booking.depositPaid,
                total: booking.depositPaid,
                paidAmount: booking.depositPaid,
                method: refundMethod,
                treasury: booking.treasury || getCurrentTreasury(),
                warehouse: booking.warehouse || getCurrentWarehouse(),
                user: cashier,
                notes: `رد عربون إلغاء حجز #${booking.id} للعميل ${booking.customerName}`,
                bookingId: booking.id
            };
            await saveTransactionsToStorage([refundTx], affectedProducts);
        } else if (!doRefund && booking.depositPaid > 0) {
            // قيد تسوية/مصادرة عربون غير مسترد: يقفل رصيد العميل الدائن على 0.00 دون المساس بنقدية درج اليوم
            const forfeitSeq = getNextSystemSeq('بيع', 1);
            const forfeitTx = {
                id: 'LAY_FORFEIT_' + Date.now(),
                invoiceId: forfeitSeq,
                isInvoiceHead: true,
                date: nowFull,
                dateISO: todayISO,
                time: nowTime,
                timeISO: nowTime,
                type: 'بيع - تسوية عربون غير مسترد 🔖',
                product: `تسوية مصادرة عربون إلغاء حجز #${booking.id}`,
                partner: booking.customerName,
                accountId: booking.accountId || null,
                qty: 1,
                price: booking.depositPaid,
                cost: 0,
                total: booking.depositPaid,
                profit: booking.depositPaid,
                paidAmount: 0,
                remaining: booking.depositPaid,
                isLayawayForfeit: true,
                method: 'تسوية حساب (حساب)',
                treasury: booking.treasury || getCurrentTreasury(),
                warehouse: booking.warehouse || getCurrentWarehouse(),
                user: cashier,
                notes: `تسوية مصادرة عربون غير مسترد لإلغاء حجز #${booking.id} (إقفال رصيد العميل بدون صرف نقدي)`,
                bookingId: booking.id
            };
            await saveTransactionsToStorage([forfeitTx], affectedProducts);
        }

        booking.status = 'cancelled';
        booking.cancelledAt = nowFull;
        booking.cancelledDateISO = todayISO;
        booking.depositRefunded = doRefund;
        booking.cancelledBy = cashier;
        await persistBookings();

        document.getElementById('layawayActionModal')?.remove();
        refreshAllRelatedViews(booking.customerName);
        renderModal();

        if (typeof showToast === 'function') {
            showToast(isFutureBooking(booking)
                ? `✅ تم إلغاء الحجز المستقبلي #${booking.id} من غير ما يلمس المخزون${doRefund && booking.depositPaid > 0 ? ' ورد العربون من خزينة اليوم' : ''}.`
                : `✅ تم إلغاء الحجز #${booking.id} وإعادة القطع للمخزون${doRefund ? ' ورد العربون من خزينة اليوم' : ' وتسوية رصيد العميل'}.`, 'info');
        }
        } finally {
            _isSubmitting = false;
        }
    }

    // =========================================================================
    // 🖨️ طباعة إيصال الحجز والعربون / الاستكمال (متوافق 100% مع الطابعات الحرارية 80mm / 57mm بدون تآكل)
    // =========================================================================
    async function printBookingReceipt(booking, mode) {
        if (!booking) return;

        let savedPosSettings = {};
        let savedTplChoice = {};
        try {
            const rawPos = (typeof getStore === 'function' ? getStore('pos_settings') : localStorage.getItem('pos_settings')) || '{}';
            savedPosSettings = JSON.parse(rawPos);
        } catch (_) { }
        try {
            const rawTpl = (typeof getStore === 'function' ? getStore('bayan_print_template_choice') : localStorage.getItem('bayan_print_template_choice')) || '{}';
            savedTplChoice = JSON.parse(rawTpl);
        } catch (_) { }

        const domShopName = document.getElementById('shopName') ? document.getElementById('shopName').value.trim() : '';
        const rawShopName = String(savedPosSettings.name || domShopName || (window.appSettings && window.appSettings.shopName) || '').trim();
        const showCustomShopHeader = !!rawShopName && !/^(بَيَان|بيان)\s*POS$/i.test(rawShopName);

        const shopAddress = String(savedPosSettings.address || (document.getElementById('shopAddress') ? document.getElementById('shopAddress').value.trim() : '') || '').trim();
        const phonesList = [];
        const addPhone = (v) => { const c = String(v || '').trim(); if (c && !phonesList.includes(c)) phonesList.push(c); };
        if (Array.isArray(savedPosSettings.phones)) savedPosSettings.phones.forEach(addPhone);
        if (phonesList.length === 0) {
            ['shopPhone1', 'shopPhone2', 'shopPhone3', 'shopPhone4'].forEach(id => {
                const el = document.getElementById(id);
                if (el) addPhone(el.value);
            });
        }
        const shopPhone = phonesList.join(' | ');

        const tplChoice = String(savedTplChoice.template || '80mm Standard');
        const is57 = tplChoice.includes('57mm') || tplChoice.includes('58mm');
        const pageWidth = is57 ? '57mm' : '80mm';
        const safeInnerWidth = is57 ? '51mm' : '70mm';
        const baseFont = is57 ? '11.5px' : '13px';
        const tableFont = is57 ? '11px' : '12.5px';

        const futureBooking = isFutureBooking(booking);
        const title = mode === 'completed'
            ? (futureBooking ? 'فاتورة استكمال حجز مستقبلي' : 'فاتورة استكمال حجز')
            : (futureBooking ? 'إيصال حجز مستقبلي وعربون' : 'إيصال حجز بضاعة وعربون');
        const rowsHtml = (booking.items || []).map(it => {
            const vTxt = [it.size, it.color].filter(Boolean).join('/');
            return `
            <tr>
                <td style="text-align:right; padding:4px 2px; border-bottom:1px dotted #666; word-break:break-word; overflow-wrap:break-word; line-height:1.35;">${escapeHtml(it.name)}${vTxt ? ' (' + escapeHtml(vTxt) + ')' : ''}</td>
                <td style="text-align:center; padding:4px 2px; border-bottom:1px dotted #666; white-space:nowrap;">${it.qty}</td>
                <td style="text-align:left; padding:4px 2px; border-bottom:1px dotted #666; direction:ltr; white-space:nowrap;">${(it.total || 0).toFixed(2)}</td>
            </tr>`;
        }).join('');

        const excessCredit = Math.max(0, (parseFloat(booking.depositPaid) || 0) - (parseFloat(booking.totalAmount) || 0));

        const receiptHtml = `
        <div class="receipt-container" id="thermalReceipt" style="width:100%; max-width:${safeInnerWidth}; margin:0 auto; padding:2mm 4mm 2mm 3mm; font-family:'Tahoma','Arial','Segoe UI',sans-serif; direction:rtl; color:#000000; font-size:${baseFont}; font-weight:900; line-height:1.4; box-sizing:border-box;">
            <div style="text-align:center; padding-bottom:5px;">
                ${showCustomShopHeader ? `<div style="font-size:${is57 ? '17px' : '21px'}; font-weight:900; line-height:1.25; margin-bottom:3px;">${escapeHtml(rawShopName)}</div>` : ''}
                ${(showCustomShopHeader && shopAddress) ? `<div style="font-size:11.5px; font-weight:900;">${escapeHtml(shopAddress)}</div>` : ''}
                ${(showCustomShopHeader && shopPhone) ? `<div style="font-size:11.5px; font-weight:900;">📞 ${escapeHtml(shopPhone)}</div>` : ''}
                <div style="font-size:${is57 ? '13.5px' : '15.5px'}; font-weight:900; border:2px solid #000000; display:inline-block; padding:3px 12px; margin-top:3px; border-radius:4px;">🔖 ${title}</div>
                <div style="font-size:${is57 ? '12px' : '13px'}; font-weight:900; margin-top:4px;">رقم الحجز: #${escapeHtml(booking.id)}${futureBooking ? (mode === 'completed' ? ((parseFloat(booking.pendingStockDeductionQty) || 0) > 0 ? ' — 🔮 حجز مستقبلي (قطعة مستنية دخول شراء وهتتخصم تلقائياً)' : ' — 🔮 حجز مستقبلي (اتخصم من المخزون عند الاستكمال)') : ' — 🔮 حجز مستقبلي (الخصم عند الاستكمال)') : ''}</div>
            </div>

            <div style="border-top:2px dashed #000000; margin:5px 0;"></div>

            <div style="font-size:${is57 ? '11.5px' : '12.5px'}; font-weight:900; line-height:1.5; word-break:break-word;">
                <div>العميل: <b>${escapeHtml(booking.customerName)}</b>${booking.customerPhone ? ' | ' + escapeHtml(booking.customerPhone) : ''}</div>
                <div>التاريخ: ${escapeHtml(booking.createdAt)}</div>
                ${mode !== 'completed'
                    ? `<div>تاريخ انتهاء الحجز: <b>${escapeHtml(booking.expiresDateISO)}</b></div>`
                    : `<div>تاريخ الاستكمال: <b>${escapeHtml(booking.completedAt || '')}</b></div>`}
            </div>

            <div style="border-top:2px dashed #000000; margin:5px 0;"></div>

            <table style="width:100%; border-collapse:collapse; table-layout:fixed; font-size:${tableFont}; font-weight:900; color:#000000; box-sizing:border-box;">
                <colgroup>
                    <col style="width:54%;">
                    <col style="width:16%;">
                    <col style="width:30%;">
                </colgroup>
                <thead>
                    <tr style="border-bottom:2px solid #000000;">
                        <th style="text-align:right; padding:4px 2px; font-weight:900;">الصنف</th>
                        <th style="text-align:center; padding:4px 2px; font-weight:900;">الكمية</th>
                        <th style="text-align:left; padding:4px 2px; font-weight:900;">الإجمالي</th>
                    </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
            </table>

            <div style="border-top:2px dashed #000000; margin:6px 0;"></div>

            <div style="font-size:${is57 ? '12px' : '13.5px'}; font-weight:900; line-height:1.6;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                    <span>إجمالي البضاعة:</span>
                    <span style="white-space:nowrap;">${booking.totalAmount.toFixed(2)} ج.م</span>
                </div>
                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                    <span>العربون المدفوع:</span>
                    <span style="white-space:nowrap;">${booking.depositPaid.toFixed(2)} ج.م</span>
                </div>
                ${mode === 'completed'
                    ? `<div style="display:flex; justify-content:space-between; align-items:center; gap:6px;"><span>المسدد عند الاستلام:</span><span style="white-space:nowrap;">${booking.remainingAmount.toFixed(2)} ج.م</span></div>
                       <div style="text-align:center; font-weight:900; margin-top:4px; font-size:${is57 ? '12.5px' : '14px'};">✅ خالص بالكامل</div>`
                    : (excessCredit > 0
                        ? `<div style="display:flex; justify-content:space-between; align-items:center; gap:6px;"><span>المتبقي عند الاستلام:</span><span style="white-space:nowrap;">0.00 ج.م</span></div>
                           <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;"><span>رصيد دائن للعميل:</span><span style="white-space:nowrap;">+${excessCredit.toFixed(2)} ج.م</span></div>`
                        : `<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; font-size:${is57 ? '12.5px' : '14px'};"><span>المتبقي عند الاستلام:</span><span style="white-space:nowrap;">${booking.remainingAmount.toFixed(2)} ج.م</span></div>`)}
            </div>

            <div style="border-top:2px dashed #000000; margin:6px 0;"></div>

            <div style="text-align:center; font-weight:900; line-height:1.55;">
                <div style="font-size:${is57 ? '10.5px' : '11.5px'};">شكراً لتعاملكم معنا — يرجى إحضار الإيصال عند الاستلام</div>
                <div style="font-size:${is57 ? '12px' : '13px'}; margin-top:4px; letter-spacing:0.4px;">بَيَان POS</div>
            </div>
            <div style="height:10mm; width:100%; clear:both;"></div>
        </div>`;

        const buildDocHtml = (includeButtons) => `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<title>${title}</title>
<style>
    @page { size: ${pageWidth} auto; margin: 0mm !important; }
    *, *::before, *::after {
        box-sizing: border-box !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
    }
    html, body {
        margin: 0 !important;
        padding: 0 !important;
        width: ${pageWidth} !important;
        max-width: ${pageWidth} !important;
        background: #ffffff !important;
        color: #000000 !important;
        font-family: 'Tahoma', 'Arial', 'Segoe UI', sans-serif !important;
        font-weight: 900 !important;
    }
    @media print {
        .no-print { display: none !important; }
        html, body { width: ${pageWidth} !important; margin: 0 !important; padding: 0 !important; }
    }
</style>
</head>
<body>
${includeButtons ? `
<div class="no-print" style="text-align:center; padding:8px; background:#f8fafc; border-bottom:1.5px solid #cbd5e1;">
    <button onclick="window.print()" style="background:#0f766e; color:#fff; border:none; border-radius:7px; padding:7px 16px; font-weight:900; font-size:13px; cursor:pointer;">🖨️ طباعة الآن</button>
    <button onclick="window.close()" style="background:#ef4444; color:#fff; border:none; border-radius:7px; padding:7px 14px; font-weight:900; font-size:13px; cursor:pointer; margin-right:6px;">✕ إغلاق</button>
</div>` : ''}
${receiptHtml}
${includeButtons ? `<script>window.onload=function(){setTimeout(function(){window.focus();window.print();},250);};<\/script>` : ''}
</body>
</html>`;

        // ⚡ محاولة الطباعة الصامتة المباشرة على طابعة الكاشير الحرارية في بيئة Electron أولاً (بلا قص أو حواف متآكلة)
        if (typeof window !== 'undefined' && window.require) {
            try {
                const electron = window.require('electron');
                if (electron && electron.ipcRenderer) {
                    const targetPrinter = (typeof getStore === 'function' ? getStore('bayan_receipt_printer') : '') || '';
                    const excludedBarcodePrinter = (typeof getStore === 'function' ? (getStore('bayan_barcode_printer') || getStore('barcode_printer_name') || '') : '') || '';
                    const silentRes = await electron.ipcRenderer.invoke('print-receipt-silent', {
                        html: buildDocHtml(false),
                        printerName: targetPrinter,
                        excludedBarcodePrinter: excludedBarcodePrinter,
                        pageWidth: pageWidth
                    }).catch(err => ({ success: false, error: err && err.message }));

                    if (silentRes && silentRes.success) {
                        if (typeof showToast === 'function') showToast('🖨️ جاري طباعة إيصال الحجز من الطابعة مباشرة...', 'info');
                        return true;
                    }
                }
            } catch (_) { }
        }

        // البديل للمعاينة والطباعة في المتصفح أو عند عدم توفر طابعة صامتة
        const w = window.open('', '_blank', 'width=380,height=640');
        if (w) {
            w.document.write(buildDocHtml(true));
            w.document.close();
        }
        return true;
    }

    // =========================================================================
    // 📋 لوحة إدارة الحجوزات والعربون (Modal)
    // =========================================================================
    function ensureManagerModal() {
        if (document.getElementById('layawayManagerModal')) return;

        const html = `
        <div id="layawayManagerModal" class="modal" style="display:none; position:fixed; inset:0; background:rgba(15,23,42,0.72); backdrop-filter:blur(4px); z-index:99990; align-items:center; justify-content:center; padding:16px;">
            <div style="background:#fff; width:min(1120px, 96vw); max-height:92vh; border-radius:20px; overflow:hidden; display:flex; flex-direction:column; box-shadow:0 25px 60px rgba(0,0,0,0.35); border:1.5px solid #cbd5e1; direction:rtl;">
                <div style="background:linear-gradient(135deg, #134e4a 0%, #0f766e 60%, #0d9488 100%); color:#fff; padding:16px 22px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
                    <div style="display:flex; align-items:center; gap:12px;">
                        <div style="width:44px; height:44px; border-radius:14px; background:rgba(255,255,255,0.18); display:flex; align-items:center; justify-content:center; font-size:1.5rem;">🔖</div>
                        <div>
                            <div style="font-size:1.15rem; font-weight:900;">إدارة الحجوزات والعربون المقدم</div>
                            <div style="font-size:0.78rem; color:#ccfbf1;">متابعة القطع المحجوزة، استكمال البيع، أو فك الحجز وإعادة المخزون</div>
                        </div>
                    </div>
                    <button type="button" onclick="window.BayanLayaway.closeModal()" style="background:rgba(255,255,255,0.16); color:#fff; border:1px solid rgba(255,255,255,0.3); border-radius:10px; padding:8px 14px; font-weight:900; cursor:pointer;">✕ إغلاق</button>
                </div>

                <div style="background:#f8fafc; padding:12px 20px; border-bottom:1px solid #e2e8f0; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                        <button type="button" id="layTabActive" onclick="window.BayanLayaway.switchTab('active')" style="padding:7px 14px; border-radius:10px; border:1.5px solid #0f766e; background:#0f766e; color:#fff; font-weight:800; font-size:0.82rem; cursor:pointer;">🟢 النشطة</button>
                        <button type="button" id="layTabExpired" onclick="window.BayanLayaway.switchTab('expired')" style="padding:7px 14px; border-radius:10px; border:1.5px solid #cbd5e1; background:#fff; color:#334155; font-weight:800; font-size:0.82rem; cursor:pointer;">⏰ منتهية الموعد</button>
                        <button type="button" id="layTabCompleted" onclick="window.BayanLayaway.switchTab('completed')" style="padding:7px 14px; border-radius:10px; border:1.5px solid #cbd5e1; background:#fff; color:#334155; font-weight:800; font-size:0.82rem; cursor:pointer;">✅ المكتملة</button>
                        <button type="button" id="layTabCancelled" onclick="window.BayanLayaway.switchTab('cancelled')" style="padding:7px 14px; border-radius:10px; border:1.5px solid #cbd5e1; background:#fff; color:#334155; font-weight:800; font-size:0.82rem; cursor:pointer;">❌ الملغاة</button>
                    </div>
                    <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                        <span id="layFutureBtnWrap"></span>
                        <input type="text" id="laySearchInput" oninput="window.BayanLayaway.renderModal()" placeholder="بحث باسم العميل أو الموبايل أو رقم الحجز..." style="padding:7px 12px; border-radius:9px; border:1px solid #cbd5e1; font-size:0.82rem; width:250px;">
                    </div>
                </div>

                <div id="layKpiStrip" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:10px; padding:12px 20px; background:#fff; border-bottom:1px solid #e2e8f0;"></div>
                <div id="layListContent" style="padding:16px 20px; overflow-y:auto; flex:1; background:#f8fafc;"></div>
            </div>
        </div>`;

        document.body.insertAdjacentHTML('beforeend', html);
    }

    function switchTab(tab) {
        _activeTab = tab || 'active';
        const map = { active: 'layTabActive', expired: 'layTabExpired', completed: 'layTabCompleted', cancelled: 'layTabCancelled' };
        Object.entries(map).forEach(([k, id]) => {
            const btn = document.getElementById(id);
            if (!btn) return;
            const on = (k === _activeTab);
            btn.style.background = on ? '#0f766e' : '#fff';
            btn.style.color = on ? '#fff' : '#334155';
            btn.style.borderColor = on ? '#0f766e' : '#cbd5e1';
        });
        renderModal();
    }

    function renderModal() {
        // زر الحجز المستقبلي للمدير بس، وبيتحدث مع كل عرض عشان تبديل المستخدم
        // في نفس الجلسة ما يسيبش الزر ظاهر للكاشير ولا مخفي عن المدير.
        const futureWrap = document.getElementById('layFutureBtnWrap');
        if (futureWrap) {
            futureWrap.innerHTML = isLayawayManager()
                ? '<button type="button" onclick="window.BayanLayaway.openCreateFutureBookingModal()" style="padding:7px 14px; border-radius:10px; border:1.5px solid #7c3aed; background:#7c3aed; color:#fff; font-weight:900; font-size:0.82rem; cursor:pointer;">🔮 حجز مستقبلي (للمدير)</button>'
                : '';
        }
        const list = loadSync();
        const today = getTodayISO();
        const q = String(document.getElementById('laySearchInput')?.value || '').trim().toLowerCase();

        const activeList = list.filter(b => b.status === 'active');
        const expiredList = activeList.filter(b => b.expiresDateISO && b.expiresDateISO < today);
        const completedList = list.filter(b => b.status === 'completed');

        const activeDepositSum = activeList.reduce((s, b) => s + (parseFloat(b.depositPaid) || 0), 0);
        const activeRemSum = activeList.reduce((s, b) => s + (parseFloat(b.remainingAmount) || 0), 0);

        const kpi = document.getElementById('layKpiStrip');
        if (kpi) {
            kpi.innerHTML = `
                <div style="background:#f0fdfa; border:1px solid #99f6e4; border-radius:12px; padding:10px 14px;">
                    <div style="font-size:0.75rem; color:#115e59; font-weight:800;">🟢 حجوزات نشطة</div>
                    <div style="font-size:1.25rem; font-weight:900; color:#0f766e;">${activeList.length} حجز</div>
                </div>
                <div style="background:#ecfdf5; border:1px solid #a7f3d0; border-radius:12px; padding:10px 14px;">
                    <div style="font-size:0.75rem; color:#065f46; font-weight:800;">💵 إجمالي العربون المقبوض (النشط)</div>
                    <div style="font-size:1.2rem; font-weight:900; color:#059669;">${activeDepositSum.toFixed(2)} ج.م</div>
                </div>
                <div style="background:#fffbeb; border:1px solid #fde68a; border-radius:12px; padding:10px 14px;">
                    <div style="font-size:0.75rem; color:#92400e; font-weight:800;">⏳ متبقي للتحصيل عند الاستلام</div>
                    <div style="font-size:1.2rem; font-weight:900; color:#d97706;">${activeRemSum.toFixed(2)} ج.م</div>
                </div>
                <div style="background:${expiredList.length > 0 ? '#fef2f2' : '#f8fafc'}; border:1px solid ${expiredList.length > 0 ? '#fecaca' : '#e2e8f0'}; border-radius:12px; padding:10px 14px;">
                    <div style="font-size:0.75rem; color:${expiredList.length > 0 ? '#991b1b' : '#475569'}; font-weight:800;">⏰ منتهية الموعد / مكتملة</div>
                    <div style="font-size:1.15rem; font-weight:900; color:${expiredList.length > 0 ? '#dc2626' : '#0f172a'};">${expiredList.length} منتهي <span style="font-size:0.8rem; color:#059669;">(${completedList.length} مكتمل)</span></div>
                </div>
            `;
        }

        let filtered = list.filter(b => {
            if (_activeTab === 'active') return b.status === 'active';
            if (_activeTab === 'expired') return b.status === 'active' && b.expiresDateISO && b.expiresDateISO < today;
            if (_activeTab === 'completed') return b.status === 'completed';
            if (_activeTab === 'cancelled') return b.status === 'cancelled';
            return true;
        });

        if (q) {
            filtered = filtered.filter(b => {
                const hay = `${b.id} ${b.customerName} ${b.customerPhone} ${isFutureBooking(b) ? 'مستقبلي future غير موجود' : 'مخزون stock'} ${(b.items || []).map(i => `${i.name} ${i.size || ''} ${i.color || ''}`).join(' ')}`.toLowerCase();
                return hay.includes(q);
            });
        }

        const content = document.getElementById('layListContent');
        if (!content) return;

        if (filtered.length === 0) {
            content.innerHTML = `
                <div style="background:#fff; border:1px solid #e2e8f0; border-radius:14px; padding:36px; text-align:center; color:#64748b;">
                    <div style="font-size:2.2rem; margin-bottom:6px;">🔖</div>
                    <div style="font-weight:900; color:#0f172a;">لا توجد حجوزات في هذا القسم</div>
                    <div style="font-size:0.8rem; margin-top:4px;">لإنشاء حجز جديد: أضف الأصناف في شاشة البيع واضغط زر «🔖 حجز بعربون».${isLayawayManager() ? ' ولحاجة مش موجودة اضغط «🔮 حجز مستقبلي (للمدير)» فوق.' : ''}</div>
                </div>`;
            return;
        }

        content.innerHTML = filtered.map(b => {
            const isExp = b.status === 'active' && b.expiresDateISO && b.expiresDateISO < today;
            const itemsTxt = (b.items || []).map(it => {
                const v = [it.size, it.color].filter(Boolean).join('/');
                return `${escapeHtml(it.name)}${v ? ' (' + escapeHtml(v) + ')' : ''} × ${it.qty}`;
            }).join(' ، ');

            const typeBadge = isFutureBooking(b)
                ? `<span style="background:#f5f3ff;color:#6d28d9;border:1px solid #ddd6fe;padding:3px 9px;border-radius:7px;font-weight:900;font-size:0.75rem;">🔮 حجز مستقبلي — ${b.status === 'completed' ? ((parseFloat(b.pendingStockDeductionQty) || 0) > 0 ? '⏳ قطعة مستنية دخول شراء' : 'اتخصم عند الاستكمال') : 'الخصم عند الاستكمال'}</span>`
                : '<span style="background:#f0fdfa;color:#115e59;border:1px solid #99f6e4;padding:3px 9px;border-radius:7px;font-weight:900;font-size:0.75rem;">📦 من المخزون</span>';

            const statusBadge = b.status === 'completed'
                ? '<span style="background:#ecfdf5;color:#059669;padding:3px 9px;border-radius:7px;font-weight:900;font-size:0.75rem;">✅ مكتمل</span>'
                : (b.status === 'cancelled'
                    ? `<span style="background:#fef2f2;color:#dc2626;padding:3px 9px;border-radius:7px;font-weight:900;font-size:0.75rem;">❌ ملغي ${b.depositRefunded ? '(تم رد العربون)' : '(بدون رد)'}</span>`
                    : (isExp
                        ? '<span style="background:#fef2f2;color:#dc2626;padding:3px 9px;border-radius:7px;font-weight:900;font-size:0.75rem;">⏰ منتهي الموعد</span>'
                        : '<span style="background:#f0fdfa;color:#0f766e;padding:3px 9px;border-radius:7px;font-weight:900;font-size:0.75rem;">🟢 نشط</span>'));

            return `
            <div style="background:${isFutureBooking(b) ? '#faf5ff' : '#fff'}; border:1.5px solid ${isExp ? '#fca5a5' : (isFutureBooking(b) ? '#c4b5fd' : '#e2e8f0')}; border-radius:14px; padding:14px 16px; margin-bottom:10px; box-shadow:0 2px 6px rgba(0,0,0,0.03);">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                    <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                        <span style="font-weight:900; color:#0f172a; font-size:0.95rem;">👤 ${escapeHtml(b.customerName)}</span>
                        ${b.customerPhone ? `<span style="font-size:0.8rem; color:#475569; font-weight:700;">📱 ${escapeHtml(b.customerPhone)}</span>` : ''}
                        <span style="font-size:0.75rem; background:#f1f5f9; color:#334155; padding:2px 8px; border-radius:6px; font-weight:800; font-family:monospace;">#${escapeHtml(b.id)}</span>
                        ${typeBadge}
                        ${statusBadge}
                    </div>
                    <div style="font-size:0.78rem; color:#64748b; font-weight:700;">
                        تاريخ الحجز: ${escapeHtml(b.createdDateISO)} | ينتهي: <b style="color:${isExp ? '#dc2626' : '#0f766e'};">${escapeHtml(b.expiresDateISO)}</b>
                    </div>
                </div>
                <div style="margin-top:8px; font-size:0.83rem; color:#334155; font-weight:700;">${isFutureBooking(b) ? '🔮' : '📦'} ${itemsTxt}${isFutureBooking(b) ? ` <span style="color:#6d28d9;">(${b.status === 'completed' ? ((parseFloat(b.pendingStockDeductionQty) || 0) > 0 ? `⏳ ${b.pendingStockDeductionQty} قطعة مستنية دخول شراء وهتتخصم تلقائياً` : 'اتخصم من المخزون عند الاستكمال') : 'لسه ما اتخصمش — الخصم عند الاستكمال'})</span>` : ''}</div>
                <div style="margin-top:10px; padding-top:10px; border-top:1px dashed #e2e8f0; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                    <div style="display:flex; gap:16px; flex-wrap:wrap; font-size:0.84rem; font-weight:800;">
                        <span>الإجمالي: <b>${b.totalAmount.toFixed(2)} ج.م</b></span>
                        <span style="color:#0f766e;">المدفوع/العربون: <b>${b.depositPaid.toFixed(2)} ج.م</b> (${escapeHtml(b.depositMethod)})</span>
                        ${(b.depositPaid > b.totalAmount)
                            ? `<span style="color:#0284c7;">💎 فائض له بالحساب: <b>+${(b.depositPaid - b.totalAmount).toFixed(2)} ج.م</b></span>`
                            : `<span style="color:#d97706;">المتبقي: <b>${b.remainingAmount.toFixed(2)} ج.م</b></span>`}
                    </div>
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                        <button type="button" onclick="window.BayanLayaway.printById('${escapeHtml(b.id)}')" style="background:#f1f5f9; color:#334155; border:1px solid #cbd5e1; border-radius:8px; padding:6px 11px; font-weight:800; font-size:0.78rem; cursor:pointer;">🖨️ إيصال</button>
                        ${b.status === 'active' ? `
                            <button type="button" onclick="window.BayanLayaway.openCompleteModal('${escapeHtml(b.id)}')" style="background:#059669; color:#fff; border:none; border-radius:8px; padding:6px 12px; font-weight:900; font-size:0.78rem; cursor:pointer;">✅ استكمال البيع</button>
                            <button type="button" onclick="window.BayanLayaway.openCancelModal('${escapeHtml(b.id)}')" style="background:#fee2e2; color:#dc2626; border:1px solid #fecaca; border-radius:8px; padding:6px 11px; font-weight:800; font-size:0.78rem; cursor:pointer;">❌ إلغاء وفك</button>
                        ` : ''}
                    </div>
                </div>
            </div>`;
        }).join('');
    }

    function updateDashboardBadge() {
        try {
            const list = loadSync();
            const activeCount = list.filter(b => b.status === 'active').length;
            const badge = document.getElementById('dmLayawayCountBadge');
            if (badge) {
                if (activeCount > 0) {
                    badge.textContent = activeCount;
                    badge.style.display = 'inline-flex';
                } else {
                    badge.style.display = 'none';
                }
            }
        } catch (_) { }
    }

    async function openModal() {
        await hydrateFromDb();
        ensureManagerModal();
        const modal = document.getElementById('layawayManagerModal');
        if (modal) modal.style.display = 'flex';
        switchTab(_activeTab || 'active');
    }

    function closeModal() {
        const modal = document.getElementById('layawayManagerModal');
        if (modal) modal.style.display = 'none';
    }

    function printById(bookingId) {
        const b = loadSync().find(x => x.id === bookingId);
        if (b) printBookingReceipt(b, b.status === 'completed' ? 'completed' : 'deposit');
    }

    window.BayanLayaway = {
        openCreateBookingModal,
        openCreateFutureBookingModal,
        confirmCreateFutureBooking,
        createFutureBooking,
        searchFutureProducts,
        onFutureProductSearchInput,
        selectFutureProduct,
        selectFutureProductByIndex,
        selectFutureVariant,
        onFuturePriceTypeChange,
        onFutureVariantBoxInput,
        getFutureSelection,
        updateFuturePreview,
        isManager: isLayawayManager,
        isFutureBooking,
        updateCreateRemainingPreview,
        onCustomerNameInputChange,
        selectCustomerFromDropdown,
        setPhoneRequiredPref,
        confirmCreateBooking,
        openCompleteModal,
        confirmCompleteBooking,
        openCancelModal,
        confirmCancelBooking,
        openModal,
        closeModal,
        switchTab,
        renderModal,
        printById,
        updateDashboardBadge,
        refreshBookingsFromStorage,
        getBookings: () => loadSync()
    };
    window.openLayawayBookingsModal = openModal;
    window.openCreateLayawayModal = openCreateBookingModal;
    // للمدير فقط (الحارس جوه الدالة نفسها) — جاهز لو المنسق حب يضيف زر في شاشة البيع
    window.openCreateFutureLayawayModal = openCreateFutureBookingModal;

    document.addEventListener('DOMContentLoaded', () => {
        setTimeout(() => {
            hydrateFromDb().then(updateDashboardBadge);
        }, 1200);
    });
})();
