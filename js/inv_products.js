// ============================================================
//  إدارة كروت الأصناف وإضافة وتعديل المنتجات (Products Management)
// ============================================================
async function saveNewItem(mode = 'save') {
    const isEdit = typeof currentEditingProductId !== 'undefined' && !!currentEditingProductId;
    if (isEdit && typeof checkPermission === 'function' && !checkPermission('stock_edit')) return false;
    if (!isEdit && typeof checkPermission === 'function' && !checkPermission('stock_add')) return false;

    const name = document.getElementById('newItemName').value;
    const price = parseFloat(document.getElementById('newItemPrice').value) || 0;
    const cost = parseFloat(document.getElementById('newItemCost').value) || 0;
    const wholesale = parseFloat(document.getElementById('newItemWholesale').value) || 0;
    const minPrice = parseFloat(document.getElementById('newItemMinPrice').value) || 0;
    const discount = parseFloat(document.getElementById('newItemDiscount').value) || 0;

    const sysCode = document.getElementById('newItemSysCode')?.value || '';
    let barcode = document.getElementById('newItemBarcode')?.value?.trim() || '';
    if (!barcode) {
        if (typeof generateVariantBarcode === 'function') {
            barcode = generateVariantBarcode('', '', 1);
        } else {
            barcode = '20' + String(Date.now()).slice(-8);
        }
        if (document.getElementById('newItemBarcode')) {
            document.getElementById('newItemBarcode').value = barcode;
        }
    }
    const code = document.getElementById('newItemCode')?.value?.trim() || '';
    const scalePlu = document.getElementById('newItemScalePlu')?.value?.trim() || '';
    const category = document.getElementById('newItemCategory')?.value || '';
    const brand = document.getElementById('newItemBrand')?.value?.trim() || '';
    const supplier = document.getElementById('newItemSupplier')?.value?.trim() || '';
    const shelf = document.getElementById('newItemShelf')?.value || '';

    let stock = parseFloat(document.getElementById('newItemStock').value) || 0;
    const minStock = parseFloat(document.getElementById('newItemMinStock').value) || 0;
    let productionDate = '';
    if (typeof window.getProductModalProductionDateValue === 'function') {
        const pdState = window.getProductModalProductionDateValue(true);
        if (pdState.invalid) {
            if (mode === 'silent') {
                showToast("⚠️ تاريخ الإنتاج المدخل غير صحيح!", "warning");
                return false;
            }
            return alert("⚠️ تاريخ الإنتاج المدخل غير صحيح، يرجى التأكد من اليوم والشهر والسنة.");
        }
        productionDate = pdState.iso || '';
    }
    if (typeof window.recalcProductExpiryFromInputs === 'function') {
        window.recalcProductExpiryFromInputs({ expandYear: true, preserveLegacyIfEmpty: true });
    }
    const shelfLifeValue = parseInt(document.getElementById('newItemShelfLifeValue')?.value, 10) || 0;
    const shelfLifeUnit = document.getElementById('newItemShelfLifeUnit')?.value || 'months';
    const expiry = document.getElementById('newItemExpiry')?.value || '';
    const notes = document.getElementById('newItemNotes').value;

    if (!name || price === 0) {
        if (mode === 'silent') {
            if (!name && !currentEditingProductId) return true;
            showToast("⚠️ يرجى إدخال اسم الصنف وسعر البيع للحفظ التلقائي", "warning");
            return false;
        }
        return alert("⚠️ يرجى إدخال اسم الصنف وسعر البيع على الأقل.");
    }

    if (price < cost || wholesale < cost) {
        if (mode === 'silent') {
            showToast("❌ تعذر الحفظ التلقائي: سعر البيع أقل من التكلفة!", "error");
            return false;
        }
        if (price < cost) return alert("❌ خطأ: سعر البيع القطاعي أقل من سعر التكلفة!");
        if (wholesale < cost) return alert("❌ خطأ: سعر بيع الجملة أقل من سعر التكلفة!");
    }

    // تعميم الأسعار اختياري وليس إجبارياً: يُسمح بحرية كاملة لكل مقاس أن يحمل سعراً وتكلفة مستقلة

    const activeProductId = (typeof currentEditingProductId !== 'undefined' && currentEditingProductId) ? currentEditingProductId : null;

    // 🛑 فهرس الباركودات فائق السرعة O(1) لفحص التكرار لحظياً دون استهلاك المعالج
    const existingBarcodesMap = new Map();
    if (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) {
        for (let idx = 0; idx < productsDB.length; idx++) {
            const p = productsDB[idx];
            if (!p || (activeProductId && (p.id === activeProductId || String(p.id) === String(activeProductId)))) continue;
            if (p.barcode) existingBarcodesMap.set(String(p.barcode).trim(), p);
            if (p.code) existingBarcodesMap.set(String(p.code).trim(), p);
            if (p.units && Array.isArray(p.units)) {
                for (let u = 0; u < p.units.length; u++) {
                    if (p.units[u].unitBarcode) existingBarcodesMap.set(String(p.units[u].unitBarcode).trim(), p);
                }
            }
            if (p.variants && Array.isArray(p.variants)) {
                for (let v = 0; v < p.variants.length; v++) {
                    if (p.variants[v].barcode) existingBarcodesMap.set(String(p.variants[v].barcode).trim(), p);
                }
            }
        }
    }

    // فحص أمان صارم: منع تكرار الباركود الأساسي
    if (barcode) {
        const cleanBc = String(barcode).trim();
        const duplicateProduct = existingBarcodesMap.get(cleanBc);

        if (duplicateProduct) {
            const errorMsg = `⚠️ تنبيه أمان: الباركود (${cleanBc}) مسجل مسبقاً للصنف "${duplicateProduct.name}"!\nيرجى استخدام باركود مختلف لمنع تضارب الأصناف في الكاشير.`;
            if (mode === 'silent') {
                showToast(errorMsg, "error");
                return false;
            }
            if (typeof showCustomAlert === 'function') {
                showCustomAlert({
                    type: 'error',
                    titleText: '⚠️ تكرار في الباركود',
                    msg: errorMsg
                });
            } else {
                alert(errorMsg);
            }
            return false;
        }
    }

    const units = [];
    const rows = document.getElementById('productUnitsTableBody')?.rows || [];
    for (let i = 0; i < rows.length; i++) {
        const unitSelect = rows[i].cells[0].querySelector('select');
        if (!unitSelect) continue;

        const bQty = parseFloat(rows[i].cells[1].querySelector('input').value) || 1;
        const sQty = parseFloat(rows[i].cells[2].querySelector('input').value) || 1;
        const cLabel = rows[i].querySelector('.u-cost-label');

        const rawUnitVal = (unitSelect.value || '').trim();
        const safeUnitName = (!rawUnitVal || rawUnitVal.toLowerCase() === '[object object]') ? 'قطعة' : rawUnitVal;

        units.push({
            unitName: safeUnitName,
            base_qty: bQty,
            sub_unit_quantity: sQty,
            factor: bQty / sQty,
            wholesale: parseFloat(rows[i].cells[3].querySelector('input').value) || 0,
            price: parseFloat(rows[i].cells[4].querySelector('input').value) || 0,
            cost: cLabel ? parseFloat(cLabel.innerText) : 0,
            isDefaultSale: rows[i].cells[6].querySelector('input').checked,
            isDefaultPurchase: rows[i].cells[7].querySelector('input').checked,
            unitBarcode: rows[i].cells[8].querySelector('input').value
        });
    }

    // تجميع مصفوفة المقاسات والألوان إن وجدت مع ضمان وجود باركود فريد لكل تشكيلة
    const existingProduct = (typeof currentEditingProductId !== 'undefined' && currentEditingProductId)
        ? productsDB.find(p => p.id === currentEditingProductId)
        : null;

    const activeWH = (typeof FashionStockEngine !== 'undefined' && typeof FashionStockEngine.resolveWarehouse === 'function')
        ? FashionStockEngine.resolveWarehouse()
        : ((typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName)
            ? currentUser.warehouseName
            : (typeof getStore === 'function' ? getStore('activeWarehouse') : 'المخزن الرئيسي') || 'المخزن الرئيسي');

    // تجميع مصفوفة المقاسات والألوان إن وجدت مع ضمان وجود باركود فريد لكل تشكيلة والاحتفاظ بأرصدة المخازن
    const variants = [];
    const vRows = document.getElementById('productVariantsTableBody')?.rows || [];
    // فحص ما إذا كانت كافة صفوف التشكيلات تمتلك نفس السعر ولم تُخصص لكل مقاس على حدة
    let allVRowsSamePrice = true;
    let firstRowPrice = null;
    let allVRowsSameWs = true;
    let firstRowWs = null;
    let allVRowsSameCost = true;
    let firstRowCost = null;

    for (let j = 0; j < vRows.length; j++) {
        const pInp = vRows[j].querySelector('.var-price-input');
        const wInp = vRows[j].querySelector('.var-ws-input');
        const cInp = vRows[j].querySelector('.var-cost-input');

        const curP = pInp ? parseFloat(pInp.value) : null;
        if (curP !== null && !isNaN(curP)) {
            if (firstRowPrice === null) firstRowPrice = curP;
            else if (Math.abs(curP - firstRowPrice) > 0.01) allVRowsSamePrice = false;
        }

        const curWs = wInp ? parseFloat(wInp.value) : null;
        if (curWs !== null && !isNaN(curWs)) {
            if (firstRowWs === null) firstRowWs = curWs;
            else if (Math.abs(curWs - firstRowWs) > 0.01) allVRowsSameWs = false;
        }

        const curCost = cInp ? parseFloat(cInp.value) : null;
        if (curCost !== null && !isNaN(curCost)) {
            if (firstRowCost === null) firstRowCost = curCost;
            else if (Math.abs(curCost - firstRowCost) > 0.01) allVRowsSameCost = false;
        }
    }

    // 🛡️ فحص أمني: منع تكرار نفس المقاس واللون في جدول التشكيلات لتفادي تضارب الباركود وتشتت الرصيد
    const seenVariantKeys = new Set();
    for (let k = 0; k < vRows.length; k++) {
        const szInp = vRows[k].querySelector('.var-size-input');
        const clInp = vRows[k].querySelector('.var-color-input');
        const checkSz = szInp ? szInp.value.trim() : '';
        const checkCl = clInp ? clInp.value.trim() : '';
        if (checkSz || checkCl) {
            const normKey = `${checkSz.toLowerCase()}___${checkCl.toLowerCase()}`;
            if (seenVariantKeys.has(normKey)) {
                if (typeof showCustomAlert === 'function') {
                    showCustomAlert({
                        type: 'warning',
                        titleText: '⚠️ تشكيلة مكررة',
                        msg: `عذراً، المقاس "<b>${checkSz || 'عام'}</b>" واللون "<b>${checkCl || 'عام'}</b>" مكرر أكثر من مرة في جدول التشكيلات!<br>يرجى دمج الكميات في صف واحد لحماية دقة الجرد والباركود.`
                    });
                } else if (typeof showToast === 'function') {
                    showToast(`⚠️ تنبيه: المقاس (${checkSz || 'عام'}) واللون (${checkCl || 'عام'}) مكرر في جدول التشكيلات! يرجى دمج الكميات في صف واحد.`, 'warning');
                } else {
                    alert(`⚠️ المقاس (${checkSz}) واللون (${checkCl}) مكرر في جدول التشكيلات! يرجى دمجهما.`);
                }
                return;
            }
            seenVariantKeys.add(normKey);
        }
    }

    for (let i = 0; i < vRows.length; i++) {
        const sizeInp = vRows[i].querySelector('.var-size-input');
        const colorInp = vRows[i].querySelector('.var-color-input');
        const barcodeInp = vRows[i].querySelector('.var-barcode-input');
        const stockInp = vRows[i].querySelector('.var-stock-input');
        const priceInp = vRows[i].querySelector('.var-price-input');
        const wsInp = vRows[i].querySelector('.var-ws-input');
        const costInp = vRows[i].querySelector('.var-cost-input');

        const vSize = sizeInp ? sizeInp.value.trim() : '';
        const vColor = colorInp ? colorInp.value.trim() : '';
        let vBarcode = barcodeInp ? barcodeInp.value.trim() : '';
        const vStock = stockInp ? parseFloat(stockInp.value) || 0 : 0;

        if (vSize || vColor || vBarcode) {
            if (!vBarcode) {
                if (typeof generateVariantBarcode === 'function') {
                    vBarcode = generateVariantBarcode(vSize, vColor, i + 1);
                } else {
                    vBarcode = `20${String(Date.now()).slice(-6)}${i + 1}`;
                }
                if (barcodeInp) barcodeInp.value = vBarcode;
            }

            // البحث عن التشكيلة المطابقة في بيانات الصنف السابقة للاحتفاظ بأرصدتها في كل مخزن
            let vWarehouseStocks = {};
            const cleanAttr = (typeof window.cleanAttr === 'function') ? window.cleanAttr : (val) => {
                if (!val && val !== 0) return '';
                return String(val).trim().toLowerCase()
                    .replace(/[أإآ]/g, 'ا')
                    .replace(/ة/g, 'ه')
                    .replace(/[ىي]/g, 'ي')
                    .replace(/\s+/g, ' ');
            };
            const cSize = cleanAttr(vSize);
            const cColor = cleanAttr(vColor);

            const existingVar = existingProduct && existingProduct.variants && Array.isArray(existingProduct.variants)
                ? existingProduct.variants.find(ev =>
                    (vBarcode && ev.barcode && String(ev.barcode).trim() === vBarcode) ||
                    (cleanAttr(ev.size) === cSize && cleanAttr(ev.color) === cColor)
                )
                : null;

            if (existingVar) {
                if (existingVar.warehouseStocks && typeof existingVar.warehouseStocks === 'object' && Object.keys(existingVar.warehouseStocks).length > 0) {
                    vWarehouseStocks = { ...existingVar.warehouseStocks };
                } else {
                    const oldVarStock = parseFloat(existingVar.stock) || 0;
                    vWarehouseStocks = { 'المخزن الرئيسي': oldVarStock };
                }
                vWarehouseStocks[activeWH] = vStock;
            } else {
                vWarehouseStocks = { [activeWH]: vStock };
            }

            // حساب الرصيد الإجمالي للـ variant عبر جميع المخازن
            const vTotalStock = Object.values(vWarehouseStocks).reduce((sum, q) => sum + (parseFloat(q) || 0), 0);

            // الحفاظ على السعر والتكلفة المحددة للمقاس بدقة (دعم تخصيص سعر مختلف لكل مقاس بحرية)
            let itemPrice = (priceInp && priceInp.value !== '' && !isNaN(parseFloat(priceInp.value)) && parseFloat(priceInp.value) > 0)
                ? parseFloat(priceInp.value)
                : (price > 0 ? price : 0);

            let itemWs = (wsInp && wsInp.value !== '' && !isNaN(parseFloat(wsInp.value)))
                ? parseFloat(wsInp.value)
                : wholesale;

            let itemCost = (costInp && costInp.value !== '' && !isNaN(parseFloat(costInp.value)))
                ? parseFloat(costInp.value)
                : cost;

            variants.push({
                size: vSize,
                color: vColor,
                barcode: vBarcode,
                stock: vTotalStock,
                warehouseStocks: vWarehouseStocks,
                price: itemPrice,
                wholesale: itemWs,
                cost: itemCost
            });
        }
    }

    // 🛑 فحص أمان صارم: منع تكرار باركود التشكيلات (المقاسات والألوان) سواء داخلياً أو مع أصناف أخرى
    if (variants.length > 0) {
        const vSeen = new Set();
        if (barcode) vSeen.add(String(barcode).trim());

        for (const v of variants) {
            const vBc = String(v.barcode || '').trim();
            if (!vBc) continue;

            if (vSeen.has(vBc)) {
                const dupMsg = `⚠️ تنبيه أمان: باركود التشكيلة (${vBc}) مكرر داخل نفس الصنف (المقاس: ${v.size || '-'} / اللون: ${v.color || '-'})!`;
                if (mode === 'silent') { showToast(dupMsg, "error"); return false; }
                if (typeof showCustomAlert === 'function') {
                    showCustomAlert({ type: 'error', titleText: '⚠️ تكرار في الباركود', msg: dupMsg });
                } else { alert(dupMsg); }
                return false;
            }
            vSeen.add(vBc);

            const dupProduct = existingBarcodesMap.get(vBc);

            if (dupProduct) {
                const dupMsg = `⚠️ تنبيه أمان: باركود التشكيلة (${vBc}) مسجل مسبقاً للصنف "${dupProduct.name}"! يرجى تغييره.`;
                if (mode === 'silent') { showToast(dupMsg, "error"); return false; }
                if (typeof showCustomAlert === 'function') {
                    showCustomAlert({ type: 'error', titleText: '⚠️ تكرار في الباركود', msg: dupMsg });
                } else { alert(dupMsg); }
                return false;
            }
        }
    }

    if (category && window.inventoryCategories && !window.inventoryCategories.includes(category)) {
        window.inventoryCategories.push(category);
        if (typeof updateDatalists === 'function') updateDatalists();
        if (typeof setStore === 'function') setStore('bayan_inventory_categories', JSON.stringify(window.inventoryCategories));
    }

    let warehouseStocks = {};
    if (existingProduct && existingProduct.warehouseStocks && typeof existingProduct.warehouseStocks === 'object') {
        warehouseStocks = { ...existingProduct.warehouseStocks };
    } else if (existingProduct && existingProduct.stock !== undefined) {
        warehouseStocks = { 'المخزن الرئيسي': parseFloat(existingProduct.stock) || 0 };
    }

    if (variants.length > 0) {
        // إذا كان للصنف تشكيلات، نحسب رصيد كل مخزن من مجموع تشكيلاته في ذلك المخزن بدقة تامة
        const allWhNames = new Set(Object.keys(warehouseStocks));
        allWhNames.add(activeWH);
        allWhNames.add('المخزن الرئيسي');
        if (typeof warehouses !== 'undefined' && Array.isArray(warehouses)) {
            warehouses.forEach(w => {
                const wName = typeof w === 'string' ? w : (w && w.name ? w.name : '');
                if (wName) allWhNames.add(wName);
            });
        }
        allWhNames.forEach(wName => {
            let whSum = 0;
            variants.forEach(v => {
                if (v.warehouseStocks && v.warehouseStocks[wName] !== undefined) {
                    whSum += parseFloat(v.warehouseStocks[wName]) || 0;
                }
            });
            warehouseStocks[wName] = whSum;
        });

        // الرصيد الإجمالي للصنف هو مجموع كافة المقاسات والألوان في كل الفروع
        const totalVariantsStock = variants.reduce((sum, v) => sum + (parseFloat(v.stock) || 0), 0);
        stock = totalVariantsStock;
        if (document.getElementById('newItemStock')) {
            document.getElementById('newItemStock').value = (warehouseStocks[activeWH] !== undefined) ? warehouseStocks[activeWH] : 0;
        }
    } else if (existingProduct) {
        // صنف عادي بدون تشكيلات: حساب الفرق لمخزن الفرع النشط بدقة تامة دون المساس بالمخازن الأخرى
        const origWhStockVal = parseFloat(document.getElementById('newItemStock')?.dataset?.origStock);
        const prevWhStock = !isNaN(origWhStockVal)
            ? origWhStockVal
            : ((warehouseStocks[activeWH] !== undefined)
                ? (parseFloat(warehouseStocks[activeWH]) || 0)
                : 0);

        const stockDelta = stock - prevWhStock;
        warehouseStocks[activeWH] = Math.max(0, stock);

        // الرصيد الإجمالي للصنف هو مجموع كافة المخازن المسجلة بدقة
        stock = Object.values(warehouseStocks).reduce((sum, q) => sum + (parseFloat(q) || 0), 0);

        if (Math.abs(stockDelta) > 0.0001 && typeof transactions !== 'undefined') {
            const now = new Date();
            const dt = {
                full: now.toLocaleString('ar-EG'),
                iso: now.toLocaleDateString('en-CA'),
                time: now.toTimeString().slice(0, 5)
            };
            transactions.push({
                date: dt.full,
                dateISO: dt.iso,
                timeISO: dt.time,
                type: 'تسوية مخزن ⚖️',
                method: '-',
                invoiceId: 'ADJ-CARD-' + Date.now().toString().slice(-6),
                product: name,
                productId: existingProduct.id,
                unit: units.length > 0 ? units[0].unitName : "قطعة",
                qty: stockDelta,
                price: cost || price || 0,
                total: (stockDelta * (cost || price || 0)).toFixed(2),
                partner: 'جرد مباشر من كارت الصنف',
                warehouse: activeWH,
                user: (typeof currentUser !== 'undefined' && currentUser) ? currentUser.name : '-',
                notes: `تعديل يدوي لرصيد فرع (${activeWH}) من (${prevWhStock}) إلى (${warehouseStocks[activeWH]})`,
                unitFactor: 1,
                editDate: new Date().toLocaleString('ar-EG')
            });
        }
    } else {
        // صنف جديد تماماً
        warehouseStocks = { [activeWH]: stock };
        if (stock > 0 && typeof transactions !== 'undefined') {
            const now = new Date();
            const dt = {
                full: now.toLocaleString('ar-EG'),
                iso: now.toLocaleDateString('en-CA'),
                time: now.toTimeString().slice(0, 5)
            };
            transactions.push({
                date: dt.full,
                dateISO: dt.iso,
                timeISO: dt.time,
                type: 'تسوية مخزن ⚖️',
                method: '-',
                invoiceId: 'INIT-' + Date.now().toString().slice(-6),
                product: name,
                unit: units.length > 0 ? units[0].unitName : "قطعة",
                qty: stock,
                price: cost || price || 0,
                total: (stock * (cost || price || 0)).toFixed(2),
                partner: 'رصيد افتتاحي أولي',
                warehouse: activeWH,
                user: (typeof currentUser !== 'undefined' && currentUser) ? currentUser.name : '-',
                notes: `إضافة رصيد افتتاحي أولي للصنف الجديد في فرع (${activeWH}) بقيمة (${stock})`,
                unitFactor: 1,
                editDate: '-'
            });
        }
    }

    const finalId = (typeof currentEditingProductId !== 'undefined' && currentEditingProductId) ? currentEditingProductId : Date.now();
    const safeName = typeof sanitizeInput === 'function' ? sanitizeInput(name) : name;
    const safeNotes = typeof sanitizeInput === 'function' ? sanitizeInput(notes) : notes;
    const safeCategory = typeof sanitizeInput === 'function' ? sanitizeInput(category) : category;
    const safeBrand = typeof sanitizeInput === 'function' ? sanitizeInput(brand) : brand;
    const safeSupplier = typeof sanitizeInput === 'function' ? sanitizeInput(supplier) : supplier;
    const safeShelf = typeof sanitizeInput === 'function' ? sanitizeInput(shelf) : shelf;

    // 🛡️ تحديد صورة الصنف بدقة فائقة وحمايتها التامة من الاختفاء عند تعديل أي بيانات
    const previewEl = document.getElementById('productImagePreview');
    const isExplicitlyRemoved = (window.productImageRemoved === true) || (previewEl && previewEl.dataset && previewEl.dataset.removed === 'true');

    let resolvedImage = null;
    if (isExplicitlyRemoved) {
        resolvedImage = null;
    } else if (window.currentProductImageData) {
        resolvedImage = window.currentProductImageData;
    } else if (typeof currentProductImageData !== 'undefined' && currentProductImageData) {
        resolvedImage = currentProductImageData;
    } else if (previewEl && previewEl.dataset && previewEl.dataset.image) {
        resolvedImage = previewEl.dataset.image;
    } else if (existingProduct && existingProduct.image) {
        resolvedImage = existingProduct.image;
    }

    const newItem = {
        ...(existingProduct || {}),
        id: finalId,
        sysCode: sysCode || String(finalId),
        scalePlu: scalePlu,
        name: safeName,
        price, cost, wholesale, minPrice, discount,
        barcode, code,
        category: safeCategory,
        brand: safeBrand,
        supplier: safeSupplier,
        shelf: safeShelf,
        stock, minStock, expiry,
        productionDate, shelfLifeValue, shelfLifeUnit,
        notes: safeNotes,
        units,
        variants,
        warehouseStocks,
        unit: units.length > 0 ? units[0].unitName : "قطعة",
        image: resolvedImage,
        images: (window.BayanProductMedia && typeof window.BayanProductMedia.getGalleryImages === 'function')
            ? window.BayanProductMedia.getGalleryImages()
            : (existingProduct && Array.isArray(existingProduct.images) ? existingProduct.images : []),
        colorImages: (window.BayanProductMedia && typeof window.BayanProductMedia.getColorImages === 'function')
            ? window.BayanProductMedia.getColorImages()
            : (existingProduct && existingProduct.colorImages && typeof existingProduct.colorImages === 'object' ? existingProduct.colorImages : {}),
        isQuick: document.getElementById('isQuickItem') ? document.getElementById('isQuickItem').checked : false,
        showInStore: document.getElementById('newItemShowInStore') ? document.getElementById('newItemShowInStore').checked : false,
        updatedAt: Date.now()
    };
    delete newItem._searchTokens;
    delete newItem._searchTokensVer;

    if (typeof window.FashionStockEngine !== 'undefined' && typeof window.FashionStockEngine.syncProductTotals === 'function') {
        window.FashionStockEngine.syncProductTotals(newItem, activeWH);
    }

    // 🔮 تظبيط الرصيد من كارت الصنف زيادة رصيد زي الشراء: أي خصم معلق
    // لحجز مستقبلي على نفس المقاس واللون يتخصم مرة واحدة قبل الحفظ،
    // والكلي والمقاسات التانية يفضلوا مظبوطين بمزامنة المحرك.
    if (existingProduct && typeof window.FashionStockEngine !== 'undefined' &&
        typeof window.FashionStockEngine.settlePendingFutureBookingDeductions === 'function') {
        window.FashionStockEngine.settlePendingFutureBookingDeductions(newItem, activeWH);
    }

    if (typeof currentEditingProductId !== 'undefined' && currentEditingProductId) {
        const idx = productsDB.findIndex(p => p.id === currentEditingProductId);
        if (idx !== -1) productsDB[idx] = newItem;
        await db.products.put(newItem);
    } else {
        window.currentEditingProductId = newItem.id;
        productsDB.push(newItem);
        await db.products.add(newItem);
    }

    if (typeof window.rebuildProductFastIndex === 'function') window.rebuildProductFastIndex();
    if (typeof invalidateStockCache === 'function') invalidateStockCache();
    if (typeof window.invalidateStockCache === 'function') window.invalidateStockCache();
    if (typeof updateNotifications === 'function') updateNotifications();
    if (typeof updateDatalists === 'function') updateDatalists();
    if (typeof renderProductsGrid === 'function') renderProductsGrid();

    // 🌐 مزامنة الصنف مع المتجر الإلكتروني في Firestore إذا كان مفعّلاً أو تم إلغاء نشره
    if (window.BayanOnlineOrders && typeof window.BayanOnlineOrders.syncProductToStore === 'function') {
        const wasPublished = Boolean(existingProduct && existingProduct.showInStore);
        if (newItem.showInStore || wasPublished) {
            window.BayanOnlineOrders.syncProductToStore(newItem).catch(() => { });
        }
    }

    const qAddCtx = typeof currentQuickAddContext !== 'undefined' ? currentQuickAddContext : null;
    if (qAddCtx === 'sales' && typeof addToCart === 'function') addToCart(newItem.id);
    else if (qAddCtx === 'purchase' && typeof addToPurchaseCart === 'function') addToPurchaseCart(newItem.id);

    window.currentQuickAddContext = null;
    if (mode !== 'silent') {
        if (typeof showCustomAlert === 'function') {
            showCustomAlert({
                type: 'success',
                titleText: 'عملية ناجحة',
                msg: 'تم حفظ الصنف بنجاح بنظام بيان ',
                confirmText: 'حسناً'
            });
        } else {
            alert("تم حفظ الصنف بنجاح!");
        }
    } else {
        showToast("✅ تم الحفظ التلقائي للصنف بنجاح", "success");
    }

    renderInventoryTable();
    if (typeof updateWarehousesSummaryBoard === 'function') updateWarehousesSummaryBoard();

    // 🔄 تحديث تقرير أرصدة المخازن لحظياً بعد إضافة/تعديل الصنف (بدون الحاجة لإغلاق القسم وفتحه)
    window._wrNeedsRefresh = true;
    try {
        const wrSec = document.getElementById('warehouse-report-section');
        if (wrSec && !wrSec.classList.contains('hidden') && typeof renderWarehouseReportTable === 'function') {
            renderWarehouseReportTable();
            window._wrNeedsRefresh = false;
        }
    } catch (e) { console.warn('Warehouse report refresh skipped:', e); }

    if (mode === 'save') {
        document.getElementById('newItemModal')?.classList.add('hidden');
    } else if (mode === 'new') {
        // 🔄 تفريغ وتصفير شامل لكافة حقول كارت الصنف والتبويبات للبدء الفوري بصنف جديد نظيف تماماً
        window.currentEditingProductId = null;

        // 1. تصفير الحقول العلوية (الاسم والأسعار والخصم)
        if (document.getElementById('newItemName')) document.getElementById('newItemName').value = "";
        if (document.getElementById('newItemPrice')) document.getElementById('newItemPrice').value = "0";
        if (document.getElementById('newItemWholesale')) document.getElementById('newItemWholesale').value = "0";
        if (document.getElementById('newItemCost')) document.getElementById('newItemCost').value = "0";
        if (document.getElementById('newItemCostQty')) document.getElementById('newItemCostQty').value = "0";
        if (document.getElementById('newItemMinPrice')) document.getElementById('newItemMinPrice').value = "0";
        if (document.getElementById('newItemDiscount')) document.getElementById('newItemDiscount').value = "0";

        // 2. تصفير الأكواد والباركود والتصنيف والبيانات الإضافية
        if (document.getElementById('newItemBarcode')) document.getElementById('newItemBarcode').value = "";
        if (document.getElementById('newItemCode')) document.getElementById('newItemCode').value = "";
        if (document.getElementById('newItemSysCode')) document.getElementById('newItemSysCode').value = "";
        if (document.getElementById('newItemScalePlu')) document.getElementById('newItemScalePlu').value = "";
        if (document.getElementById('newItemCategory')) document.getElementById('newItemCategory').value = "عام";
        if (document.getElementById('newItemBrand')) document.getElementById('newItemBrand').value = "";
        if (document.getElementById('newItemShowInStore')) document.getElementById('newItemShowInStore').checked = false;
        if (document.getElementById('newItemSupplier')) document.getElementById('newItemSupplier').value = "";
        if (document.getElementById('newItemShelf')) document.getElementById('newItemShelf').value = "";
        if (document.getElementById('newItemNotes')) document.getElementById('newItemNotes').value = "";
        if (typeof window.resetProductExpiryTabInputs === 'function') {
            window.resetProductExpiryTabInputs();
        } else if (document.getElementById('newItemExpiry')) {
            document.getElementById('newItemExpiry').value = "";
        }
        if (document.getElementById('isQuickItem')) document.getElementById('isQuickItem').checked = false;

        // 3. تصفير الأرصدة والمخازن
        const mainStockInp = document.getElementById('newItemStock');
        if (mainStockInp) {
            mainStockInp.value = "0";
            mainStockInp.dataset.origStock = "0";
        }
        if (document.getElementById('newItemMinStock')) document.getElementById('newItemMinStock').value = "10";
        if (typeof renderProductWarehouseStocksTable === 'function') {
            renderProductWarehouseStocksTable(null);
        }

        // 4. تصفير وتفريغ جدول ومولدات المقاسات والألوان تماماً
        if (document.getElementById('variantSizesInput')) document.getElementById('variantSizesInput').value = '';
        if (document.getElementById('variantColorsInput')) document.getElementById('variantColorsInput').value = '';
        if (document.getElementById('colorOnlyInput')) document.getElementById('colorOnlyInput').value = '';
        const vBody = document.getElementById('productVariantsTableBody');
        if (vBody) vBody.innerHTML = '';
        window.initialModalVariants = [];
        const vCountBadge = document.getElementById('variantsCountBadge');
        if (vCountBadge) vCountBadge.innerText = '0';
        const matrixWrapper = document.getElementById('smartMatrixWrapper');
        if (matrixWrapper) {
            matrixWrapper.innerHTML = `
                <div style="padding: 30px; text-align: center; color: #94a3b8; font-weight: bold; font-size: 0.95rem;">
                    <span>👕📦 لا توجد تشكيلات مضافة بعد. اختر قالباً أو أضف ألواناً لتظهر في الشبكة الذكية هنا.</span>
                </div>
            `;
        }

        // 5. إعادة تعيين جدول الوحدات لقطعة افتراضية
        const uBody = document.getElementById('productUnitsTableBody');
        if (uBody) uBody.innerHTML = '';
        if (typeof addProductUnitRow === 'function') addProductUnitRow('قطعة');

        // 6. تصفير الصورة
        const imgPreview = document.getElementById('productImagePreview');
        if (imgPreview) {
            imgPreview.style.backgroundImage = 'none';
            imgPreview.dataset.image = '';
            imgPreview.dataset.removed = 'false';
            imgPreview.innerText = '📷';
        }
        window.currentProductImageData = null;
        window.productImageRemoved = false;
        if (typeof currentProductImageData !== 'undefined') currentProductImageData = null;
        document.getElementById('removeProductImageBtn')?.classList.add('hidden');
        if (window.BayanProductMedia && typeof window.BayanProductMedia.reset === 'function') {
            window.BayanProductMedia.reset();
        }

        // 7. توجيه المؤشر لاسم الصنف والتحويل لتبويب البيانات العامة
        if (typeof switchBayanTab === 'function') {
            switchBayanTab('general', document.querySelector('.bayan-tab'));
        }
        if (typeof updateProductNavCounter === 'function') updateProductNavCounter();
        if (typeof window.updateVariantPriceSyncUI === 'function') window.updateVariantPriceSyncUI();

        setTimeout(() => {
            document.getElementById('newItemName')?.focus();
        }, 150);
    } else if (mode === 'duplicate') {
        window.currentEditingProductId = null;
        // 🔄 توليد باركود دولي فريد جديد للصنف المكرر لمنع أي تعارض أمني عند الحفظ
        if (typeof generateVariantBarcode === 'function') {
            const newMainBc = generateVariantBarcode('', '', 1);
            if (document.getElementById('newItemBarcode')) document.getElementById('newItemBarcode').value = newMainBc;
        } else {
            if (document.getElementById('newItemBarcode')) document.getElementById('newItemBarcode').value = '20' + String(Date.now()).slice(-8);
        }
        if (document.getElementById('newItemSysCode')) {
            document.getElementById('newItemSysCode').value = '';
        }

        // توليد باركودات جديدة لكل المقاسات في الجدول لمنع تكرار باركودات المقاسات
        const vRows = document.getElementById('productVariantsTableBody')?.rows || [];
        for (let i = 0; i < vRows.length; i++) {
            const bcInp = vRows[i].querySelector('.var-barcode-input');
            const szInp = vRows[i].querySelector('.var-size-input');
            const clInp = vRows[i].querySelector('.var-color-input');
            const s = szInp ? szInp.value.trim() : '';
            const c = clInp ? clInp.value.trim() : '';
            if (bcInp) {
                if (typeof generateVariantBarcode === 'function') {
                    bcInp.value = generateVariantBarcode(s, c, i + 1);
                } else {
                    bcInp.value = `20${String(Date.now()).slice(-6)}${i + 1}`;
                }
            }
        }

        document.getElementById('newItemName')?.focus();
        showToast("✅ تم حفظ الصنف الأصلي بنجاح، وتم تجهيز كارت صنف مكرر مع باركودات جديدة. يمكنك تغيير الاسم الآن!", "info");
        if (typeof updateProductNavCounter === 'function') updateProductNavCounter();
    }

    try {
        if (typeof _quickAddTargetSection !== 'undefined' && _quickAddTargetSection && newItem) {
            if (_quickAddTargetSection === 'sales' && typeof addToCart === 'function') {
                addToCart(newItem.id);
            } else if (_quickAddTargetSection === 'purchase' && typeof addToPurchaseCart === 'function') {
                addToPurchaseCart(newItem.id);
            } else if (_quickAddTargetSection === 'salesReturn' && typeof addToReturnCart === 'function') {
                addToReturnCart({ name: newItem.name, price: newItem.price, qty: 1, maxQty: 9999 });
            } else if (_quickAddTargetSection === 'purchaseReturn' && typeof addPurToReturnCart === 'function') {
                addPurToReturnCart({ name: newItem.name, price: newItem.cost || newItem.price, qty: 1, maxQty: 9999 });
            } else if (_quickAddTargetSection === 'adj') {
                window.selectedAdjItem = newItem;
                const sEl = document.getElementById('adjSearch');
                const pEl = document.getElementById('adjPrice');
                const qEl = document.getElementById('adjQty');
                if (sEl) sEl.value = newItem.name;
                if (pEl) pEl.value = newItem.cost || 0;
                document.querySelectorAll('.adj-current-stock-val').forEach(el => el.innerText = newItem.stock || 0);
                if (qEl) qEl.focus();
            }
        }
    } catch (e) {
        console.warn("Auto add target section warning:", e);
    } finally {
        window._quickAddTargetSection = null;
    }
    if (mode === 'silent' || mode === 'new' || mode === 'duplicate') {
        window._productModalSnapshot = (typeof _captureProductModalSnapshot === 'function') ? _captureProductModalSnapshot() : null;
    }
    return true;
}

