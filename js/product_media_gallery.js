/**
 * =========================================================================
 * 🎨 وحدة إدارة الصور المتعددة وربطها بألوان الموديل في كارت الصنف
 * =========================================================================
 * - اختيار صور متعددة للموديل (حتى 12 صورة)
 * - ربط كل صورة بلون من الألوان المسجلة في تبويب «المقاسات والألوان»
 * - تعيين أي صورة كصورة رئيسية أو حذفها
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
            const ignore = new Set(['', '-', 'قياسي', 'الكل', 'بدون لون', 'موحد']);
            const pushColor = (val) => {
                const c = String(val || '').trim();
                if (!ignore.has(c)) colorsSet.add(c);
            };

            // 1. من حقول الألوان الفعلية داخل جدول التشكيلات (.var-color-input و dataset.origColor)
            const rows = document.getElementById('productVariantsTableBody')?.rows || [];
            for (let i = 0; i < rows.length; i++) {
                const row = rows[i];
                const colorInp = row.querySelector('.var-color-input');
                pushColor(colorInp ? colorInp.value : '');
                if (row.dataset) {
                    pushColor(row.dataset.origColor);
                    pushColor(row.dataset.color);
                }
            }

            // 2. من مصفوفة التشكيلات المحملة في المودال (window.initialModalVariants)
            if (Array.isArray(window.initialModalVariants)) {
                for (let i = 0; i < window.initialModalVariants.length; i++) {
                    const v = window.initialModalVariants[i];
                    if (v) pushColor(v.color);
                }
            }

            // 3. من الشبكة الذكية للمقاسات والألوان (إن وُجدت عناصر data-color)
            const matrixCells = document.querySelectorAll('#smartMatrixWrapper [data-color]');
            for (let i = 0; i < matrixCells.length; i++) {
                pushColor(matrixCells[i].getAttribute('data-color'));
            }

            // 4. من مدخلات الألوان النصية في تبويب «المقاسات والألوان»
            ['variantColorsInput', 'colorOnlyInput'].forEach((id) => {
                const val = document.getElementById(id)?.value || '';
                val.split(/[,،\n]+/).forEach(pushColor);
            });

            // 5. أي ألوان مربوطة مسبقاً بصور هذا الموديل
            Object.keys(this.colorImages || {}).forEach((c) => {
                if (this.colorImages[c]) pushColor(c);
            });

            return Array.from(colorsSet);
        },

        _getLinkedColorForImage(imgSrc) {
            if (!imgSrc) return '';
            const entries = Object.entries(this.colorImages || {});
            for (let i = 0; i < entries.length; i++) {
                if (entries[i][1] === imgSrc) return entries[i][0];
            }
            return '';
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
                    <span>📸 صور الموديل مرتبطة بالمقاسات والألوان</span>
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
                    <div style="display:flex; flex-direction:column; gap:14px;">
                        <div style="background:linear-gradient(135deg,#ecfdf5,#f0f9ff); border:1.5px solid #bae6fd; border-radius:12px; padding:10px 14px; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
                            <div style="font-size:0.84rem; font-weight:800; color:#0f172a;">
                                📁 <b>حفظ تلقائي في فولدر الصور:</b> جميع الصور تُحفظ على الهارد ديسك بدون ما تكبّر قاعدة البيانات.
                            </div>
                            <span id="productMediaSummaryPill" style="font-size:0.78rem; font-weight:900; background:#fff; color:#0369a1; border:1px solid #bae6fd; border-radius:999px; padding:4px 10px;">0 صورة</span>
                        </div>

                        <div style="background:#ffffff; border:1.5px solid #e2e8f0; border-radius:14px; padding:14px;">
                            <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:14px;">
                                <div>
                                    <h4 style="margin:0; font-size:1rem; font-weight:900; color:#0f172a;">📸 صور الموديل الإضافية وربطها بالألوان</h4>
                                    <div style="font-size:0.79rem; color:#64748b; font-weight:700; margin-top:3px;">
                                        اختر صوراً متعددة للموديل (حتى ${MAX_GALLERY_IMAGES} صورة)، واربط كل صورة باللون المسجّل لها من تبويب «المقاسات والألوان» أو عيّنها كصورة رئيسية.
                                    </div>
                                </div>
                                <div>
                                    <input type="file" id="productGalleryMultiInput" accept="image/*" multiple style="display:none;" onchange="window.BayanProductMedia.handleGalleryFiles(event)">
                                    <button type="button" onclick="document.getElementById('productGalleryMultiInput').click()" style="background:linear-gradient(135deg,#059669,#047857); color:#fff; border:none; padding:9px 16px; border-radius:10px; font-weight:900; font-size:0.85rem; cursor:pointer; font-family:'Cairo',sans-serif; box-shadow:0 3px 10px rgba(5,150,105,0.25);">📷 اختيار صور متعددة</button>
                                </div>
                            </div>

                            <div id="productGalleryImagesGrid" style="display:grid; grid-template-columns:repeat(auto-fill, minmax(165px, 1fr)); gap:12px;"></div>
                        </div>
                    </div>
                `;
                tabContent.appendChild(pane);
            }

            // 3. زر اختصار سريع على مربع الصورة الرئيسية في الهيدر
            const headerImg = document.getElementById('productImagePreview');
            if (headerImg && !document.getElementById('openMediaGalleryQuickBtn')) {
                const quickBtn = document.createElement('button');
                quickBtn.type = 'button';
                quickBtn.id = 'openMediaGalleryQuickBtn';
                quickBtn.title = 'إضافة صور متعددة وربطها بالألوان';
                quickBtn.style.cssText = 'position:absolute; bottom:4px; left:4px; right:4px; background:rgba(15,23,42,0.82); color:#fff; border:none; border-radius:8px; padding:3px 6px; font-size:0.68rem; font-weight:900; cursor:pointer; font-family:Cairo,sans-serif; z-index:9;';
                quickBtn.textContent = '📸 + صور إضافية';
                quickBtn.onclick = (ev) => {
                    ev.stopPropagation();
                    const btn = document.getElementById('tab-btn-media');
                    if (btn) btn.click();
                };
                headerImg.appendChild(quickBtn);
            }

            // ربط switchBayanTab لإظهار/إخفاء #tab-media وتحديث الألوان المتاحة عند فتحه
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
            const galCount = (this.galleryImages || []).filter(Boolean).length;
            const linkedCount = Object.keys(this.colorImages || {}).filter((k) => Boolean(this.colorImages[k])).length;

            const badge = document.getElementById('productMediaTabBadge');
            if (badge) {
                badge.textContent = String(galCount);
                badge.style.display = galCount > 0 ? 'inline-block' : 'none';
            }
            const pill = document.getElementById('productMediaSummaryPill');
            if (pill) {
                pill.textContent = linkedCount > 0
                    ? `${galCount} صورة (${linkedCount} مربوطة بألوان)`
                    : `${galCount} صورة`;
            }
            const quickBtn = document.getElementById('openMediaGalleryQuickBtn');
            if (quickBtn) {
                quickBtn.textContent = galCount > 0 ? `📸 صور الموديل (${galCount})` : '📸 + صور إضافية';
            }
        },

        render() {
            this.ensureUI();
            this._updateBadges();

            const galGrid = document.getElementById('productGalleryImagesGrid');
            if (!galGrid) return;

            if (!this.galleryImages.length) {
                galGrid.innerHTML = `
                    <div style="grid-column:1/-1; text-align:center; padding:26px 16px; background:#f8fafc; border:1.5px dashed #cbd5e1; border-radius:12px; color:#64748b; font-weight:700; font-size:0.86rem;">
                        لا توجد صور إضافية بعد. اضغط <b>«📷 اختيار صور متعددة»</b> لإضافة صور الموديل وربط كل صورة بلونها من تبويب المقاسات والألوان.
                    </div>`;
                return;
            }

            const activeColors = this._collectActiveColors();

            galGrid.innerHTML = this.galleryImages.map((rawImg, idx) => {
                const dispSrc = this._resolveDisplaySrc(rawImg);
                const linkedColor = this._getLinkedColorForImage(rawImg);
                const colorOptionsHtml = activeColors.map((c) => {
                    const sel = (c === linkedColor) ? 'selected' : '';
                    return `<option value="${this._esc(c)}" ${sel}>🎨 ${this._esc(c)}</option>`;
                }).join('');

                return `
                    <div style="background:#f8fafc; border:1.5px solid ${linkedColor ? '#86efac' : '#e2e8f0'}; border-radius:12px; padding:9px; display:flex; flex-direction:column; gap:8px;">
                        <div style="width:100%; height:125px; border-radius:9px; overflow:hidden; background:#fff; border:1px solid #e2e8f0; position:relative;">
                            <img src="${this._esc(dispSrc)}" alt="صورة ${idx + 1}" style="width:100%; height:100%; object-fit:cover;">
                        </div>

                        <select onchange="window.BayanProductMedia.setImageColor(${idx}, this.value)" style="width:100%; padding:5px 7px; border-radius:8px; border:1.5px solid ${linkedColor ? '#22c55e' : '#cbd5e1'}; background:#fff; font-family:'Cairo',sans-serif; font-size:0.76rem; font-weight:800; color:#0f172a; cursor:pointer;">
                            <option value="">-- بدون ربط بلون --</option>
                            ${colorOptionsHtml}
                        </select>

                        <div style="display:flex; gap:5px;">
                            <button type="button" onclick="window.BayanProductMedia.promoteToMain(${idx})" title="تعيين كصورة رئيسية" style="flex:1; background:#eff6ff; color:#0284c7; border:1px solid #bae6fd; padding:5px 6px; border-radius:7px; font-size:0.73rem; font-weight:800; cursor:pointer; font-family:'Cairo',sans-serif;">⭐ رئيسية</button>
                            <button type="button" onclick="window.BayanProductMedia.removeGalleryImage(${idx})" title="حذف الصورة" style="background:#fee2e2; color:#dc2626; border:1px solid #fecaca; padding:5px 9px; border-radius:7px; font-size:0.73rem; font-weight:800; cursor:pointer;">✕ حذف</button>
                        </div>
                    </div>`;
            }).join('');
        },

        setImageColor(idx, colorName) {
            const imgSrc = this.galleryImages[idx];
            if (!imgSrc) return;
            // إزالة أي ربط سابق لهذه الصورة أو لهذا اللون
            Object.keys(this.colorImages).forEach((k) => {
                if (this.colorImages[k] === imgSrc || k === colorName) {
                    delete this.colorImages[k];
                }
            });
            if (colorName && colorName.trim()) {
                this.colorImages[colorName.trim()] = imgSrc;
            }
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
                showToast(`⚠️ الحد الأقصى لصور الموديل هو ${MAX_GALLERY_IMAGES} صورة.`, 'warning');
            }
            if (event && event.target) event.target.value = '';
            this.render();
        },

        removeGalleryImage(idx) {
            if (idx >= 0 && idx < this.galleryImages.length) {
                const removedSrc = this.galleryImages[idx];
                this.galleryImages.splice(idx, 1);
                Object.keys(this.colorImages).forEach((k) => {
                    if (this.colorImages[k] === removedSrc) delete this.colorImages[k];
                });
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
            const gal = Array.isArray(p && p.images) ? p.images.filter((x) => typeof x === 'string' && x.trim()) : [];
            this.galleryImages = [...gal];
            this.colorImages = {};
            if (p && p.colorImages && typeof p.colorImages === 'object') {
                Object.keys(p.colorImages).forEach((k) => {
                    const v = p.colorImages[k];
                    if (v) {
                        this.colorImages[k] = v;
                        if (!this.galleryImages.includes(v)) this.galleryImages.push(v);
                    }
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
