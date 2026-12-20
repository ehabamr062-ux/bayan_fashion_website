// ============================================================
//  إدارة الفواتير السابقة وتعديلها واستعراض بنودها (Invoices Management)
// ============================================================
// 🔒 خاصية إظهار / إخفاء المبالغ المالية في تقرير الحركة اليومية للحفاظ على الخصوصية مع حماية برمز PIN المدير
window.toggleDailyReportAmountsPrivacy = async function () {
    const isCurrentlyHidden = document.body.classList.contains('daily-amounts-hidden');
    const iconEl = document.getElementById('dailyAmountsEyeIcon');
    const textEl = document.getElementById('dailyAmountsEyeText');
    const btn = document.getElementById('toggleDailyAmountsBtn');

    const curUser = (typeof currentUser !== 'undefined') ? currentUser : null;
    const isAdmin = curUser ? (curUser.role === 'admin') : true;

    let requiresAdminPin = false;
    if (curUser && !isAdmin) {
        const uTarget = (typeof users !== 'undefined' && Array.isArray(users))
            ? (users.find(u => u.pin === curUser.pin || u.name === curUser.name) || curUser)
            : curUser;

        if (uTarget && uTarget.permissions && uTarget.permissions.general && uTarget.permissions.general.lockDailyAmounts !== undefined) {
            requiresAdminPin = !!uTarget.permissions.general.lockDailyAmounts;
        } else {
            requiresAdminPin = true;
        }
    }

    // 🛡️ إذا كانت المبالغ مخفية حالياً والمستخدم موظف مفعل عليه قفل المبالغ -> نطلب رمز PIN المدير إجبارياً
    if (isCurrentlyHidden && requiresAdminPin) {
        if (typeof window.verifyAdminPinAuthorization === 'function') {
            const ok = await window.verifyAdminPinAuthorization('👁️ كشف وإظهار المبالغ المالية', 'يتطلب إظهار المبالغ المالية في تقرير الحركة اليومية إدخال رمز PIN الخاص بالمدير.');
            if (!ok) return;
        }
    }

    const isHidden = document.body.classList.toggle('daily-amounts-hidden');

    if (isHidden) {
        if (iconEl) iconEl.innerText = '🔒';
        if (textEl) textEl.innerText = 'إظهار المبالغ';
        if (btn) {
            btn.style.background = '#fef3c7';
            btn.style.borderColor = '#fde68a';
            btn.style.color = '#b45309';
            btn.title = requiresAdminPin ? 'انقر لإدخال رمز PIN المدير وإظهار المبالغ المالية' : 'إظهار المبالغ المالية';
        }
        if (typeof showToast === 'function') showToast('🔒 تم إخفاء وتأمين المبالغ المالية بنجاح', 'info');
    } else {
        if (iconEl) iconEl.innerText = '👁️';
        if (textEl) textEl.innerText = 'إخفاء المبالغ';
        if (btn) {
            btn.style.background = '#f1f5f9';
            btn.style.borderColor = '#cbd5e1';
            btn.style.color = '#475569';
            btn.title = 'إخفاء المبالغ المالية فوراً للحفاظ على الخصوصية';
        }
        if (typeof showToast === 'function') showToast(requiresAdminPin ? '👁️ تم إظهار المبالغ المالية بنجاح بإذن المدير' : '👁️ تم إظهار المبالغ المالية بنجاح', 'success');
    }
};

