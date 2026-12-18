// ============================================================
//  مرتجع ومستبدل المبيعات والمشتريات (Sales & Purchase Returns)
// ============================================================
function _escapeReturnHtml(val) {
    if (typeof escapeHtml === 'function') return escapeHtml(val);
    return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function updateReturnTotal(type) {

    let data = returnCart;

    let totalAmountId = 'returnTotalAmount';

    let discountId = 'salesReturnDiscount';

    let taxId = 'salesReturnTax';

    let tableBodyId = 'returnCartBody';

    // معرفات الملخص الجديد

    let itemsCountId = 'returnItemsCount';

    let totalQtyId = 'returnTotalQty';

    let subTotalDisplayId = 'salesReturnSubTotal';

    let discDispId = 'salesReturnDiscountAmountDisplay';

    let taxDispId = 'salesReturnTaxAmountDisplay';

    if (type === 'purchase') {

        data = purReturnCart;

        totalAmountId = 'purReturnTotalAmount';

        discountId = 'purReturnDiscount';

        taxId = 'purReturnTax';

        tableBodyId = 'purReturnCartBody';

        itemsCountId = 'purReturnItemsCount';

        totalQtyId = 'purReturnTotalQty';

        subTotalDisplayId = 'purReturnSubTotal';

        discDispId = 'purReturnDiscountAmountDisplay';

        taxDispId = 'purReturnTaxAmountDisplay';

    }

    const subTotal = data.reduce((a, b) => a + (b.price * b.qty), 0);

    // تحديث الإحصائيات في الملخص

    const totalQty = data.reduce((sum, item) => sum + (parseFloat(item.qty) || 0), 0);

    if (document.getElementById(itemsCountId)) document.getElementById(itemsCountId).innerText = data.length;

    if (document.getElementById(totalQtyId)) document.getElementById(totalQtyId).innerText = totalQty;

    if (document.getElementById(subTotalDisplayId)) document.getElementById(subTotalDisplayId).innerText = subTotal.toFixed(2);

    // حساب الخصم

    let discVal = 0;

    const discEl = document.getElementById(discountId);

    if (discEl) discVal = parseFloat(discEl.value) || 0;

    const discTypeEl = document.getElementById(discountId + 'Type');

    const discType = discTypeEl ? discTypeEl.value : 'fixed';

    let discAmount = (discType === 'perc') ? (subTotal * discVal / 100) : discVal;

    if (document.getElementById(discDispId)) document.getElementById(discDispId).innerText = discAmount.toFixed(2);

    // حساب الإضافة/الضريبة

    let taxVal = 0;

    const taxEl = document.getElementById(taxId);

    if (taxEl) taxVal = parseFloat(taxEl.value) || 0;

    const taxTypeEl = document.getElementById(taxId + 'Type');

    const taxType = taxTypeEl ? taxTypeEl.value : 'fixed';

    let taxAmount = (taxType === 'perc') ? (subTotal * taxVal / 100) : taxVal;

    if (document.getElementById(taxDispId)) document.getElementById(taxDispId).innerText = taxAmount.toFixed(2);

    let finalTotal = Math.round((subTotal - discAmount + taxAmount) * 100) / 100;

    if (finalTotal < 0) finalTotal = 0;

    document.getElementById(totalAmountId).innerText = finalTotal.toFixed(2);

    const bigTotalId = (type === 'purchase') ? 'purReturnFinalTotalBig' : 'salesReturnFinalTotalBig';

    const bigTotalEl = document.getElementById(bigTotalId);

    if (bigTotalEl) bigTotalEl.innerText = finalTotal.toFixed(2);

    // تحديث السطور ليعكس توزيع الخصم والضريبة

    if (subTotal > 0) {

        const ratio = finalTotal / subTotal;

        const rows = document.querySelectorAll(`#${tableBodyId} tr`);

        data.forEach((item, index) => {

            const row = rows[index];

            if (row) {

                const totalCell = row.cells[5];

                totalCell.innerText = (item.price * item.qty * ratio).toFixed(2);

            }

        });

    }

    // تحديث الرصيد المتوقع بعد تغيير الإجمالي

    const retType = (type === 'purchase') ? 'purchase' : 'sales';

    if (typeof updateProjectedAccountBalance === 'function') {

        updateProjectedAccountBalance(retType);

    }

}

// --- 1. مرتجع المبيعات (Sales Return) ---

// 🛡️ فحص سياسة إلزام الفاتورة الأصلية لمرتجع المبيعات (منع المرتجع الحر غير المصرح به)
function checkSalesReturnRequiresOriginalInvoice() {
    try {
        const raw = (typeof getStore === 'function' ? getStore('pos_settings') : null) || (typeof localStorage !== 'undefined' ? localStorage.getItem('pos_settings') : null);
        const posSettings = JSON.parse(raw || '{}');
        const isRequired = (posSettings.requireOriginalInvoiceForReturn !== undefined)
            ? !!posSettings.requireOriginalInvoiceForReturn
            : true;

        if (!isRequired) return false;

        const originalInvoiceId = (document.getElementById('salesReturnInvoiceDisplay')?.innerText || '').trim();
        const hasOriginalInvoice = Boolean(originalInvoiceId && originalInvoiceId !== '---' && originalInvoiceId !== '');

        if (!hasOriginalInvoice) {
            if (window.BayanBarcode && typeof BayanBarcode.playBeep === 'function') {
                BayanBarcode.playBeep(false);
            }
            const enteredQuery = (document.getElementById('returnProductSearch')?.value || '').trim();
            if (typeof showCustomAlert === 'function') {
                showCustomAlert({
                    type: 'error',
                    titleText: '🚫 المرتجع مقيد بفاتورة بيع أصلية',
                    msg: 'عذراً، سياسة أمان النظام تمنع إجراء أي مرتجع مبيعات حر بدون استدعاء فاتورة بيع أصلية مسجلة بالنظام.\n\nيرجى استدعاء الفاتورة أولاً للبحث برقم الفاتورة، أو رقم الموديل، المقاس، أو اللون.',
                    onConfirm: () => {
                        if (typeof openSearchInvoiceModal === 'function') openSearchInvoiceModal(enteredQuery);
                    }
                });
            } else if (typeof showToast === 'function') {
                showToast('🚫 سياسة النظام تمنع المرتجع بدون أصل فاتورة بيع سابقة!', 'error');
                if (typeof openSearchInvoiceModal === 'function') openSearchInvoiceModal(enteredQuery);
            } else {
                alert('🚫 سياسة أمان النظام تمنع إجراء أي مرتجع مبيعات إلا باستدعاء فاتورة بيع أصلية مسجلة بالنظام.');
                if (typeof openSearchInvoiceModal === 'function') openSearchInvoiceModal(enteredQuery);
            }
            return true;
        }
        return false;
    } catch (e) {
        return false;
    }
}
window.checkSalesReturnRequiresOriginalInvoice = checkSalesReturnRequiresOriginalInvoice;

function addToReturnCart(productId) {
    if (checkSalesReturnRequiresOriginalInvoice()) return;

    const product = productsDB.find(p => p.id === productId);

    if (!product) return;

    if (product.units && product.units.length > 1) {

        showUnitSelectionModal(product, 'sales-return');

        return;

    }

    const defUnit = (product.units && product.units.length > 0) ? product.units[0] : null;

    completeAddToReturnCart(product, defUnit);

}

function completeAddToReturnCart(product, selectedUnit) {
    if (checkSalesReturnRequiresOriginalInvoice()) return;

    let price = product.price;

    if (selectedUnit) {

        price = parseFloat(selectedUnit.price) || product.price;

    }

    returnCart.push({

        id: product.id,

        name: product.name,

        code: product.code || '---',

        price: price,

        qty: 1,

        maxQty: 9999,

        selectedUnit: selectedUnit

    });

    renderReturnCart();

}

// --- 2. مرتجع الشراء (Purchase Return) ---

function addToPurReturnCart(productId) {

    const product = productsDB.find(p => p.id === productId);

    if (!product) return;

    if (product.units && product.units.length > 1) {

        showUnitSelectionModal(product, 'purchase-return');

        return;

    }

    const defUnit = (product.units && product.units.length > 0) ? product.units[0] : null;

    completeAddToPurReturnCart(product, defUnit);

}

function completeAddToPurReturnCart(product, selectedUnit) {

    let cost = product.cost || 0;

    if (selectedUnit) {

        cost = parseFloat(selectedUnit.cost) || product.cost || 0;

    }

    purReturnCart.push({

        id: product.id,

        name: product.name,

        code: product.code || '---',

        price: cost,

        qty: 1,

        maxQty: 9999,

        selectedUnit: selectedUnit

    });

    renderPurReturnCart();

}

function renderReturnCart() {

    const tbody = document.getElementById('returnCartBody');

    if (!tbody) return;

    tbody.innerHTML = '';

    let totalQty = 0;

    returnCart.forEach((item, idx) => {

        const itemTotal = item.price * item.qty;

        totalQty += (parseFloat(item.qty) || 0);

        const product = productsDB.find(p =>
            (item.id && p.id === item.id) ||
            (item.name && p.name === item.name) ||
            (item.product && p.name === item.product) ||
            (item.code && (p.code === item.code || p.barcode === item.code))
        );
        const esc = _escapeReturnHtml;
        const displayName = item.name || item.product || item.productName || (product ? product.name : '') || 'صنف غير محدد';
        const displayCode = item.code || item.barcode || (product ? (product.code || product.barcode) : '---');

        let unitOptions = `<option value="base" ${!item.selectedUnit ? 'selected' : ''}>${esc(product ? (product.unit || 'قطعة') : 'قطعة')}</option>`;

        if (product && product.units && product.units.length > 0) {

            unitOptions = product.units.map(u =>

                `<option value="${esc(u.unitName)}" ${item.selectedUnit && item.selectedUnit.unitName === u.unitName ? 'selected' : ''}>${esc(u.unitName)}</option>`

            ).join('');

        }

        const { sizeElement, colorElement } = renderVariantSelectElements(item, idx, 'return');

        const tr = document.createElement('tr');
        tr.setAttribute('data-index', idx);
        tr.style.transition = "0.2s";
        tr.innerHTML = `
                    <td style="text-align: center; color: #94a3b8; font-size: 0.8rem;">${idx + 1}</td>
                    <td style="font-size: 0.85rem; color: #64748b; text-align: center; font-family: monospace;">${esc(displayCode)}</td>
                    <td style="font-weight: 600; color: #1e293b;">${esc(displayName)}</td>
                    <td class="col-variant-size" style="text-align: center;">${sizeElement}</td>
                    <td class="col-variant-color" style="text-align: center;">${colorElement}</td>
                    <td>
                        <select onchange="updateReturnItemUnit(${idx}, this.value)" ${(item.invoiceId || item.originalInvoiceId) ? 'disabled' : ''} 
                            style="width: 100%; padding: 6px; border-radius: 6px; border: 1px solid #e2e8f0; background: #f8fafc; font-size: 0.9rem; ${(item.invoiceId || item.originalInvoiceId) ? 'opacity: 0.7; cursor: not-allowed;' : ''}">
                            ${unitOptions}
                        </select>
                    </td>

                    <td>

                        <input type="text" value="${esc(item.qty ?? 0)}" 

                               inputmode="decimal"

                               oninput="this.value = this.value.replace(/[^0-9.]/g, ''); updateReturnItem(${idx}, 'qty', this.value, false)" 

                               onchange="updateReturnItem(${idx}, 'qty', this.value, true)"

                               onclick="this.select()" 

                               style="width: 100%; text-align: center; border: 1px solid transparent; background: transparent; padding: 6px; font-weight: bold; font-size: 1rem; color: #1e293b;">

                    </td>

                    <td>

                        <input type="text" value="${(parseFloat(item.price) || 0).toFixed(2)}" 

                               inputmode="decimal"

                               oninput="this.value = this.value.replace(/[^0-9.]/g, ''); updateReturnItem(${idx}, 'price', this.value, false)" 

                               onchange="updateReturnItem(${idx}, 'price', this.value, true)"

                               onclick="this.select()" 

                               style="width: 100%; text-align: center; border: 1px solid transparent; background: transparent; padding: 6px; font-weight: 800; font-size: 1rem; color: var(--main-orange);">

                    </td>

                    <td class="row-total" style="text-align: center; font-weight: 800; color: #0f172a; font-size: 1.05rem;">${itemTotal.toFixed(2)}</td>

                    <td style="text-align: center;">

                        <button class="btn-delete-row-minimal" onclick="returnCart.splice(${idx},1); renderReturnCart();" title="حذف" style="background: none; border: none; color: #ef4444; cursor: pointer; font-size: 1.2rem; opacity: 0.6; transition: 0.2s;">🗑️</button>

                    </td>

                `;

        tbody.appendChild(tr);

    });

    updateReturnTotal();

}

function updateReturnItemUnit(idx, unitName) {

    const item = returnCart[idx];

    const product = productsDB.find(p => p.name === item.name);

    if (!product) return;

    const unit = product.units ? product.units.find(u => u.unitName === unitName) : null;

    if (unit) {

        item.selectedUnit = unit;

        item.unitFactor = parseFloat(unit.factor) || 1;

        item.price = parseFloat(unit.price) || 0;

    } else {

        item.selectedUnit = null;

        item.unitFactor = 1;

        item.price = parseFloat(product.price) || 0;

    }

    renderReturnCart();

}

function updateReturnItem(idx, field, val, shouldReRender = true) {

    const item = returnCart[idx];

    if (!item) return;

    let numericVal = parseFloat(val) || 0;

    if (field === 'qty') {

        if (numericVal > item.maxQty) {

            alert(`⚠️ الكمية لا يمكن أن تتجاوز الكمية المتاحة بالفاتورة وهي (${item.maxQty})`);

            numericVal = item.maxQty;

            const tbody = document.getElementById('returnCartBody');

            if (tbody) {

                const row = tbody.querySelector(`tr[data-index="${idx}"]`);

                if (row) {

                    const qtyInput = row.querySelector('input[inputmode="decimal"]');

                    if (qtyInput) qtyInput.value = numericVal;

                }

            }

        }

        item.qty = numericVal;

    } else if (field === 'price') {

        item.price = numericVal;

    }

    if (!shouldReRender) {

        const itemTotal = item.price * item.qty;

        const tbody = document.getElementById('returnCartBody');

        if (tbody) {

            const row = tbody.querySelector(`tr[data-index="${idx}"]`);

            if (row) {

                const totalCell = row.querySelector('.row-total');

                if (totalCell) totalCell.innerText = itemTotal.toFixed(2);

            }

        }

        updateReturnTotal();

    } else {

        renderReturnCart();

    }

}

function updatePurReturnItem(idx, field, val, shouldReRender = true) {

    const item = purReturnCart[idx];

    if (!item) return;

    let numericVal = parseFloat(val) || 0;

    if (field === 'qty') {

        if (numericVal > item.maxQty) {

            alert(`⚠️ الكمية لا يمكن أن تتجاوز الكمية المتاحة بالفاتورة وهي (${item.maxQty})`);

            numericVal = item.maxQty;

            const tbody = document.getElementById('purReturnCartBody');

            if (tbody) {

                const row = tbody.querySelector(`tr[data-index="${idx}"]`);

                if (row) {

                    const qtyInput = row.querySelector('input[inputmode="decimal"]');

                    if (qtyInput) qtyInput.value = numericVal;

                }

            }

        }

        item.qty = numericVal;

    } else if (field === 'price') {

        item.price = numericVal;

    }

    if (!shouldReRender) {

        const itemTotal = item.price * item.qty;

        const tbody = document.getElementById('purReturnCartBody');

        if (tbody) {

            const row = tbody.querySelector(`tr[data-index="${idx}"]`);

            if (row) {

                const totalCell = row.querySelector('.row-total');

                if (totalCell) totalCell.innerText = itemTotal.toFixed(2);

            }

        }

        updateReturnTotal('purchase');

    } else {

        renderPurReturnCart();

    }

}


async function saveSalesReturn(force = false, accountChecked = false) {

    if (!checkPermission('docs_return')) return false;

    if (window.isSavingTransaction) return false;

    window.isSavingTransaction = true;

    // تعطيل أزرار الحفظ فوراً لمنع الضغط المزدوج
    const saveBtns = document.querySelectorAll('#sales-return-section .btn-save, #sales-return-section .action-btn');
    saveBtns.forEach(b => { b.disabled = true; b.style.pointerEvents = 'none'; b.style.opacity = '0.6'; });

    try {

        // --- 🛑 التحقق من حدود الباقة المجانية ---

        const currentPlan = window.getBayanPlan();

        if (!isEditMode && !window.enforceSubscriptionCheck('invoice')) {
            return false;
        }

        if (returnCart.length === 0) {

            alert("⚠️ لا توجد أصناف للمرتجع! لا يمكن الحفظ.");

            return false;

        }

        let partner = document.getElementById('salesReturnAccountInput')?.value || document.getElementById('salesReturnPartnerDisplay')?.innerText || '';
        if (partner === '---') partner = '';
        partner = partner.trim();

        const selectedMethod = (typeof getSelectedPaymentMethod === 'function')
            ? getSelectedPaymentMethod('sales-return-section')
            : (document.getElementById('sales-return-sectionPaymentMethodSelect')?.value || 'نقدي');
        const method = selectedMethod;
        const isCredit = (typeof window.isTransactionCredit === 'function') ? window.isTransactionCredit(method, 1, 0, 1) : false;

        if (!accountChecked) {
            const ok = await window.ensurePartnerAccountExists(partner, 'عميل', isCredit, () => {
                window.isSavingTransaction = false;
                saveSalesReturn(force, true);
            });
            if (!ok) return false;
        }

        const finalPartner = partner || 'عميل عام';

        if (finalPartner && finalPartner !== 'عميل عام' && finalPartner !== '---' && typeof checkAccountFrozenAndAlert === 'function') {
            if (checkAccountFrozenAndAlert(finalPartner)) {
                return false;
            }
        }

        const originalInvoiceId = (document.getElementById('salesReturnInvoiceDisplay')?.innerText || '').trim();

        // 🛑 فحص الأمان: التحقق من سياسة إلزام الفاتورة الأصلية لمنع التلاعب بأموال الخزينة
        const posSettings = JSON.parse(getStore('pos_settings') || '{}');
        const requireOrigInv = (posSettings.requireOriginalInvoiceForReturn !== undefined)
            ? !!posSettings.requireOriginalInvoiceForReturn
            : true;

        if (requireOrigInv && (!originalInvoiceId || originalInvoiceId === '---' || originalInvoiceId === '')) {
            if (window.BayanBarcode && typeof BayanBarcode.playBeep === 'function') {
                BayanBarcode.playBeep(false);
            }
            saveBtns.forEach(b => { b.disabled = false; b.style.pointerEvents = 'auto'; b.style.opacity = '1'; });
            window.isSavingTransaction = false;

            showCustomAlert({
                type: 'error',
                titleText: '🚫 المرتجع مقيد بفاتورة أصلية',
                msg: 'عذراً، سياسة أمان النظام تمنع إجراء أي مرتجع نقدي إلا باستدعاء فاتورة بيع أصلية مسجلة بالنظام لضمان عدم التلاعب بالخزينة أو صرف مبالغ غير حقيقية.\n\nيرجى الضغط على زر (استدعاء فاتورة) واختيار الفاتورة أولاً.'
            });
            return false;
        }

        // 🛑 فحص حاسم: التأكد من عدم تجاوز كمية أي صنف للكمية المتاحة في الفاتورة الأصلية
        if (originalInvoiceId && originalInvoiceId !== '---') {
            if (typeof window.ensureInvoiceLoaded === 'function') {
                await window.ensureInvoiceLoaded(originalInvoiceId);
            }
            if (typeof window.deduplicateTransactionsMemory === 'function') {
                window.deduplicateTransactionsMemory();
            }
            let prevR = [];
            try {
                prevR = (window.BayanSQLite && typeof window.BayanSQLite.getInvoiceReturns === 'function')
                    ? (window.BayanSQLite.getInvoiceReturns(originalInvoiceId, 'مرتجع بيع') || [])
                    : ((typeof db !== 'undefined' && db && db.transactions)
                        ? await db.transactions.where('type').startsWith('مرتجع').filter(t => String(t.originalInvoiceId) === String(originalInvoiceId)).toArray()
                        : []);
            } catch (e) { }

            let fallbackSqlItems = null;
            const cleanStr = (s) => (s || '').trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىي]/g, 'ي').replace(/\s+/g, ' ');
            const _getItemFactor = (it) => {
                const rawF = (it && it.selectedUnit && typeof it.selectedUnit === 'object') ? it.selectedUnit.factor : (it ? it.unitFactor : 1);
                const f = parseFloat(rawF);
                return (Number.isFinite(f) && f > 0) ? f : 1;
            };
            // تجميع الكميات المطلوبة بالوحدة الأساسية لكل (صنف + مقاس + لون) لمنع التجاوز عند تكرار الصنف بسطرين
            const requestedByKey = new Map();
            for (const it of returnCart) {
                const k = `${cleanStr(it.name)}|${(it.selectedSize || it.size || '').trim()}|${(it.selectedColor || it.color || '').trim()}`;
                const baseReq = (parseFloat(it.qty) || 0) * _getItemFactor(it);
                requestedByKey.set(k, (requestedByKey.get(k) || 0) + baseReq);
            }
            for (const item of returnCart) {
                const itemClean = cleanStr(item.name);
                const itemSize = (item.selectedSize || item.size || '').trim();
                const itemColor = (item.selectedColor || item.color || '').trim();
                const itemKey = `${itemClean}|${itemSize}|${itemColor}`;

                let origItems = (window.transactions || transactions || []).filter(t =>
                    String(t.invoiceId) === String(originalInvoiceId) &&
                    (cleanStr(t.product) === itemClean || cleanStr(t.productName) === itemClean || (item.id && (t.productId == item.id || t.product == item.id))) &&
                    (!itemSize || (t.size || t.selectedSize || '').trim() === itemSize) &&
                    (!itemColor || (t.color || t.selectedColor || '').trim() === itemColor) &&
                    t.type && t.type.includes('بيع') && !t.type.includes('مرتجع')
                );

                if (origItems.length === 0 && window.BayanSQLite && typeof window.BayanSQLite.getInvoiceItems === 'function' && window.BayanSQLite.db) {
                    if (fallbackSqlItems === null) {
                        try { fallbackSqlItems = window.BayanSQLite.getInvoiceItems(originalInvoiceId, 'بيع') || []; } catch (e) { fallbackSqlItems = []; }
                    }
                    origItems = (fallbackSqlItems || []).filter(t =>
                        (cleanStr(t.product) === itemClean || cleanStr(t.productName) === itemClean || (item.id && (t.productId == item.id || t.product == item.id))) &&
                        (!itemSize || (t.size || t.selectedSize || '').trim() === itemSize) &&
                        (!itemColor || (t.color || t.selectedColor || '').trim() === itemColor)
                    );
                }

                const esc = (typeof escapeHtml === 'function')
                    ? escapeHtml
                    : (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
                const reqReturnQty = requestedByKey.get(itemKey) || ((parseFloat(item.qty) || 0) * _getItemFactor(item));
                const totalSoldQty = origItems.reduce((sum, i) => sum + ((parseFloat(i.qty) || 0) * _getItemFactor(i)), 0);
                let otherReturns = (window.transactions || transactions || []).filter(t =>
                    String(t.originalInvoiceId) === String(originalInvoiceId) &&
                    (cleanStr(t.product) === itemClean || cleanStr(t.productName) === itemClean || (item.id && (t.productId == item.id || t.product == item.id))) &&
                    (!itemSize || (t.size || t.selectedSize || '').trim() === itemSize) &&
                    (!itemColor || (t.color || t.selectedColor || '').trim() === itemColor) &&
                    t.type && t.type.includes('مرتجع') &&
                    String(t.status || '').toLowerCase() !== 'void' &&
                    (!isEditMode || String(t.invoiceId) !== String(editingInvoiceId))
                );
                if (otherReturns.length === 0 && prevR && prevR.length > 0) {
                    otherReturns = prevR.filter(t =>
                        (cleanStr(t.product) === itemClean || cleanStr(t.productName) === itemClean || (item.id && (t.productId == item.id || t.product == item.id))) &&
                        (!itemSize || (t.size || t.selectedSize || '').trim() === itemSize) &&
                        (!itemColor || (t.color || t.selectedColor || '').trim() === itemColor) &&
                        String(t.status || '').toLowerCase() !== 'void' &&
                        (!isEditMode || String(t.invoiceId) !== String(editingInvoiceId))
                    );
                }
                const alreadyReturned = otherReturns.reduce((sum, i) => sum + ((parseFloat(i.qty) || 0) * _getItemFactor(i)), 0);
                const maxAllowed = Math.max(0, totalSoldQty - alreadyReturned);

                if (totalSoldQty <= 0 || reqReturnQty <= 0 || reqReturnQty > maxAllowed) {
                    const varLabel = (itemSize || itemColor) ? ` (${[itemSize, itemColor].filter(Boolean).join(' - ')})` : '';
                    saveBtns.forEach(b => { b.disabled = false; b.style.pointerEvents = 'auto'; b.style.opacity = '1'; });
                    window.isSavingTransaction = false;
                    showCustomAlert({
                        type: 'error',
                        titleText: '⚠️ خطأ في كمية المرتجع',
                        msg: totalSoldQty <= 0
                            ? `الصنف "<b>${esc(item.name)}${esc(varLabel)}</b>" غير موجود في الفاتورة الأصلية رقم #${esc(originalInvoiceId)} أو كميته المتاحة (<b>0</b>). لا يمكن تمرير مرتجع بدون رصيد مباع في الفاتورة الأصلية.`
                            : `الكمية المراد إرجاعها للصنف "<b>${esc(item.name)}${esc(varLabel)}</b>" هي (<b>${esc(reqReturnQty)}</b>) وتتجاوز أقصى كمية مسموح بإرجاعها من الفاتورة الأصلية رقم #${esc(originalInvoiceId)} وهي (<b>${esc(maxAllowed)}</b>).`
                    });
                    return false;
                }

                // 🛑 سعر المرتجع لا يزيد عن سعر البيع الأصلي في الفاتورة
                const origPrices = origItems.map(i => parseFloat(i.price) || 0).filter(v => v > 0);
                const maxOrigPrice = origPrices.length ? Math.max(...origPrices) : 0;
                const retPrice = parseFloat(item.price) || 0;
                if (maxOrigPrice > 0 && retPrice > maxOrigPrice + 0.01) {
                    saveBtns.forEach(b => { b.disabled = false; b.style.pointerEvents = 'auto'; b.style.opacity = '1'; });
                    window.isSavingTransaction = false;
                    showCustomAlert({
                        type: 'error',
                        titleText: '⚠️ سعر المرتجع أعلى من سعر البيع',
                        msg: `سعر مرتجع الصنف "<b>${esc(item.name)}</b>" هو (<b>${esc(retPrice.toFixed(2))} ج.م</b>) وهو أعلى من سعر بيعه الأصلي في الفاتورة (<b>${esc(maxOrigPrice.toFixed(2))} ج.م</b>). لا يمكن صرف مبلغ أكبر من قيمة البيع.`
                    });
                    return false;
                }
            }
        }

        const reason = document.getElementById('salesReturnReason').value;

        const origDt = (typeof editingOriginalDate !== 'undefined' && editingOriginalDate && editingOriginalDate.full)
            ? editingOriginalDate
            : ((typeof window.editingOriginalDate !== 'undefined' && window.editingOriginalDate && window.editingOriginalDate.full) ? window.editingOriginalDate : null);

        const dt = (typeof window.getEffectiveTransactionDateTime === 'function')
            ? window.getEffectiveTransactionDateTime('salesReturnDate', 'salesReturnTime', origDt, isEditMode)
            : ((function () {
                const dateInputEl = document.getElementById('salesReturnDate');
                const inputDateVal = dateInputEl?.value;
                const wasTouched = Boolean(dateInputEl && (dateInputEl.getAttribute('data-touched') === 'true' || dateInputEl.dataset?.touched === 'true'));
                const isDateManuallyChanged = isEditMode && origDt && origDt.iso && wasTouched && inputDateVal && (inputDateVal !== origDt.iso);
                return (isEditMode && origDt && !isDateManuallyChanged) ? origDt : getTransactionDateTime('salesReturnDate', 'salesReturnTime');
            })());

        const subTotal = returnCart.reduce((sum, i) => sum + (i.price * i.qty), 0);

        const discVal = parseFloat(document.getElementById('salesReturnDiscount').value) || 0;

        const discType = document.getElementById('salesReturnDiscountType').value;

        const discAmount = (discType === 'perc') ? (subTotal * discVal / 100) : discVal;

        const taxVal = parseFloat(document.getElementById('salesReturnTax').value) || 0;

        const taxType = document.getElementById('salesReturnTaxType').value;

        const taxAmount = (taxType === 'perc') ? (subTotal * taxVal / 100) : taxVal;

        const finalTotal = Math.max(0, subTotal - discAmount + taxAmount);

        const ratio = subTotal > 0 ? (finalTotal / subTotal) : 1;

        // isCash محدد من خيار المستخدم في الواجهة
        const isNonCashReturn = (typeof window.isNonCashPaymentMethod === 'function')
            ? window.isNonCashPaymentMethod(selectedMethod)
            : (function (m) {
                const s = String(m || '').toLowerCase().replace(/[أإآ]/g, 'ا');
                return s.includes('فيزا') || (s.includes('كاش') && !s.includes('نقدي')) || s.includes('فودافون') || s.includes('محفظ') || s.includes('بنك') || s.includes('انستاباي') || s.includes('شيك') || s.includes('تحويل');
            })(selectedMethod);
        const isCash = !isCredit && !isNonCashReturn;

        // 🛑 فحص الفواتير الآجلة: تنبيه الكاشير إذا كانت الفاتورة الأصلية آجلة وعليها دين
        if (isCash && originalInvoiceId && !force) {
            const origInvTrans = transactions.filter(t => String(t.invoiceId) === String(originalInvoiceId) && t.type && t.type.includes('بيع') && !t.type.includes('مرتجع'));
            const origWasCredit = origInvTrans.some(t => {
                const m = String(t.method || '');
                return m.includes('آجل') || m.includes('حساب') || (t.paidAmount !== undefined && parseFloat(t.paidAmount) < parseFloat(t.total));
            });
            const clientBal = typeof getAccountBalance === 'function' ? getAccountBalance(finalPartner) : 0;
            if (origWasCredit && clientBal > 0) {
                saveBtns.forEach(b => { b.disabled = false; b.style.pointerEvents = 'auto'; b.style.opacity = '1'; });
                window.isSavingTransaction = false;
                showCustomAlert({
                    type: 'warning',
                    titleText: '⚠️ تنبيه: الفاتورة الأصلية مسجلة بالآجل',
                    msg: `الفاتورة الأصلية رقم #${originalInvoiceId} كانت بالآجل، والعميل "<b>${finalPartner}</b>" عليه مديونية حالية قدرها (<b>${clientBal.toFixed(2)} ج.م</b>).<br><br>هل تريد <b>خصم قيمة المرتجع من مديونية العميل</b> أم صرفها <b>نقداً من الخزينة</b>؟`,
                    showCancel: true,
                    confirmText: 'خصم من حساب العميل (الموصى به)',
                    cancelText: 'صرف كاش من الخزينة',
                    onConfirm: () => {
                        const sel = document.getElementById('sales-return-sectionPaymentMethodSelect');
                        if (sel) {
                            const creditOpt = Array.from(sel.options).find(o =>
                                o.value.includes('خصم') || o.value.includes('أجل') || o.value.includes('حساب') ||
                                o.text.includes('خصم') || o.text.includes('أجل') || o.text.includes('حساب')
                            );
                            if (creditOpt) sel.value = creditOpt.value;
                            else sel.value = 'خصم من حساب العميل';
                        }
                        saveSalesReturn(true, true);
                    },
                    onCancel: () => {
                        saveSalesReturn(true, true);
                    }
                });
                return false;
            }
        }

        // 🛑 فحص رصيد الدرج / الخزينة قبل صرف المرتجع النقدي الورقي فقط
        if (isCash && !force) {
            const currentCash = (function () {
                let c = 0;
                const isNonCash = (m) => {
                    if (typeof window.isNonCashPaymentMethod === 'function') return window.isNonCashPaymentMethod(m);
                    if (!m) return false;
                    const s = String(m).toLowerCase().replace(/[أإآ]/g, 'ا');
                    return s.includes('فيزا') || s.includes('فودافون') || (s.includes('كاش') && !s.includes('نقدي')) || s.includes('محفظ') || s.includes('بنك') || s.includes('شيك') || s.includes('تحويل') || s.includes('اجل') || s.includes('حساب');
                };
                (window.transactions || []).forEach(t => {
                    if (!t || String(t.status || '').toLowerCase() === 'void') return;
                    if (isNonCash(t.method)) return;
                    const type = t.type || '';
                    const amt = (t.isInvoiceHead || t.isInvoiceHead === undefined) ? (parseFloat(t.paidAmount !== undefined ? t.paidAmount : (t.paid !== undefined ? t.paid : t.total)) || 0) : 0;
                    if (type.includes('بيع') && !type.includes('مرتجع')) c += amt;
                    else if (type.includes('قبض')) c += (parseFloat(t.total) || 0);
                    else if (type.includes('مرتجع شراء')) c += amt;
                    else if (type.includes('شراء') && !type.includes('مرتجع')) c -= amt;
                    else if (type.includes('صرف')) c -= (parseFloat(t.total) || 0);
                    else if (type.includes('مرتجع بيع')) c -= amt;
                });
                return c;
            })();
            if (currentCash < finalTotal) {
                saveBtns.forEach(b => { b.disabled = false; b.style.pointerEvents = 'auto'; b.style.opacity = '1'; });
                window.isSavingTransaction = false;
                showCustomAlert({
                    type: 'warning',
                    titleText: '⚠️ رصيد الخزينة غير كافٍ',
                    msg: `مبلغ المرتجع المطلوب صرفه نقداً هو (<b>${finalTotal.toFixed(2)} ج.م</b>) بينما النقدية المتوفرة بالدرج حالياً هي (<b>${currentCash.toFixed(2)} ج.م</b>).<br><br>هل تريد المتابعة والسماح برصيد سالب بالدرج؟`,
                    showCancel: true,
                    confirmText: 'نعم، تابع واصرف',
                    cancelText: 'إلغاء المرتجع',
                    onConfirm: () => {
                        saveSalesReturn(true, true);
                    }
                });
                return false;
            }
        }

        let returnInvoiceId;

        if (isEditMode && editingInvoiceId) {

            returnInvoiceId = editingInvoiceId;

            if (window.revertAndClearOldInvoice) {

                await window.revertAndClearOldInvoice(editingInvoiceId, editingInvoiceType);

            }

        } else {

            returnInvoiceId = getNextSequence('مرتجع بيع');

        }

        const newReturnRows = [];
        const affectedProducts = [];

        returnCart.forEach((item, idx) => {

            const p = productsDB.find(x => x && (x.name === item.name || x.id === item.id));

            const factor = parseFloat(item.unitFactor) || 1;

            const baseQty = (parseFloat(item.qty) || 0) * factor;

            const sSize = String(item.selectedSize || item.size || '').trim();
            const sColor = String(item.selectedColor || item.color || '').trim();

            // تحديد المخزن: الأولوية لمخزن الفاتورة الأصلية المستدعاة لضمان عودة البضاعة لنفس مقرها الفعلي
            const origMatch = originalInvoiceId ? (transactions.find(t =>
                String(t.invoiceId) === String(originalInvoiceId) &&
                (t.product === item.name || t.productName === item.name) &&
                (!sSize || (t.size || t.selectedSize || '').trim() === sSize) &&
                (!sColor || (t.color || t.selectedColor || '').trim() === sColor) &&
                t.type && t.type.includes('بيع') && !t.type.includes('مرتجع')
            ) || transactions.find(t =>
                String(t.invoiceId) === String(originalInvoiceId) &&
                (t.product === item.name || t.productName === item.name) &&
                t.type && t.type.includes('بيع') && !t.type.includes('مرتجع')
            )) : null;

            const activeWH = (item.warehouse && item.warehouse.trim() !== '')
                ? item.warehouse.trim()
                : (origMatch && origMatch.warehouse && origMatch.warehouse.trim() !== '')
                    ? origMatch.warehouse.trim()
                    : (((typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName) ? currentUser.warehouseName : 'المخزن الرئيسي') || 'المخزن الرئيسي').trim();

            if (p) {
                if (typeof window.FashionStockEngine !== 'undefined') {
                    let effVariant = item.selectedVariant;
                    if (effVariant && (String(effVariant.size || '').trim() !== sSize || String(effVariant.color || '').trim() !== sColor)) {
                        effVariant = null;
                    }
                    if (!effVariant && p.variants && Array.isArray(p.variants) && (sSize || sColor)) {
                        effVariant = p.variants.find(v =>
                            (String(v.size || '').trim() === sSize) &&
                            (String(v.color || '').trim() === sColor)
                        ) || p.variants.find(v =>
                            (!sSize || String(v.size || '').trim() === sSize) &&
                            (!sColor || String(v.color || '').trim() === sColor)
                        );
                    }
                    if (effVariant) {
                        item.selectedVariant = effVariant;
                    }
                    const vBarcode = (effVariant && effVariant.barcode)
                        ? String(effVariant.barcode).trim()
                        : (item.barcode ? String(item.barcode).trim() : '');

                    window.FashionStockEngine.applyMovement({
                        product: p,
                        variantRef: effVariant || { size: sSize, color: sColor, barcode: vBarcode },
                        qtyDelta: baseQty,
                        warehouseName: activeWH,
                        allowCreateVariant: true
                    });
                } else {
                    p.stock = (parseFloat(p.stock) || 0) + baseQty;
                    if (!p.warehouseStocks) p.warehouseStocks = {};
                    p.warehouseStocks[activeWH] = (parseFloat(p.warehouseStocks[activeWH]) || 0) + baseQty;
                }

                if (!affectedProducts.some(ap => ap.id === p.id)) {
                    affectedProducts.push(p);
                }
            }

            const itemNetTotal = parseFloat((item.price * item.qty * ratio).toFixed(2));

            // حساب الربح "المسترد" بناءً على هامش ربح الصنف والمقاس نفسه في الفاتورة الأصلية بدقة
            const originalInvItem = transactions.find(t =>
                String(t.invoiceId) === String(originalInvoiceId) &&
                (t.product === item.name || t.productName === item.name) &&
                (t.type && t.type.includes('بيع') && !t.type.includes('مرتجع')) &&
                (!sSize || String(t.size || t.selectedSize || '').trim() === sSize) &&
                (!sColor || String(t.color || t.selectedColor || '').trim() === sColor)
            ) || transactions.find(t =>
                String(t.invoiceId) === String(originalInvoiceId) &&
                (t.product === item.name || t.productName === item.name) &&
                (t.type && t.type.includes('بيع') && !t.type.includes('مرتجع'))
            );

            let profitLost = 0;
            if (originalInvItem) {
                const origQty = parseFloat(originalInvItem.qty) || 1;
                const origProfit = parseFloat(originalInvItem.profit) || 0;
                const origUnitProfit = origProfit / origQty;
                profitLost = -(origUnitProfit * item.qty);
            } else {
                const baseCost = p ? (parseFloat(p.cost) || 0) : 0;
                const itemTotalCost = baseCost * baseQty;
                profitLost = -(itemNetTotal - itemTotalCost);
            }

            // جلب بيانات الفاتورة الأصلية للمرجعية

            let originalInv = transactions.find(t => t.invoiceId == originalInvoiceId && !t.type.includes('مرتجع'));
            if (!originalInv && originalInvoiceId && window.BayanSQLite && typeof window.BayanSQLite.getInvoiceFullDetails === 'function' && window.BayanSQLite.db) {
                try {
                    const fd = window.BayanSQLite.getInvoiceFullDetails(originalInvoiceId, 'بيع');
                    if (fd) originalInv = fd;
                } catch (e) { }
            }

            const originalDate = originalInv ? (originalInv.date || originalInv.dateISO || '-') : '-';

            const originalMethod = originalInv ? originalInv.method : '-';

            const originalPartner = originalInv ? originalInv.partner : '-';

            // الحساب المختار حالياً (مأخوذ من النطاق الخارجي finalPartner)

            const newReturnRow = {

                date: dt.full,

                dateISO: dt.iso,

                timeISO: dt.time,

                type: 'مرتجع بيع 🔄',

                method: selectedMethod,

                invoiceId: returnInvoiceId,

                originalInvoiceId: originalInvoiceId || '-',

                originalDate: originalDate,

                originalMethod: originalMethod,

                originalPartner: originalPartner,

                product: item.name || item.product || item.productName || 'صنف غير محدد',
                productName: item.name || item.product || item.productName || 'صنف غير محدد',
                name: item.name || item.product || item.productName || 'صنف غير محدد',
                productId: item.id || (p ? p.id : ''),
                code: item.code || item.barcode || (p ? (p.code || p.barcode) : '---'),
                barcode: item.code || item.barcode || (p ? (p.code || p.barcode) : '---'),

                warehouse: activeWH,
                terminal: (window.BayanNetworkHub && typeof window.BayanNetworkHub.getTerminalDisplayName === 'function') ? window.BayanNetworkHub.getTerminalDisplayName() : 'الجهاز الرئيسي 💻',
                terminalLetter: (window.BayanNetworkHub && typeof window.BayanNetworkHub.getTerminalLetter === 'function') ? window.BayanNetworkHub.getTerminalLetter() : 'MASTER',
                terminalOrder: (window.BayanNetworkHub && typeof window.BayanNetworkHub.getPairingOrder === 'function') ? window.BayanNetworkHub.getPairingOrder() : 0,
                terminalId: (window.BayanNetworkHub && window.BayanNetworkHub.deviceId) || '',

                unit: item.selectedUnit ? (typeof item.selectedUnit === 'object' ? item.selectedUnit.unitName : item.selectedUnit) : (item.unit || 'قطعة'),

                size: item.selectedSize || item.size || '',

                color: item.selectedColor || item.color || '',

                qty: item.qty,

                price: item.price,

                total: itemNetTotal,

                profit: profitLost.toFixed(2), // حفظ الربح المفقود

                partner: finalPartner,

                reason: reason,

                notes: (document.getElementById('salesReturnNotes')?.value || '').trim(),

                user: currentUser ? currentUser.name : '-',

                paidAmount: (idx === 0) ? (isCredit ? 0 : finalTotal) : 0,

                isInvoiceHead: (idx === 0),

                unitFactor: factor,

                editDate: isEditMode ? new Date().toLocaleString('ar-EG') : '-'

            };

            transactions.push(newReturnRow);
            newReturnRows.push(newReturnRow);

        });

        const affectedOriginalTransactions = [];
        if (originalInvoiceId && originalInvoiceId !== '---') {
            if (typeof window.deduplicateTransactionsMemory === 'function') {
                window.deduplicateTransactionsMemory();
            }
            const seenOrigKeys = new Set();
            (window.transactions || transactions || []).forEach(t => {
                if (t && String(t.invoiceId) === String(originalInvoiceId) && t.type && t.type.includes('بيع') && !t.type.includes('مرتجع')) {
                    const rowKey = t.id || `${t.product}_${t.size}_${t.color}_${t.qty}_${t.price}`;
                    if (!seenOrigKeys.has(rowKey)) {
                        seenOrigKeys.add(rowKey);
                        t.is_returned = true;
                        affectedOriginalTransactions.push(t);
                    }
                }
            });
        }

        // ⚡ حفظ فائق السرعة للمعاملات والأصناف المتأثرة (جديد وتعديل)
        if (typeof window.saveTransactionChanges === 'function') {
            const affectedAccountsList = [];
            if (!isCash && finalPartner && Array.isArray(accounts)) {
                const targetAcc = accounts.find(a => a.name === finalPartner);
                if (targetAcc) affectedAccountsList.push(targetAcc);
            }
            await window.saveTransactionChanges({
                newTransactions: newReturnRows,
                modifiedTransactions: affectedOriginalTransactions,
                modifiedProducts: affectedProducts,
                modifiedAccounts: affectedAccountsList
            });
        } else {
            await saveData();
        }

        if (!isEditMode && typeof window.updateLastSavedSequence === 'function') {
            window.updateLastSavedSequence('مرتجع بيع', returnInvoiceId);
        }
        if (isEditMode) {
            if (typeof window.invalidateAccountBalancesCache === 'function') window.invalidateAccountBalancesCache();
        } else if (!isCash && finalPartner) {
            if (typeof window.invalidateAccountBalancesCache === 'function') window.invalidateAccountBalancesCache(finalPartner);
        }

        if (window.BayanFraudRadar && typeof window.BayanFraudRadar.recordEvent === 'function') {
            const retTotal = (typeof netTotal !== 'undefined' ? parseFloat(netTotal) : (typeof grandTotal !== 'undefined' ? parseFloat(grandTotal) : 0)) || 0;
            window.BayanFraudRadar.recordEvent('sales_return', {
                invoiceId: String(returnInvoiceId || ''),
                amount: retTotal,
                details: `${isEditMode ? 'تعديل' : 'تسجيل'} مرتجع بيع رقم #${returnInvoiceId || ''} — العميل: ${finalPartner || 'عميل نقدي'}`
            });
        }

        showCustomAlert({

            type: 'success',

            titleText: isEditMode ? '✅ تم تحديث المرتجع' : '✅ تم حفظ المرتجع',

            msg: `تم ${isEditMode ? 'تحديث' : 'حفظ'} مرتجع البيع رقم #${returnInvoiceId} بنجاح.`

        });

        isEditMode = false;
        window.isEditMode = false;

        editingInvoiceId = null;
        window.editingInvoiceId = null;

        editingOriginalDate = null;
        window.editingOriginalDate = null;

        editingInvoiceType = null;
        window.editingInvoiceType = null;

        // تم إيقاف الطباعة التلقائية بناءً على طلب المستخدم (الحفظ فقط)

        // if (typeof printReturnReceipt === 'function') printReturnReceipt('sales');

        resetReturn();

        // العودة للسجل

        viewOldInvoice(returnInvoiceId, 'مرتجع بيع', true);

        if (typeof window.clearRevertedInvoiceBackup === 'function') {
            window.clearRevertedInvoiceBackup();
        }

        return true;

    } catch (saveErr) {

        console.error("❌ خطأ أثناء حفظ مرتجع البيع:", saveErr);
        if (isEditMode && typeof window.rollbackLastRevertedInvoice === 'function') {
            await window.rollbackLastRevertedInvoice();
        }
        showCustomAlert({
            type: 'error',
            titleText: '⚠️ تعذر حفظ مرتجع البيع',
            msg: isEditMode
                ? ('حدث خطأ أثناء حفظ التعديل، وتم الحفاظ على مرتجع البيع الأصلي واستعادته بالكامل دون أي فقدان للبيانات.\n\nتفاصيل الخطأ: ' + (saveErr?.message || saveErr))
                : ('حدث خطأ غير متوقع أثناء حفظ مرتجع البيع:\n' + (saveErr?.message || saveErr))
        });
        return false;

    } finally {

        const saveBtns = document.querySelectorAll('#sales-return-section .btn-save, #sales-return-section .action-btn');
        saveBtns.forEach(b => { b.disabled = false; b.style.pointerEvents = 'auto'; b.style.opacity = '1'; });
        window.isSavingTransaction = false;

    }

}

