/**
 * ====================================================================
 * BAYAN POS - BARCODE ENGINE & FAST SCAN-AND-ADD (js/barcode.js)
 * ====================================================================
 * محرك الباركود الذكي والمسح السريع المتطور:
 * 1. دعم كامل لأجهزة قراءة الباركود اللاسلكية والسلكية (HID Scanners).
 * 2. قياس سرعة الإدخال الفائقة (<50ms بين الأحرف) لتمييز السكانر عن الكتابة اليدوية.
 * 3. مطابقة دقيقة وفورية بنسبة 100% لباركود الـ Variant (مقاس ولون) قبل الصنف الأب.
 * 4. إضافة تلقائية فورية ومباشرة في جداول الشاشات الأربعة المستهدفة حصراً:
 *    - 🛒 شاشة البيع (Sales POS)
 *    - 📦 شاشة الشراء (Purchases)
 *    - ⚖️ شاشة تسوية المخزون (Stock Adjustments)
 *    - 🚚 شاشة تحويل المخازن (Warehouse Transfers)
 * 5. استبعاد كامل لشاشات المرتجعات، سندات القبض، والصرف، والتقارير.
 * 6. إصدار صوت تأكيد (Beep 1800Hz) عند النجاح، وصوت خطأ (Beep 350Hz) مع تنبيه "باركود غير مسجل" عند الفشل.
 * 7. دعم مسح الباركود بالكاميرا (Offline Camera Scanner).
 * 8. إدارة التركيز التلقائي الذكي (Auto-Focus Management).
 * ====================================================================
 */