// 🏷️ توليد شارة ملونة ومميزة للجهاز وحرفه في جدول الفواتير
function getTerminalBadgeHtml(t) {
    const esc = (typeof escapeHtml === 'function') ? escapeHtml : (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    const rawTerminal = t.terminal || 'الجهاز الرئيسي 💻';
    let letter = t.terminalLetter;
    if (!letter) {
        const match = rawTerminal.match(/\(([A-Z])\)/i);
        if (match) letter = match[1].toUpperCase();
        else if (rawTerminal.includes('الرئيسي') || rawTerminal.includes('Master')) letter = 'MASTER';
        else letter = 'A';
    }

    const isMaster = letter === 'MASTER' || rawTerminal.includes('الرئيسي') || rawTerminal.includes('Master');

    // ألوان وهوية بصرية مميزة لكل جهاز وحرف
    const colorMap = {
        'MASTER': { bg: '#ecfdf5', border: '#10b981', color: '#065f46', dot: '#10b981', label: '💻 الرئيسي (ماستر)' },
        'A': { bg: '#f5f3ff', border: '#8b5cf6', color: '#5b21b6', dot: '#7c3aed', label: '📱 فرعي (A)' },
        'B': { bg: '#fff7ed', border: '#f97316', color: '#9a3412', dot: '#ea580c', label: '📱 فرعي (B)' },
        'C': { bg: '#ecfeff', border: '#06b6d4', color: '#155e75', dot: '#0891b2', label: '📱 فرعي (C)' },
        'D': { bg: '#fff1f2', border: '#f43f5e', color: '#9f1239', dot: '#e11d48', label: '📱 فرعي (D)' },
        'E': { bg: '#fefce8', border: '#eab308', color: '#854d0e', dot: '#ca8a04', label: '📱 فرعي (E)' }
    };

    const style = colorMap[letter] || { bg: '#f8fafc', border: '#94a3b8', color: '#334155', dot: '#64748b', label: rawTerminal };
    const label = isMaster ? '💻 الرئيسي' : (t.terminal || style.label);
    const safeInvId = String(t.invoiceId || t.id || '').replace(/'/g, "\\'").replace(/"/g, '&quot;');
    const safeTitle = esc(rawTerminal);
    const safeLabel = esc(label);

    return `
                <div style="display:inline-flex; align-items:center; gap:4px; margin-top:2px;">
                    <span style="font-size:0.73rem; background:${style.bg}; color:${style.color}; border:1px solid ${style.border}; padding:1px 6px; border-radius:6px; font-weight:800; display:inline-flex; align-items:center; gap:4px; box-shadow:0 1px 3px rgba(0,0,0,0.04);" title="${safeTitle}">
                        <span style="width:6px; height:6px; border-radius:50%; background:${style.dot}; display:inline-block;"></span>
                        <span>${safeLabel}</span>
                    </span>
                    <button type="button" onclick="event.stopPropagation(); window.showTerminalInfoModal('${safeInvId}')" 
                        style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; border-radius:50%; width:18px; height:18px; font-size:0.68rem; font-weight:900; display:inline-flex; align-items:center; justify-content:center; cursor:pointer; padding:0; line-height:1; transition:0.2s;" 
                        title="تفاصيل جهاز البيع والمزامنة">❓</button>
                </div>
            `;
}

// ❓ نافذة الاستعلام التوضيحية لجهاز إصدار الفاتورة
window.showTerminalInfoModal = async function (invoiceId) {
    if (!window.transactions) window.transactions = [];
    const esc = (typeof escapeHtml === 'function') ? escapeHtml : (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    const invIdStr = String(invoiceId ?? '').trim();
    let tx = transactions.find(t => String(t.invoiceId || t.id) === invIdStr && t.isInvoiceHead)
        || transactions.find(t => String(t.invoiceId || t.id) === invIdStr);
    if (!tx && typeof db !== 'undefined' && db.transactions && invIdStr) {
        try {
            const byStr = await db.transactions.where('invoiceId').equals(invIdStr).toArray().catch(() => []);
            const byNum = !isNaN(Number(invIdStr)) ? await db.transactions.where('invoiceId').equals(Number(invIdStr)).toArray().catch(() => []) : [];
            const all = [...byStr, ...byNum];
            tx = all.find(t => t && t.isInvoiceHead) || all[0] || await db.transactions.get(isNaN(Number(invIdStr)) ? invIdStr : Number(invIdStr)).catch(() => null);
        } catch (_) { }
    }
    if (!tx) {
        if (typeof showToast === 'function') showToast('لم يتم العثور على بيانات الفاتورة', 'warning');
        return;
    }

    const rawTerminal = tx.terminal || 'الجهاز الرئيسي 💻';
    let letter = tx.terminalLetter;
    if (!letter) {
        const match = rawTerminal.match(/\(([A-Z])\)/i);
        if (match) letter = match[1].toUpperCase();
        else if (rawTerminal.includes('الرئيسي') || rawTerminal.includes('Master')) letter = 'MASTER';
        else letter = 'A';
    }

    const isMaster = letter === 'MASTER' || rawTerminal.includes('الرئيسي') || rawTerminal.includes('Master');
    const order = tx.terminalOrder != null ? tx.terminalOrder : (isMaster ? 0 : (letter === 'A' ? 1 : (letter === 'B' ? 2 : (letter === 'C' ? 3 : 1))));

    let syncOrderDescription = '';
    if (isMaster) {
        syncOrderDescription = 'الجهاز الماستر الرئيسي (سيرفر المنظومة المضيف لقاعدة البيانات المركزية)';
    } else if (order === 1 || letter === 'A') {
        syncOrderDescription = 'أول جهاز فرعي تم إقرانه ومزامنته مع المنظومة (كاشير فرعي 1)';
    } else if (order === 2 || letter === 'B') {
        syncOrderDescription = 'ثاني جهاز فرعي تم إقرانه ومزامنته مع المنظومة (كاشير فرعي 2)';
    } else if (order === 3 || letter === 'C') {
        syncOrderDescription = 'ثالث جهاز فرعي تم إقرانه ومزامنته مع المنظومة (كاشير فرعي 3)';
    } else if (order === 4 || letter === 'D') {
        syncOrderDescription = 'رابع جهاز فرعي تم إقرانه ومزامنته مع المنظومة (كاشير فرعي 4)';
    } else {
        syncOrderDescription = `جهاز فرعي مقترن ومزامن مع المنظومة (الترتيب: رقم ${order})`;
    }

    const modalId = 'terminalInfoDetailsModal';
    let modal = document.getElementById(modalId);
    if (!modal) {
        modal = document.createElement('div');
        modal.id = modalId;
        modal.className = 'confirm-modal-overlay';
        modal.style.zIndex = '9999999999';
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
                <div style="background:#ffffff; padding:28px 24px; border-radius:22px; width:460px; max-width:92%; text-align:center; box-shadow:0 25px 60px rgba(0,0,0,0.3); border:2px solid ${isMaster ? '#10b981' : '#7c3aed'}; direction:rtl; font-family:inherit; animation:fadeIn 0.2s ease;">
                    <div style="font-size:2.8rem; margin-bottom:8px;">${isMaster ? '🖥️' : '📱'}</div>
                    <h3 style="margin:0 0 6px; color:#0f172a; font-size:1.25rem; font-weight:900;">
                        تفاصيل جهاز إصدار العملية
                    </h3>
                    <div style="color:#64748b; font-size:0.85rem; font-weight:700; margin-bottom:16px;">
                        فاتورة رقم: <span style="font-family:monospace; color:#2563eb; font-weight:900;">#${esc(tx.invoiceId || tx.id)}</span>
                    </div>

                    <div style="background:#f8fafc; border:1.5px solid #e2e8f0; border-radius:14px; padding:16px; margin-bottom:16px; text-align:right; font-size:0.88rem; line-height:1.7;">
                        <div style="margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
                            <span style="color:#64748b; font-weight:bold;">جهاز البيع / الإصدار:</span>
                            <span style="font-weight:900; color:#0f172a;">${esc(tx.terminal || (isMaster ? 'الجهاز الرئيسي 💻' : 'كاشير فرعي 📱'))}</span>
                        </div>

                        <div style="margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
                            <span style="color:#64748b; font-weight:bold;">الرمز الأبجدي للجهاز:</span>
                            <span style="background:${isMaster ? '#10b981' : '#7c3aed'}; color:white; font-weight:900; padding:2px 10px; border-radius:6px; font-family:monospace; font-size:0.88rem;">
                                ${esc(letter)}
                            </span>
                        </div>

                        <div style="margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
                            <span style="color:#64748b; font-weight:bold;">المستخدم / الكاشير:</span>
                            <span style="font-weight:800; color:#1e293b;">👤 ${esc(tx.user || '-')}</span>
                        </div>

                        <div style="margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
                            <span style="color:#64748b; font-weight:bold;">المخزن / القسم:</span>
                            <span style="font-weight:800; color:#047857;">🏢 ${esc(tx.warehouse || 'المخزن الرئيسي')}</span>
                        </div>

                        <div style="margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
                            <span style="color:#64748b; font-weight:bold;">تاريخ وتوقيت العملية:</span>
                            <span style="font-weight:800; color:#475569; font-size:0.82rem;">${esc(tx.date || '')} ${esc(tx.timeISO || '')}</span>
                        </div>

                        ${tx.terminalId ? `
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                            <span style="color:#64748b; font-weight:bold;">معرّف الجهاز (Device ID):</span>
                            <span style="font-family:monospace; color:#64748b; font-size:0.8rem;">${esc(tx.terminalId)}</span>
                        </div>
                        ` : ''}
                    </div>

                    <div style="background:${isMaster ? '#ecfdf5' : '#f5f3ff'}; border:1px solid ${isMaster ? '#a7f3d0' : '#ddd6fe'}; border-radius:12px; padding:12px 14px; margin-bottom:18px; text-align:right; font-size:0.84rem; color:${isMaster ? '#065f46' : '#5b21b6'}; font-weight:700; line-height:1.5;">
                        ℹ️ <strong>حالة الجهاز في المنظومة:</strong><br>
                        ${esc(syncOrderDescription)}
                    </div>

                    <button onclick="document.getElementById('${modalId}').remove()" style="background:#0f172a; color:#ffffff; border:none; padding:11px 30px; border-radius:12px; font-weight:bold; font-size:0.95rem; cursor:pointer; width:100%; transition:0.2s;">
                        إغلاق النافذة
                    </button>
                </div>
            `;
};

window.accountBalancesCache = {};
window._partnerTransactionsIndex = null;
window._accountsByNameClean = null;
window._cleanArabicCache = new Map();

// ⚡ دالة تطبيع الحروف العربية فائقة السرعة مع تخزين مؤقت للنتائج
function cleanArabicCached(str) {
    if (!str) return '';
    let val = window._cleanArabicCache.get(str);
    if (val !== undefined) return val;
    val = (typeof window.cleanAr === 'function')
        ? window.cleanAr(str)
        : String(str).trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىي]/g, 'ي').replace(/\s+/g, ' ');
    if (window._cleanArabicCache.size > 8000) window._cleanArabicCache.clear();
    window._cleanArabicCache.set(str, val);
    return val;
}
window.cleanArabicCached = cleanArabicCached;

// ⚡ فهرس ذكي فوري يجمع معاملات كل شريك مرة واحدة O(N) بدلاً من ملايين التكرارات O(N*M)
function ensurePartnerTransactionsIndex() {
    const txs = (typeof transactions !== 'undefined' && Array.isArray(transactions)) ? transactions : (window.transactions || []);
    if (window._partnerTransactionsIndex instanceof Map && window._partnerTransactionsIndex._txCount === txs.length) {
        return window._partnerTransactionsIndex;
    }
    const index = new Map();
    for (let i = 0; i < txs.length; i++) {
        const t = txs[i];
        if (!t || !t.partner) continue;
        t.originalIndex = i;
        const pClean = cleanArabicCached(t.partner);
        if (!pClean) continue;
        let list = index.get(pClean);
        if (!list) {
            list = [];
            index.set(pClean, list);
        }
        list.push(t);
    }
    index._txCount = txs.length;
    window._partnerTransactionsIndex = index;
    return index;
}

// ⚡ جلب الحساب فورياً بالاسم المنظف O(1) مع التحديث التلقائي إذا تم جلب الحسابات بعد الإقلاع
function getAccountByNameCached(targetNameClean) {
    const accs = (typeof accounts !== 'undefined' && Array.isArray(accounts) && accounts.length > 0)
        ? accounts
        : ((window.accounts && Array.isArray(window.accounts)) ? window.accounts : []);
    if (!window._accountsByNameClean || (window._accountsByNameClean.size !== accs.length && accs.length > 0)) {
        const map = new Map();
        for (let i = 0; i < accs.length; i++) {
            const a = accs[i];
            if (a && a.name) {
                map.set(cleanArabicCached(a.name), a);
            }
        }
        window._accountsByNameClean = map;
    }
    let res = window._accountsByNameClean ? window._accountsByNameClean.get(targetNameClean) : null;
    if (!res && accs.length > 0) {
        res = accs.find(a => a && a.name && cleanArabicCached(a.name) === targetNameClean);
        if (res && window._accountsByNameClean) {
            window._accountsByNameClean.set(targetNameClean, res);
        }
    }
    return res;
}

window.invalidateAccountBalancesCache = function (partnerName = null) {
    window._cachedSqliteAccountsMap = null;
    window._cachedSqliteAccountsMapTime = 0;
    if (partnerName) {
        const targetNameClean = cleanArabicCached(partnerName);
        if (window.accountBalancesCache) {
            for (const k in window.accountBalancesCache) {
                if (k.startsWith(targetNameClean + "_")) {
                    delete window.accountBalancesCache[k];
                }
            }
        }
        if (window._partnerTransactionsIndex instanceof Map) {
            const txs = (typeof transactions !== 'undefined' && Array.isArray(transactions)) ? transactions : [];
            const pList = [];
            for (let i = 0; i < txs.length; i++) {
                const t = txs[i];
                if (t && t.partner && cleanArabicCached(t.partner) === targetNameClean) {
                    pList.push(t);
                }
            }
            window._partnerTransactionsIndex.set(targetNameClean, pList);
        }
    } else {
        window.accountBalancesCache = {};
        window._partnerTransactionsIndex = null;
        window._accountsByNameClean = null;
    }
};

// ⚡ دالة حساب رصيد العميل/المورد فائقة السرعة مع الفهرس المباشر
function getAccountBalance(name, excludeInvoiceId = null) {
    if (!name || (window.isGenericCashPartner && window.isGenericCashPartner(name))) return 0;
    const targetNameClean = cleanArabicCached(name);
    const activeExcludeId = excludeInvoiceId ? String(excludeInvoiceId) : null;
    const cacheKey = targetNameClean + "_" + (activeExcludeId || 'none');

    if (window.accountBalancesCache && window.accountBalancesCache[cacheKey] !== undefined) {
        return window.accountBalancesCache[cacheKey];
    }

    // ⚡ 1. حساب الرصيد الصافي الدقيق مباشرة من محرك SQLite C++ بكامل الأرشيف التاريخي
    if (window.BayanSQLite && typeof window.BayanSQLite.getAccountAccurateBalance === 'function' && window.BayanSQLite.db) {
        const accurateBal = window.BayanSQLite.getAccountAccurateBalance(name, activeExcludeId);
        if (!window.accountBalancesCache) window.accountBalancesCache = {};
        window.accountBalancesCache[cacheKey] = accurateBal;
        return accurateBal;
    }

    const acc = getAccountByNameCached(targetNameClean);
    if (!acc) return 0;

    let initialDebit = parseFloat(acc.debit) || 0;
    let initialCredit = parseFloat(acc.credit) || 0;
    let currentBalance = initialDebit - initialCredit;

    const partnerIndex = ensurePartnerTransactionsIndex();
    const partnerAllTxs = partnerIndex.get(targetNameClean) || [];

    const accTrans = activeExcludeId
        ? partnerAllTxs.filter(t => String(t.invoiceId) !== activeExcludeId)
        : partnerAllTxs;

    const ivMap = {};
    const singleTrans = [];

    for (let i = 0; i < accTrans.length; i++) {
        const t = accTrans[i];
        const isInvoice = (t.type && (t.type.includes('بيع') || t.type.includes('شراء'))) && t.invoiceId;
        if (isInvoice) {
            const isReturn = t.type.includes('مرتجع');
            const cleanT = t.type.replace(/📤|📥|↩️/g, '').trim();
            const key = (isReturn ? "RET_" : "") + cleanT + "_" + t.invoiceId;
            if (!ivMap[key]) {
                ivMap[key] = {
                    type: t.type,
                    invoiceId: t.invoiceId,
                    method: t.method || '',
                    total: 0,
                    paid: 0,
                    isReturn: isReturn
                };
            }
            ivMap[key].total += (parseFloat(t.total) || 0);
            if (t.isInvoiceHead || t.paidAmount !== undefined || t.paid !== undefined) {
                const pAmt = parseFloat(t.paidAmount !== undefined ? t.paidAmount : t.paid) || 0;
                ivMap[key].paid = Math.max(ivMap[key].paid, pAmt);
            }
        } else {
            singleTrans.push(t);
        }
    }

    const ivs = Object.values(ivMap);
    for (let i = 0; i < ivs.length; i++) {
        const iv = ivs[i];
        if (iv.paid === 0 && iv.total > 0) {
            const m = String(iv.method || '').trim();
            const isCreditMethod = typeof window.isTransactionCredit === 'function'
                ? window.isTransactionCredit(m, 0, 0, 0)
                : (m.includes('آجل') || m.includes('اجل') || m.includes('ذمم') || m.includes('credit'));
            if (!isCreditMethod) {
                iv.paid = iv.total;
            }
        }
        let debit = 0;
        let credit = 0;

        if (iv.type.includes('بيع')) {
            if (iv.type.includes('مرتجع')) {
                debit = iv.paid;     // كاش مسترد للمشتري عند الإرجاع
                credit = iv.total;   // قيمة الصنف المرتجع تخصم من حسابه
            } else {
                debit = iv.total;    // قيمة الفاتورة تضاف على العميل (مدين)
                credit = iv.paid;    // ما دفعه العميل نقداً يخصم من حسابه
            }
        } else if (iv.type.includes('شراء')) {
            if (iv.type.includes('مرتجع')) {
                debit = iv.total;    // قيمة البضاعة المرتجعة للمورد تخصم من مديونيته
                credit = iv.paid;    // ما استرددناه كاش
            } else {
                debit = iv.paid;     // ما سددناه للمورد نقداً
                credit = iv.total;   // قيمة فاتورة التوريد تضاف للمورد (دائن)
            }
        }

        currentBalance += (debit - credit);
    }

    for (let i = 0; i < singleTrans.length; i++) {
        const t = singleTrans[i];
        const amount = parseFloat(t.total) || parseFloat(t.price) || 0;
        if (t.type.includes('قبض') || t.type.includes('مرتجع بيع')) {
            currentBalance -= amount;
        } else if (t.type.includes('صرف') || t.type.includes('مرتجع شراء') || t.type.includes('بيع')) {
            currentBalance += amount;
        }
    }

    if (!window.accountBalancesCache) window.accountBalancesCache = {};
    window.accountBalancesCache[cacheKey] = currentBalance;

    return currentBalance;
}

window.getAccountBalance = getAccountBalance;

// دالة حساب الرصيد التاريخي للعميل/المورد عند لحظة إصدار فاتورة معينة
function getHistoricalPartnerBalance(name, invoiceId = null, beforeIndex = null) {
    if (!name || (window.isGenericCashPartner && window.isGenericCashPartner(name))) return 0;

    // ⚡ استعلام SQL مباشر وسريع جداً (< 0.1ms) عند توفر SQLite
    if (window.BayanSQLite && window.BayanSQLite.db && typeof window.BayanSQLite.getAccountBalanceDirect === 'function') {
        try {
            const bal = window.BayanSQLite.getAccountBalanceDirect(name, invoiceId);
            if (typeof bal === 'number' && !isNaN(bal)) {
                return bal;
            }
        } catch (e) {
            console.warn('[SQLite] getHistoricalPartnerBalance direct fallback:', e);
        }
    }

    const targetNameClean = cleanArabicCached(name);

    const acc = getAccountByNameCached(targetNameClean);
    if (!acc) return 0;

    let balance = (parseFloat(acc.debit) || 0) - (parseFloat(acc.credit) || 0);
    const allTrans = (typeof transactions !== 'undefined' ? transactions : []);

    let cutoffIdx = allTrans.length;
    let targetInvHead = null;
    if (beforeIndex !== null && beforeIndex !== undefined && beforeIndex >= 0) {
        cutoffIdx = beforeIndex;
    } else if (invoiceId) {
        const firstIdx = allTrans.findIndex(t => String(t.invoiceId) === String(invoiceId));
        if (firstIdx !== -1) {
            cutoffIdx = firstIdx;
            targetInvHead = allTrans[firstIdx];
        }
    }

    const partnerIndex = ensurePartnerTransactionsIndex();
    const partnerAllTxs = partnerIndex.get(targetNameClean) || [];

    const targetDateStr = targetInvHead ? (targetInvHead.dateISO || (targetInvHead.date ? targetInvHead.date.split(' ')[0] : '')) : '';
    const targetTimeStr = targetInvHead ? (targetInvHead.timeISO || (targetInvHead.date && targetInvHead.date.includes(' ') ? targetInvHead.date.split(' ')[1] : '00:00')) : '';
    const targetDateTime = (targetDateStr && targetTimeStr) ? `${targetDateStr} ${targetTimeStr}` : targetDateStr;

    const priorTrans = partnerAllTxs.filter(t => {
        if (invoiceId && String(t.invoiceId) === String(invoiceId)) {
            return false; // لا يمكن أن تكون الفاتورة الحالية جزءاً من الرصيد السابق لنفسها
        }
        if (targetDateTime) {
            const tDate = t.dateISO || (t.date ? t.date.split(' ')[0] : '');
            const tTime = t.timeISO || (t.date && t.date.includes(' ') ? t.date.split(' ')[1] : '00:00');
            const tDateTime = (tDate && tTime) ? `${tDate} ${tTime}` : tDate;
            if (tDateTime && tDateTime < targetDateTime) return true;
            if (tDateTime && tDateTime > targetDateTime) return false;
        }
        const origIdx = (t.originalIndex !== undefined) ? t.originalIndex : allTrans.indexOf(t);
        return origIdx < cutoffIdx;
    });

    const ivMap = {};
    const singleTrans = [];

    for (let i = 0; i < priorTrans.length; i++) {
        const t = priorTrans[i];
        const isInvoice = (t.type && (t.type.includes('بيع') || t.type.includes('شراء'))) && t.invoiceId;
        if (isInvoice) {
            const isReturn = t.type.includes('مرتجع');
            const cleanT = t.type.replace(/📤|📥|↩️/g, '').trim();
            const key = (isReturn ? "RET_" : "") + cleanT + "_" + t.invoiceId;
            if (!ivMap[key]) {
                ivMap[key] = {
                    type: t.type,
                    invoiceId: t.invoiceId,
                    method: t.method || '',
                    total: 0,
                    paid: 0,
                    isReturn: isReturn
                };
            }
            ivMap[key].total += (parseFloat(t.total) || 0);
            if (t.isInvoiceHead || t.paidAmount !== undefined || t.paid !== undefined) {
                const pAmt = parseFloat(t.paidAmount !== undefined ? t.paidAmount : t.paid) || 0;
                ivMap[key].paid = Math.max(ivMap[key].paid, pAmt);
            }
        } else {
            singleTrans.push(t);
        }
    }

    const ivs = Object.values(ivMap);
    for (let i = 0; i < ivs.length; i++) {
        const iv = ivs[i];
        if (iv.paid === 0 && iv.total > 0) {
            const m = String(iv.method || '').trim();
            const isCreditMethod = typeof window.isTransactionCredit === 'function'
                ? window.isTransactionCredit(m, 0, 0, 0)
                : (m.includes('آجل') || m.includes('اجل') || m.includes('ذمم') || m.includes('credit'));
            if (!isCreditMethod) {
                iv.paid = iv.total;
            }
        }
        let debit = 0;
        let credit = 0;
        if (iv.type.includes('بيع')) {
            if (iv.type.includes('مرتجع')) {
                debit = iv.paid;
                credit = iv.total;
            } else {
                debit = iv.total;
                credit = iv.paid;
            }
        } else if (iv.type.includes('شراء')) {
            if (iv.type.includes('مرتجع')) {
                debit = iv.total;
                credit = iv.paid;
            } else {
                debit = iv.paid;
                credit = iv.total;
            }
        }
        balance += (debit - credit);
    }

    for (let i = 0; i < singleTrans.length; i++) {
        const t = singleTrans[i];
        const amount = parseFloat(t.total) || parseFloat(t.price) || 0;
        if (t.type.includes('قبض') || t.type.includes('مرتجع بيع')) {
            balance -= amount;
        } else if (t.type.includes('صرف') || t.type.includes('مرتجع شراء') || t.type.includes('بيع')) {
            balance += amount;
        }
    }

    return balance;
}

window.getHistoricalPartnerBalance = getHistoricalPartnerBalance;

// دالة موحدة لتجميع الحركات والفواتير بحسب الفاتورة لمنع أي تباين في الحسابات
function getGroupedTransactions(txList) {
    if (!Array.isArray(txList)) return [];
    const groups = {};

    txList.forEach((t, i) => {
        const key = (t.invoiceId || 'single_' + (t.originalIndex !== undefined ? t.originalIndex : i)) + '_' + t.type;
        if (!groups[key]) {
            const taxSeq = t.taxInvoiceSeq || t.dailySeq || (typeof getInvoiceTaxReceiptSeq === 'function' ? getInvoiceTaxReceiptSeq(t) : null);
            groups[key] = {
                id: t.id || null,
                invoiceId: t.invoiceId,
                taxInvoiceSeq: taxSeq,
                dailySeq: taxSeq,
                date: t.date,
                dateISO: t.dateISO,
                type: t.type,
                transferStatus: t.transferStatus || null,
                sourceWarehouse: t.sourceWarehouse || t.fromWarehouse || null,
                toWarehouse: t.toWarehouse || t.destWarehouse || null,
                partner: t.partner,
                method: t.method || t.paymentMethod,
                user: t.user || t.cashier || t.userName || t.user_name || t.createdBy || '',
                cashier: t.cashier || t.user || t.userName || t.user_name || t.createdBy || '',
                itemsCount: 0,
                total: 0,
                profit: 0,
                paid: 0,
                remaining: 0,
                warehouse: t.warehouse,
                editDate: t.editDate,
                notes: t.notes,
                originalIndex: t.originalIndex !== undefined ? t.originalIndex : i,
                is_returned: t.is_returned || false,
                products: []
            };
        }

        if (!groups[key].id && t.id) {
            groups[key].id = t.id;
        }

        if (!groups[key].taxInvoiceSeq && (t.taxInvoiceSeq || t.dailySeq)) {
            groups[key].taxInvoiceSeq = t.taxInvoiceSeq || t.dailySeq;
            groups[key].dailySeq = t.dailySeq || t.taxInvoiceSeq;
        }

        if (t.transferStatus) groups[key].transferStatus = t.transferStatus;
        if (t.sourceWarehouse) groups[key].sourceWarehouse = t.sourceWarehouse;
        if (t.toWarehouse) groups[key].toWarehouse = t.toWarehouse;

        if (t.partner && (!groups[key].partner || groups[key].partner === 'عميل نقدي' || groups[key].partner === 'مورد نقدي')) {
            groups[key].partner = t.partner;
        }
        if (t.method) {
            groups[key].method = t.method;
        }
        const rowUser = t.user || t.cashier || t.userName || t.user_name || t.createdBy;
        if (!groups[key].user && rowUser) groups[key].user = rowUser;
        if (!groups[key].cashier && rowUser) groups[key].cashier = rowUser;
        if (t.is_returned) groups[key].is_returned = true;
        if (t.product) {
            groups[key].itemsCount++;
            groups[key].products.push(`${t.product} (x${t.qty || 0})`);
        }

        // تتبع بيانات رأس الفاتورة وإجماليها الرسمي
        if (t.isLayawayCompletion) groups[key].isLayawayCompletion = true;
        if (t.isInvoiceHead || !groups[key].hasHead) {
            if (t.isInvoiceHead) groups[key].hasHead = true;
            if (t.invoiceGrandTotal && parseFloat(t.invoiceGrandTotal) > 0) {
                groups[key].officialGrandTotal = parseFloat(t.invoiceGrandTotal);
            }
            if (t.paidAmount !== undefined && t.paidAmount !== null) {
                groups[key].paid = Math.max(groups[key].paid, parseFloat(t.paidAmount) || 0);
            }
            if (t.remaining !== undefined && parseFloat(t.remaining) > 0) {
                groups[key].recordedRemaining = parseFloat(t.remaining);
            }
            if (t.deferred !== undefined && parseFloat(t.deferred) > 0) {
                groups[key].recordedRemaining = parseFloat(t.deferred);
            }
        }

        groups[key].total += (parseFloat(t.total) || parseFloat(t.price) || 0);

        const pRaw = parseFloat(t.profit) || 0;
        let itemProfit = pRaw;
        if (t.type && t.type.includes('مرتجع بيع')) {
            itemProfit = pRaw > 0 ? -pRaw : pRaw;
        } else if (t.type && (t.type.includes('مرتجع شراء') || t.type.includes('شراء') || t.type.includes('تسوية') || t.type.includes('قبض') || t.type.includes('صرف') || t.type.includes('تحويل'))) {
            itemProfit = 0;
        }
        groups[key].profit += itemProfit;

        if (!t.invoiceId && (t.paidAmount === undefined)) {
            groups[key].paid = (parseFloat(t.total) || parseFloat(t.price) || 0);
        }
    });

    Object.values(groups).forEach(g => {
        // إذا كان رأس الفاتورة مسجل عليه إجمالي الفاتورة الرسمي، نعتمد عليه لمنع أي تضخم أو تكرار
        if (g.officialGrandTotal && g.officialGrandTotal > 0) {
            g.total = g.officialGrandTotal;
        }

        const rawM = String(g.method || '').toLowerCase().trim();
        const cleanM = rawM.replace(/[أإآ]/g, 'ا');
        const isExplicitCredit = cleanM.includes('اجل') || cleanM.includes('ذمم') || cleanM.includes('ذمه') || cleanM.includes('تقسيط') || cleanM.includes('حساب') || cleanM.includes('credit') || cleanM.includes('deferred') || (g.recordedRemaining > 0);

        if (isExplicitCredit) {
            if (g.recordedRemaining !== undefined && g.recordedRemaining > 0) {
                g.remaining = g.recordedRemaining;
                if (g.paid === 0) g.paid = Math.max(0, g.total - g.remaining);
            } else {
                g.remaining = Math.max(0, g.total - (parseFloat(g.paid) || 0));
            }
        } else if (g.isLayawayCompletion) {
            // فاتورة استكمال حجز بعربون: المدفوع اليوم هو المتبقي الفعلي فقط (دون تكرار العربون السابق) والمتبقي 0
            g.remaining = 0;
        } else {
            // في المعاملات النقدية وغير الآجلة (كاش / فيزا / تحويل / محفظة / ...):
            // الفاتورة مدفوعة بالكامل دائماً ومسددة بالكامل ولا تتحول لـ جزئي نهائياً
            g.paid = g.total;
            g.remaining = 0;
        }

        // صمام أمان لاستخراج رقم الإيصال اليومي إذا لم يكن مسجلاً
        if (!g.taxInvoiceSeq && typeof getInvoiceTaxReceiptSeq === 'function') {
            const fallbackSeq = getInvoiceTaxReceiptSeq(g);
            if (fallbackSeq) {
                g.taxInvoiceSeq = fallbackSeq;
                g.dailySeq = fallbackSeq;
            }
        }
    });

    return Object.values(groups);
}
window.getGroupedTransactions = getGroupedTransactions;

// نظام التصفح الحقيقي بالصفحات (SQLite LIMIT + OFFSET Pagination) لفواتير العمليات
window.invoicesRenderLimit = 50;
window.invoicesCurrentPage = 1;
window.invoicesPageSize = 50;

// ⚡ محرك تأخير ذكي للبحث فائق السرعة (Search Debounce) لمنع أي بطء أو تكرار عمليات الفلترة مع البيانات الضخمة
let _invoicesSearchDebounceTimer = null;
window.debouncedRenderInvoicesTable = function (delay = 240) {
    if (_invoicesSearchDebounceTimer) {
        clearTimeout(_invoicesSearchDebounceTimer);
    }
    _invoicesSearchDebounceTimer = setTimeout(() => {
        _invoicesSearchDebounceTimer = null;
        window.invoicesCurrentPage = 1;
        renderInvoicesTable(false);
    }, delay);
};

window.goToInvoicesPage = function (pageNum) {
    window.invoicesCurrentPage = Math.max(1, parseInt(pageNum, 10) || 1);
    renderInvoicesTable(true);
};

window.changeInvoicesPageSize = function (newSize) {
    const parsed = parseInt(newSize, 10);
    window.invoicesPageSize = (parsed === 100 || parsed === 50) ? parsed : 50;
    window.invoicesRenderLimit = window.invoicesPageSize;
    window.invoicesCurrentPage = 1;
    renderInvoicesTable(true);
};

window.loadMoreInvoices = function (step) {
    if (step === 0) {
        window.changeInvoicesPageSize(100);
        if (typeof showToast === 'function') {
            showToast('⚡ تم تفعيل العرض بـ 100 فاتورة لكل صفحة لحماية سرعة النظام. تنقّل بين الصفحات بسلاسة عبر أزرار السابق / التالي.', 'info');
        }
        return;
    }
    window.goToInvoicesPage((window.invoicesCurrentPage || 1) + 1);
};

window.invoicesSortState = window.invoicesSortState || { key: null, dir: null };

window.toggleInvoicesSort = function (colKey) {
    if (!colKey) return;
    if (!window.invoicesSortState) window.invoicesSortState = { key: null, dir: null };
    if (window.invoicesSortState.key === colKey) {
        window.invoicesSortState.dir = (window.invoicesSortState.dir === 'desc') ? 'asc' : 'desc';
    } else {
        window.invoicesSortState.key = colKey;
        window.invoicesSortState.dir = 'desc';
    }
    renderInvoicesTable();
};

function _updateInvoicesSortIcons() {
    const st = window.invoicesSortState || {};
    document.querySelectorAll('#invoicesTableHead .inv-sort-icon').forEach(el => {
        const key = el.getAttribute('data-sort-key');
        if (st.key === key) {
            if (st.dir === 'desc') {
                el.textContent = '▲';
                el.style.color = '#fbbf24';
                el.style.opacity = '1';
                el.style.fontWeight = '900';
                el.title = 'مرتب من الأكبر/الأحدث للأصغر/الأقدم';
            } else {
                el.textContent = '▼';
                el.style.color = '#38bdf8';
                el.style.opacity = '1';
                el.style.fontWeight = '900';
                el.title = 'مرتب من الأصغر/الأقدم للأكبر/الأحدث';
            }
        } else {
            el.textContent = '⇅';
            el.style.color = '';
            el.style.opacity = '0.55';
            el.style.fontWeight = '';
            el.title = 'اضغط للفرز';
        }
    });
}

async function renderInvoicesTable(isLoadMore = false) {
    // إلغاء أي مؤقت بحث مؤجل لضمان التنفيذ المباشر فوراً عند الاستدعاء الصريح
    if (_invoicesSearchDebounceTimer) {
        clearTimeout(_invoicesSearchDebounceTimer);
        _invoicesSearchDebounceTimer = null;
    }

    // ✨ إظهار هيكل التحميل الانسيابي (Skeleton Loader) بدون حجب الشاشة بالكامل
    const invSec = document.getElementById('invoices-section');
    const isInvActive = !invSec || !invSec.classList.contains('hidden');
    const tbody = document.getElementById('invoicesTableBody');
    const showLoader = false;
    if (isInvActive && tbody && !isLoadMore && (!tbody.children || tbody.children.length === 0) && typeof window.renderTableSkeleton === 'function') {
        window.renderTableSkeleton(tbody, 8, 12);
    }
    try {
        if (!isLoadMore) {
            window.invoicesCurrentPage = 1;
        }
        const pageSize = Math.max(25, Math.min(100, parseInt(window.invoicesPageSize, 10) || 50));
        let currentPage = Math.max(1, parseInt(window.invoicesCurrentPage, 10) || 1);

        const searchId = (document.getElementById('invoicesSearchId')?.value || '').toLowerCase();
        const fromDate = document.getElementById('invoicesDateFrom')?.value || '';
        const toDate = document.getElementById('invoicesDateTo')?.value || '';
        const searchPartner = (document.getElementById('invoicesSearchPartner')?.value || '').toLowerCase();
        const searchProduct = document.getElementById('invoicesSearchProduct') ? document.getElementById('invoicesSearchProduct').value.toLowerCase() : '';
        const searchMethod = document.getElementById('invoicesSearchMethod')?.value || 'all';
        const typeFilter = document.getElementById('invoicesTypeFilter')?.value || 'all';
        const whFilterVal = (window.currentInvoicesWarehouseFilter && window.currentInvoicesWarehouseFilter !== 'all') ? window.currentInvoicesWarehouseFilter : '';

        // ⚡ جلب الفواتير من SQLite مع دفع فلاتر البحث الأساسية لمحرك C++ مباشرة
        if (searchId && typeof window.ensureInvoiceLoaded === 'function') {
            await window.ensureInvoiceLoaded(searchId);
        }

        const activeUserEarly = (typeof currentUser !== 'undefined' && currentUser) ? currentUser : window.currentUser;
        const isScopedNonAdmin = Boolean(activeUserEarly && activeUserEarly.role !== 'admin');
        const hasActiveInvSort = Boolean(window.invoicesSortState && window.invoicesSortState.key);
        const canUseSqlPagination = Boolean(
            window.BayanSQLite &&
            typeof window.BayanSQLite.queryFilteredInvoicePage === 'function' &&
            window.BayanSQLite.db &&
            !searchProduct &&
            searchMethod === 'all' &&
            !isScopedNonAdmin &&
            !hasActiveInvSort
        );

        let sqlPageMeta = null;
        let sqlSummaryStats = null;
        let rawData = transactions;

        if (canUseSqlPagination) {
            const pageFilters = {
                fromDate,
                toDate,
                type: typeFilter,
                warehouse: whFilterVal,
                partner: searchPartner,
                searchId: searchId,
                page: currentPage,
                pageSize: pageSize
            };
            const pageRes = window.BayanSQLite.queryFilteredInvoicePage(pageFilters);
            sqlPageMeta = {
                totalInvoices: pageRes.totalInvoices || 0,
                totalPages: pageRes.totalPages || 1,
                page: pageRes.page || 1,
                pageSize: pageRes.pageSize || pageSize
            };
            window.invoicesCurrentPage = sqlPageMeta.page;
            currentPage = sqlPageMeta.page;

            if (typeof window.BayanSQLite.getInvoicesSummary === 'function') {
                sqlSummaryStats = window.BayanSQLite.getInvoicesSummary(pageFilters);
            }

            if (pageRes.rows && pageRes.rows.length > 0) {
                const existingMap = new Map((window.transactions || []).map(t => [t.id, t]));
                pageRes.rows.forEach(t => { if (t && t.id) existingMap.set(t.id, t); });
                let mergedList = Array.from(existingMap.values());
                if (mergedList.length > 4000) {
                    const keepMap = new Map();
                    pageRes.rows.forEach(t => { if (t && t.id) keepMap.set(t.id, t); });
                    mergedList.slice(-2000).forEach(t => { if (t && t.id) keepMap.set(t.id, t); });
                    mergedList = Array.from(keepMap.values());
                }
                window.transactions = mergedList;
                if (typeof transactions !== 'undefined') transactions = window.transactions;
                rawData = pageRes.rows;
            } else {
                rawData = [];
            }
        } else if (window.BayanSQLite && typeof window.BayanSQLite.queryFilteredTransactions === 'function' && window.BayanSQLite.db) {
            const sqlFiltered = window.BayanSQLite.queryFilteredTransactions({
                fromDate,
                toDate,
                type: typeFilter,
                warehouse: whFilterVal,
                partner: searchPartner,
                searchId: searchId,
                limit: 5000,
                offset: 0
            });
            if (sqlFiltered && sqlFiltered.length > 0) {
                const existingMap = new Map((window.transactions || []).map(t => [t.id, t]));
                sqlFiltered.forEach(t => { if (t && t.id) existingMap.set(t.id, t); });

                let mergedList = Array.from(existingMap.values());
                if (mergedList.length > 6000) {
                    const keepMap = new Map();
                    sqlFiltered.forEach(t => { if (t && t.id) keepMap.set(t.id, t); });
                    mergedList.slice(-3000).forEach(t => { if (t && t.id) keepMap.set(t.id, t); });
                    mergedList = Array.from(keepMap.values());
                }

                window.transactions = mergedList;
                if (typeof transactions !== 'undefined') transactions = window.transactions;
                rawData = sqlFiltered;
            }
        } else if ((fromDate || toDate) && typeof window.loadTransactionsForDateRange === 'function') {
            const todayISO = new Date().toLocaleDateString('en-CA');
            if (fromDate < todayISO || toDate < todayISO) {
                await window.loadTransactionsForDateRange(fromDate, toDate);
            }
            rawData = transactions;
        }

        if (typeof renderInvoicesWarehouseChips === 'function') {
            const whChipsBar = document.getElementById('invoicesWarehouseChipsBar');
            if (whChipsBar && whChipsBar.children.length <= 1) {
                renderInvoicesWarehouseChips();
            }
        }

        if (tbody) tbody.innerHTML = '';

        // الحفاظ على الفهرس الأصلي للعملية بدون استهلاك الذاكرة أو استنساخ آلاف الكائنات
        if (rawData.length > 0 && rawData[0].originalIndex === undefined) {
            for (let i = 0; i < rawData.length; i++) {
                rawData[i].originalIndex = i;
            }
        }

        // 🔒 خصوصية وسرية الفواتير بحسب دور ونطاق المستخدم الحالي
        const activeUser = (typeof currentUser !== 'undefined' && currentUser) ? currentUser : window.currentUser;
        if (activeUser && activeUser.role !== 'admin') {
            const invScope = activeUser.invoiceScope || 'user_only';
            const myName = (activeUser.name || '').trim().toLowerCase();
            const adminNames = (typeof window.getAdminUserNames === 'function')
                ? window.getAdminUserNames()
                : new Set(['المدير', 'المدير العام', 'مدير النظام', 'admin']);

            if (invScope === 'user_only') {
                // 👤 حصر تام بفواتير هذا الموظف فقط (حسب حسابه الشخصي وورديته)
                rawData = rawData.filter(t => {
                    const tUser = (t.user || '').trim().toLowerCase();
                    return tUser && tUser === myName;
                });
            } else if (invScope === 'hide_admin') {
                // 🛡️ حجب فواتير كافة حسابات مديري النظام ديناميكياً
                rawData = rawData.filter(t => {
                    const tUser = (t.user || '').trim().toLowerCase();
                    return !adminNames.has(tUser);
                });
            } else if (invScope === 'terminal_only') {
                // حصر الفواتير بجهاز الموظف الحالي أو اسمه فقط
                let myLetter = (window.BayanNetworkHub && typeof window.BayanNetworkHub.getTerminalLetter === 'function')
                    ? window.BayanNetworkHub.getTerminalLetter()
                    : (window.localNetworkHub && window.localNetworkHub.deviceLetter) || (typeof getStore === 'function' ? getStore('local_device_letter') : '') || '';
                rawData = rawData.filter(t => {
                    const tUser = (t.user || '').trim().toLowerCase();
                    let tLetter = t.terminalLetter;
                    if (!tLetter && t.terminal) {
                        const match = t.terminal.match(/\(([A-Z])\)/i);
                        if (match) tLetter = match[1].toUpperCase();
                    }
                    const isMyTerminal = myLetter && (tLetter && tLetter.toUpperCase() === myLetter.toUpperCase());
                    const isMyUser = tUser && (tUser === myName);
                    return isMyTerminal || isMyUser;
                });
            } else if (invScope === 'warehouse_only') {
                // حصر الفواتير بفرع ومخزن الموظف المصرح له فقط
                const userWh = (activeUser.warehouseScope === 'main')
                    ? 'المخزن الرئيسي'
                    : (activeUser.assignedWarehouse || 'المخزن الرئيسي');
                rawData = rawData.filter(t => (t.warehouse || 'المخزن الرئيسي') === userWh);
            } else if (invScope === 'hide_master') {
                // حجب فواتير ومبيعات الجهاز الرئيسي (Master) وحسابات الإدارة
                rawData = rawData.filter(t => {
                    const rawTerminal = t.terminal || '';
                    let letter = t.terminalLetter;
                    if (!letter) {
                        const match = rawTerminal.match(/\(([A-Z])\)/i);
                        if (match) letter = match[1].toUpperCase();
                        else if (rawTerminal.includes('الرئيسي') || rawTerminal.includes('Master')) letter = 'MASTER';
                    }
                    const tUser = (t.user || '').trim().toLowerCase();
                    const isMaster = (letter === 'MASTER') || rawTerminal.includes('الرئيسي') || rawTerminal.includes('Master') || adminNames.has(tUser);
                    return !isMaster;
                });
            }
        }

        const cleanAr = (str) => cleanArabicCached(str);

        // فلترة التاريخ بمرونة
        if (fromDate) {
            rawData = rawData.filter(t => {
                const iso = t.dateISO || (t.date ? t.date.split(' ')[0] : '');
                return iso ? (iso >= fromDate) : true;
            });
        }

        if (toDate) {
            rawData = rawData.filter(t => {
                const iso = t.dateISO || (t.date ? t.date.split(' ')[0] : '');
                return iso ? (iso <= toDate) : true;
            });
        }

        // تصفية أصلية (Modified for Tabs)
        if (typeFilter === 'all') {
            // لا نستثني أياً من العمليات ليظهر الكل بما في ذلك تسوية المخزون والتحويلات
        } else {
            rawData = rawData.filter(t => {
                const tType = t.type || '';
                if (typeFilter === 'بيع') {
                    return tType.includes('بيع') && !tType.includes('مرتجع');
                }
                if (typeFilter === 'شراء') {
                    return (tType.includes('شراء') || tType.includes('مشتريات')) && !tType.includes('مرتجع');
                }
                if (typeFilter === 'مرتجع بيع') {
                    return tType.includes('مرتجع') && tType.includes('بيع');
                }
                if (typeFilter === 'مرتجع شراء') {
                    return tType.includes('مرتجع') && (tType.includes('شراء') || tType.includes('مشتريات'));
                }
                return tType.includes(typeFilter);
            });
        }

        // 🏢 ⚡ دمج فلاتر المخزن ورقم الفاتورة والشريك والصنف بتمريرة واحدة فائقة السرعة O(N)
        const whFilter = (window.currentInvoicesWarehouseFilter && window.currentInvoicesWarehouseFilter !== 'all') ? window.currentInvoicesWarehouseFilter : null;
        const cleanSearch = searchPartner ? cleanAr(searchPartner) : '';
        let matchingSet = null;
        let matchingAccountNames = null;

        if (searchPartner) {
            matchingAccountNames = accounts.filter(acc => {
                const nameMatch = acc.name && cleanAr(acc.name).includes(cleanSearch);
                const codeMatch = acc.code && acc.code.toString().toLowerCase().includes(searchPartner);
                const phoneMatch = (acc.mobile && acc.mobile.toString().includes(searchPartner)) || (acc.landline && acc.landline.toString().includes(searchPartner));
                return nameMatch || codeMatch || phoneMatch;
            }).map(acc => cleanAr(acc.name));
            matchingSet = new Set(matchingAccountNames);
        }

        const cleanProdQ = searchProduct ? cleanAr(searchProduct) : '';

        if (whFilter || searchId || searchPartner || cleanProdQ) {
            rawData = rawData.filter(t => {
                if (!t) return false;
                if (whFilter && (t.warehouse || 'المخزن الرئيسي') !== whFilter) return false;
                if (searchId) {
                    const rawMatch = t.invoiceId && t.invoiceId.toString().toLowerCase().includes(searchId);
                    const seqVal = (typeof getInvoiceTaxReceiptSeq === 'function') ? getInvoiceTaxReceiptSeq(t) : (t.taxInvoiceSeq || t.dailySeq);
                    const taxMatch = seqVal && String(seqVal).toLowerCase().includes(searchId);
                    if (!rawMatch && !taxMatch) return false;
                }

                if (cleanProdQ && (!t.product || !cleanAr(t.product).includes(cleanProdQ))) return false;

                if (searchPartner) {
                    if (!t.partner) return false;
                    const pName = cleanAr(t.partner);
                    let partnerMatched = pName.includes(cleanSearch) || matchingSet.has(pName);
                    if (!partnerMatched) {
                        for (let mIdx = 0; mIdx < matchingAccountNames.length; mIdx++) {
                            const m = matchingAccountNames[mIdx];
                            if (pName.includes(m) || m.includes(pName)) {
                                partnerMatched = true;
                                break;
                            }
                        }
                    }
                    if (!partnerMatched) return false;
                }

                return true;
            });
        }

        let finalData = [];

        if (currentInvoicesView === 'operation') {
            finalData = getGroupedTransactions(rawData);
        } else {
            // عرض الأصناف تفصيلياً - نستبعد سجلات الرأس الفارغة (مثل رأس التسوية) لمنع التكرار
            finalData = rawData.filter(t => t.product || t.type.includes('قبض') || t.type.includes('صرف'));
        }

        // تطبيق فلترة طريقة السداد بدقة بعد التجميع (نقدي / آجل / الكل)
        if (searchMethod !== 'all') {
            if (searchMethod === 'cash') {
                finalData = finalData.filter(t => {
                    const m = ((t.method || t.paymentMethod || '') + '').toLowerCase();
                    const isCreditMethod = m.includes('آجل') || m.includes('اجل') || m.includes('credit') || m.includes('تقسيط') || m.includes('ذمم');
                    const hasRemaining = (parseFloat(t.remaining) || 0) > 0.001;
                    // الفاتورة النقدية: ليست بطريقة آجل وليس عليها أي متبقي
                    return !isCreditMethod && !hasRemaining;
                });
            } else if (searchMethod === 'credit') {
                finalData = finalData.filter(t => {
                    const m = ((t.method || t.paymentMethod || '') + '').toLowerCase();
                    const isCreditMethod = m.includes('آجل') || m.includes('اجل') || m.includes('credit') || m.includes('تقسيط') || m.includes('ذمم');
                    const hasRemaining = (parseFloat(t.remaining) || 0) > 0.001;
                    // الفاتورة الآجلة: طريقة دفعها آجل أو عليها متبقي
                    return isCreditMethod || hasRemaining;
                });
            }
        }

        finalData.reverse(); // عرض الأحدث أولاً

        // ⇅ تطبيق الفرز التفاعلي الذكي على كامل القائمة المفلترة قبل حد العرض (Pagination)
        _updateInvoicesSortIcons();
        const invSortSt = window.invoicesSortState;
        if (invSortSt && invSortSt.key && (invSortSt.dir === 'desc' || invSortSt.dir === 'asc')) {
            const mult = invSortSt.dir === 'desc' ? -1 : 1;
            const extractInvNum = (val) => {
                const s = String(val || '').trim();
                const m = s.match(/(\d+)(?!.*\d)/);
                return m ? parseInt(m[1], 10) : 0;
            };
            const getEffProfit = (t) => {
                const rawP = parseFloat(t && t.profit) || 0;
                if (t && t.type && t.type.includes('مرتجع بيع')) return rawP > 0 ? -rawP : rawP;
                if (t && t.type && (t.type.includes('مرتجع شراء') || t.type.includes('شراء') || t.type.includes('تسوية') || t.type.includes('قبض') || t.type.includes('صرف') || t.type.includes('تحويل'))) return 0;
                return rawP;
            };
            const getEffPaid = (t) => {
                if (t && t.type && t.type.includes('تحويل')) {
                    return t.transferStatus === 'rejected' ? 0 : (parseFloat(t.total || t.price || 0) || 0);
                }
                return t && t.paid !== undefined ? (parseFloat(t.paid) || 0) : (parseFloat(t && (t.total || t.price) || 0) || 0);
            };
            const getEffRem = (t) => {
                if (t && t.type && t.type.includes('تحويل') && t.transferStatus === 'rejected') return 0;
                return t && t.remaining !== undefined ? (parseFloat(t.remaining) || 0) : 0;
            };
            const getInvoiceSortTimestamp = (t) => {
                if (!t) return 0;
                const toEnDigits = (str) => String(str || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
                const rawDateStr = toEnDigits(t.date || '');
                let y = 0, mo = 0, d = 0;

                // 1. استخراج التاريخ (YYYY-MM-DD) من dateISO أو من date
                const isoStr = toEnDigits(t.dateISO || '').trim();
                let mIso = isoStr.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
                if (mIso) {
                    y = parseInt(mIso[1], 10); mo = parseInt(mIso[2], 10); d = parseInt(mIso[3], 10);
                } else {
                    const mYmd = rawDateStr.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
                    const mDmy = rawDateStr.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
                    if (mYmd) {
                        y = parseInt(mYmd[1], 10); mo = parseInt(mYmd[2], 10); d = parseInt(mYmd[3], 10);
                    } else if (mDmy) {
                        d = parseInt(mDmy[1], 10); mo = parseInt(mDmy[2], 10); y = parseInt(mDmy[3], 10);
                    }
                }

                // 2. استخراج الوقت بدقة الثواني وتحويله لنظام 24 ساعة (من date أولاً ثم timeISO ثم time)
                let hh = 0, mm = 0, ss = 0;
                const timeSources = [rawDateStr, toEnDigits(t.timeISO || ''), toEnDigits(t.time || '')];
                for (let i = 0; i < timeSources.length; i++) {
                    const src = timeSources[i];
                    if (!src) continue;
                    const tm = src.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(ص|م|AM|PM|am|pm)?/);
                    if (tm) {
                        hh = parseInt(tm[1], 10) || 0;
                        mm = parseInt(tm[2], 10) || 0;
                        ss = parseInt(tm[3], 10) || 0;
                        const period = (tm[4] || '').toLowerCase();
                        if ((period === 'م' || period === 'pm') && hh < 12) hh += 12;
                        if ((period === 'ص' || period === 'am') && hh === 12) hh = 0;
                        break;
                    }
                }

                if (y > 0 && mo > 0 && d > 0) {
                    return new Date(y, mo - 1, d, hh, mm, ss).getTime();
                }
                const parsed = Date.parse(rawDateStr);
                return isNaN(parsed) ? 0 : parsed;
            };

            finalData.sort((a, b) => {
                let cmp = 0;
                if (invSortSt.key === 'invoiceId') {
                    cmp = extractInvNum(a && a.invoiceId) - extractInvNum(b && b.invoiceId);
                    if (cmp === 0) cmp = String((a && a.invoiceId) || '').localeCompare(String((b && b.invoiceId) || ''));
                } else if (invSortSt.key === 'date') {
                    cmp = getInvoiceSortTimestamp(a) - getInvoiceSortTimestamp(b);
                    if (cmp === 0) cmp = (Number(a && a.id) || 0) - (Number(b && b.id) || 0);
                } else if (invSortSt.key === 'type') {
                    cmp = String((a && a.type) || '').localeCompare(String((b && b.type) || ''), 'ar');
                } else if (invSortSt.key === 'profit') {
                    cmp = getEffProfit(a) - getEffProfit(b);
                } else if (invSortSt.key === 'paid') {
                    cmp = getEffPaid(a) - getEffPaid(b);
                } else if (invSortSt.key === 'remaining') {
                    cmp = getEffRem(a) - getEffRem(b);
                } else if (invSortSt.key === 'total') {
                    cmp = (parseFloat(a && (a.total || a.price) || 0) || 0) - (parseFloat(b && (b.total || b.price) || 0) || 0);
                }
                if (cmp !== 0) return cmp * mult;
                const tsDiff = getInvoiceSortTimestamp(b) - getInvoiceSortTimestamp(a);
                if (tsDiff !== 0) return tsDiff;
                return (Number(b && b.id) || 0) - (Number(a && a.id) || 0);
            });
        }

        // 🆕 حساب الإجماليات للشريط الملخص

        let sumTotal = 0, sumPaid = 0, sumDebt = 0, sumProfit = 0;

        finalData.forEach(t => {
            const isRejectedTransfer = t.type && t.type.includes('تحويل') && t.transferStatus === 'rejected';
            if (isRejectedTransfer) {
                // التحويلات المرفوضة ملغاة ولا تدخل في إجماليات الفواتير المحاسبية
                return;
            }

            sumTotal += (parseFloat(t.total) || 0);

            sumPaid += (parseFloat(t.paid) || 0);

            sumDebt += (parseFloat(t.remaining) || 0);

            // حساب وتخصيص الربح الصافي بما يشمل خصم مرتجع البيع بالسالب
            const rawP = parseFloat(t.profit) || 0;
            if (t.type && t.type.includes('مرتجع بيع')) {
                sumProfit += (rawP > 0 ? -rawP : rawP);
            } else if (t.type && !t.type.includes('مرتجع') && !t.type.includes('شراء') && !t.type.includes('تسوية') && !t.type.includes('قبض') && !t.type.includes('صرف') && !t.type.includes('تحويل')) {
                sumProfit += rawP;
            }

        });

        const totalMatchingInvoices = sqlPageMeta ? sqlPageMeta.totalInvoices : finalData.length;
        const totalPages = sqlPageMeta ? sqlPageMeta.totalPages : Math.max(1, Math.ceil(finalData.length / pageSize));
        const activePage = Math.min(currentPage, totalPages);
        window.invoicesCurrentPage = activePage;

        const displayedInvoices = sqlPageMeta
            ? finalData
            : finalData.slice((activePage - 1) * pageSize, activePage * pageSize);

        const hasPagination = totalPages > 1 || totalMatchingInvoices > pageSize;

        if (sqlSummaryStats && sqlPageMeta && totalPages > 1) {
            sumTotal = parseFloat(sqlSummaryStats.sumTotal) || sumTotal;
            sumPaid = parseFloat(sqlSummaryStats.sumPaid) || sumPaid;
            sumDebt = parseFloat(sqlSummaryStats.sumRemaining) || sumDebt;
            sumProfit = parseFloat(sqlSummaryStats.sumProfit) || sumProfit;
        }

        if (document.getElementById('invSumCount')) {
            document.getElementById('invSumCount').innerHTML = totalPages > 1
                ? `${totalMatchingInvoices} <small style="font-size:0.7rem; opacity:0.85;">(صفحة ${activePage}/${totalPages})</small>`
                : totalMatchingInvoices;
        }

        if (document.getElementById('invSumTotal')) document.getElementById('invSumTotal').innerText = sumTotal.toFixed(2);

        if (document.getElementById('invSumPaid')) document.getElementById('invSumPaid').innerText = sumPaid.toFixed(2);

        if (document.getElementById('invSumDebt')) document.getElementById('invSumDebt').innerText = sumDebt.toFixed(2);

        if (document.getElementById('invSumProfit')) document.getElementById('invSumProfit').innerText = sumProfit.toFixed(2);

        // إخفاء/إظهار كارت الأرباح وعمود الأرباح برمجياً وبهدوء تام بدون أي نوافذ تنبيه منبثقة
        const hasProfitPerm = (typeof hasPermission === 'function') ? hasPermission('general_profits') : true;

        const profitCard = document.getElementById('invProfitCard');
        if (profitCard) profitCard.style.display = hasProfitPerm ? 'flex' : 'none';

        // تحديث استايلات الأعمدة (بدون المساس بمصفوفة تخصيص الأعمدة المحفوظة)
        updateInvoicesTableStyles();

        // تنظيف أي ستايلات display مضمنة قديمة على الرؤوس لضمان سيادة قواعد CSS العامة
        const invHeadCells = document.querySelectorAll('#invoicesMainTable thead th');
        invHeadCells.forEach((th) => {
            th.style.display = '';
        });

        let rowsHtml = '';
        displayedInvoices.forEach((t) => {
            const isSelected = (selectedInvoiceIndex === t.originalIndex);

            // حساب وتنسيق عرض الربح للمرتجعات في الجدول بالسالب وباللون المناسب
            const rawProfit = parseFloat(t.profit) || 0;
            let displayProfit = rawProfit;
            if (t.type && t.type.includes('مرتجع بيع')) {
                displayProfit = rawProfit > 0 ? -rawProfit : rawProfit;
            } else if (t.type && (t.type.includes('مرتجع شراء') || t.type.includes('شراء') || t.type.includes('تسوية') || t.type.includes('قبض') || t.type.includes('صرف') || t.type.includes('تحويل'))) {
                displayProfit = 0;
            }

            const profitText = (t.profit !== undefined && t.profit !== '-') ? displayProfit.toFixed(2) : '-';
            const profitColor = displayProfit < 0 ? '#ef4444' : (displayProfit > 0 ? '#10b981' : '#64748b');

            const warehouse = t.warehouse || 'المخزن الرئيسي';

            let displayProduct = '';

            const isFinancial = t.type.includes('قبض') || t.type.includes('صرف');
            const isSalesOrPurchase = t.type.includes('بيع') || t.type.includes('شراء') || t.type.includes('مبيعات') || t.type.includes('مشتريات');

            const esc = (typeof escapeHtml === 'function') ? escapeHtml : (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

            if (currentInvoicesView === 'operation') {

                if (isFinancial) {

                    displayProduct = `<div title="حركة نقدية لـ: ${esc(t.partner || '-')}"><b>${esc(t.partner || '-')}</b> (حركة نقدية) • <small style="color:#888;">${esc(t.product !== 'أخرى' ? t.product : 'صرف/قبض نقدية')}</small> <button class="tool-btn" style="padding: 2px 6px; font-size: 0.7rem; background: #8e44ad; color:white; border-radius:10px; margin: 0; line-height: 1;" onclick="viewInvoiceItems('${esc(t.invoiceId || -1)}', '${esc(t.type || '')}', false, '${esc(t.id || '')}')">📄 السند</button></div>`;

                } else {

                    displayProduct = `<div title="فاتورة رقم #${esc(t.invoiceId)} - اضغط على زر التفاصيل لرؤية الأصناف" style="display: flex; align-items: center; justify-content: center; gap: 6px; flex-wrap: wrap;"><b>${esc(t.partner || '-')}</b> (عدد ${t.itemsCount} أصناف) <button class="tool-btn" style="padding: 2px 6px; font-size: 0.7rem; background: #9b59b6; color:white; border-radius:10px; margin: 0; line-height: 1;" onclick="viewInvoiceItems('${esc(t.invoiceId || -1)}', '${esc(t.type || '')}', false, '${esc(t.id || '')}')">📄 التفاصيل</button></div>`;

                }

            } else {

                const hoverTitle = `الصنف: ${esc(t.product || '-')}\nالكمية: ${t.qty || 0}\nالسعر: ${t.price || 0}\nالإجمالي: ${t.total || 0}\nالمخزن: ${esc(t.warehouse || '-')}`;

                displayProduct = `<span title="${hoverTitle}" style="cursor:help; border-bottom:1px dotted #aaa;">${esc(t.product || '-')} ${(!isFinancial && t.qty) ? '(x' + t.qty + ')' : ''}</span>`;

            }

            const isRejectedTransfer = t.type && t.type.includes('تحويل') && t.transferStatus === 'rejected';

            const totalTextFinal = (t.total || t.price || 0);

            let paid = (t.paid !== undefined) ? (typeof t.paid === 'number' ? t.paid.toFixed(2) : t.paid) : parseFloat(totalTextFinal || 0).toFixed(2);

            let remaining = (t.remaining !== undefined) ? (typeof t.remaining === 'number' ? t.remaining.toFixed(2) : t.remaining) : 0;

            // إذا كانت العملية تحويلاً مخزنياً، نفترض أنها مدفوعة بالكامل (عملية داخلية) حتى لا تظهر في مديونية الفواتير
            if (t.type.includes('تحويل')) {
                if (isRejectedTransfer) {
                    paid = '-';
                    remaining = '-';
                } else {
                    paid = parseFloat(totalTextFinal || 0).toFixed(2);
                }
            }

            const isV = (idx) => {
                if (idx === 5 && !hasProfitPerm) return false;
                return invoicesColumnVisibility[idx] !== false;
            };

            const displayTotalHtml = isRejectedTransfer
                ? `<span style="text-decoration:line-through; color:#94a3b8; font-weight:normal;">${parseFloat(totalTextFinal || 0).toFixed(2)}</span> <span style="color:#dc2626; font-size:0.75rem; font-weight:900;">(ملغي)</span>`
                : parseFloat(totalTextFinal || 0).toFixed(2);

            rowsHtml += `
                    <tr class="${isSelected ? 'selected-row' : ''}" style="${isRejectedTransfer ? 'background:#fff5f5; opacity:0.85;' : ''}" data-orig-index="${t.originalIndex}" data-invoice-id="${esc(t.invoiceId || '')}" data-invoice-type="${esc(t.type || '')}" data-tx-id="${esc(t.id || '')}" onclick="selectInvoiceRow(${t.originalIndex}, this, '${esc(t.invoiceId || '')}', '${esc(t.type || '')}', '${esc(t.id || '')}')" ondblclick="if(window.viewSelectedInvoice) window.viewSelectedInvoice();">
                        <td class="col-inv-0" style="${isV(0) ? '' : 'display:none;'}"><input type="radio" name="invRad" ${isSelected ? 'checked' : ''}></td>
                        <td class="col-inv-1" style="${isV(1) ? '' : 'display:none;'}">
                            <div style="display:flex; flex-direction:row; gap:4px; align-items:center; justify-content:center; flex-wrap:wrap;">
                                <span style="background:rgba(0,0,0,0.05); padding:2px 5px; border-radius:4px; font-weight:bold; font-size:0.75rem;" title="رقم الفاتورة: #${t.invoiceId || '-'}">
                                    #${t.invoiceId || '-'}
                                    ${t.is_returned ? '<span title="تم الإرجاع" style="color:#ef4444; margin-right:2px;">↩️</span>' : ''}
                                </span>
                                ${isRejectedTransfer ? '<span style="background:#fee2e2; color:#b91c1c; border:1px solid #fca5a5; padding:1px 5px; font-size:0.7rem; border-radius:4px; font-weight:900;">ملغي ❌</span>' : ''}
                                ${isSalesOrPurchase ? (() => {
                    const m = (t.method || '').toLowerCase();
                    const isCreditMethod = m.includes('آجل') || m.includes('اجل') || m.includes('ذمم') || m.includes('credit') || m.includes('تقسيط');
                    let bText = 'مدفوع';
                    let bClass = 'status-paid';
                    if (isCreditMethod) {
                        if (remaining <= 0) {
                            bText = 'آجل (مسدد)';
                            bClass = 'status-paid';
                        } else if (paid > 0) {
                            bText = 'آجل (جزئي)';
                            bClass = 'status-partial';
                        } else {
                            bText = 'آجل';
                            bClass = 'status-debt';
                        }
                    } else {
                        if (remaining <= 0) {
                            bText = 'مدفوع';
                            bClass = 'status-paid';
                        } else if (paid > 0) {
                            bText = 'جزئي';
                            bClass = 'status-partial';
                        } else {
                            bText = 'آجل';
                            bClass = 'status-debt';
                        }
                    }
                    return `<span class="${bClass}" style="padding: 1px 5px; font-size: 0.7rem; border-radius: 4px; font-weight: 800;">${bText}</span>`;
                })() : ''}
                            </div>
                        </td>
                        <td class="col-inv-15" style="text-align:center; ${isV(15) ? '' : 'display:none;'}">
                            ${typeof getInvoiceReceiptBadgeHtml === 'function' ? getInvoiceReceiptBadgeHtml(t) : ((t.taxInvoiceSeq || t.dailySeq) ? `<span style="background:#dcfce7; color:#15803d; border:1px solid #86efac; border-radius:6px; padding:2px 8px; font-size:0.8rem; font-weight:900;" title="رقم الإيصال اليومي">#${t.taxInvoiceSeq || t.dailySeq}</span>` : '<span style="color:#94a3b8; font-size:0.85rem;">-</span>')}
                        </td>
                        <td class="col-inv-2" style="${isV(2) ? '' : 'display:none;'}">${t.date}</td>
                        <td class="col-inv-3" style="text-align: center; ${isV(3) ? '' : 'display:none;'}">
                            ${(() => {
                    const type = t.type || '';
                    if (type.includes('مرتجع') && (type.includes('بيع') || type.includes('مبيعات'))) {
                        return `<span class="stock-badge badge-return-sale" title="مرتجع مبيعات">↩️ مرتجع بيع</span>`;
                    } else if (type.includes('مرتجع') && (type.includes('شراء') || type.includes('مشتريات'))) {
                        return `<span class="stock-badge badge-return-purchase" title="مرتجع مشتريات">🔄 مرتجع شراء</span>`;
                    } else if (type.includes('بيع') || type.includes('مبيعات')) {
                        return `<span class="stock-badge badge-sale" title="فاتورة مبيعات">🛒 فاتورة بيع</span>`;
                    } else if (type.includes('شراء') || type.includes('مشتريات')) {
                        return `<span class="stock-badge badge-purchase" title="فاتورة مشتريات وتوريد بضاعة">📦 فاتورة شراء</span>`;
                    } else if (type.includes('قبض')) {
                        return `<span class="stock-badge badge-receipt" title="سند قبض نقدية">💵 سند قبض</span>`;
                    } else if (type.includes('صرف')) {
                        return `<span class="stock-badge badge-disburse" title="سند صرف نقدية">💸 سند صرف</span>`;
                    } else if (type.includes('تحويل')) {
                        if (t.transferStatus === 'pending') {
                            return `<span class="stock-badge badge-transfer" style="background:#fef3c7 !important; color:#92400e !important; border:1px solid #fde68a !important;" title="تحويل مخزني معلق بانتظار الاستلام">🚚 تحويل (معلق ⏳)</span>`;
                        } else if (t.transferStatus === 'rejected') {
                            return `<span class="stock-badge badge-transfer" style="background:#fee2e2 !important; color:#991b1b !important; border:1.5px solid #f87171 !important; font-weight:900;" title="تحويل مخزني مرفوض وملغي - لم تنفذ العملية">❌ تحويل (مرفوض / ملغي)</span>`;
                        }
                        return `<span class="stock-badge badge-transfer" title="تحويل مخزني مستلم">🚚 تحويل (مستلم ✅)</span>`;
                    } else if (type.includes('تسوية')) {
                        return `<span class="stock-badge badge-adj" title="تسوية مخزنية">⚖️ تسوية مخزنية</span>`;
                    }
                    return `<span class="stock-badge" style="background:#f1f5f9; color:#334155; border-color:#cbd5e1;">${type}</span>`;
                })()}
                        </td>
                        <td class="col-inv-4" style="font-weight:bold; ${isV(4) ? '' : 'display:none;'}">${displayProduct}</td>
                        <td class="col-inv-5" style="color:${profitColor}; font-weight:bold; ${isV(5) ? '' : 'display:none;'}">${profitText}</td>
                        <td class="col-inv-6" style="${isV(6) ? '' : 'display:none;'}">
                            <span style="font-weight:800; color:#1e293b; font-size:0.83rem;">🏢 ${warehouse}</span>
                        </td>
                        <td class="col-inv-14" style="text-align:center; ${isV(14) ? '' : 'display:none;'}">
                            ${getTerminalBadgeHtml(t)}
                        </td>
                        <td class="col-inv-8" style="color:${isRejectedTransfer ? '#94a3b8' : 'blue'}; font-weight:bold; ${isV(8) ? '' : 'display:none;'}">${paid}</td>
                        <td class="col-inv-9" style="color:${isRejectedTransfer ? '#94a3b8' : 'red'}; font-weight:bold; ${isV(9) ? '' : 'display:none;'}">${remaining}</td>
                        <td class="col-inv-7" style="font-weight:bold; color:${isRejectedTransfer ? '#94a3b8' : 'var(--main-blue)'}; ${isV(7) ? '' : 'display:none;'}">${displayTotalHtml}</td>
                        <td class="col-inv-10" style="${isV(10) ? '' : 'display:none;'}">${esc(t.partner || '-')}</td>
                        <td class="col-inv-11" style="font-size:0.8rem; ${isV(11) ? '' : 'display:none;'}">${esc(t.user || t.cashier || t.userName || t.user_name || t.createdBy || '-')}</td>
                        <td class="col-inv-12" style="font-size:0.8rem; color: #888; ${isV(12) ? '' : 'display:none;'}">${esc(t.editDate || '-')}</td>
                        <td class="col-inv-13" style="${isV(13) ? '' : 'display:none;'}">${esc(t.notes || '-')}</td>
                    </tr>
                `;
        });

        if (hasPagination) {
            const startIdx = totalMatchingInvoices === 0 ? 0 : ((activePage - 1) * pageSize) + 1;
            const endIdx = Math.min(totalMatchingInvoices, startIdx + displayedInvoices.length - 1);
            const prevDisabled = activePage <= 1 ? 'disabled style="opacity:0.45; cursor:not-allowed; background:#e2e8f0; color:#64748b; border:none; padding:7px 14px; border-radius:8px; font-weight:800; font-family:\'Cairo\', sans-serif;"' : 'style="background: linear-gradient(135deg, #059669, #047857); color: white; border: none; padding: 7px 16px; border-radius: 8px; font-weight: 800; cursor: pointer; font-family:\'Cairo\', sans-serif;"';
            const nextDisabled = activePage >= totalPages ? 'disabled style="opacity:0.45; cursor:not-allowed; background:#e2e8f0; color:#64748b; border:none; padding:7px 14px; border-radius:8px; font-weight:800; font-family:\'Cairo\', sans-serif;"' : 'style="background: linear-gradient(135deg, #059669, #047857); color: white; border: none; padding: 7px 16px; border-radius: 8px; font-weight: 800; cursor: pointer; font-family:\'Cairo\', sans-serif;"';

            rowsHtml += `
                    <tr id="invoicesPaginationRow" style="background: linear-gradient(135deg, #f8fafc, #f1f5f9); text-align: center;">
                        <td colspan="15" style="padding: 14px 16px; border-top: 2px solid #cbd5e1;">
                            <div style="display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap;">
                                <span style="font-weight: 800; color: #334155; font-size: 0.88rem;">
                                    📄 عرض <strong style="color: #059669;">${startIdx}–${endIdx}</strong> من إجمالي <strong style="color: #0f172a;">${totalMatchingInvoices}</strong> فاتورة
                                </span>
                                <button type="button" onclick="goToInvoicesPage(1)" ${prevDisabled}>⏮️ الأولى</button>
                                <button type="button" onclick="goToInvoicesPage(${activePage - 1})" ${prevDisabled}>▶️ السابق</button>
                                <span style="background: #ffffff; border: 1.5px solid #cbd5e1; color: #0f172a; padding: 6px 14px; border-radius: 8px; font-weight: 900; font-size: 0.88rem;">
                                    صفحة ${activePage} من ${totalPages}
                                </span>
                                <button type="button" onclick="goToInvoicesPage(${activePage + 1})" ${nextDisabled}>التالي ◀️</button>
                                <button type="button" onclick="goToInvoicesPage(${totalPages})" ${nextDisabled}>الأخيرة ⏭️</button>
                                <select onchange="changeInvoicesPageSize(this.value)" style="padding: 6px 10px; border-radius: 8px; border: 1.5px solid #cbd5e1; font-weight: 800; font-family: 'Cairo', sans-serif; background: #ffffff; color: #0f172a; cursor: pointer;">
                                    <option value="50" ${pageSize === 50 ? 'selected' : ''}>50 فاتورة / صفحة</option>
                                    <option value="100" ${pageSize === 100 ? 'selected' : ''}>100 فاتورة / صفحة</option>
                                </select>
                            </div>
                        </td>
                    </tr>`;
        }

        tbody.innerHTML = rowsHtml || '<tr><td colspan="13" style="text-align:center; padding:20px;">لا توجد بيانات تطابق البحث</td></tr>';
    } finally {
        if (showLoader && typeof window.hideSectionLoader === 'function') {
            window.hideSectionLoader();
        }
    }
}

// دالة لعرض تفاصيل الفاتورة في تنبيه أو نافذة
async function viewInvoiceItems(invoiceId, type = '', autoPrint = false, optTxId = '') {
    if (!checkPermission('docs_view')) return;

    // تحديد فئة المعاملة المطلوبة لتجنب خلط السندات والفواتير التي تحمل نفس المعرّف
    let category = '';
    if (type) {
        const typeClean = String(type);
        if (typeClean.includes('مرتجع بيع') || typeClean.includes('مرتجع مبيعات') || typeClean === 'sales-return' || typeClean === 'sale_return') category = 'return_sales';
        else if (typeClean.includes('مرتجع شراء') || typeClean.includes('مرتجع مشتريات') || typeClean === 'purchase-return' || typeClean === 'purchase_return') category = 'return_purchase';
        else if (typeClean.includes('بيع') || typeClean.includes('مبيعات')) category = 'sales';
        else if (typeClean.includes('شراء') || typeClean.includes('مشتريات')) category = 'purchase';
        else if (typeClean.includes('قبض')) category = 'receipt';
        else if (typeClean.includes('صرف') || typeClean.includes('دفع')) category = 'disbursement';
        else if (typeClean.includes('تسوية') || typeClean.includes('جرد')) category = 'adjustment';
        else if (typeClean.includes('تحويل')) category = 'transfer';
    }

    const poolMemEarly = (typeof transactions !== 'undefined' && Array.isArray(transactions)) ? transactions : (window.transactions || []);
    if (!category && (optTxId || invoiceId)) {
        const sId = String(invoiceId || '').trim();
        const sTxId = String(optTxId || '').trim();
        const sampleTx = poolMemEarly.find(t => t && ((sTxId && String(t.id) === sTxId) || (sId && String(t.invoiceId) === sId)));
        if (sampleTx && sampleTx.type) {
            const sType = String(sampleTx.type);
            if (sType.includes('قبض')) category = 'receipt';
            else if (sType.includes('صرف') || sType.includes('دفع')) category = 'disbursement';
            else if (sType.includes('تحويل')) category = 'transfer';
            else if (sType.includes('تسوية') || sType.includes('جرد')) category = 'adjustment';
        }
    }

    // 💵 توجيه مباشر لسندات القبض والصرف لنافذتها المخصصة لمنع جلب أي أصناف بضاعة نهائياً
    if (category === 'receipt' || category === 'disbursement') {
        let vTx = poolMemEarly.find(t => t && ((optTxId && String(t.id) === String(optTxId)) || (String(t.invoiceId) === String(invoiceId) && (category === 'receipt' ? (String(t.type || '').includes('قبض') || String(t.type || '') === 'receipt') : (String(t.type || '').includes('صرف') || String(t.type || '').includes('دفع'))))));
        if (!vTx && window.BayanSQLite && typeof window.BayanSQLite.getInvoiceFullDetails === 'function') {
            vTx = window.BayanSQLite.getInvoiceFullDetails(invoiceId, category === 'receipt' ? 'سند قبض' : 'سند صرف', optTxId);
        }
        if (vTx && typeof window.renderFinancialVoucherModal === 'function') {
            return window.renderFinancialVoucherModal(vTx, autoPrint);
        } else {
            if (typeof showCustomAlert === 'function') {
                showCustomAlert({
                    type: 'warning',
                    titleText: '⚠️ تنبيه',
                    msg: `لم يتم العثور على بيانات السند المالي رقم (#${invoiceId || optTxId}).`
                });
            } else if (typeof showToast === 'function') {
                showToast('لم يتم العثور على بيانات السند المالي', 'warning');
            }
            return;
        }
    }

    // استخراج سطور الفاتورة من مصفوفة الذاكرة الحية (التي يعرض منها الجدول الخارجي) أولاً
    const poolMem = (typeof transactions !== 'undefined' && Array.isArray(transactions)) ? transactions : (window.transactions || []);
    const memItems = poolMem.filter(t => {
        if (!t) return false;
        const hasInvId = t.invoiceId != null && t.invoiceId !== '';
        const matchInv = hasInvId ? (String(t.invoiceId) === String(invoiceId)) : (String(t.id) === String(invoiceId));
        if (!matchInv) return false;
        if (category) {
            const tType = String(t.type || '');
            if (category === 'return_sales') return tType.includes('مرتجع بيع') || tType.includes('مرتجع مبيعات');
            if (category === 'return_purchase') return tType.includes('مرتجع شراء') || tType.includes('مرتجع مشتريات');
            if (category === 'sales') return (tType.includes('بيع') || tType.includes('مبيعات')) && !tType.includes('مرتجع');
            if (category === 'purchase') return (tType.includes('شراء') || tType.includes('مشتريات')) && !tType.includes('مرتجع');
            if (category === 'adjustment') return tType.includes('تسوية') || tType.includes('جرد');
            if (category === 'transfer') return tType.includes('تحويل');
        }
        return true;
    });

    // ⚡ استدعاء بنود الفاتورة مباشرة من SQLite مع حصانة كاملة ضد تداخل المعرفات
    let rawInvoiceItems = [];
    if (window.BayanSQLite && typeof window.BayanSQLite.getInvoiceItems === 'function') {
        rawInvoiceItems = window.BayanSQLite.getInvoiceItems(invoiceId, type, optTxId);
    }

    // مقارنة حصيفة لمنع أي أصناف شبحية من SQLite قد تتجاوز إجمالي الفاتورة الرسمي:
    const memHead = memItems.find(t => t.isInvoiceHead) || memItems[0];
    const memGrandTotal = memHead && parseFloat(memHead.invoiceGrandTotal || 0) > 0 ? parseFloat(memHead.invoiceGrandTotal) : 0;
    if (memItems.length > 0 && memGrandTotal > 0) {
        const memSum = memItems.reduce((sum, it) => sum + (parseFloat(it.total) || (parseFloat(it.qty || 0) * parseFloat(it.price || 0)) || 0), 0);
        const sqlSum = (rawInvoiceItems || []).reduce((sum, it) => sum + (parseFloat(it.total) || (parseFloat(it.qty || 0) * parseFloat(it.price || 0)) || 0), 0);
        if (sqlSum > memGrandTotal + 0.05 && Math.abs(memSum - memGrandTotal) < 0.05) {
            rawInvoiceItems = memItems;
        } else if (Math.abs(memSum - memGrandTotal) < 0.05 && memItems.length <= (rawInvoiceItems ? rawInvoiceItems.length : 0)) {
            rawInvoiceItems = memItems;
        }
    } else if (memItems.length > 0 && (!rawInvoiceItems || rawInvoiceItems.length === 0)) {
        rawInvoiceItems = memItems;
    }
    if (!rawInvoiceItems || rawInvoiceItems.length <= 1) {
        const memItems = (typeof transactions !== 'undefined' ? transactions : []).filter(t => {
            if (!t) return false;
            const hasInvId = t.invoiceId != null && t.invoiceId !== '';
            const matchInv = hasInvId ? (String(t.invoiceId) === String(invoiceId)) : (String(t.id) === String(invoiceId));
            if (!matchInv) return false;
            if (category) {
                const tType = String(t.type || '');
                if (category === 'return_sales') return tType.includes('مرتجع بيع') || tType.includes('مرتجع مبيعات');
                if (category === 'return_purchase') return tType.includes('مرتجع شراء') || tType.includes('مرتجع مشتريات');
                if (category === 'sales') return (tType.includes('بيع') || tType.includes('مبيعات')) && !tType.includes('مرتجع');
                if (category === 'purchase') return (tType.includes('شراء') || tType.includes('مشتريات')) && !tType.includes('مرتجع');
                if (category === 'adjustment') return tType.includes('تسوية') || tType.includes('جرد');
                if (category === 'transfer') return tType.includes('تحويل');
            }
            return true;
        });
        if (memItems.length > (rawInvoiceItems ? rawInvoiceItems.length : 0)) {
            rawInvoiceItems = memItems;
        }
    }
    if ((!rawInvoiceItems || rawInvoiceItems.length <= 1) && typeof window.ensureInvoiceLoaded === 'function') {
        await window.ensureInvoiceLoaded(invoiceId);
        const memItems = (window.transactions || []).filter(t => {
            if (!t) return false;
            const hasInvId = t.invoiceId != null && t.invoiceId !== '';
            const matchInv = hasInvId ? (String(t.invoiceId) === String(invoiceId)) : (String(t.id) === String(invoiceId));
            if (!matchInv) return false;
            if (category) {
                const tType = String(t.type || '');
                if (category === 'return_sales') return tType.includes('مرتجع بيع') || tType.includes('مرتجع مبيعات');
                if (category === 'return_purchase') return tType.includes('مرتجع شراء') || tType.includes('مرتجع مشتريات');
                if (category === 'sales') return (tType.includes('بيع') || tType.includes('مبيعات')) && !tType.includes('مرتجع');
                if (category === 'purchase') return (tType.includes('شراء') || tType.includes('مشتريات')) && !tType.includes('مرتجع');
                if (category === 'adjustment') return tType.includes('تسوية') || tType.includes('جرد');
                if (category === 'transfer') return tType.includes('تحويل');
            }
            return true;
        });
        if (memItems.length > (rawInvoiceItems ? rawInvoiceItems.length : 0)) {
            rawInvoiceItems = memItems;
        }
    }

    // فلترة البنود حسب الفئة المطلوبة إن وجدت
    let invoiceItems = rawInvoiceItems.filter(t => {
        if (!t) return false;
        if (category) {
            const tType = String(t.type || '');
            if (category === 'return_sales') return tType.includes('مرتجع بيع') || tType.includes('مرتجع مبيعات');
            if (category === 'return_purchase') return tType.includes('مرتجع شراء') || tType.includes('مرتجع مشتريات');
            if (category === 'sales') return (tType.includes('بيع') || tType.includes('مبيعات')) && !tType.includes('مرتجع');
            if (category === 'purchase') return (tType.includes('شراء') || tType.includes('مشتريات')) && !tType.includes('مرتجع');
            if (category === 'receipt') return tType.includes('قبض');
            if (category === 'disbursement') return tType.includes('صرف');
            if (category === 'adjustment') return tType.includes('تسوية');
            if (category === 'transfer') return tType.includes('تحويل');
        }
        return true;
    });

    // إذا كانت الفاتورة تجارية، نستبعد حركات المقبوضات والمدفوعات الفردية المرتبطة بها من جدول الأصناف
    if (category === 'sales' || category === 'purchase' || category === 'return_sales' || category === 'return_purchase') {
        invoiceItems = invoiceItems.filter(t => t.type && !t.type.includes('قبض') && !t.type.includes('صرف'));
    }

    if (invoiceItems.length === 0) {
        if (typeof showToast === 'function') showToast('❌ لم يتم العثور على تفاصيل الفاتورة المطلوبة', 'error');
        else if (typeof showCustomAlert === 'function') showCustomAlert({ type: 'error', titleText: '⚠️ تنبيه', msg: 'لم يتم العثور على تفاصيل الفاتورة المطلوبة.' });
        return;
    }

    // 🛡️ سحب رأس الفاتورة بدقة مع مراعاة النوع والمعرف الفريد
    let pool = (typeof transactions !== 'undefined' && Array.isArray(transactions)) ? transactions : (window.transactions || []);
    let headFromPool = pool.find(t => t && ((optTxId && String(t.id) === String(optTxId)) || (String(t.invoiceId) === String(invoiceId) && (!category || (
        (category === 'sales' && (String(t.type).includes('بيع') || String(t.type).includes('مبيعات')) && !String(t.type).includes('مرتجع')) ||
        (category === 'purchase' && (String(t.type).includes('شراء') || String(t.type).includes('مشتريات')) && !String(t.type).includes('مرتجع')) ||
        (category === 'return_sales' && (String(t.type).includes('مرتجع بيع') || String(t.type).includes('مرتجع مبيعات'))) ||
        (category === 'return_purchase' && (String(t.type).includes('مرتجع شراء') || String(t.type).includes('مرتجع مشتريات'))) ||
        (category === 'adjustment' && (String(t.type).includes('تسوية') || String(t.type).includes('جرد'))) ||
        (category === 'transfer' && String(t.type).includes('تحويل'))
    )))) && t.isInvoiceHead);

    let head = headFromPool || invoiceItems.find(t => t.isInvoiceHead) || invoiceItems[0];
    let tx = { ...head };
    tx.id = head.id || optTxId || tx.id;
    tx.invoiceId = invoiceId;
    tx.type = head.type || type || tx.type;
    tx.warehouse = head.warehouse || 'المخزن الرئيسي';
    tx.terminal = head.terminal || 'الجهاز الرئيسي 💻';
    tx.partner = head.partner || head.customer || 'عميل نقدي';
    tx.method = head.method || head.paymentMethod || 'كاش (نقدي)';
    tx.notes = invoiceItems.find(t => t.notes)?.notes || head.notes || tx.notes || '';

    // استخراج بيانات الخصم والإضافات الإجمالية للفاتورة الصريحة فقط (منع تسريب بيانات البند الفردي)
    const invDisc = parseFloat(head.invoiceDiscount != null ? head.invoiceDiscount : (head.discountAmount || 0)) || 0;
    const invDiscType = head.invoiceDiscountType || 'val';
    const invExtra = parseFloat(head.invoiceTax != null ? head.invoiceTax : (head.invoiceExtra != null ? head.invoiceExtra : 0)) || 0;
    const invExtraType = head.invoiceTaxType || head.invoiceExtraType || 'val';
    const invGrandTotal = parseFloat(head.invoiceGrandTotal != null ? head.invoiceGrandTotal : (head.finalTotal != null ? head.finalTotal : (head.grandTotal || 0))) || 0;

    tx.invoiceDiscount = invDisc;
    tx.invoiceDiscountType = invDiscType;
    tx.invoiceTax = invExtra;
    tx.invoiceTaxType = invExtraType;
    tx.invoiceGrandTotal = invGrandTotal;

    // أخذ كافة العناصر التي تحتوي على أصناف فعلية واستبعاد أسطر الهيدر المالي الخالية من اسم الصنف
    let rawItems = invoiceItems.filter(i => {
        const pName = (i.product || i.productName || i.name || '').trim();
        // استبعاد السطر إذا لم يكن يحتوي على اسم صنف وكانت هناك أصناف أخرى حقيقية في الفاتورة
        if (!pName || pName === 'صنف غير محدد') {
            const hasRealProducts = invoiceItems.some(x => (x.product || x.productName || x.name || '').trim());
            if (hasRealProducts) return false;
        }
        return true;
    });

    // 🛡️ درع أمان حاسم: منع تكرار أو تدبيل بنود الفاتورة (Deduplication)
    // إذا تكررت أسطر متطابقة (نفس الصنف والمقاس واللون والكمية والسعر) بسبب تدبيل سابق في الذاكرة أو قاعدة البيانات
    const dedupedRawItems = [];
    const seenItemSignatures = new Map();
    for (const item of rawItems) {
        const pName = (item.product || item.productName || item.name || '').trim().toLowerCase();
        const pSize = (item.size || item.selectedSize || '').trim();
        const pColor = (item.color || item.selectedColor || '').trim();
        const pQty = parseFloat(item.qty != null ? item.qty : (item.quantity || 0)) || 0;
        const pPrice = parseFloat(item.price != null ? item.price : 0) || 0;
        const pBarcode = (item.barcode || item.code || '').trim();
        const sig = `${pBarcode}|${pName}|${pSize}|${pColor}|${pPrice}|${pQty}`;

        const currentSum = dedupedRawItems.reduce((s, it) => s + ((parseFloat(it.qty != null ? it.qty : it.quantity || 0) || 0) * (parseFloat(it.price || 0) || 0)), 0);
        const itemTotalVal = pQty * pPrice;

        if (seenItemSignatures.has(sig)) {
            // إذا كان إجمالي البنود الحالية بإضافة هذا السطر سيتجاوز إجمالي الفاتورة الرسمي: نتجاهل التكرار
            if (invGrandTotal > 0 && (currentSum + itemTotalVal > invGrandTotal + 0.05)) {
                continue;
            }
        }
        seenItemSignatures.set(sig, (seenItemSignatures.get(sig) || 0) + 1);
        dedupedRawItems.push(item);
    }
    rawItems = dedupedRawItems;

    // قراءة بنود الفاتورة بالبيانات الصريحة فقط دون أي تخمين إجباري للخصم أو الإضافة
    tx.items = rawItems.map(i => {
        const qty = parseFloat(i.qty != null ? i.qty : (i.quantity || 0));
        const price = parseFloat(i.price != null ? i.price : (i.costPrice || i.purchasePrice || 0));

        // 🛡️ حصر خصم البند على الخصم الفردي الخاص بالصنف فقط واستبعاد الخصم الموزع للفاتورة
        let disc = 0;
        if (i.itemDiscount != null && parseFloat(i.itemDiscount) > 0) {
            disc = parseFloat(i.itemDiscount);
        } else if (i.discount != null && parseFloat(i.discount) > 0 && !i.distributedDiscount) {
            // التأكد من أنه ليس مجرد خصم موزع من إجمالي الفاتورة
            disc = parseFloat(i.discount);
        }
        const discType = i.discountType || i.itemDiscountType || 'val';
        let addition = parseFloat(i.addition != null ? i.addition : (i.extra != null ? i.extra : 0)) || 0;

        // 🛡️ تصفير أي إضافة أو ضريبة تلقائياً للبند إذا لم تكن الفاتورة محدد بها إضافة/ضريبة صريحة في رأس الفاتورة
        const hasExplicitHeadExtra = (head.invoiceTax != null && parseFloat(head.invoiceTax) > 0) || (head.invoiceExtra != null && parseFloat(head.invoiceExtra) > 0);
        if (!hasExplicitHeadExtra) {
            addition = 0;
        }

        const total = parseFloat(i.total != null ? i.total : (qty * price - disc + addition));
        const lineExpected = qty * price;
        // إذا كان الإجمالي المسجل أكبر بوضوح من حاصل الضرب بسبب خطأ حفظ الفاتورة القديمة، نعتمد الحسبة الطبيعية
        const calculatedTotal = (total > lineExpected + 0.05 && disc === 0 && addition === 0)
            ? lineExpected
            : total;

        return {
            productId: i.productId || null,
            barcode: i.barcode || i.code || '',
            name: i.product || i.productName || i.name || 'صنف غير محدد',
            qty: qty,
            unit: i.unit || '-',
            size: i.size || i.selectedSize || '',
            color: i.color || i.selectedColor || '',
            price: price,
            discount: disc,
            itemDiscount: disc,
            discountType: discType,
            addition: addition,
            extra: addition,
            total: calculatedTotal
        };
    });

    // سحب المدفوع والمتبقي من رأس الفاتورة بشكل صحيح وموثوق
    tx.paid = parseFloat(head.paidAmount != null ? head.paidAmount : (head.paid != null ? head.paid : 0));
    if (isNaN(tx.paid)) tx.paid = 0;

    const headTotal = parseFloat(head.invoiceGrandTotal != null ? head.invoiceGrandTotal : (head.finalTotal != null ? head.finalTotal : (head.grandTotal || head.total || 0))) || 0;
    const isExplicitCredit = (head.method && (head.method.includes('آجل') || head.method.includes('أجل') || head.method.includes('ذمم') || head.method.includes('credit') || head.method.includes('تقسيط')));

    if (head.deferred != null && !isNaN(parseFloat(head.deferred)) && parseFloat(head.deferred) > 0.001) {
        tx.deferred = parseFloat(head.deferred);
    } else if (head.remaining != null && !isNaN(parseFloat(head.remaining)) && parseFloat(head.remaining) > 0.001) {
        tx.deferred = parseFloat(head.remaining);
    } else if (isExplicitCredit) {
        tx.deferred = Math.max(0, headTotal - tx.paid);
    } else {
        tx.deferred = 0;
        if (tx.paid === 0 && headTotal > 0) {
            tx.paid = headTotal; // كاش خالص ومسدد
        }
    }
    tx.remaining = tx.deferred;

    if (typeof window.renderCustomInvoiceModal === 'function') {
        window.renderCustomInvoiceModal(tx, autoPrint);
    } else {
        if (typeof showToast === 'function') showToast("⏳ جاري تحميل واجهة العرض...", "info");
    }
}
window.viewInvoiceItems = viewInvoiceItems;