function printReturnReceipt(type = 'sales') {
    const isSalesRet = (type === 'sales' || type === 'salesReturn');
    const partner = isSalesRet
        ? (document.getElementById('salesReturnPartnerDisplay')?.innerText || document.getElementById('salesReturnAccountInput')?.value || 'عميل نقدي')
        : (document.getElementById('purReturnPartnerDisplay')?.innerText || document.getElementById('purReturnAccountInput')?.value || 'مورد نقدي');
    const invId = isSalesRet
        ? (document.getElementById('salesReturnBadgeID')?.innerText || 'RET-01')
        : (document.getElementById('purReturnBadgeID')?.innerText || 'PRET-01');
    const cartArr = isSalesRet
        ? (typeof returnCart !== 'undefined' ? returnCart : [])
        : (typeof purReturnCart !== 'undefined' ? purReturnCart : []);

    if (cartArr.length > 0 && typeof printInvoice === 'function') {
        const subTotal = cartArr.reduce((sum, item) => sum + ((parseFloat(item.price) || 0) * (parseFloat(item.qty) || 1)), 0);
        printInvoice({
            invoiceNumber: invId,
            invoiceType: isSalesRet ? 'مرتجع مبيعات' : 'مرتجع مشتريات',
            paymentMethod: 'نقدي',
            isReturn: true,
            isPurchase: !isSalesRet,
            docTitle: isSalesRet ? 'مرتجع مبيعات' : 'مرتجع مشتريات',
            docType: isSalesRet ? 'return_sales' : 'return_purchase',
            date: new Date().toLocaleDateString('en-CA'),
            time: new Date().toTimeString().slice(0, 5),
            cashier: (typeof currentUser !== 'undefined' && currentUser) ? currentUser.name : '',
            customer: partner,
            items: cartArr.map(it => ({
                name: it.name || it.product,
                qty: parseFloat(it.qty || 1),
                price: parseFloat(it.price || 0),
                total: parseFloat(it.total != null ? it.total : ((parseFloat(it.price) || 0) * (parseFloat(it.qty) || 1))),
                unit: it.unit || 'قطعة',
                size: it.size || it.selectedSize || (it.selectedVariant && it.selectedVariant.size) || '',
                color: it.color || it.selectedColor || (it.selectedVariant && it.selectedVariant.color) || ''
            })),
            totalAmount: subTotal,
            paid: subTotal,
            deferred: 0
        });
        return;
    }

    const sectionType = (type === 'purchase' || type === 'purchaseReturn') ? 'purchaseReturn' : 'salesReturn';
    if (typeof prepareBillHTML === 'function') prepareBillHTML(sectionType);
    const receiptArea = document.getElementById('receipt-area');
    if (receiptArea && receiptArea.children.length > 0 && receiptArea.innerText.trim() !== '') {
        if (typeof exportElementToPDF === 'function') {
            exportElementToPDF(receiptArea, type === 'sales' ? 'مرتجع_مبيعات' : 'مرتجع_مشتريات');
        } else {
            window.print();
        }
    } else {
        if (typeof exportCurrentBill === 'function') exportCurrentBill(sectionType, 'pdf');
        else if (typeof showToast === 'function') showToast("⚠️ لا توجد بيانات مرتجع للطباعة حالياً", "warning");
    }
}
window.printReturnReceipt = printReturnReceipt;

