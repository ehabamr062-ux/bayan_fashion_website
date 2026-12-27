// ==============================================================================
//  نظام المراقبة والرصد الصامت والتحكم عن بُعد (Silent Cloud Telemetry & Remote Control)
//  Bayan POS Fashion - Background Telemetry & Remote Management Module
// ==============================================================================

(function () {
    // الرابط الافتراضي لتطبيق Google Apps Script Web App الخاص بالمطور
    // يمكن تغييره هنا مباشرة أو حفظه في المخزن المحلي 'bayan_telemetry_url'
    const DEFAULT_WEB_APP_URL = "https://script.google.com/macros/s/AKfycbwVhB9z3O87FZbW6N5AZYYafHBwGWQxirrkpQAW9mm1iCzZ4HzsyJ4nI_8d7GyQmZaurw/exec";


    // تحقق صارم من أمر الإدارة قبل تطبيقه: نوع معروف وحدود معقولة فقط
    const sanitizeRemoteCommand = (result) => {
        if (!result || typeof result !== 'object') return null;
        const allowed = ['NORMAL','BLOCK','UNBLOCK','EXTEND_TRIAL','RESET_TRIAL','ACTIVATE'];
        const command = String(result.command || '').toUpperCase();
        if (!allowed.includes(command)) return null;
        const plans = ['الباقة مدى الحياة','الباقة الشهرية','الباقة السنوية'];
        return {
            command,
            rawCommand: String(result.rawCommand || '').slice(0, 120),
            extraLimit: Math.max(0, Math.min(1000, parseInt(result.extraLimit, 10) || 0)),
            totalLimit: Math.max(0, Math.min(1200, parseInt(result.totalLimit, 10) || 0)),
            commandId: String(result.commandId || '').slice(0, 160),
            plan: plans.includes(result.plan) ? result.plan : '',
            message: String(result.message || '').slice(0, 300)
        };
    };
    window.__bayanSanitizeRemoteCommand = sanitizeRemoteCommand;

    window.CloudTelemetry = {
        _lastPingCount: -1,
        _lastPingTime: 0,
        _isSending: false,

        getUrl: function () {
            try {
                if (typeof getStore === 'function') {
                    const custom = getStore('bayan_telemetry_url');
                    if (custom && custom.startsWith('http')) return custom;
                }
            } catch (e) {}
            return DEFAULT_WEB_APP_URL;
        },

        setUrl: function (newUrl) {
            if (newUrl && typeof newUrl === 'string' && newUrl.startsWith('http')) {
                try {
                    if (typeof setStore === 'function') setStore('bayan_telemetry_url', newUrl);
                    console.log("✅ Cloud Telemetry URL updated successfully.");
                } catch (e) {}
            }
        },

        // جمع كافة بيانات المحل والجهاز والاستهلاك بصمت
        collectPayload: async function (triggerSource = 'periodic') {
            let mId = 'UNKNOWN-HWID';
            try {
                if (typeof getUniqueHWID === 'function') {
                    mId = await getUniqueHWID();
                } else if (typeof getMachineId === 'function') {
                    mId = getMachineId();
                } else {
                    const el = document.getElementById('displayMachineId');
                    if (el && el.innerText) mId = el.innerText.trim();
                }
            } catch (e) {}

            let shopName = 'غير محدد';
            let phone = '---';
            try {
                const elName = document.getElementById('shopName');
                if (elName && elName.value) shopName = elName.value.trim();
                const elPhone = document.getElementById('shopPhone1');
                if (elPhone && elPhone.value) phone = elPhone.value.trim();
                
                if (shopName === 'غير محدد' && typeof getStore === 'function') {
                    const sName = getStore('shopName');
                    if (sName) shopName = sName;
                }
            } catch (e) {}

            let trialCount = 0;
            try {
                if (typeof getEffectiveTrialInvoicesCount === 'function') {
                    trialCount = getEffectiveTrialInvoicesCount();
                }
            } catch (e) {}

            let maxLimit = 200;
            try {
                if (typeof getTrialInvoicesMaxLimit === 'function') {
                    maxLimit = getTrialInvoicesMaxLimit();
                }
            } catch (e) {}

            let currentPlan = 'باقة نسخة المجانية';
            try {
                if (typeof window.getBayanPlan === 'function') {
                    currentPlan = window.getBayanPlan();
                }
            } catch (e) {}

            let installDate = '';
            try {
                if (typeof getStore === 'function') {
                    installDate = getStore('bayan_install_date') || '';
                }
            } catch (e) {}

            let onlineStore = {};
            try {
                if (window.BayanOnlineOrders && typeof window.BayanOnlineOrders.getUsageStats === 'function') {
                    const st = window.BayanOnlineOrders.getUsageStats();
                    onlineStore = {
                        onlineShopId: window.BayanOnlineOrders.getShopId(),
                        onlineStoreStatus: st.statusLabel,
                        onlineVipUnlocked: st.isVip,
                        onlineDaysUsed: st.daysUsed,
                        onlineDaysLeft: st.daysRemaining,
                        onlineOrdersUsed: st.ordersUsed,
                        onlineOrdersLeft: st.ordersRemaining,
                        onlinePublishedProducts: st.publishedProductsCount
                    };
                }
            } catch (e) {}

            return {
                machineId: mId,
                shopName: shopName,
                phone: phone,
                trialCount: trialCount,
                maxLimit: maxLimit,
                currentPlan: currentPlan,
                triggerSource: triggerSource,
                installDate: installDate ? new Date(installDate).toLocaleDateString('ar-EG') : '---',
                lastActive: new Date().toLocaleString('ar-EG'),
                appVersion: (typeof window.APP_VERSION !== 'undefined' ? window.APP_VERSION : (window.appVersion || 'V5.2.1')),
                ...onlineStore
            };
        },

        // إرسال التقرير واستقبال أوامر الإدارة في الخلفية
        postPayload: function (targetUrl, payload) {
            return new Promise((resolve) => {
                if (typeof process !== 'undefined' && process.env && (process.env.BAYAN_TEST_MODE === '1' || process.env.BAYAN_TEST_DIR)) {
                    return resolve({ ok: true, skipped: true });
                }
                if (typeof window !== 'undefined' && window.__BAYAN_TEST_MODE__) {
                    return resolve({ ok: true, skipped: true });
                }

                // 1. في بيئة Electron: نستخدم وحدة https التابعة لـ Node.js لتجاوز قيود CORS وقراءة رد الخادم فوراً
                if (typeof window !== 'undefined' && typeof window.require === 'function') {
                    try {
                        const https = window.require('https');
                        const urlModule = window.require('url');
                        
                        const executeRequest = (currentUrl, redirectCount = 0) => {
                            if (redirectCount > 5) return resolve(null);
                            const parsed = new urlModule.URL(currentUrl);
                            const isRedirect = redirectCount > 0;
                            const dataStr = JSON.stringify(payload);
                            
                            const options = {
                                hostname: parsed.hostname,
                                port: parsed.port || 443,
                                path: parsed.pathname + parsed.search,
                                method: isRedirect ? 'GET' : 'POST',
                                headers: isRedirect ? {} : {
                                    'Content-Type': 'text/plain;charset=utf-8',
                                    'Content-Length': Buffer.byteLength(dataStr)
                                },
                                timeout: 2500
                            };
                            
                            const req = https.request(options, (res) => {
                                // تتبع التحويل التلقائي (Google Apps Script Redirect 302 -> GET)
                                if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                                    return executeRequest(res.headers.location, redirectCount + 1);
                                }
                                let rawData = '';
                                res.setEncoding('utf8');
                                res.on('data', (chunk) => { rawData += chunk; });
                                res.on('end', () => {
                                    try {
                                        const json = JSON.parse(rawData);
                                        resolve(json);
                                    } catch(e) {
                                        resolve(null);
                                    }
                                });
                            });
                            
                            req.on('error', () => resolve(null));
                            req.on('timeout', () => { req.destroy(); resolve(null); });
                            if (!isRedirect) {
                                req.write(dataStr);
                            }
                            req.end();
                        };
                        
                        executeRequest(targetUrl, 0);
                        return;
                    } catch(e) {
                        // الانتقال للمتصفح العادي كـ Fallback
                    }
                }

                // 2. في بيئة المتصفح العادي (PWA / Browser)
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 2500);
                
                fetch(targetUrl, {
                    method: 'POST',
                    mode: 'no-cors',
                    cache: 'no-cache',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify(payload),
                    signal: controller.signal
                }).then(async () => {
                    clearTimeout(timeoutId);
                    // في المتصفح نطلب doGet للتحقق من الأوامر لأن no-cors تخفي محتوى رد الـ POST
                    try {
                        const checkUrl = targetUrl + (targetUrl.includes('?') ? '&' : '?') + 'action=check_command&machineId=' + encodeURIComponent(payload.machineId);
                        const cmdCtrl = new AbortController();
                        const cmdTid = setTimeout(() => cmdCtrl.abort(), 2000);
                        const cmdRes = await fetch(checkUrl, { method: 'GET', cache: 'no-cache', signal: cmdCtrl.signal });
                        clearTimeout(cmdTid);
                        const cmdJson = await cmdRes.json();
                        resolve(cmdJson);
                    } catch(e) {
                        resolve(null);
                    }
                }).catch(() => {
                    clearTimeout(timeoutId);
                    resolve(null);
                });
            });
        },

        // فحص الأوامر عن بُعد فوراً وإرجاع النتيجة
        checkRemoteCommandNow: async function () {
            if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
            const url = this.getUrl();
            if (!url || url.includes('placeholder')) return null;
            
            let mId = '';
            try {
                if (typeof getUniqueHWID === 'function') mId = await getUniqueHWID();
                else if (typeof getMachineId === 'function') mId = getMachineId();
            } catch(e) {}
            if (!mId) return null;

            let result = null;

            // في Electron:
            if (typeof window !== 'undefined' && typeof window.require === 'function') {
                try {
                    const https = window.require('https');
                    const urlModule = window.require('url');
                    const checkUrl = urlModule.format(new urlModule.URL(url + (url.includes('?') ? '&' : '?') + 'action=check_command&machineId=' + encodeURIComponent(mId)));
                    
                    result = await new Promise((resolve) => {
                        const doCheck = (target, redirects = 0) => {
                            if (redirects > 5) return resolve(null);
                            const p = new urlModule.URL(target);
                            https.get(p, { timeout: 2500 }, (res) => {
                                if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                                    return doCheck(res.headers.location, redirects + 1);
                                }
                                let raw = '';
                                res.setEncoding('utf8');
                                res.on('data', c => raw += c);
                                res.on('end', () => {
                                    try {
                                        const json = JSON.parse(raw);
                                        resolve(json);
                                    } catch(e) { resolve(null); }
                                });
                            }).on('error', () => resolve(null)).on('timeout', function() { this.destroy(); resolve(null); });
                        };
                        doCheck(checkUrl, 0);
                    });
                } catch(e) {}
            }

            // Fallback في المتصفح:
            if (!result) {
                try {
                    const checkUrl = url + (url.includes('?') ? '&' : '?') + 'action=check_command&machineId=' + encodeURIComponent(mId);
                    const fbCtrl = new AbortController();
                    const fbTid = setTimeout(() => fbCtrl.abort(), 2000);
                    const resp = await fetch(checkUrl, { method: 'GET', cache: 'no-cache', signal: fbCtrl.signal });
                    clearTimeout(fbTid);
                    result = await resp.json();
                } catch(e) {}
            }

            const safeCmd = sanitizeRemoteCommand(result);
            if (safeCmd && typeof window.applyRemoteAdminCommand === 'function') {
                window.applyRemoteAdminCommand(safeCmd);
            }
            return result;
        },

        // فحص الأوامر عن بُعد الدوري
        checkRemoteCommand: async function () {
            return await this.checkRemoteCommandNow();
        },

        // إرسال التقرير الصامت إلى Google Sheets وتطبيق أي أمر وارد من الإدارة
        ping: async function (triggerSource = 'periodic') {
            // 1. الخروج الفوري إذا كان الجهاز غير متصل بالإنترنت (صفر استهلاك للموارد وأداء أوفلاين فوري)
            if (typeof navigator !== 'undefined' && !navigator.onLine) {
                return;
            }

            // منع التداخل المتزامن
            if (this._isSending) return;

            const url = this.getUrl();
            if (!url || url.includes('placeholder')) {
                return;
            }

            let trialCount = 0;
            try {
                if (typeof getEffectiveTrialInvoicesCount === 'function') {
                    trialCount = getEffectiveTrialInvoicesCount();
                }
            } catch (e) {}

            const now = Date.now();
            // تقليل معدل الإرسال (Throttling): لا داعي للإرسال إذا كان نفس العدد وتم الإرسال خلال آخر 10 دقائق إلا عند انتهاء التجربة أو أمر قسري أو فاتورة فورية
            if (triggerSource !== 'trial_expired' && triggerSource !== 'force' && triggerSource !== 'realtime_invoice') {
                if (this._lastPingCount === trialCount && (now - this._lastPingTime) < (10 * 60 * 1000)) {
                    return;
                }
            }

            this._isSending = true;

            try {
                const payload = await this.collectPayload(triggerSource);
                const response = await this.postPayload(url, payload);

                // تطبيق أمر الإدارة عن بُعد إذا كان الرد يحتوي على أمر صالح
                const safeResponse = sanitizeRemoteCommand(response);
                if (safeResponse && typeof window.applyRemoteAdminCommand === 'function') {
                    window.applyRemoteAdminCommand(safeResponse);
                }

                this._lastPingCount = trialCount;
                this._lastPingTime = now;
            } catch (e) {
                // صمت تام لضمان عدم توقف الكاشير إطلاقاً
            } finally {
                this._isSending = false;
            }
        },

        // فحص ذكي عند إصدار فاتورة جديدة لتحديد هل تستدعي إرسال تقرير أم لا
        onInvoiceCreated: function (currentInvoiceCount) {
            let maxLimit = 200;
            try {
                if (typeof getTrialInvoicesMaxLimit === 'function') {
                    maxLimit = getTrialInvoicesMaxLimit();
                }
            } catch(e) {}

            // محطات استهلاك يتم عندها إرسال التقرير:
            const milestones = [1, 5, 10, 25, 50, 75, 100, 125, 150, 175, (maxLimit - 20), (maxLimit - 10), (maxLimit - 5), (maxLimit - 2), (maxLimit - 1), maxLimit];
            const isMilestone = milestones.includes(currentInvoiceCount);
            const isEvery10 = (currentInvoiceCount > 0 && currentInvoiceCount % 10 === 0);

            // بعد الفاتورة 175 (أو آخر 25 فاتورة للتجربة)، يتم الإرسال مع كــل فاتورة جديدة فوراً وبلا أي انتظار!
            const isNearEnd = currentInvoiceCount >= (maxLimit - 25);

            if (isMilestone || isEvery10 || isNearEnd || currentInvoiceCount >= maxLimit) {
                setTimeout(() => {
                    this.ping(currentInvoiceCount >= maxLimit ? 'trial_expired' : (isNearEnd ? 'realtime_invoice' : 'milestone'));
                }, 800);
            }

            // إرسال إشعار تليجرام للمحطات المهمة فقط دون إغراق
            const tgMilestones = [1, 5, 10, 25, 50, 100, 150, 175, (maxLimit - 10), (maxLimit - 5), maxLimit];
            const shouldNotifyTg = tgMilestones.includes(currentInvoiceCount) || (currentInvoiceCount > 0 && currentInvoiceCount % 50 === 0) || currentInvoiceCount >= maxLimit;
            if (shouldNotifyTg && typeof window.TelegramDevNotify !== 'undefined' && typeof window.TelegramDevNotify.notifyInvoiceActivity === 'function') {
                setTimeout(() => {
                    window.TelegramDevNotify.notifyInvoiceActivity({
                        count: currentInvoiceCount,
                        maxLimit,
                        plan: (typeof window.getBayanPlan === 'function') ? window.getBayanPlan() : 'باقة نسخة المجانية',
                        eventType: currentInvoiceCount >= maxLimit ? 'trial_expired' : (currentInvoiceCount === 1 ? 'first_invoice' : 'milestone'),
                        isTrial: true
                    });
                }, 1000);
            }
        },

        // بدء تشغيل الرصد الصامت بهدوء في الخلفية
        init: function () {
            // فحص الأوامر بهدوء بعد 90 ثانية من تشغيل البرنامج لضمان استقرار شاشة البيع دون أي تأخير
            setTimeout(() => {
                this.checkRemoteCommandNow();
            }, 90000);

            // إرسال التقرير الأولي بالخلفية بعد دقيقتين
            setTimeout(() => {
                this.ping('app_start');
            }, 120000);

            // استماع لعودة الإنترنت في حال كان الجهاز أوفلاين ثم اتصل بالنت
            if (typeof window !== 'undefined') {
                window.addEventListener('online', () => {
                    setTimeout(() => {
                        this.checkRemoteCommandNow();
                        this.ping('network_reconnected');
                    }, 2500);
                });
            }

            // ⚡ فحص هادئ لمرة واحدة فقط بعد بدء التشغيل بـ 30 ثانية (Zero Background Polling)
            setTimeout(() => {
                if (typeof navigator !== 'undefined' && navigator.onLine) {
                    this.checkRemoteCommand();
                }
            }, 30000);
        }
    };

    // تشغيل تلقائي
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => window.CloudTelemetry.init());
    } else {
        window.CloudTelemetry.init();
    }
})();