// ================= وظيفة التعديل الشامل للعمليات (Edit System) =================

window.editTransaction = async function (invId, type, optTxId = '') {
    if (!checkPermission('docs_edit')) return;

    const settings = JSON.parse(getStore('pos_settings') || '{}');
    // التعديل مسموح به مالم يتم تعطيله صراحة
    const canEditHistory = settings.allowHistoryEdit !== false;
    if (!canEditHistory) {
        showToast("🚫 صلاحية تعديل السجل غير مفعلة من الإعدادات", "error");
        return;
    }

    // البحث عن الفاتورة باستخدام الرقم والنوع لضمان الدقة المطلقة وعدم تداخل البيع مع المرتجع
    const typeClean = String(type || '').trim();
    const invIdStr = String(invId ?? '').trim();
    let t = (optTxId ? transactions.find(tx => String(tx.id) === String(optTxId)) : null) ||
        transactions.find(tx => (String(tx.invoiceId) === invIdStr || String(tx.id) === invIdStr) && (typeof window.isMatchingInvoiceType === 'function' ? window.isMatchingInvoiceType(tx.type, typeClean) : true));
    if (!t) {
        t = transactions.find(tx => (String(tx.invoiceId) === invIdStr || String(tx.id) === invIdStr));
    }

    // 🔍 إذا لم تكن الفاتورة محمّلة في ذاكرة الجلسة (مثلاً سند قبض/صرف أو فاتورة أقدم من نافذة الذاكرة)، نجلبها مباشرة من SQLite / DB
    if (!t && typeof db !== 'undefined' && db.transactions) {
        try {
            let dbMatches = [];
            if (optTxId) {
                const byOpt = await db.transactions.get(isNaN(Number(optTxId)) ? optTxId : Number(optTxId));
                if (byOpt) dbMatches.push(byOpt);
            }
            if (!dbMatches.length && invIdStr) {
                const byInvStr = await db.transactions.where('invoiceId').equals(invIdStr).toArray().catch(() => []);
                const byInvNum = !isNaN(Number(invIdStr)) ? await db.transactions.where('invoiceId').equals(Number(invIdStr)).toArray().catch(() => []) : [];
                dbMatches = [...byInvStr, ...byInvNum];
                if (!dbMatches.length) {
                    const byId = await db.transactions.get(isNaN(Number(invIdStr)) ? invIdStr : Number(invIdStr)).catch(() => null);
                    if (byId) dbMatches.push(byId);
                }
            }
            if (dbMatches.length > 0) {
                t = dbMatches.find(tx => typeof window.isMatchingInvoiceType === 'function' ? window.isMatchingInvoiceType(tx.type, typeClean) : true) || dbMatches[0];
                // إضافتها للذاكرة حتى تعمل جميع دوال التعديل والطباعة عليها بسلاسة
                dbMatches.forEach(row => {
                    if (row && !transactions.some(existing => String(existing.id) === String(row.id))) {
                        transactions.push(row);
                    }
                });
            }
        } catch (dbLookupErr) {
            console.warn('[editTransaction] DB fallback lookup warning:', dbLookupErr);
        }
    }

    if (!t) {
        showToast(`⚠️ لم يتم العثور على الفاتورة #${invId}`, "error");
        return;
    }
    const targetType = t.type || typeClean;

    // ⚠️ فاتورة بيع ليها مرتجع غير ملغي: تنبيه قبل فتح التعديل حتى لا يتلخبط المخزون
    // (نفس فحص حارس حذف فاتورة ليها مرتجع، مع فحص SQLite للمرتجعات خارج نافذة الذاكرة)
    let linkedReturnForEdit = null;
    const isSalesInvoiceForEdit = (String(targetType).includes('بيع') || String(targetType).includes('مبيعات')) && !String(targetType).includes('مرتجع');
    const editInvoiceIdForReturnCheck = (t.invoiceId != null && t.invoiceId !== '') ? t.invoiceId : invId;
    if (isSalesInvoiceForEdit && editInvoiceIdForReturnCheck != null && editInvoiceIdForReturnCheck !== '') {
        linkedReturnForEdit = transactions.find(x => x && String(x.originalInvoiceId) === String(editInvoiceIdForReturnCheck) && x.type && String(x.type).includes('مرتجع') && String(x.status || '').toLowerCase() !== 'void') || null;
        if (!linkedReturnForEdit && window.BayanSQLite && typeof window.BayanSQLite.getInvoiceReturns === 'function') {
            try {
                const dbReturns = window.BayanSQLite.getInvoiceReturns(editInvoiceIdForReturnCheck, 'مرتجع بيع') || [];
                linkedReturnForEdit = dbReturns.find(x => x && String(x.status || '').toLowerCase() !== 'void') || null;
            } catch (returnCheckErr) {
                console.warn('[editTransaction] linked return check warning:', returnCheckErr);
            }
        }
    }

    showCustomAlert({

        type: 'question',

        titleText: linkedReturnForEdit ? '⚠️ الفاتورة ليها مرتجع' : '⚠️ تعديل عملية',

        msg: linkedReturnForEdit
            ? 'الفاتورة دي ليها مرتجع، التعديل ممكن يلخبط المخزون. عايز تكمل؟'
            : `هل أنت متأكد من فتح العملية رقم #${invId} للتعديل؟\nسيتم تحميل كافة البيانات في القسم المختص.`,

        showCancel: true,

        confirmText: linkedReturnForEdit ? 'أيوه كمّل' : 'نعم، ابدأ التعديل',

        cancelText: linkedReturnForEdit ? 'إلغاء' : 'تراجع',

        onConfirm: async () => {

            // استخراج سطور الفاتورة من مصفوفة الذاكرة الحية أولاً
            const memItems = (typeof transactions !== 'undefined' ? transactions : []).filter(x => {
                const hasInvId = x.invoiceId != null && x.invoiceId !== '';
                const idMatch = hasInvId ? (String(x.invoiceId) === String(invId)) : (String(x.id) === String(invId));
                if (!idMatch) return false;
                return (typeof window.isMatchingInvoiceType === 'function') ? window.isMatchingInvoiceType(x.type, targetType) : true;
            });

            // جلب كافة بنود الفاتورة بالكامل بدقة برقم الفاتورة ونوعها لمنع ظهور أو سحب أي مرتجع داخل فاتورة البيع أو العكس
            let invItems = [];
            if (window.BayanSQLite && typeof window.BayanSQLite.getInvoiceItems === 'function') {
                invItems = window.BayanSQLite.getInvoiceItems(invId, targetType, optTxId) || [];
            }

            // مقارنة لمنع جلب أصناف شبحية من SQLite قد تتجاوز إجمالي الفاتورة الرسمي
            const memHead = memItems.find(x => x.isInvoiceHead) || memItems[0];
            const memGrandTotal = memHead && parseFloat(memHead.invoiceGrandTotal || 0) > 0 ? parseFloat(memHead.invoiceGrandTotal) : 0;
            if (memItems.length > 0 && memGrandTotal > 0) {
                const memSum = memItems.reduce((sum, it) => sum + (parseFloat(it.total) || (parseFloat(it.qty || 0) * parseFloat(it.price || 0)) || 0), 0);
                const sqlSum = (invItems || []).reduce((sum, it) => sum + (parseFloat(it.total) || (parseFloat(it.qty || 0) * parseFloat(it.price || 0)) || 0), 0);
                if (sqlSum > memGrandTotal + 0.05 && Math.abs(memSum - memGrandTotal) < 0.05) {
                    invItems = memItems;
                } else if (Math.abs(memSum - memGrandTotal) < 0.05 && memItems.length <= invItems.length) {
                    invItems = memItems;
                }
            } else if (memItems.length > 0 && invItems.length === 0) {
                invItems = memItems;
            }
            if (!invItems || invItems.length <= 1) {
                const memItems = transactions.filter(x => {
                    const hasInvId = x.invoiceId != null && x.invoiceId !== '';
                    const idMatch = hasInvId ? (String(x.invoiceId) === String(invId)) : (String(x.id) === String(invId));
                    if (!idMatch) return false;
                    return (typeof window.isMatchingInvoiceType === 'function') ? window.isMatchingInvoiceType(x.type, targetType) : true;
                });
                if (memItems.length > invItems.length) {
                    invItems = memItems;
                }
            }
            if ((!invItems || invItems.length <= 1) && typeof window.ensureInvoiceLoaded === 'function') {
                await window.ensureInvoiceLoaded(invId);
                const memItems = (window.transactions || []).filter(x => {
                    const hasInvId = x.invoiceId != null && x.invoiceId !== '';
                    const idMatch = hasInvId ? (String(x.invoiceId) === String(invId)) : (String(x.id) === String(invId));
                    if (!idMatch) return false;
                    return (typeof window.isMatchingInvoiceType === 'function') ? window.isMatchingInvoiceType(x.type, targetType) : true;
                });
                if (memItems.length > invItems.length) {
                    invItems = memItems;
                }
            }
            const head = invItems.find(x => x && x.isInvoiceHead) || memItems.find(x => x && x.isInvoiceHead) || t || invItems[0] || {};
            const firstItem = invItems[0] || head;
            const pickNum = (...vals) => {
                for (let i = 0; i < vals.length; i++) {
                    if (vals[i] !== undefined && vals[i] !== null && vals[i] !== '') {
                        const n = parseFloat(vals[i]);
                        if (!isNaN(n)) return n;
                    }
                }
                return 0;
            };

            // استخراج أدق البيانات الأصلية للفاتورة مع الرجوع الدائم لسجل الرأس الأصلي عند قراءة البنود من transaction_items
            const partnerName = head.partner || head.customer || head.supplier || head.account || t.partner || firstItem.partner || '';
            const paymentMethod = String(head.method || head.paymentMethod || t.method || t.paymentMethod || firstItem.method || firstItem.paymentMethod || 'نقدي').trim();
            const paidValue = pickNum(head.paidAmount, head.paid, t.paidAmount, t.paid, firstItem.paidAmount, firstItem.paid);
            const discountVal = pickNum(head.invoiceDiscount, t.invoiceDiscount, head.discount, t.discount);
            const discountTypeVal = head.invoiceDiscountType || t.invoiceDiscountType || head.discountType || t.discountType || 'val';
            const taxVal = pickNum(head.invoiceTax, t.invoiceTax, head.tax, t.tax);
            const taxTypeVal = head.invoiceTaxType || t.invoiceTaxType || head.taxType || t.taxType || 'val';
            const notesVal = head.notes || t.notes || firstItem.notes || '';

            // استخراج التاريخ والوقت بدقة كاملة عبر الدالة الموحدة لمنع أي تغيير في تاريخ الفاتورة الأصلي
            const extracted = (typeof window.extractIsoDateAndTimeString === 'function')
                ? window.extractIsoDateAndTimeString(head.date || t.date, head.dateISO || t.dateISO, head.timeISO || t.timeISO)
                : { iso: head.dateISO || t.dateISO || new Date().toLocaleDateString('en-CA'), time: head.timeISO || t.timeISO || new Date().toTimeString().slice(0, 5) };
            const dateVal = extracted.iso;
            const timeVal = extracted.time;

            editingOriginalDate = {
                full: t.date || (dateVal ? `${dateVal} ${timeVal}` : new Date().toLocaleString('ar-EG')),
                iso: dateVal,
                time: timeVal
            };
            window.editingOriginalDate = editingOriginalDate;
            editingInvoiceType = targetType;
            window.editingInvoiceType = targetType;
            window.editingOriginalPartner = partnerName;
            window.editingOriginalMethod = paymentMethod;
            window.editingOriginalUser = t.user || t.cashier || t.userName || t.user_name || t.createdBy || '';
            editingOriginalItems = JSON.parse(JSON.stringify(invItems)); // نسخة أصلية للعكس والمطابقة
            window.editingOriginalItems = editingOriginalItems;

            // 1. تفعيل وضع التعديل (Edit Mode) عالمياً
            isEditMode = true;
            window.isEditMode = true;
            editingInvoiceId = invId;
            window.editingInvoiceId = invId;

            // 2. فتح القسم أولاً لضمان وجود تبويب نشط
            const mainType = targetType || '';
            let section = 'sales';
            let tabSection = 'sales';

            if (mainType.includes('شراء') && !mainType.includes('مرتجع')) {
                section = 'purchase';
                tabSection = 'purchase';
            } else if (mainType.includes('مرتجع بيع')) {
                section = 'sales-return';
                tabSection = 'sales-return';
            } else if (mainType.includes('مرتجع شراء')) {
                section = 'purchase-return';
                tabSection = 'purchase-return';
            } else if (mainType.includes('قبض')) {
                section = 'receipt';
                tabSection = 'receipt';
            } else if (mainType.includes('صرف')) {
                section = 'disbursement';
                tabSection = 'disbursement';
            } else if (mainType.includes('تسوية')) {
                section = 'adjustment';
                tabSection = 'adjustment';
            } else if (mainType.includes('تحويل')) {
                section = 'transfer';
                tabSection = 'inventory';
            }

            // تهيئة حالة التبويب المستهدف مسبقاً لمنع مسح وضع التعديل أو استبدال التاريخ باليوم الحالي
            if (typeof getTabByType === 'function' && typeof tabStates !== 'undefined') {
                const targetTabObj = getTabByType(tabSection);
                if (targetTabObj && tabStates[targetTabObj.id]) {
                    tabStates[targetTabObj.id].isEditMode = true;
                    tabStates[targetTabObj.id].editingInvoiceId = invId;
                    tabStates[targetTabObj.id].editingOriginalDate = editingOriginalDate;
                    tabStates[targetTabObj.id].editingInvoiceType = targetType;
                    tabStates[targetTabObj.id].date = dateVal;
                    tabStates[targetTabObj.id].time = timeVal;
                }
            }

            switchSection(tabSection);

            // 3. حقن وتثبيت البيانات في القسم النشط
            setTimeout(() => {
                const setEditDateTimeInput = (dId, tId, customD, customT) => {
                    const dEl = document.getElementById(dId);
                    if (dEl) {
                        dEl.value = (customD !== undefined) ? customD : dateVal;
                        dEl.removeAttribute('data-touched');
                        if (dEl.dataset) delete dEl.dataset.touched;
                    }
                    const tEl = document.getElementById(tId);
                    if (tEl) {
                        tEl.value = (customT !== undefined) ? customT : timeVal;
                        tEl.removeAttribute('data-touched');
                        if (tEl.dataset) delete tEl.dataset.touched;
                    }
                };

                const applyMatchedPaymentMethod = (selectEl, targetMethod, shouldSelectMethod = true) => {
                    if (!selectEl) return;
                    if (typeof populatePaymentMethodSelects === 'function') populatePaymentMethodSelects();
                    if (selectEl.options.length === 0 && typeof populatePaymentMethodSelects === 'function') {
                        populatePaymentMethodSelects();
                    }
                    const norm = (s) => String(s || '').trim().replace(/[أإآ]/g, 'ا').toLowerCase();
                    const normTarget = norm(targetMethod);
                    const opts = Array.from(selectEl.options);
                    let matchedOpt = opts.find(o => o.value === targetMethod || o.text.trim() === targetMethod)
                        || opts.find(o => norm(o.value) === normTarget || norm(o.text) === normTarget);
                    if (!matchedOpt) {
                        const isCreditTarget = normTarget.includes('اجل') || (typeof window.isTransactionCredit === 'function' && window.isTransactionCredit(targetMethod));
                        if (typeof window.isVodafonePaymentMethod === 'function' && window.isVodafonePaymentMethod(targetMethod)) {
                            matchedOpt = opts.find(o => window.isVodafonePaymentMethod(o.value) || window.isVodafonePaymentMethod(o.text));
                        } else if (isCreditTarget) {
                            matchedOpt = opts.find(o =>
                                o.getAttribute('data-type') === 'credit' ||
                                o.getAttribute('data-id') === 'credit' ||
                                norm(o.value).includes('اجل') ||
                                norm(o.text).includes('اجل')
                            );
                        } else if (normTarget.includes('تحويل') || normTarget.includes('بنك') || normTarget.includes('شيك') || normTarget.includes('فيزا') || normTarget.includes('شبك')) {
                            matchedOpt = opts.find(o => norm(o.value).includes('تحويل') || norm(o.value).includes('بنك') || norm(o.value).includes('شيك') || norm(o.value).includes('فيزا') || norm(o.value).includes('شبك'));
                        } else {
                            matchedOpt = opts.find(o => {
                                const isNon = (typeof window.isNonCashPaymentMethod === 'function') ? window.isNonCashPaymentMethod(o.value) : false;
                                return !isNon && (norm(o.value).includes('نقدي') || norm(o.value).includes('كاش'));
                            });
                        }
                    }
                    if (matchedOpt) {
                        selectEl.value = matchedOpt.value;
                    } else if (!shouldSelectMethod && targetMethod) {
                        selectEl.value = targetMethod;
                    }
                    if (shouldSelectMethod && typeof selectMethod === 'function') selectMethod(selectEl);
                };

                if (section === 'sales') {

                    cart = invItems.filter(x => (x.product || x.productName || x.name)).map(it => {
                        const prodTitle = (it.product || it.productName || it.name || '').trim();
                        const explicitProductId = (it.productId != null && it.productId !== '') ? String(it.productId) : null;
                        const itBarcode = String(it.code || it.barcode || '').trim();
                        const itSize = String(it.selectedSize || it.size || '').trim();
                        const itColor = String(it.selectedColor || it.color || '').trim();

                        let p = null;
                        if (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) {
                            if (explicitProductId) {
                                p = productsDB.find(x => String(x.id) === explicitProductId);
                            }
                            if (!p && itBarcode) {
                                p = productsDB.find(x =>
                                    String(x.barcode || '').trim() === itBarcode ||
                                    String(x.code || '').trim() === itBarcode ||
                                    (x.variants && Array.isArray(x.variants) && x.variants.some(v => String(v.barcode || '').trim() === itBarcode))
                                );
                            }
                            if (!p && prodTitle) {
                                p = productsDB.find(x => x.name && x.name.trim() === prodTitle);
                            }
                        }

                        let matchedVariant = null;
                        if (p && p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
                            if (itBarcode) {
                                matchedVariant = p.variants.find(v => String(v.barcode || '').trim() === itBarcode) || null;
                            }
                            if (!matchedVariant && (itSize || itColor)) {
                                matchedVariant = p.variants.find(v =>
                                    (!itSize || String(v.size || '').trim() === itSize) &&
                                    (!itColor || String(v.color || '').trim() === itColor)
                                ) || null;
                            }
                        }

                        const u = (p && p.units) ? p.units.find(un => un.unitName === it.unit) : null;
                        let effCost = 0;
                        if (matchedVariant && matchedVariant.cost) {
                            effCost = parseFloat(matchedVariant.cost) || 0;
                        } else if (it.cost !== undefined && it.cost !== null && !isNaN(parseFloat(it.cost))) {
                            effCost = parseFloat(it.cost) || 0;
                        } else if (p) {
                            effCost = parseFloat(p.avgBuyPrice) || parseFloat(p.cost) || parseFloat(p.buyPrice) || 0;
                        }

                        const unitFactor = parseFloat(it.unitFactor) || (u ? (parseFloat(u.factor) || 1) : 1);

                        return {
                            id: p ? p.id : (explicitProductId || (Date.now() + Math.random())),
                            productId: p ? p.id : explicitProductId,
                            code: (matchedVariant && matchedVariant.barcode) ? matchedVariant.barcode : (itBarcode || (p ? (p.barcode || p.code) : '')),
                            barcode: (matchedVariant && matchedVariant.barcode) ? matchedVariant.barcode : (itBarcode || (p ? (p.barcode || p.code) : '')),
                            name: p ? p.name : (prodTitle || 'صنف'),
                            product: p ? p.name : (prodTitle || 'صنف'),
                            qty: parseFloat(it.qty || 1),
                            price: parseFloat(it.price || 0),
                            cost: effCost,
                            unit: it.unit || 'قطعة',
                            unitFactor: unitFactor,
                            selectedUnit: u || it.unit || 'قطعة',
                            selectedSize: itSize,
                            selectedColor: itColor,
                            size: itSize,
                            color: itColor,
                            selectedVariant: matchedVariant,
                            units: p ? (p.units || []) : []
                        };
                    });

                    // تثبيت اسم العميل والتاريخ والوقت واسم السيلز الأصلي للفاتورة
                    const custInp = document.getElementById('customerName');
                    if (custInp) custInp.value = partnerName;
                    const savedSalesperson = (invItems.find(it => it && it.salesperson && String(it.salesperson).trim()) || {}).salesperson || (head && head.salesperson) || (t && t.salesperson) || '';
                    if (typeof window.refreshPosSalespersonDropdown === 'function') {
                        window.refreshPosSalespersonDropdown(savedSalesperson);
                    } else {
                        const spEl = document.getElementById('posSalesperson');
                        if (spEl) spEl.value = savedSalesperson;
                    }
                    setEditDateTimeInput('salesDate', 'salesTime');
                    if (document.getElementById('salesBadgeID')) document.getElementById('salesBadgeID').innerText = invId;

                    // 1. استرجاع وتثبيت طريقة الدفع الأصلية الحقيقية (آجل / كاش / بنك)
                    const methodSelect = document.getElementById('sales-sectionPaymentMethodSelect') || document.getElementById('salesPaymentMethodSelect');
                    applyMatchedPaymentMethod(methodSelect, paymentMethod);
                    selectedMethod = methodSelect ? methodSelect.value : paymentMethod;
                    window.selectedMethod = selectedMethod;

                    // 2. استرجاع الخصم والضريبة الصريحة للفاتورة دون تخمين إجباري
                    const discInput = document.getElementById('discountInput') || document.getElementById('salesDiscountInput');
                    let totalDiscount = discountVal > 0 ? discountVal : 0;
                    if (discInput) discInput.value = totalDiscount;
                    if (document.getElementById('discountType')) document.getElementById('discountType').value = discountTypeVal;

                    const taxInp = document.getElementById('taxInput') || document.getElementById('salesTaxInput');
                    if (taxInp) taxInp.value = taxVal > 0 ? taxVal : 0;
                    if (document.getElementById('taxType')) document.getElementById('taxType').value = taxTypeVal;

                    // 3. استرجاع المدفوع والملاحظات
                    const tendInp = document.getElementById('tenderedAmount');
                    if (tendInp) tendInp.value = paidValue;
                    if (document.getElementById('salesNotes')) document.getElementById('salesNotes').value = notesVal;

                    // 4. تحديث معلومات العميل والبطاقات وحساب الإجماليات
                    if (typeof updateHeaderPartnerInfo === 'function') {
                        updateHeaderPartnerInfo();
                    }
                    if (typeof updateActiveTabTitle === 'function') {
                        updateActiveTabTitle(partnerName ? `تعديل #${invId} (${partnerName})` : `تعديل #${invId}`, 'بيع');
                    }

                    renderCart();
                    if (typeof calculateTotals === 'function') calculateTotals();
                    if (typeof saveCurrentTabState === 'function') saveCurrentTabState();

                } else if (section === 'purchase') {

                    purchaseCart = invItems.filter(x => (x.product || x.productName || x.name)).map(it => {
                        const prodTitle = (it.product || it.productName || it.name || '').trim();
                        const explicitProductId = (it.productId != null && it.productId !== '') ? String(it.productId) : null;
                        const itBarcode = String(it.code || it.barcode || '').trim();
                        const itSize = String(it.selectedSize || it.size || '').trim();
                        const itColor = String(it.selectedColor || it.color || '').trim();

                        let p = null;
                        if (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) {
                            if (explicitProductId) {
                                p = productsDB.find(x => String(x.id) === explicitProductId);
                            }
                            if (!p && itBarcode) {
                                p = productsDB.find(x =>
                                    String(x.barcode || '').trim() === itBarcode ||
                                    String(x.code || '').trim() === itBarcode ||
                                    (x.variants && Array.isArray(x.variants) && x.variants.some(v => String(v.barcode || '').trim() === itBarcode))
                                );
                            }
                            if (!p && prodTitle) {
                                p = productsDB.find(x => x.name && x.name.trim() === prodTitle);
                            }
                        }

                        let matchedVariant = null;
                        if (p && p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
                            if (itBarcode) {
                                matchedVariant = p.variants.find(v => String(v.barcode || '').trim() === itBarcode) || null;
                            }
                            if (!matchedVariant && (itSize || itColor)) {
                                matchedVariant = p.variants.find(v =>
                                    (!itSize || String(v.size || '').trim() === itSize) &&
                                    (!itColor || String(v.color || '').trim() === itColor)
                                ) || null;
                            }
                        }

                        const u = (p && p.units) ? p.units.find(un => un.unitName === it.unit) : null;
                        const defaultSale = u ? (parseFloat(u.price) || 0) : (p ? (parseFloat(p.price) || 0) : 0);
                        const defaultWholesale = u ? (parseFloat(u.wholesale) || 0) : (p ? (parseFloat(p.wholesale) || 0) : 0);

                        return {
                            id: p ? p.id : (explicitProductId || (Date.now() + Math.random())),
                            productId: p ? p.id : explicitProductId,
                            code: (matchedVariant && matchedVariant.barcode) ? matchedVariant.barcode : (itBarcode || (p ? (p.code || p.barcode) : '')),
                            barcode: (matchedVariant && matchedVariant.barcode) ? matchedVariant.barcode : (itBarcode || (p ? (p.code || p.barcode) : '')),
                            name: p ? p.name : (prodTitle || 'صنف'),
                            product: p ? p.name : (prodTitle || 'صنف'),
                            selectedSize: itSize,
                            selectedColor: itColor,
                            size: itSize,
                            color: itColor,
                            selectedVariant: matchedVariant,
                            qty: parseFloat(it.qty || 1),
                            price: parseFloat(it.price || 0),
                            salePrice: parseFloat(it.salePrice) > 0 ? parseFloat(it.salePrice) : defaultSale,
                            wholesalePrice: parseFloat(it.wholesalePrice) > 0 ? parseFloat(it.wholesalePrice) : defaultWholesale,
                            unit: it.unit || 'قطعة',
                            unitFactor: parseFloat(it.unitFactor) || (u ? (parseFloat(u.factor) || 1) : 1),
                            selectedUnit: u || it.unit || 'قطعة',
                            units: p ? (p.units || []) : []
                        };
                    });

                    const suppInp = document.getElementById('supplierName');
                    if (suppInp) suppInp.value = partnerName;
                    setEditDateTimeInput('purchaseDate', 'purchaseTime');
                    if (document.getElementById('purchaseBadgeID')) document.getElementById('purchaseBadgeID').innerText = invId;

                    // 1. استرجاع طريقة الدفع للشراء
                    const purMethodSelect = document.getElementById('purchase-sectionPaymentMethodSelect') || document.getElementById('purchasePaymentMethodSelect');
                    applyMatchedPaymentMethod(purMethodSelect, paymentMethod);

                    // 2. الخصم والضريبة والمدفوع
                    const purDiscInput = document.getElementById('purchaseDiscount');
                    if (purDiscInput) purDiscInput.value = discountVal > 0 ? discountVal : 0;
                    if (document.getElementById('purchaseDiscountType')) document.getElementById('purchaseDiscountType').value = discountTypeVal;

                    const purTaxInput = document.getElementById('purchaseTax');
                    if (purTaxInput) purTaxInput.value = taxVal > 0 ? taxVal : 0;
                    if (document.getElementById('purchaseTaxType')) document.getElementById('purchaseTaxType').value = taxTypeVal;

                    if (document.getElementById('purchasePaid')) document.getElementById('purchasePaid').value = paidValue;
                    if (document.getElementById('purchaseNotes')) document.getElementById('purchaseNotes').value = notesVal;

                    if (typeof updatePurchaseHeaderPartnerInfo === 'function') {
                        updatePurchaseHeaderPartnerInfo();
                    }
                    if (typeof updateActiveTabTitle === 'function') {
                        updateActiveTabTitle(partnerName ? `تعديل مشتريات #${invId} (${partnerName})` : `تعديل مشتريات #${invId}`, 'شراء');
                    }

                    renderPurchaseCart_Finalized_V3();
                    if (typeof calculatePurchaseTotals === 'function') calculatePurchaseTotals();
                    if (typeof saveCurrentTabState === 'function') saveCurrentTabState();

                } else if (section === 'sales-return') {

                    const rawHeadOrigInv = t.originalInvoiceId || head.originalInvoiceId;
                    const headOrigInvId = (rawHeadOrigInv && rawHeadOrigInv !== '-' && rawHeadOrigInv !== '---') ? String(rawHeadOrigInv).trim() : null;

                    returnCart = invItems.filter(x => (x.product || x.productName || x.name)).map(it => {
                        const pName = (it.product || it.productName || it.name || '').trim();
                        const p = productsDB.find(x => (pName && x.name === pName) || (it.productId && String(x.id) === String(it.productId)) || (it.id && String(x.id) === String(it.id)));
                        const u = (p && p.units) ? p.units.find(un => un.unitName === it.unit) : null;
                        const rawOrigInvId = it.originalInvoiceId || headOrigInvId;
                        const origInvId = (rawOrigInvId && rawOrigInvId !== '-' && rawOrigInvId !== '---') ? String(rawOrigInvId).trim() : null;
                        const finalName = pName || (p ? p.name : '') || 'صنف غير محدد';
                        return {
                            id: p ? p.id : (it.productId || it.id),
                            name: finalName,
                            product: finalName,
                            productName: finalName,
                            code: it.code || it.barcode || (p ? (p.code || p.barcode) : '---'),
                            barcode: it.code || it.barcode || (p ? (p.code || p.barcode) : '---'),
                            selectedSize: it.selectedSize || it.size || '',
                            selectedColor: it.selectedColor || it.color || '',
                            size: it.selectedSize || it.size || '',
                            color: it.selectedColor || it.color || '',
                            qty: parseFloat(it.qty || 1),
                            price: parseFloat(it.price || 0),
                            unit: it.unit || 'قطعة',
                            unitFactor: parseFloat(it.unitFactor) || 1,
                            selectedUnit: u,
                            units: p ? (p.units || []) : [],
                            invoiceId: origInvId,
                            originalInvoiceId: origInvId
                        };
                    });

                    if (document.getElementById('salesReturnPartnerDisplay')) document.getElementById('salesReturnPartnerDisplay').innerText = partnerName || '---';
                    if (document.getElementById('salesReturnAccountInput')) document.getElementById('salesReturnAccountInput').value = partnerName || '';
                    if (document.getElementById('salesReturnInvoiceDisplay')) document.getElementById('salesReturnInvoiceDisplay').innerText = headOrigInvId || '---';
                    const srReasonVal = head.reason || t.reason || firstItem.reason || '';
                    if (srReasonVal && document.getElementById('salesReturnReason')) document.getElementById('salesReturnReason').value = srReasonVal;
                    if (document.getElementById('salesReturnDiscount')) document.getElementById('salesReturnDiscount').value = discountVal > 0 ? discountVal : 0;
                    if (document.getElementById('salesReturnDiscountType')) document.getElementById('salesReturnDiscountType').value = discountTypeVal;
                    if (document.getElementById('salesReturnTax')) document.getElementById('salesReturnTax').value = taxVal > 0 ? taxVal : 0;
                    if (document.getElementById('salesReturnTaxType')) document.getElementById('salesReturnTaxType').value = taxTypeVal;
                    setEditDateTimeInput('salesReturnDate', 'salesReturnTime');
                    if (document.getElementById('salesReturnBadgeID')) document.getElementById('salesReturnBadgeID').innerText = invId;

                    const returnMethodSelect = document.getElementById('sales-return-sectionPaymentMethodSelect') || document.getElementById('salesReturnPaymentMethodSelect');
                    applyMatchedPaymentMethod(returnMethodSelect, paymentMethod);

                    renderReturnCart();
                    if (typeof calculateReturnTotals === 'function') calculateReturnTotals();
                    if (typeof saveCurrentTabState === 'function') saveCurrentTabState();

                } else if (section === 'purchase-return') {

                    const rawHeadOrigInv = t.originalInvoiceId || head.originalInvoiceId;
                    const headOrigInvId = (rawHeadOrigInv && rawHeadOrigInv !== '-' && rawHeadOrigInv !== '---') ? String(rawHeadOrigInv).trim() : null;

                    purReturnCart = invItems.filter(x => (x.product || x.productName || x.name)).map(it => {
                        const pName = (it.product || it.productName || it.name || '').trim();
                        const p = productsDB.find(x => (pName && x.name === pName) || (it.productId && String(x.id) === String(it.productId)) || (it.id && String(x.id) === String(it.id)));
                        const u = (p && p.units) ? p.units.find(un => un.unitName === it.unit) : null;
                        const rawOrigInvId = it.originalInvoiceId || headOrigInvId;
                        const origInvId = (rawOrigInvId && rawOrigInvId !== '-' && rawOrigInvId !== '---') ? String(rawOrigInvId).trim() : null;
                        const finalName = pName || (p ? p.name : '') || 'صنف غير محدد';
                        return {
                            id: p ? p.id : (it.productId || it.id),
                            name: finalName,
                            product: finalName,
                            productName: finalName,
                            code: it.code || it.barcode || (p ? (p.code || p.barcode) : '---'),
                            barcode: it.code || it.barcode || (p ? (p.code || p.barcode) : '---'),
                            selectedSize: it.selectedSize || it.size || '',
                            selectedColor: it.selectedColor || it.color || '',
                            size: it.selectedSize || it.size || '',
                            color: it.selectedColor || it.color || '',
                            qty: parseFloat(it.qty || 1),
                            price: parseFloat(it.price || 0),
                            unit: it.unit || 'قطعة',
                            unitFactor: parseFloat(it.unitFactor) || 1,
                            selectedUnit: u,
                            units: p ? (p.units || []) : [],
                            invoiceId: origInvId,
                            originalInvoiceId: origInvId
                        };
                    });

                    if (document.getElementById('purReturnPartnerDisplay')) document.getElementById('purReturnPartnerDisplay').innerText = partnerName || '---';
                    if (document.getElementById('purReturnAccountInput')) document.getElementById('purReturnAccountInput').value = partnerName || '';
                    if (document.getElementById('purReturnInvoiceDisplay')) document.getElementById('purReturnInvoiceDisplay').innerText = headOrigInvId || '---';
                    const prReasonVal = head.reason || t.reason || firstItem.reason || '';
                    if (prReasonVal && document.getElementById('purReturnReason')) document.getElementById('purReturnReason').value = prReasonVal;
                    if (document.getElementById('purReturnDiscount')) document.getElementById('purReturnDiscount').value = discountVal > 0 ? discountVal : 0;
                    if (document.getElementById('purReturnDiscountType')) document.getElementById('purReturnDiscountType').value = discountTypeVal;
                    if (document.getElementById('purReturnTax')) document.getElementById('purReturnTax').value = taxVal > 0 ? taxVal : 0;
                    if (document.getElementById('purReturnTaxType')) document.getElementById('purReturnTaxType').value = taxTypeVal;
                    setEditDateTimeInput('purReturnDate', 'purReturnTime');
                    if (document.getElementById('purReturnBadgeID')) document.getElementById('purReturnBadgeID').innerText = invId;

                    const purReturnMethodSelect = document.getElementById('purchase-return-sectionPaymentMethodSelect') || document.getElementById('purReturnPaymentMethodSelect');
                    applyMatchedPaymentMethod(purReturnMethodSelect, paymentMethod);

                    renderPurReturnCart();
                    if (typeof calculatePurReturnTotals === 'function') calculatePurReturnTotals();
                    if (typeof saveCurrentTabState === 'function') saveCurrentTabState();

                } else if (section === 'transfer') {

                    window.transferItemsBatch = invItems.filter(x => x.product).map(it => {
                        const p = productsDB.find(x => x.name === it.product || x.id === it.productId);
                        return {
                            id: p ? p.id : (Date.now() + Math.random()),
                            name: it.product,
                            selectedSize: it.selectedSize || it.size || '',
                            selectedColor: it.selectedColor || it.color || '',
                            size: it.selectedSize || it.size || '',
                            color: it.selectedColor || it.color || '',
                            stock: p ? p.stock : 0,
                            qty: parseFloat(it.qty),
                            price: parseFloat(it.price),
                            unit: it.unit || 'قطعة',
                            unitFactor: parseFloat(it.unitFactor) || 1
                        };
                    });
                    transferItemsBatch = window.transferItemsBatch;

                    const parts = (partnerName || '').split('->');
                    const wFrom = parts[0]?.trim();
                    const wTo = parts[1]?.trim();

                    openTransferModal(true);

                    const applyValues = () => {
                        if (wFrom && document.getElementById('transferFrom')) document.getElementById('transferFrom').value = wFrom;
                        if (typeof updateTransferToList === 'function') updateTransferToList();
                        if (wTo && document.getElementById('transferTo')) document.getElementById('transferTo').value = wTo;
                        setEditDateTimeInput('transferDate', 'transferTime');
                        if (document.getElementById('transferNotes')) document.getElementById('transferNotes').value = notesVal;
                        renderTransferTable();
                    };

                    applyValues();
                    setTimeout(applyValues, 250);

                } else if (section === 'receipt') {

                    const payerName = partnerName;
                    if (document.getElementById('receiptCustomer')) document.getElementById('receiptCustomer').value = payerName;
                    if (document.getElementById('receiptAmount')) document.getElementById('receiptAmount').value = pickNum(head.total, head.price, head.paidAmount, t.total, t.price, t.paidAmount);
                    setEditDateTimeInput('receiptDate', 'receiptTime');
                    if (document.getElementById('receiptNotes')) document.getElementById('receiptNotes').value = head.product || head.notes || t.product || t.notes || '';
                    if (document.getElementById('receiptID')) document.getElementById('receiptID').value = invId;
                    const recCat = head.voucherCategory || t.voucherCategory;
                    if (recCat && document.getElementById('receiptType')) document.getElementById('receiptType').value = recCat;

                    const rMethodSelect = document.getElementById('receiptTreasurySelect') || document.getElementById('receiptMethodSelect') || document.getElementById('receiptPaymentMethod');
                    applyMatchedPaymentMethod(rMethodSelect, paymentMethod, false);

                    if (payerName && typeof getAccountBalance === 'function') {
                        const bal = getAccountBalance(payerName);
                        const formattedBal = (bal < 0 ? '-' : '') + Math.abs(bal).toLocaleString('en-US', { minimumFractionDigits: 2 });
                        const balEl = document.getElementById('receiptAccountBalance');
                        if (balEl) balEl.innerText = formattedBal;
                    }

                    const clearBtn = document.getElementById('receiptCustomerClear');
                    if (clearBtn && payerName) clearBtn.style.display = 'block';
                    if (typeof saveCurrentTabState === 'function') saveCurrentTabState();

                } else if (section === 'disbursement') {

                    const payeeName = partnerName;
                    if (document.getElementById('disbursePayee')) document.getElementById('disbursePayee').value = payeeName;
                    if (document.getElementById('disburseAmount')) document.getElementById('disburseAmount').value = pickNum(head.total, head.price, head.paidAmount, t.total, t.price, t.paidAmount);
                    setEditDateTimeInput('disburseDate', 'disburseTime');
                    if (document.getElementById('disburseNotes')) document.getElementById('disburseNotes').value = head.product || head.notes || t.product || t.notes || '';
                    if (document.getElementById('disburseID')) document.getElementById('disburseID').value = invId;
                    const disCat = head.voucherCategory || t.voucherCategory;
                    if (disCat && document.getElementById('disburseType')) document.getElementById('disburseType').value = disCat;

                    const dMethodSelect = document.getElementById('disburseTreasurySelect') || document.getElementById('disburseMethodSelect') || document.getElementById('disbursePaymentMethod');
                    applyMatchedPaymentMethod(dMethodSelect, paymentMethod, false);

                    if (payeeName && typeof getAccountBalance === 'function') {
                        const bal = getAccountBalance(payeeName);
                        const formattedBal = (bal < 0 ? '-' : '') + Math.abs(bal).toLocaleString('en-US', { minimumFractionDigits: 2 });
                        const balEl = document.getElementById('disburseAccountBalance');
                        if (balEl) balEl.innerText = formattedBal;
                    }

                    const clearBtn = document.getElementById('disbursePayeeClear');
                    if (clearBtn && payeeName) clearBtn.style.display = 'block';
                    if (typeof saveCurrentTabState === 'function') saveCurrentTabState();

                } else if (section === 'adjustment') {

                    const activeWH = (typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName) ? currentUser.warehouseName : 'المخزن الرئيسي';
                    adjCart = invItems.filter(x => x.product).map(it => {
                        const p = productsDB.find(x => x.name === it.product || x.id === it.productId);
                        const u = (p && p.units) ? p.units.find(un => un.unitName === it.unit) : null;
                        const factor = parseFloat(it.unitFactor) || 1;
                        const baseAdjDiff = (parseFloat(it.qty) || 0) * factor;

                        let liveStock = 0;
                        if (p) {
                            if (p.variants && Array.isArray(p.variants)) {
                                const sSize = it.selectedSize || it.size || '';
                                const sColor = it.selectedColor || it.color || '';
                                const matchedVar = p.variants.find(v => (!sSize || v.size === sSize) && (!sColor || v.color === sColor));
                                if (matchedVar) {
                                    liveStock = (matchedVar.warehouseStocks && matchedVar.warehouseStocks[activeWH] !== undefined)
                                        ? (parseFloat(matchedVar.warehouseStocks[activeWH]) || 0)
                                        : (activeWH === 'المخزن الرئيسي' ? (parseFloat(matchedVar.stock) || 0) : 0);
                                } else {
                                    liveStock = typeof getWarehouseStock === 'function' ? getWarehouseStock(p.name, activeWH) : (parseFloat(p.stock) || 0);
                                }
                            } else {
                                liveStock = typeof getWarehouseStock === 'function' ? getWarehouseStock(p.name, activeWH) : (parseFloat(p.stock) || 0);
                            }
                        }

                        // في التسوية: الفرق = الفعلي - الدفتري، وبالتالي: الدفتري = الحالي - الفرق، والفعلي المجرود = الدفتري + الفرق = الحالي
                        let origStockBefore = (liveStock - baseAdjDiff) / factor;
                        let origCountedQty = origStockBefore + (parseFloat(it.qty) || 0);

                        if (it.notes && typeof it.notes === 'string') {
                            const actualMatch = it.notes.match(/فعلي\s+([\d.-]+)/);
                            const bookMatch = it.notes.match(/دفتري\s+([\d.-]+)/);
                            if (actualMatch && !isNaN(parseFloat(actualMatch[1]))) {
                                origCountedQty = parseFloat(actualMatch[1]) / factor;
                            }
                            if (bookMatch && !isNaN(parseFloat(bookMatch[1]))) {
                                origStockBefore = parseFloat(bookMatch[1]) / factor;
                            }
                        }

                        return {
                            id: p ? p.id : (Date.now() + Math.random()),
                            name: it.product,
                            code: (p && p.variants && (it.selectedSize || it.size)) ? (p.variants.find(v => (v.size === (it.selectedSize || it.size) && (!it.color || v.color === (it.selectedColor || it.color))))?.barcode || p.code) : (p ? p.code : ''),
                            selectedSize: it.selectedSize || it.size || '',
                            selectedColor: it.selectedColor || it.color || '',
                            size: it.selectedSize || it.size || '',
                            color: it.selectedColor || it.color || '',
                            qty: Math.max(0, origCountedQty),
                            price: parseFloat(it.price) || 0,
                            unit: it.unit || 'قطعة',
                            unitFactor: factor,
                            selectedUnit: u,
                            units: p ? (p.units || []) : [],
                            stock: origStockBefore,
                            notes: it.notes || ''
                        };
                    });

                    window.adjCart = adjCart;

                    if (document.getElementById('adjBadgeID')) document.getElementById('adjBadgeID').innerText = invId;
                    setEditDateTimeInput('adjDate', 'adjTime', dateVal || t.dateISO || '', timeVal || t.timeISO || '');

                    if (typeof renderAdjTable === 'function') renderAdjTable();

                }

                // تأكيد متغيرات وضع التعديل عالمياً داخل التبويب
                isEditMode = true;
                window.isEditMode = true;
                editingInvoiceId = invId;
                window.editingInvoiceId = invId;
                editingOriginalDate = {
                    full: t.date || (dateVal ? `${dateVal} ${timeVal}` : new Date().toLocaleString('ar-EG')),
                    iso: dateVal || t.dateISO || new Date().toLocaleDateString('en-CA'),
                    time: timeVal || t.timeISO || new Date().toTimeString().slice(0, 5)
                };
                window.editingOriginalDate = editingOriginalDate;
                editingInvoiceType = targetType;
                window.editingInvoiceType = targetType;
                window.editingOriginalPartner = partnerName;
                window.editingOriginalMethod = paymentMethod;
                window.editingOriginalUser = t.user || t.cashier || t.userName || t.user_name || t.createdBy || '';
                editingOriginalItems = JSON.parse(JSON.stringify(invItems));
                window.editingOriginalItems = editingOriginalItems;

                // حفظ الحالة في التبويب فوراً لمنع المسح
                if (typeof saveCurrentTabState === 'function') saveCurrentTabState();

                showToast(`🛠️ وضع التعديل: فاتورة #${invId}`, "info");

                // تمييز زر الحفظ
                const activeView = document.getElementById(section + '-section');
                if (activeView) {
                    const saveBtn = activeView.querySelector('.btn-save') || activeView.querySelector('.acc-action-btn[onclick*="save"]');
                    if (saveBtn) {
                        saveBtn.style.background = 'linear-gradient(135deg, #f59e0b, #d97706)';
                        saveBtn.innerText = '💾 حفظ التعديلات (F9)';
                    }
                }

            }, 200); // تأخير بسيط لضمان انتهاء دالة switchSection
        }
    });
};