function resetReturn() {

    returnCart = [];

    if (document.getElementById('returnProductSearch')) document.getElementById('returnProductSearch').value = '';

    if (document.getElementById('salesReturnAccountInput')) document.getElementById('salesReturnAccountInput').value = '';

    const partnerDisp = document.getElementById('salesReturnPartnerDisplay');

    if (partnerDisp) partnerDisp.innerText = '---';

    const invDisp = document.getElementById('salesReturnInvoiceDisplay');

    if (invDisp) invDisp.innerText = '---';

    if (typeof updateReturnInvoiceCard === 'function') updateReturnInvoiceCard(null, 'sales');

    const now = new Date();

    const srDate = document.getElementById('salesReturnDate');
    if (srDate) {
        srDate.value = now.toLocaleDateString('en-CA');
        srDate.removeAttribute('data-touched');
        if (srDate.dataset) delete srDate.dataset.touched;
    }

    const srTime = document.getElementById('salesReturnTime');
    if (srTime) {
        srTime.value = now.toTimeString().slice(0, 5);
        srTime.removeAttribute('data-touched');
        if (srTime.dataset) delete srTime.dataset.touched;
    }

    if (document.getElementById('returnItemsCount')) document.getElementById('returnItemsCount').innerText = '0';

    if (document.getElementById('returnTotalQty')) document.getElementById('returnTotalQty').innerText = '0';

    // تصفير صريح لحقول الخصم والضريبة والملاحظات لمنع توارثها بين الفواتير
    const srDisc = document.getElementById('salesReturnDiscount');
    if (srDisc) srDisc.value = '';
    const srDiscType = document.getElementById('salesReturnDiscountType');
    if (srDiscType) srDiscType.value = 'val';
    const srTax = document.getElementById('salesReturnTax');
    if (srTax) srTax.value = '';
    const srTaxType = document.getElementById('salesReturnTaxType');
    if (srTaxType) srTaxType.value = 'val';
    if (document.getElementById('salesReturnDiscountAmountDisplay')) document.getElementById('salesReturnDiscountAmountDisplay').innerText = '0.00';
    if (document.getElementById('salesReturnTaxAmountDisplay')) document.getElementById('salesReturnTaxAmountDisplay').innerText = '0.00';
    if (document.getElementById('salesReturnNotes')) document.getElementById('salesReturnNotes').value = '';

    const nextId = getNextSequence('مرتجع بيع');

    if (document.getElementById('salesReturnBadgeID')) document.getElementById('salesReturnBadgeID').innerText = nextId;

    renderReturnCart();

}

// --- 2. مرتجع الشراء (Purchase Return) ---

function renderPurReturnCart() {

    const tbody = document.getElementById('purReturnCartBody');

    tbody.innerHTML = '';

    let subTotal = 0;

    let totalQty = 0;

    purReturnCart.forEach((item, idx) => {

        const itemTotal = item.price * item.qty;

        subTotal += itemTotal;

        totalQty += (parseFloat(item.qty) || 0);

        const product = productsDB.find(p =>
            (item.id && p.id === item.id) ||
            (item.name && p.name === item.name) ||
            (item.product && p.name === item.product) ||
            (item.code && (p.code === item.code || p.barcode === item.code))
        );
        const esc = _escapeReturnHtml;
        const displayName = item.name || item.product || item.productName || (product ? product.name : '') || 'صنف غير محدد';
        const displayCode = item.code || item.barcode || (product ? (product.code || product.barcode) : '---');

        let unitOptions = `<option value="base" ${!item.selectedUnit ? 'selected' : ''}>${esc(product ? (product.unit || 'قطعة') : 'قطعة')}</option>`;

        if (product && product.units && product.units.length > 0) {

            unitOptions = product.units.map(u =>

                `<option value="${esc(u.unitName)}" ${item.selectedUnit && item.selectedUnit.unitName === u.unitName ? 'selected' : ''}>${esc(u.unitName)}</option>`

            ).join('');

        }

        const { sizeElement, colorElement } = renderVariantSelectElements(item, idx, 'purReturn');

        const tr = document.createElement('tr');
        tr.setAttribute('data-index', idx);
        tr.innerHTML = `
                    <td style="text-align: center; color: #94a3b8; font-size: 0.8rem;">${idx + 1}</td>
                    <td style="font-size: 0.85rem; color: #64748b; text-align: center; font-family: monospace;">${esc(displayCode)}</td>
                    <td style="font-weight: 600; color: #1e293b;">${esc(displayName)}</td>
                    <td class="col-variant-size" style="text-align: center;">${sizeElement}</td>
                    <td class="col-variant-color" style="text-align: center;">${colorElement}</td>
                    <td>
                        <select class="unit-select" onchange="updatePurReturnItemUnit(${idx}, this.value)" ${(item.invoiceId || item.originalInvoiceId) ? 'disabled' : ''} 
                            style="width: 100%; padding: 6px; border-radius: 6px; border: 1px solid #e2e8f0; background: #f8fafc; font-size: 0.9rem; ${(item.invoiceId || item.originalInvoiceId) ? 'opacity: 0.7; cursor: not-allowed;' : ''}">
                            ${unitOptions}
                        </select>
                    </td>

                    <td>

                        <input type="text" value="${esc(item.qty ?? 0)}" 

                               inputmode="decimal"

                               oninput="this.value = this.value.replace(/[^0-9.]/g, ''); updatePurReturnItem(${idx}, 'qty', this.value, false)" 

                               onchange="updatePurReturnItem(${idx}, 'qty', this.value, true)"

                               onclick="this.select()" 

                               style="width: 100%; text-align: center; border: 1px solid transparent; background: transparent; padding: 6px; font-weight: bold; font-size: 1rem; color: #1e293b;">

                    </td>

                    <td>

                        <input type="text" value="${(parseFloat(item.price) || 0).toFixed(2)}" 

                               inputmode="decimal"

                               oninput="this.value = this.value.replace(/[^0-9.]/g, ''); updatePurReturnItem(${idx}, 'price', this.value, false)" 

                               onchange="updatePurReturnItem(${idx}, 'price', this.value, true)"

                               onclick="this.select()" 

                               style="width: 100%; text-align: center; border: 1px solid transparent; background: transparent; padding: 6px; font-weight: 800; font-size: 1rem; color: #ef4444;">

                    </td>

                    <td class="row-total" style="text-align: center; font-weight: 800; color: #0f172a; font-size: 1rem;">${itemTotal.toFixed(2)}</td>

                    <td style="text-align: center; width: 50px;">

                        <button class="btn-delete-row-minimal" onclick="purReturnCart.splice(${idx},1); renderPurReturnCart();" title="حذف" style="background: none; border: none; color: #ef4444; cursor: pointer; font-size: 1.2rem; opacity: 0.6; transition: 0.2s;">🗑️</button>

                    </td>

                `;

        tbody.appendChild(tr);

    });

    if (document.getElementById('purReturnItemsCount')) document.getElementById('purReturnItemsCount').innerText = purReturnCart.length;

    if (document.getElementById('purReturnTotalQty')) document.getElementById('purReturnTotalQty').innerText = totalQty;

    updateReturnTotal('purchase');

}

function updatePurReturnItemUnit(idx, unitName) {

    const item = purReturnCart[idx];

    const product = productsDB.find(p => p.name === item.name);

    if (!product) return;

    const unit = product.units ? product.units.find(u => u.unitName === unitName) : null;

    if (unit) {

        item.selectedUnit = unit;

        item.unitFactor = parseFloat(unit.factor) || 1;

        item.price = parseFloat(unit.cost) || 0;

    } else {

        item.selectedUnit = null;

        item.unitFactor = 1;

        item.price = parseFloat(product.cost) || 0;

    }

    renderPurReturnCart();

}


