// ============================================================
//  التحويلات بين المخازن والفروع (Warehouse Transfers Engine)
// ============================================================
window.transferItemsBatch = window.transferItemsBatch || [];
var transferItemsBatch = window.transferItemsBatch;

window.getTransferPriceType = function () {
    let tType = null;
    if (typeof getStore === 'function') {
        tType = getStore('transferPriceType');
    }
    if (!tType) {
        try {
            const settingsObj = JSON.parse((typeof getStore === 'function' ? getStore('pos_settings') : null) || '{}');
            tType = settingsObj.transferPriceType;
        } catch (e) { }
    }
    return tType || 'cost';
};

window.getTransferPriceLabel = function () {
    const priceType = window.getTransferPriceType();
    if (priceType === 'retail') return 'سعر التحويل (قطاعي)';
    if (priceType === 'wholesale') return 'سعر التحويل (جملة)';
    return 'سعر التحويل (التكلفة)';
};

window.getEffectiveTransferPrice = function (product, variant = null, unit = null) {
    if (!product) return 0;
    const priceType = window.getTransferPriceType();
    const factor = (unit && parseFloat(unit.factor) > 0) ? parseFloat(unit.factor) : 1;

    let price = 0;
    if (variant) {
        if (priceType === 'retail') {
            price = parseFloat(variant.price) || parseFloat(product.price) || 0;
        } else if (priceType === 'wholesale') {
            price = parseFloat(variant.wholesale) || parseFloat(variant.wholesalePrice) || parseFloat(product.wholesale) || parseFloat(product.wholesalePrice) || parseFloat(variant.price) || parseFloat(product.price) || 0;
        } else {
            // cost (افتراضي)
            price = parseFloat(variant.cost) || parseFloat(product.cost) || 0;
        }
    } else {
        if (priceType === 'retail') {
            price = (unit && unit.price !== undefined && parseFloat(unit.price) > 0) ? parseFloat(unit.price) : (parseFloat(product.price) || 0);
        } else if (priceType === 'wholesale') {
            price = (unit && unit.wholesale !== undefined && parseFloat(unit.wholesale) > 0) ? parseFloat(unit.wholesale) : (parseFloat(product.wholesale) || parseFloat(product.wholesalePrice) || parseFloat(product.price) || 0);
        } else {
            // cost (افتراضي)
            price = (unit && unit.cost !== undefined && parseFloat(unit.cost) > 0) ? parseFloat(unit.cost) : (parseFloat(product.cost) || 0);
        }
    }

    if (unit && factor > 1 && priceType !== 'cost' && (!unit.price || unit.price === product.price)) {
        price = price * factor;
    }
    return parseFloat(price) || 0;
};

window.openTransferModal = function (isEdit = false) {
    if (typeof checkPermission === 'function' && !checkPermission('stock_transfer')) return;

    // دمج الشاشة في نظام التبويبات المتعددة
    if (typeof switchSection === 'function') {
        switchSection('stock-transfer');
    }

    if (!isEdit) {
        window.transferItemsBatch = [];
        transferItemsBatch = window.transferItemsBatch;
    }

    const tbody = document.getElementById('transferTableBody');

    if (tbody) tbody.innerHTML = '';

    // تهيئة التاريخ والوقت تلقائياً
    if (!isEdit) {
        if (document.getElementById('transferDate')) {
            const el = document.getElementById('transferDate');
            el.value = new Date().toLocaleDateString('en-CA');
            el.removeAttribute('data-touched');
            delete el.dataset.touched;
        }
        if (document.getElementById('transferTime')) {
            const el = document.getElementById('transferTime');
            el.value = new Date().toTimeString().slice(0, 5);
            el.removeAttribute('data-touched');
            delete el.dataset.touched;
        }
        if (document.getElementById('transferNotes')) {
            document.getElementById('transferNotes').value = '';
        }
    } else {
        const effDt = (typeof editingOriginalDate !== 'undefined' && editingOriginalDate) ? editingOriginalDate : window.editingOriginalDate;
        if (document.getElementById('transferDate') && effDt && effDt.iso) {
            const el = document.getElementById('transferDate');
            el.value = effDt.iso;
            el.removeAttribute('data-touched');
            delete el.dataset.touched;
        }
        if (document.getElementById('transferTime') && effDt && effDt.time) {
            const el = document.getElementById('transferTime');
            el.value = effDt.time;
            el.removeAttribute('data-touched');
            delete el.dataset.touched;
        }
    }

    // حساب إجمالي المخزون في كل الفروع (للأصناف النشطة فقط)
    const activeProducts = (productsDB || []).filter(p => p && !p.isDeleted);
    const totalStock = activeProducts.reduce((acc, p) => acc + (parseFloat(p.stock) || 0), 0);
    const totalValue = activeProducts.reduce((acc, p) => acc + ((parseFloat(p.stock) || 0) * (parseFloat(p.cost) || 0)), 0);

    const stockCountElem = document.getElementById('allWhStockCount');
    const stockValueElem = document.getElementById('allWhStockValue');

    if (stockCountElem) stockCountElem.innerText = `${totalStock.toLocaleString()} قطعة`;
    if (stockValueElem) stockValueElem.innerText = `${totalValue.toLocaleString()} ج.م`;

    document.getElementById('transferModal').classList.remove('hidden');

    // 1. جمع الأصناف فقط إذا تم تحديد مربعات صح (Checkbox) صريحة في جدول المخزن
    const checkedBoxes = document.querySelectorAll('.inv-row-check:checked');
    if (!isEdit && checkedBoxes.length > 0) {
        if (!window.transferItemsBatch) window.transferItemsBatch = [];
        checkedBoxes.forEach(chk => {
            const tr = chk.closest('tr');
            const pId = tr ? tr.getAttribute('data-id') : null;
            const product = pId ? productsDB.find(p => p.id == pId) : null;
            if (product && !window.transferItemsBatch.some(item => item.id == product.id)) {
                window.transferItemsBatch.push({
                    id: product.id,
                    name: product.name,
                    stock: product.stock,
                    sourceStock: product.stock,
                    qty: 1,
                    price: window.getEffectiveTransferPrice(product),
                    unitName: product.unit || 'قطعة',
                    unitFactor: 1
                });
            }
        });
        transferItemsBatch = window.transferItemsBatch;
    }

    // 2. تصفير مربع البحث وحقول الهيدر بالكامل
    const pSearch = document.getElementById('transferProductSearch');
    if (pSearch) pSearch.value = '';

    const searchResults = document.getElementById('transferSearchResults');
    if (searchResults) {
        searchResults.innerHTML = '';
        searchResults.classList.add('hidden');
    }

    if (document.getElementById('transferSize')) document.getElementById('transferSize').value = '';
    if (document.getElementById('transferColor')) document.getElementById('transferColor').value = '';
    if (document.getElementById('transferQty')) document.getElementById('transferQty').value = '1';
    if (document.getElementById('transferPrice')) document.getElementById('transferPrice').value = '';
    selectedTransferProductId = null;
    currentTransferHeaderUnit = null;
    window._pendingTransferVariant = null;

    // 3. تعبئة قائمة المخازن
    const wFrom = document.getElementById('transferFrom');

    if (wFrom) {

        wFrom.innerHTML = '';

        const whList = (typeof warehouses !== 'undefined' && Array.isArray(warehouses)) ? warehouses : (window.warehouses || []);

        whList.forEach(w => {

            if (w && w.name) {
                wFrom.innerHTML += `<option value="${w.name}">${w.name}</option>`;
            }

        });

        updateTransferToList();

    }

    renderTransferTable();

    // تطبيق تخصيص الأعمدة فور الفتح

    applyTransferColVisibility();

    document.getElementById('transferModal').classList.remove('hidden');

    // تركيز تلقائي على أول خانة كمية لسرعة الإنجاز

    setTimeout(() => {

        const firstQty = document.querySelector('#transferBatchTableBody input');

        if (firstQty) firstQty.focus();

    }, 300);

}

window.closeTransferModal = function (isFromTabClose = false) {
    const modal = document.getElementById('transferModal');
    if (modal) {
        modal.classList.add('hidden');
        modal.style.setProperty('display', 'none', 'important');
    }

    if (document.body) {
        document.body.classList.remove('has-fullscreen-tab');
    }

    // إعادة ضبط وضع التعديل وتفريغ القائمة بالكامل (فقط إذا كان التعديل يخص التحويل المخزني)
    if (window.editingInvoiceType === 'تحويل مخزني 🚚' || editingInvoiceType === 'تحويل مخزني 🚚') {
        isEditMode = false;
        window.isEditMode = false;
        editingInvoiceId = null;
        window.editingInvoiceId = null;
        editingOriginalDate = null;
        window.editingOriginalDate = null;
        editingInvoiceType = null;
        window.editingInvoiceType = null;
    }
    window.transferItemsBatch = [];
    transferItemsBatch = window.transferItemsBatch;

    const tDate = document.getElementById('transferDate');
    if (tDate) {
        tDate.value = new Date().toLocaleDateString('en-CA');
        tDate.removeAttribute('data-touched');
        delete tDate.dataset.touched;
    }
    const tTime = document.getElementById('transferTime');
    if (tTime) {
        tTime.value = new Date().toTimeString().slice(0, 5);
        tTime.removeAttribute('data-touched');
        delete tTime.dataset.touched;
    }

    const pSearch = document.getElementById('transferProductSearch');
    if (pSearch) pSearch.value = '';
    const searchResults = document.getElementById('transferSearchResults');
    if (searchResults) {
        searchResults.innerHTML = '';
        searchResults.classList.add('hidden');
    }
    if (document.getElementById('transferSize')) document.getElementById('transferSize').value = '';
    if (document.getElementById('transferColor')) document.getElementById('transferColor').value = '';
    if (document.getElementById('transferQty')) document.getElementById('transferQty').value = '1';
    if (document.getElementById('transferPrice')) document.getElementById('transferPrice').value = '';
    if (document.getElementById('transferNotes')) document.getElementById('transferNotes').value = '';
    selectedTransferProductId = null;
    currentTransferHeaderUnit = null;
    window._pendingTransferVariant = null;

    renderTransferTable();

    // إغلاق التبويب الرسمي والرجوع السلس للتبويب السابق
    if (!isFromTabClose) {
        if (typeof openTabs !== 'undefined' && Array.isArray(openTabs)) {
            const trTab = openTabs.find(t => (typeof activeTabId !== 'undefined' && t.id === activeTabId && t.type === 'stock-transfer')) || openTabs.find(t => t.type === 'stock-transfer');
            if (trTab && typeof actuallyCloseTab === 'function') {
                actuallyCloseTab(trTab.id);
            } else if (typeof switchSection === 'function') {
                const fallbackTab = openTabs.find(t => t.type !== 'stock-transfer') || { type: 'dashboard' };
                switchSection(fallbackTab.type, true, fallbackTab.id);
            }
        } else if (typeof switchSection === 'function') {
            switchSection('inventory');
        }
    }
}

let currentTransferHeaderUnit = null;

window.fillTransferHeaderWithUnit = function (product, unit) {

    selectedTransferProductId = product.id;

    currentTransferHeaderUnit = unit;

    document.getElementById('transferProductSearch').value = product.name;

    // تحديث مربع الإجمالي ليظهر مجموع المخزنين المختارين حالياً للصنف

    const wFrom = document.getElementById('transferFrom').value;

    const wTo = document.getElementById('transferTo').value;

    if (typeof getWarehouseStock === 'function') {

        const s1 = getWarehouseStock(product.name, wFrom);

        const s2 = getWarehouseStock(product.name, wTo);

        const total = s1 + s2;

        const stockElem = document.getElementById('allWhStockCount');

        if (stockElem) stockElem.innerText = `${total.toFixed(2)} ${unit.unitName}`;

    }

    const priceInput = document.getElementById('transferPrice');

    if (priceInput) {

        priceInput.value = window.getEffectiveTransferPrice(product, null, unit).toFixed(2);

    }

    document.getElementById('transferQty').focus();

    document.getElementById('transferQty').select();

}

window.showCombinedStock = function () {

    if (!selectedTransferProductId) {

        return showToast("🔍 يرجى البحث عن صنف أولاً لعرض أرصدته في المخازن", "info");

    }

    const p = productsDB.find(x => x.id == selectedTransferProductId);

    if (!p) return;

    const unitName = currentTransferHeaderUnit ? currentTransferHeaderUnit.unitName : (p.unit || 'قطعة');

    const factor = (currentTransferHeaderUnit && parseFloat(currentTransferHeaderUnit.factor) > 0) ? parseFloat(currentTransferHeaderUnit.factor) : 1;

    if (typeof getWarehouseStock === 'function') {

        let whRows = '';

        let grandTotal = 0;

        warehouses.forEach(wh => {

            const stock = getWarehouseStock(p.name, wh.name) / factor;

            grandTotal += stock;

            whRows += `

                        <div style="display:flex; justify-content:space-between; padding: 10px 0; border-bottom: 1px solid #f1f5f9; font-family: 'Segoe UI', Tahoma, sans-serif;">

                            <span style="font-weight:700; color:#475569;">🏢 ${wh.name}:</span>

                            <span style="color:#4f46e5; font-weight:900; background: #eef2ff; padding: 2px 10px; border-radius: 8px;">${stock.toFixed(2)} ${unitName}</span>

                        </div>

                    `;

        });

        showCustomAlert({

            type: 'info',

            titleText: `📊 تفاصيل الأرصدة: ${p.name}`,

            msg: `

                        <div style="text-align:right; max-height: 350px; overflow-y: auto; padding-right: 5px;">

                            ${whRows}

                            <div style="display:flex; justify-content:space-between; padding: 15px; margin-top: 15px; border: 2px solid #e0e7ff; background: #f8fafc; border-radius: 12px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">

                                <span style="font-weight:900; color:#1e1b4b;">🌍 الإجمالي في كل المخازن:</span>

                                <span style="color:#4338ca; font-weight:900; font-size:1.2rem;">${grandTotal.toFixed(2)} ${unitName}</span>

                            </div>

                        </div>

                    `,

            confirmText: 'فهمت ✅'

        });

    }

}

// =========================================================================
// 🛡️ حساب إجمالي الكميات المعلقة قيد التحويل لصنف وتشكيلة من مخزن محدد
// =========================================================================
window.getPendingTransferBaseQty = function (productId, productName, size, color, sourceWarehouse, excludeInvoiceId) {
    if (typeof transactions === 'undefined' || !Array.isArray(transactions)) return 0;
    if (arguments.length === 4 || (arguments.length === 5 && !sourceWarehouse && color)) {
        sourceWarehouse = color;
        color = size;
        size = productName;
        productName = '';
    }
    const cleanAttr = (typeof window.cleanAttr === 'function') ? window.cleanAttr : (val) => {
        const s = String(val || '').trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىي]/g, 'ي').replace(/\s+/g, ' ');
        if (!s || s === 'قياسي' || s === 'موحد' || s === 'عام' || s === '-') return '';
        return s;
    };
    const cSize = cleanAttr(size);
    const cColor = cleanAttr(color);
    const cleanWH = String(sourceWarehouse || '').trim();
    if (!cleanWH) return 0;

    let pendingTotal = 0;
    transactions.forEach(t => {
        if (!t || t.transferStatus !== 'pending') return;
        if (!t.type || !t.type.includes('تحويل')) return;
        if (excludeInvoiceId && (String(t.invoiceId) === String(excludeInvoiceId) || String(t.id) === String(excludeInvoiceId))) return;

        const tSource = String(t.sourceWarehouse || '').trim();
        if (tSource !== cleanWH) return;

        const isMatchProd = (productId && (String(t.productId) === String(productId) || t.productId == productId)) ||
            (t.product && productName && t.product === productName);
        if (!isMatchProd) return;

        const tSize = cleanAttr(t.selectedSize || t.size || '');
        const tColor = cleanAttr(t.selectedColor || t.color || '');
        if (tSize === cSize && tColor === cColor) {
            const factor = (parseFloat(t.unitFactor) > 0) ? parseFloat(t.unitFactor) : 1;
            pendingTotal += (parseFloat(t.qty) || 0) * factor;
        }
    });

    if (Array.isArray(window.inTransitTransfersCache)) {
        window.inTransitTransfersCache.forEach(tr => {
            if (!tr || tr.transferStatus !== 'pending') return;
            if (excludeInvoiceId && (String(tr.invoiceId) === String(excludeInvoiceId) || String(tr.id) === String(excludeInvoiceId))) return;
            const trSource = String(tr.sourceWarehouse || '').trim();
            if (trSource !== cleanWH) return;

            const alreadyInTrans = transactions.some(t => String(t.invoiceId) === String(tr.id) || String(t.id) === String(tr.id));
            if (alreadyInTrans) return;

            if (Array.isArray(tr.items)) {
                tr.items.forEach(it => {
                    const isMatchProd = (productId && (String(it.productId || it.id) === String(productId))) ||
                        (it.product && productName && it.product === productName);
                    if (!isMatchProd) return;
                    const itSize = cleanAttr(it.selectedSize || it.size || '');
                    const itColor = cleanAttr(it.selectedColor || it.color || '');
                    if (itSize === cSize && itColor === cColor) {
                        const factor = (parseFloat(it.unitFactor) > 0) ? parseFloat(it.unitFactor) : 1;
                        pendingTotal += (parseFloat(it.qty) || 0) * factor;
                    }
                });
            }
        });
    }

    return pendingTotal;
};

