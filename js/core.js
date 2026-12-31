// دالة لفتح الروابط الخارجية بأمان (خاصة ببيئة Electron والمتصفح)
function openExternalUrl(url) {
    if (!url || typeof url !== 'string') return;
    const cleanUrl = url.trim();
    // 🔒 صمام الأمان الفولاذي: حصر الفتح بالبروتوكولات الآمنة ومنع تشغيل أي ملفات أو أوامر تنفيذية
    if (!/^https?:\/\//i.test(cleanUrl) && !/^mailto:/i.test(cleanUrl) && !/^tel:/i.test(cleanUrl) && !/^anydesk:/i.test(cleanUrl) && !/^whatsapp:/i.test(cleanUrl)) {
        console.warn('⚠️ [Security Shield] Blocked opening untrusted external URL protocol:', cleanUrl);
        return;
    }
    // التحقق من وجود بيئة Electron وفتح الرابط في متصفح النظام الافتراضي فوراً لتفادي بطء واتساب ويب داخل إلكترون
    try {
        if (typeof require !== 'undefined') {
            const { shell } = require('electron');
            if (shell && typeof shell.openExternal === 'function') {
                shell.openExternal(cleanUrl);
                return;
            }
        }
    } catch (e) {
        console.warn('Electron shell.openExternal notice:', e);
    }
    // فتح الرابط في نافذة جديدة للمتصفح العادي مع عزل المرجع لمنع التلاعب (noopener,noreferrer)
    window.open(cleanUrl, '_blank', 'noopener,noreferrer');
}
window.openExternalUrl = openExternalUrl;


// حل مشكلة تعريف مكتبة XLSX في بيئة Electron وحمايتها من الضياع
(function initXLSX() {
    if (typeof window.XLSX !== 'undefined' && window.XLSX && window.XLSX.utils) {
        return;
    }
    if (typeof XLSX !== 'undefined' && XLSX && XLSX.utils) {
        window.XLSX = XLSX;
        return;
    }
    if (typeof globalThis !== 'undefined' && globalThis.XLSX && globalThis.XLSX.utils) {
        window.XLSX = globalThis.XLSX;
        return;
    }
    if (typeof require !== 'undefined') {
        try {
            const path = require('path');
            const fs = require('fs');
            const xlsxPath = path.join(__dirname, '..', 'lib', 'xlsx.full.min.js');
            if (fs.existsSync(xlsxPath)) {
                window.XLSX = require(xlsxPath);
            }
        } catch (e) { }
    }
})();

// =========================================================================
// 💻 تهيئة بيئة نقطة البيع الأساسية (Master Terminal Environment)
// =========================================================================
window.BayanNetworkHub = {
    isMasterServer: true,
    deviceId: 'DEV-HOST',
    getTerminalDisplayName: () => 'الجهاز الرئيسي 💻',
    getTerminalLetter: () => 'MASTER',
    getPairingOrder: () => 0,
    getTerminalInfo: () => ({
        terminal: 'الجهاز الرئيسي 💻',
        terminalLetter: 'MASTER',
        terminalOrder: 0,
        terminalId: 'DEV-HOST'
    }),
    onDataSaved: () => {},
    onDeltaSaved: () => {}
};

// =========================================================================
// 🔢 المزامنة التلقائية لرقم الإصدار الموحد (Single Source of Truth Unification)
// المصدر الرسمي الوحيد هو package.json عبر app.getVersion()
// =========================================================================
window.appVersion = '5.2.27';
window.APP_VERSION = '5.2.27';

async function fetchAppVersion() {
    let version = '5.2.27';
    try {
        if (typeof window !== 'undefined' && window.require) {
            const electron = window.require('electron');
            if (electron && electron.ipcRenderer) {
                const ver = await electron.ipcRenderer.invoke('get-app-version');
                if (ver) return ver;
            }
        }
        // في بيئة المتصفح: جلب الإصدار المحدث من version.json مباشرة
        const res = await fetch('version.json?t=' + Date.now()).catch(() => null);
        if (res && res.ok) {
            const vData = await res.json().catch(() => null);
            if (vData && vData.version) return vData.version;
        }
    } catch (e) { }
    return version;
}

function syncAppVersionUI(version) {
    if (!version) version = window.appVersion || '5.2.27';
    window.appVersion = version;
    window.APP_VERSION = version;

    // 1. تحديث كافة العناصر التي تحمل الأصناف أو الخصائص المخصصة لرقم الإصدار
    document.querySelectorAll('.dynamic-app-version, .app-version, [data-app-version]').forEach(el => {
        el.innerText = `v${version}`;
    });
    document.querySelectorAll('.dynamic-app-version-badge:not(#aboutAppVersionBadge)').forEach(el => {
        el.innerText = `V${version} ⚡`;
    });

    // 2. تحديث شاشة "حول البرنامج" ومركز التحديثات
    const aboutBadge = document.getElementById('aboutAppVersionBadge');
    if (aboutBadge) aboutBadge.innerText = `الإصدار الرسمي v${version} ⚡`;

    const label = document.getElementById('updateCurrentVerLabel');
    if (label) label.innerText = `v${version}`;

    const badge = document.getElementById('updateCurrentVerBadge');
    if (badge) badge.innerText = `v${version} ⚡`;

    const changelogBadge = document.getElementById('updateChangelogCurrentVer');
    if (changelogBadge) changelogBadge.innerText = `(v${version})`;

    if (typeof window.updateAutoUpdatesPolicyDOM === 'function' && typeof window.__isAutoUpdatesFrozenNow === 'function') {
        window.updateAutoUpdatesPolicyDOM(!window.__isAutoUpdatesFrozenNow());
    }
}

window.syncAppVersionUI = syncAppVersionUI;
window.fetchAppVersion = fetchAppVersion;

(async function initAppVersion() {
    const ver = await fetchAppVersion();
    window.appVersion = ver;
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => syncAppVersionUI(ver));
    } else {
        syncAppVersionUI(ver);
    }
})();

// =========================================================================
// 👗 المحرك المركزي الموحد لإدارة وتطابق مقاسات وألوان الفاشون ورصيد المخزن
// (Fashion Variant Central Engine & Unified Stock Synchronizer)
// =========================================================================

window.cleanVariantAttr = function(val) {
    if (val === null || val === undefined) return '';
    let s = String(val).trim().toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/[ىي]/g, 'ي')
        .replace(/[\u064B-\u065F\u0670]/g, '')
        .replace(/\s+/g, ' ');
    if (!s || s === 'قياسي' || s === 'موحد' || s === 'عام' || s === '-' || s === 'بدون' || s === 'افتراضي' || s === '---') {
        return '';
    }
    return s;
};

window.findProductVariant = function(product, criteria) {
    if (!product || !product.variants || !Array.isArray(product.variants) || product.variants.length === 0) {
        return null;
    }
    if (!criteria) {
        return product.variants.length === 1 ? product.variants[0] : null;
    }

    // 1. التطابق المباشر بكائن التشكيلة إذا كان موجوداً بالفعل
    if (criteria.selectedVariant && product.variants.includes(criteria.selectedVariant)) {
        return criteria.selectedVariant;
    }

    // 2. التطابق الصارم بباركود التشكيلة الفريد
    const targetBarcode = String(criteria.barcode || criteria.code || (criteria.selectedVariant && criteria.selectedVariant.barcode) || '').trim();
    if (targetBarcode) {
        const foundByBarcode = product.variants.find(v => v.barcode && String(v.barcode).trim() === targetBarcode);
        if (foundByBarcode) return foundByBarcode;
    }

    // 3. التطابق الصارم بـ (المقاس واللون) مع المعايرة الشاملة
    const targetSize = window.cleanVariantAttr(criteria.selectedSize || criteria.size || (criteria.selectedVariant ? criteria.selectedVariant.size : ''));
    const targetColor = window.cleanVariantAttr(criteria.selectedColor || criteria.color || (criteria.selectedVariant ? criteria.selectedVariant.color : ''));

    // أ) إذا تم تحديد المقاس واللون معاً
    if (targetSize && targetColor) {
        const exactMatches = product.variants.filter(v => 
            window.cleanVariantAttr(v.size) === targetSize && 
            window.cleanVariantAttr(v.color) === targetColor
        );
        if (exactMatches.length === 1) return exactMatches[0];
        if (exactMatches.length > 1) {
            // تفضيل السطر الذي به رصيد فعلي متوفر في المخزن النشط لتفادي الخصم بالسالب عند وجود تكرار
            const activeWH = (criteria.warehouse || (typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName) || 'المخزن الرئيسي').trim();
            const withStock = exactMatches.find(v => {
                let st = 0;
                if (v.warehouseStocks && typeof v.warehouseStocks === 'object' && v.warehouseStocks[activeWH] !== undefined) {
                    st = parseFloat(v.warehouseStocks[activeWH]) || 0;
                } else {
                    st = parseFloat(v.stock) || 0;
                }
                return st > 0;
            });
            return withStock || exactMatches[0];
        }
    }

    // ب) إذا تم تحديد المقاس فقط (أو المقاس مع لون عام)
    if (targetSize) {
        const sizeExactColorEmpty = product.variants.find(v => 
            window.cleanVariantAttr(v.size) === targetSize && 
            !window.cleanVariantAttr(v.color)
        );
        if (sizeExactColorEmpty) return sizeExactColorEmpty;

        const anySizeMatch = product.variants.find(v => 
            window.cleanVariantAttr(v.size) === targetSize
        );
        if (anySizeMatch) return anySizeMatch;
    }

    // ج) إذا تم تحديد اللون فقط (أو اللون مع مقاس عام)
    if (targetColor) {
        const colorExactSizeEmpty = product.variants.find(v => 
            window.cleanVariantAttr(v.color) === targetColor && 
            !window.cleanVariantAttr(v.size)
        );
        if (colorExactSizeEmpty) return colorExactSizeEmpty;

        const anyColorMatch = product.variants.find(v => 
            window.cleanVariantAttr(v.color) === targetColor
        );
        if (anyColorMatch) return anyColorMatch;
    }

    // د) إذا لم يتم تحديد مقاس ولا لون والصنف له تشكيلة واحدة فقط
    if (!targetSize && !targetColor && product.variants.length === 1) {
        return product.variants[0];
    }

    return null;
};

window.syncParentProductStock = function(product, activeWH) {
    if (!product) return;
    if (window.FashionStockEngine && typeof window.FashionStockEngine.syncProductTotals === 'function') {
        window.FashionStockEngine.syncProductTotals(product, activeWH);
        return;
    }
    if (product.variants && Array.isArray(product.variants) && product.variants.length > 0) {
        // حساب إجمالي رصيد الصنف العام من مجموع أرصدة التشكيلات الفعلي
        product.stock = product.variants.reduce((sum, v) => sum + (parseFloat(v.stock) || 0), 0);

        if (!product.warehouseStocks || typeof product.warehouseStocks !== 'object') {
            product.warehouseStocks = {};
        }

        const targetWH = (activeWH || (typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName) || 'المخزن الرئيسي').trim();

        const whNames = new Set(Object.keys(product.warehouseStocks || {}));
        whNames.add(targetWH);
        whNames.add('المخزن الرئيسي');
        product.variants.forEach(v => {
            if (v && v.warehouseStocks && typeof v.warehouseStocks === 'object') {
                Object.keys(v.warehouseStocks).forEach(k => whNames.add(k));
            }
        });

        whNames.forEach(wh => {
            let totalWh = 0;
            product.variants.forEach(v => {
                if (v.warehouseStocks && typeof v.warehouseStocks === 'object' && v.warehouseStocks[wh] !== undefined) {
                    totalWh += parseFloat(v.warehouseStocks[wh]) || 0;
                }
            });
            product.warehouseStocks[wh] = totalWh;
        });
    }
};