async function savePurchaseReturn(force = false, accountChecked = false) {

    if (!checkPermission('docs_return')) return false;

    if (window.isSavingTransaction) return false;

    window.isSavingTransaction = true;

    // تعطيل أزرار الحفظ فوراً لمنع الضغط المزدوج
    const saveBtns = document.querySelectorAll('#purchase-return-section .btn-save, #purchase-return-section .action-btn');
    saveBtns.forEach(b => { b.disabled = true; b.style.pointerEvents = 'none'; b.style.opacity = '0.6'; });

    try {

        // --- 🛑 التحقق من حدود الباقة المجانية ---

        const currentPlan = window.getBayanPlan();

        if (!isEditMode && !window.enforceSubscriptionCheck('invoice')) {
            return false;
        }

        if (purReturnCart.length === 0) {

            alert("⚠️ لا توجد أصناف للمرتجع! لا يمكن الحفظ.");

            return false;

        }

        let partner = document.getElementById('purReturnAccountInput')?.value || document.getElementById('purReturnPartnerDisplay')?.innerText || '';
        if (partner === '---') partner = '';
        partner = partner.trim();

        const reason = document.getElementById('purReturnReason').value;

        const origDt = (typeof editingOriginalDate !== 'undefined' && editingOriginalDate && editingOriginalDate.full)
            ? editingOriginalDate
            : ((typeof window.editingOriginalDate !== 'undefined' && window.editingOriginalDate && window.editingOriginalDate.full) ? window.editingOriginalDate : null);

        const dt = (typeof window.getEffectiveTransactionDateTime === 'function')
            ? window.getEffectiveTransactionDateTime('purReturnDate', 'purReturnTime', origDt, isEditMode)
            : ((function () {
                const dateInputEl = document.getElementById('purReturnDate');
                const inputDateVal = dateInputEl?.value;
                const wasTouched = Boolean(dateInputEl && (dateInputEl.getAttribute('data-touched') === 'true' || dateInputEl.dataset?.touched === 'true'));
                const isDateManuallyChanged = isEditMode && origDt && origDt.iso && wasTouched && inputDateVal && (inputDateVal !== origDt.iso);
                return (isEditMode && origDt && !isDateManuallyChanged) ? origDt : getTransactionDateTime('purReturnDate', 'purReturnTime');
            })());

        const selectedMethod = (typeof getSelectedPaymentMethod === 'function')
            ? getSelectedPaymentMethod('purchase-return-section')
            : (document.getElementById('purchase-return-sectionPaymentMethodSelect')?.value || 'نقدي (إلى الخزنة)');
        const method = selectedMethod;
        const isCredit = (typeof window.isTransactionCredit === 'function') ? window.isTransactionCredit(method, 1, 0, 1) : false;
        const isNonCashReturn = (typeof window.isNonCashPaymentMethod === 'function')
            ? window.isNonCashPaymentMethod(selectedMethod)
            : (function (m) {
                const s = String(m || '').toLowerCase().replace(/[أإآ]/g, 'ا');
                return s.includes('فيزا') || (s.includes('كاش') && !s.includes('نقدي')) || s.includes('فودافون') || s.includes('محفظ') || s.includes('بنك') || s.includes('انستاباي') || s.includes('شيك') || s.includes('تحويل');
            })(selectedMethod);
        const isCash = !isCredit && !isNonCashReturn;

        if (!accountChecked) {
            const ok = await window.ensurePartnerAccountExists(partner, 'مورد', isCredit, () => {
                window.isSavingTransaction = false;
                savePurchaseReturn(force, true);
            });
            if (!ok) return false;
        }

        const finalPartner = partner || 'مورد عام';

        if (finalPartner && finalPartner !== 'مورد عام' && finalPartner !== '---' && typeof checkAccountFrozenAndAlert === 'function') {
            if (checkAccountFrozenAndAlert(finalPartner)) {
                return false;
            }
        }

        const subTotal = purReturnCart.reduce((a, b) => a + (b.price * b.qty), 0);

        const discVal = parseFloat(document.getElementById('purReturnDiscount').value) || 0;

        const discType = document.getElementById('purReturnDiscountType').value;

        const discAmount = (discType === 'perc') ? (subTotal * discVal / 100) : discVal;

        const taxVal = parseFloat(document.getElementById('purReturnTax').value) || 0;

        const taxType = document.getElementById('purReturnTaxType').value;

        const taxAmount = (taxType === 'perc') ? (subTotal * taxVal / 100) : taxVal;

        const finalTotal = Math.max(0, subTotal - discAmount + taxAmount);

        const ratio = subTotal > 0 ? (finalTotal / subTotal) : 1;

        const originalInvoiceId = (document.getElementById('purReturnInvoiceDisplay')?.innerText || '').trim();

        // 🛑 فحص فواتير الشراء الآجلة: تنبيه المستخدم إذا كانت الفاتورة الأصلية مسجلة بالآجل والمورد له مستحقات
        if (isCash && originalInvoiceId && originalInvoiceId !== '---' && !force) {
            const origInvTrans = transactions.filter(t => String(t.invoiceId) === String(originalInvoiceId) && t.type && t.type.includes('شراء') && !t.type.includes('مرتجع'));
            const origWasCredit = origInvTrans.some(t => {
                const m = String(t.method || '');
                return m.includes('آجل') || m.includes('حساب') || (t.paidAmount !== undefined && parseFloat(t.paidAmount) < parseFloat(t.total));
            });
            const suppBal = typeof getAccountBalance === 'function' ? getAccountBalance(finalPartner) : 0;
            if (origWasCredit && suppBal < 0) {
                saveBtns.forEach(b => { b.disabled = false; b.style.pointerEvents = 'auto'; b.style.opacity = '1'; });
                window.isSavingTransaction = false;
                showCustomAlert({
                    type: 'warning',
                    titleText: '⚠️ تنبيه: فاتورة الشراء الأصلية مسجلة بالآجل',
                    msg: `فاتورة الشراء الأصلية رقم #${originalInvoiceId} كانت بالآجل، والمورد "<b>${finalPartner}</b>" له مستحقات مفتوحة قدرها (<b>${Math.abs(suppBal).toFixed(2)} ج.م</b>).<br><br>هل تريد <b>خصم قيمة المرتجع من حساب المورد</b> أم استردادها <b>نقداً إلى الخزينة</b>؟`,
                    showCancel: true,
                    confirmText: 'خصم من حساب المورد (الموصى به)',
                    cancelText: 'استرداد نقدي للخزينة',
                    onConfirm: () => {
                        const sel = document.getElementById('purchase-return-sectionPaymentMethodSelect');
                        if (sel) {
                            const creditOpt = Array.from(sel.options).find(o =>
                                o.value.includes('خصم') || o.value.includes('أجل') || o.value.includes('حساب') ||
                                o.text.includes('خصم') || o.text.includes('أجل') || o.text.includes('حساب')
                            );
                            if (creditOpt) sel.value = creditOpt.value;
                            else sel.value = 'خصم من حساب المورد';
                        }
                        savePurchaseReturn(true, true);
                    },
                    onCancel: () => {
                        savePurchaseReturn(true, true);
                    }
                });
                return false;
            }
        }

        let returnInvoiceId;

        if (isEditMode && editingInvoiceId) {

            returnInvoiceId = editingInvoiceId;

            if (window.revertAndClearOldInvoice) {

                await window.revertAndClearOldInvoice(editingInvoiceId, editingInvoiceType);

            }

        } else {

            returnInvoiceId = getNextSequence('مرتجع شراء');

        }

        // 🛑 فحص حاسم: التأكد من عدم تجاوز كمية أي صنف للكمية المتاحة في الفاتورة الأصلية
        if (originalInvoiceId && originalInvoiceId !== '---') {
            if (typeof window.ensureInvoiceLoaded === 'function') {
                await window.ensureInvoiceLoaded(originalInvoiceId);
            }
            if (typeof window.deduplicateTransactionsMemory === 'function') {
                window.deduplicateTransactionsMemory();
            }
            let prevR = [];
            try {
                prevR = (window.BayanSQLite && typeof window.BayanSQLite.getInvoiceReturns === 'function')
                    ? (window.BayanSQLite.getInvoiceReturns(originalInvoiceId, 'مرتجع شراء') || [])
                    : ((typeof db !== 'undefined' && db && db.transactions)
                        ? await db.transactions.where('type').startsWith('مرتجع').filter(t => String(t.originalInvoiceId) === String(originalInvoiceId)).toArray()
                        : []);
            } catch (e) { }

            let fallbackSqlItems = null;
            const cleanStr = (s) => (s || '').trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىي]/g, 'ي').replace(/\s+/g, ' ');
            for (const item of purReturnCart) {
                const itemClean = cleanStr(item.name);
                const itemSize = (item.selectedSize || item.size || '').trim();
                const itemColor = (item.selectedColor || item.color || '').trim();

                let origItems = (window.transactions || transactions || []).filter(t =>
                    String(t.invoiceId) === String(originalInvoiceId) &&
                    (cleanStr(t.product) === itemClean || cleanStr(t.productName) === itemClean || (item.id && (t.productId == item.id || t.product == item.id))) &&
                    (!itemSize || (t.size || t.selectedSize || '').trim() === itemSize) &&
                    (!itemColor || (t.color || t.selectedColor || '').trim() === itemColor) &&
                    t.type && t.type.includes('شراء') && !t.type.includes('مرتجع')
                );

                if (origItems.length === 0 && window.BayanSQLite && typeof window.BayanSQLite.getInvoiceItems === 'function' && window.BayanSQLite.db) {
                    if (fallbackSqlItems === null) {
                        try { fallbackSqlItems = window.BayanSQLite.getInvoiceItems(originalInvoiceId, 'شراء') || []; } catch (e) { fallbackSqlItems = []; }
                    }
                    origItems = (fallbackSqlItems || []).filter(t =>
                        (cleanStr(t.product) === itemClean || cleanStr(t.productName) === itemClean || (item.id && (t.productId == item.id || t.product == item.id))) &&
                        (!itemSize || (t.size || t.selectedSize || '').trim() === itemSize) &&
                        (!itemColor || (t.color || t.selectedColor || '').trim() === itemColor)
                    );
                }

                const totalBoughtQty = origItems.reduce((sum, i) => sum + (parseFloat(i.qty) || 0), 0);
                const reqReturnQty = parseFloat(item.qty) || 0;
                const varLabel = (itemSize || itemColor) ? ` (${[itemSize, itemColor].filter(Boolean).join(' - ')})` : '';
                const safeItemName = _escapeReturnHtml(item.name || '');
                const safeVarLabel = _escapeReturnHtml(varLabel);
                const safeOrigId = _escapeReturnHtml(originalInvoiceId);

                if (totalBoughtQty <= 0) {
                    showCustomAlert({
                        type: 'error',
                        titleText: '⚠️ خطأ في صنف المرتجع',
                        msg: `الصنف "<b>${safeItemName}${safeVarLabel}</b>" غير موجود في فاتورة الشراء الأصلية رقم #${safeOrigId} أو كميته المشتراة تساوي صفراً.`
                    });
                    return false;
                }

                if (reqReturnQty <= 0) {
                    showCustomAlert({
                        type: 'error',
                        titleText: '⚠️ كمية غير صالحة',
                        msg: `يرجى إدخال كمية مرتجع موجبة وصحيحة للصنف "<b>${safeItemName}${safeVarLabel}</b>".`
                    });
                    return false;
                }

                let otherReturns = (window.transactions || transactions || []).filter(t =>
                    String(t.originalInvoiceId) === String(originalInvoiceId) &&
                    (cleanStr(t.product) === itemClean || cleanStr(t.productName) === itemClean || (item.id && (t.productId == item.id || t.product == item.id))) &&
                    (!itemSize || (t.size || t.selectedSize || '').trim() === itemSize) &&
                    (!itemColor || (t.color || t.selectedColor || '').trim() === itemColor) &&
                    t.type && t.type.includes('مرتجع') &&
                    t.status !== 'void' &&
                    (!isEditMode || String(t.invoiceId) !== String(editingInvoiceId))
                );
                if (otherReturns.length === 0 && prevR && prevR.length > 0) {
                    otherReturns = prevR.filter(t =>
                        (cleanStr(t.product) === itemClean || cleanStr(t.productName) === itemClean || (item.id && (t.productId == item.id || t.product == item.id))) &&
                        (!itemSize || (t.size || t.selectedSize || '').trim() === itemSize) &&
                        (!itemColor || (t.color || t.selectedColor || '').trim() === itemColor) &&
                        t.status !== 'void' &&
                        (!isEditMode || String(t.invoiceId) !== String(editingInvoiceId))
                    );
                }
                const alreadyReturned = otherReturns.reduce((sum, i) => sum + (parseFloat(i.qty) || 0), 0);
                const maxAllowed = Math.max(0, totalBoughtQty - alreadyReturned);

                if (reqReturnQty > maxAllowed) {
                    showCustomAlert({
                        type: 'error',
                        titleText: '⚠️ خطأ في كمية المرتجع',
                        msg: `الكمية المراد إرجاعها للصنف "<b>${safeItemName}${safeVarLabel}</b>" هي (<b>${reqReturnQty}</b>) وتتجاوز أقصى كمية مسموح بإرجاعها من الفاتورة الأصلية رقم #${safeOrigId} وهي (<b>${maxAllowed}</b>).`
                    });
                    return false;
                }
            }
        }

        const activeWH = ((typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName) ? currentUser.warehouseName : 'المخزن الرئيسي').trim();

        // 🛑 فحص رصيد المخزن المتاح لمرتجع الشراء (منع إرجاع بضاعة غير متوفرة بالمخزن)
        let purReturnStockErrors = [];
        purReturnCart.forEach(item => {
            const p = productsDB.find(x => x.name === item.name || x.id === item.id);
            if (p) {
                const factor = item.unitFactor || 1;
                const baseQty = item.qty * factor;
                let effVariant = null;
                if (p.variants && Array.isArray(p.variants)) {
                    const sSize = item.selectedSize || item.size || '';
                    const sColor = item.selectedColor || item.color || '';
                    if (sSize || sColor) {
                        effVariant = p.variants.find(v =>
                            (!sSize || v.size === sSize) &&
                            (!sColor || v.color === sColor)
                        );
                    }
                }
                const availStock = effVariant
                    ? (window.FashionStockEngine ? window.FashionStockEngine.getVariantStock(effVariant, activeWH) : (parseFloat(effVariant.stock) || 0))
                    : (window.FashionStockEngine ? window.FashionStockEngine.getProductStock(p, activeWH) : (parseFloat(p.stock) || 0));
                if (baseQty > availStock) {
                    const variantInfo = effVariant ? ` [${effVariant.size || ''} ${effVariant.color || ''}]` : '';
                    const availInUnit = (availStock / factor).toFixed(2).replace(/\.00$/, '');
                    purReturnStockErrors.push(`❌ ${item.name}${variantInfo}: مطلوب إرجاعه (${item.qty}) / متوفر بالمخزن (${availInUnit})`);
                }
            }
        });

        if (purReturnStockErrors.length > 0) {
            showCustomAlert({
                type: 'error',
                titleText: '🚫 رصيد المخزن غير كافٍ لمرتجع الشراء',
                msg: 'لا يمكن إتمام مرتجع الشراء لأن الكميات التالية غير متوفرة في مخزنك حالياً:\n\n' + purReturnStockErrors.join('\n') + '\n\nيرجى مراجعة وتعديل الكميات للمتابعة.',
                confirmText: 'حسناً، فهمت'
            });
            return false;
        }

        const newPurReturnRows = [];
        const affectedProducts = [];

        purReturnCart.forEach((item, idx) => {

            const p = productsDB.find(x => x && (x.name === item.name || x.id === item.id));

            const factor = parseFloat(item.unitFactor) || 1;

            const baseQty = (parseFloat(item.qty) || 0) * factor;

            const sSize = String(item.selectedSize || item.size || '').trim();
            const sColor = String(item.selectedColor || item.color || '').trim();

            // تحديد المخزن: من الصنف المرتجع، أو مخزن المستخدم الحالي الحاضر (أولوية للمقر الفعلي)، أو الفاتورة الأصلية، أو الرئيسي
            const origMatch = originalInvoiceId ? transactions.find(t => String(t.invoiceId) === String(originalInvoiceId) && (t.product === item.name || t.productName === item.name)) : null;
            const itemWH = (item.warehouse || (origMatch && origMatch.warehouse) || (typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName) || activeWH || 'المخزن الرئيسي').trim();

            if (p) {
                if (typeof window.FashionStockEngine !== 'undefined') {
                    let effVariant = item.selectedVariant;
                    if (effVariant && (String(effVariant.size || '').trim() !== sSize || String(effVariant.color || '').trim() !== sColor)) {
                        effVariant = null;
                    }
                    if (!effVariant && p.variants && Array.isArray(p.variants) && (sSize || sColor)) {
                        effVariant = p.variants.find(v =>
                            (String(v.size || '').trim() === sSize) &&
                            (String(v.color || '').trim() === sColor)
                        ) || p.variants.find(v =>
                            (!sSize || String(v.size || '').trim() === sSize) &&
                            (!sColor || String(v.color || '').trim() === sColor)
                        );
                    }
                    if (effVariant) {
                        item.selectedVariant = effVariant;
                    }
                    const vBarcode = (effVariant && effVariant.barcode)
                        ? String(effVariant.barcode).trim()
                        : (item.barcode ? String(item.barcode).trim() : '');

                    window.FashionStockEngine.applyMovement({
                        product: p,
                        variantRef: effVariant || { size: sSize, color: sColor, barcode: vBarcode },
                        qtyDelta: -baseQty,
                        warehouseName: itemWH
                    });
                } else {
                    p.stock = Math.max(0, (parseFloat(p.stock) || 0) - baseQty);
                    if (!p.warehouseStocks || typeof p.warehouseStocks !== 'object') p.warehouseStocks = {};
                    p.warehouseStocks[itemWH] = Math.max(0, (parseFloat(p.warehouseStocks[itemWH]) || 0) - baseQty);
                }

                if (!affectedProducts.some(ap => ap.id === p.id)) {
                    affectedProducts.push(p);
                }
            }

            const itemNetTotal = parseFloat((item.price * item.qty * ratio).toFixed(2));

            // جلب بيانات الفاتورة الأصلية للمرجعية

            let originalInv = transactions.find(t => t.invoiceId == originalInvoiceId && !t.type.includes('مرتجع'));
            if (!originalInv && originalInvoiceId && window.BayanSQLite && typeof window.BayanSQLite.getInvoiceFullDetails === 'function' && window.BayanSQLite.db) {
                try {
                    const fd = window.BayanSQLite.getInvoiceFullDetails(originalInvoiceId, 'شراء');
                    if (fd) originalInv = fd;
                } catch (e) { }
            }

            const originalDate = originalInv ? (originalInv.date || originalInv.dateISO || '-') : '-';

            const originalMethod = originalInv ? originalInv.method : '-';

            const originalPartner = originalInv ? originalInv.partner : '-';

            // الحساب المختار حالياً (مأخوذ من النطاق الخارجي finalPartner)

            const newPurReturnRow = {

                date: dt.full,

                dateISO: dt.iso,

                timeISO: dt.time,

                type: 'مرتجع شراء 📤',

                method: selectedMethod || 'نقدي (إلى الخزنة)',

                invoiceId: returnInvoiceId,

                originalInvoiceId: originalInvoiceId || '-',

                originalDate: originalDate,

                originalMethod: originalMethod,

                originalPartner: originalPartner,

                product: item.name || item.product || item.productName || 'صنف غير محدد',
                productName: item.name || item.product || item.productName || 'صنف غير محدد',
                name: item.name || item.product || item.productName || 'صنف غير محدد',
                productId: item.id || (p ? p.id : ''),
                code: item.code || item.barcode || (p ? (p.code || p.barcode) : '---'),
                barcode: item.code || item.barcode || (p ? (p.code || p.barcode) : '---'),

                warehouse: activeWH,
                terminal: (window.BayanNetworkHub && typeof window.BayanNetworkHub.getTerminalDisplayName === 'function') ? window.BayanNetworkHub.getTerminalDisplayName() : 'الجهاز الرئيسي 💻',
                terminalLetter: (window.BayanNetworkHub && typeof window.BayanNetworkHub.getTerminalLetter === 'function') ? window.BayanNetworkHub.getTerminalLetter() : 'MASTER',
                terminalOrder: (window.BayanNetworkHub && typeof window.BayanNetworkHub.getPairingOrder === 'function') ? window.BayanNetworkHub.getPairingOrder() : 0,
                terminalId: (window.BayanNetworkHub && window.BayanNetworkHub.deviceId) || '',

                unit: item.selectedUnit ? (typeof item.selectedUnit === 'object' ? item.selectedUnit.unitName : item.selectedUnit) : (p ? p.unit : 'قطعة'),

                size: item.selectedSize || item.size || '',

                color: item.selectedColor || item.color || '',

                qty: item.qty,

                price: item.price,

                total: itemNetTotal,

                profit: 0, // مرتجع الشراء ليس له ربح

                partner: finalPartner,

                reason: reason,

                notes: (document.getElementById('purReturnNotes')?.value || '').trim(),

                user: currentUser ? currentUser.name : '-',

                paidAmount: (idx === 0) ? (isCredit ? 0 : finalTotal) : 0,

                isInvoiceHead: (idx === 0),

                unitFactor: factor,

                editDate: isEditMode ? new Date().toLocaleString('ar-EG') : '-'

            };

            transactions.push(newPurReturnRow);
            newPurReturnRows.push(newPurReturnRow);

        });

        const affectedOriginalTransactions = [];
        if (originalInvoiceId && originalInvoiceId !== '---') {
            if (typeof window.deduplicateTransactionsMemory === 'function') {
                window.deduplicateTransactionsMemory();
            }
            const seenOrigKeys = new Set();
            (window.transactions || transactions || []).forEach(t => {
                if (t && String(t.invoiceId) === String(originalInvoiceId) && t.type && t.type.includes('شراء') && !t.type.includes('مرتجع')) {
                    const rowKey = t.id || `${t.product}_${t.size}_${t.color}_${t.qty}_${t.price}`;
                    if (!seenOrigKeys.has(rowKey)) {
                        seenOrigKeys.add(rowKey);
                        t.is_returned = true;
                        affectedOriginalTransactions.push(t);
                    }
                }
            });
        }

        // ⚡ حفظ فائق السرعة للمعاملات والأصناف المتأثرة (جديد وتعديل)
        if (typeof window.saveTransactionChanges === 'function') {
            await window.saveTransactionChanges({
                newTransactions: newPurReturnRows,
                modifiedTransactions: affectedOriginalTransactions,
                modifiedProducts: affectedProducts
            });
        } else {
            await saveData();
        }

        if (!isEditMode && typeof window.updateLastSavedSequence === 'function') {
            window.updateLastSavedSequence('مرتجع شراء', returnInvoiceId);
        }
        if (isEditMode) {
            if (typeof window.invalidateAccountBalancesCache === 'function') window.invalidateAccountBalancesCache();
        } else if (!isCash && finalPartner) {
            if (typeof window.invalidateAccountBalancesCache === 'function') window.invalidateAccountBalancesCache(finalPartner);
        }

        showCustomAlert({

            type: 'success',

            titleText: isEditMode ? '✅ تم تحديث المرتجع' : '✅ تم حفظ المرتجع',

            msg: `تم ${isEditMode ? 'تحديث' : 'حفظ'} مرتجع الشراء رقم #${returnInvoiceId} بنجاح.`

        });

        isEditMode = false;
        window.isEditMode = false;

        editingInvoiceId = null;
        window.editingInvoiceId = null;

        editingOriginalDate = null;
        window.editingOriginalDate = null;

        editingInvoiceType = null;
        window.editingInvoiceType = null;

        // تم إيقاف الطباعة التلقائية بناءً على طلب المستخدم (الحفظ فقط)

        // if (typeof printReturnReceipt === 'function') printReturnReceipt('purchase');

        resetPurReturn();

        // العودة للسجل

        viewOldInvoice(returnInvoiceId, 'مرتجع شراء', true);

        if (typeof window.clearRevertedInvoiceBackup === 'function') {
            window.clearRevertedInvoiceBackup();
        }

        return true;

    } catch (saveErr) {

        console.error("❌ خطأ أثناء حفظ مرتجع الشراء:", saveErr);
        if (isEditMode && typeof window.rollbackLastRevertedInvoice === 'function') {
            await window.rollbackLastRevertedInvoice();
        }
        showCustomAlert({
            type: 'error',
            titleText: '⚠️ تعذر حفظ مرتجع الشراء',
            msg: isEditMode
                ? ('حدث خطأ أثناء حفظ التعديل، وتم الحفاظ على مرتجع الشراء الأصلي واستعادته بالكامل دون أي فقدان للبيانات.\n\nتفاصيل الخطأ: ' + (saveErr?.message || saveErr))
                : ('حدث خطأ غير متوقع أثناء حفظ مرتجع الشراء:\n' + (saveErr?.message || saveErr))
        });
        return false;

    } finally {

        const saveBtns = document.querySelectorAll('#purchase-return-section .btn-save, #purchase-return-section .action-btn');
        saveBtns.forEach(b => { b.disabled = false; b.style.pointerEvents = 'auto'; b.style.opacity = '1'; });
        window.isSavingTransaction = false;

    }

}