window.renderTransferTable = function () {
    const tbody = document.getElementById('transferTableBody');
    const emptyState = document.getElementById('transferEmptyState');
    if (!tbody) return;

    // ضمان المزامنة الكاملة لمصفوفة التحويلات
    if (!window.transferItemsBatch) window.transferItemsBatch = [];
    transferItemsBatch = window.transferItemsBatch;

    // تحديث اسم عمود السعر في جدول التحويل حسب الإعدادات
    const thPrice = document.querySelector('.col-tr-price');
    if (thPrice && typeof window.getTransferPriceLabel === 'function') {
        thPrice.innerText = window.getTransferPriceLabel();
    }

    tbody.innerHTML = '';
    let totalVal = 0;
    let itemsCount = window.transferItemsBatch.length;

    if (itemsCount === 0) {
        if (emptyState) emptyState.style.display = 'block';
    } else {
        if (emptyState) emptyState.style.display = 'none';
    }

    const activeWH = ((typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName) ? currentUser.warehouseName : 'المخزن الرئيسي').trim();
    const wFrom = (document.getElementById('transferFrom')?.value || document.getElementById('transferFromWarehouse')?.value || activeWH).trim();

    window.transferItemsBatch.forEach((item, index) => {
        // تحديث الرصيد الفعلي للصنف والتشكيلة في المخزن المحول منه فوراً
        const p = (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB.find(prod => prod.id === item.id || prod.name === item.name) : null;
        if (p) {
            const factor = (parseFloat(item.unitFactor) > 0) ? parseFloat(item.unitFactor) : 1;
            if (p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
                const sSize = String(item.size || item.selectedSize || '').trim();
                const sColor = String(item.color || item.selectedColor || '').trim();
                const matchedVar = p.variants.find(v =>
                    (String(v.size || '').trim() === sSize) &&
                    (String(v.color || '').trim() === sColor)
                ) || p.variants.find(v =>
                    (!sSize || String(v.size || '').trim() === sSize) &&
                    (!sColor || String(v.color || '').trim() === sColor)
                );
                if (matchedVar) {
                    let rawStock = window.FashionStockEngine
                        ? window.FashionStockEngine.getVariantStock(matchedVar, wFrom)
                        : ((matchedVar.warehouseStocks && typeof matchedVar.warehouseStocks === 'object' && matchedVar.warehouseStocks[wFrom] !== undefined) ? (parseFloat(matchedVar.warehouseStocks[wFrom]) || 0) : 0);
                    const pendingQty = (typeof window.getPendingTransferBaseQty === 'function')
                        ? window.getPendingTransferBaseQty(p.id, p.name, sSize, sColor, wFrom, (typeof isEditMode !== 'undefined' && isEditMode && typeof editingInvoiceId !== 'undefined') ? editingInvoiceId : null)
                        : 0;
                    const availStock = Math.max(0, rawStock - pendingQty);
                    item.stock = availStock / factor;
                    item.sourceStock = item.stock;
                } else {
                    item.stock = 0;
                    item.sourceStock = 0;
                }
            } else {
                let rawStock = window.FashionStockEngine
                    ? window.FashionStockEngine.getProductStock(p, wFrom)
                    : ((p.warehouseStocks && typeof p.warehouseStocks === 'object' && p.warehouseStocks[wFrom] !== undefined) ? (parseFloat(p.warehouseStocks[wFrom]) || 0) : 0);
                const pendingQty = (typeof window.getPendingTransferBaseQty === 'function')
                    ? window.getPendingTransferBaseQty(p.id, p.name, '', '', wFrom, (typeof isEditMode !== 'undefined' && isEditMode && typeof editingInvoiceId !== 'undefined') ? editingInvoiceId : null)
                    : 0;
                const availStock = Math.max(0, rawStock - pendingQty);
                item.stock = availStock / factor;
                item.sourceStock = item.stock;
            }
        }

        const itemTotal = (item.qty * item.price);
        totalVal += itemTotal;

        const tr = document.createElement('tr');
        tr.style.borderBottom = '1px solid #e2e8f0';

        const { sizeElement, colorElement } = (typeof renderVariantSelectElements === 'function')
            ? renderVariantSelectElements(item, index, 'transfer')
            : { sizeElement: `<span style="color:#cbd5e1;">-</span>`, colorElement: `<span style="color:#cbd5e1;">-</span>` };

        tr.innerHTML = `

                    <td class="col-tr-name" style="padding: 12px 15px; font-size: 0.95rem; font-weight: bold; color: #1e293b; border-left: 1px solid #e2e8f0; text-align: right;">

                        ${item.name} 

                        <span style="font-size:0.75rem; color:#64748b; font-weight:normal;">(${item.unitName || '---'})</span>

                    </td>

                    <td class="col-tr-size" style="padding: 8px; text-align: center; border-left: 1px solid #e2e8f0;">
                        ${sizeElement}
                    </td>

                    <td class="col-tr-color" style="padding: 8px; text-align: center; border-left: 1px solid #e2e8f0;">
                        ${colorElement}
                    </td>

                    <td class="col-tr-stock" style="padding: 12px; text-align: center; color: #64748b; font-size: 0.9rem; font-weight: bold; border-left: 1px solid #e2e8f0;">${item.stock}</td>

                    <td class="col-tr-qty" style="padding: 12px; border-left: 1px solid #e2e8f0;">

                        <input type="number" value="${item.qty}" min="1" max="${item.stock || 99999}" class="search-input" 

                            style="height: 38px; border-radius: 8px; text-align: center; font-weight: 900; border: 2px solid #e2e8f0; width: 100%;"

                            oninput="window.updateTransferItem(${index}, 'qty', this.value, false, this)"
                            onblur="window.updateTransferItem(${index}, 'qty', this.value, true, this)"
                            onchange="window.updateTransferItem(${index}, 'qty', this.value, true, this)">

                    </td>

                    <td class="col-tr-price" style="padding: 12px; border-left: 1px solid #e2e8f0;">

                        <input type="number" value="${item.price}" class="search-input" 

                            style="height: 38px; border-radius: 8px; text-align: center; color: var(--main-blue); font-weight: 900; border: 2px solid #e2e8f0; width: 100%;"

                            oninput="window.updateTransferItem(${index}, 'price', this.value, false, this)"
                            onblur="window.updateTransferItem(${index}, 'price', this.value, true, this)">

                    </td>

                    <td class="col-tr-total" style="padding: 12px; text-align: center; font-weight: 900; color: #1a4d2e; font-size: 1rem; background: rgba(26, 77, 46, 0.03); border-left: 1px solid #e2e8f0;">

                        ${itemTotal.toFixed(2)}

                    </td>

                    <td class="col-tr-delete" style="padding: 12px; text-align: center;">

                        <button onclick="window.removeTransferItem(${index})" style="background: #fee2e2; border: none; color: #ef4444; width: 35px; height: 35px; border-radius: 10px; cursor: pointer; font-size: 1rem; transition: 0.3s; display: flex; align-items: center; justify-content: center; margin: 0 auto;">🗑️</button>

                    </td>

                `;

        tbody.appendChild(tr);

    });

    // تحديث الإجماليات في الفوتر

    const totalValElem = document.getElementById('transferTotalValue');

    const itemsCountElem = document.getElementById('transferItemsCount');

    if (totalValElem) totalValElem.innerText = totalVal.toFixed(2) + ' ج.م';

    if (itemsCountElem) itemsCountElem.innerText = itemsCount;

    // إعادة تطبيق حالة الأعمدة المخصصة

    applyTransferColVisibility();

}

function printTransferNote() {
    const batch = window.transferItemsBatch || [];
    if (batch.length === 0) return showToast("⚠️ القائمة فارغة!", "warning");

    const wFrom = document.getElementById('transferFrom').value;

    const wTo = document.getElementById('transferTo').value;

    const shopName = document.getElementById('shopName')?.value || 'بـيـان POS';
    const shopAddress = document.getElementById('shopAddress')?.value || '';
    const shopPhone = document.getElementById('shopPhone1')?.value || '';
    const footerMsg = document.getElementById('printFooterMsg')?.value || 'شكراً لزيارتكم!';

    let itemsHtml = (window.transferItemsBatch || []).map((item, idx) => {
        const pInfo = (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) ? productsDB.find(p => p.id === item.id || p.name === item.name) : null;
        const variants = (pInfo && pInfo.variants && Array.isArray(pInfo.variants)) ? pInfo.variants : [];

        let sSize = item.size || item.selectedSize || '';
        let sColor = item.color || item.selectedColor || '';

        if ((!sSize || sSize === '-') && variants.length === 1) {
            sSize = variants[0].size || '';
        }
        if ((!sColor || sColor === '-') && variants.length === 1) {
            sColor = variants[0].color || '';
        }

        const displaySize = (sSize && sSize !== '-') ? sSize : 'عام';
        const displayColor = (sColor && sColor !== '-') ? sColor : 'عام';

        const _showTransferVars = !(typeof document !== 'undefined' && document.body && document.body.classList.contains('bayan-variants-disabled'));
        return `
                <tr>
                    <td style="padding: 6px 8px; border: 1px solid #000;">${idx + 1}</td>
                    <td style="text-align:right; padding: 6px 10px; border: 1px solid #000; font-weight:bold;">
                        ${item.name}
                    </td>
                    ${_showTransferVars ? `<td style="padding: 6px 8px; border: 1px solid #000; font-weight:bold; color:#047857;">${displaySize}</td><td style="padding: 6px 8px; border: 1px solid #000; font-weight:bold; color:#1d4ed8;">${displayColor}</td>` : ''}
                    <td style="padding: 6px 8px; border: 1px solid #000; font-weight:bold;">${item.qty} ${item.unitName || ''}</td>
                    <td style="padding: 6px 8px; border: 1px solid #000;">${(parseFloat(item.price) || 0).toFixed(2)}</td>
                    <td style="padding: 6px 8px; border: 1px solid #000; font-weight:bold;">${((parseFloat(item.qty) || 0) * (parseFloat(item.price) || 0)).toFixed(2)}</td>
                </tr>
                `;
    }).join('');

    const _showTransferVars = !(typeof document !== 'undefined' && document.body && document.body.classList.contains('bayan-variants-disabled'));

    const totalValue = (window.transferItemsBatch || []).reduce((acc, item) => acc + (item.qty * item.price), 0);

    const content = `

                <div class="print-container" style="direction:rtl; font-family:Cairo, sans-serif; padding: 20px; background: #ffffff !important; background-image: none !important;">

                    <div style="text-align:center; border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 20px;">

                        <h1 style="margin:0;">${shopName}</h1>
                        ${shopAddress ? `<div style="font-size:12px; color:#555; margin-top:2px;">${shopAddress}</div>` : ''}
                        ${shopPhone ? `<div style="font-size:12px; color:#555; margin-top:2px;">هاتف: ${shopPhone}</div>` : ''}

                        <h2 style="margin:5px 0; background:#000; color:#fff; display:inline-block; padding:5px 20px; border-radius:5px;">إذن تحويل مخزني</h2>

                    </div>

                    <div style="display:flex; justify-content:space-between; margin-bottom: 20px; font-weight:bold;">

                        <div>من مخزن: <span style="text-decoration:underline;">${wFrom}</span></div>

                        <div>إلى مخزن: <span style="text-decoration:underline;">${wTo}</span></div>

                        <div>التاريخ: ${new Date().toLocaleString('ar-EG')}</div>

                    </div>

                    <table style="width:100%; border-collapse:collapse; text-align:center;" border="1">

                        <thead>

                            <tr style="background:#f0f0f0;">

                                <th style="padding: 8px; border: 1px solid #000;">م</th>

                                <th style="padding: 8px; border: 1px solid #000; text-align:right;">الصنف</th>

                                ${_showTransferVars ? `<th style="padding: 8px; border: 1px solid #000;">المقاس</th><th style="padding: 8px; border: 1px solid #000;">اللون</th>` : ''}

                                <th style="padding: 8px; border: 1px solid #000;">الكمية</th>

                                <th style="padding: 8px; border: 1px solid #000;">${typeof window.getTransferPriceLabel === 'function' ? window.getTransferPriceLabel() : 'سعر التحويل'}</th>

                                <th style="padding: 8px; border: 1px solid #000;">الإجمالي</th>

                            </tr>

                        </thead>

                        <tbody>${itemsHtml}</tbody>

                        <tfoot>

                            <tr style="font-weight:bold; background:#f0f0f0;">

                                <td colspan="${_showTransferVars ? 6 : 4}" style="padding: 8px; border: 1px solid #000;">إجمالي قيمة التحويل</td>

                                <td style="padding: 8px; border: 1px solid #000;">${totalValue.toFixed(2)}</td>

                            </tr>

                        </tfoot>

                    </table>

                    <div style="margin-top:50px; display:flex; justify-content:space-between;">

                        <div style="text-align:center;">توقيع أمين المخزن (المصدر)<br><br>...........................</div>

                        <div style="text-align:center;">توقيع المستلم (الوجهة)<br><br>...........................</div>

                    </div>
                    
                    <div style="text-align:center; margin-top:30px; border-top:1px dashed #000; padding-top:10px; font-size:12px;">
                        <div style="font-weight:bold;">${footerMsg}</div>
                        <div>نظام بيان POS - مبيعات متكامل</div>
                    </div>

                </div>

            `;

    // 🖨️ عزل محتوى إذن التحويل وطباعته عبر إطار داخلي معزول ومستقل (Isolated Iframe) على صفحة A4 بيضاء نقية
    let printIframe = document.getElementById('transfer-print-iframe');
    if (printIframe) {
        printIframe.remove();
    }
    printIframe = document.createElement('iframe');
    printIframe.id = 'transfer-print-iframe';
    printIframe.style.cssText = 'position:fixed;right:100%;bottom:100%;width:0;height:0;border:none;visibility:hidden;';
    document.body.appendChild(printIframe);

    const doc = printIframe.contentWindow.document;
    doc.open();
    doc.write(`
        <!DOCTYPE html>
        <html dir="rtl" lang="ar">
        <head>
            <meta charset="utf-8">
            <title>إذن تحويل مخزني - ${wFrom} إلى ${wTo}</title>
            <style>
                @page {
                    size: A4 portrait;
                    margin: 12mm 15mm 15mm 15mm;
                }
                * {
                    box-sizing: border-box !important;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                }
                html, body {
                    margin: 0 !important;
                    padding: 0 !important;
                    background: #ffffff !important;
                    background-color: #ffffff !important;
                    background-image: none !important;
                    color: #000000 !important;
                    font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif;
                    direction: rtl;
                }
                .print-container {
                    width: 100%;
                    max-width: 100%;
                    background: #ffffff !important;
                    background-image: none !important;
                    padding: 0;
                    margin: 0;
                }
                .transfer-header {
                    text-align: center;
                    border-bottom: 2px solid #000000;
                    padding-bottom: 10px;
                    margin-bottom: 14px;
                }
                .transfer-header h1 {
                    margin: 0 0 4px 0;
                    font-size: 1.5rem;
                    font-weight: 900;
                    color: #000000;
                }
                .transfer-badge {
                    margin: 6px 0;
                    background: #000000 !important;
                    color: #ffffff !important;
                    display: inline-block;
                    padding: 4px 20px;
                    border-radius: 4px;
                    font-size: 1.05rem;
                    font-weight: 900;
                }
                .transfer-meta {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 16px;
                    font-weight: 900;
                    font-size: 0.95rem;
                    border: 1.5px solid #000000;
                    border-radius: 6px;
                    padding: 8px 14px;
                    background: #f8fafc;
                }
                table {
                    width: 100%;
                    border-collapse: collapse;
                    text-align: center;
                    margin-bottom: 20px;
                    page-break-inside: auto;
                }
                tr {
                    page-break-inside: avoid;
                    page-break-after: auto;
                }
                thead {
                    display: table-header-group;
                }
                tfoot {
                    display: table-footer-group;
                }
                th {
                    padding: 8px 6px;
                    border: 1.5px solid #000000;
                    background: #f1f5f9 !important;
                    color: #000000 !important;
                    font-weight: 900;
                    font-size: 0.9rem;
                }
                td {
                    padding: 6px 6px;
                    border: 1px solid #000000;
                    font-size: 0.88rem;
                    color: #000000;
                }
                .signatures {
                    margin-top: 35px;
                    display: flex;
                    justify-content: space-between;
                    font-weight: 900;
                    page-break-inside: avoid;
                }
                .footer {
                    text-align: center;
                    margin-top: 25px;
                    border-top: 1px dashed #000000;
                    padding-top: 8px;
                    font-size: 11px;
                    font-weight: bold;
                    page-break-inside: avoid;
                }
            </style>
        </head>
        <body>
            <div class="print-container">
                <div class="transfer-header">
                    <h1>${shopName}</h1>
                    ${shopAddress ? `<div style="font-size:12px; color:#333; margin-top:2px;">${shopAddress}</div>` : ''}
                    ${shopPhone ? `<div style="font-size:12px; color:#333; margin-top:2px;">هاتف: ${shopPhone}</div>` : ''}
                    <div class="transfer-badge">إذن تحويل مخزني</div>
                </div>

                <div class="transfer-meta">
                    <div>من مخزن: <span style="text-decoration:underline;">${wFrom}</span></div>
                    <div>إلى مخزن: <span style="text-decoration:underline;">${wTo}</span></div>
                    <div>التاريخ: ${new Date().toLocaleString('ar-EG')}</div>
                </div>

                <table>
                    <thead>
                        <tr>
                            <th style="width: 40px;">م</th>
                            <th style="text-align: right;">الصنف</th>
                            ${_showTransferVars ? `<th style="width: 80px;">المقاس</th><th style="width: 80px;">اللون</th>` : ''}
                            <th style="width: 85px;">الكمية</th>
                            <th style="width: 100px;">${typeof window.getTransferPriceLabel === 'function' ? window.getTransferPriceLabel() : 'سعر التحويل'}</th>
                            <th style="width: 110px;">الإجمالي</th>
                        </tr>
                    </thead>
                    <tbody>${itemsHtml}</tbody>
                    <tfoot>
                        <tr style="font-weight: bold; background: #f1f5f9;">
                            <td colspan="${_showTransferVars ? 6 : 4}" style="padding: 8px; border: 1.5px solid #000000; font-weight: 900;">إجمالي قيمة التحويل</td>
                            <td style="padding: 8px; border: 1.5px solid #000000; font-weight: 900;">${totalValue.toFixed(2)}</td>
                        </tr>
                    </tfoot>
                </table>

                <div class="signatures">
                    <div style="text-align:center;">توقيع أمين المخزن (المصدر)<br><br>...........................</div>
                    <div style="text-align:center;">توقيع المستلم (الوجهة)<br><br>...........................</div>
                </div>

                <div class="footer">
                    <div>${footerMsg}</div>
                    <div style="margin-top: 3px;">نظام بَيَان POS - إدارة نقاط البيع المتكاملة</div>
                </div>
            </div>
        </body>
        </html>
    `);
    doc.close();

    setTimeout(() => {
        try {
            printIframe.contentWindow.focus();
            printIframe.contentWindow.print();
        } catch (err) {
            console.warn("[TransferPrint] Iframe print fallback:", err);
            window.print();
        } finally {
            setTimeout(() => {
                if (printIframe && printIframe.parentNode) {
                    printIframe.parentNode.removeChild(printIframe);
                }
            }, 2500);
        }
    }, 350);
}

window.updateTransferTotals = function () {
    const batch = window.transferItemsBatch || [];
    let totalVal = 0;
    batch.forEach(it => {
        totalVal += ((parseFloat(it.qty) || 0) * (parseFloat(it.price) || 0));
    });
    const totalValElem = document.getElementById('transferTotalValue');
    const itemsCountElem = document.getElementById('transferItemsCount');
    if (totalValElem) totalValElem.innerText = totalVal.toFixed(2) + ' ج.م';
    if (itemsCountElem) itemsCountElem.innerText = batch.length;
};

window.updateTransferItem = function (index, key, val, isBlur = false, inputElem = null) {
    if (!window.transferItemsBatch) window.transferItemsBatch = [];
    transferItemsBatch = window.transferItemsBatch;
    const item = window.transferItemsBatch[index];
    if (!item) return;

    if (key === 'qty') {
        const rawVal = String(val !== undefined && val !== null ? val : '').trim();
        if (rawVal === '' && !isBlur) {
            return;
        }

        let numVal = parseFloat(val);
        const avail = parseFloat(item.stock) || 0;
        const fromWh = (document.getElementById('transferFrom')?.value || 'المخزن الرئيسي').trim();

        // 🚨 إذا كان الرصيد المتاح صفر أو الرقم المدخل أكبر من الرصيد المتاح في المخزن المصدر
        if (avail <= 0 || numVal > avail) {
            if (typeof BayanBarcode !== 'undefined' && typeof BayanBarcode.playBeep === 'function') {
                BayanBarcode.playBeep(false);
            }
            const vDetails = (item.size || item.color) ? ` [${item.size ? 'مقاس: ' + item.size : ''}${item.color ? ' - لون: ' + item.color : ''}]` : '';
            const availStr = Math.max(0, avail).toFixed(2).replace(/\.00$/, '');
            if (typeof showToast === 'function') {
                showToast(`🚫 عذراً، لا يمكن تجاوز الرصيد المتاح! أقصى كمية متاحة للصنف (${item.name}${vDetails}) في [${fromWh}] هي (${availStr}) فقط!`, 'error', 4000);
            }
            // إرجاع الكمية إجبارياً للحد الأقصى المتاح أو 0
            item.qty = avail > 0 ? avail : 0;
            if (inputElem) inputElem.value = item.qty;
            renderTransferTable();
            return;
        }

        // التحقق من الأرقام السالبة أو الصفر أو الحقل الفارغ
        if (isNaN(numVal) || numVal <= 0) {
            if (isBlur) {
                item.qty = 1;
                if (inputElem) inputElem.value = 1;
                renderTransferTable();
            }
            return;
        }

        item.qty = numVal;
        if (isBlur) {
            renderTransferTable();
        } else {
            const tbody = document.getElementById('transferTableBody');
            if (tbody && tbody.children[index]) {
                const row = tbody.children[index];
                const totalCell = row.querySelector('.col-tr-total');
                if (totalCell) {
                    totalCell.innerText = ((item.qty * (parseFloat(item.price) || 0))).toFixed(2);
                }
            }
            window.updateTransferTotals();
        }
        return;
    }

    if (key === 'price') {
        const numPrice = parseFloat(val);
        if (!isNaN(numPrice) && numPrice >= 0) {
            item.price = numPrice;
            if (isBlur) {
                renderTransferTable();
            } else {
                const tbody = document.getElementById('transferTableBody');
                if (tbody && tbody.children[index]) {
                    const row = tbody.children[index];
                    const totalCell = row.querySelector('.col-tr-total');
                    if (totalCell) {
                        totalCell.innerText = (((parseFloat(item.qty) || 0) * item.price)).toFixed(2);
                    }
                }
                window.updateTransferTotals();
            }
        }
        return;
    }

    item[key] = val;
    renderTransferTable();
};

window.handleTransferProductSearch = function (query) {

    const resultsDiv = document.getElementById('transferSearchResults');

    if (!resultsDiv) return;

    transferSearchSelectedIndex = -1;

    const queryLower = (query || "").toLowerCase().trim();

    let filtered = [];

    const activeProducts = (productsDB || []).filter(p => p && !p.isDeleted);

    if (!queryLower) {
        // عرض الأصناف الافتراضية عند الضغط على الحقل وهو فارغ (الأصناف غير المحذوفة فقط)
        filtered = activeProducts.slice(0, 50);
    } else {
        const rawResults = (typeof window.searchProductsRanked === 'function')
            ? window.searchProductsRanked(query)
            : activeProducts.filter(p => (p.name && p.name.includes(query)) || (p.barcode && String(p.barcode).includes(query)));
        filtered = (rawResults || []).filter(p => p && !p.isDeleted);
    }

    resultsDiv.innerHTML = '';

    resultsDiv.classList.remove('hidden');

    resultsDiv.style.display = 'block'; // التأكيد على الظهور

    if (filtered.length > 0) {

        filtered.forEach(p => {

            const div = document.createElement('div');

            div.className = 'transfer-search-card';
            div.style.cssText = 'padding: 8px 12px; margin-bottom: 6px; border-radius: 12px; border: 1.5px solid #e2e8f0; background: #ffffff; cursor: pointer; transition: all 0.2s ease; display: flex; justify-content: space-between; align-items: center; gap: 8px; box-shadow: 0 2px 6px rgba(0,0,0,0.02); box-sizing: border-box; width: 100%; overflow: hidden;';

            const fromWh = document.getElementById('transferFrom') ? document.getElementById('transferFrom').value : (typeof getStore === 'function' ? getStore('activeWarehouse') : 'المخزن الرئيسي') || 'المخزن الرئيسي';
            let currentWhStock = 0;
            if (window.FashionStockEngine && typeof window.FashionStockEngine.getProductStock === 'function') {
                currentWhStock = window.FashionStockEngine.getProductStock(p, fromWh);
            } else if (typeof getWarehouseStock === 'function') {
                currentWhStock = getWarehouseStock(p.name, fromWh);
            } else if (p.warehouseStocks && p.warehouseStocks[fromWh] !== undefined) {
                currentWhStock = parseFloat(p.warehouseStocks[fromWh]) || 0;
            } else {
                currentWhStock = parseFloat(p.stock) || 0;
            }

            const displayPrice = (typeof window.getEffectiveTransferPrice === 'function')
                ? window.getEffectiveTransferPrice(p)
                : (parseFloat(p.price) || 0);

            const priceBadgeLabel = (typeof window.getTransferPriceLabel === 'function')
                ? window.getTransferPriceLabel().replace('سعر التحويل ', '').replace(/[()]/g, '')
                : 'سعر التحويل';

            const stockColor = currentWhStock <= 0 ? '#ef4444' : (currentWhStock <= 5 ? '#f59e0b' : '#10b981');

            div.className = 'transfer-search-card';
            div.style.cssText = 'padding: 10px 14px; margin-bottom: 8px; border-radius: 14px; border: 1.5px solid #e2e8f0; background: #ffffff; cursor: pointer; transition: all 0.2s ease; display: flex; justify-content: space-between; align-items: center; gap: 14px; box-shadow: 0 2px 6px rgba(0,0,0,0.03); box-sizing: border-box; width: 100%;';

            const safeName = (window.escapeHtml ? window.escapeHtml(p.name) : p.name);
            const safeCode = (window.escapeHtml ? window.escapeHtml(p.code || p.id) : (p.code || p.id));
            const safeBarcode = (window.escapeHtml ? window.escapeHtml(p.barcode || '---') : (p.barcode || '---'));
            const sizesList = (p.variants && Array.isArray(p.variants))
                ? [...new Set(p.variants.map(v => String(v.size || '').trim()).filter(s => s && s !== '-' && s !== 'موحد' && s !== 'قياسي'))]
                : [];
            const sizesHtml = sizesList.length > 0
                ? `<span style="background: #e0f2fe; color: #0369a1; padding: 2px 8px; border-radius: 6px; font-size: 0.74rem; font-weight: 800; border: 1px solid #bae6fd;">📏 مقاسات: ${sizesList.slice(0, 5).join(', ')}${sizesList.length > 5 ? '...' : ''}</span>`
                : '';

            div.innerHTML = `
                        <div style="flex: 1; min-width: 180px; text-align: right;">
                            <div style="font-weight: 900; font-size: 1.02rem; color: #0f172a; margin-bottom: 4px; display: flex; align-items: center; gap: 6px; line-height: 1.3;">
                                <span style="color: #0284c7; font-size: 1.1rem; flex-shrink: 0;">🏷️</span>
                                <span style="color: #0f172a;">${safeName}</span>
                            </div>
                            <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                                <span style="background: #f1f5f9; color: #475569; padding: 2px 8px; border-radius: 6px; font-size: 0.76rem; font-weight: 800; border: 1px solid #e2e8f0;">
                                    كود: <b style="color: #0284c7; font-family: monospace;">${safeCode}</b>
                                </span>
                                <span style="background: #f1f5f9; color: #475569; padding: 2px 8px; border-radius: 6px; font-size: 0.76rem; font-weight: 800; border: 1px solid #e2e8f0;">
                                    باركود: <b style="color: #334155; font-family: monospace;">${safeBarcode}</b>
                                </span>
                                ${sizesHtml}
                            </div>
                        </div>
                        <div style="display: flex; gap: 8px; align-items: center; flex-shrink: 0;">
                            <div style="text-align: center; background: ${currentWhStock > 0 ? '#ecfdf5' : '#fef2f2'}; border: 1.5px solid ${currentWhStock > 0 ? '#a7f3d0' : '#fecaca'}; padding: 6px 10px; border-radius: 10px; min-width: 85px;">
                                <div style="font-size: 0.68rem; color: ${currentWhStock > 0 ? '#047857' : '#b91c1c'}; font-weight: 800; white-space: nowrap;">رصيد (${fromWh})</div>
                                <div style="font-weight: 900; font-size: 0.96rem; color: ${stockColor}; line-height: 1.2; white-space: nowrap;">
                                    ${currentWhStock} <span style="font-size: 0.68rem;">${p.unit || 'قطعة'}</span>
                                </div>
                            </div>
                            <div style="text-align: center; background: linear-gradient(135deg, #0284c7, #0369a1); color: #ffffff; padding: 6px 12px; border-radius: 10px; min-width: 90px; box-shadow: 0 3px 8px rgba(2, 132, 199, 0.25);">
                                <div style="font-size: 0.68rem; color: #e0f2fe; font-weight: 800; white-space: nowrap;">${priceBadgeLabel}</div>
                                <div style="font-weight: 900; font-size: 0.96rem; line-height: 1.2; white-space: nowrap;">${displayPrice.toFixed(2)} ج.م</div>
                            </div>
                        </div>
                    `;

            div.onclick = (e) => {

                e.preventDefault();

                e.stopPropagation();

                window.selectTransferProduct(p.id, p.name);

            };

            div.onmouseenter = () => {
                div.style.background = '#f0f9ff';
                div.style.borderColor = '#0284c7';
                div.style.transform = 'translateX(-3px)';
                div.style.boxShadow = '0 4px 14px rgba(2, 132, 199, 0.15)';
            };

            div.onmouseleave = () => {
                div.style.background = '#ffffff';
                div.style.borderColor = '#e2e8f0';
                div.style.transform = 'none';
                div.style.boxShadow = '0 2px 6px rgba(0,0,0,0.02)';
            };

            resultsDiv.appendChild(div);

        });

    } else {

        const safeQuery = (window.escapeHtml ? window.escapeHtml(query) : query);
        resultsDiv.innerHTML = '<div style="padding:20px; text-align:center; color:#94a3b8;"><div style="font-size:2rem; margin-bottom:10px;">🔍</div>لا توجد نتائج مطابقة لـ "' + safeQuery + '"</div>';

    }

}

window.selectTransferProduct = function (id, name) {

    const p = productsDB.find(x => x.id == id);

    if (!p) return;

    document.getElementById('transferSearchResults').classList.add('hidden');

    transferSearchSelectedIndex = -1;

    // إذا كان للصنف تشكيلات مقاسات وألوان، نفتح نافذة المقاس واللون فوراً
    const isVariantsAllowed = !document.body.classList.contains('bayan-variants-disabled');
    if (isVariantsAllowed && p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
        if (typeof showVariantSelectionModal === 'function') {
            showVariantSelectionModal(p, 'transfer');
            return;
        }
    }

    // إذا كان المنتج له أكثر من وحدة، نفتح نافذة الاختيار

    if (p.units && p.units.length > 1) {

        if (typeof showUnitSelectionModal === 'function') {

            showUnitSelectionModal(p, 'transfer');

        }

    } else {

        // وحدة واحدة أو لا يوجد

        const defUnit = (p.units && p.units.length > 0) ? p.units[0] : null;

        window.fillTransferHeaderWithUnit(p, defUnit || { unitName: p.unit || 'قطعة', factor: 1, cost: p.cost });

    }

}

document.getElementById('transferProductSearch').addEventListener('keydown', function (e) {
    const resultsDiv = document.getElementById('transferSearchResults');
    const items = resultsDiv ? resultsDiv.querySelectorAll('.transfer-search-card, .search-item') : [];

    if (e.key === 'ArrowDown') {
        if (!resultsDiv || resultsDiv.classList.contains('hidden') || items.length === 0) return;
        e.preventDefault();
        transferSearchSelectedIndex = (transferSearchSelectedIndex + 1) % items.length;
        updateTransferSearchSelection(items);
        return;
    } else if (e.key === 'ArrowUp') {
        if (!resultsDiv || resultsDiv.classList.contains('hidden') || items.length === 0) return;
        e.preventDefault();
        transferSearchSelectedIndex = (transferSearchSelectedIndex - 1 + items.length) % items.length;
        updateTransferSearchSelection(items);
        return;
    } else if (e.key === 'Enter') {
        if (typeof window.isBayanRecentScan === 'function' && window.isBayanRecentScan()) {
            e.preventDefault();
            e.target.value = '';
            if (resultsDiv) resultsDiv.classList.add('hidden');
            return;
        }
        if (transferSearchSelectedIndex > -1 && items.length > 0) {
            e.preventDefault();
            items[transferSearchSelectedIndex].click();
        } else {
            const query = e.target.value.trim();
            if (query) {
                // فحص الباركود الدقيق التلقائي فوراً
                if (typeof window.dispatchSearchBarcode === 'function') {
                    if (window.dispatchSearchBarcode(query, 'transfer')) {
                        e.preventDefault();
                        return;
                    }
                }

                // 1. بحث فوري في باركود التشكيلات (Variant Barcode Match)
                let matchingVariant = null;
                let match = productsDB.find(p => {
                    if (p.variants && Array.isArray(p.variants)) {
                        const vFound = p.variants.find(v => v.barcode && String(v.barcode).trim() === query);
                        if (vFound) {
                            matchingVariant = vFound;
                            return true;
                        }
                    }
                    return false;
                });

                if (match && matchingVariant) {
                    e.preventDefault();
                    if (!window.transferItemsBatch) window.transferItemsBatch = [];
                    const vSize = matchingVariant.size || '';
                    const vColor = matchingVariant.color || '';
                    const fromWh = (document.getElementById('transferFrom')?.value || 'المخزن الرئيسي').trim();

                    let rawWhStock = window.FashionStockEngine
                        ? window.FashionStockEngine.getVariantStock(matchingVariant, fromWh)
                        : ((matchingVariant.warehouseStocks && typeof matchingVariant.warehouseStocks === 'object' && matchingVariant.warehouseStocks[fromWh] !== undefined) ? (parseFloat(matchingVariant.warehouseStocks[fromWh]) || 0) : 0);
                    const pendingQty = (typeof window.getPendingTransferBaseQty === 'function')
                        ? window.getPendingTransferBaseQty(match.id, match.name, vSize, vColor, fromWh)
                        : 0;
                    let currentWhStock = Math.max(0, rawWhStock - pendingQty);

                    // دالة مساعدة لمعايرة المقاسات والألوان وتوحيد القيم الافتراضية
                    const cleanAttr = (typeof window.cleanAttr === 'function') ? window.cleanAttr : (val) => {
                        const s = String(val || '').trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىي]/g, 'ي').replace(/\s+/g, ' ');
                        if (!s || s === 'قياسي' || s === 'موحد' || s === 'عام' || s === '-') return '';
                        return s;
                    };
                    const cSize = cleanAttr(vSize);
                    const cColor = cleanAttr(vColor);
                    const vBarcode = matchingVariant.barcode ? String(matchingVariant.barcode).trim() : '';

                    // 1. البحث الذكي عن الصنف الموجود مسبقاً في جدول التحويل (مع اشتراط تطابق الوحدة)
                    const existing = window.transferItemsBatch.find(it => {
                        const itUnit = it.unitName || 'قطعة';
                        const itFactor = (parseFloat(it.unitFactor) > 0) ? parseFloat(it.unitFactor) : 1;
                        if (itUnit !== 'قطعة' || itFactor !== 1) return false;

                        if (vBarcode && String(it.code || '').trim() === vBarcode) return true;
                        const isSame = (it.id === match.id || String(it.id) === String(match.id) || it.name === match.name);
                        if (!isSame) return false;
                        return cleanAttr(it.size || it.selectedSize || '') === cSize && cleanAttr(it.color || it.selectedColor || '') === cColor;
                    });

                    // 2. 🛡️ الحراسة التراكمية الفورية للتحويل المخزني
                    let currentBatchBaseQty = 0;
                    window.transferItemsBatch.forEach(it => {
                        let isMatch = false;
                        if (vBarcode && String(it.code || '').trim() === vBarcode) isMatch = true;
                        if (!isMatch) {
                            const isSame = (it.id === match.id || String(it.id) === String(match.id) || it.name === match.name);
                            if (isSame && cleanAttr(it.size || it.selectedSize || '') === cSize && cleanAttr(it.color || it.selectedColor || '') === cColor) {
                                isMatch = true;
                            }
                        }
                        if (isMatch) {
                            const itFactor = parseFloat(it.unitFactor) || 1;
                            currentBatchBaseQty += (parseFloat(it.qty) || 0) * itFactor;
                        }
                    });

                    if (currentWhStock <= 0 || (currentBatchBaseQty + 1) > currentWhStock) {
                        if (typeof BayanBarcode !== 'undefined') BayanBarcode.playBeep(false);
                        if (typeof showToast === 'function') {
                            showToast(`🚫 لا يمكن التحويل: متاح بمخزن (${fromWh}) للصنف [${match.name} - مقاس: ${vSize || '-'} لون: ${vColor || '-'}] هو (${currentWhStock}) فقط، وموجود بالقائمة (${currentBatchBaseQty})!`, 'error', 4500);
                        }
                        resultsDiv.classList.add('hidden');
                        e.target.value = '';
                        return;
                    }

                    if (existing) {
                        existing.qty = (parseFloat(existing.qty) || 0) + 1;
                    } else {
                        const vPrice = window.getEffectiveTransferPrice(match, matchingVariant);
                        window.transferItemsBatch.push({
                            id: match.id,
                            name: match.name,
                            code: matchingVariant.barcode || match.code || match.id,
                            selectedSize: vSize,
                            selectedColor: vColor,
                            size: vSize,
                            color: vColor,
                            stock: currentWhStock,
                            sourceStock: currentWhStock,
                            qty: 1,
                            price: vPrice,
                            unitName: match.unit || 'قطعة',
                            unitFactor: 1
                        });
                    }
                    transferItemsBatch = window.transferItemsBatch;
                    renderTransferTable();
                    resultsDiv.classList.add('hidden');
                    e.target.value = '';
                    if (typeof BayanBarcode !== 'undefined') BayanBarcode.playBeep(true);
                    if (typeof showToast === 'function') showToast(`✅ [تحويل سريع] +1 ${match.name} (مقاس: ${vSize} - لون: ${vColor})`, 'success');
                    return;
                }

                // 2. بحث بالتطابق التام للاسم أو الباركود الأساسي أو الكود
                if (!match) {
                    const normQuery = (typeof window.normalizeSearchQuery === 'function') ? window.normalizeSearchQuery(query) : query.toLowerCase().trim();
                    match = productsDB.find(p => {
                        const pNorm = (typeof window.normalizeSearchQuery === 'function') ? window.normalizeSearchQuery(p.name) : String(p.name || '').toLowerCase().trim();
                        return pNorm === normQuery;
                    });
                }

                if (!match) {
                    match = productsDB.find(p => (p.barcode && String(p.barcode) === query) || (p.code && String(p.code) === query));
                }

                if (match) {
                    e.preventDefault();
                    selectTransferProduct(match.id, match.name);
                } else if (items.length > 0) {
                    e.preventDefault();
                    items[0].click();
                } else {
                    if (typeof BayanBarcode !== 'undefined') BayanBarcode.playBeep(false);
                    if (typeof showToast === 'function') showToast(`⚠️ باركود غير مسجل: (${query})`, 'error');
                }
            }
        }
    } else if (e.key === 'Escape') {
        resultsDiv.classList.add('hidden');
    }

});