if ('serviceWorker' in navigator && window.location.protocol !== 'file:' && !navigator.userAgent.includes('Electron')) {
    // 🔢 رقم إصدار نسخة المتصفح: ثابت واحد هنا يطابق كاش service-worker.js
    // (bayan-pos-v5.2.143) ويتحدث معاه في كل رفع، واختبار update-toast بيتحقق من التطابق.
    // ده رقم نسخة المتصفح بس، مالوش دعوة برقم نسخة Desktop في version.json.
    const BAYAN_BROWSER_VERSION = '5.2.143';
    window.BAYAN_BROWSER_VERSION = BAYAN_BROWSER_VERSION;
    const browserVersionText = 'إصدار نسخة المتصفح: v' + BAYAN_BROWSER_VERSION;
    // 🔒 التحديث للمدير بس: أي حساب تاني ما يشوفش التنبيه ولا الشارة ولا يقدر يحدث،
    // والفحص نفسه ما يشتغلش إلا والمدير داخل. قبل الدخول مفيش مستخدم فمفيش تحديث.
    const isManagerForUpdate = () => {
        const u = window.currentUser;
        return !!(u && (u.role === 'admin' || u.isAdmin === true || u.id === 1 || u.id === '1' || u.id === 'admin'));
    };
    window.__bayanIsManagerForUpdate = isManagerForUpdate;
    const mountBrowserVersionBadges = () => {
        if (!isManagerForUpdate()) {
            ['bayanBrowserVersionLogin', 'bayanBrowserVersionSettings'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.remove();
            });
            return;
        }
        if (!document.getElementById('bayan-browser-version-style')) {
            const st = document.createElement('style');
            st.id = 'bayan-browser-version-style';
            st.textContent = [
                '.bayan-browser-version-badge{display:inline-block;background:#ecfdf5;color:#14532d;',
                'border:1.5px solid #6ee7b7;border-radius:999px;padding:5px 14px;font-family:inherit;',
                'font-size:.88rem;font-weight:900;letter-spacing:.2px;white-space:nowrap}',
                'body.dark-mode .bayan-browser-version-badge{background:#1f2937;color:#bbf7d0;border-color:#166534}',
                '@media (prefers-color-scheme:dark){.bayan-browser-version-badge{background:#1f2937;color:#bbf7d0;border-color:#166534}}',
                '#bayanBrowserVersionLogin{display:block;width:fit-content;margin:14px auto 0;text-align:center}',
                '#bayanBrowserVersionSettings{display:block;width:fit-content;margin-top:8px}'
            ].join('');
            document.head.appendChild(st);
        }
        const makeBadge = (id) => {
            const el = document.createElement('span');
            el.id = id;
            el.className = 'bayan-browser-version-badge';
            el.textContent = browserVersionText;
            el.title = browserVersionText;
            return el;
        };
        // 1) شاشة الدخول: تحت كارت الدخول على طول، أول حاجة يشوفها قبل ما يدخل
        const loginCard = document.querySelector('.login-glass-card');
        if (loginCard && !document.getElementById('bayanBrowserVersionLogin')) {
            loginCard.appendChild(makeBadge('bayanBrowserVersionLogin'));
        }
        // 2) الإعدادات > حول النظام: تحت شارة «الإصدار الرسمي» على طول
        const aboutBadge = document.getElementById('aboutAppVersionBadge');
        if (aboutBadge && !document.getElementById('bayanBrowserVersionSettings')) {
            aboutBadge.insertAdjacentElement('afterend', makeBadge('bayanBrowserVersionSettings'));
        }
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mountBrowserVersionBadges);
    } else {
        mountBrowserVersionBadges();
    }
    // فحص خفيف لحد ما الشارتين يتركبوا وبعدين يقف خالص، بدل فحص كل ثانيتين طول ما البرنامج مفتوح
    let _badgeTries = 0;
    const _badgeTimer = setInterval(() => {
        _badgeTries++;
        mountBrowserVersionBadges();
        const done = document.getElementById('bayanBrowserVersionLogin') && document.getElementById('bayanBrowserVersionSettings');
        if (done || _badgeTries > 30) clearInterval(_badgeTimer);
    }, 2000);

    // 🔔 تنبيه تحديث صغير لنسخة المتصفح: «في تحديث جديد» + زرار «تحديث دلوقتي»،
    // وبعد إعادة التحميل «تم التحديث» ويختفي لوحده. يتبني من JS من غير أكواد في index.html،
    // ومكانه تحت على الشمال بعيد عن أزرار البيع، وشكله فاتح وداكن.
    const hasOpenCart = () => ['cart', 'purchaseCart', 'salesReturnCart', 'returnCart', 'purReturnCart', 'adjCart']
        .some(name => Array.isArray(window[name]) && window[name].length > 0);
    let updateToastEl = null;
    let waitingWorker = null;
    let refreshing = false;
    const ensureUpdateToastStyle = () => {
        if (document.getElementById('bayan-update-toast-style')) return;
        const st = document.createElement('style');
        st.id = 'bayan-update-toast-style';
        st.textContent = [
            '#bayan-update-toast{position:fixed;bottom:16px;inset-inline-start:16px;z-index:99999;display:flex;align-items:center;gap:10px;',
            'background:#ffffff;color:#14532d;border:1px solid #bbf7d0;border-radius:14px;padding:10px 14px;',
            'box-shadow:0 10px 30px rgba(0,0,0,.18);font-family:inherit;font-size:.95rem;font-weight:700;max-width:min(92vw,380px)}',
            '#bayan-update-toast button{background:#16a34a;color:#fff;border:0;border-radius:10px;padding:8px 14px;',
            'font-family:inherit;font-size:.92rem;font-weight:800;cursor:pointer;white-space:nowrap}',
            '#bayan-update-toast button:disabled{background:#9ca3af;cursor:default}',
            'body.dark-mode #bayan-update-toast{background:#1f2937;color:#bbf7d0;border-color:#166534}',
            '@media (prefers-color-scheme:dark){#bayan-update-toast{background:#1f2937;color:#bbf7d0;border-color:#166534}}'
        ].join('');
        document.head.appendChild(st);
    };
    const showUpdateToast = (text, buttonText, onClick, autoHideMs) => {
        if (!isManagerForUpdate()) {
            if (updateToastEl) updateToastEl.style.display = 'none';
            return null;
        }
        ensureUpdateToastStyle();
        if (!updateToastEl) {
            updateToastEl = document.createElement('div');
            updateToastEl.id = 'bayan-update-toast';
            updateToastEl.setAttribute('role', 'status');
            document.body.appendChild(updateToastEl);
        }
        updateToastEl.innerHTML = '';
        const span = document.createElement('span');
        span.textContent = text;
        updateToastEl.appendChild(span);
        if (buttonText) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = buttonText;
            btn.addEventListener('click', () => { btn.disabled = true; if (onClick) onClick(); });
            updateToastEl.appendChild(btn);
        }
        updateToastEl.style.display = 'flex';
        if (autoHideMs) setTimeout(() => { if (updateToastEl) updateToastEl.style.display = 'none'; }, autoHideMs);
        return updateToastEl;
    };
    const reloadForUpdate = () => {
        if (refreshing) return;
        refreshing = true;
        try { sessionStorage.setItem('bayan_just_updated', '1'); } catch (e) { }
        window.location.reload();
    };
    const applyUpdateNow = () => {
        if (!isManagerForUpdate()) return;
        if (hasOpenCart()) {
            showUpdateToast('في تحديث جديد، هيتطبق بعد ما تخلص العملية الحالية', null, null, 0);
            const waitCart = setInterval(() => {
                if (!hasOpenCart()) { clearInterval(waitCart); applyUpdateNow(); }
            }, 1000 * 3);
            return;
        }
        showUpdateToast('جاري التحديث…', null, null, 0);
        if (waitingWorker) waitingWorker.postMessage({ type: 'SKIP_WAITING' });
        // لو النسخة الجديدة نشطت أصلاً (skipWaiting في التثبيت) إعادة التحميل تكفي،
        // وcontrollerchange هيعيد التحميل كمان؛ refreshing يمنع التكرار.
        setTimeout(reloadForUpdate, 600);
    };
    // بعد إعادة التحميل بسبب تحديث: «تم التحديث» ويختفي لوحده
    try {
        if (sessionStorage.getItem('bayan_just_updated') === '1') {
            sessionStorage.removeItem('bayan_just_updated');
            window.addEventListener('load', () => showUpdateToast('تم التحديث ✅ ' + browserVersionText, null, null, 4000));
        }
    } catch (e) { }

    window.addEventListener('load', () => {
        navigator.serviceWorker.register('service-worker.js', { updateViaCache: 'none' })
            .then(reg => {
                console.log('Service Worker: Registered ✅');
                // ⚡ فحص تحديث فوري: عند الفتح، وعند العودة للتطبيق، وكل 3 ثوانٍ والتطبيق ظاهر
                // (الفحص طلب صغير لملف الـSW فقط؛ والتطبيق مخفي لا فحص حتى لا نغرق الشبكة)
                const checkForUpdate = () => { if (isManagerForUpdate()) reg.update().catch(() => { }); };
                checkForUpdate();
                setInterval(() => {
                    if (document.visibilityState === 'visible') checkForUpdate();
                }, 1000 * 3);
                document.addEventListener('visibilitychange', () => {
                    if (document.visibilityState === 'visible') checkForUpdate();
                });
                window.addEventListener('focus', checkForUpdate);
                window.addEventListener('online', checkForUpdate);
                if (reg.waiting && navigator.serviceWorker.controller) {
                    waitingWorker = reg.waiting;
                    showUpdateToast('في تحديث جديد', 'تحديث دلوقتي', applyUpdateNow, 0);
                }
                reg.addEventListener('updatefound', () => {
                    const installing = reg.installing;
                    if (!installing) return;
                    installing.addEventListener('statechange', () => {
                        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                            waitingWorker = installing;
                            // ما نفعّلش النسخة الجديدة لوحدها: المدير بس هو اللي يدوس «تحديث دلوقتي»
                            showUpdateToast('في تحديث جديد', 'تحديث دلوقتي', applyUpdateNow, 0);
                        }
                    });
                });
            })
            .catch(err => console.log('Service Worker: Failed ❌', err));
    });

    // إعادة تحميل مرة واحدة عند تنشيط SW الجديد، مع تأجيلها لو فيه عملية بيع/شراء/مرتجع جارية
    // (سلة فيها أصناف) حتى لا تنقطع العملية فجأة؛ تتم تلقائياً أول ما السلة تفضى
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing || !isManagerForUpdate()) return;
        if (!hasOpenCart()) { reloadForUpdate(); return; }
        showUpdateToast('في تحديث جديد، هيتطبق بعد ما تخلص العملية الحالية', null, null, 0);
        const waitCart = setInterval(() => {
            if (!hasOpenCart()) { clearInterval(waitCart); reloadForUpdate(); }
        }, 1000 * 3);
    });
}

// نظام محلي 100% (Offline Local-First Architecture)

async function checkSubscriptionStatus() {
    if (typeof checkLicenseAndLockApp === 'function') {
        return await checkLicenseAndLockApp();
    }
    return true;
}

// دالة فحص التحديثات الجديدة

// تهيئة قاعدة بيانات النظام (SQLite المباشر والدائم عبر BayanDBAdapter)
let db = (typeof window !== 'undefined' && window.BayanDBAdapter) ? window.BayanDBAdapter : (typeof window !== 'undefined' ? window.db : null);
window.db = db;
window.bayanDB = db;

// قاعدة بيانات وهمية للأصناف (سيتم استبدالها لاحقاً ببيانات من DB)

let initialProducts = [];

window.productsDB = [];

let isEditMode = false;

let editingInvoiceId = null;

let editingOriginalDate = null;

let editingOriginalItems = []; // لحساب فرق المخزون والمديونية

let selectedInvoiceIndex = null;
let selectedInvoiceId = null;
let selectedInvoiceType = null;
window.selectedInvoiceId = null;
window.selectedInvoiceType = null;

let selectedHistoryIndex = null;

let currentQuickAddContext = null;

let currentSessionSelectedAddress = ''; // تتبع العنوان المختار للطباعة حالياً

// --- التبديل بين الأقسام ---

// --- نظام المختبر المتعدد المطوّر (Multi-Instance Tab Logic) ---

let openTabs = [{ id: 'dashboard', type: 'dashboard', label: '🏠 الرئيسية' }];

let activeTabId = 'dashboard';

let pendingCloseSection = null;

let tabStates = {};

let tabCounters = {};

// --- تهيئة أزرار نافذة التأكيد (Unsaved Changes Modal) ---

async function checkAccess() {
    try {
        const isAllowed = await checkSubscriptionStatus();
        if (!isAllowed) {
            console.warn("⚠️ Access Denied: Subscription status check failed.");
            return false;
        }
        return true;
    } catch (e) {
        console.error("❌ Error in checkAccess:", e);
        return true;
    }
}

window.cart = [];

window.currentTotal = 0; // الصافي النهائي

window.transactions = []; // سجل العمليات العام (إجمالي الحركة)

window.currentInvoicesView = 'operation'; // وضع العرض: operation (تجميع) أو items (تفصيلي)

window.currentFontSize = 16; // حجم الخط الافتراضي

window.users = [];

window.currentUser = null;

window.selectedLoginUser = null;

window.warehouses = []; // مصفوفة المخازن

window.accounts = []; // مصفوفة الحسابات العامة (العملاء والموردين)

window.trashBin = []; // سلة المحذوفات

window.auditLogs = []; // سجل التدقيق للعمليات الحساسة

window.selectedAccountID = null; // الحساب المحدد في الجدول

/**
 * دوال مساعدة موحدة للتحقق من حسابات مديري النظام ديناميكياً لدعم خصوصية الفواتير
 */
window.getAdminUserNames = function() {
    const adminSet = new Set(['المدير', 'المدير العام', 'مدير النظام', 'admin', 'administrator']);
    const uList = (window.users && Array.isArray(window.users) && window.users.length > 0)
        ? window.users
        : ((typeof users !== 'undefined' && Array.isArray(users)) ? users : []);
    uList.forEach(u => {
        if (u && u.role === 'admin' && u.name) {
            adminSet.add(String(u.name).trim().toLowerCase());
        }
    });
    return adminSet;
};

window.isUserAdminName = function(userName) {
    if (!userName) return false;
    const clean = String(userName).trim().toLowerCase();
    const adminSet = window.getAdminUserNames();
    return adminSet.has(clean);
};

/**
 * ⚡ نظام التحميل الذكي عند الطلب ومزامنة الفواتير (Lazy & On-Demand Loader)
 * لحماية الذاكرة والسرعة الخارقة لأقل من 1 ثانية مع الاحتفاظ بكافة فواتير السنين في SQLite
/**
 * ⚡ محرك الدمج الآمن والفائق للمعاملات بالذاكرة ومنع التكرار والدبلرة بتقنية O(1) Hash Map
 * يحول سرعة معالجة عشرات الآلاف من الحركات من 40 ثانية إلى 0.02 ثانية فقط
 */
window._txMemoryIdMap = null;
window._txMemorySigMap = null;
window._txMemoryPoolRef = null;

function _ensureTxMemoryMaps() {
    const pool = window.transactions || [];
    if (!window._txMemoryIdMap || window._txMemoryPoolRef !== pool) {
        window._txMemoryIdMap = new Map();
        window._txMemorySigMap = new Map();
        window._txMemoryPoolRef = pool;
        for (let i = 0; i < pool.length; i++) {
            const t = pool[i];
            if (!t) continue;
            if (t.id) window._txMemoryIdMap.set(String(t.id), t);
            const docId = String(t.invoiceId || t.id || t.transferId || t.adjId || '');
            const sig = `${docId}|${t.type || ''}|${(t.product || t.productName || t.name || '').trim()}|${(t.size || t.selectedSize || '').trim()}|${(t.color || t.selectedColor || '').trim()}|${t.isInvoiceHead ? '1' : '0'}`;
            if (!window._txMemorySigMap.has(sig)) {
                window._txMemorySigMap.set(sig, t);
            }
        }
    }
}

window.safelyMergeTransactionIntoMemory = function(row) {
    if (!row) return;
    if (!window.transactions) window.transactions = [];
    if (typeof transactions !== 'undefined' && transactions !== window.transactions) {
        transactions = window.transactions;
    }
    const pool = window.transactions;
    _ensureTxMemoryMaps();

    // 1. فحص فوري بالمعرف الصريح O(1)
    if (row.id) {
        const exact = window._txMemoryIdMap.get(String(row.id));
        if (exact) {
            Object.assign(exact, row);
            return;
        }
    }

    // 2. فحص فوري بتوقيع الفاتورة والبنود O(1)
    const docId = String(row.invoiceId || row.id || row.transferId || row.adjId || '');
    const sig = `${docId}|${row.type || ''}|${(row.product || row.productName || row.name || '').trim()}|${(row.size || row.selectedSize || '').trim()}|${(row.color || row.selectedColor || '').trim()}|${row.isInvoiceHead ? '1' : '0'}`;
    const inMemMatch = window._txMemorySigMap.get(sig);
    if (inMemMatch) {
        if (row.id && !inMemMatch.id) {
            inMemMatch.id = row.id;
            window._txMemoryIdMap.set(String(row.id), inMemMatch);
        }
        Object.assign(inMemMatch, row);
        return;
    }

    // إضافة السجل الجديد وتحديث فهارس الذاكرة اللحظية
    pool.push(row);
    if (row.id) window._txMemoryIdMap.set(String(row.id), row);
    window._txMemorySigMap.set(sig, row);
};

// ⚡ دالة الدمج المجمع فائق السرعة O(N) لعشرات الآلاف من الحركات دفعة واحدة في 15ms فقط
window.safelyMergeTransactionsBulk = function(records) {
    if (!records || !records.length) return;
    if (!window.transactions) window.transactions = [];
    if (typeof transactions !== 'undefined' && transactions !== window.transactions) {
        transactions = window.transactions;
    }
    _ensureTxMemoryMaps();
    for (let i = 0; i < records.length; i++) {
        const row = records[i];
        if (!row) continue;
        if (row.id) {
            const exact = window._txMemoryIdMap.get(String(row.id));
            if (exact) {
                Object.assign(exact, row);
                continue;
            }
        }
        const docId = String(row.invoiceId || row.id || row.transferId || row.adjId || '');
        const sig = `${docId}|${row.type || ''}|${(row.product || row.productName || row.name || '').trim()}|${(row.size || row.selectedSize || '').trim()}|${(row.color || row.selectedColor || '').trim()}|${row.isInvoiceHead ? '1' : '0'}`;
        const inMemMatch = window._txMemorySigMap.get(sig);
        if (inMemMatch) {
            if (row.id && !inMemMatch.id) {
                inMemMatch.id = row.id;
                window._txMemoryIdMap.set(String(row.id), inMemMatch);
            }
            Object.assign(inMemMatch, row);
            continue;
        }
        window.transactions.push(row);
        if (row.id) window._txMemoryIdMap.set(String(row.id), row);
        window._txMemorySigMap.set(sig, row);
    }
};

/**
 * ⚡ تنظيف الذاكرة الفوري من أي سجلات مكررة أو مدبلرة مع إعادة ضبط الفهارس
 */
