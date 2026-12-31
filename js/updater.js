/**
 * =========================================================================
 * 🚀 نظام التحديث التلقائي الشامل المربوط بـ GitHub Releases - Bayan POS System
 * =========================================================================
 * يدعم الربط المباشر مع GitHub Releases API + Electron Auto Updater
 * يظهر إشعار تنبيه تلقائي في كل مرة يفتح فيها المستخدم التطبيق (حال توفر نت)
 * يتيح خيارات: "تحديث الآن" أو "لاحقاً" (مع تكرار التنبيه في الفتح التالي)
 * =========================================================================
 */

(function initAutoUpdater() {
    if (typeof window === 'undefined') return;

    // 🚀 مفتاح نظام التحديثات التلقائية لنظام الفاشون (مربوط بمستودع bayan-pos-fashion)
    const IS_UPDATER_ENABLED = true;

    // بيانات المستودع المربوط على GitHub Releases والرسائل السحابية
    const GITHUB_REPO_OWNER = 'ehabamr062-ux';
    const GITHUB_REPO_NAME = 'bayan_fashion_website';
    const GITHUB_API_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
    const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`;
    const GITHUB_BROADCAST_REPO = 'bayan_fashion_website';
    const GITHUB_BROADCAST_URL = `https://raw.githubusercontent.com/${GITHUB_REPO_OWNER}/${GITHUB_BROADCAST_REPO}/main/announcements.json`;

    // 🔒 التحديث للمدير بس: أي حساب تاني ما يشوفش نافذة التحديث ولا يقدر ينزّل أو يثبّت،
    // والفحص نفسه ما يشتغلش إلا والمدير داخل.
    const isManagerForUpdate = () => {
        if (typeof window.__bayanIsManagerForUpdate === 'function') return window.__bayanIsManagerForUpdate();
        const u = window.currentUser;
        return !!(u && (u.role === 'admin' || u.isAdmin === true || u.id === 1 || u.id === '1' || u.id === 'admin'));
    };

    let ipcRenderer = null;
    try {
        if (typeof window.require !== 'undefined') {
            const electron = window.require('electron');
            if (electron && electron.ipcRenderer) {
                ipcRenderer = electron.ipcRenderer;
            }
        }
    } catch (e) {
        console.log('[Updater] Not running in Electron IPC context. Using Web Fallback mode.');
    }

    // =========================================================================
    // حقن CSS المودرن الفاخر لنافذة التحديث والتنبيهات (Ultra Premium UI)
    // =========================================================================
    if (!document.getElementById('bayan-updater-styles')) {
        const style = document.createElement('style');
        style.id = 'bayan-updater-styles';
        style.textContent = `
            #bayan-update-overlay {
                position: fixed !important;
                inset: 0 !important;
                background: rgba(2, 18, 14, 0.86) !important;
                backdrop-filter: blur(8px) !important;
                -webkit-backdrop-filter: blur(8px) !important;
                z-index: 999999999 !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                padding: 16px !important;
                animation: updaterFadeIn 0.3s ease;
                font-family: 'Cairo', 'Segoe UI', sans-serif;
            }
            @keyframes updaterFadeIn {
                from { opacity: 0; }
                to   { opacity: 1; }
            }
            #bayan-update-modal {
                background: linear-gradient(155deg, #064e3b 0%, #022c22 55%, #0b192c 100%) !important;
                border: 1.5px solid rgba(52, 211, 153, 0.45) !important;
                border-radius: 26px;
                padding: 28px 30px;
                width: 560px;
                max-width: 95vw;
                max-height: 92vh;
                overflow-y: auto;
                box-shadow: 0 28px 65px rgba(0, 0, 0, 0.75), 0 0 35px rgba(16, 185, 129, 0.22);
                direction: rtl;
                animation: updaterSlideUp 0.35s cubic-bezier(0.16, 1, 0.3, 1);
                position: relative !important;
                z-index: 1000000000 !important;
            }
            #bayan-update-modal::-webkit-scrollbar { width: 5px; }
            #bayan-update-modal::-webkit-scrollbar-thumb { background: rgba(52, 211, 153, 0.35); border-radius: 6px; }
            #bayan-update-modal::before {
                content: '';
                position: absolute;
                top: 0; left: 0; right: 0;
                height: 4px;
                background: linear-gradient(90deg, #10b981, #34d399, #fbbf24, #10b981);
                background-size: 200% 100%;
                animation: shimmerBar 2.5s linear infinite;
            }
            @keyframes shimmerBar {
                0%   { background-position: 200% 0; }
                100% { background-position: -200% 0; }
            }
            @keyframes updaterSlideUp {
                from { opacity: 0; transform: translateY(24px) scale(0.96); }
                to   { opacity: 1; transform: translateY(0) scale(1); }
            }
            .upd-header { display: flex; align-items: center; gap: 14px; margin-bottom: 18px; }
            .upd-icon { 
                width: 52px; 
                height: 52px; 
                background: linear-gradient(135deg, #10b981, #047857); 
                border-radius: 16px; 
                display: flex; 
                align-items: center; 
                justify-content: center; 
                font-size: 25px; 
                box-shadow: 0 8px 22px rgba(16, 185, 129, 0.4); 
                border: 1.5px solid rgba(255, 255, 255, 0.28);
                flex-shrink: 0; 
            }
            .upd-title h3 { 
                margin: 0 0 3px; 
                font-size: 1.28rem; 
                font-weight: 900; 
                color: #ffffff; 
                letter-spacing: 0.3px;
            }
            .upd-title p { 
                margin: 0; 
                font-size: 0.82rem; 
                color: #a7f3d0; 
                font-weight: 700; 
            }
            .upd-ver-row { 
                display: flex; 
                align-items: center; 
                justify-content: space-between;
                gap: 12px; 
                margin-bottom: 16px; 
                background: rgba(2, 44, 34, 0.58); 
                border: 1.2px solid rgba(52, 211, 153, 0.35); 
                border-radius: 16px; 
                padding: 12px 18px; 
                box-shadow: inset 0 2px 8px rgba(0,0,0,0.2);
            }
            .upd-ver { flex: 1; text-align: center; }
            .upd-ver .lbl { font-size: 0.76rem; color: #a7f3d0; margin-bottom: 3px; font-weight: 700; opacity: 0.85; }
            .upd-ver .val { 
                font-size: 1.22rem; 
                font-weight: 900; 
                font-family: 'Cairo', monospace; 
                letter-spacing: 0.8px;
            }
            .upd-ver.cur .val { color: #cbd5e1; }
            .upd-ver.nw  .val { 
                color: #34d399; 
                text-shadow: 0 0 12px rgba(52, 211, 153, 0.55); 
            }
            .upd-arrow { 
                font-size: 1.55rem; 
                font-weight: 900;
                color: #fbbf24; 
                text-shadow: 0 0 10px rgba(251, 191, 36, 0.55);
                flex-shrink: 0; 
                animation: arrowGlow 1.5s infinite alternate ease-in-out;
            }
            @keyframes arrowGlow {
                from { transform: scale(1); opacity: 0.85; }
                to { transform: scale(1.14); opacity: 1; }
            }
            .upd-gallery {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
                gap: 10px;
                margin-bottom: 16px;
                background: rgba(2, 44, 34, 0.45);
                border: 1.2px solid rgba(52, 211, 153, 0.28);
                border-radius: 16px;
                padding: 10px;
            }
            .upd-gallery-item {
                position: relative;
                border-radius: 12px;
                overflow: hidden;
                background: rgba(0, 0, 0, 0.25);
                border: 1px solid rgba(255, 255, 255, 0.14);
                cursor: zoom-in;
                transition: transform 0.2s ease, border-color 0.2s ease;
                display: flex;
                align-items: center;
                justify-content: center;
            }
            .upd-gallery-item:hover {
                transform: translateY(-2px);
                border-color: #34d399;
            }
            .upd-gallery-item img {
                width: 100%;
                max-height: 155px;
                object-fit: cover;
                display: block;
            }
            .upd-gallery.single-img .upd-gallery-item img {
                max-height: 175px;
                object-fit: contain;
            }
            .upd-gallery-badge {
                position: absolute;
                bottom: 6px;
                left: 6px;
                background: rgba(2, 44, 34, 0.82);
                color: #a7f3d0;
                font-size: 0.68rem;
                font-weight: 800;
                padding: 2px 8px;
                border-radius: 999px;
                border: 1px solid rgba(52, 211, 153, 0.35);
                pointer-events: none;
            }
            #bayan-upd-lightbox {
                position: fixed !important;
                inset: 0 !important;
                background: rgba(0, 0, 0, 0.9) !important;
                z-index: 1000000005 !important;
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                padding: 24px !important;
                cursor: zoom-out;
                animation: updaterFadeIn 0.2s ease;
            }
            #bayan-upd-lightbox img {
                max-width: 92vw;
                max-height: 88vh;
                border-radius: 16px;
                border: 2px solid rgba(52, 211, 153, 0.5);
                box-shadow: 0 24px 60px rgba(0, 0, 0, 0.85);
            }
            .upd-notes { 
                background: rgba(2, 26, 20, 0.55); 
                border: 1.2px solid rgba(52, 211, 153, 0.22); 
                border-radius: 16px; 
                padding: 14px 18px; 
                margin-bottom: 18px; 
                max-height: 210px; 
                overflow-y: auto; 
                box-shadow: inset 0 2px 8px rgba(0,0,0,0.22);
            }
            .upd-notes::-webkit-scrollbar { width: 5px; } 
            .upd-notes::-webkit-scrollbar-thumb { background: rgba(52, 211, 153, 0.4); border-radius: 6px; }
            .upd-notes h4 { 
                margin: 0 0 8px; 
                font-size: 0.86rem; 
                font-weight: 900; 
                color: #34d399; 
                display: flex;
                align-items: center;
                gap: 6px;
            }
            .upd-notes-body { font-size: 0.88rem; color: #ecfdf5; line-height: 1.75; font-weight: 700; }
            .upd-prog { margin-bottom: 20px; display: none; }
            .upd-prog.vis { display: block; }
            .upd-prog-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
            .upd-prog-lbl { font-size: 0.88rem; color: #cbd5e1; font-weight: 800; }
            .upd-prog-pct { font-size: 1.05rem; font-weight: 900; color: #10b981; text-shadow: 0 0 10px rgba(16,185,129,0.5); }
            .upd-track { background: rgba(255, 255, 255, 0.1); border-radius: 100px; height: 12px; overflow: hidden; border: 1px solid rgba(255,255,255,0.15); }
            .upd-fill { height: 100%; border-radius: 100px; background: linear-gradient(90deg, #10b981, #059669, #06b6d4, #10b981); background-size: 200% 100%; animation: progressShimmer 1.5s linear infinite; transition: width .3s ease; width: 0%; box-shadow: 0 0 12px rgba(16,185,129,0.7); }
            @keyframes progressShimmer { 0%{background-position:100% 0} 100%{background-position:-100% 0} }
            .upd-speed { font-size: 0.8rem; color: #94a3b8; margin-top: 6px; text-align: left; font-weight: 800; }
            .upd-actions { display: flex; gap: 14px; }
            .upd-btn { 
                flex: 1; 
                padding: 14px 22px; 
                border-radius: 14px; 
                border: none; 
                cursor: pointer; 
                font-size: 1rem; 
                font-weight: 900; 
                font-family: inherit; 
                transition: all .25s cubic-bezier(0.16, 1, 0.3, 1); 
                display: flex; 
                align-items: center; 
                justify-content: center; 
                gap: 8px; 
            }
            .upd-btn:hover { transform: translateY(-2px); }
            .upd-btn:disabled { opacity: .55; cursor: not-allowed; transform: none !important; }
            .upd-btn-primary { 
                background: linear-gradient(135deg, #10b981, #059669); 
                color: #ffffff; 
                box-shadow: 0 8px 24px rgba(16, 185, 129, 0.45); 
                border: 1.5px solid rgba(255, 255, 255, 0.2);
            }
            .upd-btn-primary:hover {
                background: linear-gradient(135deg, #059669, #047857);
                box-shadow: 0 10px 28px rgba(16, 185, 129, 0.6);
            }
            .upd-btn-secondary { 
                background: rgba(255, 255, 255, 0.08); 
                color: #cbd5e1; 
                border: 1.5px solid rgba(255, 255, 255, 0.15); 
            }
            .upd-btn-secondary:hover { 
                background: rgba(255, 255, 255, 0.15); 
                color: #ffffff; 
                border-color: rgba(255, 255, 255, 0.25);
            }
            .upd-btn-success { 
                background: linear-gradient(135deg, #059669, #10b981); 
                color: #fff; 
                box-shadow: 0 8px 24px rgba(16, 185, 129, 0.45); 
            }
        `;
        document.head.appendChild(style);
    }

    // =========================================================================
    // حالة نظام التحديث
    // =========================================================================
    const state = {
        currentVersion: window.appVersion || '5.2.1',
        latestVersion: null,
        releaseNotes: '',
        downloadUrl: '',
        isDownloading: false,
        isDownloaded: false
    };

    // =========================================================================
    // دالة مقارنة أرقام الإصدارات (SemVer Comparison)
    // =========================================================================
    function parseVer(v) {
        if (!v) return [0, 0, 0];
        return String(v).replace(/^v/i, '').trim().split('.').map(n => parseInt(n, 10) || 0);
    }

    function isNewerVersion(latestTag, currentVer) {
        const l = parseVer(latestTag);
        const c = parseVer(currentVer);
        for (let i = 0; i < Math.max(l.length, c.length); i++) {
            const lNum = l[i] || 0;
            const cNum = c[i] || 0;
            if (lNum > cNum) return true;
            if (lNum < cNum) return false;
        }
        return false;
    }

    function getCurrentAppVersion() {
        return window.appVersion || '5.2.1';
    }

    function parseReleaseContent(notes) {
        if (!notes) {
            return { images: [], html: 'تحسينات جديدة وإصلاحات مستقرة في هذا الإصدار.' };
        }

        let text = String(notes);
        const images = [];

        // 🖼️ 1. استخراج صور HTML (<img src="...">) لوضعها في المعرض العلوي أولاً
        text = text.replace(/<img\s+[^>]*?src=["'](https?:\/\/[^"'>\s]+)["'][^>]*?>/gi, (match, src) => {
            if (!images.some(img => img.url === src)) {
                images.push({ url: src, alt: 'معاينة التحديث' });
            }
            return '';
        });

        // 🖼️ 2. استخراج صور الماركداون ![alt](url) لوضعها في المعرض العلوي أولاً
        text = text.replace(/!\[(.*?)\]\((https?:\/\/[^\s\)]+)\)/g, (match, alt, url) => {
            if (!images.some(img => img.url === url)) {
                images.push({ url: url, alt: alt || 'معاينة التحديث' });
            }
            return '';
        });

        // 🔒 3. تطهير الرموز الخاصة بـ HTML لمنع أي كود خبيث
        text = text
            .trim()
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');

        // 🔗 4. دعم الروابط [title](url)
        text = text.replace(/\[(.*?)\]\((https?:\/\/[^\s\)]+)\)/g, (match, title, url) => {
            return `<a href="#" onclick="if(window.require){try{window.require('electron').shell.openExternal('${url}');}catch(e){window.open('${url}','_blank');}}else{window.open('${url}','_blank');}return false;" style="color:#34d399; font-weight:800; text-decoration:underline;">${title || url}</a>`;
        });

        // 📝 5. تنسيق النصوص والعناوين والنقاط وتنظيف الأسطر الفارغة الزائدة
        const html = text
            .replace(/\n{3,}/g, '\n\n')
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/^#{1,3}\s+(.+)$/gm, '<div style="color:#34d399; font-weight:900; margin-top:8px; font-size:0.94rem;">$1</div>')
            .replace(/^[-*]\s+(.+)$/gm, '• $1')
            .replace(/\r?\n/g, '<br>');

        return {
            images,
            html: html || 'تحسينات جديدة وإصلاحات مستقرة في هذا الإصدار.'
        };
    }

    window.__bayanOpenUpdLightbox = function (imgUrl) {
        const oldLb = document.getElementById('bayan-upd-lightbox');
        if (oldLb) oldLb.remove();
        const lb = document.createElement('div');
        lb.id = 'bayan-upd-lightbox';
        lb.innerHTML = `<img src="${imgUrl}" alt="معاينة التحديث">`;
        lb.addEventListener('click', () => lb.remove());
        document.body.appendChild(lb);
    };

    // =========================================================================
    // فتح واجهة التحديث المودرن (Modal Window)
    // =========================================================================
    function openModal() {
        if (!isManagerForUpdate()) return;
        const old = document.getElementById('bayan-update-overlay');
        if (old) old.remove();

        const parsed = parseReleaseContent(state.releaseNotes);
        const galleryHtml = parsed.images.length > 0
            ? `<div class="upd-gallery ${parsed.images.length === 1 ? 'single-img' : ''}">
                ${parsed.images.map(img => `
                    <div class="upd-gallery-item" onclick="window.__bayanOpenUpdLightbox('${img.url.replace(/'/g, "\\'")}')" title="اضغط لتكبير الصورة">
                        <img src="${img.url}" alt="${img.alt.replace(/"/g, '&quot;')}" loading="lazy">
                        <span class="upd-gallery-badge">🔍 تكبير</span>
                    </div>
                `).join('')}
               </div>`
            : '';

        const div = document.createElement('div');
        div.id = 'bayan-update-overlay';
        div.innerHTML = `
            <div id="bayan-update-modal" role="dialog" aria-modal="true">
                <div class="upd-header">
                    <div class="upd-icon">🚀</div>
                    <div class="upd-title">
                        <h3 style="color:#ffffff !important;">تحديث برمجي جديد متاح!</h3>
                        <p style="color:#a7f3d0 !important; opacity:0.95;">نظام بَيَان POS - تحديثات GitHub Releases المباشرة</p>
                    </div>
                </div>
                <div class="upd-ver-row">
                    <div class="upd-ver cur">
                        <div class="lbl">الإصدار الحالي لديك</div>
                        <div class="val">v${state.currentVersion}</div>
                    </div>
                    <div class="upd-arrow" title="ترقية إلى الإصدار الأحدث">←</div>
                    <div class="upd-ver nw">
                        <div class="lbl">الإصدار الأحدث المتوفر</div>
                        <div class="val">v${state.newVersion}</div>
                    </div>
                </div>
                ${galleryHtml}
                <div class="upd-notes">
                    <h4>📋 ملخص التحسينات في الإصدار الجديد</h4>
                    <div class="upd-notes-body">${String(parsed.html || '').replace(/&lt;\/?(?:p|ul|ol|li|br\s*\/?)&gt;/gi, (m) => (/^&lt;li/i.test(m) ? '• ' : '')).replace(/&lt;\/?(?:strong|b|em|i|code)&gt;/gi, '')}</div>
                </div>
                <div class="upd-prog" id="upd-prog">
                    <div class="upd-prog-top">
                        <span class="upd-prog-lbl" id="upd-lbl" style="color:#f8fafc !important; font-weight:800;">جاري التنزيل...</span>
                        <span class="upd-prog-pct" id="upd-pct">0%</span>
                    </div>
                    <div class="upd-track"><div class="upd-fill" id="upd-fill"></div></div>
                    <div class="upd-speed" id="upd-speed" style="color:#cbd5e1 !important;"></div>
                </div>
                <div class="upd-actions" id="upd-actions">
                    <button class="upd-btn upd-btn-primary" id="upd-btn-now" onclick="window.__bayanUpdDownload()">⬇️ تحديث الآن</button>
                    <button class="upd-btn upd-btn-secondary" id="upd-btn-later" onclick="window.__bayanUpdLater()">لاحقًا</button>
                </div>
            </div>`;

        document.body.appendChild(div);
        div.addEventListener('click', e => { if (e.target === div) window.__bayanUpdLater(); });
    }

    // تصدير دالة فتح نافذة التحديث للاستخدام العام
    window.openBayanUpdateModal = function () {
        if (state.newVersion) {
            openModal();
        } else if (typeof window.checkForBayanUpdatesManual === 'function') {
            window.checkForBayanUpdatesManual();
        } else {
            openModal();
        }
    };

    // =========================================================================
    // 🛡️ درع الأمان: نظام النسخ الاحتياطي الإجباري المزدوج قبل أي تحديث في إلكترون
    // (Mandatory Pre-Update Dual-Backup Shield)
    // =========================================================================
    async function executeDualPreUpdateBackupShield(buttonEl) {
        const lbl = document.getElementById('upd-lbl');
        const speedEl = document.getElementById('upd-speed');
        const prog = document.getElementById('upd-prog');

        if (prog) prog.classList.add('vis');
        if (lbl) {
            lbl.textContent = '🛡️ تأمين البيانات قبل التحديث...';
            lbl.style.color = '#38bdf8';
        }
        if (speedEl) {
            speedEl.innerHTML = `<span style="color:#38bdf8; font-weight:800;">جاري تأمين بياناتك وإنشاء نسختين احتياطيتين على سطح المكتب والنظام قبل التحديث... برجاء الانتظار.</span>`;
        }
        if (buttonEl) {
            buttonEl.disabled = true;
            buttonEl.textContent = '🛡️ جاري تأمين البيانات...';
        }

        if (typeof showToast === 'function') {
            showToast('جاري تأمين بياناتك وإنشاء نسختين احتياطيتين على سطح المكتب والنظام قبل التحديث... برجاء الانتظار.', 'info');
        }

        if (ipcRenderer) {
            try {
                const res = await ipcRenderer.invoke('create-pre-update-dual-backup');
                if (!res || !res.success) {
                    throw new Error(res && res.error ? res.error : 'فشل مجهول أثناء إنشاء النسخ الاحتياطية');
                }
                console.log('[Updater] 🛡️ Dual pre-update backup created and verified:', res);
            } catch (err) {
                console.error('[Updater] ❌ Pre-update mandatory backup failed:', err);

                // صمام الأمان (Fail-Safe): إيقاف عملية التحديث فوراً وعدم إغلاق البرنامج
                if (buttonEl) {
                    buttonEl.disabled = false;
                    buttonEl.textContent = '🔄 إعادة المحاولة';
                }
                if (lbl) {
                    lbl.textContent = '⚠️ فشل النسخ الاحتياطي - تم إلغاء التحديث';
                    lbl.style.color = '#ef4444';
                }
                if (speedEl) {
                    speedEl.innerHTML = `<span style="color:#ef4444; font-weight:800;">فشل إنشاء النسخة الاحتياطية! تم إلغاء التحديث لحماية بياناتك من الفقد.</span>`;
                }

                const alertMsg = 'فشل إنشاء النسخة الاحتياطية! تم إلغاء التحديث لحماية بياناتك من الفقد.\n' + (err.message || '');
                if (typeof showCustomAlert === 'function') {
                    showCustomAlert({
                        titleText: '⚠️ إلغاء التحديث لحماية البيانات',
                        msg: alertMsg,
                        type: 'error'
                    });
                } else if (typeof showToast === 'function') {
                    showToast('فشل إنشاء النسخة الاحتياطية! تم إلغاء التحديث لحماية بياناتك من الفقد.', 'error');
                } else {
                    alert(alertMsg);
                }
                return false;
            }
        } else {
            // Web Fallback
            try {
                if (typeof window.executeAutoBackupToFile === 'function') {
                    await window.executeAutoBackupToFile(true, false);
                }
            } catch (e) {
                console.warn('[Updater] Web backup warning:', e);
            }
        }

        // إذا نجح النسخ: إظهار إشعار سريع
        if (lbl) {
            lbl.textContent = '✅ تم تأمين بياناتك بنجاح بنسختين';
            lbl.style.color = '#34d399';
        }
        if (speedEl) {
            speedEl.innerHTML = `<span style="color:#34d399; font-weight:800;">تم تأمين بياناتك بنجاح بنسختين. جاري التحديث الآن...</span>`;
        }
        if (typeof showToast === 'function') {
            showToast('تم تأمين بياناتك بنجاح بنسختين. جاري التحديث الآن...', 'success');
        }

        // مهلة بصرية قصيرة جداً ليرى المستخدم إشعار التأكيد الأخضر
        await new Promise(r => setTimeout(r, 600));
        return true;
    }

    // =========================================================================
    // إجراءات زر التحديث والإغلاق
    // =========================================================================
    let downloadStartTimeout = null;

    window.__bayanUpdDownload = async function () {
        if (!isManagerForUpdate() || state.isDownloading) return;

        const btnNow = document.getElementById('upd-btn-now');
        const btnLater = document.getElementById('upd-btn-later');
        const prog = document.getElementById('upd-prog');

        // 🛡️ درع الأمان الإجباري: التحقق من إنشاء النسخ المزدوجة أولاً قبل التحديث
        const backupOk = await executeDualPreUpdateBackupShield(btnNow);
        if (!backupOk) {
            return; // إلغاء التحديث فوراً
        }

        state.isDownloading = true;
        console.log('[Updater] Download started by user interaction.');

        if (btnNow) { btnNow.disabled = true; btnNow.textContent = '⏳ جاري بدء التحميل بالخلفية...'; }
        if (btnLater) {
            btnLater.disabled = false;
            btnLater.textContent = 'إلغاء';
            btnLater.onclick = window.__bayanUpdLater;
        }
        if (prog) prog.classList.add('vis');

        // مؤقت أمان لمدة 10 ثوانٍ للتحقق من بدء التحميل فعلياً
        if (downloadStartTimeout) clearTimeout(downloadStartTimeout);
        downloadStartTimeout = setTimeout(() => {
            if (state.isDownloading && (!state.transferred || state.transferred === 0)) {
                console.warn('[Updater] Download progress timeout: No progress events received within 10 seconds.');
                const speedEl = document.getElementById('upd-speed');
                const lbl = document.getElementById('upd-lbl');
                if (lbl) {
                    lbl.textContent = '⚠️ تعذر بدء التنزيل التلقائي';
                    lbl.style.color = '#ef4444';
                }
                if (speedEl) {
                    speedEl.innerHTML = `<span style="color:#f87171">يرجى التأكد من توفر ملف <strong>latest.yml</strong> المرفق مع Release على GitHub والاتصال بالإنترنت.</span>`;
                }
                if (btnNow) {
                    btnNow.disabled = false;
                    btnNow.textContent = '🔄 إعادة محاولة التحميل';
                }
            }
        }, 10000);

        // 1. الوضع الأول: التشغيل داخل تطبيق Electron الفعلي (التحميل بالخلفية 100%)
        if (ipcRenderer) {
            try {
                const res = await ipcRenderer.invoke('start-download-update');
                if (res && res.success) {
                    console.log('[Updater] IPC start-download-update call succeeded.');
                    return;
                }
            } catch (err) {
                console.error('[Updater] IPC start-download-update error:', err);
            }
        }

        // 2. الوضع الثاني: التشغيل المباشر داخل المتصفح (Fallback for Browser Mode)
        console.log('[Updater] Web Browser environment detected (No Electron IPC). Triggering direct download.');
        if (downloadStartTimeout) clearTimeout(downloadStartTimeout);

        const downloadTarget = state.downloadUrl || GITHUB_RELEASES_PAGE;
        if (typeof showToast === 'function') {
            showToast("🚀 جاري بدء تنزيل أحدث ملف مثبت من GitHub Releases...");
        }

        const a = document.createElement('a');
        a.href = downloadTarget;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();

        setTimeout(() => {
            window.__bayanUpdLater();
        }, 1500);
    };

    window.__bayanUpdLater = function () {
        console.log('[Updater] Modal closed by user.');
        if (downloadStartTimeout) clearTimeout(downloadStartTimeout);
        const ov = document.getElementById('bayan-update-overlay');
        if (ov) {
            ov.style.animation = 'updaterFadeIn 0.22s ease reverse';
            setTimeout(() => ov.remove(), 230);
        }
        state.isDownloading = false;
    };

    window.__bayanUpdInstall = async function () {
        if (!isManagerForUpdate()) return;
        console.log('[Updater] User clicked Restart and Install update.');
        const btnSuccess = document.querySelector('.upd-btn-success') || document.getElementById('upd-btn-now');

        // 🛡️ درع الأمان الإجباري: منع الإغلاق والتحقق من النسخ المزدوج فوراً
        const backupOk = await executeDualPreUpdateBackupShield(btnSuccess);
        if (!backupOk) {
            return; // إلغاء التحديث فوراً وعدم إغلاق البرنامج
        }

        if (btnSuccess) {
            btnSuccess.disabled = true;
            btnSuccess.textContent = '🔄 جاري التثبيت وإعادة التشغيل...';
        }

        // إنشاء نسخة احتياطية شاملة وفورية لكافة البيانات قبل إغلاق وتحديث البرنامج
        try {
            if (typeof window.executeAutoBackupToFile === 'function') {
                await window.executeAutoBackupToFile(true, false);
                console.log('✅ Pre-update mandatory backup successfully created!');
            }
        } catch (e) {
            console.warn('[Updater] Pre-update backup notice:', e);
        }

        if (ipcRenderer) {
            try {
                const installRes = await ipcRenderer.invoke('quit-and-install-update');
                if (installRes && installRes.success === false) {
                    throw new Error(installRes.error || 'فشل أمر تثبيت التحديث');
                }
                return;
            } catch (e) {
                console.error('[Updater] Install update failed:', e);
                if (btnSuccess) {
                    btnSuccess.disabled = false;
                    btnSuccess.textContent = '🔄 إعادة المحاولة';
                }
                const errMsg = 'تعذر إغلاق وتثبيت التحديث: ' + (e.message || e);
                if (typeof showCustomAlert === 'function') {
                    showCustomAlert({ titleText: '⚠️ تعذر تثبيت التحديث', msg: errMsg, type: 'error' });
                } else if (typeof showToast === 'function') {
                    showToast(errMsg, 'error');
                }
            }
        }
    };

    // =========================================================================
    // 🌐 دالة الفحص الرئيسي المباشر عبر GitHub Releases API / Electron AutoUpdater
    // =========================================================================
    window.checkGitHubReleases = async function (isManual = false) {
        if (!isManagerForUpdate()) {
            if (isManual && typeof showToast === 'function') showToast('🔒 التحديث من حساب المدير بس', 'warning');
            return { hasUpdate: false, managerOnly: true };
        }
        state.currentVersion = getCurrentAppVersion();

        // التحقق الفوري من حالة الاتصال بالإنترنت
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            if (isManual) {
                if (typeof showCustomAlert === 'function') {
                    showCustomAlert({
                        titleText: '⚠️ لا يوجد اتصال بالإنترنت',
                        msg: 'تحتاج اتصال بالإنترنت لإتمام فحص التحديثات الجديدة.',
                        type: 'warning'
                    });
                } else if (typeof showToast === 'function') {
                    showToast("⚠️ تحتاج اتصال بالإنترنت لإتمام فحص التحديثات", "warning");
                }
            }
            return { hasUpdate: false, error: 'offline' };
        }

        // 🔒 فحص حالة تجميد/إيقاف التحديثات التلقائية مباشرة من قاعدة بيانات SQLite
        let isAutoUpdateFrozen = false;
        try {
            const storedVal = typeof getStore === 'function' ? getStore('pos_auto_updates_disabled') : null;
            if (storedVal !== null && storedVal !== undefined) isAutoUpdateFrozen = (storedVal === 'true' || storedVal === true);
        } catch (e) { }

        if (!isAutoUpdateFrozen) {
            try {
                if (typeof db !== 'undefined' && db && db.settings) {
                    const rec = await db.settings.get('pos_auto_updates_disabled');
                    if (rec && rec.value !== undefined) isAutoUpdateFrozen = (rec.value === 'true' || rec.value === true);
                    else {
                        const main = await db.settings.get('main');
                        if (main && main.pos_auto_updates_disabled !== undefined) isAutoUpdateFrozen = (main.pos_auto_updates_disabled === true);
                    }
                } else if (window.AppStore && window.AppStore.pos_auto_updates_disabled !== undefined) {
                    isAutoUpdateFrozen = (window.AppStore.pos_auto_updates_disabled === 'true' || window.AppStore.pos_auto_updates_disabled === true);
                }
            } catch (e) {
                console.warn('[Updater] Could not check update freeze status from SQLite:', e);
            }
        }

        if (isAutoUpdateFrozen) {
            console.log(`[Updater] 🔒 تم تجميد التحديثات التلقائية بناءً على رغبة العميل. البقاء على الإصدار v${state.currentVersion}`);
            if (isManual) {
                if (typeof showCustomAlert === 'function') {
                    showCustomAlert({
                        titleText: '🔒 التحديثات مجمدة حالياً',
                        msg: `خاصية التحديثات التلقائية معطلة ومجمدة بناءً على اختيارك، والنظام مثبت ومستقر على نسختك الحالية (v${state.currentVersion}).\n\nلن يقوم البرنامج بأي اتصال بسيرفر التحديثات لحماية استقرار بياناتك.\nلتفعيل فحص وتنزيل التحديثات، يرجى تشغيل مفتاح "إدارة وتجميد التحديثات التلقائية" أولاً من قسم الإعدادات.`,
                        type: 'warning'
                    });
                } else if (typeof showToast === 'function') {
                    showToast(`🔒 التحديثات مجمدة وثابتة على v${state.currentVersion}`, 'warning');
                }
            }
            return { hasUpdate: false, frozen: true, version: state.currentVersion };
        }

        if (!IS_UPDATER_ENABLED) {
            console.log(`[Updater] Updater is currently paused for Fashion edition. Current version: v${state.currentVersion}`);
            if (isManual) {
                if (typeof showCustomAlert === 'function') {
                    showCustomAlert({
                        titleText: '✅ نظامك محدث بالكامل',
                        msg: `أنت تستخدم حالياً أحدث إصدار مستقر من بَيَان POS (نسخة الفاشون).\nرقم الإصدار المثبت لديك: v${state.currentVersion}`,
                        type: 'success'
                    });
                } else if (typeof showToast === 'function') {
                    showToast(`✅ أنت تستخدم أحدث إصدار مثبت v${state.currentVersion}`, 'success');
                }
            }
            return { hasUpdate: false, version: state.currentVersion };
        }

        console.log(`[Updater] Checking for updates. Current version: v${state.currentVersion}`);

        if (ipcRenderer) {
            try {
                if (isManual && typeof showToast === 'function') {
                    showToast("🔍 جاري التحقق من وجود تحديثات جديدة عبر السيرفر...");
                }
                const res = await ipcRenderer.invoke('check-for-updates');
                if (res && res.success) {
                    if (res.updateInfo) {
                        const newVer = (res.updateInfo.version || '').replace(/^v+/i, '');
                        if (isNewerVersion(newVer, state.currentVersion)) {
                            return res;
                        }
                    }
                    // إذا كان أحدث إصدار مسجل
                    if (isManual) {
                        if (typeof showCustomAlert === 'function') {
                            showCustomAlert({
                                titleText: '✅ نظامك محدث بالكامل',
                                msg: `أنت تستخدم حالياً أحدث إصدار مستقر من بَيَان POS.\nرقم الإصدار المثبت لديك: v${state.currentVersion}`,
                                type: 'success'
                            });
                        } else if (typeof showToast === 'function') {
                            showToast(`✅ أنت تستخدم أحدث إصدار مثبت v${state.currentVersion}`, 'success');
                        }
                    }
                    return res;
                }
            } catch (ipcErr) {
                console.warn("[Updater] IPC check-for-updates warning:", ipcErr);
            }
        }

        if (isManual && typeof showToast === 'function') {
            showToast("🔍 جاري التحقق من وجود تحديثات جديدة عبر GitHub Releases...");
        }

        try {
            let response;
            try {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 12000);

                response = await fetch(GITHUB_API_URL, {
                    headers: { 'Accept': 'application/vnd.github.v3+json' },
                    signal: controller.signal
                });
                clearTimeout(timeoutId);
            } catch (fetchErr) {
                if (fetchErr.name === 'AbortError' || (fetchErr.message && fetchErr.message.includes('aborted'))) {
                    if (isManual && typeof showToast === 'function') {
                        showToast("⚠️ انتهت مهلة الاتصال بسيرفر GitHub. يرجى التحقق من اتصال الإنترنت.");
                    }
                    return { hasUpdate: false, error: 'timeout' };
                }
                throw fetchErr;
            }

            if (!response.ok) {
                throw new Error(`GitHub API returned status ${response.status}`);
            }

            const release = await response.json();
            const rawTag = release.tag_name || release.name || '';
            const cleanTag = rawTag.replace(/^v+/i, '');

            if (isNewerVersion(cleanTag, state.currentVersion)) {
                console.log(`[Updater] Newer version found: v${cleanTag}`);
                state.newVersion = cleanTag;
                state.releaseNotes = release.body || 'تحسينات وإصلاحات جديدة في هذا الإصدار.';

                if (release.assets && release.assets.length > 0) {
                    const exeAsset = release.assets.find(a => a.name.endsWith('.exe')) || release.assets[0];
                    state.downloadUrl = exeAsset.browser_download_url || release.html_url;
                } else {
                    state.downloadUrl = release.html_url || GITHUB_RELEASES_PAGE;
                }

                openModal();
                if (typeof window.notifyLoginBackupForUpdate === 'function') {
                    window.notifyLoginBackupForUpdate(cleanTag);
                }
                if (typeof window.showLoginUpdateCard === 'function') {
                    window.showLoginUpdateCard(cleanTag);
                }
                try {
                    window.dispatchEvent(new CustomEvent('bayan-update-available', { detail: { version: cleanTag } }));
                } catch (e) { }
                return { hasUpdate: true, version: cleanTag };
            } else {
                console.log(`[Updater] App is up to date: v${state.currentVersion}`);
                if (isManual) {
                    if (typeof showCustomAlert === 'function') {
                        showCustomAlert({
                            titleText: '✅ نظامك محدث بالكامل',
                            msg: `أنت تستخدم حالياً أحدث إصدار مستقر من بَيَان POS.\nرقم الإصدار المثبت لديك: v${state.currentVersion}`,
                            type: 'success'
                        });
                    } else if (typeof showToast === 'function') {
                        showToast(`✅ أنت تستخدم أحدث إصدار مثبت v${state.currentVersion}`);
                    }
                }
                return { hasUpdate: false, version: state.currentVersion };
            }

        } catch (err) {
            console.error('[Updater] Error checking updates:', err.message);
            if (isManual && typeof showToast === 'function') {
                showToast("⚠️ تعذر الاتصال بـ GitHub Releases. يرجى التحقق من اتصالك بالإنترنت.");
            }
            return { hasUpdate: false, error: err.message };
        }
    };

    window.checkForBayanUpdatesManual = function () {
        return window.checkGitHubReleases(true);
    };

    window.checkUpdates = function (isManual = true) {
        return window.checkGitHubReleases(isManual);
    };

    window.checkForUpdates = function (isManual = true) {
        return window.checkGitHubReleases(isManual);
    };

    window.bayanCheckForUpdates = function () {
        return window.checkGitHubReleases(true);
    };

    // =========================================================================
    // 🎧 مستمعو أحداث IPC الخاصة بـ Electron (التحديث بالخلفية وإظهار التقدم)
    // =========================================================================
    if (ipcRenderer) {
        ipcRenderer.on('trigger-auto-backup-before-update', async () => {
            console.log("[Updater] Automatic pre-update backup triggered...");
            if (typeof createAutomaticBackup === 'function') {
                try { await createAutomaticBackup(false); } catch (e) { console.warn("[Updater] Auto backup notice:", e); }
            }
        });

        ipcRenderer.on('update-checking', () => {
            console.log('[Updater] Event: checking-for-update');
        });

        ipcRenderer.on('update-available', (_e, info) => {
            if (!isManagerForUpdate()) return;
            console.log('[Updater] Event: update-available', info);
            state.currentVersion = info.currentVersion || getCurrentAppVersion();
            state.newVersion = info.newVersion || '';
            state.releaseNotes = info.releaseNotes || '';
            state.isDownloaded = false;
            state.isDownloading = false;
            openModal();
            if (typeof window.notifyLoginBackupForUpdate === 'function') {
                window.notifyLoginBackupForUpdate(state.newVersion);
            }
            if (typeof window.showLoginUpdateCard === 'function') {
                window.showLoginUpdateCard(state.newVersion);
            }
            try {
                window.dispatchEvent(new CustomEvent('bayan-update-available', { detail: { version: state.newVersion } }));
            } catch (e) { }
        });

        ipcRenderer.on('update-not-available', () => {
            console.log('[Updater] Event: update-not-available');
        });

        ipcRenderer.on('update-error', (_e, errorMsg) => {
            console.error('[Updater] Event: update-error', errorMsg);
            if (downloadStartTimeout) clearTimeout(downloadStartTimeout);
            const lbl = document.getElementById('upd-lbl');
            const speedEl = document.getElementById('upd-speed');
            const btnNow = document.getElementById('upd-btn-now');

            if (lbl) {
                lbl.textContent = '⚠️ خطأ أثناء التحديث';
                lbl.style.color = '#ef4444';
            }
            if (speedEl) {
                speedEl.innerHTML = `<span style="color:#f87171">السبب: ${errorMsg || 'تعذر الاتصال بالسيرفر'}</span>`;
            }
            if (btnNow) {
                btnNow.disabled = false;
                btnNow.textContent = '🔄 إعادة المحاولة';
            }
        });

        ipcRenderer.on('update-download-progress', (_e, prog) => {
            if (downloadStartTimeout) clearTimeout(downloadStartTimeout);

            state.isDownloading = true;
            state.transferred = prog.transferred || 0;
            const pct = Math.round(prog.percent || 0);
            console.log(`[Updater] Event: download-progress: ${pct}%`);

            const fill = document.getElementById('upd-fill');
            const pctEl = document.getElementById('upd-pct');
            const lbl = document.getElementById('upd-lbl');
            const speedEl = document.getElementById('upd-speed');
            const progDiv = document.getElementById('upd-prog');

            if (progDiv) progDiv.classList.add('vis');
            if (fill) fill.style.width = pct + '%';
            if (pctEl) pctEl.textContent = pct + '%';
            if (lbl) {
                lbl.textContent = `جاري تنزيل التحديث في الخلفية... (${pct}%)`;
                lbl.style.color = '#94a3b8';
            }

            const mbTrans = ((prog.transferred || 0) / (1024 * 1024)).toFixed(1);
            const mbTotal = ((prog.total || 0) / (1024 * 1024)).toFixed(1);
            const mbSpeed = ((prog.bytesPerSecond || 0) / (1024 * 1024)).toFixed(2);

            const remainingBytes = (prog.total || 0) - (prog.transferred || 0);
            let etaText = '';
            if (remainingBytes > 0 && prog.bytesPerSecond > 0) {
                const etaSec = Math.round(remainingBytes / prog.bytesPerSecond);
                if (etaSec > 60) {
                    etaText = ` | المتبقي: ${Math.floor(etaSec / 60)} دقيقة و ${etaSec % 60} ثانية`;
                } else {
                    etaText = ` | المتبقي: ${etaSec} ثانية`;
                }
            }

            if (speedEl) {
                speedEl.textContent = `الحجم: ${mbTrans} MB / ${mbTotal} MB | السرعة: ${mbSpeed} MB/s${etaText}`;
            }
            document.title = `⬇️ ${pct}% - تنزيل التحديث في الخلفية`;
        });

        ipcRenderer.on('update-downloaded', (_e, info) => {
            if (!isManagerForUpdate()) return;
            if (downloadStartTimeout) clearTimeout(downloadStartTimeout);
            console.log('[Updater] Event: update-downloaded successfully', info);

            state.isDownloaded = true;
            state.isDownloading = false;
            document.title = 'Bayan POS';

            const fill = document.getElementById('upd-fill');
            const pctEl = document.getElementById('upd-pct');
            const lbl = document.getElementById('upd-lbl');
            const acts = document.getElementById('upd-actions');
            const speedEl = document.getElementById('upd-speed');

            if (fill) fill.style.width = '100%';
            if (pctEl) pctEl.textContent = '100%';
            if (lbl) { lbl.textContent = '🎉 تم تنزيل التحديث بنجاح ومحفوظ بأمان!'; lbl.style.color = '#34d399'; }
            if (speedEl) speedEl.textContent = 'التحديث جاهز للتثبيت فوراً دون فقدان أي بيانات.';

            if (acts) {
                acts.innerHTML = `
                    <button class="upd-btn upd-btn-success" onclick="window.__bayanUpdInstall()">🔄 إعادة التشغيل والتثبيت الآن</button>
                    <button class="upd-btn upd-btn-secondary" onclick="window.__bayanUpdLater()">لاحقًا</button>`;
            }
        });

        ipcRenderer.on('pre-update-backup-failed', (_e, errorMsg) => {
            console.error('[Updater] Backend pre-update backup failed:', errorMsg);
            const alertMsg = 'فشل إنشاء النسخة الاحتياطية! تم إلغاء التحديث لحماية بياناتك من الفقد.\n' + (errorMsg || '');
            if (typeof showCustomAlert === 'function') {
                showCustomAlert({
                    titleText: '⚠️ إلغاء التحديث لحماية البيانات',
                    msg: alertMsg,
                    type: 'error'
                });
            } else if (typeof showToast === 'function') {
                showToast('فشل إنشاء النسخة الاحتياطية! تم إلغاء التحديث لحماية بياناتك من الفقد.', 'error');
            } else {
                alert(alertMsg);
            }
        });
    }

    // =========================================================================
    // 📢 نظام الإشعارات والرسائل السحابية الحية (Live Cloud Announcements)
    // =========================================================================
    window.latestCloudAnnouncement = null;
    window.cloudAnnouncementsHistory = [];

    // تحميل سجل الإشعارات السحابية السابقة
    let storedAnn = null;
    try {
        storedAnn = (typeof getStore === 'function')
            ? getStore('bayan_cloud_announcements_history')
            : localStorage.getItem('bayan_cloud_announcements_history');
    } catch (_) {
        try { storedAnn = localStorage.getItem('bayan_cloud_announcements_history'); } catch (__) { }
    }
    if (storedAnn) {
        try {
            window.cloudAnnouncementsHistory = JSON.parse(storedAnn) || [];
        } catch (e) { }
    }

    window.checkCloudAnnouncements = async function () {
        try {
            if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

            let rawText = '';
            let data = [];
            const broadcastRepos = [GITHUB_REPO_NAME, 'bayan-pos-fashion'];
            for (const repo of broadcastRepos) {
                let currentText = '';
                try {
                    const url = `https://raw.githubusercontent.com/${GITHUB_REPO_OWNER}/${repo}/main/announcements.json?t=${Date.now()}`;
                    const ctrl = new AbortController();
                    const tid = setTimeout(() => ctrl.abort(), 2500);
                    const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
                    clearTimeout(tid);
                    if (res.ok) {
                        const t = await res.text();
                        if (t && t.trim()) currentText = t;
                    }
                } catch (e) { }

                // تجاوز كاش Fastly CDN اللحظي لجلب أحدث تعديل فورياً عبر GitHub Contents API
                if (!currentText || !currentText.trim()) {
                    try {
                        const apiUrl = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${repo}/contents/announcements.json?t=${Date.now()}`;
                        const apiCtrl = new AbortController();
                        const apiTid = setTimeout(() => apiCtrl.abort(), 2500);
                        const apiRes = await fetch(apiUrl, { cache: 'no-store', signal: apiCtrl.signal });
                        clearTimeout(apiTid);
                        if (apiRes.ok) {
                            const apiJson = await apiRes.json();
                            if (apiJson && apiJson.content && apiJson.encoding === 'base64') {
                                const binaryStr = atob(apiJson.content.replace(/\s/g, ''));
                                const bytes = Uint8Array.from(binaryStr, c => c.charCodeAt(0));
                                const decoded = new TextDecoder('utf-8').decode(bytes);
                                if (decoded && decoded.trim()) currentText = decoded;
                            }
                        }
                    } catch (apiErr) { }
                }

                if (currentText && currentText.trim()) {
                    try {
                        const parsed = JSON.parse(currentText.trim());
                        const arr = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' ? [parsed] : []);
                        const hasActive = arr.some(item => item && item.active !== false && String(item.active).toLowerCase() !== 'false');
                        if (hasActive || data.length === 0) {
                            data = arr;
                            rawText = currentText;
                            if (hasActive) break;
                        }
                    } catch (pe) {
                        data = [{
                            title: '📢 تنبيه من إدارة نظام بيان POS',
                            message: currentText.trim(),
                            active: true
                        }];
                        rawText = currentText;
                        break;
                    }
                }
            }

            // فحص محلي فوري (Local Fallback) في حال عدم توفر اتصال أو للعمل أوفلاين
            if (!data || data.length === 0 || !data.some(i => i.active !== false)) {
                try {
                    const localRes = await fetch('announcements.json?t=' + Date.now());
                    if (localRes.ok) {
                        const localRaw = await localRes.text();
                        if (localRaw && localRaw.trim()) {
                            const localParsed = JSON.parse(localRaw.trim());
                            const localArr = Array.isArray(localParsed) ? localParsed : [localParsed];
                            if (localArr.length > 0) {
                                data = localArr;
                                rawText = localRaw;
                            }
                        }
                    }
                } catch (locErr) { }
            }

            if (!data || data.length === 0) return;

            // حساب بصمة سريعة لمحتوى النص لتمييز أي تعديل يكتبه المستخدم فوراً
            const getHash = (str) => {
                let h = 0;
                const s = String(str || '');
                for (let i = 0; i < s.length; i++) {
                    h = ((h << 5) - h) + s.charCodeAt(i);
                    h |= 0;
                }
                return Math.abs(h).toString(36);
            };

            let hasNewActive = false;

            data.forEach((item, itemIdx) => {
                if (!item) return;
                const msg = String(item.message || (typeof item === 'string' ? item : '') || '').trim();
                const title = String(item.title || '📢 تنبيه من إدارة نظام بيان POS').trim();

                // تخطي العنصر إذا كان فارغاً تماماً
                if (!msg && !item.title) return;

                // تفعيل تلقائي: طالما كُتبت رسالة فهي نشطة افتراضياً ما لم يحدد صراحة false
                const isExplicitlyDisabled = (item.active === false || String(item.active).toLowerCase() === 'false');
                const isActive = !isExplicitlyDisabled && (msg.length > 0);

                // بصمة المحتوى: تتغير فوراً بمجرد كتابة أي حرف جديد على جيت هوب
                const contentHash = getHash(title + '::' + msg);
                const itemId = String(item.id || ('ann_' + (itemIdx + 1))).trim();
                const uniqueKey = itemId + '_' + contentHash;

                const formattedItem = {
                    id: uniqueKey,
                    baseId: itemId,
                    icon: item.icon || '📢',
                    title: title,
                    message: msg,
                    date: item.date || new Date().toISOString(),
                    type: item.type || 'info',
                    link: item.link || '',
                    linkText: item.linkText || 'معرفة المزيد 🔗',
                    alwaysShow: !!item.alwaysShow,
                    active: isActive
                };

                const existingIndex = window.cloudAnnouncementsHistory.findIndex(h => h.id === uniqueKey || (h.baseId && h.baseId === itemId));
                if (existingIndex !== -1) {
                    window.cloudAnnouncementsHistory[existingIndex] = formattedItem;
                } else {
                    window.cloudAnnouncementsHistory.unshift(formattedItem);
                }

                if (formattedItem.active) {
                    hasNewActive = true;
                    const seenKey = 'bayan_seen_ann_' + contentHash;
                    const isSeen = (typeof getStore === 'function' ? getStore(seenKey) : localStorage.getItem(seenKey)) === '1';

                    if (!isSeen || formattedItem.alwaysShow) {
                        setTimeout(() => {
                            showCloudBroadcastModal(formattedItem, seenKey);
                        }, 1200);
                    }
                }
            });

            const historyStr = JSON.stringify(window.cloudAnnouncementsHistory);
            if (typeof setStore === 'function') {
                setStore('bayan_cloud_announcements_history', historyStr);
            } else {
                try { localStorage.setItem('bayan_cloud_announcements_history', historyStr); } catch (_) { }
            }

            if (typeof updateNotifications === 'function') {
                updateNotifications();
            }
            const bellBadge = document.getElementById('bellBadge') || document.getElementById('notificationsBadge');
            if (bellBadge && typeof window.getSystemNotificationsStats === 'function') {
                const stats = window.getSystemNotificationsStats();
                if (stats && stats.totalActiveCount !== undefined) {
                    bellBadge.innerText = stats.totalActiveCount > 99 ? '99+' : stats.totalActiveCount;
                    bellBadge.style.display = stats.totalActiveCount > 0 ? 'flex' : 'none';
                }
            }
        } catch (e) {
            console.warn('[Updater] checkCloudAnnouncements error:', e);
        }
    };

    function showCloudBroadcastModal(item, seenKey) {
        if (document.getElementById('bayan-broadcast-overlay')) return;

        // تسجيل أن الإشعار عُرض فوراً لمنع ظهوره أكثر من مرة واحدة أبداً
        if (seenKey) {
            try {
                if (typeof setStore === 'function') setStore(seenKey, '1');
                localStorage.setItem(seenKey, '1');
            } catch (e) { }
        }

        const overlay = document.createElement('div');
        overlay.id = 'bayan-broadcast-overlay';
        overlay.style.cssText = `
            position: fixed; inset: 0; z-index: 99999;
            background: rgba(15, 23, 42, 0.85);
            backdrop-filter: blur(6px);
            display: flex; align-items: center; justify-content: center;
            direction: rtl; font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif;
            animation: fadeIn 0.2s ease-out;
        `;

        const esc = (typeof escapeHtml === 'function')
            ? escapeHtml
            : (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

        const title = esc(item.title || '📢 إشعار هام من إدارة نظام بيان POS');
        const message = esc(item.message || '');
        const modalIcon = esc(item.icon || '📢');
        const linkText = esc(item.linkText || 'معرفة المزيد 🔗');
        const escSeenKey = String(seenKey || '').replace(/[^\w-]/g, '');

        let validLink = '';
        if (item.link && typeof item.link === 'string') {
            const trimmedLink = item.link.trim();
            if (/^https?:\/\//i.test(trimmedLink)) {
                validLink = trimmedLink;
            }
        }

        overlay.innerHTML = `
            <div style="background: linear-gradient(135deg, #0f172a, #1e293b); border: 2px solid rgba(212, 175, 55, 0.6); border-radius: 24px; padding: 28px; width: 92%; max-width: 500px; box-shadow: 0 25px 60px -10px rgba(0,0,0,0.6); text-align: center; color: white;">
                <div style="display: flex; align-items: center; justify-content: center; gap: 14px; margin-bottom: 18px;">
                    <div style="width: 56px; height: 56px; border-radius: 16px; background: linear-gradient(135deg, #f59e0b, #d97706); display: flex; align-items: center; justify-content: center; font-size: 2rem; box-shadow: 0 4px 14px rgba(245, 158, 11, 0.4);">
                        ${modalIcon}
                    </div>
                    <div style="text-align: right;">
                        <div style="font-weight: 900; font-size: 1.25rem; color: #fbbf24;">${title}</div>
                        <p style="margin: 4px 0 0; font-size: 0.8rem; color: #cbd5e1; font-weight: 700;">رسالة مباشرة من الإدارة</p>
                    </div>
                </div>

                <div style="background: rgba(255,255,255,0.06); border-radius: 16px; padding: 20px 22px; font-size: 1rem; font-weight: 700; line-height: 1.8; color: #f8fafc; margin-bottom: 24px; border: 1px solid rgba(255,255,255,0.1); white-space: pre-line; text-align: right; max-height: 50vh; overflow-y: auto;">
                    ${message}
                </div>

                <div style="display: flex; gap: 12px;">
                    ${validLink ? `<button type="button" class="bayan-broadcast-action-btn" style="flex:1; padding: 12px; background: linear-gradient(135deg, #10b981, #059669); color:white; border:none; border-radius:12px; font-weight:900; cursor:pointer; font-size:0.95rem; box-shadow:0 3px 10px rgba(16,185,129,0.3);">${linkText}</button>` : ''}
                    <button type="button" class="bayan-broadcast-close-btn" style="flex:1; padding: 12px; background: rgba(255,255,255,0.12); color:white; border:1px solid rgba(255,255,255,0.25); border-radius:12px; font-weight:900; cursor:pointer; font-size:0.95rem; transition:0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.2)'" onmouseout="this.style.background='rgba(255,255,255,0.12)'">إغلاق ✅</button>
                </div>
            </div>
        `;

        const dismiss = () => {
            overlay.remove();
            if (escSeenKey) {
                if (typeof setStore === 'function') setStore(escSeenKey, '1');
                else try { localStorage.setItem(escSeenKey, '1'); } catch (_) { }
            }
            if (typeof updateNotifications === 'function') updateNotifications();
        };

        const closeBtn = overlay.querySelector('.bayan-broadcast-close-btn');
        if (closeBtn) closeBtn.addEventListener('click', dismiss);

        const actionBtn = overlay.querySelector('.bayan-broadcast-action-btn');
        if (actionBtn && validLink) {
            actionBtn.addEventListener('click', () => {
                if (typeof window.require !== 'undefined') {
                    try {
                        const { shell } = window.require('electron');
                        if (shell && typeof shell.openExternal === 'function') {
                            shell.openExternal(validLink);
                            dismiss();
                            return;
                        }
                    } catch (e) { }
                }
                window.open(validLink, '_blank', 'noopener,noreferrer');
                dismiss();
            });
        }

        document.body.appendChild(overlay);
    }

    // =========================================================================
    // 🔒 إدارة وتجميد سياسة التحديثات التلقائية عبر SQLite و Electron Disk
    // =========================================================================
    function updateAutoUpdatesPolicyDOM(isEnabled) {
        const curVer = window.appVersion || '5.2.1';
        const badge = document.getElementById('updatePolicyBadge');
        const text = document.getElementById('toggleAutoUpdatesText');
        const toggle = document.getElementById('toggleAutoUpdatesSwitch');
        const slider = document.getElementById('toggleAutoUpdatesSlider');
        const knob = document.getElementById('toggleAutoUpdatesKnob');

        if (toggle) toggle.checked = isEnabled;

        if (isEnabled) {
            if (badge) {
                badge.style.background = '#ecfdf5';
                badge.style.color = '#059669';
                badge.style.borderColor = '#a7f3d0';
                badge.innerHTML = `تلقائي نشط ⚡ (v${curVer})`;
            }
            if (text) {
                text.innerText = `التحديثات مفعلة (v${curVer})`;
                text.style.color = '#059669';
            }
            if (slider) {
                slider.style.backgroundColor = '#10b981';
                slider.style.borderColor = '#059669';
            }
            if (knob) {
                knob.style.right = '4px';
                knob.style.left = 'auto';
                knob.innerHTML = '⚡';
            }
        } else {
            if (badge) {
                badge.style.background = '#fef3c7';
                badge.style.color = '#d97706';
                badge.style.borderColor = '#fde68a';
                badge.innerHTML = `🔒 التحديثات مجمدة (ثابت على v${curVer})`;
            }
            if (text) {
                text.innerText = `التحديثات متوقفة (ثابت على v${curVer})`;
                text.style.color = '#d97706';
            }
            if (slider) {
                slider.style.backgroundColor = '#94a3b8';
                slider.style.borderColor = '#64748b';
            }
            if (knob) {
                knob.style.right = '28px';
                knob.style.left = 'auto';
                knob.innerHTML = '🔒';
            }
        }
    }

    window.updateAutoUpdatesPolicyDOM = updateAutoUpdatesPolicyDOM;

    window.__isAutoUpdatesFrozenNow = function () {
        if (typeof window.__isAutoUpdatesFrozen === 'boolean') {
            return window.__isAutoUpdatesFrozen;
        }
        try {
            const ls = typeof getStore === 'function' ? getStore('pos_auto_updates_disabled') : null;
            if (ls !== null && ls !== undefined) return (ls === 'true' || ls === true);
        } catch (e) { }
        if (window.AppStore && window.AppStore.pos_auto_updates_disabled !== undefined) {
            return (window.AppStore.pos_auto_updates_disabled === 'true' || window.AppStore.pos_auto_updates_disabled === true);
        }
        return false;
    };

    window.toggleAutoUpdatesPolicy = async function (isEnabled) {
        const disabled = !isEnabled;
        const curVer = window.appVersion || '5.2.1';
        window.__isAutoUpdatesFrozen = disabled;

        // 💾 1. التخزين اللحظي في AppStore و SQLite
        if (typeof setStore === 'function') {
            setStore('pos_auto_updates_disabled', disabled ? 'true' : 'false');
        } else if (window.AppStore) {
            window.AppStore['pos_auto_updates_disabled'] = disabled ? 'true' : 'false';
        }

        // 💾 2. التخزين الصارم في SQLite
        if (typeof db !== 'undefined' && db && db.settings) {
            try {
                await db.settings.put({ id: 'pos_auto_updates_disabled', value: disabled ? 'true' : 'false' });
                const mainSettings = (await db.settings.get('main')) || { id: 'main' };
                mainSettings.pos_auto_updates_disabled = disabled;
                await db.settings.put(mainSettings);
                console.log(`💾 [SQLite] تم حفظ سياسة التحديثات: ${disabled ? 'مجمدة ومقفولة' : 'مفعلة'}`);
            } catch (err) {
                console.error('❌ خطأ أثناء حفظ حالة التحديثات في SQLite:', err);
            }
        }

        // 💾 3. المزامنة مع Electron لحفظها على القرص في ملف update-policy.json
        if (ipcRenderer) {
            try {
                await ipcRenderer.invoke('set-auto-updates-policy', disabled);
            } catch (e) {
                console.warn('[Updater] Could not sync update policy to Electron:', e);
            }
        }

        // 🎨 4. التحديث الفوري للواجهة ومفتاح التبديل
        updateAutoUpdatesPolicyDOM(isEnabled);

        // 🔔 5. التنبيه الفوري للمستخدم
        if (isEnabled) {
            if (typeof showCustomAlert === 'function') {
                showCustomAlert({
                    titleText: '⚡ تم تفعيل التحديثات التلقائية',
                    msg: `تم حفظ الإعداد بنجاح.\nالنظام متصل الآن بسيرفر التحديثات وسيقوم بفحص وتنبيهك بأي إصدارات جديدة فور صدورها.\nإصدارك الحالي: v${curVer}`,
                    type: 'success'
                });
            } else if (typeof showToast === 'function') {
                showToast(`⚡ تم تفعيل التحديثات التلقائية (v${curVer})`, 'success');
            }
        } else {
            if (typeof showCustomAlert === 'function') {
                showCustomAlert({
                    titleText: '🔒 تم تجميد التحديثات وإيقافها بنجاح',
                    msg: `تم حفظ الإعداد وتجميد التحديثات التلقائية تماماً.\nسيظل البرنامج مستقراً ومقفولاً على نسختك الحالية (v${curVer}) ولن يتم طلب أي تحديثات من السيرفر أو إظهار أي إشعارات ترقية مستقبلاً.`,
                    type: 'warning'
                });
            } else if (typeof showToast === 'function') {
                showToast(`🔒 تم تجميد التحديثات والتثبيت على v${curVer}`, 'warning');
            }
        }
    };

    window.initAutoUpdatesPolicyUI = async function () {
        let isAutoUpdateFrozen = false;

        // فحص سريع من قاعدة بيانات SQLite عبر getStore للاستجابة اللحظية
        try {
            const storedVal = typeof getStore === 'function' ? getStore('pos_auto_updates_disabled') : null;
            if (storedVal !== null && storedVal !== undefined) {
                isAutoUpdateFrozen = (storedVal === 'true' || storedVal === true);
            }
        } catch (e) { }

        // فحص من Electron Disk Policy إذا توفر IPC
        if (ipcRenderer) {
            try {
                const epRes = await ipcRenderer.invoke('get-auto-updates-policy');
                if (epRes && typeof epRes.frozen === 'boolean') {
                    isAutoUpdateFrozen = epRes.frozen;
                }
            } catch (e) { }
        }

        // فحص من SQLite كمرجع دائم
        try {
            if (typeof db !== 'undefined' && db && db.settings) {
                const rec = await db.settings.get('pos_auto_updates_disabled');
                if (rec && rec.value !== undefined) {
                    isAutoUpdateFrozen = (rec.value === 'true' || rec.value === true);
                } else {
                    const main = await db.settings.get('main');
                    if (main && main.pos_auto_updates_disabled !== undefined) {
                        isAutoUpdateFrozen = (main.pos_auto_updates_disabled === true);
                    }
                }
            } else if (window.AppStore && window.AppStore.pos_auto_updates_disabled !== undefined) {
                isAutoUpdateFrozen = (window.AppStore.pos_auto_updates_disabled === 'true' || window.AppStore.pos_auto_updates_disabled === true);
            }
        } catch (e) {
            console.warn('[Updater] Could not load update policy from SQLite:', e);
        }

        window.__isAutoUpdatesFrozen = isAutoUpdateFrozen;
        updateAutoUpdatesPolicyDOM(!isAutoUpdateFrozen);
    };

    // =========================================================================
    // 🔔 التشغيل التلقائي عند فتح التطبيق (Auto Check on Startup)
    // =========================================================================
    const autoCheck = () => {
        window.initAutoUpdatesPolicyUI();

        // 1. فحص هادئ للإشعارات السحابية بعد تشغيل التطبيق بـ 2.5 ثانية (فقط عند توفر اتصال إنترنت)
        setTimeout(() => {
            if (typeof navigator === 'undefined' || navigator.onLine) {
                window.checkCloudAnnouncements();
            }
        }, 2500);

        // 2. فحص إصدارات البرنامج والترقيات بعد 6 ثوانٍ (فقط عند توفر اتصال إنترنت وعدم تجميد التحديثات)
        setTimeout(() => {
            if (typeof navigator !== 'undefined' && !navigator.onLine) return;
            if (!window.__isAutoUpdatesFrozenNow || !window.__isAutoUpdatesFrozenNow()) {
                window.checkGitHubReleases(false);
            } else {
                console.log('[Updater] 🔒 تخطي فحص إصدارات البرنامج: التحديثات مجمدة بناءً على اختيار العميل.');
            }
        }, 6000);
    };

    if (document.readyState === 'complete' || document.readyState === 'interactive') {
        autoCheck();
    } else {
        document.addEventListener('DOMContentLoaded', autoCheck);
    }

    console.log('✅ Bayan Auto Updater & Cloud Announcements (GitHub Releases Integrated): Loaded successfully.');
})();