function updateTransferSearchSelection(items) {

    items.forEach((item, index) => {

        if (index === transferSearchSelectedIndex) {

            item.style.background = '#e8f0fe';

            item.style.borderRight = '4px solid var(--main-blue)';

            item.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

        } else {

            item.style.background = '';

            item.style.borderRight = 'none';

        }

    });

}

// إغلاق قائمة البحث عند النقر في أي مكان آخر

document.addEventListener('click', function (e) {

    const resultsDiv = document.getElementById('transferSearchResults');

    const searchInput = document.getElementById('transferProductSearch');

    if (resultsDiv && !resultsDiv.contains(e.target) && e.target !== searchInput) {

        resultsDiv.classList.add('hidden');

    }

});

window.addManualTransferItem = function () {
    const pId = selectedTransferProductId;
    const qty = parseFloat(document.getElementById('transferQty').value) || 1;
    const price = parseFloat(document.getElementById('transferPrice').value) || 0;
    const size = document.getElementById('transferSize') ? document.getElementById('transferSize').value.trim() : '';
    const color = document.getElementById('transferColor') ? document.getElementById('transferColor').value.trim() : '';

    if (!pId) return showToast("⚠️ يرجى اختيار صنف أولاً", "warning");

    const product = productsDB.find(p => p.id == pId);
    if (!product) return;

    const wFrom = (document.getElementById('transferFrom')?.value || 'المخزن الرئيسي').trim();
    const factor = (currentTransferHeaderUnit && parseFloat(currentTransferHeaderUnit.factor) > 0) ? parseFloat(currentTransferHeaderUnit.factor) : 1;
    const requiredBaseQty = qty * factor;

    // 1. فحص الرصيد الفعلي للمقاس/اللون في المخزن المصدر قبل الإضافة
    let availStock = 0;
    let effVariant = null;

    if (product.variants && Array.isArray(product.variants) && product.variants.length > 0) {
        if (size || color) {
            effVariant = product.variants.find(v =>
                (!size || String(v.size || '').trim() === size) &&
                (!color || String(v.color || '').trim() === color)
            );
        } else if (product.variants.length === 1) {
            effVariant = product.variants[0];
        }
    }

    let rawStock = effVariant
        ? (window.FashionStockEngine ? window.FashionStockEngine.getVariantStock(effVariant, wFrom) : ((effVariant.warehouseStocks && effVariant.warehouseStocks[wFrom] !== undefined) ? parseFloat(effVariant.warehouseStocks[wFrom]) : 0))
        : (window.FashionStockEngine ? window.FashionStockEngine.getProductStock(product, wFrom) : ((product.warehouseStocks && product.warehouseStocks[wFrom] !== undefined) ? parseFloat(product.warehouseStocks[wFrom]) : 0));

    // خصم أذونات التحويل المعلقة قيد الانتظار لنفس الصنف والتشكيلة من المخزن المصدر
    const pendingQty = (typeof window.getPendingTransferBaseQty === 'function')
        ? window.getPendingTransferBaseQty(product.id, product.name, size, color, wFrom)
        : 0;

    availStock = Math.max(0, rawStock - pendingQty);
    const availInUnit = (availStock / factor);

    const cleanAttr = (typeof window.cleanAttr === 'function') ? window.cleanAttr : (val) => {
        const s = String(val || '').trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىي]/g, 'ي').replace(/\s+/g, ' ');
        if (!s || s === 'قياسي' || s === 'موحد' || s === 'عام' || s === '-') return '';
        return s;
    };
    const cSize = cleanAttr(size);
    const cColor = cleanAttr(color);
    const vBarcode = effVariant && effVariant.barcode ? String(effVariant.barcode).trim() : '';

    if (!window.transferItemsBatch) window.transferItemsBatch = [];
    transferItemsBatch = window.transferItemsBatch;

    // 🛡️ الحراسة التراكمية الفورية: حساب إجمالي ما هو موجود بقائمة التحويل
    let currentBatchBaseQty = 0;
    window.transferItemsBatch.forEach(it => {
        let isMatch = false;
        if (vBarcode && String(it.code || '').trim() === vBarcode) isMatch = true;
        if (!isMatch) {
            const isSame = (it.id == pId || String(it.id) === String(pId) || it.name === product.name);
            if (isSame && cleanAttr(it.size || it.selectedSize || '') === cSize && cleanAttr(it.color || it.selectedColor || '') === cColor) {
                isMatch = true;
            }
        }
        if (isMatch) {
            const itFactor = parseFloat(it.unitFactor) || 1;
            currentBatchBaseQty += (parseFloat(it.qty) || 0) * itFactor;
        }
    });

    // منع الإضافة فوراً إذا تجاوز الإجمالي التراكمي الرصيد المتاح
    if (availStock <= 0 || (currentBatchBaseQty + requiredBaseQty) > availStock) {
        const varInfo = effVariant ? ` [مقاس: ${size || '-'} لون: ${color || '-'}]` : '';
        if (typeof BayanBarcode !== 'undefined') BayanBarcode.playBeep(false);
        const currDisplay = (currentBatchBaseQty / factor).toFixed(2).replace(/\.00$/, '');
        return showToast(`🚫 لا يمكن التحويل: متاح بمخزن [${wFrom}] للصنف (${product.name}${varInfo}) هو (${availInUnit.toFixed(2).replace(/\.00$/, '')}) فقط، وموجود بالقائمة (${currDisplay})!`, 'error', 5000);
    }

    // منع التكرار والدمج الذكي لنفس الصنف والمقاس واللون (مع اشتراط تطابق الوحدة والمعامل لمنع خلط الوحدات)
    const unitName = currentTransferHeaderUnit ? currentTransferHeaderUnit.unitName : (product.unit || 'قطعة');

    const existing = window.transferItemsBatch.find(it => {
        const itUnit = it.unitName || 'قطعة';
        const itFactor = (parseFloat(it.unitFactor) > 0) ? parseFloat(it.unitFactor) : 1;
        // منع خلط الوحدات: إذا كانت الوحدة مختلفة لا ندمج
        if (itUnit !== unitName || itFactor !== factor) return false;

        if (vBarcode && String(it.code || '').trim() === vBarcode) return true;
        const isSame = (it.id == pId || String(it.id) === String(pId) || it.name === product.name);
        if (!isSame) return false;
        return cleanAttr(it.size || it.selectedSize || '') === cSize && cleanAttr(it.color || it.selectedColor || '') === cColor;
    });
    if (existing) {
        existing.qty += qty;
        renderTransferTable();
        showToast(`✅ تم تحديث كمية (${product.name}) إلى ${existing.qty} ${unitName}`, 'success');

        document.getElementById('transferProductSearch').value = '';
        if (document.getElementById('transferSize')) document.getElementById('transferSize').value = '';
        if (document.getElementById('transferColor')) document.getElementById('transferColor').value = '';
        document.getElementById('transferQty').value = '1';
        document.getElementById('transferPrice').value = '0.00';
        selectedTransferProductId = null;
        currentTransferHeaderUnit = null;
        document.getElementById('transferProductSearch').focus();
        return;
    }

    const effBarcode = vBarcode || (effVariant ? effVariant.barcode : (product.barcode || ''));
    window.transferItemsBatch.push({
        id: product.id,
        productId: product.id,
        name: product.name,
        code: effBarcode || product.code || product.id,
        barcode: effBarcode,
        size: size,
        color: color,
        selectedSize: size,
        selectedColor: color,
        stock: availInUnit,
        sourceStock: availInUnit,
        qty: qty,
        price: price,
        unitName: unitName,
        unitFactor: factor
    });
    transferItemsBatch = window.transferItemsBatch;

    renderTransferTable();

    // تصفير البحث والمدخلات بعد الإضافة
    document.getElementById('transferProductSearch').value = '';
    if (document.getElementById('transferSize')) document.getElementById('transferSize').value = '';
    if (document.getElementById('transferColor')) document.getElementById('transferColor').value = '';
    document.getElementById('transferQty').value = '1';
    document.getElementById('transferPrice').value = '0.00';
    selectedTransferProductId = null;
    currentTransferHeaderUnit = null;
    document.getElementById('transferProductSearch').focus();
    if (typeof BayanBarcode !== 'undefined') BayanBarcode.playBeep(true);
    showToast(`✅ تمت إضافة (${product.name}) لقائمة التحويل`, 'success');
};