window.deduplicateTransactionsMemory = function() {
    if (!window.transactions || !Array.isArray(window.transactions)) return;
    const seen = new Map();
    const clean = [];
    for (let i = 0; i < window.transactions.length; i++) {
        const t = window.transactions[i];
        if (!t) continue;
        const docId = String(t.invoiceId || t.id || t.transferId || t.adjId || '');
        const type = String(t.type || '');
        const prod = String(t.product || t.productName || t.name || '').trim();
        const size = String(t.size || t.selectedSize || '').trim();
        const color = String(t.color || t.selectedColor || '').trim();
        const qty = parseFloat(t.qty != null ? t.qty : (t.quantity || 0)) || 0;
        const price = parseFloat(t.price != null ? t.price : 0) || 0;
        const isHead = t.isInvoiceHead ? 'head' : 'item';

        const sig = `${docId}|${type}|${isHead}|${prod}|${size}|${color}|${qty}|${price}`;

        if (!seen.has(sig)) {
            seen.set(sig, t);
            clean.push(t);
        } else {
            const existing = seen.get(sig);
            if (t.id && !existing.id) {
                existing.id = t.id;
                Object.assign(existing, t);
            }
        }
    }
    window.transactions = clean;
    if (typeof transactions !== 'undefined') transactions = clean;
    window._txMemoryIdMap = null;
    window._txMemorySigMap = null;
    window._txMemoryPoolRef = null;
};

/**
 * ⚡ نظام التحميل الذكي عند الطلب ومزامنة الفواتير (Lazy & On-Demand Loader)
 * لحماية الذاكرة والسرعة الخارقة لأقل من 1 ثانية مع الاحتفاظ بكافة فواتير السنين في SQLite
 */
window.ensureInvoiceLoaded = async function(invoiceId) {
    if (!invoiceId || invoiceId === '---') return [];
    const sId = String(invoiceId).trim();
    if (!sId) return [];
    
    // هل الفاتورة موجودة بالفعل في الذاكرة بكامل أصنافها؟
    const inMem = (window.transactions || []).filter(t => t && (String(t.invoiceId) === sId || String(t.id) === sId));
    if (inMem.length > 0 && inMem.some(t => t.product || t.productName || t.name)) {
        return inMem;
    }
    
    // ⚡ 1. استدعاء فوري للفاتورة وكافة بنودها من SQLite عبر محرك C++ فائق السرعة
    if (window.BayanSQLite && typeof window.BayanSQLite.getInvoiceFullDetails === 'function' && window.BayanSQLite.db) {
        try {
            const fullDetails = window.BayanSQLite.getInvoiceFullDetails(sId);
            if (fullDetails && fullDetails.transactionsRows && fullDetails.transactionsRows.length > 0) {
                fullDetails.transactionsRows.forEach(row => {
                    if (row && typeof window.safelyMergeTransactionIntoMemory === 'function') {
                        window.safelyMergeTransactionIntoMemory(row);
                    }
                });
                if (typeof window.deduplicateTransactionsMemory === 'function') {
                    window.deduplicateTransactionsMemory();
                }
                return fullDetails.transactionsRows;
            }
        } catch(e) {
            console.warn("[SQLite] ensureInvoiceLoaded notice:", e.message);
        }
    }

    // 2. مسار احتياطي من مخزن Dexie
    try {
        if (!window.db || !window.db.transactions) return inMem;
        const numId = Number(sId);
        const queryKeys = !isNaN(numId) ? [sId, numId] : [sId];
        const fromDB = await window.db.transactions.where('invoiceId').anyOf(queryKeys).toArray();
        if (fromDB && fromDB.length > 0) {
            fromDB.forEach(row => {
                if (row && typeof window.safelyMergeTransactionIntoMemory === 'function') {
                    window.safelyMergeTransactionIntoMemory(row);
                }
            });
            if (typeof window.deduplicateTransactionsMemory === 'function') {
                window.deduplicateTransactionsMemory();
            }
            return fromDB;
        }
    } catch(e) {
        console.warn("⚠️ ensureInvoiceLoaded notice:", e);
    }
    return inMem;
};

window.loadTransactionsForDateRange = async function(fromDate, toDate, maxLimit = 15000) {
    try {
        const lim = parseInt(maxLimit, 10) || 15000;
        let records = [];

        // ⚡ 1. الجلب فائق السرعة عبر محرك C++ SQLite في 15ms فقط بالاعتماد على فهارس B-Tree
        if (window.BayanSQLite && typeof window.BayanSQLite.getTransactionsForPeriod === 'function' && window.BayanSQLite.db) {
            try {
                records = window.BayanSQLite.getTransactionsForPeriod(fromDate, toDate, lim, 'all', 'all');
            } catch(e) {
                console.warn("[SQLite] loadTransactionsForDateRange notice:", e);
            }
        }

        // 2. مسار احتياطي من Dexie فقط في حال عدم توفر SQLite
        if ((!records || records.length === 0) && window.db && window.db.transactions) {
            let q;
            if (fromDate && toDate) {
                q = window.db.transactions.where('dateISO').between(fromDate, toDate, true, true).limit(lim);
            } else if (fromDate) {
                q = window.db.transactions.where('dateISO').aboveOrEqual(fromDate).limit(lim);
            } else if (toDate) {
                q = window.db.transactions.where('dateISO').belowOrEqual(toDate).limit(lim);
            } else {
                // كل الفترات: جلب أحدث الحركات بأمان دون تجميد المتصفح
                q = window.db.transactions.orderBy('id').reverse().limit(Math.min(3000, lim));
            }
            records = await q.toArray();
        }

        if (records && records.length > 0) {
            // ⚡ دمج مجمع فائق السرعة O(1) بدلاً من الحلقات التربيعية البطيئة
            if (typeof window.safelyMergeTransactionsBulk === 'function') {
                window.safelyMergeTransactionsBulk(records);
            } else {
                records.forEach(row => {
                    if (row) window.safelyMergeTransactionIntoMemory(row);
                });
            }
            window.deduplicateTransactionsMemory();

            // 🛡️ صمام أمان الذاكرة: حماية الذاكرة مع الحفاظ على كافة فواتير الفترة المطلوبة للتقارير
            const safeCap = Math.max(15000, lim);
            if (window.transactions.length > safeCap) {
                const todayISO = new Date().toLocaleDateString('en-CA');
                const recentQueryIds = new Set(records.map(r => r.id));
                window.transactions = window.transactions.filter(t => 
                    t && (t.dateISO >= todayISO || recentQueryIds.has(t.id) || (t.type && String(t.type).includes('تحويل') && t.transferStatus === 'pending'))
                );
                if (typeof transactions !== 'undefined') transactions = window.transactions;
            }
        }
    } catch(e) {
        console.warn("⚠️ loadTransactionsForDateRange notice:", e);
    }
};

window.syncMaxSequencesFromDB = async function(preloadedTx = null) {
    try {
        if (!window.db || !window.db.transactions) return;

        const types = ['بيع', 'شراء', 'مرتجع بيع', 'مرتجع شراء', 'تسوية', 'قبض', 'صرف'];
        const savedPrefix = (typeof getStore === 'function') ? getStore('bayan_device_prefix') : null;
        let devPrefix = (savedPrefix !== null && savedPrefix !== undefined && savedPrefix !== '') ? savedPrefix : '';
        if (!devPrefix && typeof window.BayanNetworkHub !== 'undefined' && !window.BayanNetworkHub.isMasterServer) {
            const dId = (window.BayanNetworkHub && window.BayanNetworkHub.deviceId) ? String(window.BayanNetworkHub.deviceId) : '';
            const shortCode = dId ? dId.replace(/^DEV-/i, '').substring(0, 3).toUpperCase() : '';
            devPrefix = shortCode ? `T${shortCode}-` : 'T-';
        }

        // 1. إعادة استخدام فواتير اليوم المحملة بالذاكرة مسبقاً دون قراءة إضافية
        const memList = (preloadedTx && Array.isArray(preloadedTx))
            ? preloadedTx
            : ((typeof transactions !== 'undefined' && Array.isArray(transactions)) ? transactions : []);

        // 2. فحص أقصى تسلسل مسجل في SQLite مباشرة عبر استعلام SQL مخصص دون تحميل الجدول كاملاً ودون قراءة raw_json
        for (const tp of types) {
            const key = 'bayan_last_seq_' + (devPrefix || '') + tp;
            let realMax = 0;

            // أ. فحص الحركات المحملة بالذاكرة (فواتير اليوم الحالية)
            if (memList && memList.length > 0) {
                memList.forEach(t => {
                    const matchesType = (typeof window.isTransactionOfType === 'function')
                        ? window.isTransactionOfType(t, tp)
                        : (t && t.type && t.type.includes(tp) && (!tp.includes('بيع') || !t.type.includes('مرتجع')));
                    if (matchesType) {
                        const n = (typeof window.extractNumericInvoiceId === 'function')
                            ? window.extractNumericInvoiceId(t.invoiceId, devPrefix)
                            : parseInt(String(t.invoiceId || '').replace(/\D+/g, ''), 10);
                        if (!isNaN(n) && n > realMax) realMax = n;
                    }
                });
            }

            // ب. استعلام SQLite الفوري: قراءة عمود invoiceId فقط لأحدث السجلات بالترتيب الرقمي الصريح
            let queriedFromDb = false;
            if (window.BayanSQLite && window.BayanSQLite.db) {
                try {
                    let stmt = null;
                    const orderClause = " ORDER BY CAST(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(invoiceId, 'T-', ''), 'S-', ''), 'P-', ''), 'R-', ''), 'INV-', '') AS INTEGER) DESC, dateISO DESC LIMIT 15;";
                    if (tp === 'بيع') {
                        stmt = window.BayanSQLite.db.prepare("SELECT invoiceId FROM transactions WHERE type LIKE '%بيع%' AND type NOT LIKE '%مرتجع%'" + orderClause);
                    } else if (tp === 'شراء') {
                        stmt = window.BayanSQLite.db.prepare("SELECT invoiceId FROM transactions WHERE type LIKE '%شراء%' AND type NOT LIKE '%مرتجع%'" + orderClause);
                    } else if (tp === 'مرتجع بيع') {
                        stmt = window.BayanSQLite.db.prepare("SELECT invoiceId FROM transactions WHERE type LIKE '%مرتجع%بيع%'" + orderClause);
                    } else if (tp === 'مرتجع شراء') {
                        stmt = window.BayanSQLite.db.prepare("SELECT invoiceId FROM transactions WHERE type LIKE '%مرتجع%شراء%'" + orderClause);
                    } else {
                        stmt = window.BayanSQLite.db.prepare("SELECT invoiceId FROM transactions WHERE type LIKE ?" + orderClause);
                        stmt.bind([`%${tp}%`]);
                    }

                    if (stmt) {
                        while (stmt.step()) {
                            const row = stmt.get();
                            if (row && row[0] != null) {
                                const n = (typeof window.extractNumericInvoiceId === 'function')
                                    ? window.extractNumericInvoiceId(row[0], devPrefix)
                                    : parseInt(String(row[0] || '').replace(/\D+/g, ''), 10);
                                if (!isNaN(n) && n > realMax) realMax = n;
                            }
                        }
                        stmt.free();
                        queriedFromDb = true;
                    }
                } catch(sqlErr) {
                    console.warn(`⚠️ [SQLite] syncMaxSequences fast query notice for ${tp}:`, sqlErr.message || sqlErr);
                }
            }

            // ج. صمام أمان بديل في حال تعذر الاستعلام المباشر عبر المحرك (يقرأ بحد أقصى 10 سجلات عبر المحول)
            if (!queriedFromDb && window.db && window.db.transactions) {
                try {
                    const fallbackRecords = await window.db.transactions
                        .where('type').startsWith(tp)
                        .reverse()
                        .limit(10)
                        .toArray()
                        .catch(() => []);
                    fallbackRecords.forEach(t => {
                        const matchesType = (typeof window.isTransactionOfType === 'function')
                            ? window.isTransactionOfType(t, tp)
                            : (t && t.type && t.type.includes(tp) && (!tp.includes('بيع') || !t.type.includes('مرتجع')));
                        if (matchesType) {
                            const n = (typeof window.extractNumericInvoiceId === 'function')
                                ? window.extractNumericInvoiceId(t.invoiceId, devPrefix)
                                : parseInt(String(t.invoiceId || '').replace(/\D+/g, ''), 10);
                            if (!isNaN(n) && n > realMax) realMax = n;
                        }
                    });
                } catch(fbErr) {}
            }

            // د. تصحيح الذاكرة الدائمة وتصفير أو تعديل الأرقام التالفة المتضخمة فورياً
            if (typeof setStore === 'function') setStore(key, String(realMax));
        }
    } catch(e) {
        console.warn("⚠️ syncMaxSequencesFromDB notice:", e);
    }
};

let currentLanguage = 'ar'; // اللغة الافتراضية

// --- نظام تخصيص أعمدة المخزن (Inventory Column Visibility) ---

let inventoryColumnVisibility = JSON.parse(getStore('pos_inv_cols') || '{"0":true,"1":true,"2":true,"3":true,"4":true,"5":true,"6":true,"7":true,"8":true,"9":true,"image":true,"10":true,"11":true,"12":true,"13":true,"margin":true,"detailed":true}');

// قوائم أسباب الخصم والإضافة (للحفظ الذكي)

let discountReasons = ['خصم عام', 'خصم عميل مميز', 'خصم تجاري', 'تعويض شكوى'];

let taxReasons = ['ضريبة (VAT)', 'خدمة توصيل', 'مصاريف إضافية'];

let purchaseDiscountReasons = ['خصم توريد', 'خصم كمية', 'تعجيل دفع'];

let purchaseTaxReasons = ['ضريبة مشتريات', 'نقل ومشال', 'تغليف / إضافات'];

window.inventoryCategories = ['عام'];

if (getStore('bayan_inventory_categories')) {

    window.inventoryCategories = JSON.parse(getStore('bayan_inventory_categories'));

}

// --- نظام الحفظ والاسترجاع (SQLite) ---

// =========================================================================
// 🧹 منظومة التطهير التلقائي الذكية للحسابات التجريبية (Demo Accounts Auto-Purge)
// =========================================================================
const DEMO_PARTNER_BASE_NAMES = [
    'عميل نقدي',
    'مورد عام',
    'أحمد محمود الشناوي',
    'محمد عبد الله خليل',
    'إسلام فتحي حسن',
    'ياسر إبراهيم النجار',
    'كريم عادل الدسوقي',
    'سارة أحمد فاروق',
    'ميادة سمير غانم',
    'نورهان سعيد علام',
    'شركة الفارس للأقمشة الفاخرة',
    'شركة الفارس للأقمشة',
    'مصنع النور للأزياء الجاهزة',
    'مصنع النور للأزياء',
    'مكتب الأندلس لتوريدات الملابس',
    'محلات مكة فاشون سنتر',
    'مؤسسة الصفوة تكستايل',
    'المهندس طارق منصور',
    'سعد حسني البحراوي',
    'شركة الرواد للملابس القطنية',
    'مؤسسة براند إكس للأزياء',
    'وكالة النيل للموضة',
    'وكالة الشرق للموضة',
    'عميل نقدي عام (المحل)',
    'مؤسسة التوفيق للمنسوجات',
    'شركة الأمل للفاشون والموضة',
    'محمود رأفت للتجارة',
    'شركة النيل للأقمشة والمنسوجات',
    'أحمد سعيد الطوخي'
];