function _captureProductModalSnapshot() {
    const val = (id) => {
        const el = document.getElementById(id);
        if (!el) return '';
        return el.type === 'checkbox' ? (el.checked ? '1' : '0') : String(el.value ?? '');
    };
    const varRows = Array.from(document.getElementById('productVariantsTableBody')?.rows || []).map(r => [
        r.querySelector('.var-size-input')?.value || '',
        r.querySelector('.var-color-input')?.value || '',
        r.querySelector('.var-barcode-input')?.value || '',
        r.querySelector('.var-stock-input')?.value || '',
        r.querySelector('.var-price-input')?.value || '',
        r.querySelector('.var-wholesale-input')?.value || '',
        r.querySelector('.var-cost-input')?.value || ''
    ].join('|')).join(';');
    const unitRows = Array.from(document.getElementById('productUnitsTableBody')?.rows || []).map(r =>
        Array.from(r.querySelectorAll('input, select')).map(i => i.type === 'checkbox' ? (i.checked ? '1' : '0') : (i.value || '')).join('|')
    ).join(';');
    return JSON.stringify([
        val('newItemName'), val('newItemPrice'), val('newItemWholesale'), val('newItemCost'),
        val('newItemMinPrice'), val('newItemDiscount'), val('newItemCode'), val('newItemBarcode'),
        val('newItemScalePlu'), val('newItemCategory'), val('newItemBrand'), val('newItemSupplier'),
        val('newItemShelf'), val('newItemStock'), val('newItemMinStock'),
        val('newItemProdDay'), val('newItemProdMonth'), val('newItemProdYear'),
        val('newItemShelfLifeValue'), val('newItemShelfLifeUnit'), val('newItemExpiry'),
        val('newItemNotes'), val('newItemShowInStore'), val('isQuickItem'),
        varRows, unitRows
    ]);
}