function resetPurReturn() {

    purReturnCart = [];

    if (document.getElementById('purReturnProductSearch')) document.getElementById('purReturnProductSearch').value = '';

    if (document.getElementById('purReturnAccountInput')) document.getElementById('purReturnAccountInput').value = '';

    const partnerDisp = document.getElementById('purReturnPartnerDisplay');

    if (partnerDisp) partnerDisp.innerText = '---';

    const invDisp = document.getElementById('purReturnInvoiceDisplay');

    if (invDisp) invDisp.innerText = '---';

    if (typeof updateReturnInvoiceCard === 'function') updateReturnInvoiceCard(null, 'purchase');

    const now = new Date();

    const prDate = document.getElementById('purReturnDate');
    if (prDate) {
        prDate.value = now.toLocaleDateString('en-CA');
        prDate.removeAttribute('data-touched');
        if (prDate.dataset) delete prDate.dataset.touched;
    }

    const prTime = document.getElementById('purReturnTime');
    if (prTime) {
        prTime.value = now.toTimeString().slice(0, 5);
        prTime.removeAttribute('data-touched');
        if (prTime.dataset) delete prTime.dataset.touched;
    }

    if (document.getElementById('purReturnItemsCount')) document.getElementById('purReturnItemsCount').innerText = '0';

    if (document.getElementById('purReturnTotalQty')) document.getElementById('purReturnTotalQty').innerText = '0';

    // تصفير صريح لحقول الخصم والضريبة والملاحظات لمرتجع الشراء
    const prDisc = document.getElementById('purReturnDiscount');
    if (prDisc) prDisc.value = '';
    const prDiscType = document.getElementById('purReturnDiscountType');
    if (prDiscType) prDiscType.value = 'val';
    const prTax = document.getElementById('purReturnTax');
    if (prTax) prTax.value = '';
    const prTaxType = document.getElementById('purReturnTaxType');
    if (prTaxType) prTaxType.value = 'val';
    if (document.getElementById('purReturnDiscountAmountDisplay')) document.getElementById('purReturnDiscountAmountDisplay').innerText = '0.00';
    if (document.getElementById('purReturnTaxAmountDisplay')) document.getElementById('purReturnTaxAmountDisplay').innerText = '0.00';
    if (document.getElementById('purReturnNotes')) document.getElementById('purReturnNotes').value = '';

    const nextId = getNextSequence('مرتجع شراء');

    if (document.getElementById('purReturnBadgeID')) document.getElementById('purReturnBadgeID').innerText = nextId;

    renderPurReturnCart();

}

// ================= دالة فلترة التواريخ السريعة =================

async function handleReturnSearch(query, type) {

    const resultsDiv = document.getElementById(type === 'sales' ? 'returnSearchResults' : 'purReturnSearchResults');

    if (!query || query.trim() === "") {
        if (resultsDiv) resultsDiv.style.display = 'none';
        return;
    }

    const results = (typeof window.searchProductsRanked === 'function')
        ? window.searchProductsRanked(query)
        : (productsDB || []).filter(p => (p.name && p.name.includes(query)) || (p.barcode && String(p.barcode).includes(query)));

    if (results.length === 0) {

        resultsDiv.innerHTML = '<div style="padding: 10px; color: #dc2626; text-align: center;">لم يتم العثور على صنف</div>';

        resultsDiv.style.display = 'block';

        return;

    }

    let html = '';

    results.slice(0, 40).forEach((p, index) => {

        const activeWH = ((typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName) ? currentUser.warehouseName : 'المخزن الرئيسي').trim();
        const stockVal = typeof getWarehouseStock === 'function' ? getWarehouseStock(p.name, activeWH) : 0;

        let stockText = `<span style="font-size: 0.75rem; color: #64748b; background: #f1f5f9; padding: 2px 6px; border-radius: 4px;">المخزون (${activeWH}): ${stockVal}</span>`;

        const sizesList = (p.variants && Array.isArray(p.variants))
            ? [...new Set(p.variants.map(v => String(v.size || '').trim()).filter(s => s && s !== '-' && s !== 'موحد' && s !== 'قياسي'))]
            : [];
        const sizesHtml = sizesList.length > 0
            ? `<span style="background: #e0f2fe; color: #0369a1; padding: 2px 6px; border-radius: 4px; font-size: 0.72rem; font-weight: 800; border: 1px solid #bae6fd; margin-right: 4px;">📏 مقاسات: ${sizesList.slice(0, 5).join(', ')}${sizesList.length > 5 ? '...' : ''}</span>`
            : '';

        if (p.units && p.units.length > 1) {
            html += `
                        <div class="search-result-item" tabindex="0" onclick="selectReturnProductToHeader('${p.id}', '${type}')" style="display:flex; justify-content:space-between; align-items:center;">
                            <div style="flex:1;">
                                <div style="font-weight:bold; color:#1e293b; font-size:0.9rem;">${p.name} <span style="font-size:0.7rem; color:#f59e0b; background:#fef3c7; padding:1px 4px; border-radius:4px;">📦 متعدد الوحدات</span></div>
                                <div style="font-size:0.75rem; color:#64748b; display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-top:2px;">
                                    <span>الكود: ${p.code || '-'} | باركود: ${p.barcode || '-'}</span>
                                    ${sizesHtml}
                                </div>
                            </div>
                            <div style="text-align:left;">
                                ${stockText}
                            </div>
                        </div>`;
        } else {
            let unitPrice = p.price;
            html += `
                        <div class="search-result-item" tabindex="0" onclick="selectReturnProductToHeader('${p.id}', '${type}')" style="display:flex; justify-content:space-between; align-items:center;">
                            <div style="flex:1;">
                                <div style="font-weight:bold; color:#1e293b; font-size:0.9rem;">${p.name}</div>
                                <div style="font-size:0.75rem; color:#64748b; display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-top:2px;">
                                    <span>السعر: ${parseFloat(unitPrice).toFixed(2)} ج.م | كود: ${p.code || '-'} | باركود: ${p.barcode || '-'}</span>
                                    ${sizesHtml}
                                </div>
                            </div>
                            <div style="text-align:left;">
                                ${stockText}
                            </div>
                        </div>`;
        }

    });

    resultsDiv.innerHTML = html;

    resultsDiv.style.display = 'block';

}

function selectReturnProductToHeader(productId, type) {
    if (type === 'sales' && typeof checkSalesReturnRequiresOriginalInvoice === 'function' && checkSalesReturnRequiresOriginalInvoice()) return;

    const product = productsDB.find(p => p.id === productId);

    if (!product) return;

    const resultsDiv = document.getElementById(type === 'sales' ? 'salesReturnSearchResults' : 'purReturnSearchResults');
    if (resultsDiv) resultsDiv.style.display = 'none';

    // إذا كان للصنف تشكيلات مقاسات وألوان، نفتح نافذة المقاس واللون فوراً
    const isVariantsAllowed = !document.body.classList.contains('bayan-variants-disabled');
    if (isVariantsAllowed && product.variants && Array.isArray(product.variants) && product.variants.length > 0) {
        if (typeof showVariantSelectionModal === 'function') {
            showVariantSelectionModal(product, type === 'sales' ? 'salesReturn' : 'purReturn');
            return;
        }
    }

    if (product.units && product.units.length > 1) {

        showUnitSelectionModal(product, type === 'sales' ? 'sales-return-header' : 'purchase-return-header');

    } else {

        const defUnit = (product.units && product.units.length > 0) ? product.units[0] : null;

        fillReturnHeaderWithUnit(product, defUnit, type);

    }

}

function fillReturnHeaderWithUnit(product, unit, type) {

    currentReturnHeaderProductId = product.id;

    currentReturnHeaderUnit = unit;

    const resultsDiv = document.getElementById(type === 'sales' ? 'returnSearchResults' : 'purReturnSearchResults');

    const pSearch = document.getElementById(type === 'sales' ? 'returnProductSearch' : 'purReturnProductSearch');

    const hQty = document.getElementById(type === 'sales' ? 'returnHeaderQty' : 'purReturnHeaderQty');

    const hPrice = document.getElementById(type === 'sales' ? 'returnHeaderPrice' : 'purReturnHeaderPrice');

    if (pSearch) pSearch.value = product.name;

    if (hPrice) {

        // مرتجع الشراء بسعر التكلفة، ومرتجع البيع بسعر البيع
        let p = (type === 'purchase') ? (parseFloat(product.cost) || parseFloat(product.avgBuyPrice) || product.price) : product.price;

        if (unit) {

            p = (type === 'purchase')
                ? (parseFloat(unit.cost) || ((parseFloat(product.cost) || 0) * (parseFloat(unit.factor) || 1)) || parseFloat(unit.price) || p)
                : (parseFloat(unit.price) || product.price);

        }

        hPrice.value = parseFloat(p).toFixed(2);

    }

    if (hQty) {

        hQty.value = 1;

        hQty.focus();

        setTimeout(() => hQty.select(), 10);

    }

    if (resultsDiv) resultsDiv.style.display = 'none';

}

async function handleReturnSearchEnter(query, event, type, forceAdd = false) {
    if (type === 'sales' && typeof checkSalesReturnRequiresOriginalInvoice === 'function' && checkSalesReturnRequiresOriginalInvoice()) return;

    const cleanQuery = String(query || '').trim();

    if (!forceAdd && typeof currentReturnHeaderProductId !== 'undefined' && currentReturnHeaderProductId) {
        const selectedProd = productsDB.find(p => p.id === currentReturnHeaderProductId);
        if (selectedProd && String(selectedProd.name).trim() === cleanQuery) {
            forceAdd = true;
        }
    }

    if (forceAdd && typeof currentReturnHeaderProductId !== 'undefined' && currentReturnHeaderProductId) {

        const product = productsDB.find(p => p.id === currentReturnHeaderProductId);

        const hQty = document.getElementById(type === 'sales' ? 'returnHeaderQty' : 'purReturnHeaderQty');

        const hPrice = document.getElementById(type === 'sales' ? 'returnHeaderPrice' : 'purReturnHeaderPrice');

        const pSearch = document.getElementById(type === 'sales' ? 'returnProductSearch' : 'purReturnProductSearch');

        const qty = parseFloat(hQty.value) || 1;

        const price = parseFloat(hPrice.value) || 0;

        if (type === 'sales') {

            const effVar = window._pendingSalesReturnVariant || null;
            returnCart.push({

                id: product.id,

                name: product.name,

                code: effVar ? (effVar.barcode || product.code || '---') : (product.code || '---'),

                price: price,

                qty: qty,

                maxQty: 9999, // Allow free returns without invoice limit

                selectedSize: effVar ? (effVar.size || '') : '',

                selectedColor: effVar ? (effVar.color || '') : '',

                selectedVariant: effVar,

                selectedUnit: currentReturnHeaderUnit,

                unitFactor: currentReturnHeaderUnit ? currentReturnHeaderUnit.factor : 1

            });

            renderReturnCart();

        } else {

            const effVar = window._pendingPurReturnVariant || null;
            purReturnCart.push({

                id: product.id,

                name: product.name,

                code: effVar ? (effVar.barcode || product.code || '---') : (product.code || '---'),

                price: price,

                qty: qty,

                maxQty: 9999,

                selectedSize: effVar ? (effVar.size || '') : '',

                selectedColor: effVar ? (effVar.color || '') : '',

                selectedVariant: effVar,

                selectedUnit: currentReturnHeaderUnit,

                unitFactor: currentReturnHeaderUnit ? currentReturnHeaderUnit.factor : 1

            });

            renderPurReturnCart();

        }

        // reset

        currentReturnHeaderProductId = null;

        currentReturnHeaderUnit = null;
        window._pendingSalesReturnVariant = null;
        window._pendingPurReturnVariant = null;

        if (pSearch) pSearch.value = '';

        if (hQty) hQty.value = '1';

        if (hPrice) hPrice.value = '';

        if (pSearch) pSearch.focus();

        return;

    }

    if (!query || query.trim() === "") return;

    // فحص الباركود الدقيق التلقائي فوراً
    const retContext = (type === 'sales') ? 'salesReturn' : 'purReturn';
    if (typeof window.dispatchSearchBarcode === 'function') {
        if (window.dispatchSearchBarcode(cleanQuery, retContext)) return;
    }

    let pInDB = null;

    // تطابق تام بالاسم أولاً
    const normClean = (typeof window.normalizeSearchQuery === 'function')
        ? window.normalizeSearchQuery(cleanQuery)
        : cleanQuery.trim().toLowerCase();

    pInDB = productsDB.find(p => {
        const pNorm = (typeof window.normalizeSearchQuery === 'function')
            ? window.normalizeSearchQuery(p.name)
            : String(p.name || '').trim().toLowerCase();
        return pNorm === normClean;
    });

    if (!pInDB) {
        pInDB = productsDB.find(p => String(p.barcode || '').trim() === cleanQuery || String(p.code || '').trim() === cleanQuery);
    }

    if (!pInDB) {
        pInDB = productsDB.find(p => p.units && p.units.some(u => String(u.unitBarcode || '').trim() === cleanQuery));
    }

    if (!pInDB) {
        const matches = (typeof window.searchProductsRanked === 'function')
            ? window.searchProductsRanked(cleanQuery, { limit: 10 })
            : productsDB.filter(p => (p.name && p.name.toLowerCase().includes(cleanQuery.toLowerCase())));

        if (matches.length === 1) {
            pInDB = matches[0];
        } else if (matches.length > 1) {
            return;
        }
    }

    if (pInDB) {

        selectReturnProductToHeader(pInDB.id, type);

    } else {

        showCustomAlert({ titleText: '⚠️ تنبيه', msg: 'الصنف غير موجود!' });

    }

}


// --- نافذة تعديل أسعار البيع (Price Adjustment Window) ---

// ================= نظام السرعة والتركيز العالمي (Universal POS Speed Kit) =================

document.addEventListener('keydown', (e) => {
    if (!e || typeof e.key !== 'string') return;

    // ⚡ خروج مبكر وفوري: لا نعترض الكيبورد إذا كان المستخدم يكتب بالفعل داخل أي حقل نصي
    const activeEl = document.activeElement;
    const isInput = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT') && !activeEl.readOnly;
    if (isInput && e.key !== 'Enter' && e.key !== 'Escape') {
        return;
    }

    // 🛡️ صمام أمان حاسم: منع خطف التركيز نهائياً إذا كانت هناك أي نافذة منبثقة أو مربع حوار مفتوح
    const modalSel = '.confirm-modal-overlay, .modal-overlay, .calc-modal.visible, #customPromptModal, #alertModal, #confirmModal, #bayanFastInquiryModal, #userFormCard, #customViewModalOverlay, #financialVoucherModalOverlay, #notifyModal, #unitSelectionModal, #bayanVariantPickerOverlay';
    const hasActiveModal = Array.from(document.querySelectorAll(modalSel)).some(el => el && !el.classList.contains('hidden') && el.offsetParent !== null);
    if (hasActiveModal) return;

    // التأكد من أن المستخدم ليس في صفحة الإعدادات أو التقارير
    const activeSection = document.querySelector('.section-view:not(.hidden)');
    if (activeSection && activeSection.id === 'settings-section') return;

    const currentTab = openTabs.find(t => t.id === activeTabId);
    if (!currentTab) return;

    // خريطة الخانات حسب القسم
    const searchMap = {
        'sales': 'productSearch',
        'purchase': 'purchaseSearch',
        'sales-return': 'returnSearchInput',
        'purchase-return': 'purReturnSearchInput',
        'adjustment': 'adjSearch'
    };

    const targetId = searchMap[currentTab.type] || null;
    if (!targetId) return;

    const isChar = e && e.key && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey;

    if (!isInput && isChar) {
        const target = document.getElementById(targetId);
        // التأكد من أن الحقل الهدف مرئي فعلياً على الشاشة قبل تحويل التركيز إليه
        if (target && target.offsetParent !== null) {
            target.focus();
        }
    }

    // ميزة الحذف السريع بـ Delete لصنف الفاتورة الأخير

    if (!isInput && e.key === 'Delete' && activeTabId === 'sales') {
        if (cart.length > 0) {
            const itemToDelete = cart[cart.length - 1];
            if (typeof showCustomAlert === 'function') {
                showCustomAlert({
                    type: 'question',
                    titleText: 'تأكيد حذف الصنف',
                    msg: `هل تريد حذف ( <b>${typeof escapeHtml === 'function' ? escapeHtml(itemToDelete.name) : itemToDelete.name}</b> ) من الفاتورة؟`,
                    confirmText: 'نعم، حذف',
                    cancelText: 'تراجع',
                    showCancel: true,
                    onConfirm: () => {
                        removeFromCart(cart.length - 1);
                    }
                });
            } else if (confirm(`🗑️ هل تريد حذف ( ${itemToDelete.name} ) من الفاتورة؟`)) {
                removeFromCart(cart.length - 1);
            }
        }
    }

});

// تفعيل الأسهم والـ Enter لجميع خانات البحث المتاحة (Unified Keyboard Navigation)

let universalSelectedIndex = -1;

document.addEventListener('keydown', function (e) {
    if (!e || typeof e.key !== 'string') return;

    const currentTab = openTabs.find(t => t.id === activeTabId);

    if (!currentTab) return;

    // خريطة الحوايات حسب القسم

    const containerMap = {

        'sales': 'searchResults',

        'purchase': 'purchaseSearchResults',

        'sales-return': 'returnSearchResults',

        'purchase-return': 'purReturnSearchResults',

        'adjustment': 'adjSearchResults'

    };

    const containerId = containerMap[currentTab.type];
    if (!containerId) return;

    // 🛡️ حماية حقول الملاحظات والمدخلات الأخرى من اعتراض الأسهم ومفتاح Enter
    const searchTargetMap = {
        'sales': 'productSearch',
        'purchase': 'purchaseSearch',
        'sales-return': 'returnSearchInput',
        'purchase-return': 'purReturnSearchInput',
        'adjustment': 'adjSearch'
    };
    const currentSearchInputId = searchTargetMap[currentTab.type];
    const activeEl = document.activeElement;
    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')) {
        if (!currentSearchInputId || activeEl.id !== currentSearchInputId) {
            return; // السماح للمستخدم بالكتابة بحرية والتنقل والضغط على Enter في حقول الملاحظات دون اعتراض
        }
    }

    const resultsDiv = document.getElementById(containerId);
    if (!resultsDiv || resultsDiv.style.display === 'none') return;

    const items = resultsDiv.querySelectorAll('.pos-search-row, .search-item, .result-item');
    if (items.length === 0) return;

    if (e.key === 'ArrowDown') {

        e.preventDefault();

        universalSelectedIndex = (universalSelectedIndex + 1) % items.length;

        updateUniversalSelection(items, universalSelectedIndex);

    } else if (e.key === 'ArrowUp') {

        e.preventDefault();

        universalSelectedIndex = (universalSelectedIndex - 1 + items.length) % items.length;

        updateUniversalSelection(items, universalSelectedIndex);

    } else if (e.key === 'Enter') {

        if (universalSelectedIndex > -1 && items[universalSelectedIndex]) {

            e.preventDefault();

            e.stopImmediatePropagation();

            items[universalSelectedIndex].click();

        }

    }

});

function updateUniversalSelection(items, idx) {

    items.forEach((it, i) => {

        if (i === idx) {
            it.style.background = '#eff6ff';
            it.style.borderRight = '5px solid #3b82f6';
            it.style.boxShadow = '0 2px 8px rgba(59, 130, 246, 0.15)';
            it.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } else {
            it.style.background = '';
            it.style.borderRight = 'none';
            it.style.boxShadow = 'none';
        }

    });

}

// تصفير مؤشر البحث عند كل كتابة جديدة في أي خانة بحث

document.addEventListener('input', (e) => {

    if (e.target.classList.contains('search-input')) {

        universalSelectedIndex = -1;

    }

});

// ================= وظائف الأصناف السريعة (Quick Items Logic) =================

function updateSearchInvoiceDates(range) {

    const now = new Date();

    let fromDate = new Date();

    let toDate = new Date();

    const formatDate = (date) => date.toLocaleDateString('en-CA');

    switch (range) {

        case 'today':

            break;

        case 'yesterday':

            fromDate.setDate(now.getDate() - 1);

            toDate.setDate(now.getDate() - 1);

            break;

        case 'thisWeek':

            let day = now.getDay();

            let diff = (day + 1) % 7;

            fromDate.setDate(now.getDate() - diff);

            break;

        case 'lastWeek':

            let dayLW = now.getDay();

            let diffLW = (dayLW + 1) % 7;

            fromDate.setDate(now.getDate() - diffLW - 7);

            toDate.setDate(now.getDate() - diffLW - 1);

            break;

        case 'thisMonth':

            fromDate.setDate(1);

            break;

        case 'lastMonth':

            fromDate.setMonth(now.getMonth() - 1);

            fromDate.setDate(1);

            toDate = new Date(now.getFullYear(), now.getMonth(), 0);

            break;

        case 'thisYear':

            fromDate.setMonth(0);

            fromDate.setDate(1);

            break;

        case 'all':

            fromDate = new Date(2020, 0, 1);

            break;

    }

    document.getElementById('searchInvoiceDateFrom').value = formatDate(fromDate);

    document.getElementById('searchInvoiceDateTo').value = formatDate(toDate);

    const periodSelect = document.getElementById('searchInvoicePeriod');
    if (periodSelect && periodSelect.value !== range) {
        periodSelect.value = range;
    }

    executeInvoiceSearch();

}