window.removeTransferItem = function (index) {
    if (!window.transferItemsBatch) window.transferItemsBatch = [];
    window.transferItemsBatch.splice(index, 1);
    transferItemsBatch = window.transferItemsBatch;
    renderTransferTable();
}

// ----------------------------------------------------
// 🏭 خاصية الإضافة السريعة لمخزن جديد من شاشة التحويل
// ----------------------------------------------------
let _quickAddWarehouseTarget = 'to';

window.openQuickAddWarehouseModal = function (target = 'to') {
    _quickAddWarehouseTarget = target;
    const modal = document.getElementById('quickWarehouseModal');
    if (!modal) return;

    const nameInput = document.getElementById('quickWhNameInput');
    const addrInput = document.getElementById('quickWhAddressInput');
    if (nameInput) nameInput.value = '';
    if (addrInput) addrInput.value = '';

    modal.classList.remove('hidden');
    setTimeout(() => {
        if (nameInput) nameInput.focus();
    }, 100);
};

window.closeQuickAddWarehouseModal = function () {
    const modal = document.getElementById('quickWarehouseModal');
    if (modal) modal.classList.add('hidden');
};

window.saveQuickWarehouseFromTransfer = async function () {
    const nameInput = document.getElementById('quickWhNameInput');
    const addrInput = document.getElementById('quickWhAddressInput');
    if (!nameInput) return;

    const name = nameInput.value.trim();
    const address = addrInput ? addrInput.value.trim() : '';

    if (!name) {
        if (typeof showToast === 'function') showToast("يرجى كتابة اسم المخزن أو الفرع الجديد!", "error");
        else alert("يرجى كتابة اسم المخزن الجديد");
        nameInput.focus();
        return;
    }

    if (!Array.isArray(window.warehouses)) {
        window.warehouses = (typeof warehouses !== 'undefined' && Array.isArray(warehouses)) ? warehouses : [];
    }

    // فحص هل الاسم مكرر
    if (window.warehouses.some(w => w && w.name && w.name.trim().toLowerCase() === name.toLowerCase())) {
        if (typeof showToast === 'function') showToast(`اسم المخزن "${name}" مسجل بالفعل!`, "warning");
        else alert(`اسم المخزن "${name}" مسجل بالفعل!`);
        nameInput.focus();
        return;
    }

    const newWh = {
        id: Date.now(),
        name: name,
        address: address || ''
    };

    window.warehouses.push(newWh);
    if (typeof warehouses !== 'undefined') {
        warehouses = window.warehouses;
    }

    // حفظ فوري في قاعدة البيانات
    try {
        if (typeof db !== 'undefined' && db.warehouses) {
            await db.warehouses.put(newWh);
        }
    } catch (e) {
        console.warn("⚠️ خطأ أثناء حفظ المخزن في db.warehouses:", e);
    }

    // توثيق المخزن المنشأ في SQLite
    if (window.BayanSQLite && typeof window.BayanSQLite.put === 'function') {
        try {
            window.BayanSQLite.put('warehouses', newWh);
            if (typeof window.BayanSQLite.schedulePersist === 'function') {
                window.BayanSQLite.schedulePersist(50);
            }
        } catch (e) { }
    }

    // حفظ عام في النظام
    if (typeof saveData === 'function') {
        try { saveData(); } catch (e) { }
    }

    // تحديث شاشات وجداول النظام
    if (typeof renderWarehousesTable === 'function') renderWarehousesTable();
    if (typeof updateSettingsWarehouseSelect === 'function') updateSettingsWarehouseSelect();
    if (typeof window.updateHeaderWarehouseSelect === 'function') window.updateHeaderWarehouseSelect();
    if (typeof renderInventoryTable === 'function') renderInventoryTable();

    // تحديث قوائم التحويل فورياً
    const wFrom = document.getElementById('transferFrom');
    const wTo = document.getElementById('transferTo');
    const previousFromVal = wFrom ? wFrom.value : '';

    if (wFrom) {
        wFrom.innerHTML = '';
        window.warehouses.forEach(w => {
            wFrom.innerHTML += `<option value="${w.name}">${w.name}</option>`;
        });
        if (_quickAddWarehouseTarget === 'from') {
            wFrom.value = name;
        } else if (previousFromVal && window.warehouses.some(w => w.name === previousFromVal)) {
            wFrom.value = previousFromVal;
        }
    }

    if (typeof window.updateTransferToList === 'function') {
        window.updateTransferToList();
    }

    if (wTo && _quickAddWarehouseTarget === 'to') {
        wTo.value = name;
    }

    window.closeQuickAddWarehouseModal();

    if (typeof showToast === 'function') {
        showToast(`تمت إضافة المخزن "${name}" بنجاح وجرى تحديده للتحويل ✅`, "success");
    }

    if (typeof renderTransferTable === 'function') {
        renderTransferTable();
    }
};

window.updateTransferToList = function () {

    const wFromVal = document.getElementById('transferFrom').value;

    const wTo = document.getElementById('transferTo');

    if (!wTo) return;

    const prevToVal = wTo.value;

    wTo.innerHTML = '';

    const currentWarehouses = (typeof warehouses !== 'undefined' && Array.isArray(warehouses)) ? warehouses : (window.warehouses || []);

    const filteredWarehouses = currentWarehouses.filter(w => w && w.name !== wFromVal);

    if (filteredWarehouses.length === 0) {
        wTo.innerHTML = '<option value="" disabled selected>⚠️ لا توجد فروع أخرى (اضغط ➕ مخزن جديد)</option>';
    } else {
        filteredWarehouses.forEach(w => {
            wTo.innerHTML += `<option value="${w.name}">${w.name}</option>`;
        });
        if (prevToVal && filteredWarehouses.some(w => w.name === prevToVal)) {
            wTo.value = prevToVal;
        }
    }

    renderTransferTable();

}

window.processBatchTransfer = async function () {
    if (window.isSavingTransaction) {
        console.warn("⚠️ تم تجاهل ضغطة مكررة أثناء تنفيذ التحويل المخزني.");
        return;
    }

    if (!checkPermission('stock_transfer')) return;

    if (!window.transferItemsBatch) window.transferItemsBatch = [];
    transferItemsBatch = window.transferItemsBatch;

    if (window.transferItemsBatch.length === 0) return showToast("⚠️ قائمة التحويل فارغة!", "error");

    const wFrom = document.getElementById('transferFrom').value;
    const wTo = document.getElementById('transferTo').value;

    if (!wTo || wFrom === wTo) return showToast("🚫 يرجى اختيار مخزن وجهة مختلف عن المصدر", "error");

    showCustomAlert({
        type: 'warning',
        titleText: '⚠️ تأكيد إرسال إذن التحويل',
        msg: `هل أنت متأكد من إرسال إذن تحويل (${window.transferItemsBatch.length}) أصناف من [${wFrom}] إلى [${wTo}]؟\n\nستظل البضاعة مسجلة برصيد [${wFrom}] حتى يقوم أمين المخزن [${wTo}] بتأكيد الاستلام والقبول الفعلي.`,
        showCancel: true,
        confirmText: 'نعم، أرسل إذن التحويل 🚚',
        onConfirm: async () => {
            if (window.isSavingTransaction) return;
            window.isSavingTransaction = true;

            // قفل أزرار نافذة التحويل لمنع التكرار
            const transferBtns = document.querySelectorAll('#transferModal button');
            transferBtns.forEach(b => {
                b.disabled = true;
                b.style.pointerEvents = 'none';
                b.style.opacity = '0.6';
            });

            try {
                let processedCount = 0;

                // تجميع شامل لكافة أسطر التحويل بالوحدة الأساسية لكل صنف وتشكيلة لمنع التحويل بالسالب نهائياً
                const aggregatedTransfer = new Map();
                const cleanAttr = (typeof window.cleanAttr === 'function') ? window.cleanAttr : (val) => {
                    const s = String(val || '').trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىي]/g, 'ي').replace(/\s+/g, ' ');
                    if (!s || s === 'قياسي' || s === 'موحد' || s === 'عام' || s === '-') return '';
                    return s;
                };

                for (let item of window.transferItemsBatch) {
                    if (item.qty <= 0) continue;
                    const p = productsDB.find(prod => prod && (prod.name === item.name || prod.id === item.id));
                    if (!p) continue;
                    const factor = (parseFloat(item.unitFactor) > 0) ? parseFloat(item.unitFactor) : 1;
                    const baseQty = item.qty * factor;
                    const sSize = cleanAttr(item.size || item.selectedSize || '');
                    const sColor = cleanAttr(item.color || item.selectedColor || '');
                    const groupKey = `${p.id || p.name}__${sSize}__${sColor}`;

                    if (!aggregatedTransfer.has(groupKey)) {
                        aggregatedTransfer.set(groupKey, {
                            product: p,
                            size: sSize,
                            color: sColor,
                            rawSize: item.size || item.selectedSize || '',
                            rawColor: item.color || item.selectedColor || '',
                            totalBaseQty: baseQty,
                            sampleItem: item
                        });
                    } else {
                        aggregatedTransfer.get(groupKey).totalBaseQty += baseQty;
                    }
                }

                let transferStockErrors = [];
                aggregatedTransfer.forEach(entry => {
                    const p = entry.product;
                    const sSize = entry.size;
                    const sColor = entry.color;
                    const totalBaseQty = entry.totalBaseQty;

                    let effVariant = null;
                    let availStock = 0;
                    if (p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
                        if (sSize || sColor) {
                            effVariant = p.variants.find(v =>
                                (!sSize || cleanAttr(v.size) === sSize) &&
                                (!sColor || cleanAttr(v.color) === sColor)
                            );
                        } else if (p.variants.length === 1) {
                            effVariant = p.variants[0];
                        }
                    }

                    let rawStock = effVariant
                        ? (window.FashionStockEngine ? window.FashionStockEngine.getVariantStock(effVariant, wFrom) : ((effVariant.warehouseStocks && effVariant.warehouseStocks[wFrom] !== undefined) ? parseFloat(effVariant.warehouseStocks[wFrom]) : 0))
                        : (window.FashionStockEngine ? window.FashionStockEngine.getProductStock(p, wFrom) : ((p.warehouseStocks && p.warehouseStocks[wFrom] !== undefined) ? parseFloat(p.warehouseStocks[wFrom]) : 0));

                    // خصم أذونات التحويل المعلقة قيد الانتظار لنفس الصنف والتشكيلة من المخزن المصدر
                    const pendingQty = (typeof window.getPendingTransferBaseQty === 'function')
                        ? window.getPendingTransferBaseQty(p.id, p.name, sSize, sColor, wFrom, (typeof isEditMode !== 'undefined' && isEditMode && typeof editingInvoiceId !== 'undefined') ? editingInvoiceId : null)
                        : 0;

                    availStock = Math.max(0, rawStock - pendingQty);

                    if (availStock <= 0 || totalBaseQty > availStock) {
                        const varInfo = (entry.rawSize || entry.rawColor) ? ` [${[entry.rawSize, entry.rawColor].filter(Boolean).join(' - ')}]` : '';
                        const availDisplay = Math.max(0, availStock).toFixed(2).replace(/\.00$/, '');
                        const reqDisplay = totalBaseQty.toFixed(2).replace(/\.00$/, '');
                        transferStockErrors.push(`❌ ${p.name}${varInfo}: إجمالي المطلوب تحويله (${reqDisplay} ق) / المتاح في (${wFrom}): (${availDisplay} ق)`);
                    }
                });

                if (transferStockErrors.length > 0) {
                    window.isSavingTransaction = false;
                    transferBtns.forEach(b => {
                        b.disabled = false;
                        b.style.pointerEvents = '';
                        b.style.opacity = '1';
                    });
                    if (typeof showCustomAlert === 'function') {
                        showCustomAlert({
                            type: 'error',
                            titleText: '🚫 منع التحويل بالسالب (عجز مخزني)',
                            msg: 'لا يمكن إرسال إذن التحويل لأن الكميات المطلوبة تتجاوز رصيد المخزن المصدر:\n\n' + transferStockErrors.join('\n') + '\n\nيرجى تعديل الكميات للمتابعة.',
                            confirmText: 'حسناً، تراجع'
                        });
                    } else {
                        alert('🚫 رصيد غير كافٍ في المخزن المصدر:\n\n' + transferStockErrors.join('\n'));
                    }
                    return;
                }

                const transId = isEditMode ? editingInvoiceId : ('TR-' + Date.now().toString().slice(-6));

                const inputDate = document.getElementById('transferDate')?.value || new Date().toLocaleDateString('en-CA');
                const inputTime = document.getElementById('transferTime')?.value || new Date().toTimeString().slice(0, 5);
                const transferNotes = document.getElementById('transferNotes')?.value || '';

                const origDt = (typeof editingOriginalDate !== 'undefined' && editingOriginalDate && editingOriginalDate.full)
                    ? editingOriginalDate
                    : ((typeof window.editingOriginalDate !== 'undefined' && window.editingOriginalDate && window.editingOriginalDate.full) ? window.editingOriginalDate : null);

                let dt;
                if (typeof window.getEffectiveTransactionDateTime === 'function') {
                    dt = window.getEffectiveTransactionDateTime('transferDate', 'transferTime', origDt, isEditMode);
                } else {
                    const isDateManuallyChanged = isEditMode && origDt && origDt.iso && inputDate && (inputDate !== origDt.iso);
                    dt = (isEditMode && origDt && !isDateManuallyChanged)
                        ? origDt
                        : {
                            full: `${new Date(inputDate).toLocaleDateString('ar-EG')}، ${inputTime}`,
                            iso: inputDate,
                            time: inputTime
                        };
                }

                if (isEditMode && window.revertAndClearOldInvoice) {
                    await window.revertAndClearOldInvoice(editingInvoiceId, editingInvoiceType);
                }

                const totalTransferValue = (window.transferItemsBatch || []).reduce((acc, item) => acc + (parseFloat(item.qty) * parseFloat(item.price)), 0);

                (window.transferItemsBatch || []).forEach((item, idx) => {
                    if (item.qty > 0) {
                        const factor = (parseFloat(item.unitFactor) > 0) ? parseFloat(item.unitFactor) : 1;
                        const baseQty = (parseFloat(item.qty) || 0) * factor;

                        // ⏳ ملاحظة محاسبية دقيقة: لا يتم خصم رصيد الصنف أو تشكيلاته (المقاس واللون) من المخزن المصدر أثناء حالة الانتظار (pending)
                        // تظل البضاعة مسجلة بكامل رصيدها في كارت الصنف ومصفوفة [wFrom] حتى يقوم المخزن المستلم بتأكيد الاستلام والقبول الفعلي
                        const p = productsDB.find(prod => prod && (
                            (item.id && prod.id == item.id) ||
                            (item.productId && prod.id == item.productId) ||
                            prod.name === item.name
                        ));

                        const sSize = item.size || item.selectedSize || '';
                        const sColor = item.color || item.selectedColor || '';

                        let effVariant = null;
                        if (p && p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
                            const cSize = cleanAttr(sSize);
                            const cColor = cleanAttr(sColor);
                            if (cSize || cColor) {
                                effVariant = p.variants.find(v =>
                                    (!cSize || cleanAttr(v.size) === cSize) &&
                                    (!cColor || cleanAttr(v.color) === cColor)
                                );
                            } else if (p.variants.length === 1) {
                                effVariant = p.variants[0];
                            }
                        }

                        const itemBarcode = item.barcode || item.code || (effVariant ? effVariant.barcode : (p ? p.barcode : '')) || '';

                        transactions.push({
                            invoiceId: transId,
                            isInvoiceHead: (idx === 0),
                            date: dt.full,
                            dateISO: dt.iso,
                            timeISO: dt.time,
                            type: 'تحويل مخزني 🚚',
                            transferStatus: 'pending',
                            receivedBy: null,
                            receivedAt: null,
                            productId: p ? p.id : (item.productId || item.id || null),
                            product: item.name,
                            barcode: itemBarcode,
                            code: itemBarcode,
                            size: sSize,
                            color: sColor,
                            selectedSize: sSize,
                            selectedColor: sColor,
                            qty: item.qty,
                            unit: item.unitName,
                            unitFactor: factor,
                            price: item.price,
                            total: item.qty * item.price,
                            paidAmount: (idx === 0) ? totalTransferValue : 0,
                            method: 'تحويل داخلي',
                            warehouse: wTo,
                            toWarehouse: wTo,
                            destWarehouse: wTo,
                            sourceWarehouse: wFrom,
                            fromWarehouse: wFrom,
                            partner: `${wFrom} -> ${wTo}`,
                            notes: transferNotes,
                            user: currentUser ? currentUser.name : '-',
                            editDate: isEditMode ? new Date().toLocaleString('ar-EG') : '-'
                        });

                        processedCount++;
                    }
                });

                if (processedCount > 0) {
                    const newTransferRows = transactions.filter(t => String(t.invoiceId) === String(transId));
                    if (typeof window.saveTransactionChanges === 'function') {
                        await window.saveTransactionChanges({
                            newTransactions: newTransferRows,
                            modifiedProducts: [],
                            modifiedAccounts: []
                        });
                    } else {
                        await saveData();
                    }
                    if (typeof invalidateStockCache === 'function') invalidateStockCache();

                    // إشعار السيرفر المحلي بإذن التحويل الجديد فوراً لساحة الانتظار
                    const sUrl = (window.BayanNetworkHub && window.BayanNetworkHub.serverUrl) ? window.BayanNetworkHub.serverUrl : '';
                    if (sUrl || window.location.protocol.startsWith('http')) {
                        try {
                            const ep = sUrl ? `${sUrl}/api/transfers/create` : '/api/transfers/create';
                            const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
                            const toId = ctrl ? setTimeout(() => ctrl.abort(), 3000) : null;
                            fetch(ep, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                signal: ctrl ? ctrl.signal : undefined,
                                body: JSON.stringify({
                                    id: transId,
                                    invoiceId: transId,
                                    sourceWarehouse: wFrom,
                                    warehouse: wTo,
                                    toWarehouse: wTo,
                                    date: dt.full,
                                    dateISO: dt.iso,
                                    timeISO: dt.time,
                                    transferStatus: 'pending',
                                    itemsCount: processedCount,
                                    totalValue: totalTransferValue,
                                    user: (typeof currentUser !== 'undefined' && currentUser) ? currentUser.name : '-'
                                })
                            }).then(() => { if (toId) clearTimeout(toId); }).catch(() => { });
                        } catch (e) { }
                    }

                    if (typeof window.clearRevertedInvoiceBackup === 'function') {
                        window.clearRevertedInvoiceBackup();
                    }

                    // إعادة ضبط وضع التعديل
                    isEditMode = false;
                    window.isEditMode = false;
                    editingInvoiceId = null;
                    window.editingInvoiceId = null;
                    editingOriginalDate = null;
                    window.editingOriginalDate = null;
                    editingInvoiceType = null;
                    window.editingInvoiceType = null;

                    showToast(`✅ تم بنجاح تحويل ( ${processedCount} ) أصناف من [${wFrom}] إلى [${wTo}]`, "success");

                    window.transferItemsBatch = [];
                    transferItemsBatch = window.transferItemsBatch;
                    renderTransferTable();

                    // تفريغ وتصفير حقول الإدخال والبحث بالكامل لضمان فتح شاشة نظيفة وفارغة في المرة القادمة
                    const pSearch = document.getElementById('transferProductSearch');
                    if (pSearch) pSearch.value = '';
                    const searchResults = document.getElementById('transferSearchResults');
                    if (searchResults) {
                        searchResults.innerHTML = '';
                        searchResults.classList.add('hidden');
                    }
                    if (document.getElementById('transferSize')) document.getElementById('transferSize').value = '';
                    if (document.getElementById('transferColor')) document.getElementById('transferColor').value = '';
                    if (document.getElementById('transferQty')) document.getElementById('transferQty').value = '1';
                    if (document.getElementById('transferNotes')) document.getElementById('transferNotes').value = '';
                    const tDate = document.getElementById('transferDate');
                    if (tDate) {
                        tDate.value = new Date().toLocaleDateString('en-CA');
                        tDate.removeAttribute('data-touched');
                        delete tDate.dataset.touched;
                    }
                    const tTime = document.getElementById('transferTime');
                    if (tTime) {
                        tTime.value = new Date().toTimeString().slice(0, 5);
                        tTime.removeAttribute('data-touched');
                        delete tTime.dataset.touched;
                    }
                    selectedTransferProductId = null;
                    currentTransferHeaderUnit = null;
                    window._pendingTransferVariant = null;

                    // إلغاء تحديد الأصناف في جدول المخزن الرئيسي حتى لا تظهر تلقائياً
                    document.querySelectorAll('.inv-row-check:checked').forEach(c => { c.checked = false; });
                    if (window.selectedInventoryIds) window.selectedInventoryIds.clear();
                    if (typeof selectedInventoryId !== 'undefined') selectedInventoryId = null;
                    if (typeof window.selectedInventoryId !== 'undefined') window.selectedInventoryId = null;
                    document.querySelectorAll('#inventoryTableBody tr.selected, #inventoryTableBody tr.active-row').forEach(r => r.classList.remove('selected', 'active-row'));

                    // إغلاق نافذة وتبويب التحويل بسلاسة والرجوع للتبويب السابق
                    if (typeof window.closeTransferModal === 'function') {
                        window.closeTransferModal();
                    } else {
                        const tModal = document.getElementById('transferModal');
                        if (tModal) {
                            tModal.classList.add('hidden');
                            tModal.style.setProperty('display', 'none', 'important');
                        }
                        if (document.body) {
                            document.body.classList.remove('has-fullscreen-tab');
                        }
                    }

                    // تحديث كافة الجداول والتقارير المرتبطة
                    if (typeof renderInventoryTable === 'function') renderInventoryTable();
                    if (typeof renderWarehouseReportTable === 'function') renderWarehouseReportTable();
                    if (typeof renderHistoryTable === 'function') renderHistoryTable();
                    if (typeof updateDashboard === 'function') updateDashboard();
                    if (typeof updateInventoryStats === 'function') updateInventoryStats();
                    if (typeof updateWarehousesSummaryBoard === 'function') updateWarehousesSummaryBoard();
                    if (typeof updateNotifications === 'function') updateNotifications();
                    if (typeof window.refreshPendingTransfersUI === 'function') window.refreshPendingTransfersUI();
                    setTimeout(() => {
                        if (typeof showToast === 'function') {
                            showToast(`🔔 إذن التحويل #${transId} متاح الآن في التنبيهات بانتظار الاستلام والاعتماد المخزني`, 'info');
                        }
                    }, 800);
                }
            } catch (err) {
                console.error("Error processing batch transfer:", err);
                if (isEditMode && typeof window.rollbackLastRevertedInvoice === 'function') {
                    await window.rollbackLastRevertedInvoice();
                }
                showToast("❌ حدث خطأ أثناء تنفيذ التحويل وتم استعادة إذن التحويل الأصلي بأمان", "error");
            } finally {
                window.isSavingTransaction = false;
                transferBtns.forEach(b => {
                    b.disabled = false;
                    b.style.pointerEvents = 'auto';
                    b.style.opacity = '1';
                });
            }
        }
    });
}