async function autoSaveCurrentProductSilent() {
    const nameInput = document.getElementById('newItemName');
    if (!nameInput) return true;
    const nameVal = nameInput.value.trim();

    if (!nameVal && (typeof currentEditingProductId === 'undefined' || !currentEditingProductId)) return true;

    if (!nameVal) {
        showToast("⚠️ يرجى إدخال اسم الصنف أولاً للحفظ", "warning");
        return false;
    }

    const price = parseFloat(document.getElementById('newItemPrice')?.value) || 0;
    const cost = parseFloat(document.getElementById('newItemCost')?.value) || 0;

    if (price > 0 && cost > 0 && price < cost) {
        showToast("❌ تعذر الحفظ التلقائي: سعر البيع أقل من التكلفة!", "error");
        return false;
    }

    try {
        const res = await saveNewItem('silent');
        return res !== false;
    } catch (err) {
        console.error("Auto save error:", err);
        return false;
    }
}

async function navigateProduct(direction) {
    if (!Array.isArray(productsDB) || productsDB.length === 0) {
        showToast("ℹ️ لا يوجد أصناف مسجلة في المخزن حتى الآن", "info");
        return;
    }
    if (window._isNavigatingProduct) return;
    window._isNavigatingProduct = true;

    try {
        let curIdx = -1;

        // 1. البحث الدقيق بحسب ID الصنف أو كود النظام قبل الحفظ لتثبيت الترتيب
        if (typeof currentEditingProductId !== 'undefined' && currentEditingProductId !== null && currentEditingProductId !== '') {
            const idStr = String(currentEditingProductId).trim();
            curIdx = productsDB.findIndex(p => p && (
                String(p.id).trim() === idStr ||
                String(p.sysCode || '').trim() === idStr ||
                String(p.code || '').trim() === idStr ||
                String(p.barcode || '').trim() === idStr
            ));
        }

        // 2. حفظ تلقائي صامت للصنف الحالي إذا تم تعديل أي من بياناته أو أسعاره قبل الانتقال
        const isDirty = (typeof window._productModalSnapshot !== 'string') || (_captureProductModalSnapshot() !== window._productModalSnapshot);
        if (isDirty) {
            const savedOk = await autoSaveCurrentProductSilent();
            if (!savedOk) return;

            if (curIdx === -1 && typeof currentEditingProductId !== 'undefined' && currentEditingProductId !== null && currentEditingProductId !== '') {
                const idStr = String(currentEditingProductId).trim();
                curIdx = productsDB.findIndex(p => p && (String(p.id).trim() === idStr || String(p.sysCode || '').trim() === idStr));
            }
        }

        // 3. مطابقة احتياطية بحسب قيم الحقول بالواجهة عند تعذر الوصول بـ ID
        if (curIdx === -1) {
            const sysInp = document.getElementById('newItemSysCode')?.value?.trim();
            const nameInp = document.getElementById('newItemName')?.value?.trim();
            const barInp = document.getElementById('newItemBarcode')?.value?.trim();

            if (sysInp || nameInp || barInp) {
                curIdx = productsDB.findIndex(p => p && (
                    (sysInp && String(p.sysCode || '').trim() === sysInp) ||
                    (nameInp && p.name && p.name.trim() === nameInp) ||
                    (barInp && String(p.barcode || '').trim() === barInp)
                ));
            }
        }

        // 4. التنقل بالتتابع الدقيق صنفاً تلو الآخر
        if (curIdx === -1) {
            curIdx = (direction > 0) ? -1 : productsDB.length;
        }

        let targetIdx = curIdx + direction;

        if (targetIdx < 0) {
            targetIdx = 0;
            showToast("ℹ️ هذا هو أول صنف في السجل (الصنف 1)", "info");
        } else if (targetIdx >= productsDB.length) {
            targetIdx = productsDB.length - 1;
            showToast(`ℹ️ هذا هو آخر صنف في السجل (الصنف ${productsDB.length})`, "info");
        }

        const targetProduct = productsDB[targetIdx];
        if (targetProduct) {
            window.currentEditingProductId = targetProduct.id;
            fillProductModal(targetProduct);
            updateProductNavCounter();
        }
    } finally {
        window._isNavigatingProduct = false;
    }
}