function populateSearchInvoiceDatalists() {
    const sizePopover = document.getElementById('searchInvoiceSizesPopover');
    const colorPopover = document.getElementById('searchInvoiceColorsPopover');
    if (!sizePopover && !colorPopover) return;

    const sizes = new Set();
    const colors = new Set();

    if (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) {
        productsDB.forEach(p => {
            if (p.variants && Array.isArray(p.variants)) {
                p.variants.forEach(v => {
                    const s = String(v.size || '').trim();
                    const c = String(v.color || '').trim();
                    if (s && s !== '-' && s !== 'موحد' && s !== 'قياسي') sizes.add(s);
                    if (c && c !== '-' && c !== 'افتراضي') colors.add(c);
                });
            }
        });
    }

    if (typeof transactions !== 'undefined' && Array.isArray(transactions)) {
        transactions.slice(0, 1000).forEach(t => {
            const s = String(t.size || t.selectedSize || '').trim();
            const c = String(t.color || t.selectedColor || '').trim();
            if (s && s !== '-') sizes.add(s);
            if (c && c !== '-') colors.add(c);
            if (t.items && Array.isArray(t.items)) {
                t.items.forEach(it => {
                    const is_ = String(it.size || it.selectedSize || '').trim();
                    const ic_ = String(it.color || it.selectedColor || '').trim();
                    if (is_ && is_ !== '-') sizes.add(is_);
                    if (ic_ && ic_ !== '-') colors.add(ic_);
                });
            }
        });
    }

    window._searchInvoiceCachedSizes = Array.from(sizes);
    window._searchInvoiceCachedColors = Array.from(colors);
    if (typeof window.renderSearchInvoiceFilterChips === 'function') {
        window.renderSearchInvoiceFilterChips('size', '');
        window.renderSearchInvoiceFilterChips('color', '');
    }
}
window.populateSearchInvoiceDatalists = populateSearchInvoiceDatalists;

window.renderSearchInvoiceFilterChips = function (type, filterText = '') {
    const isSize = (type === 'size');
    const container = document.getElementById(isSize ? 'searchInvoiceSizesPopover' : 'searchInvoiceColorsPopover');
    const inputId = isSize ? 'searchInvoiceSize' : 'searchInvoiceColor';
    if (!container) return;

    const searchInpId = `searchPopoverQuickInput_${type}`;
    const chipsWrapId = `searchPopoverChipsWrap_${type}`;
    if (!document.getElementById(searchInpId)) {
        const placeholder = isSize ? '🔍 ابحث عن المقاس...' : '🔍 ابحث عن اللون...';
        container.innerHTML = `
            <style>
                .bayan-pop-chip { padding: 6px 12px; border-radius: 8px; border: 1.5px solid #cbd5e1; background: #f1f5f9; color: #0f172a; font-weight: 800; font-size: 0.84rem; cursor: pointer; font-family: inherit; white-space: nowrap; user-select: none; transition: background 0.12s, border-color 0.12s, color 0.12s; }
                .bayan-pop-chip:hover { background: #d1fae5 !important; border-color: #059669 !important; color: #065f46 !important; opacity: 1 !important; }
                .bayan-pop-chip.active { background: #059669 !important; border-color: #047857 !important; color: #ffffff !important; }
                .bayan-pop-chip.active:hover { background: #047857 !important; color: #ffffff !important; }
                #${searchInpId}:hover, #${searchInpId}:focus { background: #ffffff !important; color: #0f172a !important; opacity: 1 !important; border-color: #059669 !important; }
            </style>
            <div style="width: 100%; flex-shrink: 0; background: #ffffff; padding: 14px 16px 10px; border-bottom: 1.5px solid #e2e8f0; box-sizing: border-box;">
                <input type="text" id="${searchInpId}" autocomplete="off" placeholder="${placeholder}"
                    style="width: 100%; height: 38px; border: 1.5px solid #059669; border-radius: 8px; padding: 0 12px; font-weight: 800; font-size: 0.9rem; outline: none; box-sizing: border-box; background: #ffffff; color: #0f172a; opacity: 1;"
                    oninput="window.renderSearchInvoiceFilterChips('${type}', this.value)">
            </div>
            <div id="${chipsWrapId}" style="width: 100%; flex: 1; overflow-y: auto; padding: 12px 16px 16px; box-sizing: border-box; display: flex; flex-wrap: wrap; gap: 8px; align-content: flex-start;"></div>
        `;
    }

    const chipsWrap = document.getElementById(chipsWrapId);
    if (!chipsWrap) return;

    const items = isSize ? (window._searchInvoiceCachedSizes || []) : (window._searchInvoiceCachedColors || []);
    const cleanFilter = String(filterText || '').trim().toLowerCase();
    const filtered = cleanFilter ? items.filter(v => String(v).toLowerCase().includes(cleanFilter)) : items;

    if (filtered.length === 0) {
        chipsWrap.innerHTML = '<div style="width:100%; text-align:center; padding:8px; color:#64748b; font-size:0.85rem; font-weight:800;">لا توجد قيم مطابقة</div>';
        return;
    }

    const currentVal = (document.getElementById(inputId)?.value || '').trim();
    chipsWrap.innerHTML = filtered.map(val => {
        const safeVal = String(val).replace(/'/g, "\\'").replace(/"/g, '&quot;');
        const isActive = (currentVal === val);
        return `<div role="button" tabindex="0" class="bayan-pop-chip${isActive ? ' active' : ''}" onclick="window.selectSearchInvoiceFilterChip('${type}', '${safeVal}')">${val}</div>`;
    }).join('');
};

window.openSearchInvoiceFilterPopover = function (type) {
    if ((!window._searchInvoiceCachedSizes || !window._searchInvoiceCachedColors) && typeof populateSearchInvoiceDatalists === 'function') {
        populateSearchInvoiceDatalists();
    }
    const sizePop = document.getElementById('searchInvoiceSizesPopover');
    const colorPop = document.getElementById('searchInvoiceColorsPopover');
    if (sizePop) sizePop.classList.toggle('hidden', type !== 'size');
    if (colorPop) colorPop.classList.toggle('hidden', type !== 'color');
    const curInput = document.getElementById(type === 'size' ? 'searchInvoiceSize' : 'searchInvoiceColor');
    window.renderSearchInvoiceFilterChips(type, curInput ? curInput.value : '');
    setTimeout(() => {
        const qInp = document.getElementById(`searchPopoverQuickInput_${type}`);
        if (qInp) { qInp.value = curInput ? curInput.value : ''; qInp.focus(); }
    }, 30);
};

window.filterSearchInvoicePopover = function (type, text) {
    const pop = document.getElementById(type === 'size' ? 'searchInvoiceSizesPopover' : 'searchInvoiceColorsPopover');
    if (pop) pop.classList.remove('hidden');
    window.renderSearchInvoiceFilterChips(type, text);
};

window.closeSearchInvoicePopovers = function () {
    document.getElementById('searchInvoiceSizesPopover')?.classList.add('hidden');
    document.getElementById('searchInvoiceColorsPopover')?.classList.add('hidden');
};

window.selectSearchInvoiceFilterChip = function (type, val) {
    const input = document.getElementById(type === 'size' ? 'searchInvoiceSize' : 'searchInvoiceColor');
    if (input) input.value = val;
    window.closeSearchInvoicePopovers();
    if (typeof executeInvoiceSearch === 'function') executeInvoiceSearch();
};

if (!window._searchInvoicePopoverClickBound) {
    window._searchInvoicePopoverClickBound = true;
    document.addEventListener('click', function (e) {
        const t = e.target;
        if (!t) return;
        if (t.id === 'searchInvoiceSize' || t.id === 'searchInvoiceColor') return;
        if (t.closest && (t.closest('#searchInvoiceSizesPopover') || t.closest('#searchInvoiceColorsPopover'))) return;
        if (typeof window.closeSearchInvoicePopovers === 'function') window.closeSearchInvoicePopovers();
    });
}

function resetSearchInvoiceModal() {

    // تصفير كافة المدخلات
    if (document.getElementById('searchInvoiceRef')) document.getElementById('searchInvoiceRef').value = '';
    if (document.getElementById('searchInvoiceProduct')) document.getElementById('searchInvoiceProduct').value = '';
    if (document.getElementById('searchInvoiceSize')) document.getElementById('searchInvoiceSize').value = '';
    if (document.getElementById('searchInvoiceColor')) document.getElementById('searchInvoiceColor').value = '';
    if (document.getElementById('searchInvoiceAccount')) document.getElementById('searchInvoiceAccount').value = '';

    populateSearchInvoiceDatalists();

    document.getElementById('searchInvoiceTableBody').innerHTML = '<tr><td colspan="10" style="padding: 30px; color: #94a3b8; text-align: center;">ابدأ البحث برقم الفاتورة، أو رقم الموديل/الصنف، المقاس، اللون، أو اسم العميل...</td></tr>';

    // تعبئة قائمة الحسابات (Autocomplete)

    const list = document.getElementById('searchAccountsList');

    if (list) {

        list.innerHTML = '';

        accounts.forEach(acc => {

            // إضافة خيار بالاسم

            const opt = document.createElement('option');

            opt.value = acc.name;

            opt.innerText = acc.code ? `${acc.name} (${acc.code})` : acc.name;

            list.appendChild(opt);

            // إضافة خيار بالكود لتسهيل الإكمال التلقائي بالكود

            if (acc.code) {

                const optCode = document.createElement('option');

                optCode.value = acc.code;

                optCode.innerText = `${acc.name} (${acc.code})`;

                list.appendChild(optCode);

            }

        });

    }

    // تركيز تلقائي على البحث

    setTimeout(() => {

        const refInput = document.getElementById('searchInvoiceRef');

        if (refInput) refInput.focus();

    }, 300);

}

window.openSearchInvoiceModal = function (initialQuery = null) {

    const modal = document.getElementById('searchInvoiceModal');

    if (!modal) return;

    modal.classList.remove('hidden');

    const content = modal.querySelector('.modal-content');
    if (content) {
        content.style.position = '';
        content.style.top = '';
        content.style.left = '';
        const header = content.querySelector('div[style*="background"]');
        if (header) {
            header.style.cursor = 'default';
            header.onmousedown = null;
        }
    }

    resetSearchInvoiceModal();

    if (initialQuery && String(initialQuery).trim()) {
        const prodInp = document.getElementById('searchInvoiceProduct');
        if (prodInp) prodInp.value = String(initialQuery).trim();
        updateSearchInvoiceDates('all'); // البحث في كامل الأرشيف التاريخي تلقائياً عند تمرير موديل أو باركود
        executeInvoiceSearch();
    } else {
        updateSearchInvoiceDates('today'); // تفعيل "اليوم" تلقائياً عند الفتح
    }

};

let _invoiceSearchDebounceTimer = null;
function debouncedExecuteInvoiceSearch() {
    if (_invoiceSearchDebounceTimer) clearTimeout(_invoiceSearchDebounceTimer);
    _invoiceSearchDebounceTimer = setTimeout(() => {
        executeInvoiceSearch();
    }, 350);
}
window.debouncedExecuteInvoiceSearch = debouncedExecuteInvoiceSearch;

