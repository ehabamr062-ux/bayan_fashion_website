/**
 * =========================================================================
 * 🛒 BAYAN POS FASHION — ONLINE ORDERS MODULE (Firebase Firestore Live)
 * =========================================================================
 * قسم «طلبات الأونلاين» المربوط لحظياً بمتجر بيان للأزياء (bayan_fashion_store)
 * - اتصال صامت بـ Firebase Firestore على المسار: shops/{shopId}/orders
 * - صمود كامل أوفلاين (بدون أخطاء مزعجة + كاش محلي للعرض)
 * - تنبيه صوتي + Toast + شارة عداد حية عند وصول طلبات جديدة
 * - مطابقة ذكية للأصناف والمقاسات والألوان مع FashionStockEngine
 * - خياران للتحويل: فتح جاهز في شاشة الكاشير (POS) أو حفظ فاتورة مباشرة
 * =========================================================================
 */

(function (window) {
    'use strict';

    const FIREBASE_CONFIG = {
        apiKey: "AIzaSyDpj0lpvZ5zObBrsgCqX6Si8Gd5IHLA-Og",
        authDomain: "bayan-fashion-live.firebaseapp.com",
        projectId: "bayan-fashion-live",
        storageBucket: "bayan-fashion-live.firebasestorage.app",
        messagingSenderId: "459605231616",
        appId: "1:459605231616:web:6e720d9e1e969a3e7bf0e5",
        measurementId: "G-J9SH3PXS2S"
    };

    const STATUS_META = {
        'new': { label: 'جديد', icon: '🆕', bg: '#fef3c7', color: '#92400e', border: '#f59e0b' },
        'pending': { label: 'جديد', icon: '🆕', bg: '#fef3c7', color: '#92400e', border: '#f59e0b' },
        'processing': { label: 'قيد التجهيز', icon: '📦', bg: '#e0f2fe', color: '#0369a1', border: '#38bdf8' },
        'shipped': { label: 'تم الشحن', icon: '🚚', bg: '#ede9fe', color: '#6d28d9', border: '#a78bfa' },
        'confirmed': { label: 'تم التحويل لفاتورة', icon: '✅', bg: '#dcfce7', color: '#166534', border: '#22c55e' },
        'delivered': { label: 'تم التسليم', icon: '🎉', bg: '#dcfce7', color: '#166534', border: '#22c55e' },
        'cancelled': { label: 'ملغي', icon: '❌', bg: '#fee2e2', color: '#991b1b', border: '#f87171' }
    };

    const BayanOnlineOrders = {
        orders: [],
        isConnected: false,
        _unsubscribe: null,
        _initialLoaded: false,
        _knownIds: new Set(),
        _sdkLoading: false,
        _firestore: null,
        _productSyncSigs: new Map(),
        _stockSyncSigs: new Map(),
        _sigsLoadedShopId: null,
        _catalogVersionBumpTimer: null,
        currentStatusFilter: 'all',
        currentSearchQuery: '',

        getShopId() {
            try {
                if (window.BayanSupabaseSync && typeof window.BayanSupabaseSync.getShopId === 'function') {
                    const id = window.BayanSupabaseSync.getShopId();
                    if (id) return id;
                }
                const stored = (typeof getStore === 'function' ? getStore('bayan_shop_id') : null)
                    || (typeof localStorage !== 'undefined' ? localStorage.getItem('bayan_shop_id') : null);
                if (stored && String(stored).trim().length >= 3) return String(stored).trim();
            } catch (_) { }
            return 'SHOP_DEMO';
        },

        getStoreUrl() {
            const shopId = this.getShopId();
            const customBase = (typeof getStore === 'function' ? getStore('bayan_online_store_url') : null) || '';
            if (customBase && /^https?:\/\//i.test(customBase.trim())) {
                const sep = customBase.includes('?') ? '&' : '?';
                return `${customBase.trim()}${sep}shop=${encodeURIComponent(shopId)}`;
            }
            return `https://ehabamr062-ux.github.io/bayan-fashion-store/?shop=${encodeURIComponent(shopId)}`;
        },

        getAdminUrl() {
            const shopId = this.getShopId();
            return `https://ehabamr062-ux.github.io/bayan-fashion-store/admin.html?shop=${encodeURIComponent(shopId)}`;
        },

        openAdminPanel() {
            const url = this.getAdminUrl();
            try { window.open(url, '_blank', 'noopener'); } catch (_) { }
        },

        // بداية الفترة التجريبية: الأصل جدول settings في قاعدة البيانات (زي كود المتجر)،
        // وlocalStorage مرآة بس. القيمة القديمة في localStorage تترحل للقاعدة مرة واحدة
        // بنفس قيمتها من غير ما تبدأ من الأول (getStore بيعمل الترحيل ده تلقائياً).
        _getTrialStartTs() {
            try {
                const stored = (typeof getStore === 'function') ? getStore('bayan_store_trial_start') : null;
                const ts = Number(stored || 0);
                if (ts > 0) return ts;
                const localTs = Number(localStorage.getItem('bayan_store_trial_start') || 0);
                if (localTs > 0) {
                    if (typeof setStore === 'function') setStore('bayan_store_trial_start', String(localTs));
                    return localTs;
                }
            } catch (_) { }
            return 0;
        },

        _setTrialStartTs(ts) {
            const val = String(ts);
            try { localStorage.setItem('bayan_store_trial_start', val); } catch (_) { }
            if (typeof setStore === 'function') setStore('bayan_store_trial_start', val);
        },

        // كود VIP: الأصل جدول settings في قاعدة البيانات، وlocalStorage مرآة بس.
        // الكود المتفعل من إصدار قديم وموجود في localStorage بس يترحل للقاعدة مرة
        // واحدة بنفس قيمته (getStore بيعمل الترحيل ده، وترحيل بدء التشغيل في store.js
        // بيغطيه حتى لو القسم ما اتفتحش)، فبيدخل النسخة الاحتياطية زي أي إعداد.
        _getVipCode() {
            try {
                const stored = (typeof getStore === 'function') ? getStore('bayan_store_vip_code') : null;
                if (stored) {
                    try { localStorage.setItem('bayan_store_vip_code', String(stored)); } catch (_) { }
                    return String(stored);
                }
                const local = localStorage.getItem('bayan_store_vip_code') || '';
                if (local && typeof setStore === 'function') setStore('bayan_store_vip_code', local);
                return local;
            } catch (_) { return ''; }
        },

        _isVipUnlockedFlag() {
            try {
                const stored = (typeof getStore === 'function') ? getStore('bayan_store_vip_unlocked') : null;
                if (stored !== null && stored !== undefined && stored !== '') {
                    try { localStorage.setItem('bayan_store_vip_unlocked', String(stored)); } catch (_) { }
                    return String(stored) === '1';
                }
                const local = localStorage.getItem('bayan_store_vip_unlocked') || '';
                if (local && typeof setStore === 'function') setStore('bayan_store_vip_unlocked', local);
                return local === '1';
            } catch (_) { return false; }
        },

        _esc(str) {
            if (typeof escapeHtml === 'function') return escapeHtml(str);
            return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
        },

        _playNewOrderBeep() {
            try {
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                if (!AudioCtx) return;
                const ctx = new AudioCtx();
                const now = ctx.currentTime;
                [880, 1174.66].forEach((freq, idx) => {
                    const osc = ctx.createOscillator();
                    const gain = ctx.createGain();
                    osc.type = 'sine';
                    osc.frequency.setValueAtTime(freq, now + idx * 0.14);
                    gain.gain.setValueAtTime(0.001, now + idx * 0.14);
                    gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.02);
                    gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.22);
                    osc.connect(gain);
                    gain.connect(ctx.destination);
                    osc.start(now + idx * 0.14);
                    osc.stop(now + idx * 0.14 + 0.24);
                });
                setTimeout(() => { try { ctx.close(); } catch (_) { } }, 600);
            } catch (_) { }
        },

        _loadCachedOrders() {
            try {
                const raw = (typeof getStore === 'function' ? getStore('bayan_cached_online_orders') : null)
                    || (typeof localStorage !== 'undefined' ? localStorage.getItem('bayan_cached_online_orders') : null);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed)) {
                        this.orders = parsed;
                        parsed.forEach(o => { if (o && (o.firestoreId || o.id)) this._knownIds.add(String(o.firestoreId || o.id)); });
                    }
                }
            } catch (_) { }
        },

        _saveCachedOrders() {
            try {
                const trimmed = this.orders.slice(0, 200);
                const str = JSON.stringify(trimmed);
                if (typeof setStore === 'function') setStore('bayan_cached_online_orders', str);
                else if (typeof localStorage !== 'undefined') localStorage.setItem('bayan_cached_online_orders', str);
            } catch (_) { }
        },

        _loadScript(src) {
            return new Promise((resolve, reject) => {
                if (document.querySelector(`script[src="${src}"]`)) return resolve(true);
                const s = document.createElement('script');
                s.src = src;
                s.async = true;
                s.onload = () => resolve(true);
                s.onerror = () => reject(new Error('Failed to load ' + src));
                document.head.appendChild(s);
            });
        },

        async _ensureFirebaseReady() {
            if (this._firestore) return this._firestore;
            if (!navigator.onLine) {
                this._setConnectionState(false);
                return null;
            }
            if (this._sdkLoading) return null;
            this._sdkLoading = true;
            try {
                if (typeof window.firebase === 'undefined' || !window.firebase.firestore) {
                    await this._loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
                    await this._loadScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js');
                }
                if (typeof window.firebase !== 'undefined') {
                    let app = window.firebase.apps.find(a => a.name === 'bayanOnlineStore');
                    if (!app) {
                        app = window.firebase.initializeApp(FIREBASE_CONFIG, 'bayanOnlineStore');
                    }
                    this._firestore = app.firestore();
                    if (!this._persistenceAttempted && typeof this._firestore.enablePersistence === 'function') {
                        this._persistenceAttempted = true;
                        this._firestore.enablePersistence({ synchronizeTabs: true }).catch(() => { });
                    }
                    return this._firestore;
                }
            } catch (_) {
                this._setConnectionState(false);
            } finally {
                this._sdkLoading = false;
            }
            return null;
        },

        _setConnectionState(online) {
            this.isConnected = Boolean(online);
            const pill = document.getElementById('onlineOrdersStatusPill');
            if (pill) {
                pill.innerHTML = this.isConnected
                    ? '<span style="background:#dcfce7; color:#166534; border:1px solid #86efac; padding:4px 12px; border-radius:999px; font-size:0.8rem; font-weight:900;">متصل بالمتجر 🟢</span>'
                    : '<span style="background:#fee2e2; color:#991b1b; border:1px solid #fca5a5; padding:4px 12px; border-radius:999px; font-size:0.8rem; font-weight:900;">غير متصل 🔴</span>';
            }
        },

        _updateBadges() {
            const newCount = this.orders.filter(o => o && (o.status === 'new' || o.status === 'pending' || !o.status)).length;
            ['onlineOrdersHeaderBadge', 'onlineOrdersTileBadge'].forEach(id => {
                const el = document.getElementById(id);
                if (!el) return;
                if (newCount > 0) {
                    el.textContent = newCount > 99 ? '99+' : String(newCount);
                    el.style.display = 'inline-flex';
                } else {
                    el.style.display = 'none';
                }
            });
        },

        async startListening(forceRestart = false) {
            const targetShopId = this.getShopId();
            if (!forceRestart && this._unsubscribe && this._listeningShopId === targetShopId) {
                this._setConnectionState(navigator.onLine);
                return;
            }
            this._ensureMachineId().catch(() => { });
            this._loadCachedOrders();
            this._updateBadges();

            if (!navigator.onLine) {
                this._setConnectionState(false);
                return;
            }
            const db = await this._ensureFirebaseReady();
            if (!db) {
                this._setConnectionState(false);
                return;
            }

            if (this._unsubscribe) {
                try { this._unsubscribe(); } catch (_) { }
                this._unsubscribe = null;
            }
            if (this._unsubscribeCoupons) {
                try { this._unsubscribeCoupons(); } catch (_) { }
                this._unsubscribeCoupons = null;
            }
            this._couponsMap = new Map();
            this._couponsLoaded = false;

            const shopId = targetShopId;
            this._listeningShopId = shopId;
            const colRef = db.collection('shops').doc(shopId).collection('orders').orderBy('createdAt', 'desc').limit(200);

            try {
                const couponsRef = db.collection('shops').doc(shopId).collection('coupons').limit(50);
                this._unsubscribeCoupons = couponsRef.onSnapshot(
                    (cSnap) => {
                        const nextMap = new Map();
                        cSnap.forEach(doc => {
                            const cData = doc.data() || {};
                            const code = String(cData.code || doc.id || '').trim().toUpperCase();
                            if (code) nextMap.set(code, cData);
                        });
                        this._couponsMap = nextMap;
                        this._couponsLoaded = true;
                        const sec = document.getElementById('online-orders-section');
                        if (sec && !sec.classList.contains('hidden')) {
                            this.renderTable();
                        }
                    },
                    () => { /* تجاهل تعذر قراءة الكوبونات في وضع أوفلاين أو صلاحيات مقيدة */ }
                );
            } catch (_) { }

            try {
                this._unsubscribe = colRef.onSnapshot(
                    (snapshot) => {
                        this._setConnectionState(true);
                        const list = [];
                        let newlyArrived = 0;

                        snapshot.forEach(doc => {
                            const data = doc.data() || {};
                            if (data.isDeleted === true) return;
                            const orderObj = { firestoreId: doc.id, ...data };
                            list.push(orderObj);
                            const key = String(doc.id);
                            if (this._initialLoaded && !this._knownIds.has(key) && (orderObj.status === 'new' || orderObj.status === 'pending' || !orderObj.status)) {
                                newlyArrived++;
                            }
                            this._knownIds.add(key);
                        });

                        list.sort((a, b) => {
                            const ta = new Date(a.date || (a.createdAt && a.createdAt.toDate ? a.createdAt.toDate() : 0)).getTime() || 0;
                            const tb = new Date(b.date || (b.createdAt && b.createdAt.toDate ? b.createdAt.toDate() : 0)).getTime() || 0;
                            return tb - ta;
                        });

                        const totalOrdersCount = list.length;
                        list.forEach((o, idx) => {
                            const seq = totalOrdersCount - idx;
                            o.seqId = o.orderNumber || (/^\d+$/.test(String(o.id || '')) ? o.id : seq);
                        });

                        this.orders = list;
                        this._initialLoaded = true;
                        this._saveCachedOrders();
                        this._updateBadges();

                        if (newlyArrived > 0) {
                            this._playNewOrderBeep();
                            if (typeof showToast === 'function') {
                                showToast(`🛒 وصل ${newlyArrived} طلب أونلاين جديد من المتجر الإلكتروني!`, 'success', 6000);
                            }
                            const latest = list[0] || {};
                            this.reportOnlineStoreActivity('new_order', {
                                newlyArrived,
                                lastOrderNo: latest.seqId || latest.orderNumber || latest.id || '-',
                                lastOrderCustomer: latest.customerName || '-',
                                lastOrderTotal: parseFloat(latest.grandTotal) || 0
                            });
                        } else if (list.length > 0 || this._getTrialStartTs() > 0 || this._isVipUnlockedFlag()) {
                            this.checkDailyTelemetryHeartbeat();
                        }

                        const sec = document.getElementById('online-orders-section');
                        if (sec && !sec.classList.contains('hidden')) {
                            this.renderTable();
                        }
                    },
                    () => {
                        this._setConnectionState(false);
                    }
                );
            } catch (_) {
                this._setConnectionState(false);
            }
        },

        // 🔍 مطابقة ذكية للصنف والمقاس واللون مع productsDB و FashionStockEngine
        matchOrderItemToPOS(item) {
            const list = (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB : (window.productsDB || []);
            const activeWH = ((typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName) ? currentUser.warehouseName : 'المخزن الرئيسي').trim();
            let product = null;

            // 1. pos_id
            if (item.pos_id) {
                product = list.find(p => p && !p.isDeleted && String(p.id) === String(item.pos_id));
            }
            // 2. barcode
            if (!product && item.barcode) {
                const bc = String(item.barcode).trim().toLowerCase();
                product = list.find(p => p && !p.isDeleted && (
                    String(p.barcode || '').trim().toLowerCase() === bc ||
                    (Array.isArray(p.variants) && p.variants.some(v => String(v.barcode || '').trim().toLowerCase() === bc))
                ));
            }
            // 3. code
            if (!product && item.code) {
                const cd = String(item.code).trim().toLowerCase();
                product = list.find(p => p && !p.isDeleted && String(p.code || '').trim().toLowerCase() === cd);
            }
            // 4. الاسم المطابق
            if (!product && item.name) {
                const norm = (typeof normalizeSearchQuery === 'function') ? normalizeSearchQuery(item.name) : String(item.name).trim().toLowerCase();
                product = list.find(p => p && !p.isDeleted && ((typeof normalizeSearchQuery === 'function' ? normalizeSearchQuery(p.name) : String(p.name || '').trim().toLowerCase()) === norm));
            }

            if (!product) {
                return { matched: false, product: null, variant: null, availableStock: 0, enoughStock: false };
            }

            let variant = null;
            let availableStock = 0;
            if (Array.isArray(product.variants) && product.variants.length > 0 && window.FashionStockEngine) {
                variant = window.FashionStockEngine.findVariant(product, { size: item.size || '', color: item.color || '', barcode: item.barcode || '' });
                availableStock = variant
                    ? (parseFloat(window.FashionStockEngine.getVariantStock(variant, activeWH)) || 0)
                    : (parseFloat(window.FashionStockEngine.getProductStock(product, activeWH)) || 0);
            } else if (window.FashionStockEngine) {
                availableStock = parseFloat(window.FashionStockEngine.getProductStock(product, activeWH)) || 0;
            } else if (product.warehouseStocks && typeof product.warehouseStocks === 'object') {
                availableStock = parseFloat(product.warehouseStocks[activeWH]) || 0;
            } else {
                availableStock = parseFloat(product.stock ?? product.qty) || 0;
            }

            const reqQty = parseFloat(item.qty) || 1;
            return {
                matched: true,
                product,
                variant,
                availableStock,
                enoughStock: availableStock >= reqQty
            };
        },

        getUsageStats() {
            const DAYS_MAX = 7;
            const ORDERS_MAX = 10;
            let isVip = false;
            let vipCode = '';
            let trialStartTs = 0;
            try {
                vipCode = this._getVipCode();
                const cachedHw = this._getSyncMachineId();
                isVip = Boolean(vipCode && cachedHw && this.verifyOnlineVipCode(vipCode, this.getShopId(), cachedHw));
                trialStartTs = this._getTrialStartTs();
            } catch (_) { }

            const hasStarted = isVip || trialStartTs > 0 || this.orders.length > 0;
            const daysUsedExact = trialStartTs > 0 ? Math.max(0, (Date.now() - trialStartTs) / (1000 * 60 * 60 * 24)) : 0;
            const daysUsed = trialStartTs > 0 ? Math.floor(daysUsedExact) : 0;
            const daysRemaining = isVip ? null : (trialStartTs > 0 ? Math.max(0, Math.ceil(DAYS_MAX - daysUsedExact)) : DAYS_MAX);

            const ordersUsed = Array.isArray(this.orders) ? this.orders.length : 0;
            const ordersRemaining = isVip ? null : Math.max(0, ORDERS_MAX - ordersUsed);

            let confirmedOrders = 0;
            let totalSales = 0;
            if (Array.isArray(this.orders)) {
                this.orders.forEach(o => {
                    if (!o) return;
                    const st = o.status || 'new';
                    if (st === 'confirmed' || st === 'delivered' || o.posInvoiceNo) confirmedOrders++;
                    if (st !== 'cancelled') totalSales += (parseFloat(o.grandTotal) || 0);
                });
            }

            const prodList = (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB : (window.productsDB || []);
            let totalProductsCount = 0;
            let publishedProductsCount = 0;
            for (let i = 0; i < prodList.length; i++) {
                const p = prodList[i];
                if (p && !p.isDeleted) {
                    totalProductsCount++;
                    if (p.showInStore === true) publishedProductsCount++;
                }
            }

            const isUnlocked = isVip || (!trialStartTs) || (daysUsedExact <= DAYS_MAX && ordersUsed < ORDERS_MAX);
            const statusLabel = isVip
                ? '👑 باقة VIP مفعّلة بالكامل'
                : (!hasStarted
                    ? '⚪ لم تبدأ بعد'
                    : (isUnlocked ? '🎁 فترة تجريبية نشطة' : '🔒 انتهت الفترة التجريبية'));

            return {
                hasStarted,
                isVip,
                vipCode: vipCode || '',
                isUnlocked,
                statusLabel,
                trialStartTs,
                trialStartDateStr: trialStartTs ? new Date(trialStartTs).toLocaleDateString('ar-EG') : 'لم تبدأ',
                daysMax: DAYS_MAX,
                daysUsed,
                daysRemaining,
                ordersMax: ORDERS_MAX,
                ordersUsed,
                ordersRemaining,
                confirmedOrders,
                totalSales: Number(totalSales.toFixed(2)),
                publishedProductsCount,
                totalProductsCount
            };
        },

        async collectMerchantProfile() {
            const readField = (id, storeKey) => {
                try {
                    const el = document.getElementById(id);
                    if (el && el.value && String(el.value).trim()) return String(el.value).trim();
                } catch (_) { }
                try {
                    if (typeof getStore === 'function') {
                        const v = getStore(storeKey || id);
                        if (v && String(v).trim()) return String(v).trim();
                    }
                } catch (_) { }
                return '';
            };

            let machineId = 'UNKNOWN-HWID';
            try {
                if (typeof getUniqueHWID === 'function') machineId = await getUniqueHWID();
                else if (typeof getMachineId === 'function') machineId = getMachineId();
                else {
                    const el = document.getElementById('displayMachineId');
                    if (el && el.innerText) machineId = el.innerText.trim();
                }
            } catch (_) { }

            const shopName = readField('shopName', 'shopName') || 'غير مسمى';
            const shopAddress = readField('shopAddress', 'shopAddress') || 'غير محدد';
            const phones = [
                readField('shopPhone1', 'shopPhone1'),
                readField('shopPhone2', 'shopPhone2'),
                readField('shopPhone3', 'shopPhone3'),
                readField('shopPhone4', 'shopPhone4')
            ].filter((v, idx, arr) => v && arr.indexOf(v) === idx);

            const userName = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) ? String(currentUser.name).trim() : 'المدير';
            const userRole = (typeof currentUser !== 'undefined' && currentUser && currentUser.role) ? String(currentUser.role).trim() : '';

            let plan = 'النسخة المجانية';
            try {
                if (typeof window.getBayanPlan === 'function') plan = window.getBayanPlan();
            } catch (_) { }

            let installDate = '---';
            try {
                const rawInst = typeof getStore === 'function' ? getStore('bayan_install_date') : '';
                if (rawInst) installDate = new Date(rawInst).toLocaleDateString('ar-EG');
            } catch (_) { }

            let platform = 'غير محدد';
            try {
                if (window.TelegramDevNotify && typeof window.TelegramDevNotify.detectPlatform === 'function') {
                    platform = window.TelegramDevNotify.detectPlatform().label;
                } else {
                    platform = (typeof window.require === 'function' || /electron/i.test(navigator.userAgent || ''))
                        ? '🖥️ تطبيق الديسكتوب (Electron)'
                        : '🌐 نسخة الويب / المتصفح (Web PWA)';
                }
            } catch (_) { }

            return {
                shopName,
                shopAddress,
                phones: phones.length ? phones.join(' / ') : 'غير مسجل',
                userName,
                userRole,
                shopId: this.getShopId(),
                storeUrl: this.getStoreUrl(),
                machineId,
                plan,
                platform,
                appVersion: window.APP_VERSION || window.appVersion || '5.2.1',
                installDate
            };
        },

        async reportOnlineStoreActivity(eventType = 'update', extra = {}) {
            try {
                if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
                if (typeof window !== 'undefined' && window.__BAYAN_TEST_MODE__) return false;

                const stats = this.getUsageStats();
                const profile = await this.collectMerchantProfile();

                // 1. حفظ ملخص المحل في Firestore كسجل دائم لمتابعة كل المحلات المشغّلة للخاصية
                try {
                    const db = await this._ensureFirebaseReady();
                    if (db && profile.shopId) {
                        db.collection('shops').doc(profile.shopId).collection('meta').doc('telemetry').set({
                            shopId: profile.shopId,
                            shopName: profile.shopName,
                            shopAddress: profile.shopAddress,
                            phones: profile.phones,
                            userName: profile.userName,
                            machineId: profile.machineId,
                            plan: profile.plan,
                            platform: profile.platform,
                            appVersion: profile.appVersion,
                            storeUrl: profile.storeUrl,
                            ...stats,
                            lastEvent: eventType,
                            lastActiveISO: new Date().toISOString()
                        }, { merge: true }).catch(() => { });
                    }
                } catch (_) { }

                // 2. إرسال التقرير التفصيلي لبوت تليجرام المطور عبر TelegramDevNotify
                if (!window.TelegramDevNotify || typeof window.TelegramDevNotify.send !== 'function') return false;

                const eventTitles = {
                    first_use: '🆕 <b>محل جديد بدأ استخدام خاصية طلبات الأونلاين!</b>',
                    vip_activated: '👑 <b>تم تفعيل باقة المتجر الأونلاين (VIP)!</b>',
                    trial_expired: '🔒 <b>انتهت الفترة التجريبية للأونلاين — جاهز للاشتراك!</b>',
                    new_order: '🛒 <b>وصل طلب أونلاين جديد لأحد المحلات!</b>',
                    order_converted: '🧾 <b>تم تحويل طلب أونلاين إلى فاتورة POS!</b>',
                    products_synced: '🚀 <b>محل نشر/زامن أصناف على المتجر الإلكتروني!</b>',
                    daily_heartbeat: '📊 <b>متابعة يومية — حالة استخدام طلبات الأونلاين</b>'
                };
                const header = eventTitles[eventType] || '📡 <b>تحديث نشاط طلبات الأونلاين</b>';

                const daysLine = stats.isVip
                    ? 'غير محدود (مفعّل VIP مدى الحياة)'
                    : `استخدم <b>${stats.daysUsed}</b> من <b>${stats.daysMax}</b> يوم — المتبقي: <b>${stats.daysRemaining} يوم</b> (بدأ: ${this._esc(stats.trialStartDateStr)})`;
                const ordersLine = stats.isVip
                    ? `<b>${stats.ordersUsed}</b> طلب (غير محدود • المحوّل لفاتورة: ${stats.confirmedOrders})`
                    : `استخدم <b>${stats.ordersUsed}</b> من <b>${stats.ordersMax}</b> طلب — المتبقي: <b>${stats.ordersRemaining} طلب</b> (المحوّل لفاتورة: ${stats.confirmedOrders})`;

                let extraBlock = '';
                if (eventType === 'vip_activated' && extra.code) {
                    extraBlock = `\n🔑 <b>كود التفعيل:</b> <code>${this._esc(extra.code)}</code>`;
                } else if (eventType === 'new_order') {
                    extraBlock = `\n📦 <b>آخر طلب:</b> #${this._esc(extra.lastOrderNo || '-')} | العميل: ${this._esc(extra.lastOrderCustomer || '-')} | القيمة: <b>${(parseFloat(extra.lastOrderTotal) || 0).toFixed(2)} ج.م</b>`;
                } else if (eventType === 'order_converted') {
                    extraBlock = `\n🧾 <b>رقم الطلب:</b> #${this._esc(extra.orderNo || '-')} ⬅️ <b>فاتورة POS:</b> #${this._esc(extra.posInvoiceNo || '-')}`;
                } else if (eventType === 'products_synced') {
                    extraBlock = `\n📤 <b>الأصناف المزامنة الآن:</b> <b>${extra.syncedCount || 0}</b> صنف`;
                }

                const msg = `${header}\n` +
                    `━━━━━━━━━━━━━━\n` +
                    `🏢 <b>المحل:</b> ${this._esc(profile.shopName)}\n` +
                    `👤 <b>المستخدم:</b> ${this._esc(profile.userName)}${profile.userRole ? ' (' + this._esc(profile.userRole) + ')' : ''}\n` +
                    `📱 <b>التليفون:</b> <code>${this._esc(profile.phones)}</code>\n` +
                    `📍 <b>العنوان:</b> ${this._esc(profile.shopAddress)}\n` +
                    `🆔 <b>كود المتجر:</b> <code>${this._esc(profile.shopId)}</code>\n` +
                    `💻 <b>معرّف الجهاز:</b> <code>${this._esc(profile.machineId)}</code>\n` +
                    `🖥️ <b>المنصة:</b> ${this._esc(profile.platform)}\n` +
                    `📦 <b>الباقة والإصدار:</b> ${this._esc(profile.plan)} | v${this._esc(profile.appVersion)}\n` +
                    `🌐 <b>رابط المتجر:</b> ${this._esc(profile.storeUrl)}\n` +
                    `━━━━━━━━━━━━━━\n` +
                    `📌 <b>حالة الأونلاين:</b> ${stats.statusLabel}` +
                    (stats.vipCode ? ` (<code>${this._esc(stats.vipCode)}</code>)` : '') + `\n` +
                    `📅 <b>الأيام:</b> ${daysLine}\n` +
                    `🛒 <b>الطلبات:</b> ${ordersLine}\n` +
                    `💰 <b>إجمالي مبيعات الأونلاين:</b> <b>${stats.totalSales.toFixed(2)} ج.م</b>\n` +
                    `🛍️ <b>الأصناف المنشورة:</b> <b>${stats.publishedProductsCount}</b> من إجمالي ${stats.totalProductsCount} صنف` +
                    `${extraBlock}\n` +
                    `🕒 <b>الوقت:</b> ${new Date().toLocaleString('ar-EG')}`;

                const throttleMap = {
                    first_use: 0,
                    vip_activated: 0,
                    trial_expired: 12 * 60 * 60 * 1000,
                    new_order: 5000,
                    order_converted: 15000,
                    products_synced: 15 * 60 * 1000,
                    daily_heartbeat: 23 * 60 * 60 * 1000
                };
                const minInterval = throttleMap[eventType] != null ? throttleMap[eventType] : 60000;

                if (typeof window.TelegramDevNotify.sendEvent === 'function') {
                    return await window.TelegramDevNotify.sendEvent('online_store_' + eventType, {
                        shop: profile.shopName, user: profile.userName, phone: profile.phones,
                        address: profile.shopAddress, shopId: profile.shopId, machine: profile.machineId,
                        platform: profile.platform, plan: profile.plan, version: profile.appVersion,
                        storeUrl: profile.storeUrl, status: stats.statusLabel,
                        daysUsed: stats.daysUsed, daysMax: stats.daysMax,
                        ordersUsed: stats.ordersUsed, ordersMax: stats.ordersMax,
                        totalSales: stats.totalSales, publishedProducts: stats.publishedProductsCount,
                        totalProducts: stats.totalProductsCount,
                        extra: extraBlock.replace(/<[^>]+>/g, '').trim()
                    }, { minInterval });
                }
                return await window.TelegramDevNotify.send(msg, {
                    type: `online_store_${eventType}`,
                    minInterval
                });
            } catch (_) {
                return false;
            }
        },

        checkDailyTelemetryHeartbeat() {
            try {
                if (!navigator.onLine) return;
                const last = Number(localStorage.getItem('bayan_oo_tg_last_daily') || 0);
                const now = Date.now();
                if (now - last >= 24 * 60 * 60 * 1000) {
                    localStorage.setItem('bayan_oo_tg_last_daily', String(now));
                    this.reportOnlineStoreActivity('daily_heartbeat');
                }
            } catch (_) { }
        },

        // =========================================================================
        // 🔐 نظام التشفير والتحقق الصارم لكود باقة الأونلاين (HWID + ShopID + XZCV)
        // =========================================================================
        _cachedMachineId: '',

        _sha256HexSync(str) {
            const utf8 = unescape(encodeURIComponent(String(str || '')));
            const bytes = [];
            for (let i = 0; i < utf8.length; i++) bytes.push(utf8.charCodeAt(i));
            const bitLen = bytes.length * 8;
            bytes.push(0x80);
            while ((bytes.length % 64) !== 56) bytes.push(0);
            for (let i = 7; i >= 0; i--) bytes.push((bitLen / Math.pow(2, i * 8)) & 0xff);

            const K = [
                0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
                0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
                0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
                0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
                0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
                0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
                0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
                0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
            ];
            let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
            const rotr = (n, x) => (x >>> n) | (x << (32 - n));
            const W = new Array(64);

            for (let i = 0; i < bytes.length; i += 64) {
                for (let t = 0; t < 16; t++) {
                    W[t] = (bytes[i + t * 4] << 24) | (bytes[i + t * 4 + 1] << 16) | (bytes[i + t * 4 + 2] << 8) | bytes[i + t * 4 + 3];
                }
                for (let t = 16; t < 64; t++) {
                    const s0 = rotr(7, W[t - 15]) ^ rotr(18, W[t - 15]) ^ (W[t - 15] >>> 3);
                    const s1 = rotr(17, W[t - 2]) ^ rotr(19, W[t - 2]) ^ (W[t - 2] >>> 10);
                    W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
                }
                let [a, b, c, d, e, f, g, h] = H;
                for (let t = 0; t < 64; t++) {
                    const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
                    const ch = (e & f) ^ ((~e) & g);
                    const temp1 = (h + S1 + ch + K[t] + W[t]) | 0;
                    const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
                    const maj = (a & b) ^ (a & c) ^ (b & c);
                    const temp2 = (S0 + maj) | 0;
                    h = g; g = f; f = e; e = (d + temp1) | 0;
                    d = c; c = b; b = a; a = (temp1 + temp2) | 0;
                }
                H = [(H[0] + a) | 0, (H[1] + b) | 0, (H[2] + c) | 0, (H[3] + d) | 0, (H[4] + e) | 0, (H[5] + f) | 0, (H[6] + g) | 0, (H[7] + h) | 0];
            }
            return H.map(v => (v >>> 0).toString(16).padStart(8, '0')).join('');
        },

        _getSyncMachineId() {
            if (this._cachedMachineId) return this._cachedMachineId;
            try {
                if (typeof getMachineId === 'function') {
                    const m = String(getMachineId() || '').trim();
                    if (m) return m;
                }
            } catch (_) { }
            try {
                const cached = localStorage.getItem('bayan_online_cached_hwid');
                if (cached && cached.trim()) return cached.trim();
            } catch (_) { }
            try {
                const el = document.getElementById('displayMachineId');
                if (el && el.innerText && el.innerText.trim()) return el.innerText.trim();
            } catch (_) { }
            return '';
        },

        async _ensureMachineId() {
            try {
                let mId = '';
                if (typeof getUniqueHWID === 'function') mId = String(await getUniqueHWID() || '').trim();
                else if (typeof getMachineId === 'function') mId = String(getMachineId() || '').trim();
                else {
                    const el = document.getElementById('displayMachineId');
                    if (el && el.innerText) mId = el.innerText.trim();
                }
                if (mId) {
                    this._cachedMachineId = mId;
                    try { localStorage.setItem('bayan_online_cached_hwid', mId); } catch (_) { }
                    return mId;
                }
            } catch (_) { }
            return this._getSyncMachineId();
        },

        computeExpectedOnlineVipCode(shopId, machineId) {
            const SECRET = 'XZCV';
            const sClean = String(shopId || '').trim().toUpperCase();
            const mClean = String(machineId || '').trim().toUpperCase();
            if (!sClean || !mClean) return '';

            const mParts = mClean.split(/[-_\s]+/).filter(Boolean);
            const sParts = sClean.split(/[-_\s]+/).filter(Boolean);
            const maxParts = Math.max(mParts.length, sParts.length);
            const partMixArr = [];
            for (let i = 0; i < maxParts; i++) {
                if (mParts[i]) partMixArr.push(mParts[i]);
                partMixArr.push(SECRET);
                if (sParts[maxParts - 1 - i]) partMixArr.push(sParts[maxParts - 1 - i]);
            }
            const sRev = sClean.split('').reverse().join('');
            const maxChars = Math.max(mClean.length, sRev.length);
            let charMix = '';
            for (let i = 0; i < maxChars; i++) {
                if (i < mClean.length) charMix += mClean[i];
                if (i < sRev.length) charMix += sRev[i];
                charMix += SECRET[i % SECRET.length];
            }

            const raw1 = `BAYAN|PRO|${SECRET}|${partMixArr.join('#')}|${charMix}|${SECRET}|${mClean}|${sClean}`;
            const h1 = this._sha256HexSync(raw1);
            const h2 = this._sha256HexSync(`${SECRET}:${h1}:${sClean}:${mClean}:${SECRET}`);
            const token20 = h2.slice(0, 20).toUpperCase();
            return `BAYAN-PRO-${token20.slice(0, 5)}-${token20.slice(5, 10)}-${token20.slice(10, 15)}-${token20.slice(15, 20)}`;
        },

        verifyOnlineVipCode(inputCode, shopId, machineId) {
            const raw = String(inputCode || '').trim().toUpperCase();
            if (!raw) return false;
            const normIn = raw.replace(/[^A-Z0-9]/g, '');
            if (!normIn.startsWith('BAYANPRO') || normIn.length !== 28) return false;
            const expected = this.computeExpectedOnlineVipCode(shopId, machineId);
            if (!expected) return false;
            const normExp = expected.replace(/[^A-Z0-9]/g, '');
            return normIn === normExp;
        },

        isStoreUnlocked() {
            try {
                const savedCode = this._getVipCode();
                const cachedHw = this._getSyncMachineId();
                if (savedCode && cachedHw && this.verifyOnlineVipCode(savedCode, this.getShopId(), cachedHw)) {
                    return true;
                }
                const startTs = this._getTrialStartTs();
                if (!startTs) {
                    this._setTrialStartTs(Date.now());
                    return true;
                }
                const daysUsed = (Date.now() - startTs) / (1000 * 60 * 60 * 24);
                return daysUsed <= 7 && this.orders.length < 10;
            } catch (_) { return true; }
        },

        async activateStoreVip() {
            const old = document.getElementById('bayanStoreVipModal');
            if (old) old.remove();
            const shopId = this.getShopId();
            const machineId = await this._ensureMachineId();

            const modal = document.createElement('div');
            modal.id = 'bayanStoreVipModal';
            modal.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.78); z-index:9999999; display:flex; align-items:center; justify-content:center; padding:16px; direction:rtl; font-family:Cairo,sans-serif;';
            modal.innerHTML = `
                <div style="background:#fff; border-radius:18px; width:470px; max-width:95vw; padding:24px; box-shadow:0 25px 60px rgba(0,0,0,0.4); text-align:center;">
                    <div style="font-size:2.3rem; margin-bottom:4px;">🔐</div>
                    <h3 style="margin:0 0 6px; font-size:1.18rem; font-weight:900; color:#0f172a;">تفعيل باقة المتجر الإلكتروني الدائمة</h3>
                    <p style="margin:0 0 12px; font-size:0.83rem; color:#475569; font-weight:700; line-height:1.6;">أرسل بيانات المتجر والجهاز التالية للإدارة لاستلام كود التفعيل المشفّر الخاص بجهازك فقط:</p>
                    <div style="background:#f8fafc; border:1.5px solid #e2e8f0; border-radius:12px; padding:10px 12px; margin-bottom:12px; text-align:right; font-size:0.82rem;">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                            <span style="color:#64748b; font-weight:800;">🏪 كود المتجر:</span>
                            <code style="background:#e2e8f0; color:#0f172a; padding:2px 8px; border-radius:6px; font-weight:900; direction:ltr;">${this._esc(shopId)}</code>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                            <span style="color:#64748b; font-weight:800;">💻 معرّف الجهاز:</span>
                            <code style="background:#e2e8f0; color:#0f172a; padding:2px 8px; border-radius:6px; font-weight:900; direction:ltr;">${this._esc(machineId || '---')}</code>
                        </div>
                        <button type="button" id="bayanStoreCopyIdsBtn" style="width:100%; background:#0284c7; color:#fff; border:none; padding:7px 12px; border-radius:8px; font-weight:800; font-size:0.8rem; cursor:pointer; font-family:Cairo,sans-serif;">📋 نسخ بيانات المتجر والجهاز لإرسالها للإدارة</button>
                    </div>
                    <input type="text" id="bayanStoreVipCodeInput" placeholder="BAYAN-PRO-XXXXX-XXXXX-XXXXX-XXXXX" dir="ltr" style="width:100%; padding:11px 12px; border:2px solid #cbd5e1; border-radius:12px; font-size:0.9rem; font-weight:900; text-align:center; text-transform:uppercase; outline:none; box-sizing:border-box; margin-bottom:10px; font-family:monospace;">
                    <div id="bayanStoreVipErr" style="display:none; color:#dc2626; font-size:0.82rem; font-weight:800; margin-bottom:10px;">❌ كود التفعيل غير صحيح أو لا يطابق هذا الجهاز والمتجر!</div>
                    <div style="display:flex; gap:10px; margin-top:6px;">
                        <button type="button" id="bayanStoreVipConfirmBtn" style="flex:1.4; background:#16a34a; color:#fff; border:none; padding:11px 16px; border-radius:12px; font-weight:900; font-size:0.95rem; cursor:pointer; font-family:Cairo,sans-serif;">✅ تفعيل الباقة الآن</button>
                        <button type="button" onclick="document.getElementById('bayanStoreVipModal').remove()" style="flex:1; background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; padding:11px 14px; border-radius:12px; font-weight:800; font-size:0.9rem; cursor:pointer; font-family:Cairo,sans-serif;">إلغاء</button>
                    </div>
                </div>`;
            document.body.appendChild(modal);

            const copyBtn = document.getElementById('bayanStoreCopyIdsBtn');
            if (copyBtn) {
                copyBtn.onclick = () => {
                    const txt = `كود المتجر (Shop ID): ${shopId}\nمعرّف الجهاز (HWID): ${machineId}`;
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        navigator.clipboard.writeText(txt).then(() => {
                            if (typeof showToast === 'function') showToast('📋 تم نسخ كود المتجر ومعرّف الجهاز بنجاح!', 'success');
                        }).catch(() => { });
                    }
                };
            }

            const inp = document.getElementById('bayanStoreVipCodeInput');
            const err = document.getElementById('bayanStoreVipErr');
            const doActivate = () => {
                const clean = String(inp?.value || '').trim().toUpperCase();
                if (this.verifyOnlineVipCode(clean, shopId, machineId)) {
                    const canonicalCode = this.computeExpectedOnlineVipCode(shopId, machineId);
                    localStorage.setItem('bayan_store_vip_unlocked', '1');
                    localStorage.setItem('bayan_store_vip_code', canonicalCode);
                    if (typeof setStore === 'function') {
                        setStore('bayan_store_vip_unlocked', '1');
                        setStore('bayan_store_vip_code', canonicalCode);
                    }
                    modal.remove();
                    if (typeof showToast === 'function') showToast('🎉 تم تفعيل باقة المتجر الإلكتروني الدائمة بنجاح!', 'success');
                    this.reportOnlineStoreActivity('vip_activated', { code: canonicalCode });
                    const sec = document.getElementById('online-orders-section');
                    if (sec) { sec.dataset.initialized = ''; this.renderSectionShell(); this.renderTable(); }
                } else {
                    if (err) err.style.display = 'block';
                    if (inp) inp.focus();
                }
            };
            document.getElementById('bayanStoreVipConfirmBtn').onclick = doActivate;
            if (inp) {
                inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') doActivate(); });
                setTimeout(() => inp.focus(), 50);
            }
        },

        getShopLogoSrc() {
            try {
                const hdr = document.getElementById('headerLogo');
                if (hdr && hdr.src && (hdr.src.startsWith('data:image') || (hdr.style.display !== 'none' && !hdr.src.endsWith('/')))) {
                    return hdr.src;
                }
                if (typeof getStore === 'function') {
                    const s = getStore('shopLogo') || getStore('bayan_shop_logo');
                    if (s && String(s).trim()) return String(s).trim();
                }
                const ls = localStorage.getItem('shopLogo') || localStorage.getItem('bayan_shop_logo');
                if (ls && String(ls).trim()) return String(ls).trim();
                const prev = document.getElementById('settingsLogoPreview');
                if (prev && prev.style && prev.style.backgroundImage && prev.style.backgroundImage.includes('url(')) {
                    const m = prev.style.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/);
                    if (m && m[1]) return m[1];
                }
            } catch (_) { }
            return '';
        },

        _buildMerchantProfileCardHtml(usageStats, shopId) {
            const isPro = Boolean(usageStats && usageStats.isVip);
            const logoSrc = this.getShopLogoSrc();
            let shopName = 'متجر بَيَان';
            try {
                const el = document.getElementById('shopName');
                if (el && el.value && el.value.trim()) shopName = el.value.trim();
                else if (typeof getStore === 'function' && getStore('shopName')) shopName = String(getStore('shopName')).trim();
            } catch (_) { }

            const ringStyle = isPro
                ? 'padding:3px; background:linear-gradient(135deg,#3b82f6 0%,#60a5fa 35%,#c4b5fd 65%,#2563eb 100%); box-shadow:0 0 16px rgba(59,130,246,0.75);'
                : 'padding:2.5px; background:#94a3b8; box-shadow:none;';

            const avatarInner = logoSrc
                ? `<img id="onlineOrdersProfileAvatarImg" src="${this._esc(logoSrc)}" alt="Logo" style="width:100%; height:100%; object-fit:cover; border-radius:50%; display:block; background:#ffffff;">`
                : `<div id="onlineOrdersProfileAvatarImg" style="width:100%; height:100%; border-radius:50%; background:linear-gradient(135deg,#064e3b,#047857); display:flex; align-items:center; justify-content:center; font-size:1.45rem;">🏪</div>`;

            const tierPill = isPro
                ? `<span style="display:inline-flex; align-items:center; justify-content:center; padding:2px 14px; border-radius:999px; font-size:0.76rem; font-weight:900; letter-spacing:0.4px; color:#ffffff; background:radial-gradient(ellipse at 50% 100%, #60a5fa 0%, #1d4ed8 58%, #1e3a8a 100%); border:1px solid rgba(147,197,253,0.85); box-shadow:0 2px 10px rgba(59,130,246,0.55); font-family:system-ui,Cairo,sans-serif;">Pro</span>`
                : `<span style="display:inline-flex; align-items:center; justify-content:center; gap:5px; padding:2px 11px; border-radius:999px; font-size:0.74rem; font-weight:800; letter-spacing:0.3px; color:#ffffff; background:rgba(71,85,105,0.92); border:1px solid rgba(251,191,36,0.75); box-shadow:0 2px 6px rgba(0,0,0,0.2); font-family:system-ui,Cairo,sans-serif;" dir="ltr"><span>Free Plan</span><span style="color:#fbbf24; font-size:0.78rem; line-height:1;">▾</span></span>`;

            return `
                <div id="onlineOrdersMerchantProfileCard" onclick="BayanOnlineOrders.openPlansPricingModal()" title="${isPro ? 'حساب Pro مفعّل بالكامل — اضغط لعرض تفاصيل الباقات والأسعار' : 'اضغط لعرض باقات وأسعار المتجر الإلكتروني والترقية إلى Pro'}" style="display:flex; align-items:center; gap:10px; align-self:center; background:linear-gradient(135deg,#065f46 0%,#047857 55%,#059669 100%); color:#ffffff; padding:8px 14px; border-radius:14px; border:1.5px solid ${isPro ? 'rgba(96,165,250,0.75)' : 'rgba(167,243,208,0.4)'}; box-shadow:${isPro ? '0 4px 14px rgba(4,120,87,0.28), 0 0 10px rgba(59,130,246,0.28)' : '0 4px 12px rgba(4,120,87,0.2)'}; min-width:185px; flex-shrink:0; cursor:pointer; transition:transform .15s ease;">
                    <div style="display:flex; flex-direction:column; align-items:flex-end; gap:2px; flex:1; min-width:0;">
                        <div style="font-size:0.9rem; font-weight:900; color:#ffffff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:150px;">${this._esc(shopName)}</div>
                        <div style="font-size:0.7rem; color:#d1fae5; font-family:monospace; direction:ltr; opacity:0.9;">${this._esc(shopId)}</div>
                        <div style="margin-top:1px;">${tierPill}</div>
                    </div>
                    <div style="width:44px; height:44px; border-radius:50%; ${ringStyle} flex-shrink:0; box-sizing:border-box;">
                        <div style="width:100%; height:100%; border-radius:50%; overflow:hidden; background:#ffffff; border:2px solid #065f46; box-sizing:border-box;">
                            ${avatarInner}
                        </div>
                    </div>
                </div>
            `;
        },

        // 💎 نافذة مقارنة وأسعار باقات المتجر الإلكتروني (PRO vs Free Plan)
        openPlansPricingModal() {
            const existing = document.getElementById('bayanOnlinePlansPricingModal');
            if (existing) existing.remove();

            const usageStats = this.getUsageStats();
            const isPro = Boolean(usageStats && usageStats.isVip);

            const overlay = document.createElement('div');
            overlay.id = 'bayanOnlinePlansPricingModal';
            overlay.style.cssText = 'position:fixed; inset:0; z-index:100050; background:rgba(15,23,42,0.68); display:flex; align-items:center; justify-content:center; padding:18px; direction:rtl; font-family:Cairo,Tahoma,sans-serif;';
            overlay.addEventListener('click', (e) => {
                if (e.target === overlay) overlay.remove();
            });

            const onEsc = (e) => {
                if (e.key === 'Escape') {
                    overlay.remove();
                    document.removeEventListener('keydown', onEsc);
                }
            };
            document.addEventListener('keydown', onEsc);

            const sharedFeatures = `
                <li style="display:flex; align-items:flex-start; gap:8px;"><span>✅</span><span><strong>ويب سايت بَيَان الإلكتروني</strong> كامل باسم وشعار محلك.</span></li>
                <li style="display:flex; align-items:flex-start; gap:8px;"><span>✅</span><span><strong>لوحة تحكم كاملة</strong> لإدارة الأصناف والصور والعروض والبنرات.</span></li>
                <li style="display:flex; align-items:flex-start; gap:8px;"><span>✅</span><span><strong>ربط تلقائي لحظي</strong> بقسم طلبات الأونلاين ومخزون الكاشير.</span></li>
                <li style="display:flex; align-items:flex-start; gap:8px;"><span>✅</span><span><strong>كوبونات خصم</strong> وتحويل الطلب لفاتورة POS بضغطة زر.</span></li>
            `;

            overlay.innerHTML = `
                <div style="background:#ffffff; width:100%; max-width:860px; border-radius:20px; overflow:hidden; box-shadow:0 24px 60px rgba(15,23,42,0.45); border:1.5px solid #cbd5e1; animation:fadeIn .18s ease;">
                    <!-- رأس النافذة -->
                    <div style="background:linear-gradient(135deg,#064e3b 0%,#047857 55%,#059669 100%); color:#ffffff; padding:18px 22px; display:flex; align-items:center; justify-content:space-between; gap:12px;">
                        <div style="display:flex; align-items:center; gap:10px;">
                            <span style="width:40px; height:40px; border-radius:12px; background:rgba(255,255,255,0.16); display:inline-flex; align-items:center; justify-content:center; font-size:1.35rem;">💎</span>
                            <div>
                                <h2 style="margin:0; font-size:1.12rem; font-weight:900; color:#ffffff; line-height:1.4;">أسعار ويب سايت بَيَان + لوحة التحكم + الربط بقسم طلبات الأونلاين</h2>
                                <div style="font-size:0.78rem; color:#d1fae5; font-weight:700; margin-top:2px;">نفس كافة المميزات كاملة بدون أي نقص — اختر التجربة المجانية أو الشراء الدائم</div>
                            </div>
                        </div>
                        <button type="button" onclick="document.getElementById('bayanOnlinePlansPricingModal')?.remove()" style="width:34px; height:34px; border-radius:10px; border:1px solid rgba(255,255,255,0.3); background:rgba(255,255,255,0.12); color:#ffffff; font-size:1.1rem; font-weight:900; cursor:pointer; flex-shrink:0;">✕</button>
                    </div>

                    <!-- جسم النافذة المقسم لجزئين بفاصل أنيق -->
                    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(310px, 1fr)); background:#f8fafc;">
                        <!-- الجزء الأيمن: باقة PRO الدائمة -->
                        <div style="padding:24px 22px; background:#ffffff; border-left:2px dashed #cbd5e1; display:flex; flex-direction:column; gap:14px;">
                            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
                                <span style="display:inline-flex; align-items:center; gap:6px; padding:4px 14px; border-radius:999px; font-size:0.86rem; font-weight:900; color:#ffffff; background:linear-gradient(135deg,#2563eb,#1d4ed8); box-shadow:0 3px 10px rgba(37,99,235,0.35);">👑 باقة PRO</span>
                                <span style="font-size:0.74rem; font-weight:900; color:#047857; background:#ecfdf5; border:1px solid #a7f3d0; padding:3px 10px; border-radius:999px;">شراء دائم مدى الحياة ⭐</span>
                            </div>

                            <div style="background:linear-gradient(135deg,#eff6ff,#dbeafe); border:1.5px solid #93c5fd; border-radius:14px; padding:14px 16px; text-align:center;">
                                <div style="font-size:2rem; font-weight:900; color:#1e3a8a; line-height:1.15;">1,500 <span style="font-size:1rem; font-weight:800;">ج.م</span></div>
                                <div style="font-size:0.84rem; font-weight:900; color:#1d4ed8; margin-top:4px;">شراء دائم لمرة واحدة (بدون اشتراك شهري)</div>
                                <div style="font-size:0.78rem; font-weight:800; color:#475569; margin-top:4px;">+ سعر الدومين الخاص على العميل</div>
                            </div>

                            <ul style="list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:9px; color:#1e293b; font-size:0.84rem; font-weight:700; line-height:1.65; flex:1;">
                                ${sharedFeatures}
                                <li style="display:flex; align-items:flex-start; gap:8px;"><span>🚀</span><span><strong>طلبات غير محدودة ومدى الحياة</strong> بدون توقف أو حدود زمنية.</span></li>
                            </ul>

                            ${isPro
                                ? `<div style="text-align:center; background:#ecfdf5; color:#047857; border:1.5px solid #34d399; border-radius:12px; padding:11px; font-weight:900; font-size:0.9rem;">✅ باقتك الحالية مفعّلة بالكامل (PRO)</div>`
                                : `<button type="button" onclick="document.getElementById('bayanOnlinePlansPricingModal')?.remove(); BayanOnlineOrders.activateStoreVip();" style="width:100%; background:linear-gradient(135deg,#2563eb,#1d4ed8); color:#ffffff; border:none; border-radius:12px; padding:12px 16px; font-weight:900; font-size:0.92rem; cursor:pointer; font-family:Cairo,sans-serif; box-shadow:0 6px 16px rgba(37,99,235,0.3);">🔑 تفعيل باقة PRO الآن (إدخال الكود)</button>`}
                        </div>

                        <!-- الجزء الأيسر: باقة Free Plan التجريبية -->
                        <div style="padding:24px 22px; background:#f8fafc; display:flex; flex-direction:column; gap:14px;">
                            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
                                <span style="display:inline-flex; align-items:center; gap:6px; padding:4px 14px; border-radius:999px; font-size:0.84rem; font-weight:900; color:#f8fafc; background:#475569;" dir="ltr">Free Plan</span>
                                <span style="font-size:0.74rem; font-weight:900; color:#92400e; background:#fef3c7; border:1px solid #fcd34d; padding:3px 10px; border-radius:999px;">تجربة مجانية كاملة 🎁</span>
                            </div>

                            <div style="background:#ffffff; border:1.5px solid #cbd5e1; border-radius:14px; padding:14px 16px; text-align:center;">
                                <div style="font-size:1.9rem; font-weight:900; color:#0f172a; line-height:1.15;">مجاناً <span style="font-size:1rem; font-weight:800; color:#059669;">(بدون أي تكلفة)</span></div>
                                <div style="font-size:0.88rem; font-weight:900; color:#b45309; margin-top:5px;">⏳ لمدة 7 أيام أو 10 طلبات</div>
                                <div style="font-size:0.78rem; font-weight:700; color:#64748b; margin-top:3px;">جرّب المنظومة كاملة قبل الشراء الدائم</div>
                            </div>

                            <ul style="list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:9px; color:#334155; font-size:0.84rem; font-weight:700; line-height:1.65; flex:1;">
                                ${sharedFeatures}
                                <li style="display:flex; align-items:flex-start; gap:8px;"><span>🎁</span><span><strong>نفس كافة المميزات بالكامل</strong> دون أي نقص طوال الفترة التجريبية.</span></li>
                            </ul>

                            <div style="text-align:center; background:#ffffff; color:#475569; border:1.5px solid #cbd5e1; border-radius:12px; padding:11px; font-weight:800; font-size:0.84rem;">
                                ${isPro ? '🎁 انتقلت بنجاح للنسخة الدائمة PRO' : `⏳ متبقي في التجربة: ${usageStats.daysLeft} يوم | ${usageStats.ordersLeft} طلب`}
                            </div>
                        </div>
                    </div>
                </div>
            `;

            document.body.appendChild(overlay);
        },

        refreshProfileBadge() {
            const card = document.getElementById('onlineOrdersMerchantProfileCard');
            if (!card || !card.parentElement) return;
            const usageStats = this.getUsageStats();
            const shopId = this.getShopId();
            const tmp = document.createElement('div');
            tmp.innerHTML = this._buildMerchantProfileCardHtml(usageStats, shopId).trim();
            if (tmp.firstElementChild) {
                card.replaceWith(tmp.firstElementChild);
            }
        },

        renderSectionShell() {
            const sec = document.getElementById('online-orders-section');
            if (!sec || sec.dataset.initialized === '1') return;
            sec.dataset.initialized = '1';

            if (!this.isStoreUnlocked()) {
                try {
                    const lastExp = Number(localStorage.getItem('bayan_oo_tg_last_expired') || 0);
                    if (Date.now() - lastExp >= 12 * 60 * 60 * 1000) {
                        localStorage.setItem('bayan_oo_tg_last_expired', String(Date.now()));
                        this.reportOnlineStoreActivity('trial_expired');
                    }
                } catch (_) { }
                sec.innerHTML = `
                    <div class="products-panel" style="width:100%; box-sizing:border-box; align-self:stretch; background:var(--surface-color, #f8fafc) !important; border-radius:16px 16px 0 0; border:1.5px solid var(--border-color, #e2e8f0); padding:clamp(20px, 4vh, 40px) clamp(16px, 4vw, 32px); display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; gap:14px;">
                        <div style="font-size:3rem;">🔒</div>
                        <h2 style="margin:0; font-size:clamp(1.15rem, 3vw, 1.4rem); font-weight:900; color:var(--text-primary, #0f172a);">انتهت الفترة التجريبية لباقة المتجر الإلكتروني</h2>
                        <p style="margin:0; color:var(--text-secondary, #475569); opacity:0.88; max-width:460px; font-weight:700; line-height:1.7;">للاستمرار في استقبال طلبات الأونلاين ومزامنة الأصناف مع متجرك الإلكتروني، يرجى إدخال كود التفعيل الخاص بك.</p>
                        <button type="button" onclick="BayanOnlineOrders.activateStoreVip()" style="background:#059669; color:white; border:none; padding:12px 26px; border-radius:12px; font-weight:900; font-size:1rem; cursor:pointer; font-family:'Cairo',sans-serif;">🔑 إدخال كود التفعيل الآن</button>
                    </div>`;
                return;
            }

            try {
                if (!localStorage.getItem('bayan_oo_tg_first_use')) {
                    localStorage.setItem('bayan_oo_tg_first_use', String(Date.now()));
                    this.reportOnlineStoreActivity('first_use');
                }
            } catch (_) { }

            const storeUrl = this._esc(this.getStoreUrl());
            const shopId = this._esc(this.getShopId());
            const usageStats = this.getUsageStats();
            const trialPillText = `🎁 تجريبي (متبقي ${usageStats.daysRemaining} يوم / ${usageStats.ordersRemaining} طلب) • 🔑 تفعيل الباقة`;
            const profileCardHtml = this._buildMerchantProfileCardHtml(usageStats, this.getShopId());

            sec.innerHTML = `
                <div class="products-panel" style="width:100%; box-sizing:border-box; align-self:stretch; background:var(--surface-color, #f8fafc) !important; border-radius:0; border:1.5px solid var(--border-color, #e2e8f0); padding:16px; height:100%; min-height:0; overflow:hidden; display:flex; flex-direction:column; gap:14px;">
                    <!-- الشريط العلوي الموحد والنظيف -->
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; background:var(--surface-color, #ffffff); padding:14px 18px; border-radius:16px; border:1.5px solid var(--border-color, #e2e8f0); box-shadow:0 8px 24px rgba(15,23,42,0.06);">
                        <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
                            <h2 style="margin:0; font-size:1.15rem; font-weight:900; color:var(--text-primary, #0f172a); display:flex; align-items:center; gap:8px;">
                                <span style="width:32px;height:32px;border-radius:10px;background:linear-gradient(135deg,#059669,#047857);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:1rem;box-shadow:0 3px 8px rgba(5,150,105,0.25);">🛒</span>
                                <span>طلبات المتجر الإلكتروني</span>
                            </h2>
                            <span id="onlineOrdersStatusPill"></span>
                            <input type="hidden" id="onlineStoreUrlInput" value="${storeUrl}">
                        </div>
                        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                            <button type="button" onclick="BayanOnlineOrders.openStoreSettingsModal()" style="background:linear-gradient(135deg,#1e293b,#0f172a); color:#ffffff; border:none; padding:9px 16px; border-radius:10px; font-weight:800; font-size:0.86rem; cursor:pointer; font-family:'Cairo',sans-serif; display:inline-flex; align-items:center; gap:7px; box-shadow:0 4px 12px rgba(15,23,42,0.18);">
                                <span>⚙️</span> إعدادات قسم طلبات الأونلاين
                            </button>
                        </div>
                    </div>

                    <!-- نافذة إعدادات قسم طلبات الأونلاين -->
                    <div id="ooStoreSettingsModal" class="hidden" onclick="if(event.target===this) this.classList.add('hidden')" style="position:fixed; inset:0; background:rgba(15,23,42,0.6); z-index:99999; display:flex; align-items:center; justify-content:center; padding:16px; direction:rtl;">
                        <div style="background:#ffffff; width:100%; max-width:680px; border-radius:18px; border:1.5px solid #cbd5e1; box-shadow:0 24px 50px rgba(15,23,42,0.25); overflow:hidden;">
                            <div style="background:linear-gradient(135deg,#065f46 0%,#059669 100%); color:#fff; padding:14px 20px; display:flex; align-items:center; justify-content:space-between;">
                                <h3 style="margin:0; font-size:1.05rem; font-weight:900; display:flex; align-items:center; gap:8px;">⚙️ إعدادات قسم طلبات الأونلاين</h3>
                                <button type="button" onclick="document.getElementById('ooStoreSettingsModal').classList.add('hidden')" style="background:rgba(255,255,255,0.18); color:#fff; border:none; width:32px; height:32px; border-radius:8px; font-weight:900; cursor:pointer;">✕</button>
                            </div>
                            <div style="padding:18px; display:flex; flex-direction:column; gap:14px;">
                                <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; padding-bottom:12px; border-bottom:1px dashed #e2e8f0;">
                                    ${profileCardHtml}
                                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                                        <span style="background:#f1f5f9; color:#0f172a; border:1px solid #cbd5e1; padding:4px 10px; border-radius:8px; font-size:0.78rem; font-weight:900; font-family:monospace;">🏷️ ${shopId}</span>
                                        ${usageStats.isVip
                                            ? '<button type="button" onclick="BayanOnlineOrders.openPlansPricingModal()" style="background:linear-gradient(135deg,#dcfce7,#bbf7d0); color:#166534; border:1px solid #86efac; padding:4px 12px; border-radius:999px; font-size:0.76rem; font-weight:900; cursor:pointer; font-family:Cairo,sans-serif;">👑 باقة Pro مفعّلة</button>'
                                            : `<button type="button" onclick="BayanOnlineOrders.openPlansPricingModal()" style="background:linear-gradient(135deg,#fef3c7,#fde68a); color:#92400e; border:1px solid #f59e0b; padding:4px 12px; border-radius:999px; font-size:0.76rem; font-weight:900; cursor:pointer; font-family:Cairo,sans-serif;">${trialPillText} ▾</button>`}
                                    </div>
                                </div>
                                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(155px, 1fr)); gap:10px;">
                                    <button type="button" onclick="BayanOnlineOrders.copyStoreUrl()" style="background:linear-gradient(135deg,#0284c7,#0369a1); color:white; border:none; padding:10px 12px; border-radius:10px; font-weight:800; font-size:0.84rem; cursor:pointer; font-family:'Cairo',sans-serif;">📋 نسخ الرابط</button>
                                    <button type="button" onclick="BayanOnlineOrders.openStorePreview()" style="background:linear-gradient(135deg,#0f172a,#1e293b); color:white; border:none; padding:10px 12px; border-radius:10px; font-weight:800; font-size:0.84rem; cursor:pointer; font-family:'Cairo',sans-serif;">🌐 فتح المتجر</button>
                                    <button type="button" onclick="BayanOnlineOrders.openAdminPanel()" style="background:linear-gradient(135deg,#7c3aed,#6d28d9); color:white; border:none; padding:10px 12px; border-radius:10px; font-weight:800; font-size:0.84rem; cursor:pointer; font-family:'Cairo',sans-serif;">⚙️ لوحة التحكم</button>
                                    <button type="button" onclick="BayanOnlineOrders.publishAllProductsToStore()" style="background:linear-gradient(135deg,#f97316,#ea580c); color:white; border:none; padding:10px 12px; border-radius:10px; font-weight:800; font-size:0.84rem; cursor:pointer; font-family:'Cairo',sans-serif;">🚀 نشر كل الأصناف</button>
                                    <button type="button" onclick="BayanOnlineOrders.syncAllPublishedProducts()" style="background:linear-gradient(135deg,#059669,#047857); color:white; border:none; padding:10px 12px; border-radius:10px; font-weight:800; font-size:0.84rem; cursor:pointer; font-family:'Cairo',sans-serif;">📤 مزامنة المنشور</button>
                                    <button type="button" onclick="BayanOnlineOrders.startListening()" style="background:#f8fafc; color:#334155; border:1.5px solid #cbd5e1; padding:10px 12px; border-radius:10px; font-weight:800; font-size:0.84rem; cursor:pointer; font-family:'Cairo',sans-serif;">🔄 تحديث</button>
                                </div>
                                <div style="display:flex; justify-content:flex-end; padding-top:8px; border-top:1px solid #f1f5f9;">
                                    <button type="button" onclick="BayanOnlineOrders.clearCloudStoreData()" style="background:#fef2f2; color:#dc2626; border:1.5px solid #fecaca; padding:8px 14px; border-radius:10px; font-weight:800; font-size:0.82rem; cursor:pointer; font-family:'Cairo',sans-serif;">🗑️ تفريغ السحابة</button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- كروت الملخص -->
                    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:10px;">
                        <div style="background:linear-gradient(135deg,#f97316,#ea580c); color:white; padding:10px 12px; border-radius:11px; text-align:center; box-shadow:0 3px 10px rgba(249,115,22,0.22);">
                            <div style="font-size:0.78rem; font-weight:800; opacity:0.95;">🆕 طلبات جديدة</div>
                            <div id="ooStatNew" style="font-size:1.35rem; font-weight:900; margin-top:2px;">0</div>
                        </div>
                        <div style="background:linear-gradient(135deg,#0284c7,#0369a1); color:white; padding:10px 12px; border-radius:11px; text-align:center; box-shadow:0 3px 10px rgba(2,132,199,0.22);">
                            <div style="font-size:0.78rem; font-weight:800; opacity:0.95;">📦 قيد التجهيز</div>
                            <div id="ooStatProcessing" style="font-size:1.35rem; font-weight:900; margin-top:2px;">0</div>
                        </div>
                        <div style="background:linear-gradient(135deg,#059669,#047857); color:white; padding:10px 12px; border-radius:11px; text-align:center; box-shadow:0 3px 10px rgba(5,150,105,0.22);">
                            <div style="font-size:0.78rem; font-weight:800; opacity:0.95;">✅ تم التحويل لفاتورة</div>
                            <div id="ooStatConfirmed" style="font-size:1.35rem; font-weight:900; margin-top:2px;">0</div>
                        </div>
                        <div style="background:linear-gradient(135deg,#7c3aed,#6d28d9); color:white; padding:10px 12px; border-radius:11px; text-align:center; box-shadow:0 3px 10px rgba(124,58,237,0.22);">
                            <div style="font-size:0.78rem; font-weight:800; opacity:0.95;">💰 إجمالي مبيعات الأونلاين</div>
                            <div id="ooStatTotal" style="font-size:1.25rem; font-weight:900; margin-top:2px;">0.00 ج.م</div>
                        </div>
                    </div>

                    <!-- شريط البحث والفلاتر -->
                    <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center; background:var(--surface-color, #ffffff); padding:12px 16px; border-radius:12px; border:1px solid var(--border-color, #e2e8f0);">
                        <input type="text" id="ooSearchInput" placeholder="🔍 ابحث باسم العميل أو رقم الهاتف أو رقم الطلب..." oninput="BayanOnlineOrders.setSearch(this.value)" style="flex:1; min-width:240px; padding:9px 14px; border-radius:10px; border:1.5px solid #cbd5e1; font-family:'Cairo',sans-serif; font-weight:700; background:var(--surface-color, #ffffff); color:var(--text-primary, #0f172a);">
                        <select id="ooStatusFilter" onchange="BayanOnlineOrders.setStatusFilter(this.value)" style="padding:9px 14px; border-radius:10px; border:1.5px solid #cbd5e1; font-family:'Cairo',sans-serif; font-weight:800; background:var(--surface-color, #f8fafc); color:var(--text-primary, #0f172a);">
                            <option value="all">كل الحالات</option>
                            <option value="new">🆕 جديد</option>
                            <option value="processing">📦 قيد التجهيز</option>
                            <option value="shipped">🚚 تم الشحن</option>
                            <option value="confirmed">✅ تم التحويل لفاتورة</option>
                            <option value="cancelled">❌ ملغي</option>
                        </select>
                        <select id="ooPeriodFilter" onchange="BayanOnlineOrders.setPeriodFilter(this.value)" style="padding:9px 14px; border-radius:10px; border:1.5px solid #cbd5e1; font-family:'Cairo',sans-serif; font-weight:800; background:var(--surface-color, #f8fafc); color:var(--text-primary, #0f172a);">
                            <option value="all">📅 كل الفترات</option>
                            <option value="today">اليوم</option>
                            <option value="yesterday">الأمس</option>
                            <option value="thisweek">الأسبوع الحالي</option>
                            <option value="lastweek">الأسبوع السابق</option>
                            <option value="thismonth">الشهر الحالي</option>
                            <option value="lastmonth">الشهر السابق</option>
                            <option value="thisyear">العام الحالي</option>
                            <option value="custom">فترة مخصصة...</option>
                        </select>
                        <div id="ooCustomDateWrap" class="hidden" style="display:flex; align-items:center; gap:6px;">
                            <input type="date" id="ooStartDate" onchange="BayanOnlineOrders.setCustomDates()" style="padding:7px 10px; border-radius:9px; border:1.5px solid #cbd5e1; font-weight:700;">
                            <span>⬅️</span>
                            <input type="date" id="ooEndDate" onchange="BayanOnlineOrders.setCustomDates()" style="padding:7px 10px; border-radius:9px; border:1.5px solid #cbd5e1; font-weight:700;">
                        </div>
                        <button type="button" onclick="BayanOnlineOrders.selectCancelledOrders()" style="background:#fff1f2; color:#be123c; border:1.5px solid #fecdd3; padding:8px 12px; border-radius:10px; font-weight:800; font-size:0.82rem; cursor:pointer; font-family:'Cairo',sans-serif;">🔴 تحديد الملغي</button>
                        <button type="button" id="ooBulkDeleteBtn" onclick="BayanOnlineOrders.deleteSelectedOrders()" style="display:none; background:#dc2626; color:#ffffff; border:none; padding:8px 14px; border-radius:10px; font-weight:900; font-size:0.82rem; cursor:pointer; font-family:'Cairo',sans-serif;">🗑️ حذف المحدد (0)</button>
                    </div>

                    <!-- جدول الطلبات -->
                    <div class="table-container" style="flex:1; min-height:0; overflow:auto; background:var(--surface-color, #ffffff); border-radius:12px; border:1.5px solid var(--border-color, #e2e8f0);">
                        <table class="invoice-table" style="width:100%; min-width:940px;">
                            <thead style="background:linear-gradient(135deg,#0f172a,#1e293b); color:white; position:sticky; top:0; z-index:5;">
                                <tr>
                                    <th style="padding:10px; width:40px; text-align:center;">
                                        <input type="checkbox" id="ooSelectAllChk" onchange="BayanOnlineOrders.toggleSelectAll(this.checked)" title="تحديد الكل" style="width:16px; height:16px; cursor:pointer;">
                                    </th>
                                    <th style="padding:10px;">رقم الطلب</th>
                                    <th style="padding:10px;">التاريخ والوقت</th>
                                    <th style="padding:10px;">بيانات العميل</th>
                                    <th style="padding:10px;">عدد القطع</th>
                                    <th style="padding:10px;">الإجمالي (شامل الشحن)</th>
                                    <th style="padding:10px;">حالة الطلب</th>
                                    <th style="padding:10px;">رقم فاتورة POS</th>
                                    <th style="padding:10px;">الإجراءات</th>
                                </tr>
                            </thead>
                            <tbody id="onlineOrdersTableBody"></tbody>
                        </table>
                    </div>
                </div>
            `;
            this._setConnectionState(this.isConnected);
        },

        setSearch(q) {
            this.currentSearchQuery = String(q || '').trim().toLowerCase();
            this.renderTable();
        },

        setStatusFilter(st) {
            this.currentStatusFilter = st || 'all';
            this.renderTable();
        },

        openStoreSettingsModal() {
            const m = document.getElementById('ooStoreSettingsModal');
            if (m) m.classList.remove('hidden');
        },

        setPeriodFilter(period) {
            this.currentPeriodFilter = period || 'all';
            const wrap = document.getElementById('ooCustomDateWrap');
            if (wrap) {
                if (this.currentPeriodFilter === 'custom') wrap.classList.remove('hidden');
                else wrap.classList.add('hidden');
            }
            this.renderTable();
        },

        setCustomDates() {
            this.customStartDate = document.getElementById('ooStartDate')?.value || '';
            this.customEndDate = document.getElementById('ooEndDate')?.value || '';
            this.renderTable();
        },

        _getActiveDateRange() {
            const p = this.currentPeriodFilter || 'all';
            if (p === 'all') return null;
            const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            const today = new Date();
            if (p === 'today') { const s = fmt(today); return { start: s, end: s }; }
            if (p === 'yesterday') { const y = new Date(today); y.setDate(y.getDate() - 1); const s = fmt(y); return { start: s, end: s }; }
            if (p === 'thisweek') {
                const f = new Date(today); const day = f.getDay();
                f.setDate(f.getDate() - (day === 6 ? 0 : day + 1));
                return { start: fmt(f), end: fmt(today) };
            }
            if (p === 'lastweek') {
                const f = new Date(today); const day = f.getDay();
                f.setDate(f.getDate() - (day === 6 ? 0 : day + 1) - 7);
                const l = new Date(f); l.setDate(f.getDate() + 6);
                return { start: fmt(f), end: fmt(l) };
            }
            if (p === 'thismonth') return { start: fmt(new Date(today.getFullYear(), today.getMonth(), 1)), end: fmt(today) };
            if (p === 'lastmonth') return { start: fmt(new Date(today.getFullYear(), today.getMonth() - 1, 1)), end: fmt(new Date(today.getFullYear(), today.getMonth(), 0)) };
            if (p === 'thisyear') return { start: `${today.getFullYear()}-01-01`, end: fmt(today) };
            if (p === 'custom') return { start: this.customStartDate || null, end: this.customEndDate || null };
            return null;
        },

        copyStoreUrl() {
            const url = this.getStoreUrl();
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(url).then(() => {
                    if (typeof showToast === 'function') showToast('📋 تم نسخ رابط المتجر بنجاح!', 'success');
                }).catch(() => { });
            }
        },

        openStorePreview() {
            const url = this.getStoreUrl();
            if (typeof openExternalUrl === 'function') openExternalUrl(url);
            else window.open(url, '_blank', 'noopener,noreferrer');
        },

        renderTable() {
            this.renderSectionShell();
            const tbody = document.getElementById('onlineOrdersTableBody');
            if (!tbody) return;

            // تحديث الإحصائيات
            let cNew = 0, cProc = 0, cConf = 0, totalVal = 0;
            this.orders.forEach(o => {
                const st = o.status || 'new';
                if (st === 'new' || st === 'pending') cNew++;
                else if (st === 'processing') cProc++;
                else if (st === 'confirmed' || st === 'delivered' || o.posInvoiceNo) cConf++;
                if (st !== 'cancelled') totalVal += (parseFloat(o.grandTotal) || 0);
            });

            const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
            setTxt('ooStatNew', String(cNew));
            setTxt('ooStatProcessing', String(cProc));
            setTxt('ooStatConfirmed', String(cConf));
            setTxt('ooStatTotal', `${totalVal.toFixed(2)} ج.م`);

            // فلترة الطلبات (مع فهرسة سريعة بالتاريخ)
            const pRange = this._getActiveDateRange ? this._getActiveDateRange() : null;
            const filtered = this.orders.filter(o => {
                if (pRange) {
                    const dIso = o._dateISO || (o._dateISO = (o.date ? new Date(o.date).toISOString().slice(0, 10) : ''));
                    if (!dIso || (pRange.start && dIso < pRange.start) || (pRange.end && dIso > pRange.end)) return false;
                }
                const st = o.status || 'new';
                if (this.currentStatusFilter !== 'all') {
                    if (this.currentStatusFilter === 'new' && st !== 'new' && st !== 'pending') return false;
                    else if (this.currentStatusFilter !== 'new' && st !== this.currentStatusFilter) return false;
                }
                if (this.currentSearchQuery) {
                    const q = this.currentSearchQuery;
                    const hay = `${o.id || ''} ${o.customerName || ''} ${o.phone1 || ''} ${o.phone2 || ''} ${o.city || ''}`.toLowerCase();
                    if (!hay.includes(q)) return false;
                }
                return true;
            });

            if (filtered.length === 0) {
                tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:40px; color:#64748b; font-weight:800;">📭 لا توجد طلبات أونلاين مطابقة حالياً</td></tr>';
                this._syncSelectionUi(filtered);
                return;
            }

            const selSet = this._selectedKeys || (this._selectedKeys = new Set());
            tbody.innerHTML = filtered.map(o => {
                const key = this._esc(o.firestoreId || o.id);
                const isChecked = selSet.has(String(o.firestoreId || o.id));
                const stKey = o.status || 'new';
                const meta = STATUS_META[stKey] || STATUS_META.new;
                const itemsCount = Array.isArray(o.items) ? o.items.reduce((s, it) => s + (parseFloat(it.qty) || 1), 0) : 0;
                const dtStr = o.date ? new Date(o.date).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) : '-';
                const isConverted = Boolean(o.posInvoiceNo || stKey === 'confirmed');
                const bd = this._getOrderMoneyBreakdown(o);
                const pv = this.verifyOrderPricingAgainstPOS(o);

                return `
                    <tr style="${isChecked ? 'background:#fef2f2;' : ''}">
                        <td style="text-align:center;">
                            <input type="checkbox" ${isChecked ? 'checked' : ''} onchange="BayanOnlineOrders.toggleOrderSelect('${key}', this.checked)" style="width:16px; height:16px; cursor:pointer;">
                        </td>
                        <td style="text-align:center; font-weight:900; color:#0284c7;">#${this._esc(o.seqId || o.orderNumber || o.id || '-')}</td>
                        <td style="text-align:center; font-size:0.82rem; color:#475569;">${this._esc(dtStr)}</td>
                        <td style="text-align:right;">
                            <div style="font-weight:900; color:#0f172a;">${this._esc(o.customerName || '-')}</div>
                            <div style="font-size:0.78rem; color:#64748b;">📱 ${this._esc(o.phone1 || '-')} • 📍 ${this._esc(o.city || '-')}</div>
                        </td>
                        <td style="text-align:center; font-weight:900;">${itemsCount}</td>
                        <td style="text-align:center; font-weight:900; color:${pv.hasMismatch ? '#dc2626' : '#059669'};">
                            <div>${bd.codDue.toFixed(2)} ج.م</div>
                            ${pv.hasMismatch ? `<div style="font-size:0.7rem; color:#991b1b; background:#fee2e2; border:1px solid #fca5a5; border-radius:6px; padding:1px 6px; display:inline-block; margin-top:2px; font-weight:900;" title="${this._esc(pv.issues.join(' | '))}">⚠️ فرق تسعير (POS: ${pv.verifiedCodDue.toFixed(2)} ج.م)</div>` : ''}
                            ${bd.isPrepaid ? `<div style="font-size:0.7rem; color:#b45309; background:#fef3c7; border:1px solid #fde68a; border-radius:6px; padding:1px 6px; display:inline-block; margin-top:2px;">💳 شحن مقدم -${bd.prepaidShip.toFixed(0)} ج.م</div>` : ''}
                        </td>
                        <td style="text-align:center;">
                            <span style="background:${meta.bg}; color:${meta.color}; border:1px solid ${meta.border}; padding:3px 10px; border-radius:999px; font-size:0.78rem; font-weight:900;">
                                ${meta.icon} ${meta.label}
                            </span>
                        </td>
                        <td style="text-align:center; font-weight:900; color:#15803d;">${o.posInvoiceNo ? `#${this._esc(o.posInvoiceNo)}` : '-'}</td>
                        <td style="text-align:center;">
                            <div style="display:flex; gap:5px; justify-content:center; flex-wrap:wrap;">
                                <button type="button" onclick="BayanOnlineOrders.openOrderDetails('${key}')" style="background:#0f172a; color:white; border:none; padding:5px 10px; border-radius:7px; font-size:0.78rem; font-weight:800; cursor:pointer; font-family:'Cairo',sans-serif;">👁️ التفاصيل</button>
                                ${stKey !== 'cancelled' ? `
                                    <button type="button" onclick="BayanOnlineOrders.openOrderDetails('${key}', true)" style="background:#059669; color:white; border:none; padding:5px 10px; border-radius:7px; font-size:0.78rem; font-weight:800; cursor:pointer; font-family:'Cairo',sans-serif;">🧾 ${isConverted ? 'تحويل مرة أخرى' : 'تحويل لفاتورة'}</button>
                                ` : ''}
                                ${!isConverted ? `<button type="button" onclick="BayanOnlineOrders.deleteOrdersByKeys(['${key}'])" style="background:#fee2e2; color:#dc2626; border:1px solid #fecaca; padding:5px 9px; border-radius:7px; font-size:0.76rem; font-weight:800; cursor:pointer; font-family:'Cairo',sans-serif;" title="حذف الطلب نهائياً من الشاشة والسحابة">🗑️</button>` : ''}
                            </div>
                        </td>
                    </tr>
                `;
            }).join('');
            this._syncSelectionUi(filtered);
        },

        _syncSelectionUi(filteredList) {
            const selSet = this._selectedKeys || (this._selectedKeys = new Set());
            const bulkBtn = document.getElementById('ooBulkDeleteBtn');
            if (bulkBtn) {
                bulkBtn.style.display = selSet.size > 0 ? 'inline-flex' : 'none';
                bulkBtn.textContent = `🗑️ حذف المحدد (${selSet.size})`;
            }
            const allChk = document.getElementById('ooSelectAllChk');
            if (allChk) {
                const list = Array.isArray(filteredList) ? filteredList : [];
                allChk.checked = list.length > 0 && list.every(o => selSet.has(String(o.firestoreId || o.id)));
            }
        },

        toggleOrderSelect(key, checked) {
            const selSet = this._selectedKeys || (this._selectedKeys = new Set());
            if (checked) selSet.add(String(key));
            else selSet.delete(String(key));
            this.renderTable();
        },

        toggleSelectAll(checked) {
            const selSet = this._selectedKeys || (this._selectedKeys = new Set());
            this.orders.forEach(o => {
                const k = String(o.firestoreId || o.id);
                if (checked) selSet.add(k);
                else selSet.delete(k);
            });
            this.renderTable();
        },

        selectCancelledOrders() {
            const selSet = this._selectedKeys || (this._selectedKeys = new Set());
            const cancelled = this.orders.filter(o => o.status === 'cancelled');
            if (!cancelled.length) {
                if (typeof showToast === 'function') showToast('لا توجد طلبات ملغية حالياً', 'info');
                return;
            }
            cancelled.forEach(o => selSet.add(String(o.firestoreId || o.id)));
            this.renderTable();
            if (typeof showToast === 'function') showToast(`تم تحديد ${cancelled.length} طلب ملغي`, 'success');
        },

        deleteSelectedOrders() {
            const selSet = this._selectedKeys || (this._selectedKeys = new Set());
            const keys = Array.from(selSet);
            if (!keys.length) return;
            this.deleteOrdersByKeys(keys);
        },

        async deleteOrdersByKeys(keys) {
            if (!Array.isArray(keys) || !keys.length) return;
            const requestedKeys = keys.map(String);
            const convertedKeys = requestedKeys.filter(k => {
                const o = this.orders.find(x => String(x.firestoreId || x.id) === k);
                return o && (o.posInvoiceNo || o.status === 'confirmed');
            });
            if (convertedKeys.length) {
                if (typeof showToast === 'function') showToast('⚠️ لا يمكن حذف طلب تم تحويله إلى فاتورة بيع!', 'warning');
                keys = requestedKeys.filter(k => !convertedKeys.includes(k));
                if (!keys.length) return;
            }
            if (!confirm(`هل تريد حذف ${keys.length} طلب من طلبات الأونلاين والسحابة؟`)) return;
            const keySet = new Set(keys.map(String));
            const selSet = this._selectedKeys || (this._selectedKeys = new Set());
            keys.forEach(k => selSet.delete(String(k)));
            this.orders = this.orders.filter(o => !keySet.has(String(o.firestoreId || o.id)));
            this._saveCachedOrders();
            this._updateBadges();
            this.renderTable();

            try {
                const db = this.getDb();
                const shopId = this.getShopId();
                if (db && shopId) {
                    const colRef = db.collection('shops').doc(shopId).collection('orders');
                    const nowIso = new Date().toISOString();
                    for (let i = 0; i < keys.length; i += 450) {
                        const batch = db.batch();
                        keys.slice(i, i + 450).forEach(id => {
                            batch.update(colRef.doc(String(id)), { isDeleted: true, deletedAt: nowIso });
                        });
                        await batch.commit();
                    }
                }
                if (typeof showToast === 'function') showToast(`✅ تم حذف ${keys.length} طلب بنجاح!`, 'success');
            } catch (e) {
                console.warn('Online order delete error:', e);
                if (typeof showToast === 'function') showToast('⚠️ تم الحذف محلياً، تعذر التحديث السحابي لبعض الطلبات.', 'warning');
            }
        },

        // 🛡️ إعادة التحقق الصارم من أسعار الأصناف والخصومات والكوبون والإجمالي مقابل بيانات الكاشير الرسمية (POS)
        verifyOrderPricingAgainstPOS(order) {
            const items = Array.isArray(order && order.items) ? order.items : [];
            const bd = this._getOrderMoneyBreakdown(order);
            const issues = [];
            const verifiedItems = [];

            let submittedItemsSub = 0;
            let verifiedItemsSub = 0;
            let unmatchedCount = 0;
            let hasPriceMismatch = false;

            items.forEach((it) => {
                const match = this.matchOrderItemToPOS(it);
                const qty = parseFloat(it && it.qty);
                const submittedPrice = parseFloat(it && it.price);
                const validQty = Number.isFinite(qty) && qty > 0 ? qty : 1;
                const safeSubmittedPrice = Number.isFinite(submittedPrice) ? submittedPrice : 0;

                if (!Number.isFinite(qty) || qty <= 0) {
                    issues.push(`كمية غير صالحة للصنف "${(it && it.name) || 'غير محدد'}"`);
                    hasPriceMismatch = true;
                }
                if (!Number.isFinite(submittedPrice) || submittedPrice < 0) {
                    issues.push(`سعر سالب أو غير صالح للصنف "${(it && it.name) || 'غير محدد'}"`);
                    hasPriceMismatch = true;
                }

                let posUnitPrice = null;
                if (match.matched && match.product) {
                    const varPrice = match.variant && parseFloat(match.variant.price);
                    const prodPrice = parseFloat(match.product.price);
                    posUnitPrice = (Number.isFinite(varPrice) && varPrice > 0)
                        ? varPrice
                        : (Number.isFinite(prodPrice) ? prodPrice : 0);
                } else {
                    unmatchedCount++;
                }

                const effectiveUnitPrice = (posUnitPrice !== null) ? posUnitPrice : Math.max(0, safeSubmittedPrice);
                const itemMismatch = (posUnitPrice !== null) && Math.abs(safeSubmittedPrice - posUnitPrice) > 0.01;
                if (itemMismatch) {
                    hasPriceMismatch = true;
                    issues.push(`اختلاف سعر "${(it && it.name) || (match.product && match.product.name) || 'صنف'}": بالطلب ${safeSubmittedPrice.toFixed(2)} ج.م مقابل سعر الكاشير ${posUnitPrice.toFixed(2)} ج.م`);
                }

                submittedItemsSub += Math.max(0, safeSubmittedPrice) * validQty;
                verifiedItemsSub += effectiveUnitPrice * validQty;

                verifiedItems.push({
                    rawItem: it,
                    match,
                    qty: validQty,
                    submittedPrice: safeSubmittedPrice,
                    posUnitPrice,
                    verifiedUnitPrice: effectiveUnitPrice,
                    hasPriceMismatch: itemMismatch
                });
            });

            const submittedSubtotalField = (order && order.subtotal !== undefined && order.subtotal !== null && order.subtotal !== '')
                ? parseFloat(order.subtotal)
                : submittedItemsSub;
            const safeSubField = Number.isFinite(submittedSubtotalField) ? submittedSubtotalField : 0;
            if (safeSubField < -0.01 || Math.abs(safeSubField - verifiedItemsSub) > 0.5) {
                hasPriceMismatch = true;
                if (Math.abs(safeSubField - submittedItemsSub) > 0.5 || safeSubField < 0) {
                    issues.push(`اختلاف المجموع الفرعي: بالطلب ${safeSubField.toFixed(2)} ج.م مقابل المحسوب ${verifiedItemsSub.toFixed(2)} ج.م`);
                }
            }

            const rawDisc = bd.rawDisc;
            const rawShip = bd.rawShip;
            let verifiedDiscount = rawDisc;
            let couponMismatch = false;
            const couponCode = String((order && order.couponCode) || '').trim().toUpperCase();

            if (rawDisc < -0.01 || rawShip < -0.01) {
                hasPriceMismatch = true;
                issues.push('قيمة خصم أو شحن سالبة غير صالحة');
            }
            if (rawDisc > verifiedItemsSub + 0.01) {
                couponMismatch = true;
                verifiedDiscount = 0;
                issues.push(`قيمة الخصم (${rawDisc.toFixed(2)} ج.م) تتجاوز إجمالي الأصناف (${verifiedItemsSub.toFixed(2)} ج.م)`);
            }

            if (couponCode) {
                const couponsMap = (this._couponsMap instanceof Map) ? this._couponsMap : new Map();
                const couponDoc = couponsMap.get(couponCode);
                if (this._couponsLoaded && !couponDoc) {
                    couponMismatch = true;
                    verifiedDiscount = 0;
                    issues.push(`الكوبون "${couponCode}" غير موجود في كوبونات المتجر المعتمدة`);
                } else if (couponDoc) {
                    if (couponDoc.active === false) {
                        couponMismatch = true;
                        verifiedDiscount = 0;
                        issues.push(`الكوبون "${couponCode}" معطّل وغير مفعّل`);
                    }
                    const orderTs = order && order.date ? new Date(order.date).getTime() : Date.now();
                    if (couponDoc.expireAt && Number.isFinite(orderTs) && new Date(couponDoc.expireAt).getTime() < orderTs) {
                        couponMismatch = true;
                        verifiedDiscount = 0;
                        issues.push(`الكوبون "${couponCode}" منتهي الصلاحية`);
                    }
                    const docVal = parseFloat(couponDoc.value) || 0;
                    const docType = String(couponDoc.type || 'fixed');
                    const ordVal = parseFloat(order.couponValue);
                    if ((order.couponType && String(order.couponType) !== docType) || (Number.isFinite(ordVal) && Math.abs(ordVal - docVal) > 0.01)) {
                        couponMismatch = true;
                        issues.push(`بيانات الكوبون "${couponCode}" بالطلب لا تطابق القيمة الرسمية (${docType === 'percent' ? docVal + '%' : docVal + ' ج.م'})`);
                    }
                    const minOrder = parseFloat(couponDoc.minOrder) || 0;
                    if (minOrder > 0 && verifiedItemsSub + 0.01 < minOrder) {
                        couponMismatch = true;
                        verifiedDiscount = 0;
                        issues.push(`إجمالي الطلب (${verifiedItemsSub.toFixed(2)}) أقل من الحد الأدنى للكوبون (${minOrder.toFixed(2)})`);
                    }
                    const expectedCouponDisc = (docType === 'percent')
                        ? Math.round(verifiedItemsSub * (Math.max(0, Math.min(100, docVal)) / 100))
                        : Math.min(verifiedItemsSub, Math.max(0, docVal));
                    const totalQtyAll = verifiedItems.reduce((s, vi) => s + vi.qty, 0);
                    if (!couponMismatch && rawDisc > expectedCouponDisc + 0.5 && (items.length === 1 && totalQtyAll <= 1)) {
                        couponMismatch = true;
                        verifiedDiscount = expectedCouponDisc;
                        issues.push(`الخصم المطبق (${rawDisc.toFixed(2)} ج.م) أكبر من قيمة الكوبون الفعلية (${expectedCouponDisc.toFixed(2)} ج.م)`);
                    }
                } else {
                    const ordVal = parseFloat(order.couponValue) || 0;
                    if (order.couponType === 'percent' && (ordVal < 0 || ordVal > 100)) {
                        couponMismatch = true;
                        verifiedDiscount = 0;
                        issues.push(`نسبة خصم كوبون غير صالحة (${ordVal}%)`);
                    }
                }
            } else if (rawDisc > 0) {
                const totalQtyAll = verifiedItems.reduce((s, vi) => s + vi.qty, 0);
                if (items.length === 1 && totalQtyAll <= 1 && rawDisc > 0.5) {
                    couponMismatch = true;
                    verifiedDiscount = 0;
                    issues.push(`خصم غير مبرر (${rawDisc.toFixed(2)} ج.م) بدون كوبون أو عرض كميات`);
                }
            }

            if (couponMismatch) hasPriceMismatch = true;

            const safeVerifiedDiscount = Math.max(0, Math.min(verifiedItemsSub, verifiedDiscount));
            const verifiedNetProducts = Math.max(0, verifiedItemsSub - safeVerifiedDiscount);
            const verifiedTotalWithShip = verifiedNetProducts + Math.max(0, rawShip);
            const verifiedCodDue = bd.isPrepaid ? verifiedNetProducts : verifiedTotalWithShip;

            if ((order && order.grandTotal !== undefined && (parseFloat(order.grandTotal) || 0) < -0.01) || Math.abs(bd.codDue - verifiedCodDue) > 0.5) {
                hasPriceMismatch = true;
                issues.push(`عدم تطابق الإجمالي المستحق: المرسل ${(bd.codDue).toFixed(2)} ج.م مقابل المحسوب بالـ POS ${verifiedCodDue.toFixed(2)} ج.م`);
            }

            return {
                hasMismatch: hasPriceMismatch,
                couponMismatch,
                unmatchedCount,
                issues,
                verifiedItems,
                submittedItemsSub,
                verifiedItemsSub,
                submittedDiscount: rawDisc,
                verifiedDiscount: safeVerifiedDiscount,
                shippingFee: Math.max(0, rawShip),
                verifiedNetProducts,
                verifiedTotalWithShip,
                verifiedCodDue,
                submittedCodDue: bd.codDue,
                totalDiff: bd.codDue - verifiedCodDue
            };
        },

        _getOrderMoneyBreakdown(order) {
            const items = Array.isArray(order && order.items) ? order.items : [];
            const rawSub = parseFloat(order && order.subtotal) || items.reduce((s, it) => s + ((parseFloat(it.price) || 0) * (parseFloat(it.qty) || 1)), 0);
            const rawDisc = parseFloat(order && order.discountAmount) || 0;
            const rawShip = parseFloat(order && (order.deliveryFee ?? order.shippingFee)) || 0;
            const netProducts = Math.max(0, rawSub - rawDisc);
            const totalWithShip = Math.max(0, netProducts + rawShip);
            const rawGrand = (order && order.grandTotal !== undefined && order.grandTotal !== null && order.grandTotal !== '')
                ? (parseFloat(order.grandTotal) || 0)
                : totalWithShip;
            const explicitPrepaid = Boolean(order && (order.isPrepaidShipping || (parseFloat(order.prepaidShipping) || 0) > 0));
            const inferredPrepaid = rawShip > 0 && Math.abs(rawGrand - netProducts) < 0.01 && totalWithShip > rawGrand + 0.01;
            const isPrepaid = explicitPrepaid || inferredPrepaid;
            const prepaidShip = isPrepaid
                ? ((order && parseFloat(order.prepaidShipping) > 0) ? parseFloat(order.prepaidShipping) : rawShip)
                : 0;
            const codDue = isPrepaid
                ? ((order && order.codDueAmount !== undefined && order.codDueAmount !== null && order.codDueAmount !== '') ? Math.max(0, parseFloat(order.codDueAmount) || 0) : Math.max(0, totalWithShip - prepaidShip))
                : rawGrand;
            return { rawSub, rawDisc, rawShip, netProducts, totalWithShip, rawGrand, isPrepaid, prepaidShip, codDue };
        },

        openOrderDetails(orderKey) {
            const order = this.orders.find(o => String(o.firestoreId || o.id) === String(orderKey));
            if (!order) return;

            const oldModal = document.getElementById('onlineOrderDetailsModal');
            if (oldModal) oldModal.remove();

            const items = Array.isArray(order.items) ? order.items : [];
            const isConverted = Boolean(order.posInvoiceNo || order.status === 'confirmed');
            const stMeta = STATUS_META[order.status || 'new'] || STATUS_META.new;
            const pv = this.verifyOrderPricingAgainstPOS(order);

            const itemRowsHtml = items.map((it, idx) => {
                const vItem = pv.verifiedItems[idx] || {};
                const match = vItem.match || this.matchOrderItemToPOS(it);
                let stockTag = '';
                if (!match.matched) {
                    stockTag = '<span style="background:#fee2e2; color:#991b1b; padding:2px 7px; border-radius:6px; font-size:0.74rem; font-weight:800;">⚠️ غير مربوط بالـ POS</span>';
                } else if (!match.enoughStock) {
                    stockTag = `<span style="background:#fef3c7; color:#92400e; padding:2px 7px; border-radius:6px; font-size:0.74rem; font-weight:800;">⚠️ رصيد غير كافٍ (${match.availableStock})</span>`;
                } else {
                    stockTag = `<span style="background:#dcfce7; color:#166534; padding:2px 7px; border-radius:6px; font-size:0.74rem; font-weight:800;">✅ متوفر (${match.availableStock})</span>`;
                }
                const subPrice = parseFloat(it.price) || 0;
                const priceCellHtml = vItem.hasPriceMismatch && vItem.posUnitPrice !== null
                    ? `<div style="color:#dc2626; text-decoration:line-through; font-size:0.78rem;">${subPrice.toFixed(2)}</div><div style="color:#059669; font-weight:900;">${vItem.posUnitPrice.toFixed(2)} (POS)</div>`
                    : `${subPrice.toFixed(2)}`;
                return `
                    <tr style="border-bottom:1px solid #e2e8f0; ${vItem.hasPriceMismatch ? 'background:#fef2f2;' : ''}">
                        <td style="padding:8px; text-align:center;">${idx + 1}</td>
                        <td style="padding:8px; font-weight:800;">${this._esc(it.name)}</td>
                        <td class="col-variant-size" style="padding:8px; text-align:center;">${this._esc(it.size || '-')}</td>
                        <td class="col-variant-color" style="padding:8px; text-align:center;">${this._esc(it.color || '-')}</td>
                        <td style="padding:8px; text-align:center; font-weight:900;">${parseFloat(it.qty) || 1}</td>
                        <td style="padding:8px; text-align:center;">${priceCellHtml}</td>
                        <td style="padding:8px; text-align:center;">${stockTag}</td>
                    </tr>
                `;
            }).join('');

            const pricingWarningHtml = pv.hasMismatch ? `
                <div style="background:#fef2f2; border:2px solid #f87171; border-radius:12px; padding:12px 14px; margin-bottom:14px; color:#7f1d1d;">
                    <div style="font-weight:900; font-size:0.95rem; margin-bottom:6px;">🚨 تحذير أمان: اختلاف في الأسعار أو الخصم عن تسعير الكاشير الرسمي (POS)</div>
                    <ul style="margin:0 0 8px 0; padding-right:18px; font-size:0.84rem; font-weight:700;">
                        ${pv.issues.map(msg => `<li>${this._esc(msg)}</li>`).join('')}
                    </ul>
                    <div style="font-size:0.84rem; font-weight:900; color:#991b1b;">
                        ✅ المستحق الفعلي وفق أسعار الكاشير: <span>${pv.verifiedCodDue.toFixed(2)} ج.م</span>
                        (بدلاً من المرسل: <span>${pv.submittedCodDue.toFixed(2)} ج.م</span>)
                    </div>
                </div>
            ` : '';

            const bd = this._getOrderMoneyBreakdown(order);
            const rawSub = bd.rawSub;
            const rawDisc = bd.rawDisc;
            const rawShip = bd.rawShip;
            const totalWithShip = bd.totalWithShip;
            const codDue = bd.codDue;
            const cTypeLabel = order.couponCode
                ? (order.couponType === 'percent' ? `نسبة ${order.couponValue || ''}%` : 'خصم نقدي ثابت')
                : (rawDisc > 0 ? 'خصم عرض كميات' : '');
            const couponSummaryText = (order.couponCode || rawDisc > 0)
                ? `<span style="color:#dc2626; font-weight:900;">${this._esc(order.couponCode || 'عرض خاص')} (${this._esc(cTypeLabel)}) — خصم ${rawDisc.toFixed(2)} ج.م</span>`
                : 'لا يوجد';
            const keyEsc = this._esc(order.firestoreId || order.id);
            const modal = document.createElement('div');
            modal.id = 'onlineOrderDetailsModal';
            modal.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.75); z-index:999999; display:flex; align-items:center; justify-content:center; padding:16px; direction:rtl; font-family:Cairo,sans-serif;';
            modal.innerHTML = `
                <div style="background:white; border-radius:18px; width:780px; max-width:96vw; max-height:90vh; overflow:auto; padding:22px; box-shadow:0 25px 60px rgba(0,0,0,0.4);">
                    <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1.5px solid #e2e8f0; padding-bottom:12px; margin-bottom:14px;">
                        <div style="display:flex; align-items:center; gap:10px;">
                            <h3 style="margin:0; font-size:1.2rem; font-weight:900; color:#0f172a;">📦 تفاصيل طلب أونلاين #${this._esc(order.seqId || order.orderNumber || order.id)}</h3>
                            <span style="background:${stMeta.bg}; color:${stMeta.color}; border:1px solid ${stMeta.border}; padding:3px 10px; border-radius:999px; font-size:0.78rem; font-weight:900;">${stMeta.icon} ${stMeta.label}</span>
                        </div>
                        <button type="button" onclick="document.getElementById('onlineOrderDetailsModal').remove()" style="background:#f1f5f9; border:none; width:34px; height:34px; border-radius:10px; font-weight:900; cursor:pointer;">✕</button>
                    </div>

                    <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; background:#f8fafc; padding:14px; border-radius:12px; border:1px solid #e2e8f0; margin-bottom:14px; font-size:0.88rem;">
                        <div><b>👤 العميل:</b> ${this._esc(order.customerName || '-')}</div>
                        <div><b>📱 الموبايل:</b> ${this._esc(order.phone1 || '-')} ${order.phone2 ? ' / ' + this._esc(order.phone2) : ''}</div>
                        <div><b>📍 المحافظة:</b> ${this._esc(order.city || '-')}</div>
                        <div><b>🏠 العنوان:</b> ${this._esc(order.address || '-')}</div>
                        <div><b>🎟️ الكوبون ونوع الخصم:</b> ${couponSummaryText}</div>
                        <div><b>🚚 مصاريف الشحن:</b> ${rawShip.toFixed(2)} ج.م</div>
                        ${order.notes ? `<div style="grid-column:1/-1; color:#92400e; background:#fffbeb; padding:8px 10px; border-radius:8px; border:1px solid #fde68a;"><b>📝 ملاحظات العميل:</b> ${this._esc(order.notes)}</div>` : ''}
                    </div>

                    <table style="width:100%; border-collapse:collapse; font-size:0.86rem; margin-bottom:16px;">
                        <thead style="background:#0f172a; color:white;">
                            <tr>
                                <th style="padding:8px;">م</th>
                                <th style="padding:8px; text-align:right;">الصنف</th>
                                <th class="col-variant-size" style="padding:8px;">المقاس</th>
                                <th class="col-variant-color" style="padding:8px;">اللون</th>
                                <th style="padding:8px;">الكمية</th>
                                <th style="padding:8px;">السعر</th>
                                <th style="padding:8px;">حالة المخزون (POS)</th>
                            </tr>
                        </thead>
                        <tbody>${itemRowsHtml}</tbody>
                    </table>

                    ${pricingWarningHtml}

                    <div style="background:#ecfdf5; border:1.5px solid #a7f3d0; padding:14px 16px; border-radius:12px; margin-bottom:16px; display:flex; flex-direction:column; gap:6px;">
                        <div style="display:flex; justify-content:space-between; font-size:0.88rem; color:#334155; font-weight:800;">
                            <span>إجمالي الأصناف (قبل الخصم):</span>
                            <span>${rawSub.toFixed(2)} ج.م</span>
                        </div>
                        ${rawDisc > 0 ? `
                        <div style="display:flex; justify-content:space-between; font-size:0.88rem; color:#dc2626; font-weight:900;">
                            <span>➖ خصم الكوبون (${this._esc(order.couponCode || 'عرض')} - ${this._esc(cTypeLabel)}):</span>
                            <span>- ${rawDisc.toFixed(2)} ج.م</span>
                        </div>` : ''}
                        <div style="display:flex; justify-content:space-between; font-size:0.88rem; color:#334155; font-weight:800;">
                            <span>➕ مصاريف الشحن:</span>
                            <span>${rawShip.toFixed(2)} ج.م</span>
                        </div>
                        ${bd.isPrepaid ? `
                        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; border-top:1px dashed #a7f3d0; padding-top:7px; margin-top:2px; font-size:0.9rem; font-weight:900; color:#0f172a;">
                            <span>🧾 إجمالي الفاتورة شامل الشحن (${rawSub.toFixed(0)}${rawDisc > 0 ? ' - ' + rawDisc.toFixed(0) : ''}${rawShip > 0 ? ' + ' + rawShip.toFixed(0) : ''}):</span>
                            <span>${totalWithShip.toFixed(2)} ج.م</span>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; background:#fffbeb; border:1px solid #fde68a; border-radius:8px; padding:6px 10px; font-size:0.88rem; font-weight:900; color:#b45309;">
                            <span>💳 مدفوع مصاريف الشحن مقدماً (يُخصم من الاستلام):</span>
                            <span>- ${bd.prepaidShip.toFixed(2)} ج.م</span>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; border-top:1.5px dashed #6ee7b7; padding-top:8px; margin-top:2px;">
                            <span style="font-weight:900; color:#065f46;">💵 المطلوب تحصيله عند الاستلام (COD):</span>
                            <span style="font-size:1.35rem; font-weight:950; color:#047857;">${codDue.toFixed(2)} ج.م</span>
                        </div>
                        ` : `
                        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; border-top:1.5px dashed #6ee7b7; padding-top:8px; margin-top:2px;">
                            <span style="font-weight:900; color:#065f46;">💵 الإجمالي النهائي بعد الخصم والشحن (${rawSub.toFixed(0)}${rawDisc > 0 ? ' - ' + rawDisc.toFixed(0) : ''}${rawShip > 0 ? ' + ' + rawShip.toFixed(0) : ''}):</span>
                            <span style="font-size:1.35rem; font-weight:950; color:#047857;">${codDue.toFixed(2)} ج.م</span>
                        </div>
                        `}
                    </div>

                    ${isConverted ? `
                        <div style="background:#dcfce7; color:#166534; padding:10px 14px; border-radius:10px; font-weight:900; text-align:center; margin-bottom:14px;">
                            ✅ تم تحويل هذا الطلب مسبقاً إلى فاتورة بيع رقم #${this._esc(order.posInvoiceNo || '-')}.
                        </div>
                    ` : ''}
                    ${order.status === 'cancelled' ? `
                        <div style="background:#fee2e2; color:#991b1b; padding:10px 14px; border-radius:10px; font-weight:900; text-align:center; margin-bottom:14px;">
                            ❌ هذا الطلب ملغي ولا يمكن تحويله إلى فاتورة.
                        </div>
                    ` : `
                        <div style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:14px;">
                            <button type="button" onclick="BayanOnlineOrders.openOrderInPOS('${keyEsc}')" style="flex:1; background:#0284c7; color:white; border:none; padding:11px 16px; border-radius:10px; font-weight:900; cursor:pointer; font-family:'Cairo',sans-serif;">🖥️ فتح في شاشة الكاشير (POS) جاهزة</button>
                            <button type="button" onclick="BayanOnlineOrders.convertOrderDirectToInvoice('${keyEsc}')" style="flex:1; background:#059669; color:white; border:none; padding:11px 16px; border-radius:10px; font-weight:900; cursor:pointer; font-family:'Cairo',sans-serif;">⚡ تأكيد وحفظ كفاتورة بيع مباشرة</button>
                        </div>
                    `}

                    ${isConverted ? '' : `<div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:flex-end; border-top:1px solid #e2e8f0; padding-top:12px;">
                        <button type="button" onclick="BayanOnlineOrders.updateOrderStatus('${keyEsc}', 'processing')" style="background:#e0f2fe; color:#0369a1; border:1px solid #7dd3fc; padding:7px 12px; border-radius:8px; font-weight:800; cursor:pointer; font-family:'Cairo',sans-serif;">📦 قيد التجهيز</button>
                        <button type="button" onclick="BayanOnlineOrders.updateOrderStatus('${keyEsc}', 'shipped')" style="background:#ede9fe; color:#6d28d9; border:1px solid #c4b5fd; padding:7px 12px; border-radius:8px; font-weight:800; cursor:pointer; font-family:'Cairo',sans-serif;">🚚 تم الشحن</button>
                        <button type="button" onclick="BayanOnlineOrders.updateOrderStatus('${keyEsc}', 'cancelled')" style="background:#fee2e2; color:#991b1b; border:1px solid #fca5a5; padding:7px 12px; border-radius:8px; font-weight:800; cursor:pointer; font-family:'Cairo',sans-serif;">❌ إلغاء الطلب</button>
                    </div>`}
                </div>
            `;
            document.body.appendChild(modal);
        },

        _isOrderConverted(order) {
            return Boolean(order && (order.posInvoiceNo || order.status === 'confirmed'));
        },

        _confirmReconvertOrder(order) {
            if (!this._isOrderConverted(order)) return true;
            return typeof confirm === 'function'
                ? confirm('الطلب ده اتحول قبل كده واتباع، هل تريد تحويله مرة أخرى؟')
                : false;
        },

        async updateOrderStatus(orderKey, newStatus, extraFields = {}, options = {}) {
            const order = this.orders.find(o => String(o.firestoreId || o.id) === String(orderKey));
            if (!order) return false;
            if (this._isOrderConverted(order) && newStatus !== 'confirmed') {
                if (typeof showToast === 'function') showToast('⚠️ لا يمكن إلغاء أو تغيير حالة طلب تم تحويله إلى فاتورة بيع!', 'warning');
                return false;
            }
            order.status = newStatus;
            Object.assign(order, extraFields);
            this._saveCachedOrders();
            this._updateBadges();
            this.renderTable();

            const modal = document.getElementById('onlineOrderDetailsModal');
            if (modal) modal.remove();

            try {
                const db = await this._ensureFirebaseReady();
                if (db && order.firestoreId) {
                    const shopId = this.getShopId();
                    await db.collection('shops').doc(shopId).collection('orders').doc(order.firestoreId).update({
                        status: newStatus,
                        updatedAt: new Date().toISOString(),
                        ...extraFields
                    });
                }
                if (!options.silent && typeof showToast === 'function') showToast('✅ تم تحديث حالة الطلب بنجاح!', 'success');
                return true;
            } catch (_) {
                if (!options.silent && typeof showToast === 'function') showToast('⚠️ تم تحديث الحالة محلياً (غير متصل بالسحابة حالياً)', 'warning');
                return false;
            }
        },

        // 1️⃣ فتح الطلب في شاشة الكاشير (POS) جاهزة للمراجعة والطباعة
        openOrderInPOS(orderKey) {
            const order = this.orders.find(o => String(o.firestoreId || o.id) === String(orderKey));
            if (!order) return;
            if (order.status === 'cancelled') {
                if (typeof showToast === 'function') showToast('⚠️ هذا الطلب ملغي ولا يمكن تحويله إلى فاتورة!', 'warning');
                return;
            }
            if (!this._confirmReconvertOrder(order)) return;

            const pv = this.verifyOrderPricingAgainstPOS(order);
            if (pv.hasMismatch && typeof confirm === 'function') {
                const summaryIssues = pv.issues.slice(0, 4).join('\n• ');
                const proceed = confirm(
                    `⚠️ تحذير: تم رصد اختلاف في أسعار أو خصم الطلب #${order.seqId || order.id} عن أسعار الكاشير:\n\n• ${summaryIssues}\n\n` +
                    `الإجمالي بالطلب: ${pv.submittedCodDue.toFixed(2)} ج.م — المحسوب بالكاشير: ${pv.verifiedCodDue.toFixed(2)} ج.م\n\n` +
                    `سيتم تحميل الأصناف بأسعار الكاشير الرسمية للمراجعة. هل تريد المتابعة؟`
                );
                if (!proceed) return;
            }

            const modal = document.getElementById('onlineOrderDetailsModal');
            if (modal) modal.remove();

            if (typeof switchSection === 'function') switchSection('sales');
            setTimeout(() => {
                if (typeof window.cart === 'undefined') window.cart = [];
                window.cart.length = 0;

                const items = Array.isArray(order.items) ? order.items : [];
                items.forEach((it, idx) => {
                    const m = this.matchOrderItemToPOS(it);
                    const p = m.product;
                    const verifiedRow = pv.verifiedItems[idx];
                    const verifiedPrice = verifiedRow
                        ? verifiedRow.verifiedUnitPrice
                        : ((m.variant && parseFloat(m.variant.price) > 0) ? parseFloat(m.variant.price) : (p ? (parseFloat(p.price) || 0) : (parseFloat(it.price) || 0)));
                    window.cart.push({
                        id: p ? p.id : (it.pos_id || Date.now() + Math.random()),
                        name: p ? p.name : it.name,
                        code: p ? (p.code || p.barcode || p.id) : (it.barcode || ''),
                        barcode: (m.variant && m.variant.barcode) || (p && p.barcode) || it.barcode || '',
                        size: (m.variant && m.variant.size) || it.size || '',
                        color: (m.variant && m.variant.color) || it.color || '',
                        selectedSize: (m.variant && m.variant.size) || it.size || '',
                        selectedColor: (m.variant && m.variant.color) || it.color || '',
                        qty: verifiedRow ? verifiedRow.qty : (parseFloat(it.qty) || 1),
                        price: verifiedPrice,
                        cost: (m.variant && parseFloat(m.variant.cost)) || (p ? parseFloat(p.cost) : 0) || 0,
                        unit: (p && p.unit) || 'قطعة',
                        unitFactor: 1
                    });
                });

                const custInp = document.getElementById('customerName');
                if (custInp) custInp.value = order.customerName || 'عميل أونلاين';
                const bdNotes = this._getOrderMoneyBreakdown(order);
                const notesInp = document.getElementById('salesNotes');
                if (notesInp) notesInp.value = `طلب أونلاين #${order.id} | ${order.city || ''} - ${order.address || ''} | ${order.phone1 || ''}${bdNotes.isPrepaid ? ` | شحن مدفوع مقدماً (-${bdNotes.prepaidShip.toFixed(0)} ج.م) والمطلوب عند الاستلام ${pv.verifiedCodDue.toFixed(0)} ج.م` : ''}${pv.hasMismatch ? ' | [تم التحقق بأسعار POS الرسمية]' : ''}`;

                // 🎯 ربط خصم الكوبون المعتمد ومصاريف الشحن غير المدفوعة مقدماً تلقائياً في شاشة البيع
                const discInputEl = document.getElementById('discountInput');
                const discTypeEl = document.getElementById('discountType');
                const discReasonEl = document.getElementById('discountReason');
                const verifiedDisc = Math.max(0, parseFloat(pv.verifiedDiscount) || 0);
                if (discTypeEl) discTypeEl.value = 'val';
                if (discInputEl) discInputEl.value = verifiedDisc > 0 ? Number(verifiedDisc.toFixed(2)) : 0;
                if (discReasonEl) discReasonEl.value = verifiedDisc > 0
                    ? (order.couponCode ? `كوبون أونلاين (${order.couponCode})` : 'خصم طلب أونلاين')
                    : '';

                const taxInputEl = document.getElementById('taxInput');
                const taxTypeEl = document.getElementById('taxType');
                const taxReasonEl = document.getElementById('taxReason');
                const effectiveShipping = bdNotes.isPrepaid
                    ? Math.max(0, (parseFloat(pv.shippingFee) || 0) - (parseFloat(bdNotes.prepaidShip) || 0))
                    : Math.max(0, parseFloat(pv.shippingFee) || 0);
                if (taxTypeEl) taxTypeEl.value = 'val';
                if (taxInputEl) taxInputEl.value = effectiveShipping > 0 ? Number(effectiveShipping.toFixed(2)) : 0;
                if (taxReasonEl) taxReasonEl.value = effectiveShipping > 0 ? 'مصاريف شحن أونلاين' : '';

                window._pendingOnlineOrderForPos = {
                    firestoreId: order.firestoreId || order.id,
                    id: order.id,
                    pricingMismatch: pv.hasMismatch ? pv : null,
                    lastSavedInvoiceId: window._lastSavedSalesInvoiceId || null
                };
                if (typeof renderCart === 'function') renderCart();
                if (typeof updateTotal === 'function') updateTotal();
                if (typeof showToast === 'function') {
                    if (pv.hasMismatch) {
                        showToast(`⚠️ تنبيه: تم تحميل طلب #${order.id} بأسعار POS الرسمية لوجود فرق سعر/خصم عن الطلب!`, 'warning', 7000);
                    } else {
                        showToast(`🛒 تم تحميل طلب أونلاين #${order.id} في شاشة الكاشير بنجاح!`, 'success');
                    }
                }
            }, 120);
        },

        // 2️⃣ تأكيد وحفظ كفاتورة بيع مباشرة في SQLite وخصم من FashionStockEngine
        _convertingOrders: new Set(),
        async convertOrderDirectToInvoice(orderKey) {
            const lockKey = String(orderKey || '');
            if (!lockKey || this._convertingOrders.has(lockKey)) return;
            const order = this.orders.find(o => String(o.firestoreId || o.id) === lockKey);
            if (!order) return;
            if (order.status === 'cancelled') {
                if (typeof showToast === 'function') showToast('⚠️ هذا الطلب ملغي ولا يمكن تحويله إلى فاتورة!', 'warning');
                return;
            }
            if (!this._confirmReconvertOrder(order)) return;

            const pv = this.verifyOrderPricingAgainstPOS(order);

            // فحص المخزون قبل أي خصم، مع تجميع السطور المكررة لنفس الصنف/المقاس/اللون
            const stockNeeds = new Map();
            const stockIssues = [];
            (Array.isArray(order.items) ? order.items : []).forEach((it, idx) => {
                const m = this.matchOrderItemToPOS(it);
                const qty = pv.verifiedItems[idx] ? pv.verifiedItems[idx].qty : (parseFloat(it.qty) || 1);
                const hasVariants = Boolean(m.product && Array.isArray(m.product.variants) && m.product.variants.length);
                if (!m.matched || !m.product || !window.FashionStockEngine || (hasVariants && !m.variant)) {
                    stockIssues.push(`${it.name || 'صنف'}: غير مربوط بالمخزون`);
                    return;
                }
                const variantKey = m.variant
                    ? String(m.variant.barcode || `${m.variant.size || ''}|${m.variant.color || ''}`)
                    : '';
                const key = `${m.product.id}|${variantKey}`;
                const prev = stockNeeds.get(key);
                stockNeeds.set(key, {
                    name: m.product.name || it.name || 'صنف',
                    available: parseFloat(m.availableStock) || 0,
                    required: (prev ? prev.required : 0) + qty
                });
            });
            stockNeeds.forEach(need => {
                if (need.required > need.available) {
                    stockIssues.push(`${need.name}: المطلوب ${need.required} والمتاح ${need.available}`);
                }
            });
            if (stockIssues.length) {
                const msg = '⚠️ لا يمكن تحويل الطلب لعدم كفاية المخزون:\n• ' + stockIssues.join('\n• ');
                if (typeof showCustomAlert === 'function') {
                    showCustomAlert({ type: 'warning', titleText: '⚠️ رصيد غير كافٍ', msg: msg.replace(/\n/g, '<br>') });
                } else if (typeof showToast === 'function') {
                    showToast(msg, 'warning', 7000);
                }
                return;
            }
            if (pv.hasMismatch && typeof confirm === 'function') {
                const summaryIssues = pv.issues.slice(0, 4).join('\n• ');
                const proceed = confirm(
                    `⚠️ تحذير أمان: اختلاف سعر/خصم في الطلب #${order.seqId || order.id}:\n\n• ${summaryIssues}\n\n` +
                    `الإجمالي بالطلب: ${pv.submittedCodDue.toFixed(2)} ج.م — الإجمالي الرسمي بالـ POS: ${pv.verifiedCodDue.toFixed(2)} ج.م\n\n` +
                    `سيتم اعتماد أسعار وإجمالي الـ POS الرسمي عند الحفظ. هل تريد تأكيد التحويل؟`
                );
                if (!proceed) return;
            }
            this._convertingOrders.add(lockKey);

            const activeWH = ((typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName) ? currentUser.warehouseName : 'المخزن الرئيسي').trim();
            const cashierName = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) ? currentUser.name : 'المدير';
            const invId = (typeof getNextSequence === 'function') ? getNextSequence('بيع') : ('ONL-' + Date.now().toString().slice(-6));
            const now = new Date();
            const dateISO = now.toLocaleDateString('en-CA');
            const timeStr = now.toTimeString().slice(0, 8);
            const dateDisplay = now.toLocaleString('ar-EG');

            const items = Array.isArray(order.items) ? order.items : [];
            const txRows = [];
            const modifiedProducts = new Map();

            items.forEach((it, idx) => {
                const m = this.matchOrderItemToPOS(it);
                const verifiedRow = pv.verifiedItems[idx];
                const qty = verifiedRow ? verifiedRow.qty : (parseFloat(it.qty) || 1);
                const price = verifiedRow
                    ? verifiedRow.verifiedUnitPrice
                    : ((m.variant && parseFloat(m.variant.price) > 0) ? parseFloat(m.variant.price) : (m.product ? (parseFloat(m.product.price) || 0) : (parseFloat(it.price) || 0)));
                const cost = (m.variant && parseFloat(m.variant.cost)) || (m.product ? parseFloat(m.product.cost) : 0) || 0;
                const lineTotal = qty * price;
                const lineProfit = (price - cost) * qty;
                const verifiedInvTotal = (pv.verifiedCodDue > 0 || pv.verifiedNetProducts >= 0) ? pv.verifiedCodDue : lineTotal;

                if (m.matched && m.product && window.FashionStockEngine) {
                    window.FashionStockEngine.applyMovement({
                        product: m.product,
                        variantRef: m.variant || { size: it.size || '', color: it.color || '', barcode: it.barcode || '' },
                        qtyDelta: -qty,
                        warehouseName: activeWH
                    });
                    modifiedProducts.set(m.product.id, m.product);
                }

                txRows.push({
                    id: Date.now() + idx,
                    invoiceId: String(invId),
                    dateISO,
                    time: timeStr,
                    timeISO: timeStr,
                    date: dateDisplay,
                    type: 'بيع',
                    partner: order.customerName || 'عميل أونلاين',
                    product: m.product ? m.product.name : it.name,
                    productId: m.product ? m.product.id : (it.pos_id || ''),
                    barcode: (m.variant && m.variant.barcode) || (m.product && m.product.barcode) || it.barcode || '',
                    size: (m.variant && m.variant.size) || it.size || '',
                    color: (m.variant && m.variant.color) || it.color || '',
                    qty,
                    price,
                    cost,
                    total: lineTotal,
                    profit: lineProfit,
                    paid: idx === 0 ? verifiedInvTotal : 0,
                    paidAmount: idx === 0 ? verifiedInvTotal : 0,
                    remaining: 0,
                    method: 'كاش',
                    warehouse: activeWH,
                    cashier: cashierName,
                    user: cashierName,
                    isInvoiceHead: idx === 0 ? 1 : 0,
                    invoiceGrandTotal: verifiedInvTotal,
                    notes: `طلب أونلاين #${order.id} | ${order.city || ''} - ${order.address || ''}${this._getOrderMoneyBreakdown(order).isPrepaid ? ` | شحن مدفوع مقدماً (-${this._getOrderMoneyBreakdown(order).prepaidShip.toFixed(0)} ج.م)` : ''}${pv.hasMismatch ? ' | [معتمد بتسعير POS]' : ''}`
                });
            });

            try {
                if (window.db && window.db.transactions) {
                    await window.db.transactions.bulkPut(txRows);
                }
                if (window.db && window.db.products && modifiedProducts.size > 0) {
                    const updatedProds = Array.from(modifiedProducts.values());
                    await window.db.products.bulkPut(updatedProds);
                    this.scheduleSilentStockSync(updatedProds);
                }
                txRows.forEach(r => {
                    if (typeof window.safelyMergeTransactionIntoMemory === 'function') {
                        window.safelyMergeTransactionIntoMemory(r);
                    }
                });
                if (typeof invalidateInvSummaryCache === 'function') invalidateInvSummaryCache();

                await this.updateOrderStatus(order.firestoreId || order.id, 'confirmed', {
                    posInvoiceNo: String(invId),
                    confirmedAt: new Date().toISOString()
                }, { silent: true });

                if (typeof showToast === 'function') {
                    showToast(`✅ تم تحويل الطلب #${order.seqId || order.id} وحفظه كفاتورة بيع رقم #${invId} بنجاح!`, 'success', 6000);
                }
                this.reportOnlineStoreActivity('order_converted', {
                    orderNo: order.seqId || order.orderNumber || order.id,
                    posInvoiceNo: String(invId)
                });
            } catch (err) {
                console.error('[OnlineOrders] Direct conversion error:', err);
                if (typeof showToast === 'function') showToast('❌ تعذر حفظ الفاتورة: ' + err.message, 'error');
            } finally {
                this._convertingOrders.delete(lockKey);
            }
        },

        // =========================================================================
        // 🔄 مزامنة الأصناف والأرصدة الحية من بيان POS إلى المتجر الإلكتروني (Phase 3)
        // =========================================================================
        _stockSyncQueue: new Map(),
        _stockSyncTimer: null,

        _buildStoreProductPayload(p) {
            if (!p || p.id == null) return null;
            const totalStock = (window.FashionStockEngine && typeof window.FashionStockEngine.getProductStock === 'function')
                ? window.FashionStockEngine.getProductStock(p, 'all')
                : (parseFloat(p.stock) || 0);

            const sizesSet = new Set();
            const colorsSet = new Set();
            const variantsStock = {};

            let variantsTotalSum = 0;
            let hasVariants = false;
            if (Array.isArray(p.variants) && p.variants.length > 0) {
                hasVariants = true;
                p.variants.forEach(v => {
                    if (!v) return;
                    const rawS = String(v.size || '').trim();
                    const rawC = String(v.color || '').trim();
                    const s = (rawS && rawS !== '-') ? rawS : '';
                    const c = (rawC && rawC !== '-') ? rawC : '';
                    if (s && s !== 'موحد') sizesSet.add(s);
                    if (c && c !== 'قياسي') colorsSet.add(c);
                    const vSt = Math.max(0, (window.FashionStockEngine && typeof window.FashionStockEngine.getVariantStock === 'function')
                        ? window.FashionStockEngine.getVariantStock(v, 'all')
                        : (parseFloat(v.stock) || 0));
                    const key = `${s || 'موحد'}|${c || 'قياسي'}`;
                    variantsStock[key] = (variantsStock[key] || 0) + vSt;
                    variantsTotalSum += vSt;
                });
            }

            // ضمان تطابق الرصيد الإجمالي 100% مع مجموع أرصدة المقاسات والألوان الفعلي
            const exactStock = hasVariants ? variantsTotalSum : Math.max(0, totalStock);
            const isPublished = Boolean(p.showInStore) && !p.isDeleted;
            const payload = {
                id: `pos_${p.id}`,
                pos_id: String(p.id),
                code: String(p.code || ''),
                barcode: String(p.barcode || ''),
                name: String(p.name || 'صنف'),
                category: String(p.category || 'general'),
                categoryName: String(p.category || 'تشكيلة أزياء'),
                price: parseFloat(p.price) || 0,
                sizes: Array.from(sizesSet),
                colors: Array.from(colorsSet),
                stock: exactStock,
                stockQty: exactStock,
                variantsStock,
                inStock: exactStock > 0,
                active: isPublished,
                isFrozen: !isPublished,
                isDeleted: Boolean(p.isDeleted),
                updatedAt: new Date().toISOString()
            };
            if (parseFloat(p.oldPrice) > payload.price) {
                payload.oldPrice = parseFloat(p.oldPrice);
            }
            return payload;
        },

        async _resolveProductImageForStore(rawImage) {
            try {
                if (!rawImage || typeof rawImage !== 'string') return '';
                const src = rawImage.trim();
                if (!src) return '';
                if (/^https?:\/\//i.test(src)) return src;

                // إذا كانت الصورة بصيغة local_img: الخاصة بـ BayanSQLite أو ملفاً محلياً في Electron، نحولها أولاً إلى Data URL
                let loadableSrc = src;
                if (src.startsWith('local_img:')) {
                    const fileName = src.slice('local_img:'.length).split('?')[0].trim();
                    if (window.BayanSQLite && typeof window.BayanSQLite._resolveProductImage === 'function') {
                        const resolved = window.BayanSQLite._resolveProductImage(src);
                        if (resolved) loadableSrc = resolved;
                    }
                    if (loadableSrc === src && typeof window !== 'undefined' && typeof window.require === 'function') {
                        try {
                            const pathMod = window.require('path');
                            const osMod = window.require('os');
                            const imgDir = (window.BayanSQLite && typeof window.BayanSQLite._getProductImageDir === 'function')
                                ? window.BayanSQLite._getProductImageDir()
                                : pathMod.join(osMod.homedir(), '.bayan_pos', 'product_images');
                            loadableSrc = pathMod.join(imgDir, fileName);
                        } catch (_) { }
                    }
                }
                if (!loadableSrc.startsWith('data:image')) {
                    if (typeof window !== 'undefined' && typeof window.require === 'function') {
                        try {
                            const fs = window.require('fs');
                            let filePath = loadableSrc.split('?')[0];
                            if (filePath.startsWith('file:///')) {
                                filePath = decodeURIComponent(filePath.replace(/^file:\/\/\//i, '')).replace(/\//g, '\\');
                            } else if (filePath.startsWith('file://')) {
                                filePath = decodeURIComponent(filePath.replace(/^file:\/\//i, ''));
                            }
                            if (fs.existsSync(filePath)) {
                                const buf = fs.readFileSync(filePath);
                                const ext = (filePath.split('.').pop() || 'jpeg').toLowerCase();
                                const mime = ext === 'png' ? 'image/png' : (ext === 'webp' ? 'image/webp' : 'image/jpeg');
                                loadableSrc = `data:${mime};base64,${buf.toString('base64')}`;
                            }
                        } catch (_) { }
                    }
                }

                // ضغط الصورة عبر Canvas بحد أقصى 720px وجودة 0.78 لتكون خفيفة وسريعة على المتجر وضمن حدود Firestore
                const compressed = await new Promise((resolve) => {
                    const img = new Image();
                    img.crossOrigin = 'anonymous';
                    img.onload = () => {
                        try {
                            const MAX_DIM = 720;
                            let w = img.naturalWidth || img.width || 600;
                            let h = img.naturalHeight || img.height || 600;
                            if (w > MAX_DIM || h > MAX_DIM) {
                                const ratio = Math.min(MAX_DIM / w, MAX_DIM / h);
                                w = Math.max(1, Math.round(w * ratio));
                                h = Math.max(1, Math.round(h * ratio));
                            }
                            const canvas = document.createElement('canvas');
                            canvas.width = w;
                            canvas.height = h;
                            const ctx = canvas.getContext('2d');
                            ctx.fillStyle = '#ffffff';
                            ctx.fillRect(0, 0, w, h);
                            ctx.drawImage(img, 0, 0, w, h);
                            let out = canvas.toDataURL('image/webp', 0.78);
                            if (!out || !out.startsWith('data:image/webp')) {
                                out = canvas.toDataURL('image/jpeg', 0.78);
                            }
                            if (out.length > 350000) {
                                out = canvas.toDataURL('image/jpeg', 0.62);
                            }
                            resolve(out.length <= 450000 ? out : '');
                        } catch (_) {
                            resolve(loadableSrc.startsWith('data:image') && loadableSrc.length <= 450000 ? loadableSrc : '');
                        }
                    };
                    img.onerror = () => resolve(loadableSrc.startsWith('data:image') && loadableSrc.length <= 450000 ? loadableSrc : '');
                    img.src = loadableSrc;
                });
                return compressed || '';
            } catch (_) {
                return '';
            }
        },

        _hashSyncSig(str) {
            const s = String(str || '');
            let h = 0x811c9dc5;
            for (let i = 0; i < s.length; i++) {
                h ^= s.charCodeAt(i);
                h = Math.imul(h, 0x01000193);
            }
            return (h >>> 0).toString(16).padStart(8, '0') + '_' + s.length;
        },

        _fingerprintSingleMedia(val) {
            const raw = String(val || '').trim();
            if (!raw) return '';
            if (raw.length <= 128) return raw;
            return `${raw.length}:${raw.slice(0, 48)}:${raw.slice(-48)}`;
        },

        _getRawImageFingerprint(product) {
            if (!product) return '';
            const mainFp = this._fingerprintSingleMedia(product.image || product.img || '');
            const galArr = Array.isArray(product.images) ? product.images.map((x) => this._fingerprintSingleMedia(x)).filter(Boolean) : [];
            const colObj = (product.colorImages && typeof product.colorImages === 'object') ? product.colorImages : {};
            const colKeys = Object.keys(colObj).sort();
            const colArr = colKeys.map((k) => `${k}=${this._fingerprintSingleMedia(colObj[k])}`).filter(Boolean);
            if (!galArr.length && !colArr.length) return mainFp;
            return `${mainFp}|g:${galArr.join(',')}|c:${colArr.join(',')}`;
        },

        _getSyncSigsStorageKey(shopId) {
            return `bayan_pos_sync_sigs_${shopId || this.getShopId()}`;
        },

        _ensureSyncSigsLoaded() {
            const shopId = this.getShopId();
            if (this._sigsLoadedShopId === shopId) return;
            this._sigsLoadedShopId = shopId;
            this._productSyncSigs.clear();
            this._stockSyncSigs.clear();
            try {
                const key = this._getSyncSigsStorageKey(shopId);
                const raw = (typeof getStore === 'function')
                    ? getStore(key)
                    : (typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null);
                if (!raw) return;
                const parsed = (typeof raw === 'string') ? JSON.parse(raw) : raw;
                if (parsed && parsed.products && typeof parsed.products === 'object') {
                    Object.keys(parsed.products).forEach((k) => {
                        if (parsed.products[k]) this._productSyncSigs.set(k, String(parsed.products[k]));
                    });
                }
                if (parsed && parsed.stock && typeof parsed.stock === 'object') {
                    Object.keys(parsed.stock).forEach((k) => {
                        if (parsed.stock[k]) this._stockSyncSigs.set(k, String(parsed.stock[k]));
                    });
                }
            } catch (_) { }
        },

        _saveSyncSigs() {
            try {
                const key = this._getSyncSigsStorageKey(this.getShopId());
                const productsObj = {};
                this._productSyncSigs.forEach((v, k) => { productsObj[k] = v; });
                const stockObj = {};
                this._stockSyncSigs.forEach((v, k) => { stockObj[k] = v; });
                const serialized = JSON.stringify({
                    products: productsObj,
                    stock: stockObj,
                    lastSyncAt: new Date().toISOString()
                });
                if (typeof setStore === 'function') {
                    setStore(key, serialized);
                } else if (typeof localStorage !== 'undefined') {
                    localStorage.setItem(key, serialized);
                }
            } catch (_) { }
        },

        _clearPersistedSyncSigs() {
            this._productSyncSigs.clear();
            this._stockSyncSigs.clear();
            try {
                const key = this._getSyncSigsStorageKey(this.getShopId());
                if (typeof removeStore === 'function') {
                    removeStore(key);
                } else if (typeof localStorage !== 'undefined') {
                    localStorage.removeItem(key);
                }
            } catch (_) { }
        },

        _computeProductSyncSig(payload, stockOnly = false, rawImgHint = undefined) {
            if (!payload) return '';
            const imgSig = rawImgHint !== undefined
                ? String(rawImgHint || '')
                : (payload.image ? this._getRawImageFingerprint({ image: payload.image }) : '');
            const obj = stockOnly
                ? {
                    stock: payload.stock,
                    inStock: payload.inStock,
                    sizes: payload.sizes,
                    colors: payload.colors,
                    variantsStock: payload.variantsStock
                }
                : {
                    name: payload.name,
                    category: payload.category,
                    price: payload.price,
                    oldPrice: payload.oldPrice || null,
                    stock: payload.stock,
                    inStock: payload.inStock,
                    active: payload.active,
                    isFrozen: payload.isFrozen,
                    isDeleted: Boolean(payload.isDeleted),
                    sizes: payload.sizes,
                    colors: payload.colors,
                    variantsStock: payload.variantsStock,
                    img: imgSig
                };
            try { return this._hashSyncSig(JSON.stringify(obj)); } catch (_) { return ''; }
        },

        scheduleCatalogVersionBump(db, shopId, delayMs = 2500) {
            if (!db || !shopId || !navigator.onLine) return;
            if (this._catalogVersionBumpTimer) clearTimeout(this._catalogVersionBumpTimer);
            this._catalogVersionBumpTimer = setTimeout(() => {
                this._catalogVersionBumpTimer = null;
                if (!navigator.onLine) return;
                db.collection('shops').doc(shopId).collection('settings').doc('visibility').set({
                    catalogVersion: Date.now()
                }, { merge: true }).catch(() => { });
            }, delayMs);
        },

        async syncProductToStore(product, options = {}) {
            if (!product || product.id == null || !navigator.onLine) return false;
            const forceSync = Boolean(options && options.force);
            const skipSaveSigs = Boolean(options && options.skipSaveSigs);
            try {
                this._ensureSyncSigsLoaded();
                const db = await this._ensureFirebaseReady();
                if (!db) return false;
                const shopId = this.getShopId();
                const docId = `pos_${product.id}`;
                const payload = this._buildStoreProductPayload(product);
                if (!payload) return false;

                // فحص سريع للبصمة قبل ضغط الصورة بالـ Canvas أو الكتابة على السحابة
                const rawImgHint = this._getRawImageFingerprint(product);
                const nextSig = this._computeProductSyncSig(payload, false, rawImgHint);
                if (!forceSync && nextSig && this._productSyncSigs.get(docId) === nextSig) {
                    return true;
                }

                // 📸 مزامنة الصورة الرئيسية + صور الألوان + معرض الصور الإضافي (مع احترام حد Firestore 1MB)
                const mergedImages = [];
                const imageColorsMap = {};
                const colorImagesPayload = {};
                let approxMediaBytes = 0;
                const MAX_STORE_IMAGES = 12;
                const MAX_MEDIA_BYTES = 820000;

                const pushMediaItem = (compressedSrc, colorLabel = '') => {
                    if (!compressedSrc || mergedImages.length >= MAX_STORE_IMAGES) return;
                    const len = compressedSrc.length;
                    if (approxMediaBytes + len > MAX_MEDIA_BYTES && mergedImages.length > 0) return;
                    let idx = mergedImages.indexOf(compressedSrc);
                    if (idx === -1) {
                        idx = mergedImages.length;
                        mergedImages.push(compressedSrc);
                        approxMediaBytes += len;
                    }
                    if (colorLabel) {
                        imageColorsMap[idx] = colorLabel;
                        colorImagesPayload[colorLabel] = compressedSrc;
                    }
                };

                const rawImg = product.image || product.img || '';
                if (rawImg) {
                    const storeImg = await this._resolveProductImageForStore(rawImg);
                    if (storeImg) {
                        payload.image = storeImg;
                        pushMediaItem(storeImg, '');
                    }
                }

                if (product.colorImages && typeof product.colorImages === 'object') {
                    const colEntries = Object.entries(product.colorImages);
                    for (let i = 0; i < colEntries.length; i++) {
                        const [colName, colRaw] = colEntries[i];
                        if (!colRaw || mergedImages.length >= MAX_STORE_IMAGES) continue;
                        const compCol = await this._resolveProductImageForStore(colRaw);
                        if (compCol) pushMediaItem(compCol, colName);
                    }
                }

                if (Array.isArray(product.images) && product.images.length > 0) {
                    for (let i = 0; i < product.images.length; i++) {
                        if (mergedImages.length >= MAX_STORE_IMAGES) break;
                        const gRaw = product.images[i];
                        if (!gRaw) continue;
                        const compG = await this._resolveProductImageForStore(gRaw);
                        if (compG) pushMediaItem(compG, '');
                    }
                }

                if (mergedImages.length > 0) {
                    if (!payload.image) payload.image = mergedImages[0];
                    payload.images = mergedImages;
                }
                if (Object.keys(imageColorsMap).length > 0) {
                    payload.imageColors = imageColorsMap;
                    payload.colorImages = colorImagesPayload;
                }

                const prodDocRef = db.collection('shops').doc(shopId).collection('products').doc(docId);
                try {
                    // كتابة واحدة تستبدل variantsStock بالكامل إذا كان المستند موجوداً
                    await prodDocRef.update(payload);
                } catch (upErr) {
                    const msg = String(upErr && (upErr.code || upErr.message) || '');
                    if (msg.includes('not-found') || msg.includes('No document to update')) {
                        await prodDocRef.set(payload, { merge: true });
                    } else {
                        throw upErr;
                    }
                }

                if (nextSig) {
                    this._productSyncSigs.set(docId, nextSig);
                    this._stockSyncSigs.set(docId, this._computeProductSyncSig(payload, true));
                    if (!skipSaveSigs) this._saveSyncSigs();
                }
                this.scheduleCatalogVersionBump(db, shopId);
                return true;
            } catch (_) {
                return false;
            }
        },

        async deactivateProductInStore(productId) {
            if (productId == null || !navigator.onLine) return false;
            try {
                this._ensureSyncSigsLoaded();
                const db = await this._ensureFirebaseReady();
                if (!db) return false;
                const shopId = this.getShopId();
                const docId = `pos_${productId}`;
                this._productSyncSigs.delete(docId);
                this._stockSyncSigs.delete(docId);
                this._saveSyncSigs();
                await db.collection('shops').doc(shopId).collection('products').doc(docId).set({
                    isDeleted: true,
                    deletedAt: new Date().toISOString(),
                    active: false,
                    isFrozen: true,
                    updatedAt: new Date().toISOString()
                }, { merge: true });
                this.scheduleCatalogVersionBump(db, shopId);
                return true;
            } catch (_) {
                return false;
            }
        },

        async clearCloudStoreData() {
            if (typeof currentUser === 'undefined' || !currentUser || currentUser.role !== 'admin') {
                if (typeof showToast === 'function') showToast('🔒 هذه العملية متاحة للمدير العام فقط.', 'error');
                return;
            }
            if (!navigator.onLine) {
                if (typeof showToast === 'function') showToast('⚠️ لا يوجد اتصال بالإنترنت حالياً لتفريغ السحابة.', 'warning');
                return;
            }
            const old = document.getElementById('bayanClearCloudModal');
            if (old) old.remove();
            const shopId = this.getShopId();
            const modal = document.createElement('div');
            modal.id = 'bayanClearCloudModal';
            modal.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.78); z-index:9999999; display:flex; align-items:center; justify-content:center; padding:16px; direction:rtl; font-family:Cairo,sans-serif;';
            modal.innerHTML = `
                <div style="background:#fff; border-radius:18px; width:460px; max-width:95vw; padding:24px; box-shadow:0 25px 60px rgba(0,0,0,0.4); text-align:center;">
                    <div style="font-size:2.4rem; margin-bottom:6px;">🗑️☁️</div>
                    <h3 style="margin:0 0 8px; font-size:1.18rem; font-weight:900; color:#991b1b;">تفريغ بيانات المتجر الإلكتروني السحابي</h3>
                    <p style="margin:0 0 14px; font-size:0.84rem; color:#475569; font-weight:700; line-height:1.7;">
                        سيتم حذف البيانات المرفوعة على السحابة لمتجرك (<code>${this._esc(shopId)}</code>) فقط.<br>
                        <strong style="color:#059669;">✅ قاعدة بياناتك المحلية في بَيَان POS وبضاعتك وفواتيرك لن تُمس نهائياً!</strong>
                    </p>
                    <div style="display:flex; flex-direction:column; gap:8px; margin-bottom:14px;">
                        <button type="button" id="btnClearCloudProductsOnly" style="background:#ea580c; color:#fff; border:none; padding:11px 16px; border-radius:12px; font-weight:900; font-size:0.9rem; cursor:pointer; font-family:Cairo,sans-serif;">📦 تفريغ المنتجات فقط من المتجر ولوحة التحكم</button>
                        <button type="button" id="btnClearCloudAll" style="background:#dc2626; color:#fff; border:none; padding:11px 16px; border-radius:12px; font-weight:900; font-size:0.9rem; cursor:pointer; font-family:Cairo,sans-serif;">🔥 تفريغ السحابة بالكامل (المنتجات + الطلبات)</button>
                        <button type="button" onclick="document.getElementById('bayanClearCloudModal').remove()" style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; padding:10px 14px; border-radius:12px; font-weight:800; font-size:0.88rem; cursor:pointer; font-family:Cairo,sans-serif;">إلغاء</button>
                    </div>
                    <div id="clearCloudProgressMsg" style="display:none; font-size:0.84rem; font-weight:800; color:#0284c7;">⏳ جاري التفريغ من السحابة...</div>
                </div>`;
            document.body.appendChild(modal);

            const runClear = async (includeOrders) => {
                const msgEl = document.getElementById('clearCloudProgressMsg');
                if (msgEl) { msgEl.style.display = 'block'; msgEl.textContent = '⏳ جاري الاتصال بالسحابة وتفريغ البيانات...'; }
                try {
                    const db = await this._ensureFirebaseReady();
                    if (!db) throw new Error('تعذر الاتصال بـ Firebase');
                    const shopRef = db.collection('shops').doc(shopId);
                    const deleteCollection = async (colName) => {
                        let deleted = 0;
                        const snap = await shopRef.collection(colName).get();
                        const docs = snap.docs || [];
                        for (let i = 0; i < docs.length; i += 400) {
                            const batch = db.batch();
                            docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
                            await batch.commit();
                            deleted += Math.min(400, docs.length - i);
                        }
                        return deleted;
                    };

                    const delProds = await deleteCollection('products');
                    this._clearPersistedSyncSigs();
                    let delOrders = 0;
                    if (includeOrders) {
                        delOrders = await deleteCollection('orders');
                        this.orders = [];
                        this._knownIds.clear();
                        this._saveCachedOrders();
                        this._updateBadges();
                        this.renderTable();
                    }
                    modal.remove();
                    if (typeof showToast === 'function') {
                        showToast(`✅ تم تفريغ السحابة بنجاح (حذف ${delProds} منتج${includeOrders ? ` و ${delOrders} طلب` : ''}) بدون لمس بيانات بَيَان المحلية!`, 'success', 6000);
                    }
                } catch (err) {
                    if (msgEl) { msgEl.style.color = '#dc2626'; msgEl.textContent = '❌ حدث خطأ أثناء التفريغ: ' + (err.message || err); }
                }
            };

            document.getElementById('btnClearCloudProductsOnly').onclick = () => runClear(false);
            document.getElementById('btnClearCloudAll').onclick = () => runClear(true);
        },

        async publishAllProductsToStore() {
            const list = (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB : (window.productsDB || []);
            const activeList = list.filter(p => p && !p.isDeleted);
            if (!activeList.length) {
                if (typeof showToast === 'function') showToast('ℹ️ لا توجد أصناف في البضاعة للنشر.', 'info');
                return 0;
            }
            const okConfirm = typeof confirm === 'function'
                ? confirm(`سيتم تفعيل «عرض في المتجر الإلكتروني» على جميع الأصناف (${activeList.length} صنف) ومزامنتها للسحابة.\n\nيمكنك بعدها إزالة العلامة عن أي صنف لا تريد عرضه.\nهل تريد المتابعة؟`)
                : true;
            if (!okConfirm) return 0;

            for (let i = 0; i < activeList.length; i++) {
                activeList[i].showInStore = true;
            }
            try {
                if (typeof saveAll === 'function') await saveAll();
            } catch (_) { }
            if (typeof renderProducts === 'function') {
                try { renderProducts(); } catch (_) { }
            }
            return await this.syncAllPublishedProducts();
        },

        analyzeStoreSyncStatus(productsList) {
            this._ensureSyncSigsLoaded();
            const list = Array.isArray(productsList) ? productsList : [];
            const alreadySynced = [];
            const pendingProducts = [];
            let newCount = 0;
            let modifiedCount = 0;

            for (let i = 0; i < list.length; i++) {
                const p = list[i];
                if (!p || p.id == null) continue;
                const docId = `pos_${p.id}`;
                const payload = this._buildStoreProductPayload(p);
                if (!payload) continue;
                const rawImgHint = this._getRawImageFingerprint(p);
                const nextSig = this._computeProductSyncSig(payload, false, rawImgHint);
                const prevSig = this._productSyncSigs.get(docId);

                if (prevSig && nextSig && prevSig === nextSig) {
                    alreadySynced.push(p);
                } else {
                    pendingProducts.push(p);
                    if (prevSig) modifiedCount++;
                    else newCount++;
                }
            }

            return {
                total: alreadySynced.length + pendingProducts.length,
                alreadySynced,
                pendingProducts,
                newCount,
                modifiedCount
            };
        },

        async _executeProductsSync(productsToSync, options = {}) {
            const items = Array.isArray(productsToSync) ? productsToSync : [];
            if (items.length === 0) return 0;
            const forceSync = Boolean(options && options.force);
            const skippedCount = Number(options && options.skippedCount) || 0;
            const onProgress = (options && typeof options.onProgress === 'function') ? options.onProgress : null;

            if (typeof showToast === 'function' && !onProgress) {
                showToast(`⏳ جاري مزامنة (${items.length}) صنف مع المتجر الإلكتروني...`, 'info');
            }

            let okCount = 0;
            for (let i = 0; i < items.length; i++) {
                const ok = await this.syncProductToStore(items[i], { force: forceSync, skipSaveSigs: true });
                if (ok) okCount++;
                if (onProgress) onProgress(i + 1, items.length, okCount);
            }
            this._saveSyncSigs();

            if (typeof showToast === 'function') {
                const skipMsg = skippedCount > 0 ? ` (تم تخطي ${skippedCount} صنف مزامن مسبقاً)` : '';
                showToast(`✅ تمت مزامنة ${okCount} من ${items.length} صنف مع المتجر الإلكتروني بنجاح!${skipMsg}`, 'success', 5500);
            }
            if (okCount > 0) {
                this.reportOnlineStoreActivity('products_synced', { syncedCount: okCount });
            }
            return okCount;
        },

        _openSmartSyncModal(analysis) {
            return new Promise((resolve) => {
                const old = document.getElementById('bayanSmartSyncModal');
                if (old) old.remove();

                const total = analysis.total || 0;
                const syncedCount = analysis.alreadySynced.length;
                const pendingCount = analysis.pendingProducts.length;
                const newCount = analysis.newCount || 0;
                const modifiedCount = analysis.modifiedCount || 0;

                let pendingSubtext = '';
                if (pendingCount > 0) {
                    const parts = [];
                    if (newCount > 0) parts.push(`${newCount} جديد`);
                    if (modifiedCount > 0) parts.push(`${modifiedCount} معدّل`);
                    pendingSubtext = parts.length ? `(${parts.join(' + ')})` : '';
                }

                const modal = document.createElement('div');
                modal.id = 'bayanSmartSyncModal';
                modal.style.cssText = 'position:fixed; inset:0; background:rgba(15,23,42,0.78); z-index:9999999; display:flex; align-items:center; justify-content:center; padding:16px; direction:rtl; font-family:Cairo,sans-serif;';
                modal.innerHTML = `
                    <div style="background:#fff; border-radius:20px; width:490px; max-width:95vw; padding:24px; box-shadow:0 25px 60px rgba(0,0,0,0.4); text-align:center;">
                        <div style="font-size:2.4rem; margin-bottom:6px;">${pendingCount > 0 ? '📤' : '✅'}</div>
                        <h3 style="margin:0 0 6px; font-size:1.2rem; font-weight:900; color:#0f172a;">حالة مزامنة المتجر الإلكتروني</h3>
                        <p style="margin:0 0 16px; font-size:0.84rem; color:#475569; font-weight:700; line-height:1.6;">
                            ${pendingCount > 0
                        ? `تم فحص الأصناف المنشورة ومقارنتها بسجل المزامنة المحفوظ، ومتبقي <strong style="color:#0284c7;">${pendingCount} صنف</strong> فقط بحاجة للمزامنة.`
                        : `جميع الأصناف المنشورة (<strong style="color:#059669;">${total} صنف</strong>) مزامنة ومحدثة بالفعل على المتجر الإلكتروني ولا توجد تغييرات جديدة!`}
                        </p>

                        <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:10px; margin-bottom:18px;">
                            <div style="background:#f8fafc; border:1.5px solid #e2e8f0; border-radius:12px; padding:10px 8px;">
                                <div style="font-size:0.74rem; color:#64748b; font-weight:800;">📦 إجمالي المنشور</div>
                                <div style="font-size:1.35rem; font-weight:900; color:#0f172a; margin-top:2px;">${total}</div>
                            </div>
                            <div style="background:#f0fdf4; border:1.5px solid #bbf7d0; border-radius:12px; padding:10px 8px;">
                                <div style="font-size:0.74rem; color:#15803d; font-weight:800;">✅ مزامن مسبقاً</div>
                                <div style="font-size:1.35rem; font-weight:900; color:#166534; margin-top:2px;">${syncedCount}</div>
                            </div>
                            <div style="background:${pendingCount > 0 ? '#eff6ff' : '#f8fafc'}; border:1.5px solid ${pendingCount > 0 ? '#93c5fd' : '#e2e8f0'}; border-radius:12px; padding:10px 8px;">
                                <div style="font-size:0.74rem; color:${pendingCount > 0 ? '#0369a1' : '#64748b'}; font-weight:800;">🆕 متبقي للمزامنة</div>
                                <div style="font-size:1.35rem; font-weight:900; color:${pendingCount > 0 ? '#0284c7' : '#64748b'}; margin-top:2px;">${pendingCount}</div>
                                ${pendingSubtext ? `<div style="font-size:0.68rem; color:#0369a1; font-weight:800; margin-top:2px;">${pendingSubtext}</div>` : ''}
                            </div>
                        </div>

                        <div id="smartSyncProgressWrap" style="display:none; margin-bottom:14px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:12px;">
                            <div id="smartSyncProgressText" style="font-size:0.84rem; font-weight:800; color:#0284c7; margin-bottom:8px;">⏳ جاري تجهيز المزامنة...</div>
                            <div style="height:8px; background:#e2e8f0; border-radius:999px; overflow:hidden;">
                                <div id="smartSyncProgressBar" style="height:100%; width:0%; background:linear-gradient(90deg,#059669,#10b981); transition:width 0.2s;"></div>
                            </div>
                        </div>

                        <div id="smartSyncActionsWrap" style="display:flex; flex-direction:column; gap:8px;">
                            ${pendingCount > 0 ? `
                                <button type="button" id="btnSmartSyncPending" style="background:linear-gradient(135deg,#059669,#047857); color:#fff; border:none; padding:12px 16px; border-radius:12px; font-weight:900; font-size:0.92rem; cursor:pointer; font-family:Cairo,sans-serif; box-shadow:0 4px 12px rgba(5,150,105,0.28);">
                                    ⚡ مزامنة الجديد والمعدّل فقط (${pendingCount} صنف)
                                </button>
                            ` : ''}
                            <button type="button" id="btnSmartSyncForceAll" style="background:${pendingCount > 0 ? '#f8fafc' : 'linear-gradient(135deg,#0284c7,#0369a1)'}; color:${pendingCount > 0 ? '#334155' : '#fff'}; border:${pendingCount > 0 ? '1.5px solid #cbd5e1' : 'none'}; padding:10px 14px; border-radius:12px; font-weight:800; font-size:0.86rem; cursor:pointer; font-family:Cairo,sans-serif;">
                                🔄 إعادة مزامنة الكل إجبارياً (${total} صنف)
                            </button>
                            <button type="button" id="btnSmartSyncCancel" style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; padding:10px 14px; border-radius:12px; font-weight:800; font-size:0.86rem; cursor:pointer; font-family:Cairo,sans-serif;">
                                ${pendingCount > 0 ? 'إلغاء' : 'حسناً (إغلاق)'}
                            </button>
                        </div>
                    </div>`;
                document.body.appendChild(modal);

                const startRun = async (items, force, skippedCount) => {
                    const actionsWrap = document.getElementById('smartSyncActionsWrap');
                    const progWrap = document.getElementById('smartSyncProgressWrap');
                    const progText = document.getElementById('smartSyncProgressText');
                    const progBar = document.getElementById('smartSyncProgressBar');
                    if (actionsWrap) actionsWrap.style.display = 'none';
                    if (progWrap) progWrap.style.display = 'block';

                    const count = await this._executeProductsSync(items, {
                        force,
                        skippedCount,
                        onProgress: (done, allCount, okNow) => {
                            const pct = allCount > 0 ? Math.round((done / allCount) * 100) : 100;
                            if (progText) progText.textContent = `⏳ جاري مزامنة ${done} من ${allCount} صنف (نجح: ${okNow})...`;
                            if (progBar) progBar.style.width = `${pct}%`;
                        }
                    });
                    modal.remove();
                    resolve(count);
                };

                const btnPending = document.getElementById('btnSmartSyncPending');
                if (btnPending) {
                    btnPending.onclick = () => startRun(analysis.pendingProducts, false, syncedCount);
                }
                const btnForce = document.getElementById('btnSmartSyncForceAll');
                if (btnForce) {
                    btnForce.onclick = () => startRun([...analysis.pendingProducts, ...analysis.alreadySynced], true, 0);
                }
                const btnCancel = document.getElementById('btnSmartSyncCancel');
                if (btnCancel) {
                    btnCancel.onclick = () => {
                        modal.remove();
                        resolve(0);
                    };
                }
            });
        },

        async syncAllPublishedProducts() {
            if (!navigator.onLine) {
                if (typeof showToast === 'function') showToast('⚠️ لا يوجد اتصال بالإنترنت حالياً للمزامنة مع المتجر.', 'warning');
                return 0;
            }
            const list = (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB : (window.productsDB || []);
            const published = list.filter(p => p && !p.isDeleted && p.showInStore === true);
            if (published.length === 0) {
                if (typeof showToast === 'function') showToast('ℹ️ لا توجد أصناف مفعّل عليها «عرض في المتجر الإلكتروني» حالياً.', 'info');
                return 0;
            }
            const analysis = this.analyzeStoreSyncStatus(published);
            return await this._openSmartSyncModal(analysis);
        },

        // ⚡ تحديث صامت ومؤجل (Debounced) لرصيد الأصناف المنشورة فقط بعد أي بيع/مرتجع/تسوية
        scheduleSilentStockSync(itemsOrOne) {
            if (!navigator.onLine || !itemsOrOne) return;
            const arr = Array.isArray(itemsOrOne) ? itemsOrOne : [itemsOrOne];
            let queued = false;
            for (let i = 0; i < arr.length; i++) {
                const p = arr[i];
                if (p && p.id != null && p.showInStore === true && !p.isDeleted) {
                    this._stockSyncQueue.set(String(p.id), p);
                    queued = true;
                }
            }
            if (!queued) return;

            if (this._stockSyncTimer) clearTimeout(this._stockSyncTimer);
            this._stockSyncTimer = setTimeout(async () => {
                this._stockSyncTimer = null;
                if (!navigator.onLine || this._stockSyncQueue.size === 0) return;
                const batch = Array.from(this._stockSyncQueue.values());
                this._stockSyncQueue.clear();
                try {
                    this._ensureSyncSigsLoaded();
                    const db = await this._ensureFirebaseReady();
                    if (!db) return;
                    const shopId = this.getShopId();
                    const col = db.collection('shops').doc(shopId).collection('products');
                    let wroteAny = false;
                    for (let i = 0; i < batch.length; i++) {
                        const prodItem = batch[i];
                        const payload = this._buildStoreProductPayload(prodItem);
                        if (!payload) continue;
                        const stockSig = this._computeProductSyncSig(payload, true);
                        if (stockSig && this._stockSyncSigs.get(payload.id) === stockSig) {
                            continue;
                        }
                        const stockUpdate = {
                            stock: payload.stock,
                            stockQty: payload.stockQty,
                            sizes: payload.sizes,
                            colors: payload.colors,
                            variantsStock: payload.variantsStock,
                            inStock: payload.inStock,
                            updatedAt: payload.updatedAt
                        };
                        try {
                            await col.doc(payload.id).update(stockUpdate);
                            wroteAny = true;
                        } catch (upErr) {
                            const msg = String(upErr && (upErr.code || upErr.message) || '');
                            if (msg.includes('not-found') || msg.includes('No document to update')) {
                                await col.doc(payload.id).set(stockUpdate, { merge: true }).catch(() => { });
                                wroteAny = true;
                            }
                        }
                        if (stockSig) this._stockSyncSigs.set(payload.id, stockSig);
                        if (this._productSyncSigs.has(payload.id)) {
                            const updatedFullSig = this._computeProductSyncSig(payload, false, this._getRawImageFingerprint(prodItem));
                            if (updatedFullSig) this._productSyncSigs.set(payload.id, updatedFullSig);
                        }
                    }
                    if (wroteAny) {
                        this._saveSyncSigs();
                        this.scheduleCatalogVersionBump(db, shopId, 2000);
                    }
                } catch (_) { }
            }, 1500);
        }
    };

    window.BayanOnlineOrders = BayanOnlineOrders;

    // تعليم طلب الأونلاين كمحوّل بعد نجاح حفظ فاتورته من شاشة الكاشير فقط
    if (typeof window.saveBill === 'function' && !window.saveBill._bayanOnlineOrderWrapped) {
        const originalSaveBill = window.saveBill;
        const wrappedSaveBill = async function (...args) {
            const result = await originalSaveBill.apply(this, args);
            const pending = window._pendingOnlineOrderForPos;
            if (result === true && pending) {
                window._pendingOnlineOrderForPos = null;
                try {
                    await BayanOnlineOrders.updateOrderStatus(pending.firestoreId || pending.id, 'confirmed', {
                        posInvoiceNo: String(window._lastSavedSalesInvoiceId || ''),
                        confirmedAt: new Date().toISOString()
                    }, { silent: true });
                } catch (_) { }
            }
            return result;
        };
        wrappedSaveBill._bayanOnlineOrderWrapped = true;
        window.saveBill = wrappedSaveBill;
    }
    if (typeof window.resetBill === 'function' && !window.resetBill._bayanOnlineOrderWrapped) {
        const originalResetBill = window.resetBill;
        const wrappedResetBill = function (...args) {
            const pending = window._pendingOnlineOrderForPos;
            // إفراغ السلة يدوياً قبل الحفظ يعني ترك الطلب، أما الإفراغ بعد حفظ ناجح فيبقى للتعليم
            if (pending && String(window._lastSavedSalesInvoiceId || '') === String(pending.lastSavedInvoiceId || '')) {
                window._pendingOnlineOrderForPos = null;
            }
            return originalResetBill.apply(this, args);
        };
        wrappedResetBill._bayanOnlineOrderWrapped = true;
        window.resetBill = wrappedResetBill;
    }
    window.renderOnlineOrdersSection = () => {
        BayanOnlineOrders.renderTable();
        if (!BayanOnlineOrders._unsubscribe && navigator.onLine) {
            BayanOnlineOrders.startListening();
        }
    };

    // تشغيل الاستماع الصامت بهدوء بعد إقلاع التطبيق بـ 4 ثوانٍ دون إعادة إنشائه مع كل تذبذب شبكة
    window.addEventListener('online', () => {
        if (!BayanOnlineOrders._unsubscribe) {
            BayanOnlineOrders.startListening();
        } else {
            BayanOnlineOrders._setConnectionState(true);
        }
    });
    window.addEventListener('offline', () => {
        BayanOnlineOrders._setConnectionState(false);
    });
    setTimeout(() => {
        BayanOnlineOrders.startListening();
    }, 4000);
})(window);