function updateProductNavCounter() {
    const textEl = document.getElementById('productNavCounterText');
    if (!textEl) return;

    const total = (productsDB && productsDB.length) || 0;
    let idx = -1;
    if (typeof currentEditingProductId !== 'undefined' && currentEditingProductId !== null && currentEditingProductId !== '' && productsDB) {
        const idStr = String(currentEditingProductId).trim();
        idx = productsDB.findIndex(p => p && (
            String(p.id).trim() === idStr ||
            String(p.sysCode || '').trim() === idStr ||
            String(p.code || '').trim() === idStr
        ));
    }

    if (idx === -1 && productsDB) {
        const nameInp = document.getElementById('newItemName')?.value?.trim();
        if (nameInp) {
            idx = productsDB.findIndex(p => p && p.name && p.name.trim() === nameInp);
        }
    }

    if (idx !== -1) {
        textEl.innerText = `الصنف ${idx + 1} من إجمالي ${total} صنف`;
    } else {
        textEl.innerText = `صنف جديد (إجمالي الأصناف: ${total})`;
    }
}

function fillProductModal(p) {
    window.currentEditingProductId = p.id;
    const preview = document.getElementById('productImagePreview');
    const removeBtn = document.getElementById('removeProductImageBtn');
    if (preview) {
        if (p.image) {
            preview.style.backgroundImage = `url(${p.image})`;
            preview.dataset.image = p.image;
            preview.dataset.removed = 'false';
            preview.innerText = '';
            window.currentProductImageData = p.image;
            window.productImageRemoved = false;
            if (typeof currentProductImageData !== 'undefined') currentProductImageData = p.image;
            if (removeBtn) {
                removeBtn.classList.remove('hidden');
                removeBtn.style.display = 'flex';
            }
        } else {
            preview.style.backgroundImage = 'none';
            preview.dataset.image = '';
            preview.dataset.removed = 'false';
            preview.innerText = '📷';
            window.currentProductImageData = null;
            window.productImageRemoved = false;
            if (typeof currentProductImageData !== 'undefined') currentProductImageData = null;
            if (removeBtn) {
                removeBtn.classList.add('hidden');
                removeBtn.style.display = 'none';
            }
        }
    }
    if (window.BayanProductMedia && typeof window.BayanProductMedia.loadFromProduct === 'function') {
        window.BayanProductMedia.loadFromProduct(p);
    }

    if (document.getElementById('newItemName')) document.getElementById('newItemName').value = p.name || '';
    if (document.getElementById('newItemSysCode')) document.getElementById('newItemSysCode').value = p.sysCode || p.id || '';
    if (document.getElementById('newItemPrice')) document.getElementById('newItemPrice').value = p.price || 0;
    if (document.getElementById('newItemWholesale')) document.getElementById('newItemWholesale').value = p.wholesale || 0;
    if (document.getElementById('newItemCost')) document.getElementById('newItemCost').value = p.cost || 0;
    const activeWH = (typeof FashionStockEngine !== 'undefined' && typeof FashionStockEngine.resolveWarehouse === 'function')
        ? FashionStockEngine.resolveWarehouse()
        : ((typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName)
            ? currentUser.warehouseName
            : (typeof getStore === 'function' ? getStore('activeWarehouse') : 'المخزن الرئيسي') || 'المخزن الرئيسي');
    let currentWhStock = 0;
    if (typeof FashionStockEngine !== 'undefined' && typeof FashionStockEngine.getProductStock === 'function') {
        currentWhStock = FashionStockEngine.getProductStock(p, activeWH);
    } else if (p.warehouseStocks && typeof p.warehouseStocks === 'object' && p.warehouseStocks[activeWH] !== undefined) {
        currentWhStock = parseFloat(p.warehouseStocks[activeWH]) || 0;
    } else {
        currentWhStock = 0;
    }

    if (document.getElementById('newItemMinPrice')) document.getElementById('newItemMinPrice').value = p.minPrice || 0;
    if (document.getElementById('newItemDiscount')) document.getElementById('newItemDiscount').value = p.discount || 0;
    if (document.getElementById('newItemBarcode')) document.getElementById('newItemBarcode').value = p.barcode || '';
    if (document.getElementById('newItemCode')) document.getElementById('newItemCode').value = p.code || '';
    if (document.getElementById('newItemScalePlu')) document.getElementById('newItemScalePlu').value = p.scalePlu || '';
    if (document.getElementById('newItemCategory')) document.getElementById('newItemCategory').value = p.category || 'عام';
    if (document.getElementById('newItemBrand')) document.getElementById('newItemBrand').value = p.brand || '';
    if (document.getElementById('newItemShowInStore')) document.getElementById('newItemShowInStore').checked = Boolean(p.showInStore);
    if (document.getElementById('newItemSupplier')) document.getElementById('newItemSupplier').value = p.supplier || '';
    if (document.getElementById('newItemShelf')) document.getElementById('newItemShelf').value = p.shelf || '';
    if (document.getElementById('newItemStock')) {
        document.getElementById('newItemStock').value = currentWhStock;
        document.getElementById('newItemStock').dataset.origStock = currentWhStock;
    }
    if (document.getElementById('newItemMinStock')) document.getElementById('newItemMinStock').value = p.minStock || 0;
    if (document.getElementById('newItemCostQty')) document.getElementById('newItemCostQty').value = p.cost || 0;
    if (typeof window.syncProductExpiryTabFromProduct === 'function') {
        window.syncProductExpiryTabFromProduct(p);
    } else if (document.getElementById('newItemExpiry')) {
        document.getElementById('newItemExpiry').value = p.expiry || '';
    }
    if (document.getElementById('newItemNotes')) document.getElementById('newItemNotes').value = p.notes || '';

    const tbody = document.getElementById('productUnitsTableBody');
    if (tbody) {
        tbody.innerHTML = '';
        if (p.units && p.units.length > 0 && typeof addProductUnitRow === 'function') {
            p.units.forEach((u, idx) => {
                const rawU = u && u.unitName;
                const cleanUName = (rawU && typeof rawU === 'object')
                    ? (rawU.unitName || rawU.name || 'قطعة')
                    : ((rawU && String(rawU).trim().toLowerCase() !== '[object object]') ? String(rawU).trim() : (p.unit && String(p.unit).trim().toLowerCase() !== '[object object]' ? p.unit : 'قطعة'));
                addProductUnitRow(cleanUName, u.base_qty || u.factor || 1, u.sub_unit_quantity || 1, u.unitBarcode || '');
                const lastRow = tbody.rows[tbody.rows.length - 1];

                const wInp = lastRow.cells[3].querySelector('input');
                const pInp = lastRow.cells[4].querySelector('input');
                const cLabel = lastRow.querySelector('.u-cost-label');
                const saleCheck = lastRow.cells[6].querySelector('input');
                const purCheck = lastRow.cells[7].querySelector('input');
                const bInp = lastRow.cells[8].querySelector('input');

                if (wInp) wInp.value = u.wholesale || 0;
                if (pInp) pInp.value = u.price || 0;
                if (cLabel) cLabel.innerText = (u.cost || 0).toFixed(2);
                if (saleCheck) saleCheck.checked = !!u.isDefaultSale;
                if (purCheck) purCheck.checked = !!u.isDefaultPurchase;
                if (bInp) {
                    bInp.value = u.unitBarcode || '';
                    bInp.dataset.originalBarcode = u.unitBarcode || '';
                    if (u.unitBarcode) {
                        bInp.readOnly = true;
                        bInp.style.background = '#f8fafc';
                        const lockBtn = lastRow.querySelector('.btn-lock-unit-barcode');
                        if (lockBtn) {
                            lockBtn.innerText = '🔒';
                            lockBtn.style.background = '#fffbeb';
                            lockBtn.style.borderColor = '#fde68a';
                            lockBtn.style.color = '#b45309';
                            lockBtn.title = '🔒 الحقل مقفل لحماية الباركود من التعديل العفوي (اضغط للفتح)';
                        }
                    }
                }

                if (idx > 0) {
                    if (wInp) wInp.dataset.manual = 'true';
                    if (pInp) pInp.dataset.manual = 'true';
                }
            });
        } else if (typeof addProductUnitRow === 'function') {
            addProductUnitRow('قطعة');
        }
    }

    const quickCheck = document.getElementById('isQuickItem');
    if (quickCheck) quickCheck.checked = !!p.isQuick;

    // تعبئة جدول المقاسات والألوان إن وجدت وتحديث الماتريكس الذكية
    const vBody = document.getElementById('productVariantsTableBody');
    if (vBody) {
        vBody.innerHTML = '';
        window.initialModalVariants = [];
        let hasApparelSizes = false;
        if (p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
            const baseP = parseFloat(p.price) || 0;
            const baseWs = parseFloat(p.wholesale) || 0;
            const baseCost = parseFloat(p.cost) || 0;

            p.variants.forEach(v => {
                if (v.size && v.size !== 'موحد' && v.size !== 'قياسي' && v.size.trim() !== '') {
                    hasApparelSizes = true;
                }
                let vStockForActiveWH = 0;
                if (typeof FashionStockEngine !== 'undefined' && typeof FashionStockEngine.getVariantStock === 'function') {
                    vStockForActiveWH = FashionStockEngine.getVariantStock(v, activeWH);
                } else if (v.warehouseStocks && typeof v.warehouseStocks === 'object' && v.warehouseStocks[activeWH] !== undefined) {
                    vStockForActiveWH = parseFloat(v.warehouseStocks[activeWH]) || 0;
                } else {
                    vStockForActiveWH = 0;
                }

                // الحفاظ على السعر والتكلفة والجملة المحددة لكل مقاس بدقة دون إجبار على التوحيد
                let effectiveVarPrice = (v.price !== undefined && v.price !== null && v.price !== '' && !isNaN(parseFloat(v.price)))
                    ? parseFloat(v.price)
                    : baseP;

                let effectiveVarWs = (v.wholesale !== undefined && v.wholesale !== null && v.wholesale !== '' && !isNaN(parseFloat(v.wholesale)))
                    ? parseFloat(v.wholesale)
                    : baseWs;

                let effectiveVarCost = (v.cost !== undefined && v.cost !== null && v.cost !== '' && !isNaN(parseFloat(v.cost)))
                    ? parseFloat(v.cost)
                    : baseCost;

                window.initialModalVariants.push({
                    size: v.size,
                    color: v.color,
                    barcode: v.barcode,
                    stock: vStockForActiveWH,
                    price: effectiveVarPrice,
                    wholesale: effectiveVarWs,
                    cost: effectiveVarCost
                });
                addVariantRow(v.size, v.color, v.barcode, vStockForActiveWH, effectiveVarPrice, effectiveVarWs, effectiveVarCost);
            });
        }
        updateVariantsCountBadge();

        if (typeof setVariantPickerMode === 'function') {
            setVariantPickerMode(hasApparelSizes ? 'apparel' : (p.variants && p.variants.length > 0 ? 'colorsOnly' : 'apparel'));
        }

        if (typeof toggleVariantsViewMode === 'function') {
            toggleVariantsViewMode('matrix');
        } else if (typeof renderSmartMatrixView === 'function') {
            renderSmartMatrixView();
        }
    }

    if (typeof calculateUnitPrices === 'function') calculateUnitPrices();
    if (typeof renderProductWarehouseStocksTable === 'function') renderProductWarehouseStocksTable(p);
    updateProductNavCounter();
    if (typeof window.updateVariantPriceSyncUI === 'function') window.updateVariantPriceSyncUI();
    window._productModalSnapshot = (typeof _captureProductModalSnapshot === 'function') ? _captureProductModalSnapshot() : null;
}