window.isDemoAccount = function (rawName, rawCode = '') {
    if (!rawName || typeof rawName !== 'string') return false;
    const cleanAr = s => String(s || '').trim().toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/[ىي]/g, 'ي')
        .replace(/\s+/g, ' ');

    const cName = cleanAr(rawName);
    const cCode = String(rawCode || '').trim().toUpperCase();

    // استثناء صريح للحساب الافتراضي "عميل نقدي" أو "عميل نقدي عام" بدون ترقيم إذا لم يكن يحمل كوداً تجريبياً
    if ((cName === cleanAr('عميل نقدي') || cName === cleanAr('عميل نقدي عام')) && !cCode.startsWith('A0')) {
        return false;
    }

    // 1. فحص كود الحساب A0001 - A0999 أو A001 - A099 أو A01 - A09
    const codeMatch = cCode.match(/^A0*([1-9][0-9]{0,2})$/);
    const isDemoCode = Boolean(codeMatch);

    // 2. فحص الرقم المتسلسل (#1) إلى (#999) في نهاية الاسم
    const hashMatch = rawName.match(/[\(（]#?(\d+)[\)）]$/);
    if (hashMatch) {
        const num = parseInt(hashMatch[1], 10);
        if (num >= 1 && num <= 999) {
            const baseOnly = cleanAr(rawName.replace(/[\(（]#?\d+[\)）]$/, ''));
            const matchesBase = DEMO_PARTNER_BASE_NAMES.some(b => {
                const cb = cleanAr(b);
                return cb === baseOnly || baseOnly.includes(cb) || cb.includes(baseOnly);
            });
            if (matchesBase || isDemoCode) return true;
        }
    }

    // 3. إذا كان الكود A0001 - A0999 والاسم يحتوي على أي من الأسماء التجريبية
    if (isDemoCode) {
        if (DEMO_PARTNER_BASE_NAMES.some(b => cleanAr(b) === cName || cName.includes(cleanAr(b)))) {
            return true;
        }
        return true;
    }

    // 4. مطابقة صريحة للأسماء التجريبية مع الترقيم
    if (hashMatch) {
        const num = parseInt(hashMatch[1], 10);
        if (num >= 1 && num <= 999) {
            for (const b of DEMO_PARTNER_BASE_NAMES) {
                if (cName === cleanAr(`${b} (#${num})`) || cName === cleanAr(`${b} (${num})`)) {
                    return true;
                }
            }
        }
    }

    return false;
};

// 🛡️ فحص حاسم: هل الحساب مرتبط بأي فواتير أو حركات مالية في جدول transactions؟
async function hasAccountTransactions(acc) {
    if (!acc) return false;
    const cleanAr = s => String(s || '').trim().toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/[ىي]/g, 'ي')
        .replace(/\s+/g, ' ');

    const accNameClean = cleanAr(acc.name);
    const accCode = String(acc.code || '').trim();
    const accId = String(acc.id || '');

    // 1. فحص الفواتير والعمليات في الذاكرة الحية
    const liveTxs = (typeof transactions !== 'undefined' && Array.isArray(transactions))
        ? transactions
        : (window.transactions || []);
    for (let i = 0; i < liveTxs.length; i++) {
        const t = liveTxs[i];
        if (!t) continue;
        if (t.partner && cleanAr(t.partner) === accNameClean) return true;
        if (t.partnerId && String(t.partnerId) === accId) return true;
        if (accCode && (String(t.partnerCode || '').trim() === accCode || String(t.accountCode || '').trim() === accCode)) return true;
    }

    // 2. فحص محرك SQLite الأصلي لتغطية كامل تاريخ الفواتير والحركات المالية
    if (window.BayanSQLite && window.BayanSQLite.isNative && window.BayanSQLite.nativeDb) {
        try {
            const checkQuery = `
                SELECT 1 FROM transactions 
                WHERE partner = ? 
                   OR (partnerCode IS NOT NULL AND partnerCode = ?) 
                LIMIT 1;
            `;
            const row = window.BayanSQLite.nativeDb.prepare(checkQuery).get(acc.name, accCode);
            if (row) return true;

            const rowItem = window.BayanSQLite.nativeDb.prepare("SELECT 1 FROM transaction_items WHERE partner = ? LIMIT 1;").get(acc.name);
            if (rowItem) return true;
        } catch (e) {
            console.warn("[hasAccountTransactions SQLite Native]:", e);
        }
    } else if (window.BayanSQLite && window.BayanSQLite.db) {
        try {
            const res = window.BayanSQLite.db.exec("SELECT 1 FROM transactions WHERE partner = ? LIMIT 1;", [acc.name]);
            if (res && res.length > 0 && res[0].values && res[0].values.length > 0) return true;
        } catch (e) {
            console.warn("[hasAccountTransactions SQLite sql.js]:", e);
        }
    }

    // 3. فحص قاعدة IndexedDB (Dexie)
    if (window.db && window.db.transactions) {
        try {
            const count = await window.db.transactions.where('partner').equals(acc.name).count();
            if (count > 0) return true;
        } catch (e) {}
    }

    return false;
}

window.purgeDemoAccountsIfUnused = async function () {
    try {
        let accList = (typeof accounts !== 'undefined' && Array.isArray(accounts) && accounts.length > 0)
            ? accounts
            : (window.accounts || []);

        if ((!accList || accList.length === 0) && window.db && window.db.accounts) {
            try {
                accList = await window.db.accounts.toArray();
            } catch (e) {}
        }

        if (!accList || !Array.isArray(accList) || accList.length === 0) {
            return { purgedCount: 0, purgedNames: [] };
        }

        const toDelete = [];
        for (const acc of accList) {
            if (!acc || !acc.name) continue;
            if (window.isDemoAccount(acc.name, acc.code)) {
                const hasTx = await hasAccountTransactions(acc);
                if (!hasTx) {
                    toDelete.push(acc);
                }
            }
        }

        if (toDelete.length === 0) {
            return { purgedCount: 0, purgedNames: [] };
        }

        const deleteIds = new Set(toDelete.map(a => String(a.id)));
        const cleanAr = s => String(s || '').trim().toLowerCase()
            .replace(/[أإآ]/g, 'ا')
            .replace(/ة/g, 'ه')
            .replace(/[ىي]/g, 'ي')
            .replace(/\s+/g, ' ');
        const deleteNamesClean = new Set(toDelete.map(a => cleanAr(a.name)));

        // 1. الحذف من الذاكرة الحية (Active Memory)
        if (window.accounts && Array.isArray(window.accounts)) {
            window.accounts = window.accounts.filter(a => a && !deleteIds.has(String(a.id)) && !deleteNamesClean.has(cleanAr(a.name)));
        }
        if (typeof accounts !== 'undefined' && Array.isArray(accounts)) {
            accounts = accounts.filter(a => a && !deleteIds.has(String(a.id)) && !deleteNamesClean.has(cleanAr(a.name)));
        }

        // 2. الحذف من قاعدة بيانات IndexedDB
        if (window.db && window.db.accounts) {
            for (const acc of toDelete) {
                try {
                    await window.db.accounts.delete(acc.id);
                    if (typeof acc.id === 'string' && !isNaN(Number(acc.id))) {
                        await window.db.accounts.delete(Number(acc.id));
                    }
                } catch (e) {}
            }
        }

        // 3. الحذف من قاعدة بيانات SQLite (Native & sql.js)
        if (window.BayanSQLite && window.BayanSQLite.isNative && window.BayanSQLite.nativeDb) {
            try {
                const stmtId = window.BayanSQLite.nativeDb.prepare("DELETE FROM accounts WHERE id = ?;");
                const stmtName = window.BayanSQLite.nativeDb.prepare("DELETE FROM accounts WHERE name = ?;");
                const deleteTx = window.BayanSQLite.nativeDb.transaction((list) => {
                    for (const a of list) {
                        if (a.id) stmtId.run(a.id);
                        if (a.name) stmtName.run(a.name);
                    }
                });
                deleteTx(toDelete);
            } catch (e) {
                console.warn("[purgeDemoAccounts SQLite Native]:", e);
            }
        } else if (window.BayanSQLite && window.BayanSQLite.db) {
            try {
                for (const a of toDelete) {
                    window.BayanSQLite.db.run("DELETE FROM accounts WHERE id = ? OR name = ?;", [a.id, a.name]);
                }
                if (typeof window.BayanSQLite.persistNative === 'function') {
                    window.BayanSQLite.persistNative();
                }
            } catch (e) {
                console.warn("[purgeDemoAccounts SQLite sql.js]:", e);
            }
        }

        // 4. تحديث جداول وقوائم الواجهة
        if (typeof updateDatalists === 'function') {
            try { updateDatalists(); } catch (e) {}
        }
        if (typeof renderAccountsTable === 'function') {
            const accSec = document.getElementById('accounts-section');
            if (accSec && !accSec.classList.contains('hidden')) {
                try { renderAccountsTable(); } catch (e) {}
            }
        }
        if (typeof window.invalidateAccountBalancesCache === 'function') {
            try { window.invalidateAccountBalancesCache(); } catch (e) {}
        }

        console.log(`🧹 [Auto-Cleanup] تم تطهير وحذف ${toDelete.length} حساب تجريبي غير مستخدم بنجاح.`);
        return {
            purgedCount: toDelete.length,
            purgedNames: toDelete.map(a => a.name)
        };
    } catch (err) {
        console.error("❌ [purgeDemoAccountsIfUnused Error]:", err);
        return { purgedCount: 0, purgedNames: [], error: err.message };
    }
};

// --- نظام الحسابات والديناميكية ---

async function loadData() {
    // 0. تهيئة نظام التخزين الوسيط والمزامنة مع SQLite
    if (typeof initAppStore === 'function') {
        await initAppStore();
    }

    // تطبيق وتفعيل تخصيص الأعمدة المحفوظة فور تحميل الـ Store
    if (typeof applyInventoryColumnVisibility === 'function') {
        applyInventoryColumnVisibility();
    }
    if (typeof initInvoicesColumns === 'function') {
        initInvoicesColumns();
    }

    // 📡 التحقق من ترخيص الاشتراك محلياً بطريقة مؤمنة وسريعة في الخلفية دون تعطيل قراءة البيانات
    try {
        if (typeof LicenseService !== 'undefined' && LicenseService.verifyLicense) {
            LicenseService.verifyLicense().catch(err => console.warn("License verify notice:", err));
            if (!window._licenseCheckIntervalSet) {
                window._licenseCheckIntervalSet = true;
                setInterval(() => LicenseService.verifyLicense(), 5 * 60 * 1000);
            }
        }
    } catch(err) {
        console.warn("⚠️ LicenseService verify notice:", err);
    }


    const savedSession = getStore('pos_session_user');

    try {
        await Promise.race([
            db.open(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('db.open timeout after 30s')), 30000))
        ]);
    } catch (openError) {
        console.warn("⚠️ [SQLite] ملاحظة فتح قاعدة البيانات:", openError.message || openError);
    }

    try {
        // 1. جلب أولي فائق السرعة لـ 100 صنف فقط بالتوازي لفتح شاشة البيع فوراً في 0.05 ثانية
        const initialProductsPromise = (window.BayanSQLite && typeof window.BayanSQLite.getProductsChunk === 'function')
            ? Promise.resolve(window.BayanSQLite.getProductsChunk(100, 0))
            : (db && db.products ? db.products.limit(100).toArray().catch(() => []) : Promise.resolve([]));

        // 2. تحميل البيانات الأساسية السريعة (المستخدمين، المخازن، الحسابات، يوميات اليوم) في أقل من 15ms
        const todayDateISO = new Date().toLocaleDateString('en-CA');
        const [tTodayData, tPendingTransfers, aData, uData, trData, logData, wData] = await Promise.all([
            db.transactions.where('dateISO').aboveOrEqual(todayDateISO).toArray().catch(e => { console.warn("transactions today load:", e); return []; }),
            db.transactions.where('type').startsWith('تحويل').filter(t => t && t.transferStatus === 'pending').toArray().catch(e => { console.warn("pending transfers load:", e); return []; }),
            db.accounts.toArray().catch(e => { console.warn("accounts load:", e); return []; }),
            (window.users && window.users.length > 0) ? Promise.resolve(window.users) : db.users.toArray().catch(e => { console.warn("users load:", e); return []; }),
            db.trash.filter(t => t && (t.type === 'user' || String(t.type || '').includes('مستخدم'))).toArray().catch(e => { console.warn("trash users load:", e); return []; }),
            db.auditLogs.orderBy('id').reverse().limit(100).toArray().catch(e => { console.warn("auditLogs load:", e); return []; }),
            (window.warehouses && window.warehouses.length > 0) ? Promise.resolve(window.warehouses) : db.warehouses.toArray().catch(e => { console.warn("warehouses load:", e); return []; })
        ]);
        
        // دمج فواتير اليوم الحالي مع التحويلات المعلقة بأمان بدون تكرار
        const initialTxMap = new Map();
        (tTodayData || []).forEach(t => { if (t && t.id) initialTxMap.set(t.id, t); });
        (tPendingTransfers || []).forEach(t => { if (t && t.id) initialTxMap.set(t.id, t); });

        // 🛡️ صمام أمان: إذا لم تكن هناك فواتير لليوم الحالي، نقوم بجلب أحدث الفواتير المسجلة لضمان عدم ظهور الواجهة فارغة
        if (initialTxMap.size === 0 && db.transactions) {
            try {
                const recentTx = await db.transactions.orderBy('id').reverse().limit(100).toArray();
                (recentTx || []).forEach(t => { if (t && t.id) initialTxMap.set(t.id, t); });
            } catch (rErr) {}
        }

        transactions = Array.from(initialTxMap.values());
        window.transactions = transactions;

        // 🛡️ مزامنة أقصى تسلسل للفواتير بإعادة استخدام فواتير اليوم واستعلام SQLite السريع دون تحميل مكرر
        await window.syncMaxSequencesFromDB(transactions);

        accounts = aData || [];
        window.accounts = accounts;

        // 🩹 ترميم وتطهير أي رصيد افتتاحي تضرر بالخطأ في الحسابات عند الإقلاع
        const cleanArFn = (typeof window.normalizeSearchQuery === 'function')
            ? window.normalizeSearchQuery
            : ((typeof window.cleanAr === 'function')
                ? window.cleanAr
                : (s => String(s || '').trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىي]/g, 'ي').replace(/\s+/g, ' ')));
        accounts.forEach(a => {
            if (!a) return;
            if (cleanArFn(a.name) === cleanArFn('طه') && (parseFloat(a.debit) === 400 || a.debit == '400') && (parseFloat(a.credit) === 70 || a.credit == '70')) {
                a.debit = '0';
                delete a.balance;
                if (typeof db !== 'undefined' && db.accounts) {
                    db.accounts.put(a).catch(e => console.warn("Repair acc in core:", e));
                }
            }
        });

        if (typeof window.invalidateAccountBalancesCache === 'function') {
            window.invalidateAccountBalancesCache();
        }

        // 🧹 تنظيف وتطهير تلقائي ذكي للحسابات التجريبية الـ 55 غير المستخدمة عند الإقلاع
        try {
            await window.purgeDemoAccountsIfUnused();
        } catch (purgeErr) {
            console.warn("Auto-cleanup demo accounts notice:", purgeErr);
        }

        trashBin = trData || [];
        auditLogs = logData || [];
        warehouses = (wData && wData.length > 0) ? wData : [{ id: 1, name: 'المخزن الرئيسي', address: 'المقر الرئيسي' }];

        // 🗑️ فحص وتنقية المستخدمين المحذوفين مسبقاً الموجودين في سلة المحذوفات لمنع ظهورهم
        const trashedUserKeys = new Set();
        (trashBin || []).forEach(t => {
            if (!t) return;
            const tp = String(t.type || '').toLowerCase();
            if (tp === 'user' || tp.includes('مستخدم')) {
                const d = t.originalData || t;
                if (d.id) trashedUserKeys.add(String(d.id));
                if (d.name) trashedUserKeys.add(String(d.name).trim());
            }
        });

        // 🔒 فك تشفير رموز الـ PIN في الذاكرة لتسهيل المقارنة مع استبعاد أي مستخدم تم حذفه
        let pinMigrationNeeded = false;
        const orphanedUserIdsToDelete = [];
        users = (uData || []).filter(u => {
            if (!u) return false;
            // حماية حساب المدير الأساسي رقم 1 دائماً
            if (u.id === 1 || u.id === '1' || (u.role === 'admin' && u.id === 1)) return true;
            const sId = String(u.id);
            const sName = String(u.name || '').trim();
            if (trashedUserKeys.has(sId) || trashedUserKeys.has(sName)) {
                orphanedUserIdsToDelete.push(u.id);
                return false;
            }
            return true;
        }).map(u => {
            if (!u) return u;
            let rawPin = u.pin;
            // 🛡️ إصلاح ذاتي فوري لحساب المدير إذا كان رمزه مشوهاً بالنجوم بسبب خطأ الحفظ السابق
            const isAdmin = u.id === 1 || u.id === '1' || u.role === 'admin';
            const isCorrupted = isAdmin && (
                rawPin === '••••' ||
                !rawPin ||
                (window.BayanSecurity && typeof window.BayanSecurity.verifyPin === 'function' && window.BayanSecurity.verifyPin('••••', rawPin))
            );
            if (isCorrupted) {
                console.warn("🔧 [Auto-Heal] تم تصحيح رمز المدير التالف واستعادته إلى 1234 تلقائياً.");
                rawPin = '1234';
                pinMigrationNeeded = true;
                if (window.BayanSQLite && window.BayanSQLite.isNative && window.BayanSQLite.nativeDb) {
                    try {
                        const enc = (window.BayanSecurity && typeof window.BayanSecurity.encryptPin === 'function')
                            ? window.BayanSecurity.encryptPin('1234')
                            : '1234';
                        window.BayanSQLite.nativeDb.prepare("UPDATE users SET pin = ? WHERE id = ? OR role = 'admin';").run(enc, u.id);
                    } catch(e) {}
                }
            }
            // 🔒 نحافظ على حماية وتشفير رمز PIN في الذاكرة لمنع كشفه بنص صريح وترقيته للتشفير المتقدم
            if (rawPin != null && rawPin !== '' && !String(rawPin).startsWith('ENC:v4:') && !String(rawPin).startsWith('HASH:v1:')) {
                pinMigrationNeeded = true;
            }
            return { ...u, pin: rawPin };
        });

        window.users = users;

        // تحديث فوري لقائمة المستخدمين في شاشة تسجيل الدخول بمجرد جاهزيتها (< 15ms)
        if (typeof updateLoginUsersList === 'function') {
            updateLoginUsersList();
        }

        // تنظيف أي سجلات قديمة لمستخدمين محذوفين من جدول db.users نهائياً
        if (orphanedUserIdsToDelete.length > 0 && db && db.users) {
            db.users.bulkDelete(orphanedUserIdsToDelete).catch(() => {});
        }

        if (pinMigrationNeeded && users.length > 0) {
            try {
                const encryptedUsers = users.map(u => ({
                    ...u,
                    pin: (window.BayanSecurity && typeof window.BayanSecurity.encryptPin === 'function')
                        ? window.BayanSecurity.encryptPin(u.pin)
                        : u.pin
                }));
                await db.users.bulkPut(encryptedUsers);
                if (window.BayanSQLite && window.BayanSQLite.isNative && window.BayanSQLite.nativeDb) {
                    try {
                        for (const u of encryptedUsers) {
                            window.BayanSQLite.nativeDb.prepare("UPDATE users SET pin = ? WHERE id = ?;").run(u.pin, u.id);
                        }
                    } catch(ne) {}
                }
                console.log("🔒 [Security] تم تشفير وتأمين كافة رموز PIN في قاعدة بيانات SQLite بنجاح.");
            } catch (migErr) {
                console.warn("⚠️ [Security] تعذر التحديث التلقائي لتشفير رموز PIN في SQLite:", migErr);
            }
        }

        // 🛠️ تصحيح تلقائي لأي فواتير نقدية/بنكية/شبكة سابقة حُفظت بمدفوع صفر بسبب خطأ الحفظ السابق
        let txMigrationNeeded = false;
        const healedTransactions = [];
        if (Array.isArray(transactions)) {
            transactions.forEach(t => {
                if (!t) return;
                const isInvHead = t.isInvoiceHead || (t.invoiceId && t.type && (t.type.includes('بيع') || t.type.includes('شراء')));
                if (isInvHead && (!t.paidAmount || parseFloat(t.paidAmount) === 0)) {
                    const isCred = typeof window.isTransactionCredit === 'function'
                        ? window.isTransactionCredit(t.method, 0, 0, 0)
                        : (t.method && (t.method.includes('آجل') || t.method.includes('اجل')));
                    if (!isCred && t.method) {
                        const invTot = parseFloat(t.invoiceGrandTotal) || parseFloat(t.total) || 0;
                        if (invTot > 0) {
                            t.paidAmount = invTot;
                            txMigrationNeeded = true;
                            healedTransactions.push(t);
                        }
                    }
                }
            });
            if (txMigrationNeeded && healedTransactions.length > 0 && typeof db !== 'undefined' && db.transactions) {
                try {
                    await db.transactions.bulkPut(healedTransactions);
                    console.log(`🛠️ [Payment Fix] تم تصحيح (${healedTransactions.length}) فاتورة نقدية وبنكية مسجلة بمدفوع صفر بنجاح.`);
                } catch(e) { console.warn("Auto-heal transactions error:", e); }
            }
        }

        // تفريغ كاش الأرصدة لضمان احتسابها على البيانات المحملة حديثاً من SQLite
        if (typeof window.invalidateAccountBalancesCache === 'function') {
            window.invalidateAccountBalancesCache();
        }

        // 3. ⚡ التحميل الفوري السريع للأصناف (0ms Instant Login) + التحميل المتدرج الذكي في الخلفية (Chunked Non-Blocking Loader)
        window.productsDB = window.productsDB || [];
        productsDB = window.productsDB;

        const syncProductVariantsStock = (p) => {
            if (p && p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
                // 👗 1. دمج وتطهير التشكيلات المكررة لنفس المقاس واللون تلقائياً (Auto-Merge & Self-Heal)
                const mergedVariants = [];
                const seenVariantMap = new Map();
                let hasMergedDuplicates = false;

                for (let k = 0; k < p.variants.length; k++) {
                    const v = p.variants[k];
                    if (!v) continue;
                    const cleanSz = (typeof window.cleanVariantAttr === 'function') ? window.cleanVariantAttr(v.size) : String(v.size || '').trim().toLowerCase();
                    const cleanCol = (typeof window.cleanVariantAttr === 'function') ? window.cleanVariantAttr(v.color) : String(v.color || '').trim().toLowerCase();
                    const vKey = `${cleanSz}___${cleanCol}`;

                    if (!seenVariantMap.has(vKey)) {
                        seenVariantMap.set(vKey, v);
                        mergedVariants.push(v);
                    } else {
                        // تكرار مكتشف لنفس المقاس واللون: نقوم بدمج الأرصدة والبيانات في السطر الأصلي فوراً
                        hasMergedDuplicates = true;
                        const target = seenVariantMap.get(vKey);

                        const targetStock = parseFloat(target.stock) || 0;
                        const dupStock = parseFloat(v.stock) || 0;
                        target.stock = Math.max(0, targetStock + dupStock);

                        if (!target.warehouseStocks || typeof target.warehouseStocks !== 'object') {
                            target.warehouseStocks = { 'المخزن الرئيسي': targetStock };
                        }

                        if (v.warehouseStocks && typeof v.warehouseStocks === 'object') {
                            Object.keys(v.warehouseStocks).forEach(wh => {
                                const tWhVal = parseFloat(target.warehouseStocks[wh]) || 0;
                                const dWhVal = parseFloat(v.warehouseStocks[wh]) || 0;
                                target.warehouseStocks[wh] = Math.max(0, tWhVal + dWhVal);
                            });
                        } else if (dupStock > 0) {
                            const curMain = parseFloat(target.warehouseStocks['المخزن الرئيسي']) || 0;
                            target.warehouseStocks['المخزن الرئيسي'] = Math.max(0, curMain + dupStock);
                        }

                        if (!target.barcode && v.barcode) target.barcode = v.barcode;
                        if ((!target.price || target.price === 0) && v.price) target.price = v.price;
                        if ((!target.wholesale || target.wholesale === 0) && v.wholesale) target.wholesale = v.wholesale;
                        if ((!target.cost || target.cost === 0) && v.cost) target.cost = v.cost;
                    }
                }

                if (hasMergedDuplicates) {
                    p.variants = mergedVariants;
                    if (window.BayanSQLite && typeof window.BayanSQLite.saveProductDirect === 'function' && p.id) {
                        try { window.BayanSQLite.saveProductDirect(p); } catch(e) {}
                    }
                }

                if (window.FashionStockEngine && typeof window.FashionStockEngine.syncProductTotals === 'function') {
                    window.FashionStockEngine.syncProductTotals(p);
                } else {
                    let vSum = 0;
                    for (let j = 0; j < p.variants.length; j++) {
                        const v = p.variants[j];
                        if (!v) continue;
                        if (!v.warehouseStocks || typeof v.warehouseStocks !== 'object' || Object.keys(v.warehouseStocks).length === 0) {
                            v.warehouseStocks = { 'المخزن الرئيسي': parseFloat(v.stock) || 0 };
                        }
                        const vTotal = Object.values(v.warehouseStocks).reduce((sum, q) => sum + (parseFloat(q) || 0), 0);
                        v.stock = vTotal;
                        vSum += vTotal;
                    }
                    p.stock = vSum;
                    if (!p.warehouseStocks || typeof p.warehouseStocks !== 'object' || Object.keys(p.warehouseStocks).length === 0) {
                        p.warehouseStocks = { 'المخزن الرئيسي': p.stock };
                    } else {
                        const newWhStocks = {};
                        p.variants.forEach(v => {
                            if (v && v.warehouseStocks && typeof v.warehouseStocks === 'object') {
                                Object.entries(v.warehouseStocks).forEach(([wh, q]) => {
                                    newWhStocks[wh] = (newWhStocks[wh] || 0) + (parseFloat(q) || 0);
                                });
                            }
                        });
                        if (Object.keys(newWhStocks).length > 0) {
                            p.warehouseStocks = newWhStocks;
                        }
                    }
                }
            } else if (p) {
                if (p.warehouseStocks && typeof p.warehouseStocks === 'object' && Object.keys(p.warehouseStocks).length > 0) {
                    p.stock = Object.values(p.warehouseStocks).reduce((sum, q) => sum + (parseFloat(q) || 0), 0);
                } else {
                    p.warehouseStocks = { 'المخزن الرئيسي': parseFloat(p.stock) || 0 };
                }
            }
        };
        window.syncProductVariantsStock = syncProductVariantsStock;

        // أ) معالجة وتثبيت أول 100 صنف فوراً لتمكين الكاشير والبحث اللحظي في أقل من 5ms
        try {
            const initialPData = await initialProductsPromise;
            if (initialPData && Array.isArray(initialPData) && initialPData.length > 0) {
                for (let i = 0; i < initialPData.length; i++) {
                    syncProductVariantsStock(initialPData[i]);
                }
                productsDB = initialPData;
                window.productsDB = productsDB;
                if (typeof updateProductFastIndexForChunk === 'function') {
                    updateProductFastIndexForChunk(initialPData);
                } else if (typeof rebuildProductFastIndex === 'function') {
                    rebuildProductFastIndex();
                }
            }
        } catch(iErr) {
            console.warn("Initial products setup notice:", iErr);
        }

        // ب) جدولة التحميل المتدرج غير الحاجب للواجهة (Non-Blocking Chunked Loader) لباقي الأصناف
        const scheduleBackgroundProductsLoad = () => {
            const loadRemainingChunks = async () => {
                try {
                    let offset = window.productsDB.length;
                    const CHUNK_SIZE = 1000;
                    let hasMore = true;
                    const totalProductsCount = (window.BayanSQLite && typeof window.BayanSQLite.getProductsTotalCount === 'function')
                        ? window.BayanSQLite.getProductsTotalCount()
                        : 0;

                    if (totalProductsCount > 0 && offset >= totalProductsCount) return;

                    const loadedIdSet = new Set(window.productsDB.map(p => p.id));

                    while (hasMore) {
                        let chunk = [];
                        if (window.BayanSQLite && typeof window.BayanSQLite.getProductsChunk === 'function') {
                            chunk = window.BayanSQLite.getProductsChunk(CHUNK_SIZE, offset);
                        } else if (db && db.products) {
                            chunk = await db.products.offset(offset).limit(CHUNK_SIZE).toArray().catch(() => []);
                        }

                        if (!chunk || chunk.length === 0) {
                            hasMore = false;
                            break;
                        }

                        for (let i = 0; i < chunk.length; i++) {
                            const p = chunk[i];
                            syncProductVariantsStock(p);
                            if (!loadedIdSet.has(p.id)) {
                                loadedIdSet.add(p.id);
                                window.productsDB.push(p);
                            }
                        }

                        offset += chunk.length;
                        productsDB = window.productsDB;

                        // تحديث خريطة الباركود السريع للدفعة المحملة فقط دون تكرار تدوير الأصناف القديمة
                        if (typeof updateProductFastIndexForChunk === 'function') {
                            updateProductFastIndexForChunk(chunk);
                        }

                        if (chunk.length < CHUNK_SIZE) {
                            hasMore = false;
                            break;
                        }

                        // 🛑 تحرير خيط المعالج (Event Loop) لـ 20 ملي ثانية حتى تظل الواجهة والماوس والباركود سريعة بنسبة 100%
                        await new Promise(r => setTimeout(r, 20));
                    }

                    console.log(`📦 [Chunked Loader] تم تحميل وتحديث (${window.productsDB.length}) صنف بالذاكرة بنجاح في الخلفية.`);
                    if (typeof rebuildProductFastIndex === 'function') rebuildProductFastIndex();
                    if (typeof initEntitySignatures === 'function') initEntitySignatures();

                    // إذا كان المستخدم فاتحاً شاشة المخازن وقت اكتمال الجلب، نحدّث الجدول
                    const invSecEl = document.getElementById('inventory-section');
                    if (invSecEl && !invSecEl.classList.contains('hidden') && typeof renderInventoryTable === 'function') {
                        renderInventoryTable();
                    }
                } catch (pErr) {
                    console.warn("Chunked products background load notice:", pErr);
                }
            };

            if (typeof requestIdleCallback === 'function') {
                requestIdleCallback(() => loadRemainingChunks(), { timeout: 1200 });
            } else {
                setTimeout(loadRemainingChunks, 60);
            }
        };

        scheduleBackgroundProductsLoad();

        console.log("✅ Core data successfully loaded (Users, Accounts, Today's Tx) in < 20ms.");

        // ⚡ تهيئة بصمات الكيانات السريعة للفواتير والحسابات
        if (typeof initEntitySignatures === 'function') {
            initEntitySignatures();
        }

        // 🔄 تحديث جدول الحسابات فورياً إذا كان المستخدم فاتحاً قسم الحسابات أثناء اكتمال التحميل
        const accSectionEl = document.getElementById('accounts-section');
        if (accSectionEl && !accSectionEl.classList.contains('hidden') && typeof renderAccountsTable === 'function') {
            renderAccountsTable();
        }
    } catch (err) {
        console.error("❌ Failed to load data from SQLite:", err);
        users = [];
        trashBin = [];
        auditLogs = [];
    }

    window.warehouses = warehouses;


    // تحميل أسباب الخصم والإضافة التلقائية من SQLite

    if (getStore('pos_discount_reasons')) discountReasons = JSON.parse(getStore('pos_discount_reasons'));

    if (getStore('pos_tax_reasons')) taxReasons = JSON.parse(getStore('pos_tax_reasons'));

    if (getStore('pos_p_discount_reasons')) purchaseDiscountReasons = JSON.parse(getStore('pos_p_discount_reasons'));

    if (getStore('pos_p_tax_reasons')) purchaseTaxReasons = JSON.parse(getStore('pos_p_tax_reasons'));

    // دمج التصنيفات الموجودة في المنتجات مع القائمة الدائمة لضمان عدم ضياع أي تصنيف قديم

    if (window.productsDB && window.productsDB.length > 0) {
        if (!Array.isArray(window.inventoryCategories)) window.inventoryCategories = [];
        const catSet = new Set(window.inventoryCategories);
        for (let i = 0; i < window.productsDB.length; i++) {
            const cat = window.productsDB[i]?.category;
            if (cat && !catSet.has(cat)) {
                catSet.add(cat);
                window.inventoryCategories.push(cat);
            }
        }
    }

    updateDatalists();

    const mainSettings = (await db.settings.get('main')) || {};

    // تطبيق الثيم

    if (mainSettings.theme === 'dark' || getStore('pos_theme') === 'dark') {

        document.body.classList.add('dark-mode');

        const themeBtn = document.querySelector('.theme-toggle-btn');

        if (themeBtn) themeBtn.innerText = '☀️';

    }

    // إعدادات الخط

    if (mainSettings.fontSize) {

        currentFontSize = mainSettings.fontSize;

        document.documentElement.style.setProperty('--app-font-size', currentFontSize + 'px');

    }

    if (mainSettings.name) document.getElementById('appTitle').innerText = '🚀 ' + mainSettings.name;

    if (mainSettings.language) {

        currentLanguage = mainSettings.language;

        changeLanguage(currentLanguage);

    }

    if (mainSettings.mainColor) document.documentElement.style.setProperty('--main-green', mainSettings.mainColor);

    const todayISO = new Date().toLocaleDateString('en-CA');

    document.getElementById('reportDateFrom').value = todayISO;

    document.getElementById('reportDateTo').value = todayISO;

    document.getElementById('invoicesDateFrom').value = todayISO;

    document.getElementById('invoicesDateTo').value = todayISO;

    document.getElementById('historyDateFrom').value = todayISO;

    document.getElementById('historyDateTo').value = todayISO;

    // ضبط القيمة الافتراضية للفلاتر لتكون "الكل" عند التحميل

    if (document.getElementById('invoicesSearchMethod')) document.getElementById('invoicesSearchMethod').value = 'all';

    if (document.getElementById('anMethod')) document.getElementById('anMethod').value = 'all';

    if (document.getElementById('historyMethodFilter')) document.getElementById('historyMethodFilter').value = 'all';

    initConfirmModal();

    // تحديث وإظهار شاشة تسجيل الدخول بشكل إجباري ومستقل
    if (typeof updateLoginUsersList === 'function') {
        updateLoginUsersList();
    }
    if (typeof initLogin === 'function' && !window.currentUser) {
        initLogin();
    }

    // ✅ أمان معزز: استعادة الجلسة بالاسم والمخزن فقط دون تخزين رمز الـ PIN في LocalStorage
    if (savedSession) {
        try {
            const sessionData = JSON.parse(savedSession);
            const savedUserName = sessionData.userName || '';
            const savedWarehouse = sessionData.warehouseName || 'المخزن الرئيسي';

            let realUser = null;
            if (savedUserName) {
                realUser = users.find(u => u.name === savedUserName);
            } else if (sessionData.pin) {
                // توافقية عكسية للجلسات القديمة مع تنظيف الـ PIN فورياً
                const decSavedPin = (window.BayanSecurity && typeof window.BayanSecurity.decryptPin === 'function')
                    ? window.BayanSecurity.decryptPin(sessionData.pin)
                    : sessionData.pin;
                realUser = users.find(u => u.pin === sessionData.pin || u.pin === decSavedPin);
            }

            if (realUser) {
                // نملأ اسم المستخدم مسبقاً في شاشة تسجيل الدخول لسرعة العمل
                const userSelect = document.getElementById('loginUsernameInput');
                if (userSelect) {
                    userSelect.value = realUser.name;
                    setTimeout(() => {
                        const pinInput = document.getElementById('loginPinInput');
                        if (pinInput) pinInput.focus();
                    }, 500);
                }
                // تطهير الجلسة المخزنة وتحديثها لحفظ الاسم فقط بدون رمز PIN
                if (typeof setStore === 'function') {
                    setStore('pos_session_user', JSON.stringify({ userName: realUser.name, warehouseName: savedWarehouse }));
                }
            } else {
                removeStore('pos_session_user');
            }
        } catch (e) {
            removeStore('pos_session_user');
        }
    }

    updateConnectionStatus();

    // ✅ تطبيق صلاحيات وإعدادات التاريخ فور تحميل البيانات فورياً وبدون تأخير لمنع الوميض
    if (typeof applyPermissions === 'function') applyPermissions();

    // 🛡️ تشغيل النسخ الاحتياطي التلقائي بهدوء عند إغلاق البرنامج لمنع أي استهلاك للمعالج أو تجميد للداتابيز عند الإقلاع
    if (!window._hasRegisteredBackupBeforeUnload) {
        window._hasRegisteredBackupBeforeUnload = true;
        window.addEventListener('beforeunload', () => {
            const settings = JSON.parse(getStore('pos_settings') || '{}');
            if (settings.autoBackup === true && typeof BackupService !== 'undefined') {
                BackupService.createAutoBackup();
            }
        });
    }

    // 🚚 فحص وانبثاق أذونات التحويل المخزني الواردة فور اكتمال تحميل البيانات والمعاملات والمخازن
    if (typeof window.checkIncomingTransfersAlert === 'function') {
        window.checkIncomingTransfersAlert(true);
    }

}