// --- تخصيص أعمدة التحويل (Transfer Column Customization) ---

window.toggleTransferColMenu = function (event) {

    if (typeof checkColumnCustomizationPermission === 'function' && !checkColumnCustomizationPermission()) return;

    if (event) event.stopPropagation();

    const menu = document.getElementById('transferColMenu');

    if (menu) menu.classList.toggle('hidden');

}

window.toggleTransferCol = function (colClass, isVisible) {

    const settings = JSON.parse(getStore('transferColSettings') || '{}');

    settings[colClass] = isVisible;

    setStore('transferColSettings', JSON.stringify(settings));

    applyTransferColVisibility();

}

window.applyTransferColVisibility = function () {

    const settings = JSON.parse(getStore('transferColSettings') || '{"col-tr-stock":true,"col-tr-price":true,"col-tr-total":true}');

    Object.keys(settings).forEach(colClass => {

        const isVisible = settings[colClass];

        document.querySelectorAll(`.${colClass}`).forEach(el => {

            el.style.display = isVisible ? '' : 'none';

        });

        // تحديث حالة الـ Checkbox في القائمة

        const chk = document.querySelector(`#transferColMenu input[onchange*="${colClass}"]`);

        if (chk) chk.checked = isVisible;

    });

}

// إغلاق القائمة عند النقر خارجها

document.addEventListener('click', (event) => {

    const menu = document.getElementById('transferColMenu');

    if (menu && !menu.classList.contains('hidden')) {

        // إذا لم يتم النقر داخل القائمة، قم بإغلاقها

        if (!menu.contains(event.target)) {
            menu.classList.add('hidden');
        }
    }
});

// =========================================================================
// 🚚 تنبيه فوري واستلام أذونات التحويل الواردة (Live Incoming Transfer Alerts)
// =========================================================================
window.checkIncomingTransfersAlert = function (forceModal = false) {
    if (typeof transactions === 'undefined' || !Array.isArray(transactions)) return;
    if (document.getElementById('incomingTransferApprovalModal')) return; // لا تكرار للنافذة إذا كانت مفتوحة

    // لا يتم إظهار النافذة إذا كان المستخدم مسجل خروج أو شاشة الدخول مفتوحة
    if (document.body && document.body.classList.contains('is-logged-out')) return;
    const loginModal = document.getElementById('loginModal');
    if (loginModal && !loginModal.classList.contains('hidden') && loginModal.style.display !== 'none') return;

    // تنظيف أي مفاتيح قديمة كانت متزامنة عبر الذاكرة وتمنع ظهور الإشعار في الأجهزة الأخرى
    try {
        if (typeof window.AppStore !== 'undefined' && window.AppStore.bayan_alerted_transfers) {
            delete window.AppStore.bayan_alerted_transfers;
        }
    } catch (e) { }

    // قراءة المخزن النشط بدقة من الجلسة أو الهيدر أو التخزين الطرفي
    const activeWH = (
        (typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName && currentUser.warehouseName.trim()) ||
        (document.getElementById('headerActiveWarehouseSelect') && document.getElementById('headerActiveWarehouseSelect').value && document.getElementById('headerActiveWarehouseSelect').value.trim()) ||
        (typeof getStore === 'function' && getStore('bayan_terminal_warehouse')) ||
        'المخزن الرئيسي'
    ).trim();

    const grouped = {};

    // 1. تجميع التحويلات المعلقة الموجهة للمخزن النشط من مصفوفة المعاملات
    if (Array.isArray(transactions)) {
        transactions.forEach(t => {
            if (!t || !t.type || !t.type.includes('تحويل')) return;
            if (t.transferStatus !== 'pending') return;
            const destWh = String(t.warehouse || t.toWarehouse || t.destWarehouse || '').trim();
            if (destWh === activeWH) {
                const invId = t.invoiceId || t.id || 'TR-UNKNOWN';
                if (!grouped[invId]) {
                    grouped[invId] = {
                        id: invId,
                        sourceWarehouse: t.sourceWarehouse || t.fromWarehouse || 'المخزن الرئيسي',
                        warehouse: destWh,
                        items: []
                    };
                }
                grouped[invId].items.push(t);
            }
        });
    }

    // 2. فحص كاش التحويلات عبر الشبكة إن وجد
    if (Array.isArray(window.inTransitTransfersCache)) {
        window.inTransitTransfersCache.forEach(tr => {
            if (!tr || tr.transferStatus !== 'pending') return;
            const destWh = String(tr.warehouse || tr.toWarehouse || tr.destWarehouse || '').trim();
            if (destWh === activeWH) {
                const invId = tr.invoiceId || tr.id || 'TR-UNKNOWN';
                if (!grouped[invId]) {
                    grouped[invId] = {
                        id: invId,
                        sourceWarehouse: tr.sourceWarehouse || tr.fromWarehouse || 'المخزن الرئيسي',
                        warehouse: destWh,
                        items: tr.items || []
                    };
                }
            }
        });
    }

    const pendingList = Object.values(grouped);
    if (pendingList.length === 0) {
        if (typeof updateNotifications === 'function') updateNotifications();
        return;
    }

    if (forceModal) {
        window._dismissedTransferModalId = null;
    }

    // البحث عن أول إذن لم يتم إغلاقه يدوياً في الجلسة الحالية أو فرضه فورياً
    const targetTransfer = pendingList.find(tr => tr.id !== window._dismissedTransferModalId) || (forceModal ? pendingList[0] : null);

    if (targetTransfer) {
        if (typeof BayanBarcode !== 'undefined' && BayanBarcode.playBeep) {
            try { BayanBarcode.playBeep(true); } catch (e) { }
        }
        if (typeof showToast === 'function') {
            showToast(`🚚 إذن تحويل وارد بانتظار التأكيد #${targetTransfer.id} من [${targetTransfer.sourceWarehouse}]!`, 'info', 6000);
        }
        window.showIncomingTransferApprovalModal(targetTransfer.id);
    }

    if (typeof updateNotifications === 'function') updateNotifications();
};

window.showIncomingTransferApprovalModal = function (invId) {
    if (!invId) return;
    let transItems = (typeof transactions !== 'undefined' && Array.isArray(transactions))
        ? transactions.filter(t => (String(t.invoiceId) === String(invId) || String(t.id) === String(invId)) && t.type && t.type.includes('تحويل') && t.transferStatus === 'pending')
        : [];

    if (transItems.length === 0 && Array.isArray(window.inTransitTransfersCache)) {
        const cachedTr = window.inTransitTransfersCache.find(t => String(t.id) === String(invId) || String(t.invoiceId) === String(invId));
        if (cachedTr && Array.isArray(cachedTr.items) && cachedTr.items.length > 0) {
            transItems = cachedTr.items.map(it => ({
                invoiceId: invId,
                product: it.product,
                size: it.size,
                color: it.color,
                selectedSize: it.size,
                selectedColor: it.color,
                qty: it.qty,
                unit: it.unit || 'قطعة',
                sourceWarehouse: cachedTr.sourceWarehouse,
                warehouse: cachedTr.warehouse || cachedTr.toWarehouse
            }));
        }
    }

    if (transItems.length === 0) return;

    const first = transItems[0];
    const modalId = 'incomingTransferApprovalModal';
    let modal = document.getElementById(modalId);
    if (!modal) {
        modal = document.createElement('div');
        modal.id = modalId;
        modal.className = 'confirm-modal-overlay';
        modal.style.cssText = 'position:fixed; top:0; left:0; right:0; bottom:0; background:rgba(15,23,42,0.75); z-index:999999999; display:flex; align-items:center; justify-content:center;';
        document.body.appendChild(modal);
    }

    const itemsHtml = transItems.map((it, idx) => `
                <tr style="border-bottom:1px solid #e2e8f0; ${idx % 2 === 1 ? 'background:#f8fafc;' : ''}">
                    <td style="padding:10px 14px; font-weight:bold; color:#0f172a; text-align:right;">${it.product}</td>
                    <td class="col-variant-size" style="padding:10px; text-align:center; color:#047857; font-weight:800;">${(it.selectedSize || it.size) && (it.selectedSize || it.size) !== '-' ? (it.selectedSize || it.size) : 'عام'}</td>
                    <td class="col-variant-color" style="padding:10px; text-align:center; color:#1d4ed8; font-weight:800;">${(it.selectedColor || it.color) && (it.selectedColor || it.color) !== '-' ? (it.selectedColor || it.color) : 'عام'}</td>
                    <td style="padding:10px; text-align:center; font-weight:900; color:#047857; font-size:1.1rem;">${it.qty} <span style="font-size:0.75rem; color:#64748b;">${it.unit || 'قطعة'}</span></td>
                </tr>
            `).join('');

    const totalQty = transItems.reduce((sum, it) => sum + (parseFloat(it.qty) || 0), 0);

    modal.innerHTML = `
                <div style="background:#ffffff; padding:28px 24px; border-radius:24px; width:560px; max-width:94%; text-align:center; box-shadow:0 25px 60px rgba(0,0,0,0.35); border:2.5px solid #059669; direction:rtl; font-family:inherit; position:relative;">
                    <button onclick="window._dismissedTransferModalId = '${invId}'; document.getElementById('${modalId}').remove()" style="position:absolute; top:16px; left:16px; background:#f1f5f9; border:none; color:#64748b; width:32px; height:32px; border-radius:50%; font-size:1.2rem; cursor:pointer; font-weight:bold;">&times;</button>
                    <div style="font-size:2.8rem; margin-bottom:6px;">🚚✨</div>
                    <h3 style="margin:0 0 6px 0; color:#064e3b; font-size:1.35rem; font-weight:900;">
                        إذن تحويل بضاعة وارد جديد #${invId}
                    </h3>
                    <p style="color:#64748b; font-size:0.92rem; margin-bottom:15px;">
                        تم إرسال بضاعة من <b style="color:#2563eb;">[${first.sourceWarehouse || 'المخزن الرئيسي'}]</b> إلى مخزنك <b style="color:#047857;">[${first.warehouse}]</b>:
                    </p>

                    <div style="max-height:220px; overflow-y:auto; border:1.5px solid #cbd5e1; border-radius:14px; margin-bottom:15px;" class="fast-scrollbar">
                        <table style="width:100%; border-collapse:collapse; font-size:0.9rem;">
                            <thead style="background:#f1f5f9; color:#334155; position:sticky; top:0; z-index:1;">
                                <tr>
                                    <th style="padding:8px 14px; text-align:right;">الصنف</th>
                                    <th class="col-variant-size" style="padding:8px; text-align:center;">المقاس</th>
                                    <th class="col-variant-color" style="padding:8px; text-align:center;">اللون</th>
                                    <th style="padding:8px; text-align:center;">الكمية</th>
                                </tr>
                            </thead>
                            <tbody>${itemsHtml}</tbody>
                        </table>
                    </div>

                    <div style="background:#ecfdf5; border:1px solid #a7f3d0; padding:10px 16px; border-radius:12px; margin-bottom:18px; display:flex; justify-content:space-between; align-items:center;">
                        <span style="font-weight:bold; color:#065f46; font-size:0.9rem;">📦 إجمالي القطع الواردة:</span>
                        <span style="font-weight:900; color:#047857; font-size:1.15rem;">${totalQty} قطعة</span>
                    </div>

                    <div style="display:flex; gap:12px; justify-content:center;">
                        <button onclick="document.getElementById('${modalId}').remove(); window.rejectTransferFromNotify('${invId}');" 
                            style="flex:1; background:#fee2e2; color:#b91c1c; border:1.5px solid #fca5a5; padding:12px; border-radius:12px; font-weight:bold; font-size:0.95rem; cursor:pointer; transition:0.2s;">
                            ❌ رفض التحويل
                        </button>
                        <button onclick="document.getElementById('${modalId}').remove(); window.acceptTransferFromNotify('${invId}');" 
                            style="flex:2; background:linear-gradient(135deg, #059669, #047857); color:#ffffff; border:none; padding:12px; border-radius:12px; font-weight:900; font-size:1.05rem; cursor:pointer; box-shadow:0 4px 12px rgba(4,120,87,0.3); transition:0.2s;">
                            ✅ تأكيد واستلام البضاعة بالمخزن
                        </button>
                    </div>
                </div>
            `;
};