// عرض توزيع الرصيد على المخازن والفروع المسجلة
window.renderProductWarehouseStocksTable = function (p) {
    const tbody = document.getElementById('productWarehouseStocksBody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const whList = (window.warehouses && Array.isArray(window.warehouses) && window.warehouses.length > 0)
        ? window.warehouses
        : [{ name: 'المخزن الرئيسي' }];

    const activeWH = (typeof FashionStockEngine !== 'undefined' && typeof FashionStockEngine.resolveWarehouse === 'function')
        ? FashionStockEngine.resolveWarehouse()
        : ((typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName)
            ? currentUser.warehouseName
            : (typeof getStore === 'function' ? getStore('activeWarehouse') : 'المخزن الرئيسي') || 'المخزن الرئيسي');

    whList.forEach(w => {
        const whName = typeof w === 'string' ? w : (w.name || 'المخزن الرئيسي');
        let stockInWh = window.FashionStockEngine
            ? window.FashionStockEngine.getProductStock(p, whName)
            : (parseFloat(p?.stock) || 0);

        const isActive = whName === activeWH;
        const tr = document.createElement('tr');
        tr.style.background = isActive ? '#f0fdf4' : 'transparent';
        tr.innerHTML = `
            <td style="padding: 8px 10px; text-align: right; font-weight: 800; color: #1e293b;">
                ${isActive ? '⭐ ' : '🏢 '} ${whName} ${isActive ? '<span style="font-size: 0.72rem; color: #047857; background: #dcfce7; padding: 2px 6px; border-radius: 4px; margin-right: 4px;">(الفرع النشط)</span>' : ''}
            </td>
            <td style="padding: 8px 10px; font-weight: 900; font-size: 0.95rem; color: ${stockInWh > 0 ? '#047857' : '#94a3b8'};">
                ${stockInWh}
            </td>
            <td style="padding: 8px 10px;">
                ${stockInWh > 0
                ? '<span style="color: #047857; font-weight: 800; font-size: 0.78rem;">متوفر ✅</span>'
                : '<span style="color: #ef4444; font-weight: 800; font-size: 0.78rem;">نفذ ⚠️</span>'}
            </td>
        `;
        tbody.appendChild(tr);
    });
};

// توليد باركود دولي فريد تلقائياً للصنف الرئيسي مع حماية من التغيير العرضي
window.generateMainProductBarcode = function (force = false) {
    const inp = document.getElementById('newItemBarcode');
    if (!inp) return;
    const currentVal = inp.value.trim();
    if (currentVal && !force) {
        if (typeof showCustomAlert === 'function') {
            showCustomAlert({
                type: 'warning',
                titleText: '⚠️ تنبيه: الصنف لديه باركود بالفعل',
                msg: `الصنف مسجل له باركود بالفعل (${currentVal})، هل أنت متأكد من رغبتك في تغييره وإعادة توليد باركود جديد؟`,
                confirmText: 'نعم، تغيير وتوليد جديد',
                cancelText: 'إلغاء والاحتفاظ بالباركود الحالي',
                showCancel: true,
                onConfirm: () => window.generateMainProductBarcode(true)
            });
            return;
        }
    }
    const sysCode = document.getElementById('newItemSysCode')?.value || String(Date.now()).slice(-6);
    const cleanSys = String(sysCode).replace(/\D/g, '').slice(-5) || '10001';
    const rand = Math.floor(1000 + Math.random() * 9000);
    const barcode = `20${cleanSys}${rand}`.slice(0, 13);
    inp.value = barcode;
    if (typeof showToast === 'function') showToast(`⚡ تم توليد باركود فريد: ${barcode}`, 'success');
};

// وظيفة إدخال أو مسح باركود دولي يدوي مع حماية من التعديل العرضي
window.promptManualBarcodeEntry = async function (force = false) {
    const inp = document.getElementById('newItemBarcode');
    if (!inp) return;
    const currentVal = inp.value.trim();
    if (currentVal && !force) {
        if (typeof showCustomAlert === 'function') {
            showCustomAlert({
                type: 'warning',
                titleText: '⚠️ تنبيه: الصنف لديه باركود بالفعل',
                msg: `الصنف مسجل له باركود بالفعل (${currentVal})، هل أنت متأكد من رغبتك في استبداله بباركود جديد؟`,
                confirmText: 'نعم، إدخال باركود جديد',
                cancelText: 'إلغاء والاحتفاظ بالباركود الحالي',
                showCancel: true,
                onConfirm: () => window.promptManualBarcodeEntry(true)
            });
            return;
        }
    }

    let entered = null;
    if (typeof showCustomPrompt === 'function') {
        entered = await showCustomPrompt('📷 يرجى تمرير الاسكانر لقراءة باركود الصنف أو كتابته يدوياً:', currentVal || '', 'text');
    } else {
        entered = prompt('📷 يرجى مسح الباركود بجهاز الاسكانر أو كتابته يدوياً:', currentVal || '');
    }

    if (entered !== null && entered !== undefined) {
        const clean = String(entered).trim();
        if (clean) {
            inp.value = clean;
            if (typeof showToast === 'function') showToast(`✅ تم تعيين الباركود بنجاح: ${clean}`, 'success');
        }
    }
};

// وظيفة نسخ محتوى الحقل بنقرة واحدة
window.copyFieldContent = function (elementId, labelName = 'الكود') {
    const el = document.getElementById(elementId);
    if (!el || !el.value.trim()) {
        if (typeof showToast === 'function') showToast(`⚠️ لا يوجد ${labelName} لنسخه!`, 'warning');
        return;
    }
    const val = el.value.trim();
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(val).then(() => {
            if (typeof showToast === 'function') showToast(`📋 تم نسخ ${labelName}: ${val} بنجاح!`, 'success');
        }).catch(() => {
            el.select();
            document.execCommand('copy');
            if (typeof showToast === 'function') showToast(`📋 تم نسخ ${labelName} بنجاح!`, 'success');
        });
    } else {
        el.select();
        document.execCommand('copy');
        if (typeof showToast === 'function') showToast(`📋 تم نسخ ${labelName} بنجاح!`, 'success');
    }
};