// window.isMatchingInvoiceType موحدة الآن في js/utils_helpers.js لمنع التكرار وتعارض ترتيب التحميل

// دالة مساعدة لتنفيذ منطق الحذف في التعديل (تحتاج لاستدعاء من الحفظ)
window.revertAndClearOldInvoice = async function (invId, type) {
    if (!invId) return;

    const cleanType = type ? String(type).replace(/📤|📥|↩️|⚖️/g, '').trim() : '';

    // إذا لم تكن editingOriginalItems محملة، نحاول جلب السجلات القديمة من transactions مع مطابقة دقيقة للنوع
    const oldItems = (typeof editingOriginalItems !== 'undefined' && editingOriginalItems && editingOriginalItems.length > 0) ?
        editingOriginalItems :
        (typeof transactions !== 'undefined' && Array.isArray(transactions) ? transactions.filter(t => {
            const hasInvId = t.invoiceId != null && t.invoiceId !== '';
            const isMatch = hasInvId ? (String(t.invoiceId) === String(invId)) : (String(t.id) === String(invId));
            return isMatch && (!cleanType || window.isMatchingInvoiceType(t.type, cleanType));
        }) : []);

    // إنشاء نسخة حماية سريعة في الذاكرة (Fail-Safe Snapshot) قبل أي مساس بالمخزن أو الحركات
    const affectedProductIdentifiers = new Set();
    oldItems.forEach(it => {
        if (it) {
            if (it.productId) affectedProductIdentifiers.add(String(it.productId));
            if (it.product) affectedProductIdentifiers.add(String(it.product));
        }
    });

    const backupProducts = [];
    if (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) {
        productsDB.forEach(p => {
            if (p && (affectedProductIdentifiers.has(String(p.id)) || affectedProductIdentifiers.has(String(p.name)))) {
                backupProducts.push(JSON.parse(JSON.stringify(p)));
            }
        });
    }

    window._revertedInvoiceBackup = {
        invId: invId,
        type: type,
        cleanType: cleanType,
        oldItems: JSON.parse(JSON.stringify(oldItems)),
        backupProducts: backupProducts,
        timestamp: Date.now()
    };

    const defaultWH = (typeof currentUser !== 'undefined' && currentUser && currentUser.warehouseName) ? currentUser.warehouseName : 'المخزن الرئيسي';

    // 1. عكس المخزن
    oldItems.forEach(item => {
        if (!item || typeof productsDB === 'undefined' || !Array.isArray(productsDB)) return;

        const p = productsDB.find(p => p && (
            p.name === item.product || p.name === item.name ||
            (item.productId != null && String(p.id) === String(item.productId)) ||
            (item.id != null && String(p.id) === String(item.id)) ||
            (item.product && String(p.id) === String(item.product))
        ));
        if (p) {
            let factor = parseFloat(item.unitFactor) || 1;
            if (item.unit && p.units && Array.isArray(p.units)) {
                const u = p.units.find(u => u && u.unitName === item.unit);
                if (u) factor = parseFloat(u.factor) || 1;
            }

            const baseQty = (parseFloat(item.qty) || 0) * factor;
            const activeWH = (item.warehouse || item.sourceWarehouse || (oldItems[0]?.warehouse) || defaultWH || 'المخزن الرئيسي').trim();
            if (!p.warehouseStocks || typeof p.warehouseStocks !== 'object') p.warehouseStocks = {};

            const itType = String(item.type || cleanType || '');

            const varRef = {
                barcode: item.barcode,
                size: item.selectedSize || item.size,
                color: item.selectedColor || item.color
            };

            if (typeof FashionStockEngine !== 'undefined' && typeof FashionStockEngine.applyMovement === 'function') {
                if (itType.includes('تحويل')) {
                    const isReceived = (item.transferStatus === 'received') || (item.status === 'received');
                    if (isReceived) {
                        const srcWH = (item.sourceWarehouse || defaultWH || 'المخزن الرئيسي').trim();
                        const dstWH = (item.warehouse || '').trim();
                        FashionStockEngine.applyMovement({
                            product: p,
                            variantRef: varRef,
                            qtyDelta: baseQty,
                            warehouseName: srcWH,
                            allowCreateVariant: false
                        });
                        if (dstWH) {
                            FashionStockEngine.applyMovement({
                                product: p,
                                variantRef: varRef,
                                qtyDelta: -baseQty,
                                warehouseName: dstWH,
                                allowCreateVariant: false
                            });
                        }
                    }
                } else {
                    let delta = 0;
                    if (itType.includes('مرتجع بيع')) {
                        delta = -baseQty;
                    } else if (itType.includes('مرتجع شراء')) {
                        delta = baseQty;
                    } else if (itType.includes('شراء') || itType.includes('تسوية') || itType.includes('جرد') || itType.includes('adj')) {
                        delta = -baseQty;
                    } else if (itType.includes('بيع')) {
                        delta = baseQty;
                    }
                    if (itType.includes('شراء') && !itType.includes('مرتجع') && item.previousCost !== undefined && item.previousCost !== null && !isNaN(parseFloat(item.previousCost))) {
                        p.cost = parseFloat(item.previousCost);
                    }
                    if (delta !== 0) {
                        FashionStockEngine.applyMovement({
                            product: p,
                            variantRef: varRef,
                            qtyDelta: delta,
                            warehouseName: activeWH,
                            allowCreateVariant: false
                        });
                    }
                }
            } else {
                if (!p.warehouseStocks || typeof p.warehouseStocks !== 'object') p.warehouseStocks = {};
                if (itType.includes('مرتجع بيع')) {
                    p.stock = Math.max(0, (parseFloat(p.stock) || 0) - baseQty);
                    p.warehouseStocks[activeWH] = Math.max(0, (parseFloat(p.warehouseStocks[activeWH]) || 0) - baseQty);
                } else if (itType.includes('مرتجع شراء')) {
                    p.stock = (parseFloat(p.stock) || 0) + baseQty;
                    p.warehouseStocks[activeWH] = (parseFloat(p.warehouseStocks[activeWH]) || 0) + baseQty;
                } else if (itType.includes('بيع')) {
                    p.stock = (parseFloat(p.stock) || 0) + baseQty;
                    p.warehouseStocks[activeWH] = (parseFloat(p.warehouseStocks[activeWH]) || 0) + baseQty;
                } else if (itType.includes('شراء')) {
                    p.stock = Math.max(0, (parseFloat(p.stock) || 0) - baseQty);
                    p.warehouseStocks[activeWH] = Math.max(0, (parseFloat(p.warehouseStocks[activeWH]) || 0) - baseQty);
                    if (item.previousCost !== undefined && item.previousCost !== null && !isNaN(parseFloat(item.previousCost))) {
                        p.cost = parseFloat(item.previousCost);
                    }
                } else if (itType.includes('تسوية') || itType.includes('جرد') || itType.includes('adj')) {
                    p.stock = (parseFloat(p.stock) || 0) - baseQty;
                    p.warehouseStocks[activeWH] = (parseFloat(p.warehouseStocks[activeWH]) || 0) - baseQty;
                } else if (itType.includes('تحويل')) {
                    if (item.transferStatus === 'received') {
                        const srcWH = (item.sourceWarehouse || defaultWH || 'المخزن الرئيسي').trim();
                        const dstWH = (item.warehouse || '').trim();
                        if (!p.warehouseStocks) p.warehouseStocks = {};
                        p.warehouseStocks[srcWH] = (parseFloat(p.warehouseStocks[srcWH]) || 0) + baseQty;
                        if (dstWH) {
                            p.warehouseStocks[dstWH] = Math.max(0, (parseFloat(p.warehouseStocks[dstWH]) || 0) - baseQty);
                        }
                        p.stock = Object.values(p.warehouseStocks).reduce((sum, q) => sum + (parseFloat(q) || 0), 0);
                    }
                }

                if (p.variants && Array.isArray(p.variants)) {
                    const sSize = String(item.selectedSize || item.size || '').trim();
                    const sColor = String(item.selectedColor || item.color || '').trim();
                    if (sSize || sColor) {
                        const cleanV = (s) => {
                            const str = String(s || '').trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىي]/g, 'ي').replace(/\s+/g, ' ');
                            if (!str || str === 'قياسي' || str === 'موحد' || str === 'عام' || str === '-') return '';
                            return str;
                        };
                        const cSize = cleanV(sSize);
                        const cColor = cleanV(sColor);
                        const matchedVar = p.variants.find(v =>
                            (!cSize || cleanV(v.size) === cSize) &&
                            (!cColor || cleanV(v.color) === cColor)
                        );
                        if (matchedVar) {
                            if (!matchedVar.warehouseStocks || typeof matchedVar.warehouseStocks !== 'object') matchedVar.warehouseStocks = {};
                            if (itType.includes('مرتجع بيع')) {
                                matchedVar.stock = Math.max(0, (parseFloat(matchedVar.stock) || 0) - baseQty);
                                matchedVar.warehouseStocks[activeWH] = Math.max(0, (parseFloat(matchedVar.warehouseStocks[activeWH]) || 0) - baseQty);
                            } else if (itType.includes('مرتجع شراء')) {
                                matchedVar.stock = (parseFloat(matchedVar.stock) || 0) + baseQty;
                                matchedVar.warehouseStocks[activeWH] = (parseFloat(matchedVar.warehouseStocks[activeWH]) || 0) + baseQty;
                            } else if (itType.includes('بيع')) {
                                matchedVar.stock = (parseFloat(matchedVar.stock) || 0) + baseQty;
                                matchedVar.warehouseStocks[activeWH] = (parseFloat(matchedVar.warehouseStocks[activeWH]) || 0) + baseQty;
                            } else if (itType.includes('شراء')) {
                                matchedVar.stock = Math.max(0, (parseFloat(matchedVar.stock) || 0) - baseQty);
                                matchedVar.warehouseStocks[activeWH] = Math.max(0, (parseFloat(matchedVar.warehouseStocks[activeWH]) || 0) - baseQty);
                            } else if (itType.includes('تسوية') || itType.includes('جرد') || itType.includes('adj')) {
                                matchedVar.stock = Math.max(0, (parseFloat(matchedVar.stock) || 0) - baseQty);
                                matchedVar.warehouseStocks[activeWH] = Math.max(0, (parseFloat(matchedVar.warehouseStocks[activeWH]) || 0) - baseQty);
                            } else if (itType.includes('تحويل')) {
                                if (item.transferStatus === 'received') {
                                    const srcWH = (item.sourceWarehouse || defaultWH || 'المخزن الرئيسي').trim();
                                    const dstWH = (item.warehouse || '').trim();
                                    if (!matchedVar.warehouseStocks) matchedVar.warehouseStocks = {};
                                    matchedVar.warehouseStocks[srcWH] = (parseFloat(matchedVar.warehouseStocks[srcWH]) || 0) + baseQty;
                                    if (dstWH) matchedVar.warehouseStocks[dstWH] = Math.max(0, (parseFloat(matchedVar.warehouseStocks[dstWH]) || 0) - baseQty);
                                    matchedVar.stock = Object.values(matchedVar.warehouseStocks).reduce((sum, q) => sum + (parseFloat(q) || 0), 0);
                                }
                            }
                        }
                    }
                    if (window.FashionStockEngine && typeof window.FashionStockEngine.syncProductTotals === 'function') {
                        window.FashionStockEngine.syncProductTotals(p);
                    } else if (p.variants.length > 0) {
                        p.stock = p.variants.reduce((sum, v) => sum + (parseFloat(v.stock) || 0), 0);
                        p.warehouseStocks[activeWH] = p.variants.reduce((sum, v) => {
                            const vWh = (v.warehouseStocks && v.warehouseStocks[activeWH] !== undefined)
                                ? parseFloat(v.warehouseStocks[activeWH])
                                : 0;
                            return sum + (isNaN(vWh) ? 0 : vWh);
                        }, 0);
                    }
                }
            }

        }

    });

    // 2. حذف السجلات القديمة من الذاكرة بدقة بدون حذف سجلات أخرى تحمل نفس الـ id التلقائي
    if (typeof transactions !== 'undefined' && Array.isArray(transactions)) {
        transactions = transactions.filter(t => {
            const hasInvId = t.invoiceId != null && t.invoiceId !== '';
            const isMatch = hasInvId ? (String(t.invoiceId) === String(invId)) : (String(t.id) === String(invId));
            return !(isMatch && (!cleanType || window.isMatchingInvoiceType(t.type, cleanType)));
        });
    }

    // 3. مسح كاش أرصدة المخازن والحسابات فوراً
    if (typeof invalidateStockCache === 'function') invalidateStockCache();
    if (typeof window.invalidateAccountBalancesCache === 'function') window.invalidateAccountBalancesCache();
    window.accountBalancesCache = {};

    // 4. الحذف الفعلي والنهائي من قاعدة البيانات لمنع التكرار (الدبلرة) عند التعديل
    try {

        if (typeof db !== 'undefined' && db.transactions) {
            await db.transactions.where('invoiceId').equals(invId.toString()).filter(t => !cleanType || window.isMatchingInvoiceType(t.type, cleanType)).delete();

            if (!isNaN(Number(invId))) {
                await db.transactions.where('invoiceId').equals(Number(invId)).filter(t => !cleanType || window.isMatchingInvoiceType(t.type, cleanType)).delete();
            }
        }

        // تنظيف فوري متزامن لبنود الفاتورة في جدول transaction_items مع فلتر النوع لمنع مسح بنود فواتير الأقسام الأخرى
        if (window.BayanSQLite && window.BayanSQLite.db) {
            try {
                if (cleanType) {
                    window.BayanSQLite.db.run("DELETE FROM transaction_items WHERE invoiceId = ? AND type = ?;", [String(invId), cleanType]);
                } else {
                    window.BayanSQLite.db.run("DELETE FROM transaction_items WHERE invoiceId = ?;", [String(invId)]);
                }
                window.BayanSQLite._isDirty = true;
            } catch (tiErr) { }
        }

    } catch (e) {

        console.warn("⚠️ فشل الحذف المباشر من القاعدة، سيتم الاعتماد على الحفظ الكلي لاحقاً:", e);

    }

};