// =========================================================================
// 🚚 قبول واستلام أو رفض أذونات التحويل من ساحة الانتظار / الإشعارات
// =========================================================================
window.acceptTransferFromNotify = async function (invId) {
    if (!invId) return;

    const receiverUser = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) ? currentUser.name : 'أمين المخزن';
    const nowFull = new Date().toLocaleString('ar-EG');

    let isFromCache = false;
    let transItems = (typeof transactions !== 'undefined' && Array.isArray(transactions))
        ? transactions.filter(t => (String(t.invoiceId) === String(invId) || String(t.id) === String(invId)) && t.type && t.type.includes('تحويل'))
        : [];

    // استرجاع الإذن من كاش أجهزة الشبكة في حال عدم وجوده بالمعاملات المحلية
    if (transItems.length === 0 && Array.isArray(window.inTransitTransfersCache)) {
        const cachedTr = window.inTransitTransfersCache.find(t => String(t.id) === String(invId) || String(t.invoiceId) === String(invId));
        if (cachedTr && Array.isArray(cachedTr.items) && cachedTr.items.length > 0) {
            isFromCache = true;
            const nowIso = new Date().toLocaleDateString('en-CA');
            const nowTime = new Date().toTimeString().slice(0, 5);

            transItems = cachedTr.items.map((it, idx) => ({
                invoiceId: invId,
                isInvoiceHead: (idx === 0),
                date: cachedTr.date || nowFull,
                dateISO: cachedTr.dateISO || nowIso,
                timeISO: cachedTr.timeISO || nowTime,
                type: 'تحويل مخزني 🚚',
                transferStatus: cachedTr.transferStatus || 'pending',
                receivedBy: cachedTr.receivedBy || '',
                receivedAt: cachedTr.receivedAt || '',
                productId: it.productId || it.id || null,
                product: it.product || it.name,
                barcode: it.barcode || it.code || '',
                code: it.code || it.barcode || '',
                size: it.size || it.selectedSize || '',
                color: it.color || it.selectedColor || '',
                selectedSize: it.selectedSize || it.size || '',
                selectedColor: it.selectedColor || it.color || '',
                qty: parseFloat(it.qty) || 1,
                unit: it.unit || it.unitName || 'قطعة',
                unitFactor: parseFloat(it.unitFactor) || 1,
                price: parseFloat(it.price) || 0,
                total: (parseFloat(it.qty) || 1) * (parseFloat(it.price) || 0),
                paidAmount: (idx === 0) ? (cachedTr.totalValue || 0) : 0,
                method: 'تحويل داخلي',
                sourceWarehouse: cachedTr.sourceWarehouse || cachedTr.fromWarehouse || 'المخزن الرئيسي',
                fromWarehouse: cachedTr.sourceWarehouse || cachedTr.fromWarehouse || 'المخزن الرئيسي',
                warehouse: cachedTr.warehouse || cachedTr.toWarehouse,
                toWarehouse: cachedTr.toWarehouse || cachedTr.warehouse,
                destWarehouse: cachedTr.toWarehouse || cachedTr.warehouse,
                partner: `${cachedTr.sourceWarehouse || 'المخزن الرئيسي'} -> ${cachedTr.warehouse || cachedTr.toWarehouse}`,
                notes: cachedTr.notes || '',
                user: cachedTr.user || '-'
            }));
        }
    }

    if (transItems.length === 0) {
        if (typeof showToast === 'function') showToast('⚠️ إذن التحويل غير موجود', 'error');
        return;
    }

    const currentStatus = transItems[0].transferStatus || 'pending';
    if (currentStatus === 'received') {
        if (typeof showToast === 'function') showToast('ℹ️ تم استلام وقبول إذن التحويل هذا مسبقاً!', 'info');
        return;
    }
    if (currentStatus === 'rejected') {
        if (typeof showToast === 'function') showToast('⚠️ هذا الإذن تم رفضه مسبقاً ولا يمكن استلامه الآن.', 'warning');
        return;
    }

    if (isFromCache && typeof transactions !== 'undefined' && Array.isArray(transactions)) {
        transactions.push(...transItems);
    }

    const cleanAttr = (typeof window.cleanAttr === 'function') ? window.cleanAttr : (val) => {
        if (!val && val !== 0) return '';
        let s = String(val).trim().toLowerCase()
            .replace(/[أإآ]/g, 'ا')
            .replace(/ة/g, 'ه')
            .replace(/[ىي]/g, 'ي')
            .replace(/[\-_/\\,]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (!s || s === 'قياسي' || s === 'موحد' || s === 'عام' || s === '-' || s === 'ستاندرد' || s === 'standard') return '';
        return s;
    };

    // 🛡️ لقطة حماية سريعة في الذاكرة لضمان ذرية حركة النقل (Atomic Transfer Snapshot)
    const backupProductsMap = new Map();
    const backupTransItems = JSON.parse(JSON.stringify(transItems));

    try {
        const affectedProducts = [];
        transItems.forEach(item => {
            item.transferStatus = 'received';
            item.receivedBy = receiverUser;
            item.receivedAt = nowFull;

            // 🚚 في لحظة التأكيد والاستلام الفعلي: يتم الخصم من المخزن المصدر والإضافة للمخزن المستلم
            const factor = parseFloat(item.unitFactor) || 1;
            const baseQty = (parseFloat(item.qty) || 0) * factor;
            if (baseQty <= 0) return;

            // 1. استخراج وتأكيد اسم مخزن المصدر ومخزن الوجهة عبر FashionStockEngine.resolveWarehouse
            let rawFrom = item.sourceWarehouse || item.fromWarehouse || item.from || transItems[0]?.sourceWarehouse || 'المخزن الرئيسي';
            let rawTo = item.warehouse || item.toWarehouse || item.destWarehouse || item.to || transItems[0]?.warehouse || transItems[0]?.toWarehouse || '';

            if ((!rawTo || rawTo === rawFrom) && (item.partner || transItems[0]?.partner)) {
                const pStr = String(item.partner || transItems[0]?.partner || '');
                if (pStr.includes('->')) {
                    const parts = pStr.split('->').map(s => s.trim());
                    if (parts[0]) rawFrom = parts[0];
                    if (parts[1]) rawTo = parts[1];
                }
            }
            if (!rawTo && typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName) {
                rawTo = currentUser.warehouseName;
            }

            const wFrom = window.FashionStockEngine ? window.FashionStockEngine.resolveWarehouse(rawFrom || 'المخزن الرئيسي') : (rawFrom ? String(rawFrom).trim() : 'المخزن الرئيسي');
            let wTo = window.FashionStockEngine ? window.FashionStockEngine.resolveWarehouse(rawTo || '') : (rawTo ? String(rawTo).trim() : '');

            if (!wTo || wFrom === wTo) {
                if (typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName) {
                    const userWh = window.FashionStockEngine ? window.FashionStockEngine.resolveWarehouse(currentUser.warehouseName) : currentUser.warehouseName.trim();
                    if (userWh && userWh !== wFrom) {
                        wTo = userWh;
                    }
                }
            }

            if (!wTo) return;

            // مطابقة ذكية للصنف بالمعرف أو الاسم أو الباركود
            const itemProdName = (item.product || item.name || '').trim();
            const cleanItemProdName = cleanAttr(itemProdName);
            const itemBcRaw = (item.barcode || item.code || '').trim();

            const p = (typeof productsDB !== 'undefined' && Array.isArray(productsDB))
                ? productsDB.find(prod => prod && (
                    (item.productId && String(prod.id) === String(item.productId)) ||
                    (item.id && String(prod.id) === String(item.id)) ||
                    prod.name === itemProdName ||
                    (prod.name && prod.name.trim() === itemProdName) ||
                    cleanAttr(prod.name) === cleanItemProdName ||
                    (itemBcRaw && (String(prod.barcode).trim() === itemBcRaw || (prod.variants && prod.variants.some(v => v && v.barcode && String(v.barcode).trim() === itemBcRaw))))
                ))
                : null;

            if (p) {
                if (!backupProductsMap.has(p.id || p.name)) {
                    backupProductsMap.set(p.id || p.name, JSON.parse(JSON.stringify(p)));
                }
                if (!affectedProducts.includes(p)) affectedProducts.push(p);

                // نظف كائن warehouseStocks أولاً من أي مفاتيح مكررة للصنف
                if (window.FashionStockEngine && typeof window.FashionStockEngine.normalizeWarehouseStocks === 'function') {
                    window.FashionStockEngine.normalizeWarehouseStocks(p);
                }
                if (!p.warehouseStocks || typeof p.warehouseStocks !== 'object') {
                    p.warehouseStocks = {};
                }

                // التحقق مما إذا كان الصنف يمتلك تشكيلات (مقاسات وألوان)
                const hasVariants = p.variants && Array.isArray(p.variants) && p.variants.length > 0;

                if (hasVariants) {
                    let targetVar = null;
                    const itemBc = itemBcRaw.toLowerCase();
                    if (itemBc) {
                        targetVar = p.variants.find(v => v && v.barcode && String(v.barcode).trim().toLowerCase() === itemBc);
                    }

                    const sSize = cleanAttr(item.size || item.selectedSize);
                    const sColor = cleanAttr(item.color || item.selectedColor);

                    if (!targetVar && (sSize || sColor)) {
                        // 1. مطابقة تامة للمقاس واللون معاً بعد التوحيد والتنظيف
                        targetVar = p.variants.find(v => {
                            if (!v) return false;
                            const vSize = cleanAttr(v.size);
                            const vColor = cleanAttr(v.color);
                            if (sSize && sColor) return vSize === sSize && vColor === sColor;
                            if (sSize && !sColor) return vSize === sSize;
                            if (!sSize && sColor) return vColor === sColor;
                            return false;
                        });
                    }

                    // 2. إذا لم يتم التطابق وكان للصنف تشكيلة وحيدة
                    if (!targetVar && p.variants.length === 1) {
                        targetVar = p.variants[0];
                    }

                    // 3. Fallback: إذا لم يتطابق، نأخذ التشكيلة التي تمتلك رصيداً في المخزن المصدر
                    if (!targetVar) {
                        targetVar = p.variants.find(v => {
                            const st = window.FashionStockEngine ? window.FashionStockEngine.getVariantStock(v, wFrom) : 0;
                            return st >= baseQty;
                        }) || p.variants.find(v => {
                            const st = window.FashionStockEngine ? window.FashionStockEngine.getVariantStock(v, wFrom) : 0;
                            return st > 0;
                        }) || p.variants[0];
                    }

                    // تطبيق الخصم والإضافة على التشكيلة المحددة بدقة
                    if (targetVar) {
                        // نظف كائن warehouseStocks أولاً من أي مفاتيح مكررة
                        if (window.FashionStockEngine && typeof window.FashionStockEngine.normalizeWarehouseStocks === 'function') {
                            window.FashionStockEngine.normalizeWarehouseStocks(targetVar);
                        }
                        if (!targetVar.warehouseStocks || typeof targetVar.warehouseStocks !== 'object') {
                            targetVar.warehouseStocks = {};
                        }

                        // 1. استخراج رصيد مخزن المصدر ومخزن الوجهة عبر FashionStockEngine
                        let fromStock = window.FashionStockEngine
                            ? window.FashionStockEngine.getVariantStock(targetVar, wFrom)
                            : ((targetVar.warehouseStocks && targetVar.warehouseStocks[wFrom] !== undefined) ? parseFloat(targetVar.warehouseStocks[wFrom]) : 0);

                        let toStock = window.FashionStockEngine
                            ? window.FashionStockEngine.getVariantStock(targetVar, wTo)
                            : ((targetVar.warehouseStocks && targetVar.warehouseStocks[wTo] !== undefined) ? parseFloat(targetVar.warehouseStocks[wTo]) : 0);

                        // 2. التحقق من توفر الكمية المحولة في المخزن المصدر دون تصفير وهمي بـ Math.max، وتسجيل العجز الحقيقي إن وُجد
                        const newFromStock = fromStock - baseQty;
                        targetVar.warehouseStocks[wFrom] = newFromStock;

                        // 3. إضافة الكمية المحولة لمخزن الوجهة بانتظام
                        targetVar.warehouseStocks[wTo] = toStock + baseQty;

                        if (newFromStock < 0) {
                            const shortageVal = Math.abs(newFromStock);
                            console.warn(`⚠️ [إذن تحويل #${invId}] عجز في المخزن المصدر [${wFrom}] للصنف ${p.name} (مقاس/لون: ${targetVar.size || '-'}/${targetVar.color || '-'}): رصيد متبقي ${fromStock}، تم تحويل ${baseQty}، عجز حقيقي مسجل: ${shortageVal}`);
                            item.notes = (item.notes ? item.notes + ' | ' : '') + `عجز بالمصدر [${wFrom}]: رصيد ${fromStock}، محول ${baseQty} (عجز: ${shortageVal})`;
                        }

                        // احذف أي مفتاح رديف غير موحد (مثل "المخزن الرئيسى" بالألف المقصورة)
                        delete targetVar.warehouseStocks['المخزن الرئيسى'];
                        delete p.warehouseStocks['المخزن الرئيسى'];

                        // استدعاء FashionStockEngine.syncProductTotals لتحديث الإجماليات العامة فوراً ليتطابق الرئيسي والفرعي بالمللي
                        if (window.FashionStockEngine && typeof window.FashionStockEngine.syncProductTotals === 'function') {
                            window.FashionStockEngine.syncProductTotals(p, wTo, wFrom);
                        } else {
                            targetVar.stock = Object.values(targetVar.warehouseStocks).reduce((sum, q) => sum + (parseFloat(q) || 0), 0);
                            p.stock = p.variants.reduce((sum, v) => sum + (parseFloat(v.stock) || 0), 0);
                        }
                    }
                } else {
                    // صنف أساسي بدون تشكيلات
                    if (window.FashionStockEngine && typeof window.FashionStockEngine.normalizeWarehouseStocks === 'function') {
                        window.FashionStockEngine.normalizeWarehouseStocks(p);
                    }
                    if (!p.warehouseStocks || typeof p.warehouseStocks !== 'object') {
                        p.warehouseStocks = {};
                    }

                    let fromStock = window.FashionStockEngine
                        ? window.FashionStockEngine.getProductStock(p, wFrom)
                        : ((p.warehouseStocks && p.warehouseStocks[wFrom] !== undefined) ? (parseFloat(p.warehouseStocks[wFrom]) || 0) : 0);

                    let toStock = window.FashionStockEngine
                        ? window.FashionStockEngine.getProductStock(p, wTo)
                        : ((p.warehouseStocks && p.warehouseStocks[wTo] !== undefined) ? (parseFloat(p.warehouseStocks[wTo]) || 0) : 0);

                    // 2. التحقق من توفر الكمية المحولة في المخزن المصدر دون تصفير وهمي بـ Math.max، وتسجيل العجز الحقيقي إن وُجد
                    const newFromStock = fromStock - baseQty;
                    p.warehouseStocks[wFrom] = newFromStock;

                    // 3. إضافة الكمية لمخزن الوجهة
                    p.warehouseStocks[wTo] = toStock + baseQty;

                    if (newFromStock < 0) {
                        const shortageVal = Math.abs(newFromStock);
                        console.warn(`⚠️ [إذن تحويل #${invId}] عجز في المخزن المصدر [${wFrom}] للصنف ${p.name}: رصيد متبقي ${fromStock}، تم تحويل ${baseQty}، عجز حقيقي مسجل: ${shortageVal}`);
                        item.notes = (item.notes ? item.notes + ' | ' : '') + `عجز بالمصدر [${wFrom}]: رصيد ${fromStock}، محول ${baseQty} (عجز: ${shortageVal})`;
                    }

                    delete p.warehouseStocks['المخزن الرئيسى'];

                    // استدعاء FashionStockEngine.syncProductTotals لتحديث الإجماليات العامة فوراً
                    if (window.FashionStockEngine && typeof window.FashionStockEngine.syncProductTotals === 'function') {
                        window.FashionStockEngine.syncProductTotals(p, wTo, wFrom);
                    } else {
                        p.stock = Object.values(p.warehouseStocks).reduce((sum, q) => sum + (parseFloat(q) || 0), 0);
                    }
                }
            }
        });

        if (typeof window.saveTransactionChanges === 'function') {
            await window.saveTransactionChanges({
                modifiedTransactions: isFromCache ? [] : transItems,
                newTransactions: isFromCache ? transItems : [],
                modifiedProducts: affectedProducts,
                modifiedAccounts: []
            });
        } else {
            await saveData();
        }

        if (typeof db !== 'undefined' && db && db.products && affectedProducts.length > 0) {
            try {
                await db.products.bulkPut(affectedProducts);
            } catch (e) { }
        }
        if (window.BayanSQLite && typeof window.BayanSQLite.bulkPut === 'function') {
            try {
                window.BayanSQLite.bulkPut('products', affectedProducts);
                window.BayanSQLite.bulkPut('transactions', transItems);
                if (typeof window.BayanSQLite.schedulePersist === 'function') {
                    window.BayanSQLite.schedulePersist(50);
                }
            } catch (e) { }
        }

        // تنظيف كاش الأرصدة وتأكيد تحديث الجداول فورياً
        if (Array.isArray(window.inTransitTransfersCache)) {
            window.inTransitTransfersCache = window.inTransitTransfersCache.filter(t => String(t.id) !== String(invId) && String(t.invoiceId) !== String(invId));
        }
        window._inventoryNeedsRefresh = true;
        window._bayanLastDataChangeTime = Date.now();
        if (typeof invalidateStockCache === 'function') invalidateStockCache();
        if (typeof window.invalidateStockCache === 'function') window.invalidateStockCache();

        // إشعار السيرفر المحلي
        if (window.BayanNetworkHub && window.BayanNetworkHub.serverUrl) {
            try {
                const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
                const toId = ctrl ? setTimeout(() => ctrl.abort(), 3000) : null;
                fetch(`${window.BayanNetworkHub.serverUrl}/api/transfers/accept`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    signal: ctrl ? ctrl.signal : undefined,
                    body: JSON.stringify({ transferId: invId, receiverName: receiverUser })
                }).then(() => { if (toId) clearTimeout(toId); }).catch(() => { });
            } catch (e) { }
        }

        // 📋 توثيق استلام إذن التحويل رسمياً في سجل الاستلام والتدقيق الموثق
        const wFrom = transItems[0]?.sourceWarehouse || 'المخزن الرئيسي';
        const wTo = transItems[0]?.warehouse || 'المخزن المستلم';
        const itemsSummary = transItems.map(it => `${it.product} (${it.qty} ${it.unit || 'قطعة'})`).join('، ');

        if (typeof window.acknowledgeNotification === 'function') {
            window.acknowledgeNotification('transfer', invId, {
                name: `إذن تحويل #${invId} (${wFrom} ⬅️ ${wTo})`,
                details: `✅ تم الاستلام والاعتماد المخزني: ${itemsSummary}`,
                typeLabel: 'تحويل مخزني مستلم',
                status: 'received',
                user: receiverUser,
                warehouse: wTo
            }, 'transfers', true);
        }

        if (typeof showToast === 'function') {
            showToast(`🎉 تم تأكيد استلام إذن التحويل #${invId} وإضافة البضاعة لرصيد المخزن بنجاح!`, 'success');
        }
        if (typeof updateNotifications === 'function') updateNotifications();
        if (typeof renderInventoryTable === 'function') renderInventoryTable();
        if (typeof updateWarehousesSummaryBoard === 'function') updateWarehousesSummaryBoard();
        if (typeof renderInvoicesTable === 'function') renderInvoicesTable();
        if (typeof renderHistoryTable === 'function') renderHistoryTable();
        if (typeof generateDailyReport === 'function' && document.getElementById('opsSummaryBody')) generateDailyReport();
        if (typeof showNotificationsModal === 'function') {
            showNotificationsModal('transfers');
        }
        window._dismissedTransferModalId = null;
        setTimeout(() => {
            if (typeof window.checkIncomingTransfersAlert === 'function') {
                window.checkIncomingTransfersAlert(true);
            }
        }, 400);
    } catch (err) {
        console.error("❌ [acceptTransferFromNotify] حدث خطأ أثناء تنفيذ التحويل الذري:", err);
        // 🔄 التراجع الفوري (Atomic Rollback) واستعادة المنتجات والحركات إلى حالتها السابقة تماماً
        if (backupProductsMap && backupProductsMap.size > 0 && typeof productsDB !== 'undefined' && Array.isArray(productsDB)) {
            productsDB.forEach((prod, pIdx) => {
                if (prod && backupProductsMap.has(prod.id || prod.name)) {
                    productsDB[pIdx] = backupProductsMap.get(prod.id || prod.name);
                }
            });
        }
        if (isFromCache && typeof transactions !== 'undefined' && Array.isArray(transactions)) {
            transItems.forEach(it => {
                const idx = transactions.indexOf(it);
                if (idx !== -1) transactions.splice(idx, 1);
            });
        } else if (Array.isArray(backupTransItems) && backupTransItems.length > 0) {
            transItems.forEach((it, itIdx) => {
                if (backupTransItems[itIdx]) {
                    Object.assign(it, backupTransItems[itIdx]);
                }
            });
        }
        if (typeof showToast === 'function') {
            showToast(`❌ تعذر إتمام استلام إذن التحويل #${invId} وتم التراجع عن كافة التغييرات بأمان`, 'error');
        }
        return false;
    }
};