// وظيفة إظهار/إخفاء شروحات علامة الاستفهام
window.toggleFieldHelp = function (helpBoxId) {
    const box = document.getElementById(helpBoxId);
    if (!box) return;
    box.classList.toggle('hidden');
};

// طباعة تيكت الباركود مباشرة من كارت الصنف
window.printCurrentProductBarcodeDirect = function () {
    const name = document.getElementById('newItemName')?.value || 'صنف جديد';
    const barcode = document.getElementById('newItemBarcode')?.value || document.getElementById('newItemSysCode')?.value || '2000000000001';
    const price = parseFloat(document.getElementById('newItemPrice')?.value) || 0;
    const brand = document.getElementById('newItemBrand')?.value || '';

    // إذا كان الموديل يحتوي على مقاسات وألوان مسجلة في جدول التشكيلات
    const vRows = document.getElementById('productVariantsTableBody')?.rows || [];
    if (vRows.length > 0 && typeof window.printProductVariantHangtags === 'function') {
        if (typeof showCustomAlert === 'function') {
            showCustomAlert({
                type: 'question',
                titleText: '🏷️ خيارات طباعة التيكت',
                msg: `يحتوي هذا الصنف على (${vRows.length}) تشكيلة مقاس ولون مسجلة.<br>هل ترغب في طباعة تيكتات كافة المقاسات والألوان أم باركود الموديل العام فقط؟`,
                confirmText: 'طباعة تيكتات المقاسات والألوان',
                cancelText: 'طباعة باركود الموديل العام فقط',
                showCancel: true,
                onConfirm: () => {
                    window.printProductVariantHangtags();
                },
                onCancel: () => {
                    const labelItem = {
                        name: name,
                        barcode: barcode,
                        price: price,
                        brand: brand,
                        copies: 1
                    };
                    if (typeof executePrinting === 'function') {
                        executePrinting([labelItem], 1);
                    }
                }
            });
            return;
        }
    }

    const labelItem = {
        name: name,
        barcode: barcode,
        price: price,
        brand: brand,
        copies: 1
    };

    if (typeof executePrinting === 'function') {
        executePrinting([labelItem], 1);
    } else if (typeof printHangtagSingleItem === 'function') {
        printHangtagSingleItem(labelItem);
    }
};