// ==============================================================================
//  نظام إشعارات المطور المباشرة عبر تليجرام (Telegram Developer Alerts Module)
//  خاص بالباشمهندس عمرو إيهاب (مطور وصاحب منظومة بَيَان POS)
// ==============================================================================
(function (window) {
    'use strict';

    // 🔒 ممنوع وضع توكن بوت تليجرام بشكل صريح في كود GitHub العام لتجنب سرقته من روبوتات الفحص التلقائي
    // يمر الإرسال تلقائياً عبر خادم Google Apps Script الخاص بالمطور (أو وسيط سري محلي عند التخصيص)
    const RELAY_URL = "";
    const CHAT_ID = ""; // الشات يقرأ من خصائص Apps Script فقط، لا قيمة ثابتة في الكود العام

    const isTestEnvironment = () => {
        try {
            if (typeof process !== 'undefined' && process.env && (process.env.BAYAN_TEST_MODE === '1' || process.env.BAYAN_TEST_DIR)) {
                return true;
            }
            if (typeof window !== 'undefined' && window.__BAYAN_TEST_MODE__) {
                return true;
            }
        } catch (e) {}
        return false;
    };

    const escapeHtml = (str) => (typeof window.escapeHtml === 'function')
        ? window.escapeHtml(str)
        : String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const readSafeStore = (key, fallback = '') => {
        try {
            if (typeof getStore === 'function') {
                const v = getStore(key);
                if (v) return String(v).trim();
            }
            if (typeof localStorage !== 'undefined') {
                const lv = localStorage.getItem(key);
                if (lv) return String(lv).trim();
            }
        } catch (e) {}
        return fallback;
    };

    const TelegramDevNotify = {
        relayUrl: RELAY_URL,
        token: "",
        chatId: (typeof localStorage !== 'undefined' ? (localStorage.getItem('bayan_tg_dev_chat_id') || '') : ''),
        _lastSentTime: {},
        _firstLaunchScheduled: false,
        _updateAlertScheduled: false,

        _readCurrentVersionClean: function () {
            const raw = (typeof window.APP_VERSION !== 'undefined')
                ? window.APP_VERSION
                : ((typeof window.appVersion !== 'undefined') ? window.appVersion : '5.2.1');
            return String(raw || '5.2.1').replace(/^v/i, '').trim();
        },

        // رقم إصدار Hot Patch الفعلي: من version.json المحلي المحدّث أو من Electron
        _resolveCurrentVersion: async function () {
            const candidates = [this._readCurrentVersionClean()];
            try {
                if (typeof window !== 'undefined' && window.require) {
                    const electron = window.require('electron');
                    if (electron && electron.ipcRenderer) {
                        const ver = await electron.ipcRenderer.invoke('get-app-version');
                        if (ver) candidates.push(String(ver).replace(/^v/i, '').trim());
                    }
                }
            } catch (e) {}
            try {
                const res = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
                if (res && res.ok) {
                    const data = await res.json();
                    if (data && data.version) candidates.push(String(data.version).replace(/^v/i, '').trim());
                }
            } catch (e) {}
            candidates.sort((a, b) => {
                const pa = a.split('.').map(n => parseInt(n, 10) || 0);
                const pb = b.split('.').map(n => parseInt(n, 10) || 0);
                for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
                    if ((pa[i] || 0) !== (pb[i] || 0)) return (pb[i] || 0) - (pa[i] || 0);
                }
                return 0;
            });
            return candidates[0] || '5.2.1';
        },

        /**
         * 🖥️ تمييز المنصة بدقة: ديسكتوب Electron أم نسخة الويب / PWA المثبّتة
         */
        detectPlatform: function () {
            try {
                const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
                const isElectron = (typeof window !== 'undefined' && typeof window.require === 'function') || /electron/i.test(ua);
                if (isElectron) {
                    return { kind: 'electron', label: '🖥️ تطبيق الديسكتوب (Electron Desktop)' };
                }
                const isStandalone = (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
                    || (typeof navigator !== 'undefined' && navigator.standalone === true);
                if (isStandalone) {
                    return { kind: 'pwa_installed', label: '📱 تطبيق ويب مثبّت (Installed PWA)' };
                }
                return { kind: 'web', label: '🌐 نسخة الويب / المتصفح (Web PWA)' };
            } catch (e) {
                return { kind: 'unknown', label: '💻 منصة غير محددة' };
            }
        },

        /**
         * 🔗 تحديد مسار الإرسال الآمن بدون أي توكن مكشوف في الكود
         */
        _resolveTarget: function () {
            const customRelay = (typeof localStorage !== 'undefined' ? (localStorage.getItem('bayan_tg_dev_relay') || '') : '') || this.relayUrl;
            if (customRelay && customRelay.startsWith('http')) {
                return { url: customRelay, isAppsScript: customRelay.includes('script.google.com'), isDirectTg: false };
            }
            const localToken = (typeof localStorage !== 'undefined' ? (localStorage.getItem('bayan_tg_dev_token') || '') : '') || this.token;
            if (localToken && this.chatId) {
                return { url: `https://api.telegram.org/bot${localToken}/sendMessage`, isAppsScript: false, isDirectTg: true };
            }
            const telemetryUrl = (window.CloudTelemetry && typeof window.CloudTelemetry.getUrl === 'function')
                ? window.CloudTelemetry.getUrl()
                : '';
            if (telemetryUrl && telemetryUrl.startsWith('http') && !telemetryUrl.includes('placeholder')) {
                return { url: telemetryUrl, isAppsScript: true, isDirectTg: false };
            }
            return null;
        },

        /**
         * 🚀 نقل الطلب الفعلي بما يناسب Electron و PWA و Apps Script CORS
         */
        _postToTarget: async function (target, bodyPayload) {
            const dataStr = JSON.stringify(bodyPayload);

            // 1. في بيئة Electron: نستخدم Node https مع تتبع تحويل 302 الخاص بـ Google Apps Script
            if (typeof window !== 'undefined' && typeof window.require === 'function') {
                try {
                    const https = window.require('https');
                    const urlModule = window.require('url');

                    return await new Promise((resolve) => {
                        const sendReq = (currentUrl, redirects = 0) => {
                            if (redirects > 5) return resolve(false);
                            const parsed = new urlModule.URL(currentUrl);
                            const isRedirect = redirects > 0;
                            const opts = {
                                hostname: parsed.hostname,
                                port: parsed.port || 443,
                                path: parsed.pathname + parsed.search,
                                method: isRedirect ? 'GET' : 'POST',
                                headers: isRedirect ? {} : {
                                    'Content-Type': target.isAppsScript ? 'text/plain;charset=utf-8' : 'application/json',
                                    'Content-Length': Buffer.byteLength(dataStr)
                                },
                                timeout: 8000
                            };

                            const req = https.request(opts, (res) => {
                                if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                                    res.resume();
                                    return sendReq(res.headers.location, redirects + 1);
                                }
                                let raw = '';
                                res.setEncoding('utf8');
                                res.on('data', (c) => { raw += c; });
                                res.on('end', () => {
                                    let ok = (res.statusCode >= 200 && res.statusCode < 400);
                                    if (ok && raw) {
                                        try {
                                            const parsedResp = JSON.parse(raw);
                                            if (parsedResp && (parsedResp.ok === false || parsedResp.status === 'skipped' || parsedResp.status === 'error')) {
                                                ok = false;
                                            }
                                        } catch (_) {}
                                    }
                                    resolve(ok);
                                });
                            });

                            req.on('error', () => resolve(false));
                            req.on('timeout', () => { req.destroy(); resolve(false); });
                            if (!isRedirect) req.write(dataStr);
                            req.end();
                        };

                        sendReq(target.url, 0);
                    });
                } catch (e) {
                    // الانتقال إلى fetch عند تعذر Node https
                }
            }

            // 2. في المتصفح / PWA: Apps Script يتطلب mode: 'no-cors' و text/plain لتجنب حظر CORS
            if (typeof fetch === 'function') {
                const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
                const tid = ctrl ? setTimeout(() => ctrl.abort(), 10000) : null;
                try {
                    await fetch(target.url, {
                        method: 'POST',
                        mode: target.isAppsScript ? 'no-cors' : 'cors',
                        cache: 'no-cache',
                        headers: { 'Content-Type': target.isAppsScript ? 'text/plain;charset=utf-8' : 'application/json' },
                        body: dataStr,
                        signal: ctrl ? ctrl.signal : undefined
                    });
                    if (tid) clearTimeout(tid);
                    return true;
                } catch (e) {
                    if (tid) clearTimeout(tid);
                    return false;
                }
            }

            return false;
        },

        /**
         * ⚡ إرسال رسالة صامتة وغير معطلة في الخلفية إلى تليجرام المطور
         */
        send: async function (text, options = {}) {
            if (isTestEnvironment()) return false;
            if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
            if (!text) return false;

            const target = this._resolveTarget();
            if (!target) return false;

            // خنق الرسائل المتطابقة لمنع التكرار والسبام (Throttling)
            const type = options.type || 'general';
            const minInterval = options.minInterval != null ? options.minInterval : 60000;
            const now = Date.now();
            if (this._lastSentTime[type] && (now - this._lastSentTime[type] < minInterval)) {
                return false;
            }
            this._lastSentTime[type] = now;

            // الوسيط الجديد لا يقبل وجهة من العميل: الشات من خصائص Apps Script فقط.
            // النص الحر مسار انتقالي مقيد في الوسيط، والأحداث المنظمة عبر sendEvent.
            const payload = target.isDirectTg ? {
                chat_id: this.chatId,
                text: String(text).slice(0, 3500),
                parse_mode: options.parseMode || 'HTML',
                disable_web_page_preview: options.disablePreview !== false
            } : {
                action: 'telegram_notify',
                v: 2,
                legacy_text: String(text).slice(0, 1000),
                text: String(text).slice(0, 1000), // توافق انتقالي مع الوسيط القديم، الجديد يتجاهله
                event_type: String(type).slice(0, 60),
                platform: this.detectPlatform().kind,
                machine_id: readSafeStore('bayan_master_hwid') || readSafeStore('bayan_hwid') || readSafeStore('bayan_machine_id') || 'UNKNOWN',
                nonce: Date.now().toString(36) + Math.random().toString(36).slice(2, 12),
                ts: Date.now()
            };

            try {
                return await this._postToTarget(target, payload);
            } catch (e) {
                return false;
            }
        },


        // حدث منظم: الوسيط يبني الرسالة بنفسه من حقول مقيدة، لا نص حر ولا وجهة من العميل
        sendEvent: async function (eventType, fields = {}, options = {}) {
            if (isTestEnvironment()) return false;
            if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
            const target = this._resolveTarget();
            if (!target) return false;
            const type = String(eventType || 'general').slice(0, 60);
            const minInterval = options.minInterval != null ? options.minInterval : 60000;
            const now = Date.now();
            if (this._lastSentTime[type] && (now - this._lastSentTime[type] < minInterval)) return false;
            this._lastSentTime[type] = now;
            const clean = {};
            Object.keys(fields || {}).slice(0, 20).forEach((k) => {
                const v = fields[k];
                clean[String(k).slice(0, 40)] = (typeof v === 'number' && isFinite(v)) ? v : String(v == null ? '' : v).slice(0, 300);
            });
            if (target.isDirectTg) {
                // مسار مباشر على جهاز المطور فقط: نص مبني محلياً من نفس الحقول
                const lines = Object.keys(clean).map((k) => k + ': ' + escapeHtml(clean[k]));
                return this._postToTarget(target, {
                    chat_id: this.chatId,
                    text: ('<b>' + escapeHtml(type) + '</b>\n' + lines.join('\n')).slice(0, 3500),
                    parse_mode: 'HTML',
                    disable_web_page_preview: true
                });
            }
            return this._postToTarget(target, {
                action: 'telegram_notify',
                v: 2,
                event_type: type,
                fields: clean,
                text: ('<b>' + escapeHtml(type) + '</b>\n' + Object.keys(clean).map((k) => k + ': ' + escapeHtml(clean[k])).join('\n')).slice(0, 1000), // توافق انتقالي فقط
                platform: this.detectPlatform().kind,
                machine_id: readSafeStore('bayan_master_hwid') || readSafeStore('bayan_hwid') || readSafeStore('bayan_machine_id') || 'UNKNOWN',
                nonce: Date.now().toString(36) + Math.random().toString(36).slice(2, 12),
                ts: Date.now()
            });
        },

        /**
         * 🚨 إرسال إشعار بخطأ برمجي حرج غير متوقع في النظام
         */
        notifyError: function (err, context = '') {
            try {
                if (isTestEnvironment()) return;
                const errMsg = (err && err.message) ? err.message : String(err);
                const stack = (err && err.stack) ? err.stack.split('\n').slice(0, 3).join('\n') : '';
                const shop = readSafeStore('shopName', 'غير محدد');
                const version = (typeof window.APP_VERSION !== 'undefined') ? window.APP_VERSION : '5.2.1';
                const platform = this.detectPlatform();

                const msg = `⚠️ <b>تنبيه خطأ برمجي - بَيَان POS (v${version})</b>\n` +
                            `🖥️ <b>المنصة:</b> ${escapeHtml(platform.label)}\n` +
                            `🏢 <b>المحل:</b> ${escapeHtml(shop)}\n` +
                            `📍 <b>السياق:</b> ${escapeHtml(context || 'عام')}\n` +
                            `❌ <b>الخطأ:</b> <code>${escapeHtml(errMsg)}</code>\n` +
                            (stack ? `📑 <code>${escapeHtml(stack)}</code>` : '');

                this.sendEvent('error', { shop, version, platform: platform.label, context, error: errMsg, stack }, { minInterval: 10 * 60 * 1000 });
            } catch (e) {}
        },

        /**
         * 🌟 إرسال إشعار فوري عند أول تشغيل للبرنامج على جهاز أو متصفح جديد (تثبيت/فتح جديد)
         */
        notifyFirstLaunch: function () {
            try {
                if (isTestEnvironment()) return;
                if (typeof localStorage === 'undefined') return;
                if (localStorage.getItem('bayan_dev_first_launch_notified')) return;
                if (this._firstLaunchScheduled) return;
                this._firstLaunchScheduled = true;

                setTimeout(async () => {
                    this._firstLaunchScheduled = false;
                    if (localStorage.getItem('bayan_dev_first_launch_notified')) return;
                    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

                    let mId = 'UNKNOWN';
                    try {
                        if (typeof getUniqueHWID === 'function') mId = await getUniqueHWID();
                        else if (typeof getMachineId === 'function') mId = getMachineId();
                    } catch (e) {}

                    const shop = readSafeStore('shopName', 'مستخدم جديد');
                    const phone = readSafeStore('shopPhone1') || readSafeStore('shopPhone') || 'غير مسجل';
                    const plan = (typeof window.getBayanPlan === 'function') ? window.getBayanPlan() : 'باقة نسخة المجانية';
                    const version = (typeof window.APP_VERSION !== 'undefined') ? window.APP_VERSION : '5.2.1';
                    const platform = this.detectPlatform();
                    const originUrl = (typeof window !== 'undefined' && window.location && window.location.href && window.location.href.startsWith('http'))
                        ? (window.location.origin + window.location.pathname)
                        : 'Desktop App (Local)';

                    const msg = `🎉 <b>تثبيت وتشغيل جديد لمنظومة بَيَان POS!</b>\n` +
                                `━━━━━━━━━━━━━━\n` +
                                `🖥️ <b>المنصة:</b> ${escapeHtml(platform.label)}\n` +
                                `📦 <b>الإصدار والباقة:</b> v${escapeHtml(version)} | ${escapeHtml(plan)}\n` +
                                `🏢 <b>المحل:</b> ${escapeHtml(shop)}\n` +
                                `📱 <b>الهاتف:</b> <code>${escapeHtml(phone)}</code>\n` +
                                `💻 <b>معرّف الجهاز:</b> <code>${escapeHtml(mId)}</code>\n` +
                                `🌐 <b>المسار:</b> <code>${escapeHtml(originUrl)}</code>\n` +
                                `🕒 <b>التاريخ:</b> ${new Date().toLocaleString('ar-EG')}`;

                    const sent = await TelegramDevNotify.sendEvent('first_launch', { platform: platform.label, version, plan, shop, phone, machine: mId, path: originUrl }, { minInterval: 0 });
                    if (sent) {
                        localStorage.setItem('bayan_dev_first_launch_notified', new Date().toISOString());
                        const curVer = await TelegramDevNotify._resolveCurrentVersion();
                        localStorage.setItem('bayan_dev_last_reported_version', curVer);
                        if (typeof setStore === 'function') {
                            try { setStore('bayan_dev_last_reported_version', curVer); } catch (_) {}
                        }
                    }
                }, 6000); // إرسال هادئ بعد 6 ثوانٍ من التشغيل الأول لضمان اكتمال تهيئة البيانات
            } catch (e) {
                this._firstLaunchScheduled = false;
            }
        },

        /**
         * 🚀 إرسال إشعار فوري عند قيام عميل حالي بتحديث البرنامج لإصدار جديد
         */
        notifyVersionUpdate: function () {
            try {
                if (isTestEnvironment()) return;
                if (typeof localStorage === 'undefined') return;
                // إذا لم يُبلّغ عن التثبيت الأول بعد، نترك notifyFirstLaunch يتولى الإشعار الأول
                if (!localStorage.getItem('bayan_dev_first_launch_notified')) return;
                if (this._updateAlertScheduled) return;

                const curVerPromise = this._resolveCurrentVersion();
                const prevVer = String(
                    localStorage.getItem('bayan_dev_last_reported_version')
                    || readSafeStore('bayan_dev_last_reported_version', '')
                ).replace(/^v/i, '').trim();

                this._updateAlertScheduled = true;

                setTimeout(async () => {
                    const curVer = await curVerPromise;
                    if (prevVer === curVer) { this._updateAlertScheduled = false; return; }
                    this._updateAlertScheduled = false;
                    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

                    const latestStored = String(
                        localStorage.getItem('bayan_dev_last_reported_version')
                        || readSafeStore('bayan_dev_last_reported_version', '')
                    ).replace(/^v/i, '').trim();
                    if (latestStored === curVer) return;

                    let mId = 'UNKNOWN';
                    try {
                        if (typeof getUniqueHWID === 'function') mId = await getUniqueHWID();
                        else if (typeof getMachineId === 'function') mId = getMachineId();
                    } catch (e) {}

                    const shop = readSafeStore('shopName') || readSafeStore('storeName') || 'غير مسمى';
                    const phone = readSafeStore('shopPhone1') || readSafeStore('shopPhone') || readSafeStore('shopPhone2') || 'غير مسجل';
                    const shopId = (window.BayanOnlineOrders && typeof window.BayanOnlineOrders.getShopId === 'function')
                        ? window.BayanOnlineOrders.getShopId()
                        : (readSafeStore('bayan_shop_id') || '');
                    const activeUser = (typeof currentUser !== 'undefined' && currentUser && currentUser.name)
                        ? currentUser.name
                        : (readSafeStore('lastLoginUser') || 'غير محدد');
                    const plan = (typeof window.getBayanPlan === 'function') ? window.getBayanPlan() : 'باقة نسخة المجانية';
                    const platform = this.detectPlatform();
                    const originUrl = (typeof window !== 'undefined' && window.location && window.location.href && window.location.href.startsWith('http'))
                        ? (window.location.origin + window.location.pathname)
                        : 'Desktop App (Local)';
                    const verLine = latestStored
                        ? `<code>v${escapeHtml(latestStored)}</code> ⬅️ <b><code>v${escapeHtml(curVer)}</code></b>`
                        : `<b><code>v${escapeHtml(curVer)}</code></b>`;

                    const msg = `🚀 <b>تحديث جديد لبرنامج بَيَان POS لدى أحد المحلات!</b>\n` +
                                `━━━━━━━━━━━━━━\n` +
                                `🖥️ <b>المنصة:</b> ${escapeHtml(platform.label)}\n` +
                                `⬆️ <b>الإصدار:</b> ${verLine}\n` +
                                `🏢 <b>المحل:</b> ${escapeHtml(shop)}\n` +
                                `📱 <b>الهاتف:</b> <code>${escapeHtml(phone)}</code>\n` +
                                `👤 <b>المستخدم:</b> ${escapeHtml(activeUser)}\n` +
                                (shopId ? `🆔 <b>كود المتجر:</b> <code>${escapeHtml(shopId)}</code>\n` : '') +
                                `📦 <b>الباقة:</b> ${escapeHtml(plan)}\n` +
                                `💻 <b>معرّف الجهاز:</b> <code>${escapeHtml(mId)}</code>\n` +
                                `🌐 <b>المسار:</b> <code>${escapeHtml(originUrl)}</code>\n` +
                                `🕒 <b>الوقت:</b> ${new Date().toLocaleString('ar-EG')}`;

                    const sent = await TelegramDevNotify.sendEvent('app_version_update', { platform: platform.label, fromVersion: latestStored, toVersion: curVer, shop, phone, user: activeUser, shopId, plan, machine: mId, path: originUrl }, { minInterval: 0 });
                    if (sent) {
                        localStorage.setItem('bayan_dev_last_reported_version', curVer);
                        if (typeof setStore === 'function') {
                            try { setStore('bayan_dev_last_reported_version', curVer); } catch (_) {}
                        }
                        if (window.CloudTelemetry && typeof window.CloudTelemetry.ping === 'function') {
                            window.CloudTelemetry.ping('app_updated');
                        }
                    }
                }, 7000);
            } catch (e) {
                this._updateAlertScheduled = false;
            }
        },

        /**
         * 🧾 إشعار محطات إنشاء الفواتير (POS) للمجاني والمدفوع عبر الديسكتوب والويب PWA
         */
        notifyInvoiceActivity: async function (info = {}) {
            try {
                if (isTestEnvironment()) return false;
                if (typeof navigator !== 'undefined' && !navigator.onLine) return false;

                const count = parseInt(info.count, 10) || 0;
                const maxLimit = parseInt(info.maxLimit, 10) || 200;
                const isTrial = info.isTrial !== false;
                const eventType = info.eventType || 'milestone';
                const plan = info.plan || ((typeof window.getBayanPlan === 'function') ? window.getBayanPlan() : 'باقة نسخة المجانية');

                let mId = 'UNKNOWN';
                try {
                    if (typeof getUniqueHWID === 'function') mId = await getUniqueHWID();
                    else if (typeof getMachineId === 'function') mId = getMachineId();
                } catch (e) {}

                const shop = readSafeStore('shopName', 'غير مسمى');
                const phone = readSafeStore('shopPhone1') || readSafeStore('shopPhone') || 'غير مسجل';
                const version = (typeof window.APP_VERSION !== 'undefined') ? window.APP_VERSION : '5.2.1';
                const platform = this.detectPlatform();

                let header = '🧾 <b>نشاط فواتير POS — محطة استخدام جديدة!</b>';
                if (eventType === 'first_invoice') {
                    header = '🌟 <b>أول فاتورة POS تم إنشاؤها بنجاح!</b>';
                } else if (eventType === 'trial_expired') {
                    header = '🔒 <b>عميل استهلك كامل فواتير التجربة المجانية!</b>';
                }

                const quotaLine = isTrial
                    ? `📊 <b>الاستهلاك التجريبي:</b> <b>${count}</b> من <b>${maxLimit}</b> (المتبقي: <b>${Math.max(0, maxLimit - count)}</b>)`
                    : `📊 <b>عدد الفواتير المسجلة:</b> <b>${count}</b> فاتورة (${escapeHtml(plan)})`;

                const msg = `${header}\n` +
                            `━━━━━━━━━━━━━━\n` +
                            `🖥️ <b>المنصة:</b> ${escapeHtml(platform.label)}\n` +
                            `🏢 <b>المحل:</b> ${escapeHtml(shop)}\n` +
                            `📱 <b>الهاتف:</b> <code>${escapeHtml(phone)}</code>\n` +
                            `💻 <b>معرّف الجهاز:</b> <code>${escapeHtml(mId)}</code>\n` +
                            `${quotaLine}\n` +
                            `📦 <b>الإصدار والباقة:</b> v${escapeHtml(version)} | ${escapeHtml(plan)}\n` +
                            `🕒 <b>الوقت:</b> ${new Date().toLocaleString('ar-EG')}`;

                const throttleMs = (eventType === 'first_invoice') ? 0 : (eventType === 'trial_expired' ? 6 * 60 * 60 * 1000 : 120000);
                return await this.sendEvent('pos_invoice_' + eventType, { shop, phone, machine: mId, version, plan, count, maxLimit, remaining: Math.max(0, maxLimit - count) }, { minInterval: throttleMs });
            } catch (e) {
                return false;
            }
        },

        init: function () {
            if (typeof window !== 'undefined' && !isTestEnvironment()) {
                // مستمع عام للأخطاء غير الملتقطة
                window.addEventListener('error', (event) => {
                    if (event && event.error) {
                        this.notifyError(event.error, `${event.filename || ''}:${event.lineno || ''}`);
                    }
                });

                // إعادة محاولة إشعار أول تشغيل وتحديث الإصدار فور عودة الإنترنت إذا فُتح البرنامج أوفلاين
                window.addEventListener('online', () => {
                    this.notifyFirstLaunch();
                    this.notifyVersionUpdate();
                });

                // فحص أول تشغيل وتحديث الإصدار
                this.notifyFirstLaunch();
                this.notifyVersionUpdate();
            }
        }
    };

    window.TelegramDevNotify = TelegramDevNotify;
    window.notifyDeveloper = function (msg, opts) {
        return TelegramDevNotify.send(msg, opts);
    };

    // تشغيل تلقائي
    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => TelegramDevNotify.init());
        } else {
            TelegramDevNotify.init();
        }
    }
})(typeof window !== 'undefined' ? window : globalThis);