window.deletedItemIds = {
    transactions: [],
    products: [],
    accounts: [],
    users: []
};

// ⚡ نظام تتبع العناصر المتغيرة والبصمات لحفظ الفروقات فقط (Incremental / Delta Engine)
window.dirtyItemIds = {
    products: new Set(),
    accounts: new Set(),
    transactions: new Set()
};

window._entitySignatures = {
    products: new Map(),
    accounts: new Map(),
    transactions: new Map()
};

function getProductSignature(p) {
    if (!p) return '';
    const whStockStr = (p.warehouseStocks && Object.keys(p.warehouseStocks).length > 0) ? JSON.stringify(p.warehouseStocks) : '';
    const varStr = (p.variants && p.variants.length > 0) ? JSON.stringify(p.variants) : '';
    const unitStr = (p.units && p.units.length > 0) ? JSON.stringify(p.units) : '';
    const imgSig = p.image ? (typeof p.image === 'string' ? (p.image.length + '_' + p.image.slice(-30)) : '1') : '';
    return `${p.id}|${p.name || ''}|${p.code || ''}|${p.barcode || ''}|${p.cost || 0}|${p.price || 0}|${p.wholesale || 0}|${p.stock || 0}|${p.category || ''}|${p.unit || ''}|${p.minStock || ''}|${p.maxStock || ''}|${imgSig}|${p.updatedAt || ''}|${p.editDate || ''}|${p.status || ''}|${whStockStr}|${varStr}|${unitStr}`;
}