// =========================================================================
// 👕 دوال إدارة المقاسات والألوان وتوليد الباركودات الذكي (Variant Matrix Logic)
// =========================================================================

// =========================================================================
// 📸 ضغط وتصغير صور الأصناف تلقائياً (Smart Image Compression for Low RAM/DB)
// =========================================================================
window.handleProductImage = function (event) {
    const file = event && event.target && event.target.files ? event.target.files[0] : null;
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function (e) {
        const rawData = e.target.result;
        const img = new Image();
        img.onload = function () {
            try {
                const maxDim = 800; // أبعاد قصوى عالية الوضوح مع ضغط WebP فائق الخفة
                let w = img.width;
                let h = img.height;
                if (w > maxDim || h > maxDim) {
                    if (w > h) {
                        h = Math.round((h * maxDim) / w);
                        w = maxDim;
                    } else {
                        w = Math.round((w * maxDim) / h);
                        h = maxDim;
                    }
                }
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(img, 0, 0, w, h);
                // ضغط الصورة تلقائياً إلى WebP بجودة 0.78 (أخف بـ 35-50% من JPEG) مع احتياطي JPEG
                let compressedData = canvas.toDataURL('image/webp', 0.78);
                if (!compressedData || !compressedData.startsWith('data:image/webp')) {
                    compressedData = canvas.toDataURL('image/jpeg', 0.78);
                }
                applyCompressedImageData(compressedData);
            } catch (err) {
                applyCompressedImageData(rawData);
            }
        };
        img.onerror = function () {
            applyCompressedImageData(rawData);
        };
        img.src = rawData;
    };
    reader.readAsDataURL(file);

    function applyCompressedImageData(finalData) {
        const preview = document.getElementById('productImagePreview');
        const removeBtn = document.getElementById('removeProductImageBtn');
        window.currentProductImageData = finalData;
        window.productImageRemoved = false;
        if (typeof currentProductImageData !== 'undefined') currentProductImageData = finalData;
        if (preview) {
            preview.dataset.image = finalData;
            preview.dataset.removed = 'false';
            preview.style.backgroundImage = `url(${finalData})`;
            Array.from(preview.childNodes).forEach(node => {
                if (node.nodeType === Node.TEXT_NODE) node.textContent = '';
            });
        }
        if (removeBtn) {
            removeBtn.classList.remove('hidden');
            removeBtn.style.display = 'flex';
        }
    }
};

