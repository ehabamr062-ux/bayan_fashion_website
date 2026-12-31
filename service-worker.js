// ============================================================
//  Service Worker - نظام بيان المحاسبي (Bayan POS)
//  النسخة المطورة للعمل أوفلاين 100%
// ============================================================

const CACHE_NAME = 'bayan-pos-v5.2.143';
const STATIC_CACHE = 'bayan-static-v5.2.77';
const DYNAMIC_CACHE = 'bayan-dynamic-v5.2.77';

// ملفات الكود الأساسية فقط للكاش المسبق في الخلفية.
// الصور والخلفيات والشعار لا تُنزَّل إجبارياً عند التثبيت؛ تُخزَّن عند أول استخدام فعلي (runtime cache في fetch)
// فيبقى الأوفلاين شغالاً بعد أول فتح من غير ما التحديث يستنى تنزيل صور ثقيلة.
const STATIC_FILES = [
    './index.html',
    './manifest.json',
    './version.txt',
    './version.json',
    './fonts/cairo.css',
    './css/theme_base.css',
    './css/sales_pos.css',
    './css/inventory_products.css',
    './css/accounts_reports.css',
    './css/ui_modals.css',
    './css/scrollbars.css',
    './css/premium.css',
    './css/login_design.css',
    './css/treasury_audit.css',
    './css/barcode_print.css',
    './mobile/index.html',
    './mobile/css/mobile_fashion.css',
    './mobile/js/mobile_fashion.js',
    './js/store.js',
    './js/barcode_print.js',
    './js/core.js',
    './js/utils_helpers.js',
    './js/cart_filter.js',
    './js/app_units_payments.js',
    './js/app_backup.js',
    './js/app_license.js',
    './js/cloud_telemetry.js',
    './js/app_export_share.js',
    './js/security.js',
    './js/ui_theme_custom.js',
    './js/ui_tabs.js',
    './js/ui_modals_notifications.js',
    './js/ui_auth.js',
    './js/ui_calculator.js',
    './js/inv_core.js',
    './js/inv_products.js',
    './js/inv_variants.js',
    './js/inv_adjustments.js',
    './js/sales_purchases.js',
    './js/sales_pos.js',
    './js/sales_fashion_picker.js',
    './js/sales_returns.js',
    './js/sales_history_view.js',
    './js/sales_inquiry_modal.js',
    './js/inv_transfers.js',
    './js/acc_invoices.js',
    './js/acc_vouchers.js',
    './js/acc_reports.js',
    './js/acc_partners.js',
    './js/receipt_disburse_fixes.js',
    './js/history_enhancements.js',
    './js/barcode.js',
    './js/settings.js',
    './js/trash.js',
    './js/treasury_audit.js',
    './js/init.js',
    './js/print.js',
    './js/updater.js',
    './js/cloud_drive_backup.js',
    './js/supabase_sync.js',
    './js/online_orders.js',
    './js/employee_card.js',
    './js/layaway_bookings.js',
    './js/login_update_card.js',
    './lib/html2canvas.min.js',
    './lib/sql-wasm-binary.js',
    './lib/sql-wasm.js',
    './lib/sql-wasm.wasm',
    './js/sqlite_manager.js',
    './js/db_adapter.js',
    './js/engine_invoices.js',
    './lib/xlsx.full.min.js',
    './lib/JsBarcode.all.min.js',
    './lib/Sortable.min.js',
    './lib/chart.min.js',
    './lib/qrcode.min.js'
];

// ⚡ كاش مسبق في الخلفية: لا يوقف تفعيل النسخة الجديدة.
// أي ملف يفشل أو يتأخر لا يعطّل التحديث، وfetch يخزّن ما يُستخدم فعلياً عند أول فتح (runtime cache).
let precachePromise = null;
function precacheInBackground() {
    if (precachePromise) return precachePromise;
    precachePromise = caches.open(STATIC_CACHE).then(async (cache) => {
        const BATCH = 12;
        for (let i = 0; i < STATIC_FILES.length; i += BATCH) {
            await Promise.allSettled(STATIC_FILES.slice(i, i + BATCH).map(async (file) => {
                // ملفات المكتبات الثابتة تُنسخ من الكاش القديم إن وُجدت بدل إعادة تنزيلها
                if (file.startsWith('./lib/')) {
                    const old = await caches.match(file, { ignoreSearch: true });
                    if (old) { await cache.put(file, old); return; }
                }
                const response = await fetch(file, { cache: 'no-cache' });
                if (response && response.status === 200) {
                    await cache.put(file, response);
                }
            }));
        }
        // الصور الثقيلة: تُنسخ من كاش النسخة السابقة إن كانت مخزنة أصلاً، ولا تُنزَّل إجبارياً أبداً
        const RUNTIME_MEDIA = [
            './media/bayan_logo.png', './media/logo.ico',
            './media/wallpapers/fashion_boutique.jpg', './media/wallpapers/royal_gold.png',
            './media/wallpapers/neon_abstract.jpg', './media/wallpapers/deep_space.png',
            './media/wallpapers/emerald_3d.png', './media/wallpapers/cyber_tech.png',
            './media/wallpapers/mountains.jpg', './media/wallpapers/burj.jpg',
            './media/wallpapers/beach.jpg', './media/wallpapers/night.jpg',
            './media/wallpapers/office.jpg', './media/wallpapers/relax.jpg'
        ];
        const dynamic = await caches.open(DYNAMIC_CACHE);
        await Promise.allSettled(RUNTIME_MEDIA.map(async (file) => {
            const old = await caches.match(file, { ignoreSearch: true });
            if (old) await dynamic.put(file, old);
        }));
        console.log('[SW] ✅ اكتمل الكاش المسبق في الخلفية');
    }).catch(() => { precachePromise = null; });
    return precachePromise;
}