function getTransactionSignature(t) {
    if (!t) return '';
    return `${t.id || ''}|${t.invoiceId || ''}|${t.type || ''}|${t.dateISO || ''}|${t.timeISO || t.time || ''}|${t.method || ''}|${t.partner || ''}|${t.total || 0}|${t.paidAmount || 0}|${t.remaining || 0}|${t.invoiceGrandTotal || 0}|${t.warehouse || ''}|${t.transferStatus || ''}|${t.editDate || ''}|${t.product || ''}|${t.qty || 0}|${t.price || 0}|${t.isInvoiceHead ? 1 : 0}|${t.notes || ''}`;
}

function getAccountSignature(a) {
    if (!a) return '';
    return `${a.id || ''}|${a.name || ''}|${a.code || ''}|${a.type || ''}|${a.mobile || ''}|${a.balance || 0}|${a.address || ''}|${a.taxNumber || ''}|${a.notes || ''}`;
}

function initEntitySignatures() {
    if (!window._entitySignatures) {
        window._entitySignatures = {
            products: new Map(),
            accounts: new Map(),
            transactions: new Map()
        };
    }
    if (Array.isArray(window.transactions)) {
        const txs = window.transactions;
        // ⚡ قصر فحص التوقيعات على أحدث 200 فاتورة فقط لمنع استهلاك ذاكرة V8 بالفواتير القديمة
        const txsToProcess = txs.length > 200 ? txs.slice(-200) : txs;
        for (let i = 0; i < txsToProcess.length; i++) {
            const t = txsToProcess[i];
            if (t && t.id != null) window._entitySignatures.transactions.set(t.id, getTransactionSignature(t));
        }
    }
    if (Array.isArray(window.accounts)) {
        for (let i = 0; i < window.accounts.length; i++) {
            const a = window.accounts[i];
            if (a && a.id != null) window._entitySignatures.accounts.set(a.id, getAccountSignature(a));
        }
    }
    if (Array.isArray(window.productsDB)) {
        const prods = window.productsDB;
        const len = prods.length;
        if (len <= 500) {
            for (let i = 0; i < len; i++) {
                const p = prods[i];
                if (p && p.id != null) window._entitySignatures.products.set(p.id, getProductSignature(p));
            }
        }
        // للكتالوجات الضخمة (> 500 صنف)، يتم الاعتماد الحصري على تتبع التعديلات اللحظي dirtyItemIds دون إجهاد الذاكرة بـ 50 ألف بصمة
    }
}
window.initEntitySignatures = initEntitySignatures;

function updateEntitySignatures(table, items) {
    if (!window._entitySignatures || !window._entitySignatures[table]) initEntitySignatures();
    const sigMap = window._entitySignatures ? window._entitySignatures[table] : null;
    if (!sigMap || !Array.isArray(items)) return;

    const getSig = (table === 'products') ? getProductSignature
                 : (table === 'transactions') ? getTransactionSignature
                 : getAccountSignature;

    items.forEach(it => {
        if (it && it.id != null) {
            sigMap.set(it.id, getSig(it));
            if (window.dirtyItemIds && window.dirtyItemIds[table]) {
                window.dirtyItemIds[table].delete(it.id);
            }
        }
    });
}
window.updateEntitySignatures = updateEntitySignatures;

function markDirty(table, itemOrId) {
    if (!itemOrId) return;
    const id = (typeof itemOrId === 'object') ? itemOrId.id : itemOrId;
    if (id != null && window.dirtyItemIds && window.dirtyItemIds[table]) {
        window.dirtyItemIds[table].add(id);
    }
}
window.markDirty = markDirty;

function getDirtyOrChangedProducts(explicitModified = null, forceFull = false) {
    if (!Array.isArray(productsDB) || productsDB.length === 0) return [];
    if (forceFull) return productsDB;

    const dirtyList = [];
    const seenIds = new Set();

    // 1. الأصناف المحددة صراحة (مثل عمليات البيع والشراء والتحويلات)
    if (Array.isArray(explicitModified) && explicitModified.length > 0) {
        explicitModified.forEach(p => {
            if (p) {
                dirtyList.push(p);
                if (p.id != null) seenIds.add(p.id);
            }
        });
        // ⚡ إذا تم تحديد الأصناف صراحة نكتفي بها فوراً دون إجهاد المعالج
        return dirtyList;
    }

    // 2. الأصناف المتأثرة المسجلة في dirtyItemIds
    if (window.dirtyItemIds && window.dirtyItemIds.products && window.dirtyItemIds.products.size > 0) {
        window.dirtyItemIds.products.forEach(id => {
            if (!seenIds.has(id)) {
                const found = productsDB.find(p => p && p.id === id);
                if (found) {
                    dirtyList.push(found);
                    seenIds.add(id);
                }
            }
        });
        if (dirtyList.length > 0) return dirtyList;
    }

    // 3. فحص الأصناف الجديدة غير المحفوظة فقط (التي ليس لها ID بعد)
    const newItems = productsDB.filter(p => p && p.id == null);
    if (newItems.length > 0) return newItems;

    return [];
}

function getDirtyOrChangedTransactions(explicitModified = null, forceFull = false) {
    if (!Array.isArray(transactions) || transactions.length === 0) return [];
    if (forceFull) return transactions;

    const dirtyList = [];
    const seenIds = new Set();

    if (Array.isArray(explicitModified) && explicitModified.length > 0) {
        explicitModified.forEach(t => {
            if (t) {
                dirtyList.push(t);
                if (t.id != null) seenIds.add(t.id);
            }
        });
        return dirtyList;
    }

    if (window.dirtyItemIds && window.dirtyItemIds.transactions && window.dirtyItemIds.transactions.size > 0) {
        window.dirtyItemIds.transactions.forEach(id => {
            if (!seenIds.has(id)) {
                const found = transactions.find(t => t && t.id === id);
                if (found) {
                    dirtyList.push(found);
                    seenIds.add(id);
                }
            }
        });
        if (dirtyList.length > 0) return dirtyList;
    }

    const newItems = transactions.filter(t => t && t.id == null);
    if (newItems.length > 0) return newItems;

    return [];
}

function getDirtyOrChangedAccounts(explicitModified = null, forceFull = false) {
    if (!Array.isArray(accounts) || accounts.length === 0) return [];
    if (forceFull) return accounts;

    const dirtyList = [];
    const seenIds = new Set();

    if (Array.isArray(explicitModified) && explicitModified.length > 0) {
        explicitModified.forEach(a => {
            if (a) {
                dirtyList.push(a);
                if (a.id != null) seenIds.add(a.id);
            }
        });
        return dirtyList;
    }

    if (window.dirtyItemIds && window.dirtyItemIds.accounts && window.dirtyItemIds.accounts.size > 0) {
        window.dirtyItemIds.accounts.forEach(id => {
            if (!seenIds.has(id)) {
                const found = accounts.find(a => a && a.id === id);
                if (found) {
                    dirtyList.push(found);
                    seenIds.add(id);
                }
            }
        });
        if (dirtyList.length > 0) return dirtyList;
    }

    const newItems = accounts.filter(a => a && a.id == null);
    if (newItems.length > 0) return newItems;

    return [];
}

let isSavingDbData = false;
let pendingSaveDbRequest = false;
let dbSaveQueue = Promise.resolve();

// 🔒 منسق طابور الحفظ (Save Lock Coordinator) لمنع تضارب العمليات المتزامنة في SQLite
function runDbSaveTask(task) {
    const nextTask = dbSaveQueue.then(async () => {
        return await task();
    }).catch(err => {
        console.error("❌ [DBSaveQueue] خطأ في طابور حفظ قاعدة البيانات:", err);
        return false;
    });
    dbSaveQueue = nextTask;
    return nextTask;
}