// 🛡️ آلية حزام الأمان والتراجع التلقائي في حال تعثر حفظ التعديل (Fail-Safe Rollback)
window.rollbackLastRevertedInvoice = async function () {
    if (!window._revertedInvoiceBackup) return false;

    const backup = window._revertedInvoiceBackup;
    console.warn(`🛡️ تفعيل حزام الأمان: جاري استعادة الفاتورة الأصلية #${backup.invId}...`);

    try {
        // 1. استعادة حالة المنتجات كما كانت قبل التعديل في الذاكرة
        if (backup.backupProducts && Array.isArray(backup.backupProducts) && typeof productsDB !== 'undefined' && Array.isArray(productsDB)) {
            backup.backupProducts.forEach(savedP => {
                const targetP = productsDB.find(p => p && (p.id === savedP.id || p.name === savedP.name));
                if (targetP) {
                    Object.assign(targetP, JSON.parse(JSON.stringify(savedP)));
                }
            });

            // تحديث المنتجات في SQLite إن وُجد
            if (typeof db !== 'undefined' && db.products && typeof db.products.bulkPut === 'function') {
                try {
                    await db.products.bulkPut(backup.backupProducts);
                } catch (pErr) {
                    console.warn("⚠️ تعذر تحديث المنتجات المستعادة في SQLite مباشرة:", pErr);
                }
            }
        }

        // 2. إعادة إدراج حركات الفاتورة القديمة بالكامل في مصفوفة transactions
        if (backup.oldItems && Array.isArray(backup.oldItems) && backup.oldItems.length > 0) {
            if (typeof transactions !== 'undefined' && Array.isArray(transactions)) {
                // تصفية أي سجلات قديمة أو جزئية لنفس الفاتورة لضمان عدم التكرار
                transactions = transactions.filter(t => {
                    const hasInvId = t.invoiceId != null && t.invoiceId !== '';
                    const isMatch = hasInvId ? (String(t.invoiceId) === String(backup.invId)) : (String(t.id) === String(backup.invId));
                    return !(isMatch && (!backup.cleanType || window.isMatchingInvoiceType(t.type, backup.cleanType)));
                });

                // إعادة الصفوف الأصلية بحالتها
                backup.oldItems.forEach(origRow => {
                    transactions.push(JSON.parse(JSON.stringify(origRow)));
                });
            }

            // إعادة إدراج السجلات في SQLite
            if (typeof db !== 'undefined' && db.transactions && typeof db.transactions.bulkPut === 'function') {
                try {
                    await db.transactions.bulkPut(backup.oldItems);
                } catch (tErr) {
                    console.warn("⚠️ تعذر إعادة السجلات إلى SQLite:", tErr);
                }
            }
        }

        // 3. إبطال الكاش لإعادة حساب الأرصدة بدقة تامة
        if (typeof invalidateStockCache === 'function') invalidateStockCache();
        if (typeof window.invalidateStockCache === 'function') window.invalidateStockCache();
        if (typeof window.invalidateAccountBalancesCache === 'function') window.invalidateAccountBalancesCache();
        window.accountBalancesCache = {};

        // 4. تنظيف كائن النسخة الاحتياطية
        window._revertedInvoiceBackup = null;
        console.log(`✅ تم استرجاع الفاتورة الأصلية #${backup.invId} بنجاح تام 100%.`);
        return true;
    } catch (rbErr) {
        console.error("❌ فشل استرجاع الفاتورة السابقة:", rbErr);
        return false;
    }
};