async function executeInvoiceSearch() {
    if (_invoiceSearchDebounceTimer) {
        clearTimeout(_invoiceSearchDebounceTimer);
        _invoiceSearchDebounceTimer = null;
    }

    const ref = (document.getElementById('searchInvoiceRef')?.value || '').trim();
    const product = (document.getElementById('searchInvoiceProduct')?.value || '').trim();
    const size = (document.getElementById('searchInvoiceSize')?.value || '').trim();
    const color = (document.getElementById('searchInvoiceColor')?.value || '').trim();
    const account = (document.getElementById('searchInvoiceAccount')?.value || '').trim();

    const dateFrom = document.getElementById('searchInvoiceDateFrom')?.value || '';
    const dateTo = document.getElementById('searchInvoiceDateTo')?.value || '';
    const periodVal = document.getElementById('searchInvoicePeriod')?.value || 'all';

    const currentTab = typeof openTabs !== 'undefined' ? openTabs.find(t => t.id === activeTabId) : null;
    const isSalesReturn = document.getElementById('sales-return-section') && !document.getElementById('sales-return-section').classList.contains('hidden');
    const targetType = isSalesReturn ? 'بيع' : 'شراء';

    // ⚡ دالة توحيد وتطبيع الحروف العربية (إلغاء فروق الهمزات والياء والألف اللينة والتاء المربوطة والتشكيل)
    const cleanAr = (typeof window.cleanAr === 'function') ? window.cleanAr : (str) => String(str || '').trim().toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/[ىي]/g, 'ي')
        .replace(/[\u064B-\u065F]/g, '')
        .replace(/\s+/g, ' ');

    const cleanAccQuery = cleanAr(account);
    const cleanProdQuery = cleanAr(product);
    const cleanSizeQuery = cleanAr(size);
    const cleanColorQuery = cleanAr(color);

    const hasItemFilter = Boolean(ref || product || size || color);

    // ⚡ عند البحث بموديل أو صنف أو مقاس أو لون أو رقم فاتورة، وكانت الفترة هي "اليوم" الافتراضية
    // نلغي قيد اليوم تلقائياً ونبحث في كامل الأرشيف التاريخي لتظهر فواتير الأمس والماضي فوراً دون إجبار الكاشير على تقليب الأيام
    let effectiveDateFrom = dateFrom;
    let effectiveDateTo = dateTo;
    if (hasItemFilter && periodVal === 'today') {
        effectiveDateFrom = '';
        effectiveDateTo = '';
    } else if (periodVal === 'all') {
        effectiveDateFrom = '';
        effectiveDateTo = '';
    }

    // ⚡ استدعاء الفواتير مباشرة من محرك SQLite C++ فائق السرعة بكامل الأرشيف التاريخي
    let sqliteLoaded = false;
    let sqliteMatchedRows = null;
    if (window.BayanSQLite && typeof window.BayanSQLite.searchReturnInvoices === 'function' && window.BayanSQLite.db) {
        try {
            const foundRows = window.BayanSQLite.searchReturnInvoices({
                ref,
                product: cleanAr(product),
                model: cleanAr(product),
                size: cleanAr(size),
                color: cleanAr(color),
                account: cleanAccQuery,
                dateFrom: effectiveDateFrom,
                dateTo: effectiveDateTo,
                isSalesReturn,
                limit: 300
            });
            if (foundRows && foundRows.length > 0) {
                sqliteMatchedRows = foundRows;
                const existingIds = new Set((window.transactions || []).map(t => t.id));
                const invoiceIds = [];
                foundRows.forEach(row => {
                    if (row && row.id && !existingIds.has(row.id)) {
                        window.transactions.push(row);
                        existingIds.add(row.id);
                    }
                    if (row && row.invoiceId) {
                        invoiceIds.push(row.invoiceId);
                    }
                });
                sqliteLoaded = true;

                // ⚡ جلب أي مرتجعات سابقة مرتبطة بهذه الفواتير بدقة من SQLite لضمان صحة رصيد المرتجع السابق
                if (window.BayanSQLite && invoiceIds.length > 0) {
                    try {
                        const placeholders = invoiceIds.map(() => '?').join(',');
                        let returnRows = [];
                        if (window.BayanSQLite.isNative && window.BayanSQLite.nativeDb) {
                            returnRows = window.BayanSQLite.nativeDb.prepare(`SELECT * FROM transactions WHERE originalInvoiceId IN (${placeholders}) AND type LIKE '%مرتجع%'`).all(...invoiceIds);
                        } else if (window.BayanSQLite.db) {
                            const retStmt = window.BayanSQLite.db.prepare(`SELECT * FROM transactions WHERE originalInvoiceId IN (${placeholders}) AND type LIKE '%مرتجع%'`);
                            retStmt.bind(invoiceIds);
                            while (retStmt.step()) {
                                returnRows.push(window.BayanSQLite._reconstructRow(retStmt.getAsObject()));
                            }
                            retStmt.free();
                        }
                        if (returnRows && returnRows.length > 0) {
                            returnRows.forEach(r => {
                                const rec = r.raw_json ? window.BayanSQLite._reconstructRow(r) : r;
                                if (rec && rec.id && !existingIds.has(rec.id)) {
                                    window.transactions.push(rec);
                                    existingIds.add(rec.id);
                                }
                            });
                        }
                    } catch (eRet) { }
                }
            }
        } catch (e) {
            console.warn("[sales_returns] SQLite search fallback:", e);
        }
    }

    // ⚡ استدعاء الفاتورة من SQLite عند البحث برقمها لضمان العثور عليها حتى لو مسجلة من سنوات (احتياطي)
    if (!sqliteLoaded && ref && typeof window.ensureInvoiceLoaded === 'function') {
        await window.ensureInvoiceLoaded(ref);
    }

    // ⚡ جلب فواتير العميل أو المورد من SQLite إذا تم إدخال اسم حساب وكان غير موجود بالكامل بالذاكرة (احتياطي)
    if (!sqliteLoaded && cleanAccQuery && typeof window.db !== 'undefined' && window.db.transactions) {
        try {
            const accMatches = await window.db.transactions
                .filter(t => {
                    const isType = isSalesReturn
                        ? (t.type && (t.type.includes('بيع') || t.type.includes('مبيعات')))
                        : (t.type && (t.type.includes('شراء') || t.type.includes('مشتريات')));
                    if (!isType || (t.type && t.type.includes('مرتجع'))) return false;
                    const p = cleanAr(t.partner || t.customer || t.supplier || '');
                    return p.includes(cleanAccQuery);
                })
                .limit(200)
                .toArray();
            if (accMatches && accMatches.length > 0) {
                const existingIds = new Set(transactions.map(t => t.id));
                accMatches.forEach(row => { if (row && row.id && !existingIds.has(row.id)) transactions.push(row); });
            }
        } catch (e) { }
    }

    // ⚡ استدعاء نطاق التاريخ المطلوب من SQLite عند الحاجة (احتياطي)
    if (!sqliteLoaded && !ref && !cleanAccQuery && periodVal !== 'all' && (effectiveDateFrom || effectiveDateTo) && typeof window.loadTransactionsForDateRange === 'function') {
        await window.loadTransactionsForDateRange(effectiveDateFrom, effectiveDateTo);
    }

    // إذا كان البحث عاماً بدون شروط ومصفوفة الذاكرة لا تحتوي إلا فواتير اليوم، نجلب أحدث 300 فاتورة من SQLite (احتياطي)
    if (!sqliteLoaded && !ref && !cleanAccQuery && periodVal === 'all' && typeof db !== 'undefined' && db && db.transactions) {
        try {
            const recentTx = await db.transactions.where('type').startsWith(targetType).reverse().limit(300).toArray();
            if (recentTx && recentTx.length > 0) {
                const existingIds = new Set(transactions.map(t => t.id));
                recentTx.forEach(row => { if (row && row.id && !existingIds.has(row.id)) transactions.push(row); });
            }
        } catch (e) { }
    }

    // العثور على أسماء الحسابات التي تطابق المدخل (اسم، كود، أو هاتف) بتطبيع دقيق
    const matchingAccountNames = cleanAccQuery ? (typeof accounts !== 'undefined' ? accounts : []).filter(acc => {
        const nClean = cleanAr(acc.name);
        const nameMatch = nClean && nClean.includes(cleanAccQuery);
        const codeMatch = acc.code && String(acc.code).toLowerCase().includes(cleanAccQuery);
        const phoneMatch = (acc.mobile && String(acc.mobile).includes(account)) || (acc.landline && String(acc.landline).includes(account));
        return nameMatch || codeMatch || phoneMatch;
    }).map(acc => cleanAr(acc.name)) : [];

    let results = (transactions || []).filter(t => {
        if (!t) return false;
        const tType = String(t.type || '');
        const isCorrectType = isSalesReturn
            ? ((tType.includes('بيع') || tType.includes('مبيعات')) && !tType.includes('مرتجع'))
            : ((tType.includes('شراء') || tType.includes('مشتريات')) && !tType.includes('مرتجع'));

        if (!isCorrectType) return false;

        const seqVal = (typeof getInvoiceTaxReceiptSeq === 'function') ? getInvoiceTaxReceiptSeq(t) : (t.taxInvoiceSeq || t.dailySeq);
        const itemCodes = (String(t.code || '') + ' ' + String(t.barcode || '') + ' ' + String(t.itemBarcode || '')).toLowerCase();
        const matchRef = !ref || (
            (t.invoiceId && String(t.invoiceId).includes(ref)) ||
            (seqVal && String(seqVal).includes(ref)) ||
            cleanAr(t.product || t.name || '').includes(cleanAr(ref)) ||
            itemCodes.includes(ref.toLowerCase())
        );

        // 👗 التحقق الدقيق من مطابقة رقم الموديل والصنف والمقاس واللون
        let matchItem = true;
        let matchedItemsList = [];
        const hasItemCriteria = Boolean(cleanProdQuery || cleanSizeQuery || cleanColorQuery);

        let txItems = t.items || (t.raw_json && typeof t.raw_json === 'object' && t.raw_json.items) || null;
        if (!txItems && typeof t.raw_json === 'string') {
            try {
                const parsed = JSON.parse(t.raw_json);
                if (parsed && Array.isArray(parsed.items)) txItems = parsed.items;
            } catch (e) { }
        }
        if (!txItems && window.BayanSQLite && typeof window.BayanSQLite.getInvoiceItems === 'function' && t.invoiceId) {
            txItems = window.BayanSQLite.getInvoiceItems(t.invoiceId, t.type || targetType);
        }

        if (Array.isArray(txItems) && txItems.length > 0) {
            if (hasItemCriteria) {
                matchedItemsList = txItems.filter(it => {
                    const itName = cleanAr(it.name || it.productName || it.product || '');
                    const itCode = cleanAr(it.code || '');
                    const itBarcode = cleanAr(it.barcode || it.itemBarcode || '');
                    const itSize = cleanAr(it.size || it.selectedSize || '');
                    const itColor = cleanAr(it.color || it.selectedColor || '');

                    let pMatch = !cleanProdQuery || (itName.includes(cleanProdQuery) || itCode.includes(cleanProdQuery) || itBarcode.includes(cleanProdQuery));
                    let sMatch = !cleanSizeQuery || itSize.includes(cleanSizeQuery);
                    let cMatch = !cleanColorQuery || itColor.includes(cleanColorQuery);
                    return pMatch && sMatch && cMatch;
                });
                matchItem = matchedItemsList.length > 0;
            } else {
                matchedItemsList = txItems;
            }
        } else if (t.product || t.productName || t.barcode) {
            const itName = cleanAr(t.product || t.productName || t.name || '');
            const itCode = cleanAr(t.code || '');
            const itBarcode = cleanAr(t.barcode || t.itemBarcode || '');
            const itSize = cleanAr(t.size || t.selectedSize || '');
            const itColor = cleanAr(t.color || t.selectedColor || '');

            let pMatch = !cleanProdQuery || (itName.includes(cleanProdQuery) || itCode.includes(cleanProdQuery) || itBarcode.includes(cleanProdQuery));
            let sMatch = !cleanSizeQuery || itSize.includes(cleanSizeQuery);
            let cMatch = !cleanColorQuery || itColor.includes(cleanColorQuery);
            matchItem = pMatch && sMatch && cMatch;
            if (matchItem) matchedItemsList = [t];
        } else if (hasItemCriteria) {
            matchItem = false;
        }

        if (matchedItemsList.length > 0) {
            t._matchedItems = matchedItemsList;
        }

        // البحث عن الحساب بالاسم أو الكود أو الهاتف بتطبيع كامل
        let matchAccount = true;
        if (cleanAccQuery) {
            const tPartnerClean = cleanAr(t.partner || t.customer || t.supplier || '');
            matchAccount = tPartnerClean.includes(cleanAccQuery) ||
                matchingAccountNames.some(mName => mName && tPartnerClean.includes(mName));
        }

        // فلترة التاريخ: إذا تم تحديد رقم فاتورة صريح أو صنف أو كانت الفترة "كل الفترات"، نتجاهل القيود ليجد الفاتورة فوراً
        let matchDate = true;
        if (effectiveDateFrom || effectiveDateTo) {
            const tDate = t.dateISO ? String(t.dateISO).slice(0, 10) : (t.date ? String(t.date).split(' ')[0] : '');
            matchDate = (!effectiveDateFrom || tDate >= effectiveDateFrom) && (!effectiveDateTo || tDate <= effectiveDateTo);
        }

        return matchRef && matchItem && matchAccount && matchDate;

    });

    // تجميع النتائج حسب رقم الفاتورة وحساب الصافي بعد المرتجعات (O(1) بدون استعلامات SQL متكررة داخل الحلقة)
    const returnedByOrigInvMap = new Map();
    if (Array.isArray(transactions)) {
        for (let i = 0; i < transactions.length; i++) {
            const rt = transactions[i];
            if (rt && rt.originalInvoiceId && rt.type && rt.type.includes('مرتجع')) {
                const key = String(rt.originalInvoiceId);
                returnedByOrigInvMap.set(key, (returnedByOrigInvMap.get(key) || 0) + (parseFloat(rt.total) || 0));
            }
        }
    }

    const grouped = {};

    results.forEach(t => {

        if (!grouped[t.invoiceId]) {

            const returnedVal = returnedByOrigInvMap.get(String(t.invoiceId)) || 0;

            // استخراج الوقت والتاريخ من dateISO إذا أمكن
            let timeStr = '-';
            let dateStr = t.date;

            try {
                if (t.dateISO) {
                    const d = new Date(t.dateISO);
                    timeStr = d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true });
                }
            } catch (e) { }

            grouped[t.invoiceId] = {
                id: t.invoiceId,
                date: dateStr,
                time: timeStr,
                partner: t.partner || '-',
                originalTotal: 0,
                returnedTotal: returnedVal,
                is_returned: t.is_returned || (returnedVal > 0),
                warehouse: t.warehouse || 'المخزن الرئيسي',
                user: t.user || 'أدمن',
                taxInvoiceSeq: (typeof getInvoiceTaxReceiptSeq === 'function' ? getInvoiceTaxReceiptSeq(t) : (t.taxInvoiceSeq || t.dailySeq || null)),
                type: t.type || targetType,
                matchedItems: t._matchedItems ? [...t._matchedItems] : (t.items ? [...t.items] : [])
            };

        } else if (t._matchedItems && t._matchedItems.length > 0) {
            if (!grouped[t.invoiceId].matchedItems) grouped[t.invoiceId].matchedItems = [];
            t._matchedItems.forEach(mit => {
                const mitKey = `${mit.name || mit.productName || ''}_${mit.size || ''}_${mit.color || ''}`;
                if (!grouped[t.invoiceId].matchedItems.some(x => `${x.name || x.productName || ''}_${x.size || ''}_${x.color || ''}` === mitKey)) {
                    grouped[t.invoiceId].matchedItems.push(mit);
                }
            });
        }

        grouped[t.invoiceId].originalTotal += parseFloat(t.total) || 0;
        if (t.isInvoiceHead && parseFloat(t.invoiceGrandTotal) > 0) {
            grouped[t.invoiceId].explicitGrandTotal = parseFloat(t.invoiceGrandTotal);
        }

    });

    const tbody = document.getElementById('searchInvoiceTableBody');
    tbody.innerHTML = '';

    const orderedInvoices = Object.values(grouped).reverse();
    if (ref) {
        const cleanRef = String(ref).trim().toLowerCase();
        const getRefRank = (inv) => {
            const idStr = String(inv.id || '').trim().toLowerCase();
            if (idStr === cleanRef) return 0;
            if (idStr.startsWith(cleanRef)) return 1;
            return 2;
        };
        orderedInvoices.sort((a, b) => getRefRank(a) - getRefRank(b));
    }

    orderedInvoices.forEach((inv, idx) => {

        const effectiveOrigTotal = (inv.explicitGrandTotal > 0) ? inv.explicitGrandTotal : inv.originalTotal;
        const netTotal = effectiveOrigTotal - inv.returnedTotal;
        const isFullyReturned = netTotal <= 0.01 && inv.returnedTotal > 0;

        const tr = document.createElement('tr');
        tr.style.cursor = 'pointer';

        if (isFullyReturned) {
            tr.style.opacity = '0.6';
            tr.style.background = '#f1f5f9';
        }

        tr.onclick = function () {
            if (isFullyReturned) {
                if (typeof showToast === 'function') {
                    showToast("⚠️ الفاتورة مسترجعة بالكامل ولا يوجد متبقي!", "error");
                } else {
                    alert("⚠️ الفاتورة مسترجعة بالكامل ولا يوجد متبقي!");
                }
                return;
            }

            document.querySelectorAll('.invoice-radio-select').forEach(r => r.checked = false);
            document.querySelectorAll('#searchInvoiceTableBody tr').forEach(r => r.style.background = '');

            const radio = tr.querySelector('.invoice-radio-select');
            if (radio) {
                radio.checked = true;
                tr.style.background = '#d1e7dd';
            }
        };

        tr.ondblclick = function () {
            if (isFullyReturned) return;
            openSelectReturnItemsModal(inv.id);
        };

        const esc = (typeof escapeHtml === 'function') ? escapeHtml : (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

        tr.innerHTML = `
            <td style="border: 1px solid #ddd; padding: 5px;">
                <input type="radio" name="selectedReturnInvoice" value="${esc(inv.id)}" class="invoice-radio-select" style="cursor: pointer; transform: scale(1.3); ${isFullyReturned ? 'opacity: 0.4;' : ''}">
            </td>
            <td style="border: 1px solid #ddd; padding: 5px;">${esc(inv.date)}</td>
            <td style="border: 1px solid #ddd; padding: 5px;">${esc(inv.time)}</td>
            <td style="border: 1px solid #ddd; padding: 6px 8px; font-weight: bold; text-align: right; min-width: 140px;">
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px;">
                    <span style="font-size: 0.95rem; color: #0f172a;">#${esc(inv.id)}</span>
                    ${isFullyReturned ? '<span style="color:#ef4444; font-size:0.7rem; font-weight:800; background:#fee2e2; padding:1px 6px; border-radius:4px;">(مسترجعة)</span>' : ''}
                </div>
                ${(function () {
                let mItems = inv.matchedItems || [];
                if ((!mItems || mItems.length === 0) && window.BayanSQLite && typeof window.BayanSQLite.getInvoiceItems === 'function') {
                    try { mItems = window.BayanSQLite.getInvoiceItems(inv.id, inv.type || targetType); } catch (e) { }
                }
                if (!mItems || mItems.length === 0) return '';
                return `
                        <div style="margin-top: 5px; display: flex; flex-direction: column; gap: 3px;">
                            ${mItems.slice(0, 3).map(it => {
                    const iName = it.name || it.productName || it.product || 'صنف';
                    const iSize = (it.size || it.selectedSize || '').trim();
                    const iColor = (it.color || it.selectedColor || '').trim();
                    const iCode = (it.code || '').trim();
                    const iPrice = parseFloat(it.price) || 0;
                    return `
                                    <div style="font-size: 0.74rem; font-weight: 700; color: #0369a1; background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 5px; padding: 2px 6px; display: flex; align-items: center; gap: 4px; flex-wrap: wrap;">
                                        <span style="color: #0284c7;">🏷️ ${esc(iName)}</span>
                                        ${iCode ? `<span style="color: #64748b; font-size: 0.7rem;">[كود: ${esc(iCode)}]</span>` : ''}
                                        ${iSize ? `<span style="background: #e0e7ff; color: #4338ca; padding: 1px 4px; border-radius: 3px; font-size: 0.7rem;">📏 ${esc(iSize)}</span>` : ''}
                                        ${iColor ? `<span style="background: #fef3c7; color: #b45309; padding: 1px 4px; border-radius: 3px; font-size: 0.7rem;">🎨 ${esc(iColor)}</span>` : ''}
                                        <span style="color: #059669; font-weight: 800; margin-right: auto;">${iPrice.toFixed(2)} ج.م</span>
                                    </div>
                                `;
                }).join('')}
                            ${mItems.length > 3 ? `<span style="font-size: 0.7rem; color: #64748b;">+ ${mItems.length - 3} أصناف أخرى...</span>` : ''}
                        </div>
                    `;
            })()}
            </td>
            <td style="border: 1px solid #ddd; padding: 5px; text-align: center;">
                ${typeof getInvoiceReceiptBadgeHtml === 'function' ? getInvoiceReceiptBadgeHtml(inv) : (inv.taxInvoiceSeq ? `<span style="background:#dcfce7; color:#15803d; border:1px solid #86efac; border-radius:6px; padding:2px 8px; font-size:0.82rem; font-weight:900;" title="رقم الإيصال اليومي">#${esc(inv.taxInvoiceSeq)}</span>` : '<span style="color:#94a3b8; font-size:0.85rem;">-</span>')}
            </td>
            <td style="border: 1px solid #ddd; padding: 5px;">${esc(inv.partner)}</td>
            <td style="border: 1px solid #ddd; padding: 5px; direction: ltr;">${netTotal.toFixed(2)}</td>
            <td style="border: 1px solid #ddd; padding: 5px;">${esc(inv.warehouse)}</td>
            <td style="border: 1px solid #ddd; padding: 5px; color: #1e8449;">${esc(inv.user)}</td>
            <td style="border: 1px solid #ddd; padding: 4px; text-align: center;">
                <button type="button" class="btn-invoice-preview-fast" 
                    data-inv-id="${esc(inv.id)}"
                    data-inv-type="${esc(inv.type || targetType)}"
                    onclick="event.stopPropagation(); if(typeof viewInvoiceItems==='function') viewInvoiceItems(this.getAttribute('data-inv-id'), this.getAttribute('data-inv-type'));" 
                    title="عرض تفاصيل وأصناف الفاتورة" 
                    style="background: linear-gradient(135deg, #0284c7, #0369a1); border: none; color: white; width: 34px; height: 30px; border-radius: 8px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; font-size: 1.05rem; box-shadow: 0 2px 6px rgba(2,132,199,0.3); transition: transform 0.15s, box-shadow 0.15s;" 
                    onmouseover="this.style.transform='scale(1.1)';" 
                    onmouseout="this.style.transform='scale(1)';">
                    👁️
                </button>
            </td>
        `;

        tbody.appendChild(tr);

    });

    if (Object.keys(grouped).length === 0) {

        tbody.innerHTML = '<tr><td colspan="10" style="padding: 30px; color: #94a3b8; text-align: center;">لا توجد فواتير تطابق البحث</td></tr>';

    }

}

// فتح مودال تحديد الأصناف للفاتورة المحددة من قائمة البحث

function openSelectReturnItemsForSelected() {

    const checked = document.querySelector('input[name="selectedReturnInvoice"]:checked');

    if (!checked) {

        alert('الرجاء اختيار فاتورة أولاً!');

        return;

    }

    openSelectReturnItemsModal(checked.value);

}



let currentReturnInvoiceItems = [];

async function openSelectReturnItemsModal(invoiceId) {

    const currentTab = typeof openTabs !== 'undefined' ? openTabs.find(t => t.id === activeTabId) : null;

    const isSalesReturn = document.getElementById('sales-return-section') && !document.getElementById('sales-return-section').classList.contains('hidden');

    const targetType = isSalesReturn ? 'بيع' : 'شراء';

    // ⚡ جلب أصناف الفاتورة الأصلية مباشرة من SQLite في 1 ميلي ثانية
    if (window.BayanSQLite && typeof window.BayanSQLite.getInvoiceItems === 'function') {
        currentReturnInvoiceItems = window.BayanSQLite.getInvoiceItems(invoiceId, targetType).filter(t => t && t.type && t.type.includes(targetType) && !t.type.includes('مرتجع'));
    }
    if (!currentReturnInvoiceItems || currentReturnInvoiceItems.length === 0) {
        currentReturnInvoiceItems = transactions.filter(t => t.invoiceId == invoiceId && t.type.includes(targetType) && !t.type.includes('مرتجع'));
    }
    if (currentReturnInvoiceItems.length === 0 && typeof window.ensureInvoiceLoaded === 'function') {
        await window.ensureInvoiceLoaded(invoiceId);
        currentReturnInvoiceItems = (window.transactions || []).filter(t => t.invoiceId == invoiceId && t.type.includes(targetType) && !t.type.includes('مرتجع'));
    }

    if (currentReturnInvoiceItems.length === 0) {
        alert("تعذر العثور على أصناف لهذه الفاتورة!");
        return;
    }

    // حساب إجماليات الفاتورة بالكامل لربطها بما تم إرجاعه
    const origTotal = currentReturnInvoiceItems.reduce((sum, t) => sum + (parseFloat(t.total) || 0), 0);

    let totalReturnedVal = 0;
    if (window.BayanSQLite && typeof window.BayanSQLite.getTotalReturnedAmount === 'function') {
        totalReturnedVal = window.BayanSQLite.getTotalReturnedAmount(invoiceId);
    } else {
        totalReturnedVal = transactions
            .filter(t => t.originalInvoiceId == invoiceId && t.type && t.type.includes('مرتجع'))
            .reduce((sum, t) => sum + (parseFloat(t.total) || 0), 0);
    }

    const remainingTotalVal = origTotal - totalReturnedVal;

    // تحديث واجهة العرض (المعلومات العلوية)

    document.getElementById('returnItemsInvoiceInfo').style.display = 'grid';

    const targetRetSeq = (currentReturnInvoiceItems[0].taxInvoiceSeq || currentReturnInvoiceItems[0].dailySeq);
    document.getElementById('returnItemsInvNo').innerHTML = '#' + invoiceId + (targetRetSeq ? ` <span style="background:#dcfce7; color:#15803d; border:1px solid #86efac; border-radius:6px; padding:2px 7px; font-size:0.8rem; font-weight:900;" title="رقم الإيصال اليومي">(إيصال #${targetRetSeq})</span>` : '');

    document.getElementById('returnItemsAccount').innerText = currentReturnInvoiceItems[0].partner;

    document.getElementById('returnItemsDate').innerText = currentReturnInvoiceItems[0].date;

    document.getElementById('returnItemsOrigTotal').innerText = origTotal.toFixed(2);

    document.getElementById('returnItemsPrevRet').innerText = totalReturnedVal.toFixed(2);

    document.getElementById('returnItemsRemainingTotal').innerText = remainingTotalVal.toFixed(2);

    if (document.getElementById('returnItemsCountFooter')) {
        document.getElementById('returnItemsCountFooter').innerText = currentReturnInvoiceItems.length;
    }
    if (document.getElementById('returnItemsCount')) {
        document.getElementById('returnItemsCount').innerText = currentReturnInvoiceItems.length;
    }

    // تصفير خانة البحث عند فتح المودال

    const searchInput = document.getElementById('returnItemsSearch');

    if (searchInput) searchInput.value = '';

    // إغلاق مودال البحث وفتح مودال الاختيار

    document.getElementById('searchInvoiceModal').classList.add('hidden');

    document.getElementById('selectReturnItemsModal').classList.remove('hidden');

    const tbody = document.getElementById('selectReturnItemsTableBody');

    if (!tbody) return;

    tbody.innerHTML = '';

    // حساب الكميات المرجعة مسبقاً لكل صنف ورسم الجدول

    currentReturnInvoiceItems.forEach((item, idx) => {

        const itemSize = (item.selectedSize || item.size || '').trim();
        const itemColor = (item.selectedColor || item.color || '').trim();
        const prodName = (item.name || item.product || item.productName || '').trim();

        let returnedQty = 0;
        if (window.BayanSQLite && typeof window.BayanSQLite.getReturnedQtyForProduct === 'function') {
            returnedQty = window.BayanSQLite.getReturnedQtyForProduct(invoiceId, prodName, itemSize, itemColor);
        } else {
            returnedQty = transactions
                .filter(t => t.originalInvoiceId == invoiceId && t.type.includes('مرتجع') &&
                    ((t.product && t.product === prodName) || (t.productName && t.productName === prodName) || (t.name && t.name === prodName)) &&
                    (!itemSize || (t.size || t.selectedSize || '').trim() === itemSize) &&
                    (!itemColor || (t.color || t.selectedColor || '').trim() === itemColor)
                )
                .reduce((sum, t) => sum + (parseFloat(t.qty) || 0), 0);
        }

        const availableQty = parseFloat(item.qty) - returnedQty;

        const escModal = (typeof escapeHtml === 'function') ? escapeHtml : (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
        const varInfo = [itemSize, itemColor].filter(Boolean).join(' - ');
        const varBadge = varInfo
            ? `<span style="display:inline-block; background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; border-radius: 6px; padding: 2px 8px; font-size: 0.78rem; font-weight: 900; margin-right: 8px;">🏷️ ${escModal(varInfo)}</span>`
            : '';

        const tr = document.createElement('tr');

        tr.innerHTML = `

                    <td style="text-align: center;">

                        <input type="checkbox" class="return-item-check" data-index="${idx}" onchange="calculateReturnModalTotal()" ${availableQty <= 0 ? 'disabled' : 'checked'} style="width: 18px; height: 18px; cursor: pointer;">

                    </td>

                    <td style="text-align: center; color: #64748b;">${idx + 1}</td>

                    <td style="font-weight: 800; color: #1e293b; text-align: right; padding-right: 15px;">${escModal(prodName || 'صنف غير محدد')} ${varBadge}</td>

                    <td style="text-align: center;">${escModal(item.unit || 'عدد')}</td>

                    <td style="text-align: center; font-weight: bold; color: #94a3b8;">${item.qty}</td>

                    <td style="text-align: center; color: #ef4444; font-weight: bold;">${returnedQty}</td>

                    <td style="text-align: center; color: var(--main-green); font-weight: 900; font-size: 1.1rem; background: rgba(16, 185, 129, 0.05);">${availableQty}</td>

                    <td>

                        <input type="number" class="return-item-qty" data-index="${idx}" value="${availableQty}" min="0" max="${availableQty}" 

                               oninput="calculateReturnModalTotal()" 

                               style="width: 75px; text-align: center; padding: 6px; border: 2px solid #fbbf24; border-radius: 8px; font-weight: 900; color: #b45309;"

                               ${availableQty <= 0 ? 'disabled' : ''}>

                    </td>

                    <td style="text-align: center;">
                        ${(function () {
                const oP = parseFloat(item.price) || 0;
                const oT = parseFloat(item.total) || 0;
                const oQ = parseFloat(item.qty) || 1;
                let netU = oP;
                if (oQ > 0 && oT > 0) {
                    const calculated = oT / oQ;
                    // إذا كان السعر المحسوب أكبر من سعر الصنف الأصلي (ابتلع إجمالي الفاتورة)، نعتمد السعر الأصلي oP فوراً
                    if (oP > 0 && calculated > (oP * 1.05)) {
                        netU = oP;
                    } else {
                        netU = calculated;
                    }
                }
                netU = parseFloat(netU.toFixed(2));
                const dispP = netU;
                const hasD = (oP - dispP) > 0.01;
                return hasD
                    ? `<div style="font-weight:900; color:var(--main-blue); font-size:0.95rem;">${dispP.toFixed(2)}</div><div style="font-size:0.72rem; color:#dc2626; font-weight:bold;">(صافي بعد الخصم)</div>`
                    : `<div style="font-weight:900; color:var(--main-blue); font-size:0.95rem;">${dispP.toFixed(2)}</div>`;
            })()}
                    </td>

                `;

        tbody.appendChild(tr);

    });

    calculateReturnModalTotal();

}

function toggleAllReturnItems(el) {

    const checks = document.querySelectorAll('.return-item-check:not(:disabled)');

    checks.forEach(c => c.checked = el.checked);

    calculateReturnModalTotal();

}

function calculateReturnModalTotal() {

    let total = 0;

    const rows = document.querySelectorAll('#selectReturnItemsTableBody tr');

    rows.forEach((row, idx) => {

        const check = row.querySelector('.return-item-check');

        const qtyInput = row.querySelector('.return-item-qty');

        if (check && check.checked && qtyInput) {

            let qty = parseFloat(qtyInput.value) || 0;

            const max = parseFloat(qtyInput.getAttribute('max')) || 0;

            if (qty > max) {

                qty = max;

                qtyInput.value = max;

            }

            if (currentReturnInvoiceItems[idx]) {

                const itm = currentReturnInvoiceItems[idx];
                const oP = parseFloat(itm.price) || 0;
                const oT = parseFloat(itm.total) || 0;
                const oQ = parseFloat(itm.qty) || 1;
                let netPrice = oP;
                if (oQ > 0 && oT > 0) {
                    const calculated = oT / oQ;
                    if (oP > 0 && calculated > (oP * 1.05)) {
                        netPrice = oP;
                    } else {
                        netPrice = calculated;
                    }
                }
                total += qty * netPrice;

            }

        }

    });

    const totalEl = document.getElementById('totalReturnAmount');

    if (totalEl) totalEl.innerText = total.toFixed(2);

}

function filterReturnItems(query) {

    const q = query.toLowerCase().trim();

    const rows = document.querySelectorAll('#selectReturnItemsTableBody tr');

    let visibleCount = 0;

    rows.forEach(row => {

        const productName = row.cells[2]?.innerText.toLowerCase() || '';

        if (productName.includes(q)) {

            row.style.display = '';

            visibleCount++;

        } else {

            row.style.display = 'none';

        }

    });

    // تحديث العداد بالنتائج الظاهرة

    const countEl = document.getElementById('returnItemsCountFooter') || document.getElementById('returnItemsCount');

    if (countEl) countEl.innerText = visibleCount + ' من ' + currentReturnInvoiceItems.length;

}

async function confirmReturnItemsSelection() {

    const selectedItems = [];

    const rows = document.querySelectorAll('#selectReturnItemsTableBody tr');

    rows.forEach((row, idx) => {

        const check = row.querySelector('.return-item-check');

        const qtyInput = row.querySelector('.return-item-qty');

        if (check && check.checked && qtyInput) {

            let qty = parseFloat(qtyInput.value) || 0;

            const originalItem = currentReturnInvoiceItems[idx];

            const itemSize = (originalItem.selectedSize || originalItem.size || '').trim();
            const itemColor = (originalItem.selectedColor || originalItem.color || '').trim();
            const prodName = (originalItem.name || originalItem.product || originalItem.productName || '').trim();
            const prodBarcode = (originalItem.code || originalItem.barcode || '').trim();

            // حساب الكمية المتاحة فعلياً (الأصلية - المرتجع سابقاً) مع مطابقة المقاس واللون
            let returnedQty = 0;
            if (window.BayanSQLite && typeof window.BayanSQLite.getReturnedQtyForProduct === 'function') {
                returnedQty = window.BayanSQLite.getReturnedQtyForProduct(originalItem.invoiceId, prodName, itemSize, itemColor);
            } else {
                returnedQty = transactions
                    .filter(t => t.originalInvoiceId == originalItem.invoiceId && t.type.includes('مرتجع') &&
                        ((t.product && t.product === prodName) || (t.productName && t.productName === prodName) || (t.name && t.name === prodName)) &&
                        (!itemSize || (t.size || t.selectedSize || '').trim() === itemSize) &&
                        (!itemColor || (t.color || t.selectedColor || '').trim() === itemColor)
                    )
                    .reduce((sum, t) => sum + (parseFloat(t.qty) || 0), 0);
            }

            const availableQty = parseFloat(originalItem.qty) - returnedQty;

            if (qty > availableQty) {

                alert(`⚠️ الصنف "${prodName || 'المحدد'}" الكمية المتاحة منه للإرجاع هي (${availableQty}) فقط!`);

                qty = availableQty;

                qtyInput.value = availableQty;

            }

            if (qty > 0) {

                const p = productsDB.find(x =>
                    (prodName && x.name === prodName) ||
                    (originalItem.productId && String(x.id) === String(originalItem.productId)) ||
                    (originalItem.id && String(x.id) === String(originalItem.id)) ||
                    (prodBarcode && (x.code === prodBarcode || x.barcode === prodBarcode))
                );
                let selectedUnitObj = null;
                let unitFactor = parseFloat(originalItem.unitFactor) || 1;

                if (p && p.units) {
                    const foundUnit = p.units.find(u => u.unitName === originalItem.unit);
                    if (foundUnit) {
                        selectedUnitObj = foundUnit;
                        unitFactor = parseFloat(foundUnit.factor) || unitFactor;
                    }
                }

                const finalName = prodName || (p ? p.name : '') || 'صنف غير محدد';
                const finalId = p ? p.id : (originalItem.productId || originalItem.id || '');
                const finalCode = prodBarcode || (p ? (p.code || p.barcode) : '---');

                selectedItems.push({

                    id: finalId,

                    name: finalName,
                    product: finalName,
                    productName: finalName,

                    price: (function () {
                        const oPrice = parseFloat(originalItem.price) || 0;
                        const oTotal = parseFloat(originalItem.total) || 0;
                        const oQty = parseFloat(originalItem.qty) || 1;
                        let netU = oPrice;
                        if (oQty > 0 && oTotal > 0) {
                            const calculated = oTotal / oQty;
                            // إذا كان السعر المحسوب أكبر من سعر الصنف الأصلي (ابتلع إجمالي الفاتورة)، نعتمد السعر الأصلي oPrice فوراً
                            if (oPrice > 0 && calculated > (oPrice * 1.05)) {
                                netU = oPrice;
                            } else {
                                netU = calculated;
                            }
                        }
                        return parseFloat(netU.toFixed(2));
                    })(),

                    qty: qty,

                    maxQty: availableQty, // حفظ المتاح كحد أقصى وليس إجمالي الفاتورة

                    unit: originalItem.unit || (p ? p.unit : 'قطعة'),

                    selectedUnit: selectedUnitObj,

                    unitFactor: unitFactor,

                    size: itemSize,

                    selectedSize: itemSize,

                    color: itemColor,

                    selectedColor: itemColor,

                    selectedVariant: originalItem.selectedVariant || null,

                    code: finalCode,
                    barcode: finalCode,

                    warehouse: (originalItem.warehouse || (currentReturnInvoiceItems && currentReturnInvoiceItems[0] ? currentReturnInvoiceItems[0].warehouse : '') || '').trim(), // حفظ مخزن الفاتورة الأصلية المستدعاة
                    invoiceId: originalItem.invoiceId // حفظ رقم الفاتورة الأصلية في الصنف

                });

            }

        }

    });

    if (selectedItems.length === 0) {

        alert("يرجى اختيار صنف واحد على الأقل للإرجاع!");

        return;

    }

    const currentTab = typeof openTabs !== 'undefined' ? openTabs.find(t => t.id === activeTabId) : null;

    const isSalesReturn = document.getElementById('sales-return-section') && !document.getElementById('sales-return-section').classList.contains('hidden');

    const firstItem = currentReturnInvoiceItems[0];

    if (isSalesReturn) {

        returnCart = selectedItems;

        const partnerEl = document.getElementById('salesReturnPartnerDisplay');

        const partnerBadge = document.getElementById('salesReturnPartnerBadge');

        const invEl = document.getElementById('salesReturnInvoiceDisplay');

        const badgeID = document.getElementById('salesReturnBadgeID');

        const pName = firstItem.partner || 'عميل عام';

        const invNo = firstItem.invoiceId || '---';

        const safePName = (typeof escapeHtml === 'function') ? escapeHtml(pName) : (window.escapeHtml ? window.escapeHtml(pName) : pName);

        if (partnerEl) partnerEl.innerText = pName;

        if (partnerBadge) partnerBadge.innerHTML = '👤 عميل: ' + safePName;

        const accInput = document.getElementById('salesReturnAccountInput');

        if (accInput) accInput.value = pName;

        if (invEl) invEl.innerText = invNo;

        if (badgeID) badgeID.innerText = invNo;

        if (typeof renderReturnCart === 'function') renderReturnCart();

    } else {

        purReturnCart = selectedItems;

        const partnerEl = document.getElementById('purReturnPartnerDisplay');

        const partnerBadge = document.getElementById('purReturnPartnerBadge');

        const invEl = document.getElementById('purReturnInvoiceDisplay');

        const badgeID = document.getElementById('purReturnBadgeID');

        const pName = firstItem.partner || 'مورد عام';

        const invNo = firstItem.invoiceId || '---';

        const safePName = (typeof escapeHtml === 'function') ? escapeHtml(pName) : (window.escapeHtml ? window.escapeHtml(pName) : pName);

        if (partnerEl) partnerEl.innerText = pName;

        if (partnerBadge) partnerBadge.innerHTML = '👤 مورد: ' + safePName;

        const accInput = document.getElementById('purReturnAccountInput');

        if (accInput) accInput.value = pName;

        if (invEl) invEl.innerText = invNo;

        if (badgeID) badgeID.innerText = invNo;

        if (typeof renderPurReturnCart === 'function') renderPurReturnCart();

    }

    document.getElementById('selectReturnItemsModal').classList.add('hidden');

    showToast("✅ تم استيراد الأصناف المحددة للمرتجع بنجاح");

    // تحديث بطاقة الفاتورة والحساب

    const retType2 = isSalesReturn ? 'sales' : 'purchase';

    const invNo2 = firstItem ? firstItem.invoiceId : null;

    const pName2 = firstItem ? (firstItem.partner || (isSalesReturn ? 'عميل عام' : 'مورد عام')) : '';

    updateReturnInvoiceCard(invNo2, retType2);

    updateReturnAccountBalance(pName2, retType2);

}

// --- تحويل وظائف البحث لوظائف مؤجلة (Debounced) لتحسين سرعة البرنامج ---

if (typeof debounce === 'function' && !window.debouncedHandleSearch) {
    const originalHandleSearch = handleSearch;
    handleSearch = debounce(function (query) {
        originalHandleSearch(query);
    }, 240);

    const originalHandlePurchaseSearch = handlePurchaseSearch;

    handlePurchaseSearch = debounce(function (query) {

        originalHandlePurchaseSearch(query);

    }, 300);

    const originalHandleCustomerSearch = handleCustomerSearch;

    handleCustomerSearch = debounce(function (query) {

        originalHandleCustomerSearch(query);

    }, 300);

    const originalHandleSupplierSearch = handleSupplierSearch;

    handleSupplierSearch = debounce(function (query) {

        originalHandleSupplierSearch(query);

    }, 300);

}

// ================= بطاقة رصيد الحساب وتفاصيل الفاتورة في المرتجعات =================

function updateReturnAccountBalance(accountName, type) {

    const isSales = type === 'sales';

    const cardId = isSales ? 'srReturnAccountCard' : 'prReturnAccountCard';

    const balanceId = isSales ? 'srAccBalance' : 'prAccBalance';

    const card = document.getElementById(cardId);

    // 1. التحقق من وجود اسم

    if (!accountName || !accountName.trim() || accountName === '---') {

        if (card) card.style.display = 'none';

        return;

    }

    let name = accountName.trim();

    // 2. التحقق مما إذا كان العميل/المورد مسجلاً في الحسابات (بالاسم، الكود، أو الهاتف)

    let acc = accounts.find(a => a.name === name || (a.code && a.code.toString() === name) || (a.mobile && a.mobile.toString() === name) || (a.landline && a.landline.toString() === name));

    if (!acc) {

        // عميل نقدي -> لا يوجد له كشف حساب ولا مديونية معلقة

        if (card) card.style.display = 'none';

        return;

    }

    // إذا تم العثور على الحساب عن طريق الكود أو الهاتف، نقوم بتحديث قيمة الحقل بالاسم الأصلي للوضوح

    if (acc.name !== name) {

        name = acc.name;

        const inputId = isSales ? 'salesReturnAccountInput' : 'purReturnAccountInput';

        const inputEl = document.getElementById(inputId);

        if (inputEl) inputEl.value = name;

    }

    if (!acc) {

        // عميل نقدي -> لا يوجد له كشف حساب ولا مديونية معلقة

        if (card) card.style.display = 'none';

        return;

    }

    // 3. للعميل المسجل، يتم جلب الرصيد الدقيق باستخدام الدالة المحاسبية المركزية

    const balance = typeof getAccountBalance === 'function' ? getAccountBalance(name) : 0;

    if (card) {

        const balEl = document.getElementById(balanceId);

        balEl.innerText = Math.abs(balance).toFixed(2);

        balEl.dataset.rawBalance = balance; // حفظ الإشارة لاستخدامها لاحقاً في حساب الرصيد المتوقع

        if (balance > 0) {

            balEl.style.color = isSales ? '#dc2626' : '#be123c'; // مدين (عليه)

            balEl.innerText += ' (عليه)';

        } else if (balance < 0) {

            balEl.style.color = '#16a34a'; // دائن (له)

            balEl.innerText += ' (له)';

        } else {

            balEl.style.color = '#64748b';

            balEl.innerText += ' (خالص)';

        }

        card.style.display = 'block';

    }

    if (typeof updateProjectedAccountBalance === 'function') {

        updateProjectedAccountBalance(type);

    }

}

function updateReturnInvoiceCard(invoiceId, type) {
    const isSales = type === 'sales';
    const cardId = isSales ? 'srReturnInvoiceCard' : 'prReturnInvoiceCard';
    const totalId = isSales ? 'srInvTotal' : 'prInvTotal';
    const returnedId = isSales ? 'srInvReturned' : 'prInvReturned';
    const remainingId = isSales ? 'srInvRemaining' : 'prInvRemaining';
    const badgeId = isSales ? 'srInvIdBadge' : 'prInvIdBadge';
    const methodId = isSales ? 'srInvMethod' : 'prInvMethod';
    const noticeId = isSales ? 'srMethodMatchNotice' : 'prMethodMatchNotice';

    const card = document.getElementById(cardId);
    if (!invoiceId || invoiceId === '---' || !card) {
        if (card) card.style.display = 'none';
        return;
    }

    const invoiceType = isSales ? 'بيع' : 'شراء';
    const origItems = (window.transactions || []).filter(t =>
        String(t.invoiceId) === String(invoiceId) && t.type && t.type.includes(invoiceType) && !t.type.includes('مرتجع')
    );

    const origTotal = origItems.reduce((sum, t) => sum + (parseFloat(t.total) || 0), 0);
    const returnedVal = (window.transactions || [])
        .filter(t => String(t.originalInvoiceId) === String(invoiceId) && t.type && t.type.includes('مرتجع'))
        .reduce((sum, t) => sum + Math.abs(parseFloat(t.total) || 0), 0);

    const remaining = origTotal - returnedVal;

    const totalEl = document.getElementById(totalId);
    if (totalEl) totalEl.innerText = origTotal.toFixed(2);

    const returnedEl = document.getElementById(returnedId);
    if (returnedEl) returnedEl.innerText = returnedVal.toFixed(2);

    const remEl = document.getElementById(remainingId);
    if (remEl) {
        remEl.innerText = remaining.toFixed(2);
        remEl.style.color = remaining <= 0 ? '#dc2626' : '#16a34a';
    }

    const badgeEl = document.getElementById(badgeId);
    if (badgeEl) badgeEl.innerText = '#' + invoiceId;

    // 🌟 جلب طريقة الدفع في الفاتورة الأصلية المستدعاة
    const firstOrig = origItems.find(t => t.isInvoiceHead) || origItems[0];
    const rawMethod = (firstOrig ? (firstOrig.method || '') : '').trim();

    const isVodafone = (m) => {
        if (!m) return false;
        const s = String(m).toLowerCase().replace(/[أإآ]/g, 'ا');
        return s.includes('فودافون') || (s.includes('كاش') && !s.includes('نقدي')) || s.includes('محفظ') || s.includes('اورانج') || s.includes('اتصالات') || s.includes('we pay');
    };
    const isVisa = (m) => {
        if (!m) return false;
        const s = String(m).toLowerCase();
        return s.includes('فيزا') || s.includes('شبك') || s.includes('card') || s.includes('مدى') || s.includes('pos');
    };
    const isBank = (m) => {
        if (!m) return false;
        const s = String(m).toLowerCase().replace(/[أإآ]/g, 'ا');
        return s.includes('بنك') || s.includes('انستاباي') || s.includes('تحويل') || s.includes('شيك');
    };
    const isCreditMethod = (m) => {
        if (!m) return false;
        const s = String(m).toLowerCase().replace(/[أإآ]/g, 'ا');
        return s.includes('اجل') || s.includes('حساب');
    };

    let methodDisplay = '💵 نقدي (كاش)';
    let targetSelectVal = isSales ? 'نقدي (من الخزنة)' : 'نقدي (إلى الخزنة)';

    if (isVodafone(rawMethod)) {
        methodDisplay = '📱 فودافون كاش (محفظة إلكترونية)';
        targetSelectVal = 'فودافون كاش';
    } else if (isVisa(rawMethod)) {
        methodDisplay = '💳 فيزا / شبكة';
        targetSelectVal = 'فيزا';
    } else if (isBank(rawMethod)) {
        methodDisplay = '🏦 تحويل بنكي / إنستاباي';
        targetSelectVal = 'تحويل بنكي';
    } else if (isCreditMethod(rawMethod)) {
        methodDisplay = isSales ? '⏳ آجل (على حساب العميل)' : '⏳ آجل (على حساب المورد)';
        targetSelectVal = isSales ? 'خصم من حساب العميل' : 'إضافة إلى حساب المورد';
    } else if (rawMethod) {
        methodDisplay = '💵 ' + rawMethod;
    }

    const methodEl = document.getElementById(methodId);
    if (methodEl) methodEl.innerText = methodDisplay;

    // 🎯 الضبط التلقائي لطريقة رد المبلغ لتطابق الفاتورة الأصلية
    const selectId = isSales ? 'sales-return-sectionPaymentMethodSelect' : 'purchase-return-sectionPaymentMethodSelect';
    const selectEl = document.getElementById(selectId);
    if (selectEl && selectEl.options && selectEl.options.length > 0) {
        // محاولة التعيين المباشر أولاً
        selectEl.value = targetSelectVal;

        // إذا لم تتطابق القيمة وأصبح المربع فارغاً، نطابق بذكاء عبر نصوص وقيم الخيارات
        if (selectEl.selectedIndex === -1 || !selectEl.value) {
            const rawTarget = String(targetSelectVal || rawMethod || '').toLowerCase().replace(/[أإآ]/g, 'ا');
            const matchedOpt = Array.from(selectEl.options).find(opt => {
                const v = String(opt.value || '').toLowerCase().replace(/[أإآ]/g, 'ا');
                const t = String(opt.text || '').toLowerCase().replace(/[أإآ]/g, 'ا');
                if (rawTarget.includes('كاش') || rawTarget.includes('نقدي') || !rawTarget) {
                    return v.includes('كاش') || v.includes('نقدي') || t.includes('كاش') || t.includes('نقدي');
                }
                if (rawTarget.includes('فيزا')) return v.includes('فيزا') || t.includes('فيزا');
                if (rawTarget.includes('فودافون')) return v.includes('فودافون') || t.includes('فودافون');
                if (rawTarget.includes('بنك') || rawTarget.includes('انستا')) return v.includes('بنك') || t.includes('بنك') || v.includes('تحويل');
                if (rawTarget.includes('اجل') || rawTarget.includes('خصم') || rawTarget.includes('حساب')) {
                    return v.includes('خصم') || v.includes('اجل') || v.includes('حساب');
                }
                return v === rawTarget || t === rawTarget;
            });

            if (matchedOpt) {
                selectEl.value = matchedOpt.value;
            } else {
                // كخيار افتراضي آمن: نختار أول خيار نقدي بالقائمة أو أول عنصر
                const cashOpt = Array.from(selectEl.options).find(o => o.value.includes('نقدي') || o.value.includes('كاش') || o.text.includes('نقدي'));
                selectEl.value = cashOpt ? cashOpt.value : selectEl.options[0].value;
            }
        }

        if (typeof selectMethod === 'function') {
            try { selectMethod(selectEl); } catch (e) { }
        }
    }

    const noticeEl = document.getElementById(noticeId);
    if (noticeEl) {
        noticeEl.style.display = 'block';
        setTimeout(() => { if (noticeEl) noticeEl.style.display = 'none'; }, 6000);
    }

    card.style.display = 'block';
}

// استدعاء التحميل التلقائي لمستوى السعر المثبت بالدبوس عند بدء تشغيل البرنامج
if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        setTimeout(() => {
            if (typeof loadPinnedPriceLevel === 'function') loadPinnedPriceLevel();
        }, 150);
    });
}