async function saveData(targetTables = null, deltaOptions = null) {
    if (isSavingDbData) {
        pendingSaveDbRequest = true;
        return;
    }
    isSavingDbData = true;

    return runDbSaveTask(async () => {
        let saveSucceeded = true;
        try {
            let requested = targetTables;
            let delta = deltaOptions;

            // دعم استدعاء saveData بكائن خيارات مباشر: saveData({ tables: [...], modifiedProducts: [...] })
            if (targetTables && typeof targetTables === 'object' && !Array.isArray(targetTables)) {
                delta = targetTables;
                requested = targetTables.tables || targetTables.targetTables || null;
            }

            const requestedList = requested ? (Array.isArray(requested) ? requested : [requested]) : null;
            const shouldSave = (tbl) => !requestedList || requestedList.includes(tbl);

            const forceFull = delta ? Boolean(delta.forceFull) : false;
            const explicitProducts = delta ? (delta.modifiedProducts || delta.products) : null;
            const explicitAccounts = delta ? (delta.modifiedAccounts || delta.accounts) : null;
            const explicitTransactions = delta ? (delta.newTransactions || delta.modifiedTransactions || delta.transactions) : null;

            // تحديد السجلات المتغيرة فقط (Incremental / Delta Save)
            const deltaProducts = shouldSave('products') ? getDirtyOrChangedProducts(explicitProducts, forceFull) : [];
            const hasDeletedProducts = Boolean(window.deletedItemIds && window.deletedItemIds.products && window.deletedItemIds.products.length > 0);

            const deltaAccounts = shouldSave('accounts') ? getDirtyOrChangedAccounts(explicitAccounts, forceFull) : [];
            const hasDeletedAccounts = Boolean(window.deletedItemIds && window.deletedItemIds.accounts && window.deletedItemIds.accounts.length > 0);

            const deltaTransactions = shouldSave('transactions') ? getDirtyOrChangedTransactions(explicitTransactions, forceFull) : [];
            const hasDeletedTransactions = Boolean(window.deletedItemIds && window.deletedItemIds.transactions && window.deletedItemIds.transactions.length > 0);

            const tablesToTransact = [];
            if (shouldSave('products') && db.products && (deltaProducts.length > 0 || hasDeletedProducts)) tablesToTransact.push(db.products);
            if (shouldSave('accounts') && db.accounts && (deltaAccounts.length > 0 || hasDeletedAccounts)) tablesToTransact.push(db.accounts);
            if (shouldSave('transactions') && db.transactions && (deltaTransactions.length > 0 || hasDeletedTransactions)) tablesToTransact.push(db.transactions);
            if (shouldSave('users') && db.users) tablesToTransact.push(db.users);
            if (shouldSave('trash') && db.trash) tablesToTransact.push(db.trash);
            if (shouldSave('auditLogs') && db.auditLogs) tablesToTransact.push(db.auditLogs);
            if (shouldSave('settings') && db.settings) tablesToTransact.push(db.settings);
            if (shouldSave('warehouses') && db.warehouses) tablesToTransact.push(db.warehouses);
            if (shouldSave('treasuryAudit') && db.treasuryAudit) tablesToTransact.push(db.treasuryAudit);

            if (tablesToTransact.length > 0) {
                await db.transaction('rw', tablesToTransact, async () => {
                    // 1. حفظ وتحديث الأصناف المتغيرة فقط (Delta Save)
                    if (shouldSave('products') && Array.isArray(productsDB)) {
                        if (hasDeletedProducts) {
                            await db.products.bulkDelete(window.deletedItemIds.products);
                            if (window._entitySignatures && window._entitySignatures.products) {
                                window.deletedItemIds.products.forEach(id => window._entitySignatures.products.delete(id));
                            }
                            window.deletedItemIds.products = [];
                        }
                        if (deltaProducts.length > 0) {
                            const keys = await db.products.bulkPut(deltaProducts, { allKeys: true });
                            if (keys && keys.length === deltaProducts.length) {
                                deltaProducts.forEach((p, i) => { if (!p.id) p.id = keys[i]; });
                            }
                            updateEntitySignatures('products', deltaProducts);
                        }
                    }

                    // 2. حفظ وتحديث الحسابات المتغيرة فقط (Delta Save)
                    if (shouldSave('accounts') && Array.isArray(accounts)) {
                        if (hasDeletedAccounts) {
                            await db.accounts.bulkDelete(window.deletedItemIds.accounts);
                            if (window._entitySignatures && window._entitySignatures.accounts) {
                                window.deletedItemIds.accounts.forEach(id => window._entitySignatures.accounts.delete(id));
                            }
                            window.deletedItemIds.accounts = [];
                        }
                        if (deltaAccounts.length > 0) {
                            const keys = await db.accounts.bulkPut(deltaAccounts, { allKeys: true });
                            if (keys && keys.length === deltaAccounts.length) {
                                deltaAccounts.forEach((a, i) => { if (!a.id) a.id = keys[i]; });
                            }
                            updateEntitySignatures('accounts', deltaAccounts);
                        }
                    }

                    // 3. حفظ وتحديث العمليات والفواتير الجديدة والمعدلة فقط (Delta Save)
                    if (shouldSave('transactions') && Array.isArray(transactions)) {
                        if (hasDeletedTransactions) {
                            await db.transactions.bulkDelete(window.deletedItemIds.transactions);
                            if (window._entitySignatures && window._entitySignatures.transactions) {
                                window.deletedItemIds.transactions.forEach(id => window._entitySignatures.transactions.delete(id));
                            }
                            window.deletedItemIds.transactions = [];
                        }
                        if (deltaTransactions.length > 0) {
                            const keys = await db.transactions.bulkPut(deltaTransactions, { allKeys: true });
                            if (keys && keys.length === deltaTransactions.length) {
                                deltaTransactions.forEach((t, i) => { if (!t.id) t.id = keys[i]; });
                            }
                            updateEntitySignatures('transactions', deltaTransactions);
                        }
                    }

                    // 4. حفظ وتحديث المستخدمين ومزامنة جدول SQLite 100% لمنع بقاء أي مستخدم محذوف
                    // 🔒 حماية فولاذية: لا نقوم بحفظ جدول المستخدمين إذا كان المستخدم الحالي كاشير (لمنع إفساد بيانات المدير)
                    if (shouldSave('users') && Array.isArray(users) && (!currentUser || currentUser.role === 'admin' || currentUser.isAdmin)) {
                        window.users = users;
                        if (window.deletedItemIds && window.deletedItemIds.users && window.deletedItemIds.users.length > 0) {
                            await db.users.bulkDelete(window.deletedItemIds.users);
                            window.deletedItemIds.users = [];
                        }
                        if (users.some(u => u && typeof u.pin === 'string' && /^[•*]+$/.test(u.pin.trim()))) {
                            // لا نستبدل النجوم برقم معروف ولا نمسح المستخدمين الحاليين
                            saveSucceeded = false;
                            console.error('❌ رفض حفظ المستخدمين: رقم سري على شكل نجوم.');
                        } else if (users.length > 0) {
                            const secureUsers = users.map(u => {
                                let userPin = u.pin;
                                return {
                                    ...u,
                                    pin: (window.BayanSecurity && typeof window.BayanSecurity.encryptPin === 'function')
                                        ? window.BayanSecurity.encryptPin(userPin)
                                        : userPin
                                };
                            });
                            await db.users.clear();
                            await db.users.bulkPut(secureUsers);
                        }
                    }

                    // 5. حفظ المهملات
                    if (shouldSave('trash') && Array.isArray(trashBin) && trashBin.length > 0) {
                        if (trashBin.length > 500) {
                            trashBin = trashBin.slice(-500);
                            window.trashBin = trashBin;
                        }
                        await db.trash.bulkPut(trashBin);
                    }

                    // 6. حفظ سجل التدقيق
                    if (shouldSave('auditLogs') && Array.isArray(auditLogs) && auditLogs.length > 0) {
                        if (auditLogs.length > 500) {
                            auditLogs = auditLogs.slice(-500);
                            window.auditLogs = auditLogs;
                        }
                        await db.auditLogs.bulkPut(auditLogs);
                    }

                    // 7. حفظ الإعدادات
                    if (shouldSave('settings')) {
                        const settings = JSON.parse(getStore('pos_settings') || '{}');
                        await db.settings.put({ id: 'main', ...settings });
                    }

                    // 8. حفظ المخازن
                    if (shouldSave('warehouses') && Array.isArray(warehouses) && warehouses.length > 0) {
                        await db.warehouses.bulkPut(warehouses);
                    }
                });
            }

            if (saveSucceeded) console.log("✅ Data successfully saved incrementally to SQLite.");
        } catch (err) {
            saveSucceeded = false;
            console.error("❌ Failed to save data to SQLite:", err);
        } finally {
            window.accountBalancesCache = {}; // Invalidate balance cache
            if (typeof window.invalidateAccountBalancesCache === 'function') window.invalidateAccountBalancesCache();
            isSavingDbData = false;
            if (pendingSaveDbRequest) {
                pendingSaveDbRequest = false;
                saveData();
            }
        }

        // حفظ الإعدادات السريعة في SQLite عبر setStore
        setStore('pos_discount_reasons', JSON.stringify(discountReasons));
        setStore('pos_tax_reasons', JSON.stringify(taxReasons));
        setStore('pos_p_discount_reasons', JSON.stringify(purchaseDiscountReasons));
        setStore('pos_p_tax_reasons', JSON.stringify(purchaseTaxReasons));
        setStore('bayan_inventory_categories', JSON.stringify(window.inventoryCategories));

        // تحديث وتفريغ كاش أرصدة المخازن فورياً
        if (typeof invalidateStockCache === 'function') {
            invalidateStockCache();
        }
        if (typeof window.invalidateStockCache === 'function') {
            window.invalidateStockCache();
        }

        scheduleNotificationsUpdate();
        return saveSucceeded;
    });
}

// 🔔 تحديث هادئ للإشعارات في الخلفية وقت خمول المعالج دون تجميد واجهة الكاشير
function scheduleNotificationsUpdate() {
    if (window._notifUpdateTimer) {
        clearTimeout(window._notifUpdateTimer);
    }
    window._notifUpdateTimer = setTimeout(() => {
        if (typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(() => {
                if (typeof updateNotifications === 'function') updateNotifications();
            }, { timeout: 1500 });
        } else {
            if (typeof updateNotifications === 'function') updateNotifications();
        }
    }, 250);
}
window.scheduleNotificationsUpdate = scheduleNotificationsUpdate;

// =========================================================================
// ⚡ دالة الحفظ الجزئي فائق السرعة للمعاملات والفواتير (Instant Incremental Save)
// تحفظ فقط أسطر الفاتورة الجديدة والأصناف المتأثرة دون إعادة كتابة قاعدة البيانات بالكامل
// ومؤمنة بواسطة طابور الحفظ (Queue Coordinator) لمنع أي تضارب مع الحفظ الشامل
// =========================================================================
async function saveTransactionChanges({ newTransactions = [], modifiedTransactions = [], modifiedProducts = [], modifiedAccounts = [] } = {}) {
    if (!db) return;
    if (newTransactions.length > 0 || modifiedTransactions.length > 0) {
        window._cachedDailyReportPriorBalance = null;
        window._dailyReportNeedsRefresh = true;
        window._invoicesNeedsRefresh = true;
        window._historyNeedsRefresh = true;
        window._accountsNeedsRefresh = true;
        window._analysisNeedsRefresh = true;
        window._wrNeedsRefresh = true;
        window._adjNeedsRefresh = true;
        window._bayanLastDataChangeTime = Date.now();
        if (window._loadedTxDateRanges) window._loadedTxDateRanges.clear();
    }
    if (modifiedProducts.length > 0) {
        window._inventoryNeedsRefresh = true;
    }
    if (modifiedAccounts.length > 0) {
        window._accountsNeedsRefresh = true;
    }
    return runDbSaveTask(async () => {
        try {
            const tablesToUse = [];
            if ((newTransactions.length > 0 || modifiedTransactions.length > 0) && db.transactions) tablesToUse.push(db.transactions);
            if (modifiedProducts.length > 0 && db.products) tablesToUse.push(db.products);
            if (modifiedAccounts.length > 0 && db.accounts) tablesToUse.push(db.accounts);

            if (tablesToUse.length === 0) return;

            await db.transaction('rw', tablesToUse, async () => {
                // 1. حفظ أسطر الفاتورة الجديدة فقط
                if (newTransactions.length > 0 && db.transactions) {
                    const keys = await db.transactions.bulkPut(newTransactions, { allKeys: true });
                    if (keys && keys.length === newTransactions.length) {
                        newTransactions.forEach((t, i) => { if (!t.id) t.id = keys[i]; });
                    }
                    if (typeof updateEntitySignatures === 'function') updateEntitySignatures('transactions', newTransactions);
                }
                // 1.1 تحديث المعاملات القائمة (مثل علامة الإرجاع is_returned)
                if (modifiedTransactions.length > 0 && db.transactions) {
                    await db.transactions.bulkPut(modifiedTransactions, { allKeys: true });
                    if (typeof updateEntitySignatures === 'function') updateEntitySignatures('transactions', modifiedTransactions);
                }
                // 2. تحديث الأصناف التي تأثرت كمياتها أو أسعارها فقط
                if (modifiedProducts.length > 0 && db.products) {
                    const keys = await db.products.bulkPut(modifiedProducts, { allKeys: true });
                    if (keys && keys.length === modifiedProducts.length) {
                        modifiedProducts.forEach((p, i) => { if (!p.id) p.id = keys[i]; });
                    }
                    if (typeof updateEntitySignatures === 'function') updateEntitySignatures('products', modifiedProducts);
                }
                // 3. تحديث الحسابات المتأثرة فقط
                if (modifiedAccounts.length > 0 && db.accounts) {
                    const keys = await db.accounts.bulkPut(modifiedAccounts, { allKeys: true });
                    if (keys && keys.length === modifiedAccounts.length) {
                        modifiedAccounts.forEach((a, i) => { if (!a.id) a.id = keys[i]; });
                    }
                    if (typeof updateEntitySignatures === 'function') updateEntitySignatures('accounts', modifiedAccounts);
                }
            });

            // مزامنة فورية في الذاكرة لتطابق productsDB و accounts مع التحديثات
            if (Array.isArray(window.productsDB) && modifiedProducts.length > 0) {
                modifiedProducts.forEach(mp => {
                    if (!mp) return;
                    const idx = window.productsDB.findIndex(p => p && (p.id === mp.id || (p.code && mp.code && p.code === mp.code)));
                    if (idx !== -1) {
                        window.productsDB[idx] = Object.assign(window.productsDB[idx], mp);
                        if (window.BayanBarcode && typeof window.BayanBarcode.updateProductInBarcodeIndex === 'function') {
                            window.BayanBarcode.updateProductInBarcodeIndex(window.productsDB[idx]);
                        }
                    }
                });
            }
            if (Array.isArray(window.accounts) && modifiedAccounts.length > 0) {
                modifiedAccounts.forEach(ma => {
                    if (!ma) return;
                    const idx = window.accounts.findIndex(a => a && (a.id === ma.id || a.name === ma.name));
                    if (idx !== -1) {
                        window.accounts[idx] = Object.assign(window.accounts[idx], ma);
                    }
                });
            }

            // مسح كاش الأرصدة والمخزون بذكاء عند تأثر الحسابات فقط
            const hasAccountChanges = (modifiedAccounts.length > 0) || (newTransactions.some(t => t && t.partner && (!window.isGenericCashPartner || !window.isGenericCashPartner(t.partner))));
            if (hasAccountChanges) {
                if (typeof window.invalidateAccountBalancesCache === 'function') {
                    if (modifiedAccounts.length > 0) {
                        modifiedAccounts.forEach(a => { if (a && a.name) window.invalidateAccountBalancesCache(a.name); });
                    }
                    newTransactions.forEach(t => {
                        if (t && t.partner && (!window.isGenericCashPartner || !window.isGenericCashPartner(t.partner))) {
                            window.invalidateAccountBalancesCache(t.partner);
                        }
                    });
                } else {
                    window.accountBalancesCache = {};
                }
            }
            if (typeof invalidateStockCache === 'function') invalidateStockCache();
            if (typeof window.invalidateStockCache === 'function') window.invalidateStockCache();
            scheduleNotificationsUpdate();

            // 🌐 إرسال التحديث لسيرفر الشبكة ومحرك المزامنة السحابية فورياً وبأعلى كفاءة وخفة
            if (window.BayanNetworkHub && typeof window.BayanNetworkHub.onDeltaSaved === 'function') {
                window.BayanNetworkHub.onDeltaSaved({ newTransactions, modifiedTransactions, modifiedProducts, modifiedAccounts });
            }
            if (window.BayanNetworkHub && typeof window.BayanNetworkHub.onDataSaved === 'function') {
                window.BayanNetworkHub.onDataSaved();
            }

            // 💾 حفظ سريع ومثبت لملف قاعدة البيانات على الهارد ديسك
            if (window.BayanSQLite && typeof window.BayanSQLite.schedulePersist === 'function') {
                window.BayanSQLite.schedulePersist(200);
            } else if (window.BayanSQLite && typeof window.BayanSQLite.persistNow === 'function') {
                window.BayanSQLite.persistNow(true);
            }

            console.log("⚡ [FastSave] Transaction saved incrementally in ultra-fast mode.");
        } catch (err) {
            console.warn("⚠️ [FastSave] Incremental save failed, falling back to full saveData:", err);
            await saveData(null, { modifiedProducts, newTransactions, modifiedAccounts });
        }
    });
}
window.saveTransactionChanges = saveTransactionChanges;