// ============================================================
// 🏭 حاسبة تاريخ الإنتاج ومدة الصلاحية وحساب الانتهاء التلقائي
// ============================================================
(function initProductExpiryCalculatorHelpers() {
    const pad2 = (n) => String(n).padStart(2, '0');

    function getUnitArabicLabel(unit, val) {
        if (unit === 'days') return val === 1 ? 'يوم' : 'أيام';
        if (unit === 'years') return val === 1 ? 'سنة' : 'سنوات';
        return val === 1 ? 'شهر' : (val >= 3 && val <= 10 ? 'أشهر' : 'شهر');
    }

    function getProdSegmentEl(segment) {
        if (segment === 'day') return document.getElementById('newItemProdDay');
        if (segment === 'month') return document.getElementById('newItemProdMonth');
        if (segment === 'year') return document.getElementById('newItemProdYear');
        return null;
    }

    window.getProductModalProductionDateValue = function (expandTwoDigitYear = false) {
        const dayEl = document.getElementById('newItemProdDay');
        const monthEl = document.getElementById('newItemProdMonth');
        const yearEl = document.getElementById('newItemProdYear');
        const dRaw = dayEl ? dayEl.value.replace(/\D/g, '') : '';
        const mRaw = monthEl ? monthEl.value.replace(/\D/g, '') : '';
        let yRaw = yearEl ? yearEl.value.replace(/\D/g, '') : '';

        if (!dRaw && !mRaw && !yRaw) {
            return { iso: '', partial: false, invalid: false };
        }
        if (expandTwoDigitYear && yRaw.length === 2) {
            yRaw = '20' + yRaw;
            if (yearEl) yearEl.value = yRaw;
        }
        if (!dRaw || !mRaw || yRaw.length !== 4) {
            return { iso: '', partial: true, invalid: false };
        }

        const d = parseInt(dRaw, 10);
        const m = parseInt(mRaw, 10);
        const y = parseInt(yRaw, 10);
        if (y < 1990 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) {
            return { iso: '', partial: false, invalid: true, message: 'القيم خارج النطاق الصحيح' };
        }
        const testD = new Date(y, m - 1, d);
        if (isNaN(testD.getTime()) || testD.getFullYear() !== y || testD.getMonth() !== (m - 1) || testD.getDate() !== d) {
            return { iso: '', partial: false, invalid: true, message: 'هذا اليوم غير موجود في الشهر المختار' };
        }
        return { iso: `${y}-${pad2(m)}-${pad2(d)}`, partial: false, invalid: false };
    };

    window.setProductProdDateInputs = function (isoStr) {
        const dayEl = document.getElementById('newItemProdDay');
        const monthEl = document.getElementById('newItemProdMonth');
        const yearEl = document.getElementById('newItemProdYear');
        const calEl = document.getElementById('newItemProdDateCalendar');

        const match = String(isoStr || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
        if (match) {
            const y = match[1];
            const m = pad2(parseInt(match[2], 10));
            const d = pad2(parseInt(match[3], 10));
            if (dayEl) dayEl.value = d;
            if (monthEl) monthEl.value = m;
            if (yearEl) yearEl.value = y;
            if (calEl) calEl.value = `${y}-${m}-${d}`;
        } else {
            if (dayEl) dayEl.value = '';
            if (monthEl) monthEl.value = '';
            if (yearEl) yearEl.value = '';
            if (calEl) calEl.value = '';
        }
    };

    function highlightShelfLifePresetChips(slVal, slUnit) {
        const chips = document.querySelectorAll('#newItemShelfLifePresets .shelf-preset-chip');
        chips.forEach(btn => {
            const bVal = parseInt(btn.getAttribute('data-val'), 10);
            const bUnit = btn.getAttribute('data-unit') || 'months';
            const isMatch = (slVal > 0 && bVal === slVal && bUnit === slUnit);
            btn.style.background = isMatch ? '#059669' : '#ffffff';
            btn.style.color = isMatch ? '#ffffff' : '#334155';
            btn.style.borderColor = isMatch ? '#047857' : '#cbd5e1';
            btn.style.boxShadow = isMatch ? '0 2px 6px rgba(5,150,105,0.28)' : 'none';
        });
    }

    function updateExpiryPreviewCardUI(state) {
        const card = document.getElementById('newItemExpiryPreviewCard');
        const group = document.getElementById('newItemProdDateGroup');
        if (group) {
            group.style.borderColor = (state && state.invalid) ? '#ef4444' : '#cbd5e1';
            group.style.background = (state && state.invalid) ? '#fef2f2' : '#ffffff';
        }
        if (!card) return;

        const fmtDate = (iso) => (typeof window.formatDateDDMMYYYY === 'function') ? window.formatDateDDMMYYYY(iso) : iso;

        if (state && state.invalid) {
            card.style.background = '#fef2f2';
            card.style.border = '1.5px solid #fca5a5';
            card.style.color = '#b91c1c';
            card.innerHTML = `<span>⚠️</span><span>تاريخ الإنتاج غير صحيح (${state.invalidMessage || 'تأكد من اليوم والشهر والسنة'}).</span>`;
            return;
        }

        if (state && state.expiryIso && state.fromCalc) {
            const expDate = (typeof window.parseLocalExpiryDate === 'function')
                ? window.parseLocalExpiryDate(state.expiryIso)
                : new Date(state.expiryIso);
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const diffDays = expDate ? Math.round((expDate.getTime() - today.getTime()) / 86400000) : null;
            const ddmmyyyy = fmtDate(state.expiryIso);

            if (diffDays !== null && diffDays <= 0) {
                const msgAgo = diffDays === 0 ? 'ينتهي اليوم!' : `منتهي منذ ${Math.abs(diffDays)} يوم`;
                card.style.background = '#fef2f2';
                card.style.border = '1.5px solid #fca5a5';
                card.style.color = '#991b1b';
                card.innerHTML = `<span>⛔</span><span>تاريخ الانتهاء المحسوب تلقائياً: <b dir="ltr">${ddmmyyyy}</b> — <b>(${msgAgo})</b></span>`;
            } else if (diffDays !== null && diffDays <= 30) {
                card.style.background = '#fffbeb';
                card.style.border = '1.5px solid #fcd34d';
                card.style.color = '#92400e';
                card.innerHTML = `<span>⏳</span><span>تاريخ الانتهاء المحسوب تلقائياً: <b dir="ltr">${ddmmyyyy}</b> (ينتهي خلال <b>${diffDays} يوم</b>)</span>`;
            } else {
                card.style.background = '#ecfdf5';
                card.style.border = '1.5px solid #86efac';
                card.style.color = '#065f46';
                const remText = diffDays !== null ? ` (متبقي <b>${diffDays} يوم</b>)` : '';
                card.innerHTML = `<span>✅</span><span>تاريخ الانتهاء المحسوب تلقائياً: <b dir="ltr">${ddmmyyyy}</b>${remText}</span>`;
            }
            return;
        }

        if (state && state.legacyExpiryIso) {
            card.style.background = '#eff6ff';
            card.style.border = '1.5px solid #bfdbfe';
            card.style.color = '#1e40af';
            card.innerHTML = `<span>📅</span><span>تاريخ انتهاء مسجل مسبقاً: <b dir="ltr">${fmtDate(state.legacyExpiryIso)}</b> — يمكنك إدخال تاريخ إنتاج ومدة لتحديثه تلقائياً.</span>`;
            return;
        }

        if (state && state.hasProdOnly) {
            card.style.background = '#fffbeb';
            card.style.border = '1.5px dashed #fcd34d';
            card.style.color = '#92400e';
            card.innerHTML = `<span>⏳</span><span>أدخل أو اختر <b>مدة الصلاحية</b> أعلاه ليتم حساب تاريخ الانتهاء فوراً.</span>`;
            return;
        }

        if (state && state.hasShelfLifeOnly && state.slVal > 0) {
            const label = getUnitArabicLabel(state.slUnit, state.slVal);
            card.style.background = '#eff6ff';
            card.style.border = '1.5px dashed #93c5fd';
            card.style.color = '#1e40af';
            card.innerHTML = `<span>💾</span><span>مدة الصلاحية محفوظة (<b>${state.slVal} ${label}</b>) — أدخل <b>تاريخ الإنتاج</b> فقط في أي وقت لحساب الانتهاء تلقائياً.</span>`;
            return;
        }

        card.style.background = '#f1f5f9';
        card.style.border = '1.5px dashed #cbd5e1';
        card.style.color = '#475569';
        card.innerHTML = `<span>💡</span><span>أدخل «تاريخ الإنتاج» واختر «مدة الصلاحية» ليتم حساب تاريخ الانتهاء وحفظ المدة للصنف تلقائياً.</span>`;
    }

    window.recalcProductExpiryFromInputs = function (options = {}) {
        const pdState = window.getProductModalProductionDateValue(Boolean(options.expandYear));
        const calEl = document.getElementById('newItemProdDateCalendar');
        if (calEl && pdState.iso) calEl.value = pdState.iso;
        else if (calEl && !pdState.iso && !pdState.partial) calEl.value = '';

        const slValEl = document.getElementById('newItemShelfLifeValue');
        const slUnitEl = document.getElementById('newItemShelfLifeUnit');
        const slVal = slValEl ? (parseInt(slValEl.value, 10) || 0) : 0;
        const slUnit = slUnitEl ? (slUnitEl.value || 'months') : 'months';
        const expInput = document.getElementById('newItemExpiry');

        highlightShelfLifePresetChips(slVal, slUnit);

        if (pdState.invalid) {
            if (expInput) expInput.value = '';
            updateExpiryPreviewCardUI({ invalid: true, invalidMessage: pdState.message });
            return '';
        }

        if (pdState.iso && slVal > 0 && typeof window.calculateExpiryDateFromProduction === 'function') {
            const computed = window.calculateExpiryDateFromProduction(pdState.iso, slVal, slUnit);
            if (expInput) expInput.value = computed;
            updateExpiryPreviewCardUI({ expiryIso: computed, fromCalc: true });
            return computed;
        }

        if (options.preserveLegacyIfEmpty && expInput && expInput.value && !pdState.iso && !pdState.partial) {
            updateExpiryPreviewCardUI({ legacyExpiryIso: expInput.value });
            return expInput.value;
        }

        if (expInput && !options.preserveLegacyIfEmpty) {
            expInput.value = '';
        }

        if (pdState.iso && slVal <= 0) {
            updateExpiryPreviewCardUI({ hasProdOnly: true });
        } else if (!pdState.iso && slVal > 0) {
            updateExpiryPreviewCardUI({ hasShelfLifeOnly: true, slVal, slUnit });
        } else {
            updateExpiryPreviewCardUI({});
        }
        return expInput ? expInput.value : '';
    };

    window.handleProdDateSegmentInput = function (segment, inputEl) {
        if (!inputEl) return;
        const digits = String(inputEl.value || '').replace(/\D/g, '');
        if (inputEl.value !== digits) inputEl.value = digits;

        if (segment === 'day' && digits.length === 2) {
            const mEl = getProdSegmentEl('month');
            if (mEl) { mEl.focus(); mEl.select(); }
        } else if (segment === 'month' && digits.length === 2) {
            const yEl = getProdSegmentEl('year');
            if (yEl) { yEl.focus(); yEl.select(); }
        }
        window.recalcProductExpiryFromInputs({ expandYear: false });
    };

    window.finalizeProdDateSegment = function (segment, inputEl) {
        if (!inputEl) return;
        const digits = String(inputEl.value || '').replace(/\D/g, '');
        if ((segment === 'day' || segment === 'month') && digits.length === 1) {
            inputEl.value = '0' + digits;
        } else if (segment === 'year' && digits.length === 2) {
            inputEl.value = '20' + digits;
        }
        window.recalcProductExpiryFromInputs({ expandYear: true });
    };

    window.handleProdDateSegmentKeydown = function (segment, event) {
        if (!event) return;
        const key = event.key;
        const el = event.target;
        if (key === '/' || key === '-' || key === '.') {
            event.preventDefault();
            window.finalizeProdDateSegment(segment, el);
            const nextEl = segment === 'day'
                ? getProdSegmentEl('month')
                : (segment === 'month' ? getProdSegmentEl('year') : document.getElementById('newItemShelfLifeValue'));
            if (nextEl) { nextEl.focus(); nextEl.select(); }
            return;
        }
        if (key === 'Backspace' && el && el.value === '') {
            const prevEl = segment === 'year'
                ? getProdSegmentEl('month')
                : (segment === 'month' ? getProdSegmentEl('day') : null);
            if (prevEl) {
                event.preventDefault();
                prevEl.focus();
            }
        }
    };

    window.handleProdDatePaste = function (event) {
        const text = (event.clipboardData || window.clipboardData)?.getData('text') || '';
        const trimmed = text.trim();
        let iso = '';
        const dmy = trimmed.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
        const ymd = trimmed.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})$/);
        if (ymd) {
            iso = `${ymd[1]}-${pad2(ymd[2])}-${pad2(ymd[3])}`;
        } else if (dmy) {
            const yr = dmy[3].length === 2 ? '20' + dmy[3] : dmy[3];
            iso = `${yr}-${pad2(dmy[2])}-${pad2(dmy[1])}`;
        }
        if (iso) {
            event.preventDefault();
            window.setProductProdDateInputs(iso);
            window.recalcProductExpiryFromInputs({ expandYear: true });
        }
    };

    window.openProdDateCalendarPicker = function () {
        const cal = document.getElementById('newItemProdDateCalendar');
        if (!cal) return;
        if (typeof cal.showPicker === 'function') {
            try { cal.showPicker(); return; } catch (_) { }
        }
        cal.focus();
        cal.click();
    };

    window.syncProdDateFromCalendar = function (isoVal) {
        window.setProductProdDateInputs(isoVal);
        window.recalcProductExpiryFromInputs({ expandYear: true });
    };

    window.setProductProdDatePreset = function (offsetOrKeyword) {
        const d = new Date();
        if (offsetOrKeyword === 'monthStart') {
            d.setDate(1);
        } else {
            const offset = parseInt(offsetOrKeyword, 10) || 0;
            d.setDate(d.getDate() + offset);
        }
        const iso = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
        window.setProductProdDateInputs(iso);
        window.recalcProductExpiryFromInputs({ expandYear: true });
    };

    window.onShelfLifeInputChange = function () {
        window.recalcProductExpiryFromInputs({ expandYear: true });
    };

    window.applyShelfLifePreset = function (val, unit = 'months') {
        const valEl = document.getElementById('newItemShelfLifeValue');
        const unitEl = document.getElementById('newItemShelfLifeUnit');
        if (valEl) valEl.value = String(val);
        if (unitEl) unitEl.value = unit;
        window.recalcProductExpiryFromInputs({ expandYear: true });
    };

    window.clearProductExpiryInputs = function () {
        window.setProductProdDateInputs('');
        const valEl = document.getElementById('newItemShelfLifeValue');
        const unitEl = document.getElementById('newItemShelfLifeUnit');
        const expEl = document.getElementById('newItemExpiry');
        if (valEl) valEl.value = '';
        if (unitEl) unitEl.value = 'months';
        if (expEl) expEl.value = '';
        window.recalcProductExpiryFromInputs({ expandYear: false, preserveLegacyIfEmpty: false });
    };

    window.resetProductExpiryTabInputs = function () {
        window.clearProductExpiryInputs();
    };

    window.syncProductExpiryTabFromProduct = function (p) {
        window.setProductProdDateInputs(p && p.productionDate ? p.productionDate : '');
        const valEl = document.getElementById('newItemShelfLifeValue');
        const unitEl = document.getElementById('newItemShelfLifeUnit');
        const expEl = document.getElementById('newItemExpiry');
        if (valEl) valEl.value = (p && parseInt(p.shelfLifeValue, 10) > 0) ? String(p.shelfLifeValue) : '';
        if (unitEl) unitEl.value = (p && p.shelfLifeUnit) ? p.shelfLifeUnit : 'months';
        if (expEl) expEl.value = (p && p.expiry) ? p.expiry : '';
        window.recalcProductExpiryFromInputs({ expandYear: true, preserveLegacyIfEmpty: true });
    };
})();