window.rejectTransferFromNotify = async function (invId) {
    if (!invId) return;

    const rejectorUser = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) ? currentUser.name : 'أمين المخزن';
    const nowFull = new Date().toLocaleString('ar-EG');

    let isFromCache = false;
    let transItems = (typeof transactions !== 'undefined' && Array.isArray(transactions))
        ? transactions.filter(t => (String(t.invoiceId) === String(invId) || String(t.id) === String(invId)) && t.type && t.type.includes('تحويل'))
        : [];

    // استرجاع الإذن من كاش أجهزة الشبكة في حال عدم وجوده محلياً
    if (transItems.length === 0 && Array.isArray(window.inTransitTransfersCache)) {
        const cachedTr = window.inTransitTransfersCache.find(t => String(t.id) === String(invId) || String(t.invoiceId) === String(invId));
        if (cachedTr && Array.isArray(cachedTr.items) && cachedTr.items.length > 0) {
            isFromCache = true;
            const nowIso = new Date().toLocaleDateString('en-CA');
            const nowTime = new Date().toTimeString().slice(0, 5);

            transItems = cachedTr.items.map((it, idx) => ({
                invoiceId: invId,
                isInvoiceHead: (idx === 0),
                date: cachedTr.date || nowFull,
                dateISO: cachedTr.dateISO || nowIso,
                timeISO: cachedTr.timeISO || nowTime,
                type: 'تحويل مخزني 🚚',
                transferStatus: cachedTr.transferStatus || 'pending',
                rejectedBy: cachedTr.rejectedBy || '',
                rejectedAt: cachedTr.rejectedAt || '',
                productId: it.productId || it.id || null,
                product: it.product || it.name,
                barcode: it.barcode || it.code || '',
                code: it.code || it.barcode || '',
                size: it.size || it.selectedSize || '',
                color: it.color || it.selectedColor || '',
                selectedSize: it.selectedSize || it.size || '',
                selectedColor: it.selectedColor || it.color || '',
                qty: parseFloat(it.qty) || 1,
                unit: it.unit || it.unitName || 'قطعة',
                unitFactor: parseFloat(it.unitFactor) || 1,
                price: parseFloat(it.price) || 0,
                total: (parseFloat(it.qty) || 1) * (parseFloat(it.price) || 0),
                paidAmount: (idx === 0) ? (cachedTr.totalValue || 0) : 0,
                method: 'تحويل داخلي',
                sourceWarehouse: cachedTr.sourceWarehouse || cachedTr.fromWarehouse || 'المخزن الرئيسي',
                fromWarehouse: cachedTr.sourceWarehouse || cachedTr.fromWarehouse || 'المخزن الرئيسي',
                warehouse: cachedTr.warehouse || cachedTr.toWarehouse,
                toWarehouse: cachedTr.toWarehouse || cachedTr.warehouse,
                destWarehouse: cachedTr.toWarehouse || cachedTr.warehouse,
                partner: `${cachedTr.sourceWarehouse || 'المخزن الرئيسي'} -> ${cachedTr.warehouse || cachedTr.toWarehouse}`,
                notes: cachedTr.notes || '',
                user: cachedTr.user || '-'
            }));
        }
    }

    if (transItems.length === 0) {
        if (typeof showToast === 'function') showToast('⚠️ إذن التحويل غير موجود', 'error');
        return;
    }

    const currentStatus = transItems[0].transferStatus || 'pending';
    if (currentStatus === 'received') {
        if (typeof showToast === 'function') showToast('⚠️ تم استلام وقبول هذا الإذن بالفعل، لا يمكن رفضه الآن.', 'warning');
        return;
    }
    if (currentStatus === 'rejected') {
        if (typeof showToast === 'function') showToast('ℹ️ تم رفض هذا الإذن مسبقاً!', 'info');
        return;
    }

    if (isFromCache && typeof transactions !== 'undefined' && Array.isArray(transactions)) {
        transactions.push(...transItems);
    }

    // تسجيل حالة الرفض - لا يتم تعديل أي أرصدة لأن البضاعة لم تخصم من المخزن المصدر في حالة الانتظار
    transItems.forEach(item => {
        item.transferStatus = 'rejected';
        item.rejectedBy = rejectorUser;
        item.rejectedAt = nowFull;
    });

    if (typeof window.saveTransactionChanges === 'function') {
        await window.saveTransactionChanges({
            modifiedTransactions: isFromCache ? [] : transItems,
            newTransactions: isFromCache ? transItems : [],
            modifiedProducts: [],
            modifiedAccounts: []
        });
    } else {
        await saveData();
    }

    // توثيق الحركات المرفوضة في SQLite
    if (window.BayanSQLite && typeof window.BayanSQLite.bulkPut === 'function') {
        try {
            window.BayanSQLite.bulkPut('transactions', transItems);
            if (typeof window.BayanSQLite.schedulePersist === 'function') {
                window.BayanSQLite.schedulePersist(50);
            }
        } catch (e) { }
    }

    if (Array.isArray(window.inTransitTransfersCache)) {
        window.inTransitTransfersCache = window.inTransitTransfersCache.filter(t => String(t.id) !== String(invId) && String(t.invoiceId) !== String(invId));
    }
    if (typeof invalidateStockCache === 'function') invalidateStockCache();

    const sUrl = (window.BayanNetworkHub && window.BayanNetworkHub.serverUrl) ? window.BayanNetworkHub.serverUrl : '';
    if (sUrl || window.location.protocol.startsWith('http')) {
        try {
            const ep = sUrl ? `${sUrl}/api/transfers/reject` : '/api/transfers/reject';
            const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
            const toId = ctrl ? setTimeout(() => ctrl.abort(), 3000) : null;
            fetch(ep, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: ctrl ? ctrl.signal : undefined,
                body: JSON.stringify({ transferId: invId, rejectorName: rejectorUser })
            }).then(() => { if (toId) clearTimeout(toId); }).catch(() => { });
        } catch (e) { }
    }

    // 📋 توثيق رفض إذن التحويل رسمياً في سجل الاستلام والتدقيق الموثق
    const wFrom = transItems[0]?.sourceWarehouse || 'المخزن الرئيسي';
    const wTo = transItems[0]?.warehouse || 'المخزن المستلم';
    const itemsSummary = transItems.map(it => `${it.product} (${it.qty} ${it.unit || 'قطعة'})`).join('، ');

    if (typeof window.acknowledgeNotification === 'function') {
        window.acknowledgeNotification('transfer', invId, {
            name: `إذن تحويل #${invId} (${wFrom} ⬅️ ${wTo})`,
            details: `❌ تم رفض إذن التحويل: ${itemsSummary} (بواسطة: ${rejectorUser}) - بقيت البضاعة برصيد ${wFrom}`,
            typeLabel: 'تحويل مخزني مرفوض',
            status: 'rejected',
            isRejected: true,
            user: rejectorUser,
            warehouse: wTo
        }, 'transfers', true);
    }

    if (typeof showToast === 'function') {
        showToast(`⚠️ تم رفض إذن التحويل #${invId}. تظل البضاعة مسجلة بالكامل برصيد ومصفوفة المخزن المصدر.`, 'warning');
    }
    if (typeof updateNotifications === 'function') updateNotifications();
    if (typeof renderInventoryTable === 'function') renderInventoryTable();
    if (typeof updateWarehousesSummaryBoard === 'function') updateWarehousesSummaryBoard();
    if (typeof renderInvoicesTable === 'function') renderInvoicesTable();
    if (typeof renderHistoryTable === 'function') renderHistoryTable();
    if (typeof generateDailyReport === 'function' && document.getElementById('opsSummaryBody')) generateDailyReport();
    if (typeof showNotificationsModal === 'function') {
        showNotificationsModal('transfers');
    }
    window._dismissedTransferModalId = null;
    setTimeout(() => {
        if (typeof window.checkIncomingTransfersAlert === 'function') {
            window.checkIncomingTransfersAlert(true);
        }
    }, 400);
};

window.refreshPendingTransfersUI = function () {
    if (typeof updateNotifications === 'function') updateNotifications();
    const modal = document.getElementById('notifyModal');
    if (modal && typeof showNotificationsModal === 'function') {
        const curTab = window.currentNotificationsTab || 'transfers';
        showNotificationsModal(curTab);
    }
    if (typeof renderInventoryTable === 'function') renderInventoryTable();
    if (typeof updateWarehousesSummaryBoard === 'function') updateWarehousesSummaryBoard();
    if (typeof renderInvoicesTable === 'function') renderInvoicesTable();
    if (typeof renderHistoryTable === 'function') renderHistoryTable();
};

// =========================================================================
// 📦 ميزة ترحيل أرصدة مخزن بالكامل (Bulk Warehouse Stock Transfer Engine)
// =========================================================================

window._currentBulkTransferItems = [];
window._filteredBulkTransferItems = [];
window.isBulkWarehouseTransferring = false;

/**
 * فتح نافذة ترحيل كل أرصدة مخزن
 */
window.openBulkWarehouseTransferModal = function () {
    if (typeof checkPermission === 'function' && !checkPermission('stock_transfer')) return;

    const modal = document.getElementById('bulkTransferModal');
    if (!modal) return;

    // ملء قائمة مخازن المصدر
    const fromSelect = document.getElementById('bulkTransferFrom');
    if (fromSelect) {
        fromSelect.innerHTML = '';
        const currentWhs = (typeof warehouses !== 'undefined' && Array.isArray(warehouses) && warehouses.length > 0)
            ? warehouses
            : ((window.warehouses && Array.isArray(window.warehouses)) ? window.warehouses : [{ id: 1, name: 'المخزن الرئيسي' }]);

        currentWhs.forEach(w => {
            if (w && w.name) {
                fromSelect.innerHTML += `<option value="${w.name}">${w.name}</option>`;
            }
        });

        // تحديد المخزن النشط حالياً كمصدر افتراضي
        const activeWh = (typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName)
            ? currentUser.warehouseName
            : ((typeof getStore === 'function' ? getStore('activeWarehouse') : null) || 'المخزن الرئيسي');

        if (currentWhs.some(w => w.name === activeWh)) {
            fromSelect.value = activeWh;
        } else if (currentWhs.length > 0) {
            fromSelect.value = currentWhs[0].name;
        }
    }

    // تفريغ حقل البحث وتصفير الملاحظات للافتراضي
    const searchInp = document.getElementById('bulkTransferSearch');
    if (searchInp) searchInp.value = '';
    const notesInp = document.getElementById('bulkTransferNotes');
    if (notesInp) notesInp.value = 'ترحيل رصيد مجمع';
    const selectAllCb = document.getElementById('bulkTransferSelectAll');
    if (selectAllCb) {
        selectAllCb.checked = true;
        selectAllCb.indeterminate = false;
    }

    // تحديث خيارات الوجهة وتجهيز المعاينة
    window.onBulkTransferSourceChanged();

    // إظهار المودال بنشاط كامل
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
};

/**
 * إغلاق نافذة ترحيل كل أرصدة مخزن
 */
window.closeBulkWarehouseTransferModal = function () {
    const modal = document.getElementById('bulkTransferModal');
    if (modal) {
        modal.classList.add('hidden');
        modal.style.display = 'none';
    }
    window._currentBulkTransferItems = [];
    window._filteredBulkTransferItems = [];
    const selectAllCb = document.getElementById('bulkTransferSelectAll');
    if (selectAllCb) {
        selectAllCb.checked = true;
        selectAllCb.indeterminate = false;
    }
    const loader = document.getElementById('bulkTransferLoadingOverlay');
    if (loader) {
        loader.classList.add('hidden');
        loader.style.display = 'none';
    }
};

/**
 * عند تغيير المخزن المصدر: تحديث خيارات المخزن الوجهة تلقائياً لمنع التطابق
 */
window.onBulkTransferSourceChanged = function () {
    const fromSelect = document.getElementById('bulkTransferFrom');
    const toSelect = document.getElementById('bulkTransferTo');
    if (!fromSelect || !toSelect) return;

    const fromVal = fromSelect.value;
    const prevToVal = toSelect.value;

    const currentWhs = (typeof warehouses !== 'undefined' && Array.isArray(warehouses) && warehouses.length > 0)
        ? warehouses
        : ((window.warehouses && Array.isArray(window.warehouses)) ? window.warehouses : [{ id: 1, name: 'المخزن الرئيسي' }]);

    const availableToWhs = currentWhs.filter(w => w && w.name !== fromVal);

    toSelect.innerHTML = '';
    if (availableToWhs.length === 0) {
        toSelect.innerHTML = '<option value="" disabled selected>⚠️ لا توجد مخازن أخرى متاحة</option>';
    } else {
        availableToWhs.forEach(w => {
            toSelect.innerHTML += `<option value="${w.name}">${w.name}</option>`;
        });
        if (prevToVal && availableToWhs.some(w => w.name === prevToVal)) {
            toSelect.value = prevToVal;
        } else if (availableToWhs.length > 0) {
            toSelect.value = availableToWhs[0].name;
        }
    }

    window.updateBulkTransferPreview();
};

/**
 * تبديل المصدر والوجهة (عكس اتجاه النقل)
 */
window.swapBulkTransferWarehouses = function () {
    const fromSelect = document.getElementById('bulkTransferFrom');
    const toSelect = document.getElementById('bulkTransferTo');
    if (!fromSelect || !toSelect) return;

    const oldFrom = fromSelect.value;
    const oldTo = toSelect.value;
    if (!oldTo || oldFrom === oldTo) return;

    fromSelect.value = oldTo;
    window.onBulkTransferSourceChanged();
    toSelect.value = oldFrom;
    window.updateBulkTransferPreview();
};

/**
 * بناء وتحديث بيانات جدول المعاينة التفاعلي
 */
window.updateBulkTransferPreview = function () {
    const fromSelect = document.getElementById('bulkTransferFrom');
    const toSelect = document.getElementById('bulkTransferTo');
    if (!fromSelect || !toSelect) return;

    const wFrom = fromSelect.value;
    const wTo = toSelect.value;

    window._currentBulkTransferItems = [];
    window._filteredBulkTransferItems = [];

    if (!wFrom || !wTo || wFrom === wTo || typeof productsDB === 'undefined' || !Array.isArray(productsDB)) {
        window.renderBulkTransferPreviewTable([]);
        return;
    }

    const items = [];

    for (let i = 0; i < productsDB.length; i++) {
        const p = productsDB[i];
        if (!p) continue;

        const hasVariants = p.variants && Array.isArray(p.variants) && p.variants.length > 0;

        if (hasVariants) {
            for (let vIdx = 0; vIdx < p.variants.length; vIdx++) {
                const v = p.variants[vIdx];
                if (!v) continue;

                const srcStock = window.FashionStockEngine
                    ? window.FashionStockEngine.getVariantStock(v, wFrom)
                    : ((v.warehouseStocks && v.warehouseStocks[wFrom] !== undefined) ? (parseFloat(v.warehouseStocks[wFrom]) || 0) : 0);

                // إظهار وترحيل الأصناف غير الصفرية فقط (الموجبة والسالبة)
                if (srcStock !== 0) {
                    const dstStock = window.FashionStockEngine
                        ? window.FashionStockEngine.getVariantStock(v, wTo)
                        : ((v.warehouseStocks && v.warehouseStocks[wTo] !== undefined) ? (parseFloat(v.warehouseStocks[wTo]) || 0) : 0);

                    const expectedStock = Number((dstStock + srcStock).toFixed(3));
                    const costVal = parseFloat(v.cost) || parseFloat(v.avgBuyPrice) || parseFloat(p.cost) || parseFloat(p.avgBuyPrice) || 0;

                    items.push({
                        uid: `bti_${p.id}_v${vIdx}`,
                        selected: true,
                        productId: p.id,
                        productName: p.name,
                        code: v.barcode || p.code || p.barcode || p.id,
                        barcode: v.barcode || p.barcode || '',
                        size: v.size || '-',
                        color: v.color || '-',
                        isVariant: true,
                        variantIndex: vIdx,
                        variantRef: v,
                        productRef: p,
                        sourceStock: Number(srcStock.toFixed(3)),
                        destStock: Number(dstStock.toFixed(3)),
                        expectedStock: expectedStock,
                        cost: costVal
                    });
                }
            }
        } else {
            // صنف عادي بدون تشكيلات
            const srcStock = window.FashionStockEngine
                ? window.FashionStockEngine.getProductStock(p, wFrom)
                : ((p.warehouseStocks && p.warehouseStocks[wFrom] !== undefined) ? (parseFloat(p.warehouseStocks[wFrom]) || 0) : (wFrom === 'المخزن الرئيسي' ? (parseFloat(p.stock) || 0) : 0));

            if (srcStock !== 0) {
                const dstStock = window.FashionStockEngine
                    ? window.FashionStockEngine.getProductStock(p, wTo)
                    : ((p.warehouseStocks && p.warehouseStocks[wTo] !== undefined) ? (parseFloat(p.warehouseStocks[wTo]) || 0) : (wTo === 'المخزن الرئيسي' ? (parseFloat(p.stock) || 0) : 0));

                const expectedStock = Number((dstStock + srcStock).toFixed(3));
                const costVal = parseFloat(p.cost) || parseFloat(p.avgBuyPrice) || 0;

                items.push({
                    uid: `bti_${p.id}_base`,
                    selected: true,
                    productId: p.id,
                    productName: p.name,
                    code: p.code || p.barcode || p.id,
                    barcode: p.barcode || '',
                    size: '-',
                    color: '-',
                    isVariant: false,
                    variantIndex: -1,
                    variantRef: null,
                    productRef: p,
                    sourceStock: Number(srcStock.toFixed(3)),
                    destStock: Number(dstStock.toFixed(3)),
                    expectedStock: expectedStock,
                    cost: costVal
                });
            }
        }
    }

    window._currentBulkTransferItems = items;

    // تطبيق البحث إذا كان هناك نص مكتوب مسبقاً
    const searchInp = document.getElementById('bulkTransferSearch');
    const q = searchInp ? searchInp.value.trim() : '';
    if (q) {
        window.filterBulkTransferPreview(q);
    } else {
        window._filteredBulkTransferItems = items;
        window.renderBulkTransferPreviewTable(items);
    }
};

/**
 * دالة مساعدة لتوحيد النصوص للبحث الذكي
 */
function normalizeBulkSearchText(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .trim()
        .toLowerCase()
        .replace(/[٠١٢٣٤٥٦٧٨٩]/g, d => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(d)])
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/[ىي]/g, 'ي');
}

/**
 * تصفية فورية في المعاينة بنظام الأولوية الذكية (Smart Relevance Ranking)
 */
window.filterBulkTransferPreview = function (query) {
    if (!window._currentBulkTransferItems) window._currentBulkTransferItems = [];
    const rawQ = (query || '').trim();
    const qNorm = normalizeBulkSearchText(rawQ);

    if (!qNorm) {
        window._filteredBulkTransferItems = window._currentBulkTransferItems;
    } else {
        const matchesWithWeights = [];

        for (let i = 0; i < window._currentBulkTransferItems.length; i++) {
            const it = window._currentBulkTransferItems[i];
            const nameRaw = (it.productName || '').trim();
            const nameNorm = normalizeBulkSearchText(nameRaw);
            const barcodeRaw = String(it.barcode || '').trim();
            const barcodeNorm = normalizeBulkSearchText(barcodeRaw);
            const codeRaw = String(it.code || '').trim();
            const codeNorm = normalizeBulkSearchText(codeRaw);
            const sizeRaw = (it.size && it.size !== '-') ? String(it.size).trim() : '';
            const sizeNorm = normalizeBulkSearchText(sizeRaw);
            const colorRaw = (it.color && it.color !== '-') ? String(it.color).trim() : '';
            const colorNorm = normalizeBulkSearchText(colorRaw);

            let weight = 999;

            // 1. الوزن 1 (أعلى أولوية): التطابق التام لاسم الصنف مع نص البحث
            if (nameRaw.toLowerCase() === rawQ.toLowerCase() || nameNorm === qNorm) {
                weight = 1;
            }
            // 2. الوزن 2: اسم الصنف يبدأ بنص البحث
            else if (nameRaw.toLowerCase().startsWith(rawQ.toLowerCase()) || nameNorm.startsWith(qNorm)) {
                weight = 2;
            }
            // 3. الوزن 3: التطابق التام للباركود أو الكود مع نص البحث
            else if (barcodeRaw === rawQ || codeRaw === rawQ || barcodeNorm === qNorm || codeNorm === qNorm) {
                weight = 3;
            }
            // 4. الوزن 4: الباركود أو الكود يبدأ بنص البحث
            else if (barcodeRaw.startsWith(rawQ) || codeRaw.startsWith(rawQ) || barcodeNorm.startsWith(qNorm) || codeNorm.startsWith(qNorm)) {
                weight = 4;
            }
            // 5. الوزن 5: اسم الصنف يحتوي على نص البحث
            else if (nameRaw.toLowerCase().includes(rawQ.toLowerCase()) || nameNorm.includes(qNorm)) {
                weight = 5;
            }
            // 6. الوزن 6 (أقل أولوية): الباركود أو الكود أو المقاس أو اللون يحتوي على نص البحث
            else if (
                barcodeRaw.includes(rawQ) || codeRaw.includes(rawQ) ||
                barcodeNorm.includes(qNorm) || codeNorm.includes(qNorm) ||
                (sizeRaw && (sizeRaw.toLowerCase().includes(rawQ.toLowerCase()) || sizeNorm.includes(qNorm))) ||
                (colorRaw && (colorRaw.toLowerCase().includes(rawQ.toLowerCase()) || colorNorm.includes(qNorm)))
            ) {
                weight = 6;
            }

            if (weight <= 6) {
                matchesWithWeights.push({ item: it, weight: weight, originalIndex: i });
            }
        }

        // فرز النتائج دائماً بحسب أولوية الوزن (الوزن 1 أولاً، ثم 2، ثم 3...)
        matchesWithWeights.sort((a, b) => {
            if (a.weight !== b.weight) {
                return a.weight - b.weight;
            }
            return a.originalIndex - b.originalIndex;
        });

        window._filteredBulkTransferItems = matchesWithWeights.map(m => m.item);
    }

    window.renderBulkTransferPreviewTable(window._filteredBulkTransferItems);
};