// مسح نسخة الأمان بعد نجاح حفظ التعديل بشكل نهائي
window.clearRevertedInvoiceBackup = function () {
    window._revertedInvoiceBackup = null;
};

async function deleteTransaction(idx) {

    if (!checkPermission('docs_delete')) return;

    if (window.isDeletingTransaction) return;

    const t = transactions[idx];

    if (!t) return;

    // 🛑 منع حذف فاتورة ليها مرتجع حتى لا يرجع المخزون مرتين
    if (t.invoiceId && t.type && !String(t.type).includes('مرتجع')) {
        const linkedReturn = transactions.find(x => x && String(x.originalInvoiceId) === String(t.invoiceId) && x.type && String(x.type).includes('مرتجع') && String(x.status || '').toLowerCase() !== 'void');
        if (linkedReturn) {
            showCustomAlert({
                type: 'error',
                titleText: '⚠️ الفاتورة ليها مرتجع',
                msg: `الفاتورة رقم #${t.invoiceId} ليها مرتجع مسجل، وحذفها دلوقتي هيزوّد المخزون مرتين. احذف المرتجع الأول وبعدين احذف الفاتورة.`
            });
            return;
        }
    }

    const msg = t.invoiceId ? `🚨 هل أنت متأكد من حذف الفاتورة رقم #${t.invoiceId} بالكامل؟` : `🚨 هل أنت متأكد من حذف هذه الحركة؟`;

    showCustomAlert({

        type: 'error',

        titleText: '⚠️ حذف نهائي',

        msg: msg + '\nسيتم حذف كافة السجلات المرتبطة وتعديل أرصدة المخازن والحسابات فوراً.',

        showCancel: true,

        confirmText: 'نعم، احذف نهائياً',

        onConfirm: async () => {

            if (window.isDeletingTransaction) return;
            window.isDeletingTransaction = true;

            try {

                const invId = (t.invoiceId != null && t.invoiceId !== '') ? String(t.invoiceId) : null;

                // تصفية السجلات المراد حذفها باستخدام مطابقة دقيقة للنوع لمنع حذف المرتجعات عند حذف المبيعات
                const itemsToRemove = invId ? transactions.filter(x => String(x.invoiceId) === invId && window.isMatchingInvoiceType(x.type, t.type)) : [t];

                // 🗑️ نقل للقمامة قبل الحذف

                const label = invId ? `فاتورة #${invId} (${t.type})` : `حركة: ${t.product || t.type}`;

                await trashManager.moveToTrash(itemsToRemove, 'transaction', label);

                const affectedRevertProducts = [];
                // 1. عكس المخزن
                itemsToRemove.forEach(item => {

                    const p = productsDB.find(p => p && (p.name === item.product || p.id === item.productId || p.id === item.product));

                    if (p) {
                        if (!affectedRevertProducts.includes(p)) affectedRevertProducts.push(p);

                        let factor = parseFloat(item.unitFactor) || 1;

                        if (item.unit && p.units) {

                            const u = p.units.find(u => u && u.unitName === item.unit);

                            if (u) factor = parseFloat(u.factor) || 1;

                        }

                        const baseQty = parseFloat(item.qty) * factor;

                        const activeWH = (item.warehouse || item.sourceWarehouse || (t && t.warehouse ? t.warehouse : '') || 'المخزن الرئيسي').trim();
                        if (!p.warehouseStocks) p.warehouseStocks = {};

                        const itType = String(item.type || (t && t.type) || '');

                        const varRef = {
                            barcode: item.barcode,
                            size: item.selectedSize || item.size,
                            color: item.selectedColor || item.color
                        };

                        if (typeof FashionStockEngine !== 'undefined' && typeof FashionStockEngine.applyMovement === 'function') {
                            if (itType.includes('تحويل')) {
                                const isReceived = (item.transferStatus === 'received') || (t && t.transferStatus === 'received') || (item.status === 'received');
                                if (isReceived) {
                                    const srcWH = (item.sourceWarehouse || 'المخزن الرئيسي').trim();
                                    const dstWH = (item.warehouse || '').trim();
                                    FashionStockEngine.applyMovement({
                                        product: p,
                                        variantRef: varRef,
                                        qtyDelta: baseQty,
                                        warehouseName: srcWH,
                                        allowCreateVariant: false
                                    });
                                    if (dstWH) {
                                        FashionStockEngine.applyMovement({
                                            product: p,
                                            variantRef: varRef,
                                            qtyDelta: -baseQty,
                                            warehouseName: dstWH,
                                            allowCreateVariant: false
                                        });
                                    }
                                }
                            } else {
                                let delta = 0;
                                if (itType.includes('مرتجع بيع')) {
                                    delta = -baseQty;
                                } else if (itType.includes('مرتجع شراء')) {
                                    delta = baseQty;
                                } else if (itType.includes('شراء') || itType.includes('تسوية') || itType.includes('جرد') || itType.includes('adj')) {
                                    delta = -baseQty;
                                } else if (itType.includes('بيع')) {
                                    delta = baseQty;
                                }
                                if (itType.includes('شراء') && !itType.includes('مرتجع') && item.previousCost !== undefined && item.previousCost !== null && !isNaN(parseFloat(item.previousCost))) {
                                    p.cost = parseFloat(item.previousCost);
                                }
                                if (delta !== 0) {
                                    FashionStockEngine.applyMovement({
                                        product: p,
                                        variantRef: varRef,
                                        qtyDelta: delta,
                                        warehouseName: activeWH,
                                        allowCreateVariant: false
                                    });
                                }
                            }
                        } else {
                            if (itType.includes('مرتجع بيع')) {
                                p.stock = Math.max(0, (parseFloat(p.stock) || 0) - baseQty);
                                p.warehouseStocks[activeWH] = Math.max(0, (parseFloat(p.warehouseStocks[activeWH]) || 0) - baseQty);
                            } else if (itType.includes('مرتجع شراء')) {
                                p.stock = (parseFloat(p.stock) || 0) + baseQty;
                                p.warehouseStocks[activeWH] = (parseFloat(p.warehouseStocks[activeWH]) || 0) + baseQty;
                            } else if (itType.includes('بيع')) {
                                p.stock = (parseFloat(p.stock) || 0) + baseQty;
                                p.warehouseStocks[activeWH] = (parseFloat(p.warehouseStocks[activeWH]) || 0) + baseQty;
                            } else if (itType.includes('شراء')) {
                                p.stock = Math.max(0, (parseFloat(p.stock) || 0) - baseQty);
                                p.warehouseStocks[activeWH] = Math.max(0, (parseFloat(p.warehouseStocks[activeWH]) || 0) - baseQty);
                                if (item.previousCost !== undefined && item.previousCost !== null && !isNaN(parseFloat(item.previousCost))) {
                                    p.cost = parseFloat(item.previousCost);
                                }
                            } else if (itType.includes('تسوية') || itType.includes('جرد') || itType.includes('adj')) {
                                p.stock = (parseFloat(p.stock) || 0) - baseQty;
                                p.warehouseStocks[activeWH] = (parseFloat(p.warehouseStocks[activeWH]) || 0) - baseQty;
                            } else if (itType.includes('تحويل')) {
                                if (item.transferStatus === 'received') {
                                    const srcWH = (item.sourceWarehouse || 'المخزن الرئيسي').trim();
                                    const dstWH = (item.warehouse || '').trim();
                                    if (!p.warehouseStocks) p.warehouseStocks = {};
                                    p.warehouseStocks[srcWH] = (parseFloat(p.warehouseStocks[srcWH]) || 0) + baseQty;
                                    if (dstWH) {
                                        p.warehouseStocks[dstWH] = Math.max(0, (parseFloat(p.warehouseStocks[dstWH]) || 0) - baseQty);
                                    }
                                    p.stock = Object.values(p.warehouseStocks).reduce((sum, q) => sum + (parseFloat(q) || 0), 0);
                                }
                            }

                            // عكس رصيد التشكيلة (المقاس واللون) في مصفوفة الصنف عند الحذف
                            if (p.variants && Array.isArray(p.variants)) {
                                const sSize = String(item.selectedSize || item.size || '').trim();
                                const sColor = String(item.selectedColor || item.color || '').trim();
                                if (sSize || sColor) {
                                    const cleanV = (s) => String(s || '').trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىي]/g, 'ي').replace(/\s+/g, ' ');
                                    const cSize = cleanV(sSize);
                                    const cColor = cleanV(sColor);
                                    const matchedVar = p.variants.find(v =>
                                        (!cSize || cleanV(v.size) === cSize) &&
                                        (!cColor || cleanV(v.color) === cColor)
                                    );
                                    if (matchedVar) {
                                        if (!matchedVar.warehouseStocks || typeof matchedVar.warehouseStocks !== 'object') matchedVar.warehouseStocks = {};
                                        if (itType.includes('مرتجع بيع')) {
                                            matchedVar.stock = Math.max(0, (parseFloat(matchedVar.stock) || 0) - baseQty);
                                            matchedVar.warehouseStocks[activeWH] = Math.max(0, (parseFloat(matchedVar.warehouseStocks[activeWH]) || 0) - baseQty);
                                        } else if (itType.includes('مرتجع شراء')) {
                                            matchedVar.stock = (parseFloat(matchedVar.stock) || 0) + baseQty;
                                            matchedVar.warehouseStocks[activeWH] = (parseFloat(matchedVar.warehouseStocks[activeWH]) || 0) + baseQty;
                                        } else if (itType.includes('بيع')) {
                                            matchedVar.stock = (parseFloat(matchedVar.stock) || 0) + baseQty;
                                            matchedVar.warehouseStocks[activeWH] = (parseFloat(matchedVar.warehouseStocks[activeWH]) || 0) + baseQty;
                                        } else if (itType.includes('شراء')) {
                                            matchedVar.stock = Math.max(0, (parseFloat(matchedVar.stock) || 0) - baseQty);
                                            matchedVar.warehouseStocks[activeWH] = Math.max(0, (parseFloat(matchedVar.warehouseStocks[activeWH]) || 0) - baseQty);
                                        } else if (itType.includes('تسوية') || itType.includes('جرد') || itType.includes('adj')) {
                                            matchedVar.stock = Math.max(0, (parseFloat(matchedVar.stock) || 0) - baseQty);
                                            matchedVar.warehouseStocks[activeWH] = Math.max(0, (parseFloat(matchedVar.warehouseStocks[activeWH]) || 0) - baseQty);
                                        } else if (itType.includes('تحويل')) {
                                            if (item.transferStatus === 'received') {
                                                const srcWH = (item.sourceWarehouse || 'المخزن الرئيسي').trim();
                                                const dstWH = (item.warehouse || '').trim();
                                                if (!matchedVar.warehouseStocks) matchedVar.warehouseStocks = {};
                                                matchedVar.warehouseStocks[srcWH] = (parseFloat(matchedVar.warehouseStocks[srcWH]) || 0) + baseQty;
                                                if (dstWH) matchedVar.warehouseStocks[dstWH] = Math.max(0, (parseFloat(matchedVar.warehouseStocks[dstWH]) || 0) - baseQty);
                                                matchedVar.stock = Object.values(matchedVar.warehouseStocks).reduce((sum, q) => sum + (parseFloat(q) || 0), 0);
                                            }
                                        }
                                    }
                                }
                                if (window.FashionStockEngine && typeof window.FashionStockEngine.syncProductTotals === 'function') {
                                    window.FashionStockEngine.syncProductTotals(p);
                                } else if (p.variants.length > 0) {
                                    p.stock = p.variants.reduce((sum, v) => sum + (parseFloat(v.stock) || 0), 0);
                                    p.warehouseStocks[activeWH] = p.variants.reduce((sum, v) => {
                                        const vWh = (v.warehouseStocks && v.warehouseStocks[activeWH] !== undefined)
                                            ? parseFloat(v.warehouseStocks[activeWH])
                                            : 0;
                                        return sum + (isNaN(vWh) ? 0 : vWh);
                                    }, 0);
                                }
                            }
                        }

                    }

                });

                // 2. الحذف من المصفوفة والتحقق من الربط لتنظيف علامة الإرجاع

                const originalInvIdToClean = itemsToRemove.find(it => it.originalInvoiceId)?.originalInvoiceId;

                const originalTypeToClean = itemsToRemove[0]?.type.includes('بيع') ? 'بيع' : 'شراء';

                if (invId) {

                    transactions = transactions.filter(x => !(String(x.invoiceId) === invId && window.isMatchingInvoiceType(x.type, t.type)));

                    // 🛑 الحذف النهائي من قاعدة البيانات

                    const invIdStr = invId.toString();

                    const invIdNum = !isNaN(Number(invId)) ? Number(invId) : null;
                    const searchKeys = invIdNum !== null ? [invIdStr, invIdNum] : [invIdStr];

                    // البحث عن المعرفات الفرعية (id) في قاعدة البيانات لهذه السجلات

                    const dbItems = await db.transactions

                        .where('invoiceId').anyOf(searchKeys)

                        .toArray();

                    // فلترة السجلات التي تطابق النوع بدقة لضمان عدم حذف المرتجعات عند حذف المبيعات

                    const idsToDelete = dbItems

                        .filter(x => window.isMatchingInvoiceType(x.type, t.type))

                        .map(x => x.id);

                    if (idsToDelete.length > 0) {

                        await db.transactions.bulkDelete(idsToDelete);

                    }

                    // تنظيف فوري متزامن لبنود الفاتورة في جدول transaction_items مع فلتر النوع
                    if (window.BayanSQLite && window.BayanSQLite.db) {
                        try {
                            const tType = t && t.type ? String(t.type).replace(/📤|📥|↩️|⚖️/g, '').trim() : '';
                            if (tType) {
                                window.BayanSQLite.db.run("DELETE FROM transaction_items WHERE invoiceId = ? AND (type = ? OR type LIKE ?);", [String(invId), tType, `%${tType}%`]);
                            } else {
                                window.BayanSQLite.db.run("DELETE FROM transaction_items WHERE invoiceId = ?;", [String(invId)]);
                            }
                            window.BayanSQLite._isDirty = true;
                        } catch (tiErr) { }
                    }

                } else {

                    // لو حركة فردية بدون رقم فاتورة

                    const targetId = t.id;

                    if (targetId) await db.transactions.delete(targetId);

                    transactions.splice(idx, 1);

                }

                // 3. تنظيف علامة الإرجاع (is_returned) في الفاتورة الأصلية إذا لم يتبقَ لها مرتجعات أخرى

                if (originalInvIdToClean) {

                    const remainingReturns = transactions.filter(x => x.originalInvoiceId == originalInvIdToClean && x.type.includes('مرتجع'));

                    if (remainingReturns.length === 0) {

                        transactions.forEach(x => {

                            if (x.invoiceId == originalInvIdToClean && x.type.includes(originalTypeToClean) && !x.type.includes('مرتجع')) {

                                x.is_returned = false;

                            }

                        });

                    }

                }

                if (typeof db !== 'undefined' && db && db.products && affectedRevertProducts.length > 0) {
                    await db.products.bulkPut(affectedRevertProducts);
                } else if (typeof saveData === 'function') {
                    await saveData();
                }

                if (window.BayanNetworkHub && typeof window.BayanNetworkHub.onDataSaved === 'function') {
                    window.BayanNetworkHub.onDataSaved();
                }

                // ☁️ مزامنة فورية لحذف الفاتورة مع سحابة Supabase وإبلاغ الموبايل والتابلت
                if (window.BayanSupabaseSync && typeof window.BayanSupabaseSync.deleteInvoiceFromCloud === 'function') {
                    window.BayanSupabaseSync.deleteInvoiceFromCloud(invId || t.id, t.total || 0, t.warehouse || 'المخزن الرئيسي');
                }

                if (typeof invalidateStockCache === 'function') invalidateStockCache();
                if (typeof window.invalidateStockCache === 'function') window.invalidateStockCache();
                window.accountBalancesCache = {};
                window._dailyReportNeedsRefresh = true;
                window._invoicesNeedsRefresh = true;
                window._historyNeedsRefresh = true;
                window._accountsNeedsRefresh = true;
                window._inventoryNeedsRefresh = true;
                window._analysisNeedsRefresh = true;
                window._wrNeedsRefresh = true;
                window._cachedDailyReportPriorBalance = null;
                window._bayanLastDataChangeTime = Date.now();
                if (window._loadedTxDateRanges) window._loadedTxDateRanges.clear();

                renderInvoicesTable();

                if (typeof renderAccountsTable === 'function') renderAccountsTable();

                if (typeof renderHistoryTable === 'function') renderHistoryTable();

                if (typeof renderDailyMovementReport === 'function') renderDailyMovementReport();

                if (typeof renderInventoryTable === 'function') renderInventoryTable();

                if (typeof updateCashBoxDisplay === 'function') updateCashBoxDisplay();

                if (window.BayanFraudRadar && typeof window.BayanFraudRadar.recordEvent === 'function' && t) {
                    const delTotal = (typeof invItems !== 'undefined' && Array.isArray(invItems) && invItems.length > 0)
                        ? invItems.reduce((s, it) => s + (parseFloat(it.total) || parseFloat(it.price) || 0), 0)
                        : (parseFloat(t.total) || parseFloat(t.price) || 0);
                    window.BayanFraudRadar.recordEvent('invoice_delete', {
                        invoiceId: String(t.invoiceId || t.id || ''),
                        amount: delTotal,
                        details: `حذف مستند (${t.type || 'فاتورة'}) رقم #${t.invoiceId || t.id || ''} — العميل/الجهة: ${t.partner || '-'}`
                    });
                }

                showToast("✅ تم النقل للسلة وتصحيح الأرصدة بنجاح.");

                closeCustomModal();

            } finally {
                window.isDeletingTransaction = false;
            }

        }

    });

}

