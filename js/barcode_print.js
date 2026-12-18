/**
 * ============================================================
 *  مركز طباعة الباركود المخصص لقطاع الملابس والأحذية والأصناف العامة
 *  Bayan POS - Barcode & Fashion Label Printing Engine
 *  Version: 5.2.1
 * ============================================================
 */

(function (window) {
    'use strict';

    // قائمة الأصناف المجهزة للطباعة (Print Queue)
    let bpQueue = [];

    // الإعدادات الافتراضية الموحدة للملصق والميزان (متطابقة مع inv_variants.js لمنع أي تصادم)
    const DEFAULT_BP_SETTINGS = {
        width: 50,
        height: 25,
        offsetX: 0,
        barcodeHeight: 20,
        barcodeWidth: 1.3,
        showShopName: true,
        shopName: '',
        showItemName: true,
        showPrice: true,
        showCode: true,
        showVariant: true,
        showBarcodeText: true,
        fontSize: 8.5,
        scaleEnabled: true,
        scalePrefix: '2',
        scaleType: 'weight',
        scalePluLength: 6,
        scaleValueLength: 5
    };

    let bpCurrentSettings = Object.assign({}, DEFAULT_BP_SETTINGS);

    // متغير الصنف النشط حالياً لاختيار المقاسات والألوان في النافذة المنبثقة
    let bpActiveModalProduct = null;

    /**
     * جلب اسم المحل / المتجر الخاص بالتاجر من إعدادات النظام الرئيسية
     */
    function getMerchantStoreName() {
        let storeName = '';

        // 1. من كائن pos_settings المخزن محلياً (المصدر الأساسي والدائم لإعدادات المنشأة والمحل)
        try {
            const rawPos = (typeof getStore === 'function') ? getStore('pos_settings') : null;
            if (rawPos) {
                const parsed = JSON.parse(rawPos);
                if (parsed && parsed.name && String(parsed.name).trim()) {
                    storeName = String(parsed.name).trim();
                }
            }
        } catch (e) { }

        // 2. من حقل إدخال اسم المحل في شاشة الإعدادات إذا تم إدخاله أو تعديله
        if (!storeName) {
            const shopInput = document.getElementById('shopName');
            if (shopInput && shopInput.value && shopInput.value.trim()) {
                storeName = shopInput.value.trim();
            }
        }

        // 3. من أي مفتاح مباشر آخر باسم shopName
        if (!storeName) {
            try {
                const direct = (typeof getStore === 'function') ? getStore('shopName') : null;
                if (direct && String(direct).trim()) {
                    storeName = String(direct).trim();
                }
            } catch (e) { }
        }

        // 4. من اسم التطبيق في الشريط العلوي إذا كان يحتوي على اسم التاجر
        if (!storeName) {
            const titleEl = document.getElementById('appTitle');
            if (titleEl && titleEl.innerText && titleEl.innerText.trim()) {
                const clean = titleEl.innerText.replace(/🚀/g, '').replace(/بَيَان POS لخدمات.*/g, '').replace(/بيان فاشون.*/g, '').trim();
                if (clean) storeName = clean;
            }
        }

        // 5. من اسم المتجر المعروض في رأس الصفحة إن وجد
        if (!storeName) {
            const prev = document.getElementById('prevShopName');
            if (prev && prev.innerText && prev.innerText.trim() && !prev.innerText.includes('بَيَان POS لخدمات') && !prev.innerText.includes('بيان فاشون')) {
                storeName = prev.innerText.trim();
            }
        }

        return storeName;
    }

    /**
     * جلب اسم المخزن النشط الحالي للمستخدم
     */
    function getBpActiveWarehouse() {
        return ((typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName)
            ? currentUser.warehouseName
            : ((typeof getStore === 'function' ? getStore('activeWarehouse') : null) || 'المخزن الرئيسي')).trim();
    }

    /**
     * جلب الرصيد الفعلي للصنف في المخزن النشط بدقة تامة
     */
    function getBpProductStock(p, whName = null) {
        if (!p) return 0;
        const targetWH = (whName || getBpActiveWarehouse()).trim();
        if (window.FashionStockEngine) {
            return window.FashionStockEngine.getProductStock(p, targetWH);
        }
        if (typeof getWarehouseStock === 'function') {
            const st = getWarehouseStock(p.name, targetWH);
            if (st !== undefined && !isNaN(st)) return Number(st);
        }
        if (p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
            return p.variants.reduce((sum, v) => sum + getBpVariantStock(v, targetWH), 0);
        }
        if (p.warehouseStocks && typeof p.warehouseStocks === 'object' && p.warehouseStocks[targetWH] !== undefined) {
            return parseFloat(p.warehouseStocks[targetWH]) || 0;
        }
        return 0;
    }

    /**
     * جلب الرصيد الفعلي للتشكيلة (المقاس واللون) في المخزن النشط بدقة تامة
     */
    function getBpVariantStock(v, whName = null) {
        if (!v) return 0;
        const targetWH = (whName || getBpActiveWarehouse()).trim();
        if (window.FashionStockEngine) {
            return window.FashionStockEngine.getVariantStock(v, targetWH);
        }
        if (v.warehouseStocks && typeof v.warehouseStocks === 'object' && v.warehouseStocks[targetWH] !== undefined) {
            return parseFloat(v.warehouseStocks[targetWH]) || 0;
        }
        return 0;
    }

    /**
     * تحميل إعدادات الملصق المحفوظة مع جلب اسم محل التاجر الحقيقي
     */
    function loadBpSettings() {
        try {
            const saved = (typeof getStore === 'function' ? getStore('bayan_barcode_label_settings') : null);
            if (saved) {
                const parsed = typeof saved === 'object' ? saved : JSON.parse(saved);
                bpCurrentSettings = Object.assign({}, DEFAULT_BP_SETTINGS, parsed);
            }
        } catch (e) {
            console.warn("Error loading barcode settings:", e);
            bpCurrentSettings = Object.assign({}, DEFAULT_BP_SETTINGS);
        }

        // اسم المحل يؤخذ دائماً من اسم متجر التاجر الحقيقي المسجل في إعدادات المنشأة
        const realShopName = getMerchantStoreName();
        if (realShopName) {
            bpCurrentSettings.shopName = realShopName;
        } else if (bpCurrentSettings.shopName === 'بيان فاشون') {
            bpCurrentSettings.shopName = '';
        }

        syncBpSettingsToUI();
    }

    /**
     * حفظ إعدادات الملصق في التخزين المحلي بدمج ذكي مع الإعدادات القائمة لحماية إعدادات الميزان والإزاحة
     */
    function persistMergedBpSettings() {
        let existing = {};
        try {
            const raw = (typeof getStore === 'function') ? getStore('bayan_barcode_label_settings') : null;
            if (raw) existing = typeof raw === 'object' ? raw : JSON.parse(raw);
        } catch (e) { }
        const merged = Object.assign({}, DEFAULT_BP_SETTINGS, existing, bpCurrentSettings);
        bpCurrentSettings = merged;
        if (typeof setStore === 'function') {
            setStore('bayan_barcode_label_settings', JSON.stringify(merged));
        }
    }

    function saveBpSettings() {
        try {
            readBpSettingsFromUI();
            persistMergedBpSettings();
            renderBpPreview();
            if (typeof showToast === 'function') {
                showToast("✅ تم حفظ إعدادات ملصق الباركود بنجاح", "success");
            }
        } catch (e) {
            console.error("Error saving barcode settings:", e);
        }
    }

    /**
     * مزامنة الإعدادات مع عناصر واجهة المستخدم
     */
    function syncBpSettingsToUI() {
        const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.value = val;
        };
        const setCheck = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.checked = !!val;
        };

        setVal('bpSetWidth', bpCurrentSettings.width);
        setVal('bpSetHeight', bpCurrentSettings.height);
        setVal('bpSetBarcodeHeight', bpCurrentSettings.barcodeHeight);
        setVal('bpSetFontSize', bpCurrentSettings.fontSize);
        setVal('bpSetShopNameInput', bpCurrentSettings.shopName || '');

        setCheck('bpSetShowShop', bpCurrentSettings.showShopName);
        setCheck('bpSetShowItem', bpCurrentSettings.showItemName);
        setCheck('bpSetShowPrice', bpCurrentSettings.showPrice);
        setCheck('bpSetShowVariant', bpCurrentSettings.showVariant);
        setCheck('bpSetShowBarcodeDigits', bpCurrentSettings.showBarcodeText);

        // مطابقة قائمة المقاسات الجاهزة (Preset Select)
        const presetEl = document.getElementById('bpPresetSelect');
        if (presetEl) {
            const key = `${bpCurrentSettings.width}x${bpCurrentSettings.height}`;
            presetEl.value = ['50x25', '38x25', '40x25', '50x30', '60x40'].includes(key) ? key : 'custom';
        }
    }

    /**
     * قراءة الإعدادات من عناصر واجهة المستخدم
     */
    function readBpSettingsFromUI() {
        const getVal = (id, def) => {
            const el = document.getElementById(id);
            return el ? parseFloat(el.value) || def : def;
        };
        const getCheck = (id, def) => {
            const el = document.getElementById(id);
            return el ? el.checked : def;
        };
        const getText = (id, def) => {
            const el = document.getElementById(id);
            return el ? el.value.trim() : def;
        };

        bpCurrentSettings.width = getVal('bpSetWidth', 50);
        bpCurrentSettings.height = getVal('bpSetHeight', 25);
        bpCurrentSettings.barcodeHeight = getVal('bpSetBarcodeHeight', 20);
        bpCurrentSettings.fontSize = getVal('bpSetFontSize', 8.5);
        // اسم المتجر يؤخذ دائماً من بيانات المحل والمؤسسة الخاصة بالتاجر
        const merchantName = getMerchantStoreName();
        const customShopEl = document.getElementById('bpSetShopNameInput');
        if (customShopEl && customShopEl.value && customShopEl.value.trim()) {
            bpCurrentSettings.shopName = customShopEl.value.trim();
        } else {
            bpCurrentSettings.shopName = merchantName || '';
        }

        bpCurrentSettings.showShopName = getCheck('bpSetShowShop', true);
        bpCurrentSettings.showItemName = getCheck('bpSetShowItem', true);
        bpCurrentSettings.showPrice = getCheck('bpSetShowPrice', true);
        bpCurrentSettings.showVariant = getCheck('bpSetShowVariant', true);
        bpCurrentSettings.showBarcodeText = getCheck('bpSetShowBarcodeDigits', true);

        // تعديل كثافة خطوط الباركود بحسب الحجم
        bpCurrentSettings.barcodeWidth = bpCurrentSettings.width <= 40 ? 1.2 : 1.35;
    }

    /**
     * تغيير المقاس السريع بناءً على القائمة المنسدلة للنماذج الجاهزة
     */
    function onBpPresetChange(val) {
        if (!val || val === 'custom') return;
        const parts = val.split('x');
        if (parts.length === 2) {
            document.getElementById('bpSetWidth').value = parts[0];
            document.getElementById('bpSetHeight').value = parts[1];
            readBpSettingsFromUI();
            renderBpPreview();
        }
    }

    /**
     * محرك البحث المباشر عن الأصناف والمقاسات والألوان
     */
    /**
     * تعبئة القوائم المنسدلة للمقاسات والألوان المتاحة بالمخزن
     */
    function populateBpFilters() {
        const sizeSelect = document.getElementById('bpFilterSizeSelect');
        const colorSelect = document.getElementById('bpFilterColorSelect');
        if (!sizeSelect || !colorSelect) return;

        const prods = (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB : [];
        const sizesSet = new Set();
        const colorsSet = new Set();

        prods.forEach(p => {
            if (p.size && String(p.size).trim()) sizesSet.add(String(p.size).trim());
            if (p.color && String(p.color).trim()) colorsSet.add(String(p.color).trim());

            if (p.variants && Array.isArray(p.variants)) {
                p.variants.forEach(v => {
                    if (v.size && String(v.size).trim()) sizesSet.add(String(v.size).trim());
                    if (v.color && String(v.color).trim()) colorsSet.add(String(v.color).trim());
                });
            }
        });

        // ترتيب ذكي للمقاسات
        const sortedSizes = Array.from(sizesSet).sort((a, b) => {
            const weightA = typeof getSizeWeight === 'function' ? getSizeWeight(a) : 999;
            const weightB = typeof getSizeWeight === 'function' ? getSizeWeight(b) : 999;
            if (weightA !== weightB) return weightA - weightB;
            return a.localeCompare(b, 'ar');
        });

        // ترتيب الألوان أبجدياً
        const sortedColors = Array.from(colorsSet).sort((a, b) => a.localeCompare(b, 'ar'));

        const currentSelectedSize = sizeSelect.value;
        const currentSelectedColor = colorSelect.value;

        let sizeHtml = '<option value="">📐 كل المقاسات</option>';
        sortedSizes.forEach(s => {
            const isSel = s === currentSelectedSize ? 'selected' : '';
            sizeHtml += `<option value="${s}" ${isSel}>${s}</option>`;
        });
        sizeSelect.innerHTML = sizeHtml;

        let colorHtml = '<option value="">🎨 كل الألوان</option>';
        sortedColors.forEach(c => {
            const isSel = c === currentSelectedColor ? 'selected' : '';
            colorHtml += `<option value="${c}" ${isSel}>${c}</option>`;
        });
        colorSelect.innerHTML = colorHtml;
    }

    /**
     * التحقق من مطابقة الصنف أو أي من تشكيلاته لفلاتر المقاس واللون
     */
    function bpProductMatchesFilter(p, fSize, fColor) {
        if (!fSize && !fColor) return true;
        const pSize = String(p.size || '').trim().toLowerCase();
        const pColor = String(p.color || '').trim().toLowerCase();
        if (p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
            return p.variants.some(v => {
                const vSize = String(v.size || '').trim().toLowerCase();
                const vColor = String(v.color || '').trim().toLowerCase();
                const sMatch = !fSize || vSize === fSize || vSize.includes(fSize);
                const cMatch = !fColor || vColor === fColor || vColor.includes(fColor);
                return sMatch && cMatch;
            });
        }
        const sMatch = !fSize || pSize === fSize || pSize.includes(fSize);
        const cMatch = !fColor || pColor === fColor || pColor.includes(fColor);
        return sMatch && cMatch;
    }

    /**
     * تنفيذ البحث والتصفية المباشرة الشاملة (الاسم، كود الموديل، الباركود، المقاس، اللون)
     * يعتمد على محرك البحث الذكي الموحد searchProductsRanked لضمان ظهور الكود والباركود التام بالترتيب الأول فوراً
     */
    function performBpSearch(query = '', filterSize = '', filterColor = '') {
        const dropdown = document.getElementById('bpSearchResultsDropdown');
        if (!dropdown) return;

        const q = String(query || '').trim();
        const fSize = String(filterSize || '').trim().toLowerCase();
        const fColor = String(filterColor || '').trim().toLowerCase();

        // إذا كانت خانة البحث وفلاتر المقاس واللون فارغة كلها، نغلق القائمة المنسدلة
        if (!q && !fSize && !fColor) {
            dropdown.classList.remove('active');
            dropdown.innerHTML = '';
            return;
        }

        const prods = (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB : (window.productsDB || []);
        if (prods.length === 0) {
            dropdown.innerHTML = '<div style="padding:16px; text-align:center; color:#94a3b8; font-weight:800;">⚠️ لا توجد أصناف مسجلة بالمخزن</div>';
            dropdown.classList.add('active');
            return;
        }

        let matched = [];

        // 🌟 1. الفرز الذكي الموحد عبر محرك البحث السريع searchProductsRanked (O(1) Map + Token Ranking)
        if (q && typeof window.searchProductsRanked === 'function') {
            const ranked = window.searchProductsRanked(q, { limit: 50, filterDeleted: true });
            if (ranked && ranked.length > 0) {
                if (fSize || fColor) {
                    matched = ranked.filter(p => bpProductMatchesFilter(p, fSize, fColor));
                } else {
                    matched = ranked;
                }
            }
        }

        // 🌟 2. إذا لم يكن هناك استعلام نصي (بحث مقتصر على فلاتر المقاس/اللون) أو لم تعثر الدالة الموحدة
        if (matched.length === 0 && (fSize || fColor || q)) {
            const qLower = q.toLowerCase();
            for (let i = 0; i < prods.length; i++) {
                const p = prods[i];
                if (!p || p.isDeleted) continue;
                if (!bpProductMatchesFilter(p, fSize, fColor)) continue;

                if (q) {
                    const pName = String(p.name || '').toLowerCase();
                    const pCode = String(p.code || p.sysCode || '').toLowerCase();
                    const pBarcode = String(p.barcode || '').toLowerCase();
                    const pModel = String(p.modelCode || p.model_code || p.model || '').toLowerCase();

                    let vMatch = false;
                    if (p.variants && Array.isArray(p.variants)) {
                        vMatch = p.variants.some(v =>
                            String(v.barcode || '').toLowerCase().includes(qLower) ||
                            String(v.code || '').toLowerCase().includes(qLower) ||
                            String(v.size || '').toLowerCase().includes(qLower) ||
                            String(v.color || '').toLowerCase().includes(qLower)
                        );
                    }

                    if (pName.includes(qLower) || pCode.includes(qLower) || pBarcode.includes(qLower) || pModel.includes(qLower) || vMatch) {
                        matched.push(p);
                    }
                } else {
                    matched.push(p);
                }

                if (matched.length >= 40) break;
            }
        }

        if (matched.length === 0) {
            dropdown.innerHTML = `
                <div style="padding: 18px; text-align: center; color: #475569; font-weight: 800;">
                    🔍 لا توجد نتائج تطابق البحث والمقاسات والألوان المحددة
                </div>`;
            dropdown.classList.add('active');
            return;
        }

        // أخذ أفضل 30 نتيجة بعد الترتيب الدقيق
        const topMatched = matched.slice(0, 30);

        let html = '';
        topMatched.forEach((p) => {
            const hasVariants = p.variants && Array.isArray(p.variants) && p.variants.length > 0;
            const priceFormatted = (parseFloat(p.price) || 0).toFixed(2);
            const totalStock = getBpProductStock(p);
            const currency = (typeof getCurrencySymbol === 'function') ? getCurrencySymbol() : 'ج.م';
            const modelCodeDisplay = p.modelCode || p.code || '';

            html += `
                <div class="bp-search-result-item" onclick="window.onBpSelectProduct('${p.id}')">
                    <div class="bp-res-info-main">
                        <div class="bp-res-title">
                            ${p.name}
                            ${hasVariants ? `<span class="bp-tag-fashion">👗 ${p.variants.length} مقاس/لون</span>` : ''}
                        </div>
                        <div class="bp-res-meta">
                            ${p.barcode ? `<span class="bp-tag-barcode">باركد: ${p.barcode}</span>` : ''}
                            ${modelCodeDisplay ? `<span style="background:#f1f5f9; padding:2px 8px; border-radius:6px; font-weight:800;">كود: ${modelCodeDisplay}</span>` : ''}
                            ${p.size ? `<span style="background:#e0e7ff; color:#3730a3; padding:2px 7px; border-radius:6px; font-weight:900;">📐 ${p.size}</span>` : ''}
                            ${p.color ? `<span style="background:#fef3c7; color:#92400e; padding:2px 7px; border-radius:6px; font-weight:900;">🎨 ${p.color}</span>` : ''}
                            <span class="bp-tag-price">💰 ${priceFormatted} ${currency}</span>
                            <span class="bp-tag-stock">📦 المتاح: ${totalStock}</span>
                        </div>
                    </div>
                    <div>
                        <button type="button" class="bp-btn bp-btn-primary" style="padding: 6px 14px; font-size: 0.8rem;">
                            ➕ إضافة
                        </button>
                    </div>
                </div>
            `;
        });

        dropdown.innerHTML = html;
        dropdown.classList.add('active');
    }

    /**
     * حدث الكتابة في خانة البحث
     */
    function onBpSearchInput(e) {
        const query = e && e.target ? e.target.value : (document.getElementById('bpSearchInput')?.value || '');
        const sizeVal = document.getElementById('bpFilterSizeSelect')?.value || '';
        const colorVal = document.getElementById('bpFilterColorSelect')?.value || '';
        performBpSearch(query, sizeVal, colorVal);
    }

    /**
     * حدث تغيير القوائم المنسدلة للمقاس أو اللون
     */
    function onBpQuickFilterChange() {
        const query = document.getElementById('bpSearchInput')?.value || '';
        const sizeVal = document.getElementById('bpFilterSizeSelect')?.value || '';
        const colorVal = document.getElementById('bpFilterColorSelect')?.value || '';
        performBpSearch(query, sizeVal, colorVal);
    }

    /**
     * مسح وإعادة ضبط فلاتر البحث والمقاس واللون
     */
    function resetBpQuickFilters() {
        const sizeSelect = document.getElementById('bpFilterSizeSelect');
        const colorSelect = document.getElementById('bpFilterColorSelect');
        const searchInput = document.getElementById('bpSearchInput');
        const dropdown = document.getElementById('bpSearchResultsDropdown');

        if (sizeSelect) sizeSelect.value = '';
        if (colorSelect) colorSelect.value = '';
        if (searchInput) searchInput.value = '';
        if (dropdown) {
            dropdown.classList.remove('active');
            dropdown.innerHTML = '';
        }
        if (searchInput) searchInput.focus();
    }

    /**
     * دعم جهاز الاسكانر وزر Enter للإضافة الفورية
     */
    function onBpSearchKeyDown(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            const query = (e.target.value || '').trim();
            if (!query) return;

            // 1. فحص فوري عبر محرك البحث المرتب الموحد O(1) Index
            if (typeof window.searchProductsRanked === 'function') {
                const ranked = window.searchProductsRanked(query, { limit: 1 });
                if (ranked && ranked.length > 0) {
                    const exact = ranked[0];

                    // إذا كان الاستعلام يطابق باركود تشكيلة معينة تحديداً
                    if (exact.variants && Array.isArray(exact.variants)) {
                        const qLower = query.toLowerCase();
                        const vIdx = exact.variants.findIndex(v => String(v.barcode || '').trim().toLowerCase() === qLower);
                        if (vIdx !== -1) {
                            const v = exact.variants[vIdx];
                            const vPrice = (v.price !== undefined && v.price !== null && v.price !== '') ? parseFloat(v.price) : (parseFloat(exact.price) || 0);
                            const vStock = getBpVariantStock(v);
                            addSingleItemToQueue({
                                productId: exact.id,
                                name: exact.name,
                                variantId: vIdx,
                                size: v.size || '',
                                color: v.color || '',
                                barcode: String(v.barcode).trim(),
                                price: vPrice,
                                stock: vStock,
                                copies: 1,
                                isMaster: false
                            });
                            e.target.value = '';
                            const dropdown = document.getElementById('bpSearchResultsDropdown');
                            if (dropdown) dropdown.classList.remove('active');
                            if (window.BayanBarcode && typeof BayanBarcode.playBeep === 'function') BayanBarcode.playBeep(true);
                            return;
                        }
                    }

                    onBpSelectProduct(exact.id);
                    e.target.value = '';
                    const dropdown = document.getElementById('bpSearchResultsDropdown');
                    if (dropdown) dropdown.classList.remove('active');
                    if (window.BayanBarcode && typeof BayanBarcode.playBeep === 'function') BayanBarcode.playBeep(true);
                    return;
                }
            }

            // 2. إذا كانت القائمة المنسدلة بها نتائج معروضة، نختار أول نتيجة فوراً
            const dropdown = document.getElementById('bpSearchResultsDropdown');
            if (dropdown && dropdown.classList.contains('active')) {
                const firstResult = dropdown.querySelector('.bp-search-result-item');
                if (firstResult) {
                    firstResult.click();
                    e.target.value = '';
                    dropdown.classList.remove('active');
                    if (window.BayanBarcode && typeof BayanBarcode.playBeep === 'function') BayanBarcode.playBeep(true);
                }
            }
        }
    }

    /**
     * اختيار صنف من نتائج البحث
     */
    function onBpSelectProduct(productId) {
        const dropdown = document.getElementById('bpSearchResultsDropdown');
        if (dropdown) dropdown.classList.remove('active');

        const searchInput = document.getElementById('bpSearchInput');
        if (searchInput) searchInput.value = '';

        const prods = (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB : [];
        const product = prods.find(p => String(p.id) === String(productId));
        if (!product) return;

        // إذا كان الصنف له مقاسات وألوان متعددة، نفتح نافذة الخيارات الذكية
        if (product.variants && Array.isArray(product.variants) && product.variants.length > 0) {
            openBpVariantModal(product);
        } else {
            // صنف عادي بدون مقاسات: إضافته فوراً للقائمة
            addSingleItemToQueue({
                productId: product.id,
                name: product.name,
                variantId: null,
                size: product.size || '',
                color: product.color || '',
                barcode: ensureBpProductBarcode(product),
                price: parseFloat(product.price) || 0,
                stock: getBpProductStock(product),
                copies: 1,
                isMaster: true
            });
        }
    }

    // أصناف اتولّد لها باركود جديد ومحتاجة حفظ (بيتجمعوا ويتحفظوا مرة واحدة)
    const bpBarcodeDirtyProducts = new Set();
    let bpBarcodeSaveTimer = null;
    let bpUsedBarcodesCache = null;

    function getBpUsedBarcodes() {
        if (bpUsedBarcodesCache) return bpUsedBarcodesCache;
        const used = new Set();
        const prods = (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB : [];
        prods.forEach(prod => {
            if (!prod) return;
            if (prod.barcode) used.add(String(prod.barcode).trim());
            if (prod.code) used.add(String(prod.code).trim());
            if (Array.isArray(prod.variants)) prod.variants.forEach(v => { if (v && v.barcode) used.add(String(v.barcode).trim()); });
            if (Array.isArray(prod.units)) prod.units.forEach(u => { if (u && u.unitBarcode) used.add(String(u.unitBarcode).trim()); });
        });
        bpQueue.forEach(item => { if (item && item.barcode) used.add(String(item.barcode).trim()); });
        bpUsedBarcodesCache = used;
        return used;
    }

    /**
     * توليد باركود تلقائي فريد غير موجود في أي صنف/مقاس/وحدة
     */
    function generateFallbackBarcode() {
        const used = getBpUsedBarcodes();
        let num = parseInt('20' + String(Date.now()).slice(-8), 10);
        while (used.has(String(num))) num++;
        const candidate = String(num);
        used.add(candidate);
        return candidate;
    }

    // حفظ الأصناف اللي اتولّد لها باركود بنفس آلية المشروع، لجدول الأصناف بس
    function scheduleBpBarcodeSave(product) {
        if (product) {
            bpBarcodeDirtyProducts.add(product);
            if (window.dirtyItemIds && window.dirtyItemIds.products && product.id != null) {
                window.dirtyItemIds.products.add(product.id);
            }
        }
        if (bpBarcodeSaveTimer) return;
        bpBarcodeSaveTimer = setTimeout(async () => {
            bpBarcodeSaveTimer = null;
            bpUsedBarcodesCache = null;
            const modifiedProducts = Array.from(bpBarcodeDirtyProducts);
            bpBarcodeDirtyProducts.clear();
            if (modifiedProducts.length === 0 || typeof saveData !== 'function') return;
            try {
                await saveData({ tables: ['products'], modifiedProducts });
            } catch (e) {
                console.warn('⚠️ تعذر حفظ الباركود المولّد تلقائياً:', e);
            }
        }, 0);
    }

    // باركود المقاس: لو مش موجود يتولّد فريد ويتحفظ في المقاس نفسه
    function ensureBpVariantBarcode(product, variant) {
        if (variant && variant.barcode && String(variant.barcode).trim()) return String(variant.barcode).trim();
        const generated = generateFallbackBarcode();
        if (variant) variant.barcode = generated;
        scheduleBpBarcodeSave(product);
        return generated;
    }

    // باركود الصنف: الكود الحقيقي يفضل زي ما هو، والمخترع بس هو اللي يتحفظ في الصنف
    function ensureBpProductBarcode(product) {
        if (!product) return generateFallbackBarcode();
        if (product.barcode && String(product.barcode).trim()) return String(product.barcode).trim();
        if (product.code && String(product.code).trim()) return String(product.code).trim();
        product.barcode = generateFallbackBarcode();
        scheduleBpBarcodeSave(product);
        return product.barcode;
    }

    /**
     * فتح نافذة اختيار مقاسات وألوان الصنف
     */
    function openBpVariantModal(product) {
        bpActiveModalProduct = product;
        const modal = document.getElementById('bpVariantModal');
        if (!modal) return;

        const activeWH = getBpActiveWarehouse();
        document.getElementById('bpModalProdTitle').innerText = product.name;
        document.getElementById('bpModalProdMeta').innerText = `الموديل العام: ${product.code || 'بدون كود'} | الباركود العام: ${product.barcode || 'غير محدد'} | المخزن: [${activeWH}] | إجمالي المقاسات: ${product.variants.length}`;

        // إعادة ضبط مربع تحديد الكل ليكون غير محدد عند الفتح
        const masterCb = document.getElementById('bpModalSelectAllVariants');
        if (masterCb) masterCb.checked = false;

        const tbody = document.getElementById('bpModalVariantsTableBody');
        if (!tbody) return;

        let html = '';
        product.variants.forEach((v, idx) => {
            const vPrice = parseFloat(v.price) || parseFloat(product.price) || 0;
            const vStock = getBpVariantStock(v, activeWH);
            const vBarcode = ensureBpVariantBarcode(product, v);

            html += `
                <tr style="border-bottom: 1px solid #e2e8f0;">
                    <td style="padding: 10px 8px; text-align: center;">
                        <input type="checkbox" class="bp-variant-modal-checkbox" data-idx="${idx}" onchange="window.onBpVariantModalRowCheckboxChange()" style="width: 19px; height: 19px; accent-color: #10b981; cursor: pointer;">
                    </td>
                    <td style="padding: 10px 8px; font-weight: 900; color: #0f172a;">
                        <span style="background: #f1f5f9; color: #0f172a; padding: 4px 10px; border-radius: 8px; border: 1.5px solid #cbd5e1; font-weight: 900; font-size: 0.92rem;">
                            ${v.size || 'حر'} - ${v.color || 'عام'}
                        </span>
                    </td>
                    <td style="padding: 10px 8px; font-family: monospace; color: #0284c7; font-weight: 900; font-size: 0.92rem;">
                        <span style="background: #f0f9ff; padding: 3px 8px; border-radius: 6px; border: 1px solid #bae6fd;">${vBarcode}</span>
                    </td>
                    <td style="padding: 10px 8px; font-weight: 900; color: #059669; font-size: 0.95rem;">
                        ${vPrice.toFixed(2)}
                    </td>
                    <td style="padding: 10px 8px; font-weight: 900; color: ${vStock > 0 ? '#b45309' : '#dc2626'}; font-size: 0.95rem;" title="الرصيد المتاح بمخزن [${activeWH}]">
                        ${vStock}
                    </td>
                    <td style="padding: 10px 8px; text-align: center;">
                        <input type="number" min="1" class="bp-input-sm bp-variant-modal-copies" data-idx="${idx}" value="1" style="width: 70px; text-align: center; border: 1.5px solid #cbd5e1; background: #ffffff; color: #0f172a; font-weight: 900; font-size: 0.95rem; border-radius: 8px; height: 32px;">
                    </td>
                </tr>
            `;
        });

        tbody.innerHTML = html;
        modal.classList.remove('hidden');
    }

    /**
     * إغلاق نافذة المقاسات المنبثقة
     */
    function closeBpVariantModal() {
        const modal = document.getElementById('bpVariantModal');
        if (modal) modal.classList.add('hidden');
        const masterCb = document.getElementById('bpModalSelectAllVariants');
        if (masterCb) masterCb.checked = false;
        bpActiveModalProduct = null;
    }

    /**
     * تحديد الكل أو إلغاء تحديد الكل في نافذة المقاسات المنبثقة
     */
    function toggleBpModalSelectAll(masterEl) {
        const isChecked = masterEl ? !!masterEl.checked : false;
        const checkboxes = document.querySelectorAll('.bp-variant-modal-checkbox');
        checkboxes.forEach(cb => {
            cb.checked = isChecked;
        });
    }

    /**
     * تحديث حالة مربع تحديد الكل عند تغيير أي سطر فردي
     */
    function onBpVariantModalRowCheckboxChange() {
        const masterCb = document.getElementById('bpModalSelectAllVariants');
        if (!masterCb) return;
        const allCbs = document.querySelectorAll('.bp-variant-modal-checkbox');
        const checkedCbs = document.querySelectorAll('.bp-variant-modal-checkbox:checked');
        if (allCbs.length > 0 && checkedCbs.length === allCbs.length) {
            masterCb.checked = true;
        } else {
            masterCb.checked = false;
        }
    }

    /**
     * تأكيد اختيار المقاسات المحددة من النافذة المنبثقة
     */
    function confirmBpModalSelectedVariants() {
        if (!bpActiveModalProduct) return;
        const checkboxes = document.querySelectorAll('.bp-variant-modal-checkbox:checked');
        if (checkboxes.length === 0) {
            if (typeof showToast === 'function') showToast("⚠️ يرجى تحديد مقاس واحد على الأقل!", "warning");
            return;
        }

        const itemsToAdd = [];
        checkboxes.forEach(cb => {
            const idx = parseInt(cb.getAttribute('data-idx'), 10);
            const v = bpActiveModalProduct.variants[idx];
            if (!v) return;

            const copiesInput = document.querySelector(`.bp-variant-modal-copies[data-idx="${idx}"]`);
            const copies = copiesInput ? parseInt(copiesInput.value, 10) || 1 : 1;
            const vPrice = parseFloat(v.price) || parseFloat(bpActiveModalProduct.price) || 0;
            const vStock = getBpVariantStock(v);
            const vBarcode = ensureBpVariantBarcode(bpActiveModalProduct, v);

            itemsToAdd.push({
                productId: bpActiveModalProduct.id,
                name: bpActiveModalProduct.name,
                variantId: idx,
                size: v.size || '',
                color: v.color || '',
                barcode: vBarcode,
                price: vPrice,
                stock: vStock,
                copies: copies,
                isMaster: false
            });
        });

        addBulkItemsToQueue(itemsToAdd);
        closeBpVariantModal();
    }

    /**
     * إضافة كافة مقاسات الصنف دفعة واحدة بضغطة زر
     */
    function addAllVariantsOfCurrentModal() {
        if (!bpActiveModalProduct || !bpActiveModalProduct.variants) return;
        const itemsToAdd = [];
        let skippedZero = 0;
        bpActiveModalProduct.variants.forEach((v, idx) => {
            const vPrice = parseFloat(v.price) || parseFloat(bpActiveModalProduct.price) || 0;
            const vStock = getBpVariantStock(v);

            // فحص الرصيد: تخطي ما رصيده صفر أو أقل لتجنب هدر الورق والتكلفة
            if (vStock <= 0) {
                skippedZero++;
                return;
            }
            const vBarcode = ensureBpVariantBarcode(bpActiveModalProduct, v);

            itemsToAdd.push({
                productId: bpActiveModalProduct.id,
                name: bpActiveModalProduct.name,
                variantId: idx,
                size: v.size || '',
                color: v.color || '',
                barcode: vBarcode,
                price: vPrice,
                stock: vStock,
                copies: vStock > 0 ? vStock : 1,
                isMaster: false
            });
        });

        if (itemsToAdd.length === 0) {
            if (typeof showToast === 'function') showToast("⚠️ كافة مقاسات هذا الموديل رصيدها صفر في المخزن!", "warning");
            return;
        }

        addBulkItemsToQueue(itemsToAdd);
        closeBpVariantModal();
        if (typeof showToast === 'function') {
            const skipMsg = skippedZero > 0 ? ` (تم تخطي ${skippedZero} مقاس بدون رصيد)` : '';
            showToast(`✅ تمت إضافة (${itemsToAdd.length}) مقاس متاح للقائمة طبقاً للرصيد${skipMsg}`, "success");
        }
    }

    /**
     * إضافة الباركود العام للموديل فقط
     */
    function addMasterBarcodeOfCurrentModal() {
        if (!bpActiveModalProduct) return;
        addSingleItemToQueue({
            productId: bpActiveModalProduct.id,
            name: bpActiveModalProduct.name,
            variantId: null,
            size: '',
            color: '',
            barcode: ensureBpProductBarcode(bpActiveModalProduct),
            price: parseFloat(bpActiveModalProduct.price) || 0,
            stock: getBpProductStock(bpActiveModalProduct),
            copies: 1,
            isMaster: true
        });
        closeBpVariantModal();
    }

    /**
     * إضافة عنصر منفرد لقائمة الطباعة
     */
    function addSingleItemToQueue(item) {
        addBulkItemsToQueue([item]);
    }

    /**
     * إضافة مجموعة عناصر لقائمة الطباعة مع منع التكرار وزيادة النسخ
     */
    function addBulkItemsToQueue(items) {
        items.forEach(newItem => {
            // البحث عن عنصر مطابق تماماً بالباركود
            const existing = bpQueue.find(x => x.barcode === newItem.barcode);
            if (existing) {
                existing.copies += newItem.copies;
            } else {
                newItem.queueId = 'bpq_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
                bpQueue.push(newItem);
            }
        });

        updateBpQueueUI();
        if (typeof showToast === 'function') {
            showToast(`✅ تمت إضافة ${items.length} صنف/مقاس لقائمة طباعة الباركود`, "success");
        }
    }

    /**
     * حذف عنصر من قائمة الطباعة
     */
    function removeBpQueueItem(queueId) {
        bpQueue = bpQueue.filter(x => x.queueId !== queueId);
        updateBpQueueUI();
    }

    /**
     * تعديل عدد النسخ لعنصر في القائمة (+1 أو -1 أو قيمة صريحة)
     */
    function updateBpItemCopies(queueId, deltaOrValue, isExplicit = false) {
        const item = bpQueue.find(x => x.queueId === queueId);
        if (!item) return;

        if (isExplicit) {
            item.copies = Math.max(1, parseInt(deltaOrValue, 10) || 1);
        } else {
            item.copies = Math.max(1, item.copies + deltaOrValue);
        }

        updateBpQueueUI(false); // تحديث بدون إعادة بناء كاملة
    }

    /**
     * تطبيق عدد نسخ موحد على كافة الأصناف بالقائمة
     */
    async function setUniformCopiesForAll() {
        if (bpQueue.length === 0) {
            if (typeof showToast === 'function') showToast("⚠️ قائمة الطباعة فارغة!", "warning");
            return;
        }
        let valStr = null;
        if (typeof window.showCustomPrompt === 'function') {
            valStr = await window.showCustomPrompt("🏷️ أدخل عدد الملصقات الموحد لكافة الأصناف المجهزة للطباعة:", "1", "number");
        } else if (typeof prompt === 'function') {
            valStr = prompt("🏷️ أدخل عدد الملصقات الموحد لكافة الأصناف المجهزة للطباعة:", "1");
        }
        if (!valStr) return;
        const count = parseInt(valStr, 10);
        if (isNaN(count) || count <= 0) return;

        bpQueue.forEach(item => { item.copies = count; });
        updateBpQueueUI();
        if (typeof showToast === 'function') showToast(`✅ تم توحيد عدد النسخ إلى (${count}) لكل الأصناف`, "success");
    }

    /**
     * ضبط عدد النسخ مساوياً لرصيد المخزن المتاح لكل صنف/مقاس
     */
    function setCopiesFromCurrentStock() {
        if (bpQueue.length === 0) return;
        let appliedCount = 0;
        let zeroRemoved = 0;

        const validQueue = [];
        bpQueue.forEach(item => {
            const st = parseInt(item.stock, 10) || 0;
            if (st > 0) {
                item.copies = st;
                validQueue.push(item);
                appliedCount++;
            } else {
                zeroRemoved++;
            }
        });

        bpQueue = validQueue;
        updateBpQueueUI();
        if (typeof showToast === 'function') {
            const remMsg = zeroRemoved > 0 ? ` (تم استبعاد ${zeroRemoved} عناصر برصيد صفر)` : '';
            showToast(`📦 تم ضبط عدد الملصقات طبقاً لرصيد المخزن (${appliedCount} صنف)${remMsg}`, "success");
        }
    }

    /**
     * تفريغ قائمة الطباعة بالكامل
     */
    function clearBpQueue() {
        if (bpQueue.length === 0) {
            if (typeof showToast === 'function') showToast("قائمة الطباعة فارغة بالفعل", "info");
            return;
        }

        if (typeof window.showCustomAlert === 'function') {
            window.showCustomAlert({
                type: 'error',
                titleText: '⚠️ تفريغ قائمة الطباعة',
                msg: 'هل أنت متأكد من تفريغ كافة الأصناف من قائمة الطباعة؟<br><span style="color:#64748b; font-size:0.86rem; font-weight:700; margin-top:4px; display:inline-block;">سيتم مسح الأصناف المجهزة للطباعة فقط دون أي تأثير على بيانات وأرصدة المخزن.</span>',
                confirmText: '🗑️ نعم، تفريغ القائمة',
                cancelText: 'تراجع وإلغاء',
                showCancel: true,
                onConfirm: () => {
                    bpQueue = [];
                    updateBpQueueUI();
                    if (typeof showToast === 'function') showToast("🗑️ تم تفريغ قائمة الطباعة بنجاح", "info");
                    if (typeof window.forceElectronWebContentsFocus === 'function') {
                        window.forceElectronWebContentsFocus();
                    } else if (typeof restorePosFocusAfterModal === 'function') {
                        restorePosFocusAfterModal();
                    }
                }
            });
        } else {
            if (confirm("هل أنت متأكد من تفريغ كافة الأصناف من قائمة الطباعة؟")) {
                bpQueue = [];
                updateBpQueueUI();
                if (typeof showToast === 'function') showToast("🗑️ تم تفريغ قائمة الطباعة بنجاح", "info");
                if (typeof window.forceElectronWebContentsFocus === 'function') {
                    window.forceElectronWebContentsFocus();
                } else if (typeof restorePosFocusAfterModal === 'function') {
                    restorePosFocusAfterModal();
                }
            }
        }
    }

    /**
     * تفريغ قائمة الطباعة صامتاً (تُستدعى عند إغلاق التبويب)
     */
    function clearBpQueueSilently() {
        bpQueue = [];
        updateBpQueueUI();
    }

    /**
     * التحقق مما إذا كانت قائمة طباعة الباركود تحتوي على أصناف
     */
    function hasBpQueueItems() {
        return bpQueue && bpQueue.length > 0;
    }

    /**
     * إرجاع عدد الأصناف المسجلة حالياً بقائمة طباعة الباركود
     */
    function getBpQueueCount() {
        return bpQueue ? bpQueue.length : 0;
    }

    /**
     * تحديث واجهة قائمة الطباعة وجدول الأصناف
     */
    function updateBpQueueUI(fullRebuild = true) {
        const tbody = document.getElementById('bpQueueTableBody');
        const emptyState = document.getElementById('bpEmptyQueueState');
        const totalChip = document.getElementById('bpTotalLabelsCount');
        const itemsCountLabel = document.getElementById('bpTotalItemsCount');

        let totalStickers = 0;
        bpQueue.forEach(x => { totalStickers += x.copies; });

        if (totalChip) totalChip.innerText = `${totalStickers} ملصق`;
        if (itemsCountLabel) itemsCountLabel.innerText = `${bpQueue.length} صنف مسجل`;

        if (!tbody) return;

        if (bpQueue.length === 0) {
            tbody.innerHTML = '';
            if (emptyState) emptyState.style.display = 'block';
            renderBpPreview();
            return;
        }

        if (emptyState) emptyState.style.display = 'none';

        if (fullRebuild) {
            let html = '';
            const currency = (typeof getCurrencySymbol === 'function') ? getCurrencySymbol() : 'ج.م';

            bpQueue.forEach((item, index) => {
                const cleanVariant = (typeof window.formatBarcodeVariantLabel === 'function')
                    ? window.formatBarcodeVariantLabel(item.size, item.color)
                    : [item.color, item.size].filter(Boolean).join(' ');

                const variantLabel = cleanVariant
                    ? `<span class="bp-variant-pill"><span class="bp-variant-color-dot" style="background:${getVariantHexColor(item.color)};"></span>${cleanVariant}</span>`
                    : `<span style="color:#64748b; font-size:0.8rem; font-weight:800; background:#f1f5f9; padding:3px 8px; border-radius:6px;">عام (رئيسي)</span>`;

                html += `
                    <tr data-qid="${item.queueId}">
                        <td style="padding: 10px 8px;">
                            <button type="button" class="bp-btn bp-btn-danger" onclick="window.removeBpQueueItem('${item.queueId}')" style="padding: 5px 10px; font-size: 0.8rem;" title="حذف من القائمة">
                                🗑️
                            </button>
                        </td>
                        <td style="font-weight: 900; color: #0f172a; text-align: right; padding-right: 14px; font-size: 0.96rem;">
                            ${item.name}
                        </td>
                        <td>${variantLabel}</td>
                        <td style="font-family: monospace; color: #0284c7; font-weight: 900; font-size: 0.95rem;">
                            <span style="background:#f0f9ff; padding: 3px 8px; border-radius: 6px; border: 1px solid #bae6fd;">${item.barcode}</span>
                        </td>
                        <td style="font-weight: 900; color: #059669; font-size: 1rem;">${(item.price || 0).toFixed(2)} ${currency}</td>
                        <td style="font-weight: 900; color: #b45309; font-size: 0.95rem;">${item.stock}</td>
                        <td>
                            <div class="bp-qty-stepper">
                                <button type="button" class="bp-stepper-btn" onclick="window.updateBpItemCopies('${item.queueId}', -1)">-</button>
                                <input type="number" min="1" class="bp-stepper-input" value="${item.copies}" onchange="window.updateBpItemCopies('${item.queueId}', this.value, true)">
                                <button type="button" class="bp-stepper-btn" onclick="window.updateBpItemCopies('${item.queueId}', 1)">+</button>
                            </div>
                        </td>
                        <td>
                            <svg class="bp-mini-barcode-svg" id="bp-mini-bc-${index}"></svg>
                        </td>
                    </tr>
                `;
            });

            tbody.innerHTML = html;

            // رسم الباركودات المصغرة داخل الجدول
            bpQueue.forEach((item, index) => {
                const el = document.getElementById(`bp-mini-bc-${index}`);
                if (el && window.JsBarcode) {
                    try {
                        window.JsBarcode(el, item.barcode, {
                            format: "CODE128",
                            width: 1.1,
                            height: 18,
                            displayValue: false,
                            margin: 1
                        });
                    } catch (err) {
                        console.warn("Mini barcode render error:", err);
                    }
                }
            });
        } else {
            // تحديث قيم الـ input فقط دون إعادة بناء الـ DOM
            bpQueue.forEach(item => {
                const row = tbody.querySelector(`tr[data-qid="${item.queueId}"]`);
                if (row) {
                    const inp = row.querySelector('.bp-stepper-input');
                    if (inp) inp.value = item.copies;
                }
            });
        }

        renderBpPreview();
    }

    /**
     * لون تقريبي لكبسولة الألوان في الملابس
     */
    function getVariantHexColor(colorName) {
        if (!colorName) return '#94a3b8';
        const map = {
            'أسود': '#000000', 'black': '#000000',
            'أبيض': '#ffffff', 'white': '#ffffff',
            'أحمر': '#ef4444', 'red': '#ef4444',
            'أزرق': '#3b82f6', 'blue': '#3b82f6',
            'كحلي': '#1e3a8a', 'navy': '#1e3a8a',
            'أخضر': '#10b981', 'green': '#10b981',
            'أصفر': '#eab308', 'yellow': '#eab308',
            'رمادي': '#64748b', 'gray': '#64748b',
            'بيج': '#d4b895', 'beige': '#d4b895',
            'بني': '#78350f', 'brown': '#78350f',
            'وردي': '#ec4899', 'pink': '#ec4899',
            'بنفسجي': '#8b5cf6', 'purple': '#8b5cf6'
        };
        return map[colorName.toLowerCase().trim()] || '#d4af37';
    }

    /**
     * إظهار أو إخفاء عمود المعاينة الحية لتوفير أقصى مساحة ممكنة للجدول
     */
    function toggleBpPreviewColumn(forceState) {
        const grid = document.getElementById('bpMainLayoutGrid');
        const sidebar = document.getElementById('bpSidebarCol');
        const toggleBtn = document.getElementById('bpTogglePreviewBtn');
        const iconEl = document.getElementById('bpPreviewToggleIcon');
        const textEl = document.getElementById('bpPreviewToggleText');

        if (!grid || !sidebar) return;

        let shouldBeVisible;
        if (typeof forceState === 'boolean') {
            shouldBeVisible = forceState;
        } else {
            // التبديل بين الظهور والإخفاء
            shouldBeVisible = sidebar.classList.contains('hidden');
        }

        if (shouldBeVisible) {
            sidebar.classList.remove('hidden');
            grid.classList.remove('preview-hidden');
            if (toggleBtn) toggleBtn.classList.add('active');
            if (iconEl) iconEl.textContent = '👁️‍🗨️';
            if (textEl) textEl.textContent = 'المعاينة الحية: ظاهرة';
            if (typeof setStore === 'function') setStore('bayan_bp_preview_visible', 'true');
            // رسم المعاينة فور إظهارها
            renderBpPreview(true);
        } else {
            sidebar.classList.add('hidden');
            grid.classList.add('preview-hidden');
            if (toggleBtn) toggleBtn.classList.remove('active');
            if (iconEl) iconEl.textContent = '👁️';
            if (textEl) textEl.textContent = 'المعاينة الحية: مخفية';
            if (typeof setStore === 'function') setStore('bayan_bp_preview_visible', 'false');
        }
    }

    /**
     * توليد المعاينة الحية لملصقات الباركود في الحاوية الجانبية
     */
    function renderBpPreview(forceRender = false) {
        const previewContainer = document.getElementById('bpLivePreviewWrapper');
        if (!previewContainer) return;

        // إذا كانت المعاينة الحية مخفية ولم يُطلب فرض الرسم، نتجاوز المعالجة لتوفير موارد المتصفح
        const sidebar = document.getElementById('bpSidebarCol');
        if (!forceRender && sidebar && sidebar.classList.contains('hidden')) {
            return;
        }

        if (bpQueue.length === 0) {
            previewContainer.innerHTML = `
                <div style="padding: 40px 10px; text-align: center; color: #64748b;">
                    <div style="font-size: 2.2rem; margin-bottom: 6px;">🏷️</div>
                    <div style="font-weight: 800; font-size: 0.88rem;">المعاينة الحية فارغة</div>
                    <div style="font-size: 0.75rem; margin-top: 2px;">أضف أصنافاً للقائمة لمعاينة شكل الملصق الحراري</div>
                </div>`;
            return;
        }

        readBpSettingsFromUI();
        const currentShopName = getMerchantStoreName() || bpCurrentSettings.shopName || '';
        bpCurrentSettings.shopName = currentShopName;

        // نحسب أبعاد العرض والارتفاع للمعاينة (التحويل من mm إلى px بنسبة تقريبية للشاشة)
        const scale = 3.6; // معامل تحويل العرض لشاشة الـ Preview
        const previewW = Math.round(bpCurrentSettings.width * scale);
        const previewH = Math.round(bpCurrentSettings.height * scale);

        // نعرض عينة من الأصناف المختارة (أول 3 ملصقات على الأكثر كمعاينة بصرية واقعية)
        const sampleItems = bpQueue.slice(0, 3);
        let previewHtml = '';

        sampleItems.forEach((item, sIdx) => {
            const variantText = (typeof window.formatBarcodeVariantLabel === 'function')
                ? window.formatBarcodeVariantLabel(item.size, item.color)
                : [item.color, item.size].filter(Boolean).join(' ');
            const priceFormatted = (parseFloat(item.price) || 0).toFixed(2);

            previewHtml += `
                <div class="bp-live-sticker" style="width: ${previewW}px; min-height: ${previewH}px; height: auto; padding: 6px;">
                    ${(bpCurrentSettings.showShopName && currentShopName) ? `<div class="bp-stk-shop" style="font-weight:900; font-size: 14.5px; letter-spacing: 0.4px;">${currentShopName}</div>` : ''}
                    <div style="width: 100%; border-bottom: 1.8px solid #000000; margin: 1px 0 2px 0;"></div>
                    ${bpCurrentSettings.showItemName ? `<div class="bp-stk-item" style="font-weight:900; font-size: 16px; margin: 0 0 2px 0; line-height: 1.1;" title="${item.name}">${item.name}</div>` : ''}
                    <div style="flex: 1; display: flex; align-items: center; justify-content: center; width: 100%;">
                        <svg id="bp-preview-svg-${sIdx}" class="bp-stk-barcode-svg"></svg>
                    </div>
                    <div class="bp-stk-bottom-row" style="font-weight:900; align-items: baseline;">
                        ${bpCurrentSettings.showVariant && variantText ? `<div class="bp-stk-variant" style="font-weight:900; font-size: 14.5px;"><bdi>${variantText}</bdi></div>` : '<div></div>'}
                        ${bpCurrentSettings.showPrice ? `<div class="bp-stk-price" style="font-weight:900; font-size: 17.5px;">${priceFormatted}</div>` : ''}
                    </div>
                </div>
            `;
        });

        if (bpQueue.length > 3) {
            previewHtml += `<div style="font-size: 0.75rem; color: #94a3b8; font-weight: 800;">+ ${bpQueue.length - 3} ملصقات إضافية بالقائمة...</div>`;
        }

        previewContainer.innerHTML = previewHtml;

        // رسم الـ SVG لكل ملصق عينة
        sampleItems.forEach((item, sIdx) => {
            const svgEl = document.getElementById(`bp-preview-svg-${sIdx}`);
            if (svgEl && window.JsBarcode) {
                try {
                    window.JsBarcode(svgEl, item.barcode, {
                        format: "CODE128",
                        width: bpCurrentSettings.barcodeWidth,
                        height: bpCurrentSettings.barcodeHeight,
                        displayValue: bpCurrentSettings.showBarcodeText,
                        fontSize: bpCurrentSettings.fontSize,
                        font: "Segoe UI, Arial, sans-serif",
                        fontOptions: "bold",
                        textMargin: 1,
                        margin: 2
                    });
                } catch (e) {
                    console.warn("Preview JsBarcode error:", e);
                }
            }
        });
    }

    /**
     * تنفيذ الطباعة المباشرة لملصقات الباركود باستخدام دالة الطباعة المركزية المعتمدة
     * (executePrinting) لضمان تطابق شكل وحجم وتنسيق الملصق 100% مع الطبعة المعتمدة
     */
    /**
     * تنفيذ الطباعة لملصقات الباركود أو تيكت السعر المختصر
     * يفتح نافذة الاختيار للمستخدم (باركود كامل أو تيكت سعر فقط)
     */
    function printBarcodeQueue() {
        if (bpQueue.length === 0) {
            if (typeof showToast === 'function') showToast("⚠️ قائمة طباعة الباركود فارغة!", "warning");
            return;
        }

        let totalStickers = 0;
        bpQueue.forEach(x => { totalStickers += (parseInt(x.copies, 10) || 1); });
        if (totalStickers === 0) {
            if (typeof showToast === 'function') showToast("⚠️ يرجى تحديد عدد نسخ أكبر من صفر!", "warning");
            return;
        }

        readBpSettingsFromUI();
        persistMergedBpSettings();

        openBpPrintChoiceModal();
    }

    function openBpPrintChoiceModal() {
        const modal = document.getElementById('bpPrintChoiceModal');
        if (modal) {
            modal.classList.remove('hidden');
            modal.style.display = 'flex';
        } else {
            confirmBpPrint('standard');
        }
    }

    function closeBpPrintChoiceModal() {
        const modal = document.getElementById('bpPrintChoiceModal');
        if (modal) {
            modal.classList.add('hidden');
            modal.style.display = 'none';
        }
    }

    function openBpPriceTagOrientationModal() {
        closeBpPrintChoiceModal();
        const modal = document.getElementById('bpPriceTagOrientationModal');
        if (modal) {
            modal.classList.remove('hidden');
            modal.style.display = 'flex';
        } else {
            confirmBpPrint('price_only_horizontal');
        }
    }

    function closeBpPriceTagOrientationModal() {
        const modal = document.getElementById('bpPriceTagOrientationModal');
        if (modal) {
            modal.classList.add('hidden');
            modal.style.display = 'none';
        }
    }

    function backToBpPrintChoiceModal() {
        closeBpPriceTagOrientationModal();
        openBpPrintChoiceModal();
    }

    function confirmBpPrint(mode = 'standard', currencyChoice = '') {
        closeBpPrintChoiceModal();
        closeBpPriceTagOrientationModal();

        // تحويل عناصر القائمة المجهزة إلى الصيغة المعتمدة لدوال الطباعة
        const targets = bpQueue.map(item => ({
            name: item.name,
            size: item.size || '',
            color: item.color || '',
            code: item.code || item.barcode,
            barcode: item.barcode,
            price: parseFloat(item.price) || 0,
            copies: parseInt(item.copies, 10) || 1
        }));

        if (mode === 'price_only' || mode === 'price_only_horizontal') {
            if (typeof window.executePriceTagPrinting === 'function') {
                window.executePriceTagPrinting(targets, 1, 'horizontal', currencyChoice);
            } else if (typeof executePriceTagPrinting === 'function') {
                executePriceTagPrinting(targets, 1, 'horizontal', currencyChoice);
            } else {
                if (typeof showToast === 'function') showToast("⚠️ دالة طباعة تيكت السعر غير متاحة!", "error");
            }
        } else if (mode === 'price_only_vertical') {
            if (typeof window.executePriceTagPrinting === 'function') {
                window.executePriceTagPrinting(targets, 1, 'vertical', currencyChoice);
            } else if (typeof executePriceTagPrinting === 'function') {
                executePriceTagPrinting(targets, 1, 'vertical', currencyChoice);
            } else {
                if (typeof showToast === 'function') showToast("⚠️ دالة طباعة تيكت السعر غير متاحة!", "error");
            }
        } else {
            if (typeof window.executePrinting === 'function') {
                window.executePrinting(targets, 1);
            } else if (typeof executePrinting === 'function') {
                executePrinting(targets, 1);
            } else {
                if (typeof showToast === 'function') showToast("⚠️ دالة طباعة الباركود غير متاحة حالياً!", "error");
            }
        }
    }

    /**
     * إضافة كافة أصناف المخزن دفعة واحدة للقائمة
     */
    function addAllInventoryToBpQueue() {
        const prods = ((typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB : [])
            .filter(p => p && !p.isDeleted);
        if (prods.length === 0) {
            if (typeof showToast === 'function') showToast("⚠️ المخزن فارغ!", "warning");
            return;
        }

        const doAddAll = () => {
            const itemsToAdd = [];
            let zeroSkipped = 0;
            prods.forEach(p => {
                if (p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
                    p.variants.forEach((v, idx) => {
                        const vPrice = parseFloat(v.price) || parseFloat(p.price) || 0;
                        const vStock = getBpVariantStock(v);
                        if (vStock <= 0) {
                            zeroSkipped++;
                            return;
                        }
                        const vBarcode = ensureBpVariantBarcode(p, v);
                        itemsToAdd.push({
                            productId: p.id,
                            name: p.name,
                            variantId: idx,
                            size: v.size || '',
                            color: v.color || '',
                            barcode: vBarcode,
                            price: vPrice,
                            stock: vStock,
                            copies: vStock,
                            isMaster: false
                        });
                    });
                } else {
                    const pStock = getBpProductStock(p);
                    if (pStock <= 0) {
                        zeroSkipped++;
                        return;
                    }
                    itemsToAdd.push({
                        productId: p.id,
                        name: p.name,
                        variantId: null,
                        size: p.size || '',
                        color: p.color || '',
                        barcode: ensureBpProductBarcode(p),
                        price: parseFloat(p.price) || 0,
                        stock: pStock,
                        copies: pStock,
                        isMaster: true
                    });
                }
            });

            if (itemsToAdd.length === 0) {
                if (typeof showToast === 'function') showToast("⚠️ لا توجد أي أصناف أو مقاسات برصيد أكبر من صفر في المخزن!", "warning");
                return;
            }

            addBulkItemsToQueue(itemsToAdd);
            if (typeof showToast === 'function') {
                const skipNote = zeroSkipped > 0 ? ` (تم تخطي ${zeroSkipped} عنصر بدون رصيد)` : '';
                showToast(`✅ تمت إضافة (${itemsToAdd.length}) ملصق للأصناف المتوفرة برصيد${skipNote}`, "success");
            }
            if (typeof window.forceElectronWebContentsFocus === 'function') {
                window.forceElectronWebContentsFocus();
            } else if (typeof restorePosFocusAfterModal === 'function') {
                restorePosFocusAfterModal();
            }
        };

        if (typeof showCustomAlert === 'function') {
            showCustomAlert({
                type: 'question',
                titleText: 'طباعة باركود لكافة أصناف المخزن',
                msg: `هل تريد إضافة كافة أصناف المخزن المتوفرة برصيد متاح (<b>${prods.length}</b> صنف بمقاساتهم) إلى قائمة طباعة الباركود؟`,
                confirmText: 'نعم، إضافة الكل',
                cancelText: 'تراجع',
                showCancel: true,
                onConfirm: doAddAll
            });
        } else if (confirm(`هل تريد إضافة كافة أصناف المخزن المتوفرة برصيد متاح (${prods.length} صنف بمقاساتهم) إلى قائمة طباعة الباركود؟`)) {
            doAddAll();
        }
    }

    /**
     * التهيئة الشاملة لقسم طباعة الباركود عند فتحه
     */
    function initBarcodePrintSection() {
        loadBpSettings();
        updateBpQueueUI();
        populateBpFilters();

        // تطبيق حالة إظهار/إخفاء المعاينة الحية (الافتراضي: مخفية لتوسيع مساحة العمل)
        let savedPreview = false;
        try {
            const raw = (typeof getStore === 'function' ? getStore('bayan_bp_preview_visible') : null);
            savedPreview = raw === 'true' || raw === true;
        } catch (e) { }
        toggleBpPreviewColumn(savedPreview);

        // إغلاق القائمة المنسدلة للبحث عند النقر خارجها (محمي بحارس لمنع تسريب وتراكم المستمعات)
        if (!window._barcodeDocClickBound) {
            window._barcodeDocClickBound = true;
            document.addEventListener('click', function (e) {
                const dropdown = document.getElementById('bpSearchResultsDropdown');
                const searchWrap = document.querySelector('.bp-search-input-wrap');
                if (dropdown && searchWrap && !searchWrap.contains(e.target)) {
                    dropdown.classList.remove('active');
                }
            });
        }

        // اختصارات الكيبورد داخل قسم طباعة الباركود
        if (!window._bpKeydownBound) {
            window._bpKeydownBound = true;
            document.addEventListener('keydown', function (e) {
                const sec = document.getElementById('barcode-print-section');
                if (!sec || sec.classList.contains('hidden')) return;

                if (e.key === 'Escape') {
                    const modal = document.getElementById('bpVariantModal');
                    if (modal && !modal.classList.contains('hidden')) {
                        closeBpVariantModal();
                        return;
                    }
                    const dropdown = document.getElementById('bpSearchResultsDropdown');
                    if (dropdown && dropdown.classList.contains('active')) {
                        dropdown.classList.remove('active');
                    }
                }
            });
        }

        // تركيز المؤشر في خانة البحث تلقائياً
        setTimeout(() => {
            const el = document.getElementById('bpSearchInput');
            if (el) {
                el.focus();
                el.select();
            }
        }, 120);
    }

    // ============================================================
    // تصدير الدوال إلى النطاق العام (window) لتتفاعل مع الـ HTML
    // تصدير الدوال إلى النطاق العام (window) لتتفاعل مع الـ HTML
    window.initBarcodePrintSection = initBarcodePrintSection;

    async function bpLabelPngBlob() {
        const sticker = document.querySelector('.bp-live-sticker');
        if (!sticker) return null;
        const svg = sticker.querySelector('svg');
        const shop = (sticker.querySelector('.bp-stk-shop') || {}).textContent || '';
        const bottom = (sticker.querySelector('.bp-stk-bottom-row') || {}).textContent || '';
        const canvas = document.createElement('canvas');
        canvas.width = 600; canvas.height = 320;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0,0,600,320);
        ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.strokeRect(4,4,592,312);
        ctx.fillStyle = '#000'; ctx.textAlign = 'center';
        ctx.font = '900 34px Arial'; ctx.fillText(shop, 300, 48);
        ctx.fillRect(30, 62, 540, 3);
        if (svg) {
            let xml = new XMLSerializer().serializeToString(svg); if (!xml.includes('xmlns=')) xml = xml.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
            const img = new Image();
            await new Promise((res) => { img.onload = res; img.onerror = res; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml); });
            ctx.drawImage(img, 60, 80, 480, 160);
        }
        ctx.font = '900 36px Arial'; ctx.fillText(bottom.trim().replace(/\s+/g,'  '), 300, 292);
        return new Promise(res => canvas.toBlob(res, 'image/png'));
    }
    async function downloadBpLabel() {
        const blob = await bpLabelPngBlob();
        if (!blob) { if (typeof showToast==='function') showToast('أضف صنفاً للمعاينة أولاً','warning'); return; }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = 'bayan-label.png'; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    async function shareBpLabel() {
        const blob = await bpLabelPngBlob();
        if (!blob) { if (typeof showToast==='function') showToast('أضف صنفاً للمعاينة أولاً','warning'); return; }
        const file = new File([blob], 'bayan-label.png', { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: 'ملصق بيان' });
        } else { downloadBpLabel(); }
    }
    window.downloadBpLabel = downloadBpLabel;
    window.shareBpLabel = shareBpLabel;
    window.toggleBpPreviewColumn = toggleBpPreviewColumn;
    window.getMerchantStoreName = getMerchantStoreName;
    window.onBpSearchInput = onBpSearchInput;
    window.onBpQuickFilterChange = onBpQuickFilterChange;
    window.resetBpQuickFilters = resetBpQuickFilters;
    window.onBpSearchKeyDown = onBpSearchKeyDown;
    window.populateBpFilters = populateBpFilters;
    window.onBpSelectProduct = onBpSelectProduct;
    window.onBpPresetChange = onBpPresetChange;
    window.saveBpSettings = saveBpSettings;
    window.readBpSettingsFromUI = readBpSettingsFromUI;
    window.renderBpPreview = renderBpPreview;
    window.printBarcodeQueue = printBarcodeQueue;
    window.openBpPrintChoiceModal = openBpPrintChoiceModal;
    window.closeBpPrintChoiceModal = closeBpPrintChoiceModal;
    window.openBpPriceTagOrientationModal = openBpPriceTagOrientationModal;
    window.closeBpPriceTagOrientationModal = closeBpPriceTagOrientationModal;
    window.backToBpPrintChoiceModal = backToBpPrintChoiceModal;
    window.confirmBpPrint = confirmBpPrint;
    window.clearBpQueue = clearBpQueue;
    window.clearBpQueueSilently = clearBpQueueSilently;
    window.hasBpQueueItems = hasBpQueueItems;
    window.getBpQueueCount = getBpQueueCount;
    window.setUniformCopiesForAll = setUniformCopiesForAll;
    window.setCopiesFromCurrentStock = setCopiesFromCurrentStock;
    window.addAllInventoryToBpQueue = addAllInventoryToBpQueue;
    window.removeBpQueueItem = removeBpQueueItem;
    window.updateBpItemCopies = updateBpItemCopies;

    // دوال نافذة المقاسات المنبثقة
    window.closeBpVariantModal = closeBpVariantModal;
    window.confirmBpModalSelectedVariants = confirmBpModalSelectedVariants;
    window.addAllVariantsOfCurrentModal = addAllVariantsOfCurrentModal;
    window.addMasterBarcodeOfCurrentModal = addMasterBarcodeOfCurrentModal;
    window.toggleBpModalSelectAll = toggleBpModalSelectAll;
    window.onBpVariantModalRowCheckboxChange = onBpVariantModalRowCheckboxChange;

})(window);