/**
 * تبديل حالة تحديد صنف واحد
 */
window.toggleBulkTransferItem = function (uid, isChecked) {
    if (!window._currentBulkTransferItems) return;
    const it = window._currentBulkTransferItems.find(item => item.uid === uid);
    if (it) {
        it.selected = !!isChecked;
    }
    window.updateBulkTransferSummaryCounters();
};

/**
 * تبديل تحديد أو إلغاء تحديد كل الأصناف المعروضة حالياً
 */
window.toggleBulkTransferSelectAll = function (isChecked) {
    const displayed = window._filteredBulkTransferItems || [];
    displayed.forEach(it => {
        it.selected = !!isChecked;
    });

    const cbs = document.querySelectorAll('#bulkTransferPreviewTbody .bulk-item-checkbox');
    cbs.forEach(cb => {
        cb.checked = !!isChecked;
    });

    window.updateBulkTransferSummaryCounters();
};

/**
 * تحديث شارات العدادات العلوية ومزامنة أزرار الحفظ وتحديد الكل
 */
window.updateBulkTransferSummaryCounters = function () {
    const countBadge = document.getElementById('bulkSummaryItemsCount');
    const piecesBadge = document.getElementById('bulkSummaryPiecesCount');
    const negBadge = document.getElementById('bulkSummaryNegativeBadge');
    const negCount = document.getElementById('bulkSummaryNegativeCount');
    const execBtn = document.getElementById('btnExecuteBulkTransfer');
    const selectAllCb = document.getElementById('bulkTransferSelectAll');

    const allItems = window._currentBulkTransferItems || [];
    const selectedItems = allItems.filter(it => it.selected);
    const selectedCount = selectedItems.length;
    const selectedPieces = selectedItems.reduce((acc, it) => acc + (it.sourceStock || 0), 0);
    const negativeSelected = selectedItems.filter(it => it.sourceStock < 0);

    // تحديث الشارات في الهيدر فوراً
    if (countBadge) countBadge.textContent = `${selectedCount} صنف`;
    if (piecesBadge) piecesBadge.textContent = `${Number(selectedPieces.toFixed(2)).toLocaleString('ar-EG')} قطعة`;

    if (negBadge && negCount) {
        if (negativeSelected.length > 0) {
            negBadge.style.display = 'flex';
            negCount.textContent = `⚠️ يوجد (${negativeSelected.length}) صنف محدد به رصيد سالب (عجز) سيتم نقله`;
        } else {
            negBadge.style.display = 'none';
        }
    }

    // تعطيل زر الحفظ إذا كان عدد الأصناف المحددة = 0
    if (execBtn) {
        execBtn.disabled = (selectedCount === 0);
        execBtn.style.opacity = (selectedCount === 0) ? '0.5' : '1';
        execBtn.style.cursor = (selectedCount === 0) ? 'not-allowed' : 'pointer';
    }

    // مزامنة مربع تحديد الكل الرئيسي بناءً على المعروض حالياً
    if (selectAllCb) {
        const displayed = window._filteredBulkTransferItems || [];
        if (displayed.length === 0) {
            selectAllCb.checked = false;
            selectAllCb.indeterminate = false;
        } else {
            const displayedChecked = displayed.filter(it => it.selected).length;
            selectAllCb.checked = (displayedChecked === displayed.length);
            selectAllCb.indeterminate = (displayedChecked > 0 && displayedChecked < displayed.length);
        }
    }
};

/**
 * رسم صفوف جدول المعاينة وتحديث أرقام شريط الملخص
 */
window.renderBulkTransferPreviewTable = function (itemsToRender) {
    const tbody = document.getElementById('bulkTransferPreviewTbody');
    const emptyState = document.getElementById('bulkTransferEmptyState');

    window.updateBulkTransferSummaryCounters();

    if (!tbody) return;

    if (!itemsToRender || itemsToRender.length === 0) {
        tbody.innerHTML = '';
        if (emptyState) emptyState.style.display = 'block';
        return;
    }

    if (emptyState) emptyState.style.display = 'none';

    // استخدام DocumentFragment / template string فائق الخفة
    const rowsHtml = itemsToRender.map((it, idx) => {
        const isNeg = it.sourceStock < 0;
        const srcBadge = isNeg
            ? `<span style="background: #ffedd5; color: #c2410c; border: 1.5px solid #fb923c; padding: 3px 10px; border-radius: 8px; font-weight: 900; font-size: 0.92rem; display: inline-flex; align-items: center; gap: 4px;">⚠️ ${it.sourceStock} (عجز)</span>`
            : `<span style="background: #fffbeb; color: #b45309; border: 1.5px solid #fde68a; padding: 3px 12px; border-radius: 8px; font-weight: 900; font-size: 0.95rem;">${it.sourceStock}</span>`;

        const expBadge = `<span style="background: #ecfdf5; color: #047857; border: 1.5px solid #a7f3d0; padding: 3px 12px; border-radius: 8px; font-weight: 900; font-size: 0.95rem;">${it.expectedStock}</span>`;

        return `
            <tr style="border-bottom: 1px solid #e2e8f0; background: ${idx % 2 === 0 ? '#ffffff' : '#f8fafc'}; transition: background 0.15s;"
                onmouseover="this.style.background='#f1f5f9'" onmouseout="this.style.background='${idx % 2 === 0 ? '#ffffff' : '#f8fafc'}'">
                <td style="padding: 10px 10px; text-align: center;">
                    <input type="checkbox" class="bulk-item-checkbox" data-uid="${it.uid}" ${it.selected ? 'checked' : ''}
                        onchange="window.toggleBulkTransferItem('${it.uid}', this.checked)"
                        style="width: 18px; height: 18px; cursor: pointer; accent-color: #059669; vertical-align: middle;">
                </td>
                <td style="padding: 10px 14px; font-family: monospace; font-weight: 900; color: #0f172a;">${it.code}</td>
                <td style="padding: 10px 14px; font-weight: 800; color: #0f172a;">${it.productName}</td>
                <td style="padding: 10px 10px; text-align: center; font-weight: 900; color: #334155;">${it.size}</td>
                <td style="padding: 10px 10px; text-align: center; font-weight: 900; color: #334155;">${it.color}</td>
                <td style="padding: 10px 12px; text-align: center;">${srcBadge}</td>
                <td style="padding: 10px 12px; text-align: center; font-weight: 800; color: #64748b;">${it.destStock}</td>
                <td style="padding: 10px 12px; text-align: center;">${expBadge}</td>
            </tr>
        `;
    }).join('');

    tbody.innerHTML = rowsHtml;
};

/**
 * تنفيذ عملية الترحيل الذرية بالكامل (Atomic Bulk Transfer)
 */
window.executeBulkWarehouseTransfer = async function () {
    if (window.isSavingTransaction || window.isBulkWarehouseTransferring) {
        console.warn("⚠️ عملية ترحيل أو حفظ أخرى قيد التنفيذ حالياً.");
        return;
    }

    if (typeof checkPermission === 'function' && !checkPermission('stock_transfer')) return;

    const fromSelect = document.getElementById('bulkTransferFrom');
    const toSelect = document.getElementById('bulkTransferTo');
    const notesInp = document.getElementById('bulkTransferNotes');
    if (!fromSelect || !toSelect) return;

    const wFrom = fromSelect.value;
    const wTo = toSelect.value;
    const notes = (notesInp && notesInp.value.trim()) ? notesInp.value.trim() : 'ترحيل رصيد مجمع';

    if (!wFrom || !wTo || wFrom === wTo) {
        if (typeof showToast === 'function') showToast("🚫 يرجى اختيار مخزنين مختلفين لإتمام الترحيل!", "error");
        return;
    }

    const allItems = window._currentBulkTransferItems || [];
    const itemsToTransfer = allItems.filter(it => it.selected);

    if (itemsToTransfer.length === 0) {
        if (typeof showToast === 'function') showToast("⚠️ يرجى تحديد صنف واحد على الأقل لإتمام الترحيل!", "warning");
        return;
    }

    const totalItems = itemsToTransfer.length;
    const totalPieces = itemsToTransfer.reduce((acc, it) => acc + (it.sourceStock || 0), 0);
    const negativeItems = itemsToTransfer.filter(it => it.sourceStock < 0);

    let confirmMsg = `سيتم نقل (${totalItems}) صنف محدد بإجمالي (${Number(totalPieces.toFixed(2)).toLocaleString('ar-EG')}) قطعة من [${wFrom}] إلى [${wTo}].\n\nستصبح أرصدة هذه الأصناف المحددة في [${wFrom}] = 0 وتضاف بالكامل إلى [${wTo}]، بينما تبقى أي أصناف غير محددة كما هي دون أي مساس بها.`;
    if (negativeItems.length > 0) {
        confirmMsg += `\n\n⚠️ تنبيه هام: يوجد (${negativeItems.length}) صنف محدد به رصيد سالب (عجز) سيتم نقله كما هو لمعالجة العجز بدقة.`;
    }
    confirmMsg += `\n\n🔒 لا تؤثر هذه العملية على الأرباح أو تكاليف الشراء أو حسابات العملاء والموردين.\nهل تريد المتابعة وتأكيد الترحيل النهائي؟`;

    const showConfirmDialog = (typeof showCustomAlert === 'function') ? showCustomAlert : null;

    const doExecution = async () => {
        if (window.isBulkWarehouseTransferring) return;
        window.isBulkWarehouseTransferring = true;
        window.isSavingTransaction = true;

        const loader = document.getElementById('bulkTransferLoadingOverlay');
        const execBtn = document.getElementById('btnExecuteBulkTransfer');
        if (loader) {
            loader.classList.remove('hidden');
            loader.style.display = 'flex';
        }
        if (execBtn) execBtn.disabled = true;

        // منح المتصفح فرصة لرسم شاشة التحميل فوراً
        await new Promise(resolve => setTimeout(resolve, 30));

        // 🛡️ لقطة أمان سريعة في الذاكرة لضمان التراجع الكامل عند أي استثناء (Memory Backup Snapshot)
        const backupProductsMap = new Map();
        const affectedProductRefs = new Set();

        try {
            // 1. تطبيق الترحيل في الذاكرة على المنتجات وتشكيلاتها
            for (let i = 0; i < itemsToTransfer.length; i++) {
                const item = itemsToTransfer[i];
                const p = item.productRef;
                if (!p) continue;

                if (!backupProductsMap.has(p.id)) {
                    backupProductsMap.set(p.id, JSON.parse(JSON.stringify(p)));
                }
                affectedProductRefs.add(p);

                const srcQty = item.sourceStock;

                if (item.isVariant && item.variantRef) {
                    const v = item.variantRef;
                    if (window.FashionStockEngine && typeof window.FashionStockEngine.normalizeWarehouseStocks === 'function') {
                        window.FashionStockEngine.normalizeWarehouseStocks(v);
                    }
                    if (!v.warehouseStocks || typeof v.warehouseStocks !== 'object') v.warehouseStocks = {};

                    const dstQty = window.FashionStockEngine
                        ? window.FashionStockEngine.getVariantStock(v, wTo)
                        : ((v.warehouseStocks[wTo] !== undefined) ? (parseFloat(v.warehouseStocks[wTo]) || 0) : 0);

                    v.warehouseStocks[wTo] = dstQty + srcQty;
                    v.warehouseStocks[wFrom] = 0;
                    delete v.warehouseStocks['المخزن الرئيسى'];
                } else {
                    if (window.FashionStockEngine && typeof window.FashionStockEngine.normalizeWarehouseStocks === 'function') {
                        window.FashionStockEngine.normalizeWarehouseStocks(p);
                    }
                    if (!p.warehouseStocks || typeof p.warehouseStocks !== 'object') p.warehouseStocks = {};

                    const dstQty = window.FashionStockEngine
                        ? window.FashionStockEngine.getProductStock(p, wTo)
                        : ((p.warehouseStocks[wTo] !== undefined) ? (parseFloat(p.warehouseStocks[wTo]) || 0) : (wTo === 'المخزن الرئيسي' ? (parseFloat(p.stock) || 0) : 0));

                    p.warehouseStocks[wTo] = dstQty + srcQty;
                    p.warehouseStocks[wFrom] = 0;
                    delete p.warehouseStocks['المخزن الرئيسى'];
                }
            }

            // 2. مزامنة وتطابق إجماليات كافة المنتجات المتأثرة
            affectedProductRefs.forEach(p => {
                if (window.FashionStockEngine && typeof window.FashionStockEngine.syncProductTotals === 'function') {
                    window.FashionStockEngine.syncProductTotals(p, wTo, wFrom);
                } else {
                    if (p.variants && p.variants.length > 0) {
                        p.variants.forEach(v => {
                            if (v.warehouseStocks) v.stock = Object.values(v.warehouseStocks).reduce((sum, q) => sum + (parseFloat(q) || 0), 0);
                        });
                        p.stock = p.variants.reduce((sum, v) => sum + (parseFloat(v.stock) || 0), 0);
                    } else if (p.warehouseStocks) {
                        p.stock = Object.values(p.warehouseStocks).reduce((sum, q) => sum + (parseFloat(q) || 0), 0);
                    }
                }
            });

            // 3. إنشاء مستند التحويل وعناصره الرسمية
            const transId = 'TR-' + Date.now().toString().slice(-6);
            const now = new Date();
            const dtFull = `${now.toLocaleDateString('ar-EG')}، ${now.toTimeString().slice(0, 5)}`;
            const dtIso = now.toLocaleDateString('en-CA');
            const dtTime = now.toTimeString().slice(0, 5);
            const curUserName = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) ? currentUser.name : 'المدير';
            const totalTransferValue = itemsToTransfer.reduce((acc, it) => acc + (it.sourceStock * it.cost), 0);

            const newTransactions = [];

            for (let idx = 0; idx < itemsToTransfer.length; idx++) {
                const it = itemsToTransfer[idx];
                newTransactions.push({
                    invoiceId: transId,
                    isInvoiceHead: (idx === 0),
                    date: dtFull,
                    dateISO: dtIso,
                    timeISO: dtTime,
                    type: 'تحويل مخزني 🚚',
                    transferStatus: 'received',
                    receivedBy: curUserName,
                    receivedAt: dtFull,
                    productId: it.productId,
                    product: it.productName,
                    barcode: it.barcode || it.code || '',
                    code: it.code || it.barcode || '',
                    size: it.size === '-' ? '' : it.size,
                    color: it.color === '-' ? '' : it.color,
                    selectedSize: it.size === '-' ? '' : it.size,
                    selectedColor: it.color === '-' ? '' : it.color,
                    qty: it.sourceStock,
                    unit: 'قطعة',
                    unitFactor: 1,
                    price: it.cost,
                    cost: it.cost,
                    total: it.sourceStock * it.cost,
                    paidAmount: (idx === 0) ? totalTransferValue : 0,
                    method: 'تحويل داخلي',
                    warehouse: wTo,
                    toWarehouse: wTo,
                    destWarehouse: wTo,
                    sourceWarehouse: wFrom,
                    fromWarehouse: wFrom,
                    partner: `${wFrom} -> ${wTo}`,
                    notes: notes,
                    user: curUserName,
                    cashier: curUserName,
                    editDate: '-'
                });
            }

            // إضافة الحركات للمصفوفة العامة في الذاكرة
            if (typeof transactions !== 'undefined' && Array.isArray(transactions)) {
                transactions.push(...newTransactions);
            }

            // 4. حفظ العملية ذرية 100% داخل Transaction واحدة
            const modifiedProductsList = Array.from(affectedProductRefs);

            if (typeof window.saveTransactionChanges === 'function') {
                await window.saveTransactionChanges({
                    newTransactions: newTransactions,
                    modifiedTransactions: [],
                    modifiedProducts: modifiedProductsList,
                    modifiedAccounts: []
                });
            } else if (typeof saveData === 'function') {
                await saveData();
            }

            // حفظ مباشر كصمام أمان لمطابقة Dexie و SQLite
            if (typeof db !== 'undefined' && db && db.products && modifiedProductsList.length > 0) {
                try { await db.products.bulkPut(modifiedProductsList); } catch (e) { }
            }
            if (window.BayanSQLite && typeof window.BayanSQLite.bulkPut === 'function') {
                try {
                    window.BayanSQLite.bulkPut('products', modifiedProductsList);
                    window.BayanSQLite.bulkPut('transactions', newTransactions);
                    if (typeof window.BayanSQLite.schedulePersist === 'function') {
                        window.BayanSQLite.schedulePersist(50);
                    }
                } catch (e) { }
            }

            // 5. تحديث وتنظيف كافة مؤشرات الكاش والشاشات
            window._inventoryNeedsRefresh = true;
            window._invoicesNeedsRefresh = true;
            window._historyNeedsRefresh = true;
            window._dailyReportNeedsRefresh = true;
            window._bayanLastDataChangeTime = Date.now();
            if (typeof invalidateStockCache === 'function') invalidateStockCache();
            if (typeof window.invalidateStockCache === 'function') window.invalidateStockCache();
            if (typeof renderTransferTable === 'function') renderTransferTable();
            if (typeof renderInventoryTable === 'function') renderInventoryTable();
            if (typeof updateWarehousesSummaryBoard === 'function') updateWarehousesSummaryBoard();

            // إشعار نجاح فوري
            if (typeof showToast === 'function') {
                showToast(`✅ تم بنجاح ترحيل أرصدة (${totalItems}) صنف محدد بإجمالي (${Number(totalPieces.toFixed(2)).toLocaleString('ar-EG')}) قطعة من [${wFrom}] إلى [${wTo}]!`, "success");
            }

            // إغلاق النافذة
            window.closeBulkWarehouseTransferModal();

        } catch (err) {
            console.error("❌ [BulkWarehouseTransfer] حدث خطأ أثناء تنفيذ الترحيل الذري:", err);

            // 🔄 التراجع الفوري (Atomic Rollback) واستعادة المنتجات إلى حالتها السابقة تماماً
            if (backupProductsMap && backupProductsMap.size > 0 && typeof productsDB !== 'undefined' && Array.isArray(productsDB)) {
                productsDB.forEach((prod, pIdx) => {
                    if (prod && backupProductsMap.has(prod.id)) {
                        productsDB[pIdx] = backupProductsMap.get(prod.id);
                    }
                });
            }

            if (typeof showCustomAlert === 'function') {
                showCustomAlert({
                    type: 'error',
                    titleText: '❌ تعذر إتمام الترحيل',
                    msg: `حدث خطأ غير متوقع أثناء ترحيل الأرصدة (${err.message || err}).\n\n🛡️ تم التراجع بالكامل عن أي تغييرات وظلت الأرصدة كما هي دون أي مساس.`
                });
            } else {
                alert(`❌ فشل الترحيل: ${err.message || err}`);
            }
        } finally {
            window.isBulkWarehouseTransferring = false;
            window.isSavingTransaction = false;
            if (loader) {
                loader.classList.add('hidden');
                loader.style.display = 'none';
            }
            if (execBtn) execBtn.disabled = false;
        }
    };

    if (showConfirmDialog) {
        showConfirmDialog({
            type: 'warning',
            titleText: '⚠️ تأكيد ترحيل كل أرصدة المخزن',
            msg: confirmMsg,
            showCancel: true,
            confirmText: 'نعم، نفّذ الترحيل المجمع 🚚',
            cancelText: 'إلغاء',
            onConfirm: doExecution
        });
    } else {
        if (confirm(confirmMsg)) {
            doExecution();
        }
    }
};