// دالة مساعدة لعرض مودال احترافي للمحتوى

function viewOldInvoice(invoiceId, type = 'بيع', autoSwitch = true) {
    if (autoSwitch) {
        if (typeof hasPermission === 'function' && !hasPermission('docs_view')) {
            return; // منع التحويل التلقائي لقسم الفواتير لمن ليس لديه صلاحية عرض الفواتير
        }
        switchSection('invoices');
    }

    // تصفير الفلاتر لضمان ظهور الفاتورة

    if (document.getElementById('invoicesDateFrom')) document.getElementById('invoicesDateFrom').value = '';

    if (document.getElementById('invoicesDateTo')) document.getElementById('invoicesDateTo').value = '';

    // تحديد نوع الفلترة في جدول الفواتير وتحديث التبويب النشط

    const filterEl = document.getElementById('invoicesTypeFilter');

    if (filterEl) {

        let cleanType = 'all';
        if (type.includes('مرتجع بيع')) cleanType = 'مرتجع بيع';
        else if (type.includes('مرتجع شراء')) cleanType = 'مرتجع شراء';
        else if (type.includes('بيع')) cleanType = 'بيع';
        else if (type.includes('شراء')) cleanType = 'شراء';
        else if (type.includes('قبض')) cleanType = 'قبض';
        else if (type.includes('صرف')) cleanType = 'صرف';
        else if (type.includes('تحويل')) cleanType = 'تحويل';
        else if (type.includes('تسوية')) cleanType = 'تسوية';

        filterEl.value = cleanType;

        document.querySelectorAll('.invoice-tab').forEach(btn => {
            const bTxt = btn.innerText.trim();
            btn.classList.toggle('active', cleanType === 'all' ? bTxt.includes('الكل') : bTxt.includes(cleanType));
        });

    }

    if (document.getElementById('invoicesSearchId')) document.getElementById('invoicesSearchId').value = invoiceId;

    renderInvoicesTable();

    if (document.getElementById('statementModal')) document.getElementById('statementModal').classList.add('hidden');

    setTimeout(() => {

        if (typeof viewInvoiceItems === 'function') viewInvoiceItems(invoiceId, type);

    }, 300);

}

// ================= منطق كشف الحساب (Account Statement) =================
window.deleteInvoiceGlobal = async function (invId, type, optTxId = '') {
    if (!invId && !optTxId) return;
    const idx = transactions.findIndex(t => {
        if (!t) return false;
        if (optTxId && String(t.id) === String(optTxId)) return true;
        const matchId = (t.invoiceId == invId || t.id == invId);
        if (!matchId) return false;
        if (type && t.type && !t.type.includes(type)) return false;
        return true;
    });
    if (idx !== -1 && typeof deleteTransaction === 'function') {
        await deleteTransaction(idx);
    } else {
        if (typeof showToast === 'function') showToast('لم يتم العثور على الفاتورة المطلوبة للحذف', 'error');
    }
};

// ================= تقرير المديونيات (Debt Tracking) =================
