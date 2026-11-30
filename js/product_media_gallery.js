/**
 * =========================================================================
 * 🎨 وحدة إدارة صور الألوان والمعرض الإضافي للموديل في كارت الصنف
 * =========================================================================
 * - تدعم صورة مستقلة لكل لون داخل الموديل (colorImages)
 * - تدعم معرض صور متعدد للموديل (images)
 * - تُحفظ تلقائياً على القرص عبر BayanSQLite (_offloadAllProductMedia -> local_img:)
 * =========================================================================
 */
(function (window) {
    'use strict';

    const MAX_GALLERY_IMAGES = 12;

    const BayanProductMedia = {
        galleryImages: [],
        colorImages: {},
        _injected: false,

        _esc(str) {
            return String(str == null ? '' : str)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');
        },

        _resolveDisplaySrc(src) {
            if (!src || typeof src !== 'string') return '';
            const trimmed = src.trim();
            if (!trimmed) return '';
            if (trimmed.startsWith('local_img:') && window.BayanSQLite && typeof window.BayanSQLite._resolveProductImage === 'function') {
                return window.BayanSQLite._resolveProductImage(trimmed) || trimmed;
            }
            return trimmed;
        },

        _collectActiveColors() {
            const colorsSet = new Set();
            const ignore = new Set(['', '-', 'قياسي', 'الكل', 'بدون لون']);

            // 1. من جدول التشكيلات الحالي في كارت الصنف
            const rows = document.getElementById('productVariantsTableBody')?.rows || [];
            for (let i = 0; i < rows.length; i++) {
                const c = String(rows[i].dataset?.color || rows[i].cells?.[1]?.textContent || '').trim();
                if (!ignore.has(c)) colorsSet.add(c);
            }

            // 2. من مدخلات الألوان النصية (إن وُجدت قبل التوليد)
            ['variantColorsInput', 'colorOnlyInput'].forEach((id) => {
                const val = document.getElementById(id)?.value || '';
                val.split(/[,،\n]+/).forEach((part) => {
                    const c = part.trim();
                    if (!ignore.has(c)) colorsSet.add(c);
                });
            });

            // 3. أي ألوان لها صور محفوظة مسبقاً
            Object.keys(this.colorImages || {}).forEach((c) => {
                const clean = String(c || '').trim();
                if (!ignore.has(clean) && this.colorImages[c]) colorsSet.add(clean);
            });

            return Array.from(colorsSet);
        },

        _compressFileToDataUrl(file) {
            return new Promise((resolve) => {
                if (!file) return resolve('');
                const reader = new FileReader();
                reader.onload = (e) => {
                    const raw = e && e.target ? e.target.result : '';
                    if (!raw) return resolve('');
                    const img = new Image();
                    img.onload = () => {
                        try {
                            const MAX_DIM = 1000;
                            let w = img.naturalWidth || img.width || 800;
                            let h = img.naturalHeight || img.height || 800;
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
                            let out = canvas.toDataURL('image/webp', 0.84);
                            if (!out || !out.startsWith('data:image/webp')) {
                                out = canvas.toDataURL('image/jpeg', 0.84);
                            }
                            resolve(out || raw);
                        } catch (_) {
                            resolve(raw);
                        }
                    };
                    img.onerror = () => resolve(raw);
                    img.src = raw;
                };
                reader.onerror = () => resolve('');
                reader.readAsDataURL(file);
            });
        },

        ensureUI() {
            if (this._injected) return;
            const tabBtnVariants = document.getElementById('tab-btn-variants');
            const tabContent = document.getElementById('bayanTabContent');
            if (!tabBtnVariants || !tabContent) return;

            this._injected = true;

            // 1. حقن زر التبويب الجديد في شريط تبويبات كارت الصنف
            if (!document.getElementById('tab-btn-media')) {
                const tabBtn = document.createElement('div');
                tabBtn.className = 'bayan-tab';
                tabBtn.id = 'tab-btn-media';
                tabBtn.onclick = () => {
                    if (typeof window.switchBayanTab === 'function') {
                        window.switchBayanTab('media', tabBtn);
                    }
                    this.render();
                };
                tabBtn.innerHTML = `
                    <span>🎨 صور الألوان والمعرض</span>
                    <span id="productMediaTabBadge" style="margin-right:6px; font-size:0.72rem; padding:2px 7px; border-radius:8px; font-weight:900; background:#e0f2fe; color:#0369a1; display:none;">0</span>
                `;
                tabBtnVariants.insertAdjacentElement('afterend', tabBtn);
            }

            // 2. حقن محتوى التبويب داخل #bayanTabContent
            if (!document.getElementById('tab-media')) {
                const pane = document.createElement('div');
                pane.id = 'tab-media';
                pane.className = 'hidden';
                pane.innerHTML = `
                    <div style="display:flex; flex-direction:column; gap:16px;">
                        <div style="background:linear-gradient(135deg,#ecfdf5,#f0f9ff); border:1.5px solid #bae6fd; border-radius:12px; padding:10px 14px; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
                            <div style="font-size:0.84rem; font-weight:800; color:#0f172a;">
                                📁 <b>حفظ ذكي على الهارد ديسك:</b> كل صور الألوان والمعرض تُحفظ في فولدر الصور المحلي تلقائياً بدون ما تكبّر قاعدة البيانات.
                            </div>
                            <span id="productMediaSummaryPill" style="font-size:0.78rem; font-weight:900; background:#fff; color:#0369a1; border:1px solid #bae6fd; border-radius:999px; padding:4px 10px;">0 صورة</span>
                        </div>

                        <!-- القسم 1: صور الألوان -->
                        <div style="background:#ffffff; border:1.5px solid #e2e8f0; border-radius:14px; padding:14px;">
                            <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:12px;">
                                <div>
                                    <h4 style="margin:0; font-size:0.98rem; font-weight:900; color:#0f172a;">🎨 صور الألوان داخل الموديل</h4>
                                    <div style="font-size:0.78rem; color:#64748b; font-weight:700; margin-top:2px;">ارفع صورة مخصصة لكل لون في الموديل (تُرفع أيضاً للمتجر الإلكتروني تلقائياً).</div>
                                </div>
                                <div style="display:flex; align-items:center; gap:6px;">
                                    <input type="text" id="customColorPhotoNameInput" placeholder="أضف اسماً للون..." style="padding:6px 10px; border:1.5px solid #cbd5e1; border-radius:9px; font-family:'Cairo',sans-serif; font-weight:700; font-size:0.8rem; width:140px;">
                                    <button type="button" onclick="window.BayanProductMedia.addCustomColorSlot()" style="background:#0284c7; color:#fff; border:none; padding:7px 12px; border-radius:9px; font-weight:800; font-size:0.8rem; cursor:pointer; font-family:'Cairo',sans-serif;">➕ إضافة لون</button>
                                </div>
                            </div>
                            <div id="productColorImagesGrid" style="display:grid; grid-template-columns:repeat(auto-fill, minmax(150px, 1fr)); gap:12px;"></div>
                        </div>

                        <!-- القسم 2: معرض الصور الإضافي للموديل -->
                        <div style="background:#ffffff; border:1.5px solid #e2e8f0; border-radius:14px; padding:14px;">
                            <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:12px;">
                                <div>
                                    <h4 style="margin:0; font-size:0.98rem; font-weight:900; color:#0f172a;">📸 صور إضافية للموديل (المعرض)</h4>
                                    <div style="font-size:0.78rem; color:#64748b; font-weight:700; margin-top:2px;">أضف حتى ${MAX_GALLERY_IMAGES} صورة من زوايا مختلفة للموديل بجانب الصورة الرئيسية.</div>
                                </div>
                                <div>
                                    <input type="file" id="productGalleryMultiInput" accept="image/*" multiple style="display:none;" onchange="window.BayanProductMedia.handleGalleryFiles(event)">
                                    <button type="button" onclick="document.getElementById('productGalleryMultiInput').click()" style="background:linear-gradient(135deg,#059669,#047857); color:#fff; border:none; padding:8px 14px; border-radius:10px; font-weight:800; font-size:0.82rem; cursor:pointer; font-family:'Cairo',sans-serif; box-shadow:0 3px 8px rgba(5,150,105,0.22);">📷 اختيار صور متعددة</button>
                                </div>
                            </div>
                            <div id="productGalleryImagesGrid" style="display:grid; grid-template-columns:repeat(auto-fill, minmax(130px, 1fr)); gap:10px;"></div>
                        </div>
                    </div>
                `;
                tabContent.appendChild(pane);
            }

            // 3. زر اختصار سريع بجانب مربع الصورة الرئيسية في الهيدر
            const headerImg = document.getElementById('productImagePreview');
            if (headerImg && !document.getElementById('openMediaGalleryQuickBtn')) {
                const quickBtn = document.createElement('button');
                quickBtn.type = 'button';
                quickBtn.id = 'openMediaGalleryQuickBtn';
                quickBtn.title = 'إضافة صور لكل لون ومعرض صور الموديل';
                quickBtn.style.cssText = 'position:absolute; bottom:4px; left:4px; right:4px; background:rgba(15,23,42,0.82); color:#fff; border:none; border-radius:8px; padding:3px 6px; font-size:0.68rem; font-weight:900; cursor:pointer; font-family:Cairo,sans-serif; z-index:9;';
                quickBtn.textContent = '🎨 صور الألوان (+0)';
                quickBtn.onclick = (ev) => {
                    ev.stopPropagation();
                    const btn = document.getElementById('tab-btn-media');
                    if (btn) btn.click();
                };
                headerImg.appendChild(quickBtn);
            }

            // دعم دالة switchBayanTab لإخفاء #tab-media عند التبديل لتبويب آخر وإظهاره عند اختياره
            if (typeof window.switchBayanTab === 'function' && !window.switchBayanTab._bayanMediaPatched) {
                const origSwitch = window.switchBayanTab;
                window.switchBayanTab = function (tabName, el) {
                    const mediaPane = document.getElementById('tab-media');
                    if (tabName === 'media') {
                        document.querySelectorAll('#bayanTabContent > div').forEach((d) => d.classList.add('hidden'));
                        document.querySelectorAll('.bayan-tab').forEach((t) => t.classList.remove('active'));
                        if (mediaPane) mediaPane.classList.remove('hidden');
                        if (el) el.classList.add('active');
                        BayanProductMedia.render();
                        return;
                    }
                    if (mediaPane) mediaPane.classList.add('hidden');
                    return origSwitch.apply(this, arguments);
                };
                window.switchBayanTab._bayanMediaPatched = true;
            }
        },

        _updateBadges() {
            const colorCount = Object.keys(this.colorImages || {}).filter((k) => Boolean(this.colorImages[k])).length;
            const galCount = (this.galleryImages || []).filter(Boolean).length;
            const total = colorCount + galCount;

            const badge = document.getElementById('productMediaTabBadge');
            if (badge) {
                badge.textContent = String(total);
                badge.style.display = total > 0 ? 'inline-block' : 'none';
            }
            const pill = document.getElementById('productMediaSummaryPill');
            if (pill) {
                pill.textContent = `${colorCount} صورة لون + ${galCount} صورة معرض`;
            }
            const quickBtn = document.getElementById('openMediaGalleryQuickBtn');
            if (quickBtn) {
                quickBtn.textContent = total > 0 ? `🎨 صور الألوان (${total})` : '🎨 + صور الألوان';
            }
        },

        render() {
            this.ensureUI();
            this._updateBadges();

            // 1. رسم كروت الألوان
            const colorsGrid = document.getElementById('productColorImagesGrid');
            if (colorsGrid) {
                const colors = this._collectActiveColors();
                if (colors.length === 0) {
                    colorsGrid.innerHTML = `
                        <div style="grid-column:1/-1; text-align:center; padding:18px; background:#f8fafc; border:1.5px dashed #cbd5e1; border-radius:12px; color:#64748b; font-weight:700; font-size:0.84rem;">
                            لا توجد ألوان مضافة في الموديل بعد. أضف ألواناً من تبويب <b>«المقاسات والألوان»</b> أو اكتب اسم اللون بالأعلى واضغط <b>«➕ إضافة لون»</b>.
                        </div>`;
                } else {
                    colorsGrid.innerHTML = colors.map((col, idx) => {
                        const rawImg = this.colorImages[col] || '';
                        const dispSrc = this._resolveDisplaySrc(rawImg);
                        const escCol = this._esc(col);
                        const inputId = `colorImgInput_${idx}`;
                        return `
                            <div style="background:#f8fafc; border:1.5px solid ${dispSrc ? '#86efac' : '#e2e8f0'}; border-radius:12px; padding:10px; display:flex; flex-direction:column; align-items:center; gap:8px;">
                                <div style="font-size:0.84rem; font-weight:900; color:#0f172a; text-align:center; width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">🎨 ${escCol}</div>
                                <div onclick="document.getElementById('${inputId}').click()" style="width:100%; height:110px; border-radius:10px; border:1.5px dashed #cbd5e1; background:#ffffff; display:flex; align-items:center; justify-content:center; cursor:pointer; overflow:hidden; position:relative;">
                                    ${dispSrc
                                        ? `<img src="${this._esc(dispSrc)}" alt="${escCol}" style="width:100%; height:100%; object-fit:cover;">`
                                        : `<span style="font-size:1.8rem;">📷</span>`}
                                </div>
                                <input type="file" id="${inputId}" accept="image/*" style="display:none;" onchange="window.BayanProductMedia.handleColorFile('${escCol}', event)">
                                <div style="display:flex; gap:6px; width:100%;">
                                    <button type="button" onclick="document.getElementById('${inputId}').click()" style="flex:1; background:#0284c7; color:#fff; border:none; padding:5px 8px; border-radius:8px; font-size:0.74rem; font-weight:800; cursor:pointer; font-family:'Cairo',sans-serif;">${dispSrc ? 'تغيير' : 'رفع صورة'}</button>
                                    ${dispSrc ? `<button type="button" onclick="window.BayanProductMedia.removeColorImage('${escCol}')" style="background:#fee2e2; color:#dc2626; border:1px solid #fecaca; padding:5px 8px; border-radius:8px; font-size:0.74rem; font-weight:800; cursor:pointer;">✕</button>` : ''}
                                </div>
                            </div>`;
                    }).join('');
                }
            }

            // 2. رسم صور المعرض الإضافية
            const galGrid = document.getElementById('productGalleryImagesGrid');
            if (galGrid) {
                if (!this.galleryImages.length) {
                    galGrid.innerHTML = `
                        <div style="grid-column:1/-1; text-align:center; padding:18px; background:#f8fafc; border:1.5px dashed #cbd5e1; border-radius:12px; color:#64748b; font-weight:700; font-size:0.84rem;">
                            لا توجد صور إضافية في المعرض بعد. اضغط <b>«📷 اختيار صور متعددة»</b> لإضافة صور إضافية للموديل.
                        </div>`;
                } else {
                    galGrid.innerHTML = this.galleryImages.map((rawImg, idx) => {
                        const dispSrc = this._resolveDisplaySrc(rawImg);
                        return `
                            <div style="background:#f8fafc; border:1.5px solid #e2e8f0; border-radius:12px; padding:8px; display:flex; flex-direction:column; gap:6px;">
                                <div style="width:100%; height:105px; border-radius:9px; overflow:hidden; background:#fff; border:1px solid #e2e8f0;">
                                    <img src="${this._esc(dispSrc)}" alt="صورة ${idx + 1}" style="width:100%; height:100%; object-fit:cover;">
                                </div>
                                <div style="display:flex; gap:5px;">
                                    <button type="button" onclick="window.BayanProductMedia.promoteToMain(${idx})" title="تعيين كصورة رئيسية" style="flex:1; background:#eff6ff; color:#0284c7; border:1px solid #bae6fd; padding:4px 6px; border-radius:7px; font-size:0.72rem; font-weight:800; cursor:pointer; font-family:'Cairo',sans-serif;">⭐ رئيسية</button>
                                    <button type="button" onclick="window.BayanProductMedia.removeGalleryImage(${idx})" title="حذف الصورة" style="background:#fee2e2; color:#dc2626; border:1px solid #fecaca; padding:4px 8px; border-radius:7px; font-size:0.72rem; font-weight:800; cursor:pointer;">✕</button>
                                </div>
                            </div>`;
                    }).join('');
                }
            }
        },

        addCustomColorSlot() {
            const inp = document.getElementById('customColorPhotoNameInput');
            const name = (inp ? inp.value : '').trim();
            if (!name) return;
            if (!this.colorImages[name]) {
                this.colorImages[name] = '';
            }
            if (inp) inp.value = '';
            this.render();
            // فتح اختيار الصورة مباشرة للون الجديد
            const colors = this._collectActiveColors();
            const idx = colors.indexOf(name);
            if (idx > -1) {
                setTimeout(() => document.getElementById(`colorImgInput_${idx}`)?.click(), 50);
            }
        },

        async handleColorFile(colorName, event) {
            const file = event && event.target && event.target.files ? event.target.files[0] : null;
            if (!file || !colorName) return;
            const dataUrl = await this._compressFileToDataUrl(file);
            if (dataUrl) {
                this.colorImages[colorName] = dataUrl;
                this.render();
            }
            if (event && event.target) event.target.value = '';
        },

        removeColorImage(colorName) {
            if (!colorName) return;
            delete this.colorImages[colorName];
            this.render();
        },

        async handleGalleryFiles(event) {
            const files = event && event.target && event.target.files ? Array.from(event.target.files) : [];
            if (!files.length) return;
            const room = Math.max(0, MAX_GALLERY_IMAGES - this.galleryImages.length);
            const slice = files.slice(0, room);
            for (let i = 0; i < slice.length; i++) {
                const dataUrl = await this._compressFileToDataUrl(slice[i]);
                if (dataUrl) this.galleryImages.push(dataUrl);
            }
            if (files.length > room && typeof showToast === 'function') {
                showToast(`⚠️ الحد الأقصى لصور المعرض هو ${MAX_GALLERY_IMAGES} صورة.`, 'warning');
            }
            if (event && event.target) event.target.value = '';
            this.render();
        },

        removeGalleryImage(idx) {
            if (idx >= 0 && idx < this.galleryImages.length) {
                this.galleryImages.splice(idx, 1);
                this.render();
            }
        },

        promoteToMain(idx) {
            const imgSrc = this.galleryImages[idx];
            if (!imgSrc) return;
            const disp = this._resolveDisplaySrc(imgSrc);
            const preview = document.getElementById('productImagePreview');
            const removeBtn = document.getElementById('removeProductImageBtn');
            window.currentProductImageData = imgSrc;
            window.productImageRemoved = false;
            if (typeof currentProductImageData !== 'undefined') currentProductImageData = imgSrc;
            if (preview) {
                preview.dataset.image = imgSrc;
                preview.dataset.removed = 'false';
                preview.style.backgroundImage = `url(${disp})`;
                Array.from(preview.childNodes).forEach((node) => {
                    if (node.nodeType === Node.TEXT_NODE) node.textContent = '';
                });
            }
            if (removeBtn) {
                removeBtn.classList.remove('hidden');
                removeBtn.style.display = 'flex';
            }
            if (typeof showToast === 'function') showToast('⭐ تم تعيين الصورة كصورة رئيسية للموديل!', 'success');
        },

        loadFromProduct(p) {
            this.ensureUI();
            this.galleryImages = Array.isArray(p && p.images) ? p.images.filter((x) => typeof x === 'string' && x.trim()) : [];
            this.colorImages = {};
            if (p && p.colorImages && typeof p.colorImages === 'object') {
                Object.keys(p.colorImages).forEach((k) => {
                    if (p.colorImages[k]) this.colorImages[k] = p.colorImages[k];
                });
            }
            this.render();
        },

        reset() {
            this.ensureUI();
            this.galleryImages = [];
            this.colorImages = {};
            this.render();
        },

        getGalleryImages() {
            return (this.galleryImages || []).filter((x) => typeof x === 'string' && x.trim());
        },

        getColorImages() {
            const out = {};
            Object.keys(this.colorImages || {}).forEach((k) => {
                if (this.colorImages[k]) out[k] = this.colorImages[k];
            });
            return out;
        }
    };

    window.BayanProductMedia = BayanProductMedia;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => BayanProductMedia.ensureUI());
    } else {
        setTimeout(() => BayanProductMedia.ensureUI(), 300);
    }
})(window);