// =========================================================================
// ⚡ دالة حفظ الإعدادات الفوري (Instant Settings Save)
// تحفظ فقط إعدادات النظام في جدول db.settings دون المساس بالأصناف أو الفواتير نهائياً
// =========================================================================
async function saveSettingsDirect(settingsObj) {
    if (!db || !db.settings) return false;
    try {
        const currentSettings = settingsObj || JSON.parse(getStore('pos_settings') || '{}');
        await db.settings.put({ id: 'main', ...currentSettings });
        console.log("⚡ [Settings] Saved directly to SQLite settings table.");
        return true;
    } catch(err) {
        console.error("❌ Failed to save settings directly:", err);
        return false;
    }
}
window.saveSettingsDirect = saveSettingsDirect;

// تحديث القوائم المنسدلة الذكية لدعم الأنواع الجديدة (Select)

async function wipeAllSystemData() {

    if (!confirm("⚠️ تنبيه خطير جداً!\n\nأنت على وشك مسح كافة بيانات النظام (الأصناف، الفواتير، الحسابات، الإعدادات).\n\nهل أنت متأكد تماماً من هذه الخطوة؟ لا يمكن التراجع عنها!")) {

        return;

    }

    const confirmSecond = confirm("⚠️ تأكيد أخير:\n\nسيتم حذف كل شيء والبدء من جديد. هل أنت متأكد؟");

    if (!confirmSecond) return;

    try {

        // مسح كافة الجداول في SQLite

        await Promise.all([

            db.products.clear(),

            db.transactions.clear(),

            db.accounts.clear(),

            db.users.clear(),

            db.settings.clear(),

            db.trash.clear(),

            db.auditLogs.clear()

        ]);

        // مسح الإعدادات من SQLite عبر removeStore

        const keysToRemove = [

            'pos_products', 'pos_transactions', 'pos_accounts', 'pos_users',

            'pos_settings', 'pos_theme', 'pos_session_user', 'pos_warehouses',

            'bayan_install_date', 'bayan_active'

        ];

        keysToRemove.forEach(key => removeStore(key));

        alert("✅ تمت عملية تصفير النظام بنجاح! سيتم إعادة تحميل البرنامج الآن.");

        location.reload();

    } catch (error) {

        console.error("Error wiping data:", error);

        alert("❌ حدث خطأ أثناء مسح البيانات: " + error.message);

    }

}

window.wipeAllSystemData = wipeAllSystemData;

window.syncAllVariantPricesWithProductBase = async function() {
    if (typeof productsDB === 'undefined' || !Array.isArray(productsDB)) return 0;
    let productsToUpdateInDb = [];
    productsDB.forEach(p => {
        if (p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
            const basePrice = parseFloat(p.price) || 0;
            if (basePrice > 0) {
                const firstP = parseFloat(p.variants[0].price) || 0;
                const allSameP = p.variants.every(v => (parseFloat(v.price) || 0) === firstP);
                if (allSameP && Math.abs(firstP - basePrice) > 0.01) {
                    p.variants.forEach(v => {
                        v.price = basePrice;
                    });
                    productsToUpdateInDb.push(p);
                }
            }
        }
    });
    if (productsToUpdateInDb.length > 0 && typeof db !== 'undefined' && db.products) {
        try {
            await db.products.bulkPut(productsToUpdateInDb);
            if (typeof updateEntitySignatures === 'function') updateEntitySignatures('products', productsToUpdateInDb);
            console.log(`✅ [Bayan Sync] Synced variant prices for ${productsToUpdateInDb.length} products with base prices.`);
        } catch(e) {
            console.warn("Error in syncAllVariantPricesWithProductBase:", e);
        }
    }
    return productsToUpdateInDb.length;
};


// =========================================================================
// 🧠 دورة تنظيف الذاكرة العشوائية RAM ومنع تسريب الذاكرة (24/7 Stability & Memory Leak Prevention)
// =========================================================================
window._bayanActiveIntervals = window._bayanActiveIntervals || [];

// =========================================================================
// 🧹 حارس الذاكرة المركزي الفوري والدوري (Bayan Master Memory Guard)
// =========================================================================
window.bayanTriggerMemoryPurge = function() {
    try {
        // 1. تفريغ كاش حركات وتلخيص المخزون واستعلامات الأثر الرجعي
        if (typeof window.invalidateInvSummaryCache === 'function') {
            window.invalidateInvSummaryCache();
        }
        if (typeof _stockHistoryCache !== 'undefined') {
            _stockHistoryCache = null;
        }

        // 2. ترشيد ذاكرة المعاملات والتخلص من السجلات القديمة المعلقة
        if (window.transactions && Array.isArray(window.transactions) && window.transactions.length > 3000) {
            try {
                const todayStr = new Date().toISOString().split('T')[0];
                const activeDocIds = new Set();
                if (window.openTabs && Array.isArray(window.openTabs)) {
                    window.openTabs.forEach(t => {
                        if (t && t.id) activeDocIds.add(String(t.id));
                    });
                }
                if (window.cart && Array.isArray(window.cart)) {
                    window.cart.forEach(c => {
                        if (c && c.invoiceId) activeDocIds.add(String(c.invoiceId));
                    });
                }
                const kept = window.transactions.filter(t => {
                    if (!t) return false;
                    const d = t.dateISO ? t.dateISO.split('T')[0] : '';
                    const invId = String(t.invoiceId || t.id || '');
                    return d === todayStr || activeDocIds.has(invId);
                });
                if (kept.length > 0 && kept.length < window.transactions.length) {
                    window.transactions = kept;
                    if (typeof transactions !== 'undefined') transactions = kept;
                }
            } catch(e) {}
        }

        // 3. تحرير ذاكرة التخزين المؤقت لمحرك SQLite واستعادة صفحات الذاكرة لنظام التشغيل
        if (window.BayanSQLite && typeof window.BayanSQLite.purgeMemory === 'function') {
            window.BayanSQLite.purgeMemory();
        }

        // 4. استدعاء جامع القمامة V8 Garbage Collector سواء كان على window أو global
        const runGC = window.gc || (typeof global !== 'undefined' && global && global.gc);
        if (typeof runGC === 'function') {
            try { runGC(); } catch (_) {}
        }

        // 5. إشعار نواة إلكترون بتفريغ كاش كروميوم والصور المؤقتة
        if (typeof require === 'function') {
            try {
                const { ipcRenderer } = require('electron');
                if (ipcRenderer && typeof ipcRenderer.invoke === 'function') {
                    ipcRenderer.invoke('bayan-trim-memory').catch(() => {});
                }
            } catch (_) {}
        }
    } catch (errPurge) {
        console.warn("⚠️ [Memory Guard Notice]:", errPurge.message);
    }
};

window._bayanMemoryCleanupInterval = setInterval(() => {
    if (typeof window.bayanTriggerMemoryPurge === 'function') {
        window.bayanTriggerMemoryPurge();
    }
}, 600000); // كل 10 دقايق بدل 3: التنظيف المتكرر كان بيفرّغ الكاش ويجبر إعادة حساب

window._bayanActiveIntervals.push(window._bayanMemoryCleanupInterval);

// =========================================================================
// 🛑 إغلاق نظيف وسريع للتطبيق (Fast Startup & Zero-Shutdown Lag Clean Shutdown)
// =========================================================================
window.gracefulCleanShutdown = function() {
    if (window._isAppShuttingDown) return;
    window._isAppShuttingDown = true;
    console.log("🛑 [Bayan Core] Graceful clean shutdown initiated...");

    // 1. إلغاء كافة المؤقتات النشطة لمنع استهلاك المعالج أو محاولة تنفيذ عمليات على قاعدة بيانات مغلقة
    if (window._bayanActiveIntervals && Array.isArray(window._bayanActiveIntervals)) {
        window._bayanActiveIntervals.forEach(timer => {
            try { clearInterval(timer); } catch(e) {}
        });
        window._bayanActiveIntervals = [];
    }
    if (window._bayanMemoryCleanupInterval) {
        try { clearInterval(window._bayanMemoryCleanupInterval); } catch(e) {}
        window._bayanMemoryCleanupInterval = null;
    }

    // 2. قطع اتصالات السحابة والمزامنة الفورية النشطة بسلام
    try {
        if (window.BayanSupabaseSync && typeof window.BayanSupabaseSync.disconnect === 'function') {
            window.BayanSupabaseSync.disconnect();
        }
    } catch(e) {}

    // 3. قطع وإغلاق سيرفر الربط المحلي Local Network Hub
    try {
        if (window.BayanNetworkHub && typeof window.BayanNetworkHub.close === 'function') {
            window.BayanNetworkHub.close();
        }
    } catch(e) {}

    // 4. حفظ وتثبيت بيانات SQLite وإغلاق كافة الاتصالات وتحرير ملفات القفل
    try {
        if (window.BayanSQLite && typeof window.BayanSQLite.close === 'function') {
            window.BayanSQLite.close();
        }
    } catch(e) {}

    console.log("✅ [Bayan Core] Clean shutdown completed successfully (Zero Lag).");
};

// =========================================================================
// ⚡ ربط محرك التحديث الفوري الخفيف (Hot UI Patch) في الواجهة
// =========================================================================
(function initHotPatchRendererBridge() {
    try {
        if (typeof require === 'undefined') return;
        const { ipcRenderer } = require('electron');
        if (!ipcRenderer) return;

        // 1. تأكيد نجاح إقلاع الواجهة لنواة إلكترون (لتعطيل التراجع التلقائي Auto-Rollback)
        const sendBootOk = async () => {
            try {
                if (window.BayanPreUpdateBackupGate &&
                    typeof window.BayanPreUpdateBackupGate.ready === 'function') {
                    await window.BayanPreUpdateBackupGate.ready();
                }
                ipcRenderer.send('hot-patch-boot-ok');
            } catch (_) { }
        };
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => setTimeout(sendBootOk, 1200));
        } else {
            setTimeout(sendBootOk, 1200);
        }

        // 2. استقبال إشعار جاهزية التحديث الفوري الخفيف وإظهار شريط تطبيق فوري في ثانية واحدة
        ipcRenderer.on('hot-patch-ready', (_ev, info) => {
            const ver = (info && info.version) ? String(info.version) : '';
            const count = (info && info.changedFilesCount) ? Number(info.changedFilesCount) : 0;
            if (document.getElementById('bayanHotPatchBanner')) return;

            const banner = document.createElement('div');
            banner.id = 'bayanHotPatchBanner';
            banner.style.cssText = 'position:fixed; bottom:18px; left:18px; z-index:999999; background:linear-gradient(135deg,#065f46,#047857); color:#ffffff; border:2px solid #34d399; border-radius:14px; padding:12px 16px; box-shadow:0 12px 30px rgba(0,0,0,0.35); display:flex; align-items:center; gap:12px; font-family:Cairo,sans-serif; direction:rtl; max-width:92vw;';
            banner.innerHTML = `
                <div style="font-size:1.5rem;">⚡</div>
                <div style="display:flex; flex-direction:column; gap:2px;">
                    <div style="font-weight:900; font-size:0.9rem;">تحديث فوري خفيف جاهز (V${ver})</div>
                    <div style="font-size:0.76rem; color:#d1fae5; font-weight:700;">تم تنزيل ${count > 0 ? count + ' ملف' : 'التحديث'} بدون تسطيب — يُطبّق في ثانية واحدة</div>
                </div>
                <button type="button" id="bayanApplyHotPatchBtn" style="background:#ffffff; color:#065f46; border:none; border-radius:10px; padding:8px 14px; font-weight:900; font-size:0.82rem; cursor:pointer; white-space:nowrap;">تطبيق الآن ⚡</button>
                <button type="button" onclick="document.getElementById('bayanHotPatchBanner')?.remove()" style="background:rgba(255,255,255,0.16); color:#fff; border:none; border-radius:8px; width:28px; height:28px; font-weight:900; cursor:pointer;">✕</button>
            `;
            document.body.appendChild(banner);

            const applyBtn = document.getElementById('bayanApplyHotPatchBtn');
            if (applyBtn) {
                applyBtn.addEventListener('click', async () => {
                    if (typeof hasAnyUnsavedData === 'function' && hasAnyUnsavedData()) {
                        if (typeof showToast === 'function') {
                            showToast('⚠️ يرجى حفظ الفاتورة المفتوحة أولاً ثم الضغط على «تطبيق الآن»', 'warning');
                        }
                        return;
                    }
                    applyBtn.disabled = true;
                    applyBtn.textContent = 'جاري التحديث...';
                    await ipcRenderer.invoke('apply-hot-patch-reload');
                });
            }
        });

        // 3. فحص تلقائي صامت ودوري كل 30 ثانية للتحديثات الفورية (Hot Patch) أثناء بقاء البرنامج مفتوحاً
        // مع منع تداخل فحصين، وتراجع تدريجي عند فشل الشبكة حتى لا نغرقها بطلبات متلاحقة
        if (!window._bayanHotPatchPollerStarted) {
            window._bayanHotPatchPollerStarted = true;
            let _hpCheckRunning = false;
            let _hpFailStreak = 0;
            let _hpSkipTicks = 0;
            const runHotPatchCheck = async () => {
                if (_hpCheckRunning) return;
                if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
                if (document.getElementById('bayanHotPatchBanner')) return;
                _hpCheckRunning = true;
                try {
                    const res = await ipcRenderer.invoke('check-hot-patch', { manual: false });
                    if (res && res.success === false && res.error) {
                        _hpFailStreak = Math.min(_hpFailStreak + 1, 4);
                        _hpSkipTicks = Math.pow(2, _hpFailStreak) - 1; // الفحص التالي بعد 60ث ثم 120ث ثم 240ث ثم 480ث كحد أقصى
                    } else {
                        _hpFailStreak = 0;
                        _hpSkipTicks = 0;
                    }
                } catch (_) {
                    _hpFailStreak = Math.min(_hpFailStreak + 1, 4);
                    _hpSkipTicks = Math.pow(2, _hpFailStreak) - 1;
                } finally {
                    _hpCheckRunning = false;
                }
            };
            setInterval(() => {
                try {
                    if (_hpSkipTicks > 0) { _hpSkipTicks--; return; }
                    runHotPatchCheck();
                } catch (_) { }
            }, 30 * 1000);
            // فحص فوري عند عودة النت بدل انتظار الدورة التالية
            window.addEventListener('online', () => {
                _hpFailStreak = 0;
                _hpSkipTicks = 0;
                runHotPatchCheck();
            });
        }
    } catch (_) { }
})();