const BayanBarcode = (function () {
    'use strict';

    // متغيرات التقاط الباركود من لوحة المفاتيح والسكانر
    let buffer = '';
    let lastKeyTime = 0;
    let keyIntervals = [];
    const SCAN_THRESHOLD_MS = 50; // الفارق الزمني الأقصى بين ضغطات مفاتيح السكانر
    let isListening = false;
    let scanCallback = null;

    // قفل الحماية من القراءة المزدوجة وتصفية لواحق السكانر (CR/LF)
    let lastScanTime = 0;
    let lastScanCode = '';
    let lastSuccessfulScanTime = 0;
    const SCAN_COOLDOWN_MS = 400; // منع القراءة المزدوجة لنفس الباركود خلال 400ms

    // متغيرات الكاميرا والصوت (Web Audio API Synth)
    let videoStream = null;
    let cameraAnimationId = null;
    let audioCtx = null;

    function getAudioContext() {
        if (!audioCtx) {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (AudioContextClass) {
                audioCtx = new AudioContextClass();
            }
        }
        if (audioCtx && audioCtx.state === 'suspended') {
            audioCtx.resume().catch(e => console.warn('AudioContext resume blocked:', e));
        }
        return audioCtx;
    }

    /**
     * تشغيل نغمة صوتية محلياً (Web Audio API)
     * @param {boolean} success نغمة نجاح أو نغمة خطأ
     */
    function playBeep(success = true) {
        try {
            const ctx = getAudioContext();
            if (!ctx) return;

            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            osc.connect(gain);
            gain.connect(ctx.destination);

            if (success) {
                // نغمة نجاح واضحة وقصيرة (1800Hz)
                osc.type = 'sine';
                osc.frequency.setValueAtTime(1800, ctx.currentTime);
                gain.gain.setValueAtTime(0.25, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.12);

                osc.start(ctx.currentTime);
                osc.stop(ctx.currentTime + 0.12);
            } else {
                // نغمة خطأ منخفضة ومميزة (350Hz)
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(350, ctx.currentTime);
                gain.gain.setValueAtTime(0.35, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);

                osc.start(ctx.currentTime);
                osc.stop(ctx.currentTime + 0.35);
            }
        } catch (e) {
            console.warn('⚠️ تعذر تشغيل النغمة الصوتية:', e);
        }
    }

    /**
     * التحقق من سلامة نص الباركود
     */
    function validate(barcode) {
        if (!barcode || typeof barcode !== 'string') {
            return { isValid: false, message: 'الباركود فارغ' };
        }

        const trimmed = barcode.trim();
        if (trimmed.length < 2 || trimmed.length > 60) {
            return { isValid: false, message: 'طول الباركود يجب أن يكون بين 2 و 60 رمزاً' };
        }

        // فحص الرموز غير المقبولة
        if (/[\x00-\x1F\x7F]/.test(trimmed)) {
            return { isValid: false, message: 'الباركود يحتوي على رموز غير صالحة' };
        }

        return { isValid: true, barcode: trimmed, message: 'باركود صالح' };
    }

    /**
     * فحص تكرار الباركود في قاعدة البيانات
     */
    function isDuplicate(barcode, excludeProductId = null) {
        if (!barcode) return false;
        const targetBc = String(barcode).trim();
        const list = (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB : [];

        return list.some(p => {
            if (excludeProductId && String(p.id) === String(excludeProductId)) return false;
            if (String(p.barcode || '').trim() === targetBc) return true;
            if (p.variants && Array.isArray(p.variants)) {
                if (p.variants.some(v => String(v.barcode || '').trim() === targetBc)) return true;
            }
            return false;
        });
    }

    let _barcodeIndexMap = null;
    let _lastIndexedListRef = null;
    let _lastIndexedListLength = 0;

    function invalidateBarcodeIndex() {
        _barcodeIndexMap = null;
        _lastIndexedListRef = null;
        _lastIndexedListLength = 0;
    }

    /**
     * ⚡ تحديث فوري وموجه لصنف محدد وتشكيلاته داخل فهرس الباركود (Incremental Update - O(1))
     * يمنع إعادة مسح كامل المنتجات (50 ألف صنف) ويضمن بقاء الاستجابة فائقة السرعة
     */
    function updateProductInBarcodeIndex(product) {
        if (!_barcodeIndexMap || !product) return;
        if (product.barcode) {
            const b = String(product.barcode).trim();
            if (b) _barcodeIndexMap.set(b, { product, variant: null, unit: null, matchType: 'parent' });
        }
        if (product.code) {
            const c = String(product.code).trim();
            if (c) _barcodeIndexMap.set(c, { product, variant: null, unit: null, matchType: 'parent' });
        }
        if (product.units && Array.isArray(product.units)) {
            for (let k = 0; k < product.units.length; k++) {
                const u = product.units[k];
                if (u && u.unitBarcode) {
                    const ub = String(u.unitBarcode).trim();
                    if (ub) _barcodeIndexMap.set(ub, { product, variant: null, unit: u, matchType: 'unit' });
                }
            }
        }
        if (product.variants && Array.isArray(product.variants)) {
            for (let j = 0; j < product.variants.length; j++) {
                const v = product.variants[j];
                if (v && v.barcode) {
                    const vb = String(v.barcode).trim();
                    if (vb) _barcodeIndexMap.set(vb, { product, variant: v, unit: null, matchType: 'variant' });
                }
            }
        }
    }

    function getBarcodeIndex(list) {
        if (_barcodeIndexMap && _lastIndexedListRef === list && _lastIndexedListLength === list.length) {
            return _barcodeIndexMap;
        }
        const index = new Map();
        for (let i = 0; i < list.length; i++) {
            const p = list[i];
            if (!p) continue;
            // 1. باركود وكود الصنف الأساسي
            if (p.barcode) {
                const b = String(p.barcode).trim();
                if (b && !index.has(b)) index.set(b, { product: p, variant: null, unit: null, matchType: 'parent' });
            }
            if (p.code) {
                const c = String(p.code).trim();
                if (c && !index.has(c)) index.set(c, { product: p, variant: null, unit: null, matchType: 'parent' });
            }
            // 2. باركود الوحدات المتعددة
            if (p.units && Array.isArray(p.units)) {
                for (let k = 0; k < p.units.length; k++) {
                    const u = p.units[k];
                    if (u && u.unitBarcode) {
                        const ub = String(u.unitBarcode).trim();
                        if (ub) index.set(ub, { product: p, variant: null, unit: u, matchType: 'unit' });
                    }
                }
            }
            // 3. باركود التشكيلات (المقاسات والألوان) - أعلى أولوية
            if (p.variants && Array.isArray(p.variants)) {
                for (let j = 0; j < p.variants.length; j++) {
                    const v = p.variants[j];
                    if (v && v.barcode) {
                        const vb = String(v.barcode).trim();
                        if (vb) index.set(vb, { product: p, variant: v, unit: null, matchType: 'variant' });
                    }
                }
            }
        }
        _barcodeIndexMap = index;
        _lastIndexedListRef = list;
        _lastIndexedListLength = list.length;
        return index;
    }

    /**
     * البحث الدقيق 100% عن الصنف أو الـ Variant بواسطة الباركود
     * الأولوية المطلقة لباركود التشكيلات (المقاس واللون) عبر فهرس O(1) المباشر
     */
    function findProductAndVariantByBarcode(scannedBarcode) {
        if (!scannedBarcode) return null;
        const clean = String(scannedBarcode).trim();
        if (!clean) return null;

        const list = (typeof productsDB !== 'undefined' && Array.isArray(productsDB))
            ? productsDB
            : ((typeof getStore === 'function') ? (getStore('bayan_products') || []) : []);

        const idx = getBarcodeIndex(list);
        let found = idx.get(clean) || null;
        if (!found && window.BayanSQLite && window.BayanSQLite.db) {
            try {
                let stmt = window.BayanSQLite.db.prepare("SELECT raw_json FROM products WHERE barcode = ? OR CAST(id AS TEXT) = ? OR json_extract(raw_json, '$.code') = ? LIMIT 1");
                stmt.bind([clean, clean, clean]);
                let p = null;
                if (stmt.step()) {
                    const raw = stmt.get()[0];
                    if (raw) p = JSON.parse(raw);
                }
                stmt.free();

                if (p) {
                    if (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) {
                        if (!productsDB.some(x => x.id === p.id)) productsDB.push(p);
                    }
                    let matchedVar = null;
                    let matchedUnit = null;
                    if (p.variants && Array.isArray(p.variants)) {
                        matchedVar = p.variants.find(v => v && String(v.barcode || '').trim() === clean) || null;
                    }
                    if (!matchedVar && p.units && Array.isArray(p.units)) {
                        matchedUnit = p.units.find(u => u && String(u.unitBarcode || '').trim() === clean) || null;
                    }
                    found = {
                        product: p,
                        variant: matchedVar,
                        unit: matchedUnit,
                        matchType: matchedVar ? 'variant' : (matchedUnit ? 'unit' : 'parent')
                    };
                    if (idx) idx.set(clean, found);
                }
            } catch(e) {}
        }
        return found;
    }

    /**
     * تحديد الشاشة النشطة حالياً لتوجيه الصنف للجدول المناسب
     * (مقتصرة حصرياً على: البيع، الشراء، التسوية، تحويل المخزن، وكارت الصنف)
     */
    function getActiveScanTarget() {
        // 1. شاشة تحويل المخزن (إذا كان مودال التحويل مفتوحاً أو حقل البحث نشط)
        const activeElem = document.activeElement;
        if (activeElem && (activeElem.id === 'transferProductSearch' || (typeof activeElem.closest === 'function' && activeElem.closest('#transferModal')))) {
            return 'transfer';
        }
        const transferModal = document.getElementById('transferModal');
        if (transferModal && !transferModal.classList.contains('hidden')) {
            return 'transfer';
        }

        // 2. كارت الصنف (إذا كانت نافذة إضافة/تعديل صنف مفتوحة)
        const productModal = document.getElementById('newItemModal') || document.getElementById('productModal');
        if (productModal && !productModal.classList.contains('hidden') && productModal.style.display !== 'none') {
            return 'productModal';
        }

        // 3. التحقق من التبويب النشط الرئيسي المعروض بالواجهة
        const activeSection = document.querySelector('.section-view:not(.hidden)');
        if (!activeSection) return null;

        const secId = activeSection.id;
        if (secId === 'sales-section') return 'sales';
        if (secId === 'purchase-section') return 'purchase';
        if (secId === 'sales-return-section') return 'salesReturn';
        if (secId === 'purchase-return-section') return 'purchaseReturn';
        if (secId === 'adjustment-section') return 'adjustment';

        return null;
    }

    /**
     * تنظيف حقل البحث وإعادة التركيز
     */
    function clearAndFocusSearch(inputId) {
        const el = document.getElementById(inputId);
        if (el) {
            el.value = '';
            el.focus();
        }
    }

    /**
     * تحليل وفك تشفير باركود الموازين الإلكترونية (EAN-13 Scale Barcode Parser)
     * يدعم فك شفرة الباركودات مثل 2000003002207
     * @param {string} cleanCode
     * @returns {object|null}
     */
    function parseScaleBarcode(cleanCode) {
        if (!cleanCode || typeof cleanCode !== 'string') return null;
        cleanCode = cleanCode.trim();
        if (cleanCode.length !== 13 || !/^\d{13}$/.test(cleanCode)) return null;

        const s = typeof getBarcodeLabelSettings === 'function' ? getBarcodeLabelSettings() : {
            scaleEnabled: true,
            scalePrefix: '2',
            scaleType: 'weight',
            scalePluLength: 6,
            scaleValueLength: 5
        };

        if (s.scaleEnabled === false) return null;

        const prefix = String(s.scalePrefix || '2').trim();
        if (!cleanCode.startsWith(prefix)) return null;

        const pluLen = parseInt(s.scalePluLength, 10) || 6;
        const valLen = parseInt(s.scaleValueLength, 10) || 5;
        const prefLen = prefix.length;

        // استخراج كود الصنف
        const rawPlu = cleanCode.substring(prefLen, prefLen + pluLen);
        const pluInt = parseInt(rawPlu, 10);
        const pluStr = isNaN(pluInt) ? rawPlu : String(pluInt);

        // استخراج قيمة الوزن أو السعر
        const rawVal = cleanCode.substring(prefLen + pluLen, prefLen + pluLen + valLen);
        const numVal = parseFloat(rawVal) || 0;

        // البحث عن الصنف المطابق بكود الميزان أو كود النظام أو الكود الداخلي أو المعرف
        if (typeof productsDB === 'undefined' || !Array.isArray(productsDB)) return null;

        const product = productsDB.find(p => {
            if (p.scalePlu && (String(p.scalePlu).trim() === pluStr || String(p.scalePlu).trim() === rawPlu)) return true;
            if (p.sysCode && (String(p.sysCode).trim() === pluStr || String(p.sysCode).trim() === rawPlu)) return true;
            if (p.code && (String(p.code).trim() === pluStr || String(p.code).trim() === rawPlu)) return true;
            if (p.id && (String(p.id).trim() === pluStr || String(p.id).trim() === rawPlu)) return true;
            if (p.barcode && (String(p.barcode).trim() === pluStr || String(p.barcode).trim() === rawPlu)) return true;
            return false;
        });

        if (!product) return null;

        let weight = 0;
        let totalPrice = 0;
        const unitPrice = parseFloat(product.price) || 0;

        if (s.scaleType === 'price') {
            totalPrice = numVal / 100;
            weight = unitPrice > 0 ? parseFloat((totalPrice / unitPrice).toFixed(3)) : 1;
        } else {
            weight = numVal / 1000;
            totalPrice = parseFloat((weight * unitPrice).toFixed(2));
        }

        return {
            isScale: true,
            product: product,
            plu: pluStr,
            rawPlu: rawPlu,
            weight: weight,
            unitPrice: unitPrice,
            totalPrice: totalPrice
        };
    }

    /**
     * المعالج المركزي لمسح الباركود والإضافة المباشرة للجداول
     * @param {string} code 
     * @param {string} source 
     */
    function handleScan(code, source = 'hardware_scanner') {
        const valRes = validate(code);
        if (!valRes.isValid) {
            playBeep(false);
            if (typeof showToast === 'function') showToast(valRes.message, 'warning');
            return;
        }

        const cleanCode = valRes.barcode;

        // فحص قفل الحماية من القراءة المزدوجة اللحظية
        const now = performance.now();
        if (cleanCode === lastScanCode && (now - lastScanTime) < SCAN_COOLDOWN_MS) {
            console.warn(`⚠️ [BayanBarcode Engine] تم حظر قراءة مزدوجة مكررة للباركود: "${cleanCode}" (${Math.round(now - lastScanTime)}ms)`);
            return;
        }
        lastScanTime = now;
        lastScanCode = cleanCode;
        lastSuccessfulScanTime = now;

        console.log(`📡 [BayanBarcode Engine] Scanned: "${cleanCode}" from source: ${source}`);

        // إذا كان هناك Callback مخصص مفعل
        if (typeof scanCallback === 'function') {
            playBeep(true);
            scanCallback(cleanCode, source);
            return;
        }

        const targetScreen = getActiveScanTarget();
        if (!targetScreen) {
            console.log('ℹ️ المسح في شاشة غير مستهدفة للإضافة المباشرة.');
            return;
        }

        // معالجة خاصة لكارت الصنف
        if (targetScreen === 'productModal') {
            const activeEl = document.activeElement;
            if (activeEl && activeEl.classList.contains('var-barcode-input')) {
                activeEl.value = cleanCode;
                playBeep(true);
                if (typeof showToast === 'function') showToast('✅ تم ملء باركود التشكيلة', 'success');
                return;
            }
            const bcInp = document.getElementById('newItemBarcode') || document.getElementById('productBarcode');
            if (bcInp) {
                const curEditId = typeof currentEditingProductId !== 'undefined' ? currentEditingProductId : null;
                if (isDuplicate(cleanCode, curEditId)) {
                    playBeep(false);
                    if (typeof showToast === 'function') showToast('⚠️ هذا الباركود مستخدم بالفعل لصنف آخر!', 'error');
                } else {
                    bcInp.value = cleanCode;
                    playBeep(true);
                    if (typeof showToast === 'function') showToast('✅ تم ملء الباركود في كارت الصنف', 'success');
                }
            }
            return;
        }

        // ⚖️ فحص باركود موازين الوزن الإلكترونية (Scale Barcodes)
        const scaleMatch = parseScaleBarcode(cleanCode);
        if (scaleMatch) {
            if (targetScreen === 'sales') {
                const proceedScaleSales = () => {
                    let added = false;
                    if (typeof completeAddToCart === 'function') {
                        added = completeAddToCart(scaleMatch.product, null, null, scaleMatch.weight, scaleMatch.unitPrice);
                    } else if (typeof addToCart === 'function') {
                        added = (addToCart(scaleMatch.product.id, null, null, scaleMatch.weight) !== false);
                    }
                    if (added !== false) {
                        playBeep(true);
                        if (typeof showToast === 'function') {
                            showToast(`⚖️ [ميزان] +${scaleMatch.weight} كجم ${scaleMatch.product.name} (${scaleMatch.totalPrice} ج.م)`, 'success');
                        }
                    }
                    clearAndFocusSearch('productSearch');
                };
                if (typeof window.checkProductExpiryForPOS === 'function' && !window.checkProductExpiryForPOS(scaleMatch.product, { onProceed: proceedScaleSales })) {
                    clearAndFocusSearch('productSearch');
                    return;
                }
                proceedScaleSales();
                return;
            } else if (targetScreen === 'purchase') {
                if (typeof addToPurchaseCart === 'function') {
                    addToPurchaseCart(scaleMatch.product.id, null, null, null);
                    const pRows = document.getElementById('purchaseTableBody')?.rows || [];
                    if (pRows.length > 0) {
                        const lastQtyInp = pRows[pRows.length - 1].querySelector('.purchase-qty-input') || pRows[pRows.length - 1].querySelector('input[type=number]');
                        if (lastQtyInp) {
                            lastQtyInp.value = scaleMatch.weight;
                            if (typeof updatePurchaseTotals === 'function') updatePurchaseTotals();
                        }
                    }
                }
                playBeep(true);
                if (typeof showToast === 'function') {
                    showToast(`⚖️ [توريد ميزان] +${scaleMatch.weight} كجم ${scaleMatch.product.name}`, 'success');
                }
                clearAndFocusSearch('purchaseSearch');
                return;
            }
        }

        // البحث الدقيق عن الصنف أو الـ Variant
        const match = findProductAndVariantByBarcode(cleanCode);

        // 🚨 إذا كان الباركود غير مسجل إطلاقاً
        if (!match) {
            playBeep(false);
            if (typeof showToast === 'function') {
                showToast(`⚠️ باركود غير مسجل: (${cleanCode})`, 'error');
            }
            // لا يتم إضافة أي بيانات خاطئة أو تقريبية
            return;
        }

        const product = match.product;
        const variant = match.variant;
        const unit = match.unit;

        // ══════════════════════════════════════════════════════════
        // 1. شاشة المبيعات (Sales POS)
        // ══════════════════════════════════════════════════════════
        if (targetScreen === 'sales') {
            const proceedDirectSales = () => {
                if (variant) {
                    let added = false;
                    if (typeof completeAddToCart === 'function') {
                        added = completeAddToCart(product, null, variant);
                    } else if (typeof addToCart === 'function') {
                        added = (addToCart(product.id, null, variant) !== false);
                    }
                    if (added !== false) {
                        playBeep(true);
                        const vDetails = (variant.size ? `مقاس: ${variant.size}` : '') + (variant.color ? ` - لون: ${variant.color}` : '');
                        if (typeof showToast === 'function') {
                            showToast(`✅ [مسح سريع] +1 ${product.name} (${vDetails})`, 'success');
                        }
                    }
                    clearAndFocusSearch('productSearch');
                    return;
                } else if (unit) {
                    let added = false;
                    if (typeof completeAddToCart === 'function') {
                        added = completeAddToCart(product, unit, null);
                    }
                    if (added !== false) {
                        playBeep(true);
                        if (typeof showToast === 'function') {
                            showToast(`✅ [مسح سريع] +1 ${product.name} (${unit.unitName})`, 'success');
                        }
                    }
                    clearAndFocusSearch('productSearch');
                    return;
                } else {
                    const isVariantsAllowed = !document.body.classList.contains('bayan-variants-disabled');
                    if (isVariantsAllowed && product.variants && Array.isArray(product.variants) && product.variants.length > 0) {
                        if (typeof showVariantSelectionModal === 'function') {
                            showVariantSelectionModal(product, 'sales');
                        }
                        playBeep(true);
                    } else {
                        let added = false;
                        if (typeof completeAddToCart === 'function') {
                            added = completeAddToCart(product, null, null);
                        } else if (typeof addToCart === 'function') {
                            added = (addToCart(product.id) !== false);
                        }
                        if (added !== false) {
                            playBeep(true);
                            if (typeof showToast === 'function') {
                                showToast(`✅ [مسح سريع] +1 ${product.name}`, 'success');
                            }
                        }
                    }
                    clearAndFocusSearch('productSearch');
                    return;
                }
            };
            if (typeof window.checkProductExpiryForPOS === 'function' && !window.checkProductExpiryForPOS(product, { onProceed: proceedDirectSales })) {
                clearAndFocusSearch('productSearch');
                return;
            }
            proceedDirectSales();
            return;
        }

        // ══════════════════════════════════════════════════════════
        // 2. شاشة المشتريات والتوريد (Purchases)
        // ══════════════════════════════════════════════════════════
        if (targetScreen === 'purchase') {
            if (variant) {
                if (typeof addToPurchaseCart === 'function') {
                    addToPurchaseCart(product.id, null, null, variant);
                }
                playBeep(true);
                const vDetails = (variant.size ? `مقاس: ${variant.size}` : '') + (variant.color ? ` - لون: ${variant.color}` : '');
                if (typeof showToast === 'function') {
                    showToast(`✅ [توريد سريع] +1 ${product.name} (${vDetails})`, 'success');
                }
                clearAndFocusSearch('purchaseSearch');
                return;
            } else if (unit) {
                if (typeof addToPurchaseCart === 'function') {
                    addToPurchaseCart(product.id, unit, null, null);
                }
                playBeep(true);
                if (typeof showToast === 'function') {
                    showToast(`✅ [توريد سريع] +1 ${product.name} (${unit.unitName})`, 'success');
                }
                clearAndFocusSearch('purchaseSearch');
                return;
            } else {
                const isVariantsAllowed = !document.body.classList.contains('bayan-variants-disabled');
                if (isVariantsAllowed && product.variants && Array.isArray(product.variants) && product.variants.length > 0) {
                    if (typeof showVariantSelectionModal === 'function') {
                        showVariantSelectionModal(product, 'purchase');
                    }
                    playBeep(true);
                } else {
                    if (typeof addToPurchaseCart === 'function') {
                        addToPurchaseCart(product.id);
                    }
                    playBeep(true);
                    if (typeof showToast === 'function') {
                        showToast(`✅ [توريد سريع] +1 ${product.name}`, 'success');
                    }
                }
                clearAndFocusSearch('purchaseSearch');
                return;
            }
        }

        // ══════════════════════════════════════════════════════════
        // 3. شاشة تسوية المخزون (Stock Adjustments)
        // ══════════════════════════════════════════════════════════
        if (targetScreen === 'adjustment') {
            const isVariantsAllowed = !document.body.classList.contains('bayan-variants-disabled');
            if (isVariantsAllowed && product.variants && Array.isArray(product.variants) && product.variants.length > 0 && !variant) {
                if (typeof showVariantSelectionModal === 'function') {
                    showVariantSelectionModal(product, 'adj');
                }
                playBeep(true);
                clearAndFocusSearch('adjSearch');
                return;
            }

            if (!window.adjCart) window.adjCart = [];

            const vSize = variant ? (variant.size || '') : '';
            const vColor = variant ? (variant.color || '') : '';
            const pId = product.id;

            // البحث عن صنف مطابق بالجدول لزيادة الكمية
            const existing = window.adjCart.find(it =>
                it.id === pId &&
                ((it.size || it.selectedSize || '') === vSize) &&
                ((it.color || it.selectedColor || '') === vColor)
            );

            if (existing) {
                existing.qty = (parseFloat(existing.qty) || 0) + 1;
            } else {
                const vPrice = (typeof window.getEffectiveAdjustmentPrice === 'function')
                    ? window.getEffectiveAdjustmentPrice(product, variant, unit)
                    : (variant ? (parseFloat(variant.cost) || parseFloat(product.cost) || 0) : (parseFloat(product.cost) || 0));
                const vStock = variant && variant.stock !== undefined ? variant.stock : (parseFloat(product.stock) || 0);
                const factor = unit ? (parseFloat(unit.factor) || 1) : 1;

                window.adjCart.push({
                    ...product,
                    id: product.id,
                    name: product.name,
                    code: (variant && variant.barcode) ? variant.barcode : ((unit && unit.unitBarcode) ? unit.unitBarcode : (product.code || product.id)),
                    selectedSize: vSize,
                    selectedColor: vColor,
                    size: vSize,
                    color: vColor,
                    stock: vStock,
                    qty: 1,
                    price: vPrice,
                    notes: '',
                    unitFactor: factor,
                    selectedUnit: unit || null
                });
            }

            if (typeof renderAdjTable === 'function') renderAdjTable();
            playBeep(true);
            const vDetails = variant ? ` (${vSize ? 'مقاس: ' + vSize : ''}${vColor ? ' - لون: ' + vColor : ''})` : (unit ? ` (${unit.unitName})` : '');
            if (typeof showToast === 'function') {
                showToast(`✅ [تسوية سريعة] +1 ${product.name}${vDetails}`, 'success');
            }
            clearAndFocusSearch('adjSearch');
            return;
        }

        // ══════════════════════════════════════════════════════════
        // 4. شاشة تحويل المخازن (Warehouse Transfers)
        // ══════════════════════════════════════════════════════════
        if (targetScreen === 'transfer') {
            const isVariantsAllowed = !document.body.classList.contains('bayan-variants-disabled');
            if (isVariantsAllowed && product.variants && Array.isArray(product.variants) && product.variants.length > 0 && !variant) {
                if (typeof showVariantSelectionModal === 'function') {
                    showVariantSelectionModal(product, 'transfer');
                }
                playBeep(true);
                clearAndFocusSearch('transferProductSearch');
                return;
            }

            if (!window.transferItemsBatch) window.transferItemsBatch = [];

            const vSize = variant ? (variant.size || '') : '';
            const vColor = variant ? (variant.color || '') : '';
            const pId = product.id;

            const fromWh = (document.getElementById('transferFrom')?.value || 'المخزن الرئيسي').trim();
            let currentWhStock = 0;
            if (variant) {
                currentWhStock = window.FashionStockEngine
                    ? window.FashionStockEngine.getVariantStock(variant, fromWh)
                    : (parseFloat(variant.warehouseStocks?.[fromWh]) || 0);
            } else {
                currentWhStock = window.FashionStockEngine
                    ? window.FashionStockEngine.getProductStock(product, fromWh)
                    : (parseFloat(product.warehouseStocks?.[fromWh]) || 0);
            }
            const pendingBase = (typeof window.getPendingTransferBaseQty === 'function')
                ? window.getPendingTransferBaseQty(product.id, product.name, vSize, vColor, fromWh)
                : 0;
            currentWhStock = Math.max(0, currentWhStock - pendingBase);

            const existing = window.transferItemsBatch.find(it =>
                it.id === pId &&
                ((it.size || it.selectedSize || '') === vSize) &&
                ((it.color || it.selectedColor || '') === vColor)
            );
            const currentBatchQty = existing ? (parseFloat(existing.qty) || 0) : 0;

            if (currentWhStock <= 0 || (currentBatchQty + 1) > currentWhStock) {
                playBeep(false);
                const vDetails = variant ? ` (${vSize ? 'مقاس: ' + vSize : ''}${vColor ? ' - لون: ' + vColor : ''})` : '';
                if (typeof showToast === 'function') {
                    showToast(`🚫 لا يمكن التحويل: رصيد الصنف [${product.name}${vDetails}] في مخزن (${fromWh}) هو (${currentWhStock}) فقط!`, 'error');
                }
                clearAndFocusSearch('transferProductSearch');
                return;
            }

            if (existing) {
                existing.qty = (parseFloat(existing.qty) || 0) + 1;
            } else {
                const effPrice = (typeof window.getEffectiveTransferPrice === 'function')
                    ? window.getEffectiveTransferPrice(product, variant)
                    : (variant ? (parseFloat(variant.cost) || parseFloat(product.cost) || 0) : (parseFloat(product.cost) || 0));

                window.transferItemsBatch.push({
                    id: product.id,
                    name: product.name,
                    code: (variant && variant.barcode) ? variant.barcode : (product.code || product.id),
                    selectedSize: vSize,
                    selectedColor: vColor,
                    size: vSize,
                    color: vColor,
                    stock: currentWhStock,
                    sourceStock: currentWhStock,
                    qty: 1,
                    price: effPrice,
                    unitName: (unit && unit.unitName) ? unit.unitName : (product.unit || 'قطعة'),
                    unitFactor: (unit && unit.factor) ? (parseFloat(unit.factor) || 1) : 1
                });
            }

            if (typeof transferItemsBatch !== 'undefined') transferItemsBatch = window.transferItemsBatch;
            if (typeof renderTransferTable === 'function') renderTransferTable();
            playBeep(true);
            const vDetails = variant ? ` (${vSize ? 'مقاس: ' + vSize : ''}${vColor ? ' - لون: ' + vColor : ''})` : '';
            if (typeof showToast === 'function') {
                showToast(`✅ [تحويل سريع] +1 ${product.name}${vDetails}`, 'success');
            }
            clearAndFocusSearch('transferProductSearch');
            return;
        }

        // ══════════════════════════════════════════════════════════
        // 5. شاشة مرتجع المبيعات (Sales Returns)
        // ══════════════════════════════════════════════════════════
        if (targetScreen === 'salesReturn') {
            const isVariantsAllowed = !document.body.classList.contains('bayan-variants-disabled');
            if (isVariantsAllowed && product.variants && Array.isArray(product.variants) && product.variants.length > 0 && !variant) {
                if (typeof showVariantSelectionModal === 'function') {
                    showVariantSelectionModal(product, 'salesReturn');
                }
                playBeep(true);
                clearAndFocusSearch('returnProductSearch');
                return;
            }

            const vSize = variant ? (variant.size || '') : '';
            const vColor = variant ? (variant.color || '') : '';
            const pPrice = variant ? (parseFloat(variant.price) || parseFloat(product.price) || 0) : (parseFloat(product.price) || 0);

            if (typeof returnCart !== 'undefined' && Array.isArray(returnCart)) {
                const existing = returnCart.find(it =>
                    it.id === product.id &&
                    ((it.size || it.selectedSize || '') === vSize) &&
                    ((it.color || it.selectedColor || '') === vColor)
                );

                if (existing) {
                    existing.qty = (parseFloat(existing.qty) || 0) + 1;
                } else {
                    returnCart.push({
                        id: product.id,
                        name: product.name,
                        code: (variant && variant.barcode) ? variant.barcode : (product.code || product.id),
                        price: pPrice,
                        qty: 1,
                        maxQty: 9999,
                        selectedSize: vSize,
                        selectedColor: vColor,
                        selectedVariant: variant,
                        selectedUnit: unit,
                        unitFactor: unit ? (unit.factor || 1) : 1
                    });
                }

                if (typeof renderReturnCart === 'function') renderReturnCart();
                playBeep(true);
                const vDetails = variant ? ` (${vSize ? 'مقاس: ' + vSize : ''}${vColor ? ' - لون: ' + vColor : ''})` : '';
                if (typeof showToast === 'function') {
                    showToast(`✅ [مرتجع مبيعات] +1 ${product.name}${vDetails}`, 'success');
                }
                clearAndFocusSearch('returnProductSearch');
            }
            return;
        }

        // ══════════════════════════════════════════════════════════
        // 6. شاشة مرتجع المشتريات (Purchase Returns)
        // ══════════════════════════════════════════════════════════
        if (targetScreen === 'purchaseReturn') {
            const isVariantsAllowed = !document.body.classList.contains('bayan-variants-disabled');
            if (isVariantsAllowed && product.variants && Array.isArray(product.variants) && product.variants.length > 0 && !variant) {
                if (typeof showVariantSelectionModal === 'function') {
                    showVariantSelectionModal(product, 'purReturn');
                }
                playBeep(true);
                clearAndFocusSearch('purReturnProductSearch');
                return;
            }

            const vSize = variant ? (variant.size || '') : '';
            const vColor = variant ? (variant.color || '') : '';
            const pCost = variant ? (parseFloat(variant.cost) || parseFloat(product.cost) || 0) : (parseFloat(product.cost) || 0);

            if (typeof purReturnCart !== 'undefined' && Array.isArray(purReturnCart)) {
                const existing = purReturnCart.find(it =>
                    it.id === product.id &&
                    ((it.size || it.selectedSize || '') === vSize) &&
                    ((it.color || it.selectedColor || '') === vColor)
                );

                if (existing) {
                    existing.qty = (parseFloat(existing.qty) || 0) + 1;
                } else {
                    purReturnCart.push({
                        id: product.id,
                        name: product.name,
                        code: (variant && variant.barcode) ? variant.barcode : (product.code || product.id),
                        price: pCost,
                        qty: 1,
                        maxQty: 9999,
                        selectedSize: vSize,
                        selectedColor: vColor,
                        selectedVariant: variant,
                        selectedUnit: unit,
                        unitFactor: unit ? (unit.factor || 1) : 1
                    });
                }

                if (typeof renderPurReturnCart === 'function') renderPurReturnCart();
                playBeep(true);
                const vDetails = variant ? ` (${vSize ? 'مقاس: ' + vSize : ''}${vColor ? ' - لون: ' + vColor : ''})` : '';
                if (typeof showToast === 'function') {
                    showToast(`✅ [مرتجع شراء] +1 ${product.name}${vDetails}`, 'success');
                }
                clearAndFocusSearch('purReturnProductSearch');
            }
            return;
        }
    }

    /**
     * مستمع لوحة المفاتيح الفائق لمدخلات السكانر (Global KeyDown Listener)
     */
    function onGlobalKeyDown(e) {
        if (!e || typeof e.key !== 'string') return;

        // ⚡ تحرير فوري لخيط المعالجة: تجاوز المستمع بالكامل إذا كان المستخدم يكتب في حقل نصي عادي
        const activeElem = document.activeElement;
        const isTextInput = activeElem && (activeElem.tagName === 'INPUT' || activeElem.tagName === 'TEXTAREA') && !activeElem.readOnly;
        if (isTextInput && e.key !== 'Enter' && e.key !== 'Tab' && e.key !== 'Escape') {
            return;
        }

        // 🛡️ صمام أمان حاسم: إذا كان المستخدم يكتب في حقل كلمة سر أو داخل نافذة منبثقة/حوار، نتجاهل مستمع الباركود تماماً
        const isPasswordInput = activeElem && activeElem.tagName === 'INPUT' && activeElem.type === 'password';
        const isInsideModal = activeElem && !!activeElem.closest('.confirm-modal-overlay, .modal-overlay, #customPromptModal, #alertModal, #confirmModal, #loginModal, #userFormCard, #customViewModalOverlay, #financialVoucherModalOverlay, #notifyModal, #unitSelectionModal, #bayanVariantPickerOverlay');
        const modalPromptSelectors = '#customPromptModal, #alertModal, #confirmModal, #loginModal, #notifyModal, #customViewModalOverlay, #financialVoucherModalOverlay, #unitSelectionModal, #bayanVariantPickerOverlay';
        const hasOpenPromptModal = Array.from(document.querySelectorAll(modalPromptSelectors)).some(el => el && !el.classList.contains('hidden') && el.offsetParent !== null);
        const isPromptOrSettingsInput = activeElem && (activeElem.id === 'customPromptInput' || activeElem.id === 'userPinInput' || activeElem.id === 'trashSearchInput' || !!activeElem.closest('#settings-section'));

        if (isPasswordInput || isInsideModal || hasOpenPromptModal || isPromptOrSettingsInput) {
            buffer = '';
            keyIntervals = [];
            return;
        }

        const currentTime = performance.now();
        const timeDiff = currentTime - lastKeyTime;
        lastKeyTime = currentTime;

        const isStandardInput = activeElem && (
            activeElem.tagName === 'INPUT' ||
            activeElem.tagName === 'TEXTAREA' ||
            activeElem.isContentEditable
        );

        // عند الضغط على Enter أو Tab (إشارة اكتمال مسح السكانر)
        if (e.key === 'Enter' || e.key === 'Tab') {
            // تصفية أي Enter لاحقة ترسلها أجهزة السكانر (CR/LF suffix) خلال 350ms من المسح الناجح
            if (performance.now() - lastSuccessfulScanTime < 350) {
                e.preventDefault();
                e.stopPropagation();
                buffer = '';
                keyIntervals = [];
                return;
            }

            if (buffer.length >= 1) {
                // حساب متوسط الفارق الزمني بين الحروف
                const avgInterval = keyIntervals.length > 0
                    ? (keyIntervals.reduce((a, b) => a + b, 0) / keyIntervals.length)
                    : 100;

                // إذا كان التركيز داخل حقل إدخال عادي، يجب أن تكون سرعة الإدخال سريعة جداً كالسكانر (< 50ms) وبطول لا يقل عن 4 أحرف
                const isFastScanner = isStandardInput
                    ? (avgInterval < SCAN_THRESHOLD_MS && buffer.length >= 4)
                    : (avgInterval < SCAN_THRESHOLD_MS || buffer.length >= 8);

                const scanned = buffer.trim();
                buffer = '';
                keyIntervals = [];

                if (isFastScanner) {
                    e.preventDefault();
                    e.stopPropagation();
                    lastSuccessfulScanTime = performance.now();
                    handleScan(scanned, 'hardware_scanner');
                    return;
                } else if (!isStandardInput && scanned.length >= 1) {
                    // 🎯 حماية الأرقام والأكواد اليدوية (Numpad & Manual Codes like 72, 110, 2442)
                    // إذا لم يكن المستخدم داخل حقل إدخال وضغط Enter ومعه أرقام أو كود في البافر:
                    // نوجهه للشاشة النشطة (البيع أو الشراء) بدلاً من ابتلاعه وحذفه!
                    const target = getActiveScanTarget();
                    if (target === 'sales') {
                        e.preventDefault();
                        e.stopPropagation();
                        const pSearch = document.getElementById('productSearch');
                        if (pSearch) {
                            pSearch.value = scanned;
                            pSearch.focus();
                            if (typeof handleSearchEnter === 'function') {
                                handleSearchEnter(scanned, e);
                            }
                        } else {
                            handleScan(scanned, 'manual_keyboard');
                        }
                        return;
                    } else if (target === 'purchase') {
                        e.preventDefault();
                        e.stopPropagation();
                        const pSearch = document.getElementById('purchaseSearch');
                        if (pSearch) {
                            pSearch.value = scanned;
                            pSearch.focus();
                            if (typeof handlePurchaseSearchEnter === 'function') {
                                handlePurchaseSearchEnter(scanned, e);
                            }
                        } else {
                            handleScan(scanned, 'manual_keyboard');
                        }
                        return;
                    } else if (target) {
                        handleScan(scanned, 'manual_keyboard');
                        return;
                    }
                }
            }
            buffer = '';
            keyIntervals = [];
            return;
        }

        // تجميع أحرف الباركود
        if (e && e.key && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
            // 🛡️ إذا كان المستخدم يكتب في حقل إدخال عادي بسرعة يدوية عادية، نفرغ البافر فوراً لمنع التداخل
            if (isStandardInput && timeDiff > SCAN_THRESHOLD_MS) {
                buffer = '';
                keyIntervals = [];
            }
            if (timeDiff < SCAN_THRESHOLD_MS || buffer.length === 0) {
                buffer += e.key;
                if (buffer.length > 1) keyIntervals.push(timeDiff);
            } else if (timeDiff > 250) {
                // إعادة تعيين المخزن المؤقت عند التوقف الطويل
                buffer = e.key;
                keyIntervals = [];
            } else {
                buffer += e.key;
                keyIntervals.push(timeDiff);
            }
        }
    }

    /**
     * تشغيل مستمع أجهزة الباركود
     */
    function startHardwareListener(customCallback = null) {
        if (customCallback) scanCallback = customCallback;
        if (!isListening) {
            document.removeEventListener('keydown', onGlobalKeyDown, true);
            document.addEventListener('keydown', onGlobalKeyDown, true);
            isListening = true;
            console.log('📡 [BayanBarcode] تم تفعيل مستمع السكانر اللاسلكي والسلكي بنجاح');
        }
    }

    /**
     * إيقاف الاستماع
     */
    function stopHardwareListener() {
        if (isListening) {
            document.removeEventListener('keydown', onGlobalKeyDown, true);
            isListening = false;
            buffer = '';
            keyIntervals = [];
            console.log('🛑 [BayanBarcode] تم إيقاف مستمع الباركود');
        }
    }

    /**
     * تشغيل قراءة الباركود عبر الكاميرا (Offline Camera Scanner)
     */
    async function startCameraScanner(videoElementId = 'barcodeCameraVideo', canvasElementId = 'barcodeCameraCanvas') {
        const video = document.getElementById(videoElementId);
        const canvas = document.getElementById(canvasElementId);

        if (!video || !canvas) {
            console.error('❌ عناصر فيديو أو كانفاس الكاميرا غير موجودة في الصفحة');
            if (typeof showToast === 'function') showToast('⚠️ تعذر العثور على شاشة الكاميرا', 'error');
            return false;
        }

        try {
            stopCameraScanner();

            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }
            });

            videoStream = stream;
            video.srcObject = stream;
            await video.play();

            const ctx = canvas.getContext('2d', { willReadFrequently: true });

            const checkBarcodeFrame = () => {
                if (!videoStream || video.paused || video.ended) return;

                if (video.videoWidth > 0 && video.videoHeight > 0) {
                    canvas.width = video.videoWidth;
                    canvas.height = video.videoHeight;
                    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

                    if ('BarcodeDetector' in window) {
                        const detector = new window.BarcodeDetector();
                        detector.detect(canvas)
                            .then(barcodes => {
                                if (barcodes && barcodes.length > 0) {
                                    const detectedCode = barcodes[0].rawValue;
                                    stopCameraScanner();
                                    closeCameraModal();
                                    handleScan(detectedCode, 'camera');
                                } else {
                                    cameraAnimationId = requestAnimationFrame(checkBarcodeFrame);
                                }
                            })
                            .catch(() => {
                                cameraAnimationId = requestAnimationFrame(checkBarcodeFrame);
                            });
                    } else {
                        stopCameraScanner();
                        closeCameraModal();
                        if (typeof showToast === 'function') showToast('⚠️ متصفحك لا يدعم قراءة الباركود بالكاميرا', 'error');
                        console.error('BarcodeDetector API is not supported by this browser.');
                    }
                } else {
                    cameraAnimationId = requestAnimationFrame(checkBarcodeFrame);
                }
            };

            cameraAnimationId = requestAnimationFrame(checkBarcodeFrame);
            if (typeof showToast === 'function') showToast('📷 تم تشغيل الكاميرا لقراءة الباركود', 'info');
            return true;
        } catch (err) {
            console.error('❌ خطأ في تشغيل كاميرا الباركود:', err);
            if (typeof showToast === 'function') showToast('⚠️ تعذر الوصول إلى الكاميرا: ' + err.message, 'error');
            return false;
        }
    }

    function stopCameraScanner() {
        if (cameraAnimationId) {
            cancelAnimationFrame(cameraAnimationId);
            cameraAnimationId = null;
        }
        if (videoStream) {
            videoStream.getTracks().forEach(track => track.stop());
            videoStream = null;
        }
        const video = document.getElementById('barcodeCameraVideo');
        if (video) video.srcObject = null;
    }

    function openCameraModal() {
        const modal = document.getElementById('bayanCameraModal');
        if (!modal) return;
        modal.style.display = 'flex';
        modal.classList.remove('hidden');
        startCameraScanner();
    }

    function closeCameraModal() {
        const modal = document.getElementById('bayanCameraModal');
        if (modal) {
            modal.style.display = 'none';
            modal.classList.add('hidden');
        }
        stopCameraScanner();
    }

    function autoFocusActiveInput() {
        // 🛡️ صمام أمان حاسم: لا تسرق التركيز أبداً إذا كان المستخدم يركز أو يكتب في أي حقل إدخال
        const active = document.activeElement;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable)) {
            return;
        }
        // لا تسرق التركيز إذا كانت هناك أي نافذة منبثقة مفتوحة أو إذا كان المستخدم في قسم الإعدادات
        const modalSelector = '.confirm-modal-overlay, .modal-overlay, #customPromptModal, #alertModal, #confirmModal, #loginModal, #searchInvoiceModal, #newItemModal, #notifyModal, #unitSelectionModal';
        const hasOpenModal = Array.from(document.querySelectorAll(modalSelector)).some(el => {
            if (!el) return false;
            if (el.classList && el.classList.contains('hidden')) return false;
            return el.offsetParent !== null;
        });
        const isSettings = !!document.querySelector('#settings-section:not(.hidden)');
        if (hasOpenModal || isSettings) {
            return;
        }

        const target = getActiveScanTarget();
        if (target === 'sales') {
            const el = document.getElementById('productSearch');
            if (el && document.activeElement !== el) el.focus();
        } else if (target === 'purchase') {
            const el = document.getElementById('purchaseSearch');
            if (el && document.activeElement !== el) el.focus();
        } else if (target === 'adjustment') {
            const el = document.getElementById('adjSearch');
            if (el && document.activeElement !== el) el.focus();
        } else if (target === 'transfer') {
            const el = document.getElementById('transferProductSearch');
            if (el && document.activeElement !== el) el.focus();
        }
    }

    function init() {
        startHardwareListener();
        console.log('🚀 [BayanBarcode Engine Activated 100%]');
    }

    function isRecentScan() {
        return (performance.now() - lastSuccessfulScanTime) < 450;
    }

    return {
        init,
        playBeep,
        validate,
        isRecentScan,
        findProductAndVariantByBarcode,
        invalidateBarcodeIndex,
        updateProductInBarcodeIndex,
        parseScaleBarcode,
        getActiveScanTarget,
        handleScan,
        startHardwareListener,
        stopHardwareListener,
        startCameraScanner,
        stopCameraScanner,
        openCameraModal,
        closeCameraModal,
        autoFocusActiveInput
    };
})();