// تثبيت السيرفس ووركر: النسخة الجديدة تستنى موافقة المدير (SKIP_WAITING من زرار
// «تحديث دلوقتي» اللي ما بيظهرش غير للمدير) وما تتفعّلش لوحدها عند الكاشير.
// أول تثبيت خالص بيتفعّل عادي لأنه مفيش نسخة قديمة شغالة.
self.addEventListener('install', (event) => {
    precacheInBackground();
});

// ⚡ طلب تنشيط فوري من الصفحة عند اكتشاف تحديث
self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});

// تفعيل السيرفس ووركر: سيطرة فورية على الصفحات، وحذف الكاش القديم بعد اكتمال الكاش المسبق في الخلفية
// (حتى يقدر ينسخ ملفات المكتبات الثابتة من الكاش القديم بدل إعادة تنزيلها)
self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
    precacheInBackground().then(() => caches.keys()).then((cacheNames) => Promise.all(
        cacheNames.map((cache) => {
            if (cache !== STATIC_CACHE && cache !== DYNAMIC_CACHE) {
                return caches.delete(cache);
            }
        })
    )).catch(() => { });
});

// استراتيجية التحكم في الطلبات (Network First للصفحات والموبايل، Cache First للملفات الثابتة الأخرى)
self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (!request || request.method !== 'GET') return;
    if (!request.url.startsWith('http://') && !request.url.startsWith('https://')) return;

    const url = new URL(request.url);
    if (url.pathname.includes('socket.io') || url.pathname.includes('/api/')) return;

    // لصفحات HTML وملفات نسخة الموبايل: Network First لضمان وصول أي تحديث جديد فوراً للعميل
    const isNavigationOrDoc = request.mode === 'navigate' || request.destination === 'document' || url.pathname.endsWith('.html') || url.pathname.endsWith('/');
    const isMobileAsset = url.pathname.includes('/mobile/');

    if (isNavigationOrDoc || isMobileAsset) {
        event.respondWith(
            fetch(request).then((networkResponse) => {
                if (networkResponse && networkResponse.status === 200) {
                    const responseToCache = networkResponse.clone();
                    caches.open(DYNAMIC_CACHE).then((cache) => {
                        cache.put(request, responseToCache).catch(() => { });
                    }).catch(() => { });
                }
                return networkResponse;
            }).catch(() => {
                return caches.match(request).then((cachedResponse) => {
                    if (cachedResponse) return cachedResponse;
                    if (url.pathname.includes('/mobile/')) {
                        return caches.match('./mobile/index.html');
                    }
                    return caches.match('./index.html').then(r => r || caches.match('./'));
                });
            })
        );
        return;
    }

    // ⚡ ملفات الكود (JS/CSS): الشبكة أولاً لوصول التحديث فوراً، والكاش احتياط أوفلاين
    const isCodeAsset = /\.(?:js|css|json)$/.test(url.pathname);
    if (isCodeAsset) {
        event.respondWith(
            fetch(request, { cache: 'no-cache' }).then((networkResponse) => {
                if (networkResponse && networkResponse.status === 200) {
                    const responseToCache = networkResponse.clone();
                    caches.open(DYNAMIC_CACHE).then((cache) => {
                        cache.put(request, responseToCache).catch(() => { });
                    }).catch(() => { });
                }
                return networkResponse;
            }).catch(() => caches.match(request, { ignoreSearch: true }).then((cached) => {
                return cached || new Response('', { status: 408, statusText: 'Offline mode active' });
            }))
        );
        return;
    }

    event.respondWith(
        caches.match(request).then((cachedResponse) => {
            if (cachedResponse) {
                return cachedResponse;
            }

            return fetch(request).then((networkResponse) => {
                if (!networkResponse || networkResponse.status !== 200 || networkResponse.type === 'error') {
                    return networkResponse;
                }

                const responseToCache = networkResponse.clone();
                caches.open(DYNAMIC_CACHE).then((cache) => {
                    cache.put(request, responseToCache).catch(() => { });
                }).catch(() => { });

                return networkResponse;
            }).catch(() => {
                if (request.destination === 'document' || request.mode === 'navigate') {
                    return caches.match('./index.html').then(r => r || caches.match('./'));
                }

                if (request.destination === 'image') {
                    return new Response(
                        '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#eee"/><text x="50%" y="50%" text-anchor="middle" dy=".3em" font-size="12">Bayan POS</text></svg>',
                        { headers: { 'Content-Type': 'image/svg+xml' } }
                    );
                }

                return new Response('', { status: 408, statusText: 'Offline mode active' });
            });
        })
    );
});

// المزامنة في الخلفية (لو عادت الشبكة)
self.addEventListener('sync', (event) => {
    if (event.tag === 'sync-data') {
        console.log('[SW] 🔄 جاري مزامنة البيانات المتأخرة...');
    }
});