// تصدير عالمي
window.BayanBarcode = BayanBarcode;
window.isBayanRecentScan = () => (typeof BayanBarcode !== 'undefined' && typeof BayanBarcode.isRecentScan === 'function') ? BayanBarcode.isRecentScan() : false;

/**
 * المعالج الشامل والمباشر لباركودات مربعات البحث (Paste & Enter Auto-Dispatcher)
 * يعمل في كل الأقسام: بيع، شراء، تسوية، تحويل، مرتجع بيع، مرتجع شراء
 * @param {string} code 
 * @param {string} context ('sales' | 'purchase' | 'adj' | 'transfer' | 'salesReturn' | 'purReturn')
 * @returns {boolean} true إذا تم التعامل مع الباركود بنجاح
 */
window.dispatchSearchBarcode = function(code, context) {
    if (!code) return false;
    const clean = String(code).trim();
    if (!clean || clean.length < 3) return false;

    // البحث الدقيق بواسطة محرك الباركود
    let match = null;
    if (typeof BayanBarcode !== 'undefined' && typeof BayanBarcode.findProductAndVariantByBarcode === 'function') {
        match = BayanBarcode.findProductAndVariantByBarcode(clean);
    } else {
        const list = (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB : [];
        for (const p of list) {
            if (p.variants && Array.isArray(p.variants)) {
                const v = p.variants.find(x => x.barcode && String(x.barcode).trim() === clean);
                if (v) { match = { product: p, variant: v, matchType: 'variant' }; break; }
            }
        }
        if (!match) {
            for (const p of list) {
                if (String(p.barcode || '').trim() === clean || String(p.code || '').trim() === clean) {
                    match = { product: p, variant: null, matchType: 'parent' }; break;
                }
            }
        }
    }

    if (!match) return false;

    const product = match.product;
    const variant = match.variant;
    const unit = match.unit;

    const cleanSearchUI = (inputId, resultsId) => {
        const inp = document.getElementById(inputId);
        if (inp) inp.value = '';
        const res = document.getElementById(resultsId);
        if (res) {
            res.style.display = 'none';
            res.innerHTML = '';
            res.classList.remove('hidden');
        }
    };

    if (context === 'sales' && typeof window.checkProductExpiryForPOS === 'function' && !window.checkProductExpiryForPOS(product, {
        onProceed: () => window.dispatchSearchBarcode(clean, context)
    })) {
        cleanSearchUI('productSearch', 'searchResults');
        return true;
    }

    // 1. إذا كان الباركود دولي عام للموديل وله مقاسات وألوان:
    // تفتح نافذة المقاسات والألوان فوراً وتلقائياً دون عرض قائمة نتائج البحث
    const isBarcodeVariantsAllowed = !document.body.classList.contains('bayan-variants-disabled');
    if (isBarcodeVariantsAllowed && !variant && product.variants && Array.isArray(product.variants) && product.variants.length > 0) {
        if (context === 'sales') cleanSearchUI('productSearch', 'searchResults');
        else if (context === 'purchase') cleanSearchUI('purchaseSearch', 'purchaseSearchResults');
        else if (context === 'adj') cleanSearchUI('adjSearch', 'adjSearchResults');
        else if (context === 'transfer') cleanSearchUI('transferProductSearch', 'transferSearchResults');
        else if (context === 'salesReturn') cleanSearchUI('returnProductSearch', 'returnSearchResults');
        else if (context === 'purReturn') cleanSearchUI('purReturnProductSearch', 'purReturnSearchResults');

        if (typeof showVariantSelectionModal === 'function') {
            showVariantSelectionModal(product, context);
        }
        if (typeof BayanBarcode !== 'undefined') BayanBarcode.playBeep(true);
        return true;
    }

    // 2. إذا كان الباركود فريداً لمقاس ولون محدد:
    // ينزل فوراً في الفاتورة/الجدول بالمقاس واللون دون فتح أي نافذة
    const vSize = variant ? (variant.size || '') : '';
    const vColor = variant ? (variant.color || '') : '';
    const vDetails = variant ? ` (مقاس: ${vSize || '---'} - لون: ${vColor || '---'})` : '';

    if (context === 'sales') {
        cleanSearchUI('productSearch', 'searchResults');
        let added = false;
        const defU = (product.units && product.units.length > 0) ? (product.units.find(u => u.isBaseUnit) || product.units[0]) : null;
        if (variant) {
            if (typeof completeAddToCart === 'function') {
                added = completeAddToCart(product, defU, variant);
            } else if (typeof addToCart === 'function') {
                added = addToCart(product.id, defU, variant);
            }
        } else {
            if (typeof completeAddToCart === 'function') {
                added = completeAddToCart(product, unit || defU, null);
            } else if (typeof addToCart === 'function') {
                added = addToCart(product.id);
            }
        }
        // إذا فشلت الإضافة (مثل عدم توفر الرصيد أو رصيد صفر)، لا نطلق صوت النجاح ولا الإشعار الأخضر
        if (added !== false) {
            if (typeof BayanBarcode !== 'undefined') BayanBarcode.playBeep(true);
            if (typeof showToast === 'function') showToast(`✅ +1 ${product.name}${vDetails}`, 'success');
            return true;
        }
        return false;
    }

    // دالة مساعدة لمعايرة المقاسات والألوان وتوحيد القيم الافتراضية
    const cleanAttr = (typeof window.cleanAttr === 'function') ? window.cleanAttr : (val) => {
        const s = String(val || '').trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىي]/g, 'ي').replace(/\s+/g, ' ');
        if (!s || s === 'قياسي' || s === 'موحد' || s === 'عام' || s === '-') return '';
        return s;
    };
    const cSize = cleanAttr(vSize);
    const cColor = cleanAttr(vColor);
    const vBarcode = variant && variant.barcode ? String(variant.barcode).trim() : '';

    if (context === 'purchase') {
        cleanSearchUI('purchaseSearch', 'purchaseSearchResults');
        if (typeof addToPurchaseCart === 'function') {
            const uName = unit ? (unit.unitName || unit) : null;
            addToPurchaseCart(product.id, uName, null, null, variant);
        }
        if (typeof BayanBarcode !== 'undefined') BayanBarcode.playBeep(true);
        if (typeof showToast === 'function') showToast(`✅ [توريد] +1 ${product.name}${vDetails}`, 'success');
        return true;
    }

    if (context === 'adj') {
        cleanSearchUI('adjSearch', 'adjSearchResults');
        if (!window.adjCart) window.adjCart = [];
        const existing = window.adjCart.find(it => {
            if (vBarcode && String(it.code || '').trim() === vBarcode) return true;
            const isSame = (it.id === product.id || String(it.id) === String(product.id) || it.name === product.name);
            if (!isSame) return false;
            return cleanAttr(it.size || it.selectedSize || '') === cSize && cleanAttr(it.color || it.selectedColor || '') === cColor;
        });
        if (existing) {
            existing.qty = (parseFloat(existing.qty) || 0) + 1;
        } else {
            const activeWH = ((typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName) ? currentUser.warehouseName : 'المخزن الرئيسي').trim();
            let liveStock = 0;
            if (variant) {
                liveStock = window.FashionStockEngine
                    ? window.FashionStockEngine.getVariantStock(variant, activeWH)
                    : (parseFloat(variant.warehouseStocks?.[activeWH]) || 0);
            } else {
                liveStock = window.FashionStockEngine
                    ? window.FashionStockEngine.getProductStock(product, activeWH)
                    : (parseFloat(product.warehouseStocks?.[activeWH]) || 0);
            }

            const vPrice = (typeof window.getEffectiveAdjustmentPrice === 'function')
                ? window.getEffectiveAdjustmentPrice(product, variant, unit)
                : (variant ? (parseFloat(variant.cost) || parseFloat(product.cost) || 0) : (parseFloat(product.cost) || 0));
            window.adjCart.push({
                ...product,
                id: product.id,
                name: product.name,
                code: (variant && variant.barcode) ? variant.barcode : (product.code || product.id),
                selectedSize: vSize,
                selectedColor: vColor,
                size: vSize,
                color: vColor,
                stock: liveStock,
                qty: 1,
                price: vPrice,
                notes: '',
                unitFactor: unit ? (unit.factor || 1) : 1,
                selectedUnit: unit || null
            });
        }
        if (typeof renderAdjTable === 'function') renderAdjTable();
        if (typeof BayanBarcode !== 'undefined') BayanBarcode.playBeep(true);
        if (typeof showToast === 'function') showToast(`✅ [جرد وتسويه] +1 ${product.name}${vDetails}`, 'success');
        return true;
    }

    if (context === 'transfer') {
        cleanSearchUI('transferProductSearch', 'transferSearchResults');
        if (!window.transferItemsBatch) window.transferItemsBatch = [];
        const fromWh = (document.getElementById('transferFrom')?.value || 'المخزن الرئيسي').trim();
        let currentWhStock = 0;
        if (variant) {
            currentWhStock = window.FashionStockEngine
                ? window.FashionStockEngine.getVariantStock(variant, fromWh)
                : (parseFloat(variant.warehouseStocks?.[fromWh]) || 0);
        } else {
            currentWhStock = window.FashionStockEngine
                ? window.FashionStockEngine.getProductStock(product, fromWh)
                : (parseFloat(product.warehouseStocks?.[fromWh]) || 0);
        }
        const pendingBase = (typeof window.getPendingTransferBaseQty === 'function')
            ? window.getPendingTransferBaseQty(product.id, product.name, vSize, vColor, fromWh)
            : 0;
        currentWhStock = Math.max(0, currentWhStock - pendingBase);

        const existing = window.transferItemsBatch.find(it => {
            if (vBarcode && String(it.code || '').trim() === vBarcode) return true;
            const isSame = (it.id === product.id || String(it.id) === String(product.id) || it.name === product.name);
            if (!isSame) return false;
            return cleanAttr(it.size || it.selectedSize || '') === cSize && cleanAttr(it.color || it.selectedColor || '') === cColor;
        });

        // 🛡️ الحراسة التراكمية الفورية للتحويل المخزني
        let currentBatchBaseQty = 0;
        window.transferItemsBatch.forEach(it => {
            let isMatch = false;
            if (vBarcode && String(it.code || '').trim() === vBarcode) isMatch = true;
            if (!isMatch) {
                const isSame = (it.id === product.id || String(it.id) === String(product.id) || it.name === product.name);
                if (isSame && cleanAttr(it.size || it.selectedSize || '') === cSize && cleanAttr(it.color || it.selectedColor || '') === cColor) {
                    isMatch = true;
                }
            }
            if (isMatch) {
                const itFactor = parseFloat(it.unitFactor) || 1;
                currentBatchBaseQty += (parseFloat(it.qty) || 0) * itFactor;
            }
        });

        const newTransferFactor = (unit && unit.factor) ? (parseFloat(unit.factor) || 1) : 1;
        const totalRequestedTransferQty = currentBatchBaseQty + (1 * newTransferFactor);

        if (currentWhStock <= 0 || totalRequestedTransferQty > currentWhStock) {
            if (typeof BayanBarcode !== 'undefined') BayanBarcode.playBeep(false);
            if (typeof showToast === 'function') {
                const currDisplay = (currentBatchBaseQty / newTransferFactor).toFixed(2).replace(/\.?0+$/, '');
                showToast(`🚫 لا يمكن التحويل: متاح بمخزن (${fromWh}) للصنف [${product.name}${vDetails}] هو (${currentWhStock}) فقط، وموجود بقائمة التحويل حالياً (${currDisplay})!`, 'error', 5000);
            }
            return false;
        }

        if (existing) {
            existing.qty = (parseFloat(existing.qty) || 0) + 1;
        } else {
            const effPrice = (typeof window.getEffectiveTransferPrice === 'function')
                ? window.getEffectiveTransferPrice(product, variant)
                : (variant ? (parseFloat(variant.cost) || parseFloat(product.cost) || 0) : (parseFloat(product.cost) || 0));

            window.transferItemsBatch.push({
                id: product.id,
                name: product.name,
                code: (variant && variant.barcode) ? variant.barcode : (product.code || product.id),
                selectedSize: vSize,
                selectedColor: vColor,
                size: vSize,
                color: vColor,
                stock: currentWhStock,
                sourceStock: currentWhStock,
                qty: 1,
                price: effPrice,
                unitName: (unit && unit.unitName) ? unit.unitName : (product.unit || 'قطعة'),
                unitFactor: (unit && unit.factor) ? (parseFloat(unit.factor) || 1) : 1
            });
        }
        if (typeof transferItemsBatch !== 'undefined') transferItemsBatch = window.transferItemsBatch;
        if (typeof renderTransferTable === 'function') renderTransferTable();
        if (typeof BayanBarcode !== 'undefined') BayanBarcode.playBeep(true);
        if (typeof showToast === 'function') showToast(`✅ [تحويل] +1 ${product.name}${vDetails}`, 'success');
        return true;
    }

    if (context === 'salesReturn') {
        cleanSearchUI('returnProductSearch', 'returnSearchResults');
        const pPrice = variant ? (parseFloat(variant.price) || parseFloat(product.price) || 0) : (parseFloat(product.price) || 0);
        if (typeof returnCart !== 'undefined' && Array.isArray(returnCart)) {
            const existing = returnCart.find(it => {
                if (vBarcode && String(it.code || '').trim() === vBarcode) return true;
                const isSame = (it.id === product.id || String(it.id) === String(product.id) || it.name === product.name);
                if (!isSame) return false;
                return cleanAttr(it.size || it.selectedSize || '') === cSize && cleanAttr(it.color || it.selectedColor || '') === cColor;
            });
            if (existing) {
                existing.qty = (parseFloat(existing.qty) || 0) + 1;
            } else {
                returnCart.push({
                    id: product.id,
                    name: product.name,
                    code: (variant && variant.barcode) ? variant.barcode : (product.code || product.id),
                    price: pPrice,
                    qty: 1,
                    maxQty: 9999,
                    selectedSize: vSize,
                    selectedColor: vColor,
                    selectedVariant: variant,
                    selectedUnit: unit,
                    unitFactor: unit ? (unit.factor || 1) : 1
                });
            }
            if (typeof renderReturnCart === 'function') renderReturnCart();
            if (typeof BayanBarcode !== 'undefined') BayanBarcode.playBeep(true);
            if (typeof showToast === 'function') showToast(`✅ [مرتجع بيع] +1 ${product.name}${vDetails}`, 'success');
            return true;
        }
    }

    if (context === 'purReturn') {
        cleanSearchUI('purReturnProductSearch', 'purReturnSearchResults');
        const pCost = variant ? (parseFloat(variant.cost) || parseFloat(product.cost) || 0) : (parseFloat(product.cost) || 0);
        if (typeof purReturnCart !== 'undefined' && Array.isArray(purReturnCart)) {
            const existing = purReturnCart.find(it => {
                if (vBarcode && String(it.code || '').trim() === vBarcode) return true;
                const isSame = (it.id === product.id || String(it.id) === String(product.id) || it.name === product.name);
                if (!isSame) return false;
                return cleanAttr(it.size || it.selectedSize || '') === cSize && cleanAttr(it.color || it.selectedColor || '') === cColor;
            });
            if (existing) {
                existing.qty = (parseFloat(existing.qty) || 0) + 1;
            } else {
                purReturnCart.push({
                    id: product.id,
                    name: product.name,
                    code: (variant && variant.barcode) ? variant.barcode : (product.code || product.id),
                    price: pCost,
                    qty: 1,
                    maxQty: 9999,
                    selectedSize: vSize,
                    selectedColor: vColor,
                    selectedVariant: variant,
                    selectedUnit: unit,
                    unitFactor: unit ? (unit.factor || 1) : 1
                });
            }
            if (typeof renderPurReturnCart === 'function') renderPurReturnCart();
            if (typeof BayanBarcode !== 'undefined') BayanBarcode.playBeep(true);
            if (typeof showToast === 'function') showToast(`✅ [مرتجع شراء] +1 ${product.name}${vDetails}`, 'success');
            return true;
        }
    }

    return false;
};

// الاستماع الفوري لحدث اللصق (Paste Event) عبر كافة حقول البحث في الأقسام الستة
document.addEventListener('paste', function(e) {
    const target = e.target;
    if (!target) return;
    const id = target.id;
    let context = null;
    if (id === 'productSearch') context = 'sales';
    else if (id === 'purchaseSearch') context = 'purchase';
    else if (id === 'adjSearch') context = 'adj';
    else if (id === 'transferProductSearch') context = 'transfer';
    else if (id === 'returnProductSearch') context = 'salesReturn';
    else if (id === 'purReturnProductSearch') context = 'purReturn';

    if (context) {
        const pastedText = (e.clipboardData || window.clipboardData)?.getData('text');
        if (pastedText && pastedText.trim().length >= 3) {
            const handled = window.dispatchSearchBarcode(pastedText.trim(), context);
            if (handled) {
                e.preventDefault();
                e.stopPropagation();
                target.value = '';
            }
        }
    }
}, true);

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => BayanBarcode.init());
} else {
    BayanBarcode.init();
}
