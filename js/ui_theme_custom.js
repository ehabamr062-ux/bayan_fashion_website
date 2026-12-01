// ============================================================
//  تخصيص المظهر والخلفيات وشعار المؤسسة (Theme & Customization)
// ============================================================
window.openNewBayanWindow = function () {
    try {
        if (typeof openNewInvoiceTab === 'function') {
            return openNewInvoiceTab('sales');
        } else if (typeof switchSection === 'function') {
            switchSection('sales');
            if (typeof showToast === 'function') {
                showToast("📑 تم فتح شاشة المبيعات!", "success");
            }
            return;
        }
    } catch (e) {
        console.warn("openNewBayanWindow notice:", e);
    }
};

// 📑 الاستماع لأمر فتح فاتورة جديدة من اختصار لوحة المفاتيح Ctrl+N في بيئة إلكترون
if (typeof require !== 'undefined') {
    try {
        const { ipcRenderer } = require('electron');
        if (ipcRenderer && !window._bayanNewInvoiceTabListenerAttached) {
            window._bayanNewInvoiceTabListenerAttached = true;
            ipcRenderer.on('trigger-new-invoice-tab', () => {
                if (typeof window.openNewBayanWindow === 'function') {
                    window.openNewBayanWindow();
                } else if (typeof switchSection === 'function') {
                    switchSection('sales', true);
                }
            });
        }
    } catch (e) { }
}

function updateSubscriptionUI(hwid, plan, daysLeft) {
    const hwidEl = document.getElementById('modalSubHwid');
    const planEl = document.getElementById('modalSubPlan');
    const countEl = document.getElementById('modalSubCountdown');
    const displayHwid = document.getElementById('displayHwid');

    const startDateEl = document.getElementById('modalSubStartDate');
    const daysUsedEl = document.getElementById('modalSubDaysUsed');
    const transferPhoneEl = document.getElementById('modalSubTransferPhone');

    const displayMachineId = document.getElementById('displayMachineId');

    if (typeof window.updateUnifiedHwidDisplay === 'function') {
        window.updateUnifiedHwidDisplay(hwid);
    } else {
        if (displayHwid) displayHwid.innerText = hwid;
        if (displayMachineId) displayMachineId.innerText = hwid;
        if (hwidEl) hwidEl.innerText = hwid;
    }

    // تمييز كارت الباقة النشط
    const oldPlan = window.currentBayanPlanUIState || 'باقة نسخة المجانية';
    window.currentBayanPlanUIState = plan;

    if (oldPlan === 'باقة نسخة المجانية' && plan !== 'باقة نسخة المجانية') {
        setStore('bayan_paid_start_date', new Date().toISOString());
    }
    if (plan !== 'باقة نسخة المجانية' && !getStore('bayan_paid_start_date')) {
        setStore('bayan_paid_start_date', new Date().toISOString());
    }

    document.querySelectorAll('.plan-card').forEach(card => card.classList.remove('active-plan'));
    const activeCard = document.getElementById('plan-' + plan);
    if (activeCard) activeCard.classList.add('active-plan');

    if (!hwidEl || !planEl || !countEl) return;
    planEl.innerText = plan;

    // حساب تاريخ التفعيل والأيام المستخدمة
    const installDateStr = getStore('bayan_install_date');
    if (installDateStr) {
        const installDate = new Date(installDateStr);
        if (startDateEl) startDateEl.innerText = installDate.toLocaleDateString('ar-EG');

        const today = new Date();
        const diffTime = Math.abs(today - installDate);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        if (daysUsedEl) daysUsedEl.innerText = diffDays + " يوم";
    }

    // استرجاع رقم التحويل
    if (transferPhoneEl) {
        transferPhoneEl.value = getStore('bayan_sub_transfer_phone') || "";
    }

    // تحديث بطاقة المزامنة السحابية
    const cloudStatusEl = document.getElementById('modalSubCloudStatus');
    const cloudExpEl = document.getElementById('modalSubCloudExpiryText');
    if (cloudStatusEl) {
        if (typeof window.isCloudSyncAllowed === 'function' && window.isCloudSyncAllowed()) {
            cloudStatusEl.innerHTML = '<span style="color: #059669; font-weight: 800;">مفعلة ونشطة 🟢</span>';
            const serverExp = (typeof getStore === 'function') ? getStore('bayan_cloud_server_expiry') : null;
            if (cloudExpEl && serverExp) {
                try {
                    const d = new Date(serverExp);
                    cloudExpEl.innerText = 'تجديد السيرفر: ' + d.toLocaleDateString('ar-EG');
                    cloudExpEl.style.color = '#047857';
                } catch (e) { cloudExpEl.innerText = ''; }
            } else if (cloudExpEl) {
                cloudExpEl.innerText = 'سيرفر سحابي متصل';
                cloudExpEl.style.color = '#047857';
            }
        } else {
            cloudStatusEl.innerHTML = '<span style="color: #64748b; font-weight: 800;">باقة أوفلاين 💻</span>';
            if (cloudExpEl) {
                cloudExpEl.innerText = 'المزامنة السحابية غير مشمولة';
                cloudExpEl.style.color = '#94a3b8';
            }
        }
    }

    if (daysLeft <= 0) {
        countEl.innerText = "🛑 انتهى الاشتراك";
        countEl.style.color = '#ef4444';
    } else {
        countEl.innerText = `متبقي ${daysLeft} يوم`;
        if (daysLeft < 7) {
            countEl.style.color = '#ef4444';
            countEl.innerHTML += ' <span style="animation: blinkingSub 1s infinite alternate; display: inline-block;">⚠️</span>';

            // إظهار تنبيه في الإشعارات
            if (daysLeft <= 3) {
                showToast(`⚠️ تنبيه: اشتراكك (${plan}) سينتهي خلال ${daysLeft} أيام!`, "warning");
            }
        } else {
            countEl.style.color = '#10b981';
        }
    }
}

// إظهار نافذة باقتك المنبثقة
window.showPackageFeatures = function (planName) {
    const modal = document.getElementById('packageFeaturesModal');
    const list = document.getElementById('featPlanList');
    const nameEl = document.getElementById('featPlanName');
    const iconEl = document.getElementById('featPlanIcon');
    const descEl = document.getElementById('featPlanDescription');

    if (!modal || !list) return;

    // توحيد أسماء الباقات لتشمل المسميات المختلفة
    if (planName === 'الباقة الأساسية') planName = 'الباقة الشهرية';
    else if (planName === 'الباقة المتقدمة') planName = 'الباقة السنوية';
    else if (planName === 'الباقة الاحترافية') planName = 'الباقة مدى الحياة';

    // إعادة ضبط التبويبات للوضع الافتراضي (المميزات)
    switchPackageTab('features');

    let icon = "🚀";
    let commonItems = [
        "إدارة مبيعات ومشتريات احترافية",
        "نظام مخازن وحسابات متكامل",
        "تقارير أرباح وخسائر دقيقة",
        "دعم فني وتحديثات مستمرة",
        "أرشفة وحماية بيانات"
    ];
    let extraItems = [];

    const isCloud = window.isCloudPricingActive;
    if (planName === 'باقة نسخة المجانية') {
        icon = "🌱";
        extraItems = ["<span style='color:#ef4444; font-weight:bold;'>✖ محدودة بـ 200 فاتورة فقط للتجربة محلياً</span>"];
    } else if (planName === 'الباقة الشهرية') {
        icon = isCloud ? "☁️" : "🌱";
        extraItems = isCloud ?
            ["✔ عدد فواتير ومخازن غير محدود ♾️", "✔ سيرفر سحابي مخصص ومحمي ☁️", "✔ ربط تطبيق الموبايل ومتابعة المحل من أي مكان 📱", "✔ إمكانية ربط أي جهاز إضافي 💻", "✔ دعم فني وتحديثات متواصلة للنظام"] :
            ["✔ عدد فواتير ومخازن غير محدود ♾️", "✔ نظام محلي سريع ومستقر 100% بدون نت", "✔ دعم فني وتحديثات مستمرة"];
    } else if (planName === 'الباقة السنوية') {
        icon = isCloud ? "☁️" : "🚀";
        extraItems = isCloud ?
            ["✔ سيرفر سنوي متواصل بدون انقطاع ☁️", "✔ مزامنة سحابية لحظية بين جميع الأجهزة وتطبيق الموبايل 📱", "✔ نسخ احتياطي سحابي تلقائي مشفر 🛡️", "✔ دعم فني VIP فائق الأولوية", "✔ توفير ضخم: وفر 1,400 جنيه مقارنة بالشهري!"] :
            ["✔ نسخ احتياطي محلي تلقائي وآمن", "✔ دعم فني VIP وأولوية قصوى", "✔ توفير 600 جنيه سنوياً!"];
    } else if (planName === 'الباقة مدى الحياة') {
        icon = "👑";
        extraItems = isCloud ?
            ["✔ امتلاك البرنامج للأبد (ترخيص دائم بدون اشتراك إجباري)", "✔ عدد فواتير ومخازن وأصناف غير محدود ♾️", "✔ خيار ربط تطبيق الموبايل والأجهزة بمزامنة شهرية رمزية (100 ج.م/شهرياً فقط) 📱", "✔ دعم فني شامل وتحديثات مدى الحياة"] :
            ["✔ امتلاك البرنامج للأبد بدون أي اشتراك إجباري", "✔ عدد فواتير ومخازن غير محدود ♾️", "✔ دعم فني شامل وتحديثات مدى الحياة"];
    }

    nameEl.innerText = planName;
    iconEl.innerText = icon;
    if (descEl) descEl.innerHTML = `باقة <b>${planName}</b> تمنحك الوصول للميزات التالية:`;

    list.innerHTML = '';
    [...commonItems, ...extraItems].forEach(item => {
        const li = document.createElement('li');
        li.style.display = "flex";
        li.style.alignItems = "center";
        li.style.gap = "10px";
        li.style.padding = "10px";
        li.style.background = "#f8fafc";
        li.style.borderRadius = "10px";
        li.style.fontSize = "0.9rem";
        li.style.border = "1px solid #e2e8f0";

        const isLimit = item.includes('✖');
        li.innerHTML = `<span style="color: ${isLimit ? '#ef4444' : '#3b82f6'}; font-size: 1.1rem; font-weight:bold;">${isLimit ? '✖' : '✔'}</span> ${item}`;
        list.appendChild(li);
    });

    // حساب الإحصائيات لتبويب الاستهلاك
    calculateUsageStats(planName);

    modal.classList.remove('hidden');
};

window.switchPackageTab = function (tab) {
    const btnFeat = document.getElementById('tabFeatures');
    const btnUsage = document.getElementById('tabUsage');
    const contentFeat = document.getElementById('contentFeatures');
    const contentUsage = document.getElementById('contentUsage');

    if (!btnFeat || !btnUsage) return;

    if (tab === 'features') {
        // تلوين تبويب المميزات بالأخضر (بناءً على طلبك الجديد)
        btnFeat.classList.add('active');
        btnFeat.style.background = "#10b981";
        btnFeat.style.color = "white";
        btnFeat.style.boxShadow = "0 4px 10px rgba(16, 185, 129, 0.3)";

        btnUsage.classList.remove('active');
        btnUsage.style.background = "transparent";
        btnUsage.style.color = "#64748b";
        btnUsage.style.boxShadow = "none";

        if (contentFeat) contentFeat.classList.remove('hidden');
        if (contentUsage) contentUsage.classList.add('hidden');
    } else {
        // تلوين تبويب الاستهلاك بالأزرق
        btnUsage.classList.add('active');
        btnUsage.style.background = "#3b82f6";
        btnUsage.style.color = "white";
        btnUsage.style.boxShadow = "0 4px 10px rgba(59, 130, 246, 0.3)";

        btnFeat.classList.remove('active');
        btnFeat.style.background = "transparent";
        btnFeat.style.color = "#64748b";
        btnFeat.style.boxShadow = "none";

        if (contentFeat) contentFeat.classList.add('hidden');
        if (contentUsage) contentUsage.classList.remove('hidden');
    }
};

function calculateUsageStats(planName) {
    if (typeof transactions === 'undefined') return;

    const paidStartDateStr = getStore('bayan_paid_start_date');
    let filteredTransactions = transactions;

    if (planName === 'باقة نسخة المجانية') {
        // للنسخة المجانية: نعرض العمليات التي تمت قبل بداية أي اشتراك مدفوع (إن وجد) لضمان استقلالها
        if (paidStartDateStr) {
            const startDate = new Date(paidStartDateStr);
            filteredTransactions = transactions.filter(t => {
                const tDate = new Date(t.dateISO || t.date);
                return tDate < startDate;
            });
        }
    } else {
        // للباقات المدفوعة: نعرض فقط العمليات التي تمت منذ بداية الاشتراك الفعلي
        if (paidStartDateStr) {
            const startDate = new Date(paidStartDateStr);
            filteredTransactions = transactions.filter(t => {
                const tDate = new Date(t.dateISO || t.date);
                return tDate >= startDate;
            });
        }
    }

    // تجميع الفواتير حسب النوع (معرف فريد لكل فاتورة) من القائمة المفلترة
    const salesInvoices = new Set(filteredTransactions.filter(t => t.type && t.type.includes('بيع') && !t.type.includes('مرتجع') && t.invoiceId).map(t => t.invoiceId)).size;
    const purchaseInvoices = new Set(filteredTransactions.filter(t => t.type && t.type.includes('شراء') && !t.type.includes('مرتجع') && t.invoiceId).map(t => t.invoiceId)).size;
    const returnInvoices = new Set(filteredTransactions.filter(t => t.type && t.type.includes('مرتجع') && t.invoiceId).map(t => t.invoiceId)).size;
    const financialOps = filteredTransactions.filter(t => (t.type && (t.type.includes('قبض') || t.type.includes('صرف'))) && t.invoiceId).length;
    const otherOps = filteredTransactions.filter(t => (t.type && (t.type.includes('تسوية') || t.type.includes('تحويل'))) && t.invoiceId).length;

    const totalUsed = salesInvoices + purchaseInvoices + returnInvoices + financialOps + otherOps;
    const limit = (planName === 'باقة نسخة المجانية') ? 200 : Infinity;

    if (document.getElementById('usageTotalCount')) document.getElementById('usageTotalCount').innerText = totalUsed;
    const remainEl = document.getElementById('usageRemaining');
    const percentText = document.getElementById('usagePercentText');
    const progressBar = document.getElementById('usageProgressBar');

    if (limit === Infinity) {
        if (remainEl) { remainEl.innerText = "∞ (غير محدود)"; remainEl.style.color = "#10b981"; }
        if (percentText) percentText.innerText = "0%";
        if (progressBar) progressBar.style.width = "0%";
    } else {
        const remaining = Math.max(0, limit - totalUsed);
        if (remainEl) {
            remainEl.innerText = remaining;
            remainEl.style.color = remaining > 10 ? "#10b981" : "#ef4444";
        }

        const percent = Math.min(100, Math.round((totalUsed / limit) * 100));
        if (percentText) percentText.innerText = percent + "%";
        if (progressBar) {
            progressBar.style.width = percent + "%";
            progressBar.style.background = percent > 90 ? "#ef4444" : (percent > 70 ? "#f59e0b" : "#3b82f6");
        }
    }

    // ملء الجدول التفصيلي
    const detailsBody = document.getElementById('usageDetailsBody');
    if (detailsBody) {
        detailsBody.innerHTML = `
                    <tr><td style="padding:10px; border-bottom:1px solid #eee;">🛒 فواتير المبيعات</td><td style="text-align:center; font-weight:bold;">${salesInvoices}</td></tr>
                    <tr><td style="padding:10px; border-bottom:1px solid #eee;">🧺 فواتير المشتريات</td><td style="text-align:center; font-weight:bold;">${purchaseInvoices}</td></tr>
                    <tr><td style="padding:10px; border-bottom:1px solid #eee;">🔄 المرتجعات</td><td style="text-align:center; font-weight:bold;">${returnInvoices}</td></tr>
                    <tr><td style="padding:10px; border-bottom:1px solid #eee;">💵 سندات (قبض/صرف)</td><td style="text-align:center; font-weight:bold;">${financialOps}</td></tr>
                    <tr><td style="padding:10px;">⚖️ عمليات أخرى</td><td style="text-align:center; font-weight:bold;">${otherOps}</td></tr>
                `;
    }
}

// دالة نسخ النصوص للحافظة
function showPLReport() {
    let totalSales = 0;
    let totalCost = 0;
    let totalExpenses = 0;
    let totalReceiptsOther = 0;

    // 1. حساب المبيعات والتكلفة من العمليات
    transactions.forEach(t => {
        if (t.type && t.type.includes('بيع') && !t.type.includes('مرتجع')) {
            totalSales += parseFloat(t.total) || 0;
            // استخدام الربح المحفوظ مباشرةً إن وُجد (يراعي الوحدات الفرعية)
            if (t.profit !== undefined && t.profit !== null && t.profit !== '') {
                totalCost += (parseFloat(t.total) || 0) - (parseFloat(t.profit) || 0);
            } else {
                // احتياطي: حساب من تكلفة المنتج الأساسية
                const p = productsDB.find(prod => prod.name === t.product);
                const cost = p ? (parseFloat(p.cost) || 0) : 0;
                totalCost += cost * (parseFloat(t.qty) || 0);
            }
        } else if (t.type && t.type.includes('مرتجع بيع')) {
            totalSales -= parseFloat(t.total) || 0;
            if (t.profit !== undefined && t.profit !== null && t.profit !== '') {
                totalCost -= Math.max(0, (parseFloat(t.total) || 0) - Math.abs(parseFloat(t.profit) || 0));
            } else {
                const p = productsDB.find(prod => prod.name === t.product);
                const cost = p ? (parseFloat(p.cost) || 0) : 0;
                totalCost -= cost * (parseFloat(t.qty) || 0);
            }
        }
        if (t.type === 'قبض' && !t.isSale) {
            totalReceiptsOther += parseFloat(t.total) || 0;
        }
        if (t.type === 'صرف') {
            totalExpenses += parseFloat(t.total) || 0;
        }
    });

    const grossProfit = totalSales - totalCost;
    const netProfit = grossProfit + totalReceiptsOther - totalExpenses;

    const html = `
                <div style="text-align:right; padding:10px;">
                    <div style="display:grid; grid-template-columns: 1fr 1fr; gap:15px; margin-top:15px;">
                        <div style="padding:15px; background:#e8f5e9; border-radius:10px; border-right:5px solid #2e7d32;">
                            <label style="color:#2e7d32; display:block; margin-bottom:5px;">💰 إجمالي المبيعات</label>
                            <span style="font-size:1.5rem; font-weight:bold;">${totalSales.toLocaleString()} ج.م</span>
                        </div>
                        <div style="padding:15px; background:#fff3e0; border-radius:10px; border-right:5px solid #ef6c00;">
                            <label style="color:#ef6c00; display:block; margin-bottom:5px;">📉 إجمالي التكلفة</label>
                            <span style="font-size:1.5rem; font-weight:bold;">${totalCost.toLocaleString()} ج.م</span>
                        </div>
                        <div style="padding:15px; background:#ffebee; border-radius:10px; border-right:5px solid #c62828;">
                            <label style="color:#c62828; display:block; margin-bottom:5px;">💸 إجمالي المصروفات</label>
                            <span style="font-size:1.5rem; font-weight:bold;">${totalExpenses.toLocaleString()} ج.م</span>
                        </div>
                        <div style="padding:15px; background:#e3f2fd; border-radius:10px; border-right:5px solid #1565c0;">
                            <label style="color:#1565c0; display:block; margin-bottom:5px;">💵 مقبوضات أخرى</label>
                            <span style="font-size:1.5rem; font-weight:bold;">${totalReceiptsOther.toLocaleString()} ج.م</span>
                        </div>
                    </div>
                    <div style="margin-top:20px; padding:20px; background:linear-gradient(135deg, #c5a059, #8c6a24); color:white; border-radius:12px; text-align:center;">
                        <div style="font-size:1.1rem; opacity:0.9;">الربح الصافي النهائي</div>
                        <div style="font-size:2.5rem; font-weight:900;">${netProfit.toLocaleString()} ج.م</div>
                    </div>
                </div>
            `;

    showCustomAlert({
        title: "📊 تقرير تحليل المبيعات الشامل",
        message: html,
        icon: "💰",
        type: "info"
    });
}

function showInventoryBalanceReport() {
    let totalQty = 0;
    let totalValue = 0;
    let categories = {};

    productsDB.forEach(p => {
        const qty = parseFloat(p.qty) || 0;
        const cost = parseFloat(p.cost) || 0;
        totalQty += qty;
        totalValue += qty * cost;

        if (p.category) {
            if (!categories[p.category]) categories[p.category] = { qty: 0, val: 0 };
            categories[p.category].qty += qty;
            categories[p.category].val += qty * cost;
        }
    });

    const html = `
                <div style="text-align:right;">
                    <div style="display:flex; justify-content:space-around; margin:20px 0; background:var(--bg-color); padding:15px; border-radius:10px;">
                        <div>
                            <div style="color:var(--text-secondary);">إجمالي القطع</div>
                            <div style="font-size:1.8rem; font-weight:bold; color:var(--accent-gold);">${totalQty.toLocaleString()}</div>
                        </div>
                        <div style="border-left:1px solid var(--border-color);"></div>
                        <div>
                            <div style="color:var(--text-secondary);">إجمالي القيمة المالية</div>
                            <div style="font-size:1.8rem; font-weight:bold; color:var(--main-green);">${totalValue.toLocaleString()} ج.م</div>
                        </div>
                    </div>
                    <h4 style="margin-bottom:10px;">🏠 أرصدة الفروع والمخازن المشتركة:</h4>
                    <div style="max-height:250px; overflow-y:auto; border:1px solid var(--border-color); border-radius:12px; margin-bottom:20px; box-shadow:0 4px 15px rgba(0,0,0,0.05);">
                        <table style="width:100%; border-collapse:collapse; background:#ffffff;">
                            <thead style="background:#f8fafc; border-bottom:2px solid var(--gold);">
                                <tr>
                                    <th style="padding:12px; text-align:right;">المخزن / الفرع</th>
                                    <th style="padding:12px;">الأصناف</th>
                                    <th style="padding:12px;">الكمية</th>
                                    <th style="padding:12px;">القيمة المالية (تكلفة)</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${warehouses.map(w => {
        let iCount = 0, qSum = 0, vSum = 0;
        productsDB.forEach(p => {
            const wStock = getWarehouseStock(p.name, w.name);
            if (wStock !== 0) {
                iCount++;
                qSum += wStock;
                vSum += (wStock * (parseFloat(p.cost) || 0));
            }
        });
        return `
                                    <tr style="border-bottom:1px solid #f1f5f9; transition:0.3s; cursor:default;">
                                        <td style="padding:12px; font-weight:bold; color:#2c3e50;">${w.name} ${currentUser && currentUser.warehouseName === w.name ? '<span style="color:var(--main-green); font-size:0.75rem;">(نشط)</span>' : ''}</td>
                                        <td style="padding:12px; text-align:center;">${iCount}</td>
                                        <td style="padding:12px; text-align:center; color:var(--main-green); font-weight:bold;">${qSum}</td>
                                        <td style="padding:12px; text-align:center; color:var(--main-blue); font-weight:bold;">${vSum.toLocaleString()} ج.م</td>
                                    </tr>`;
    }).join('')}
                            </tbody>
                        </table>
                    </div>

                    <h4 style="margin-bottom:10px;">📦 تحليل المخزون الكلي حسب التصنيف:</h4>
                    <div style="max-height:200px; overflow-y:auto; border:1px solid var(--border-color); border-radius:8px;">
                        ${Object.keys(categories).length > 0 ?
            `<table style="width:100%; border-collapse:collapse;">
                                <thead style="background:var(--table-header-bg);">
                                    <tr><th style="padding:8px; text-align:right;">التصنيف</th><th style="padding:8px;">الكمية</th><th style="padding:8px;">القيمة</th></tr>
                                </thead>
                                <tbody>
                                    ${Object.entries(categories).map(([name, data]) => `
                                        <tr style="border-bottom:1px solid var(--border-color);">
                                            <td style="padding:8px;">${name}</td>
                                            <td style="padding:8px; text-align:center;">${data.qty}</td>
                                            <td style="padding:8px; text-align:center;">${data.val.toLocaleString()}</td>
                                        </tr>
                                    `).join('')}
                                </tbody>
                            </table>` :
            `<p style="padding:15px; text-align:center;">لا توجد بيانات تصنيفات</p>`
        }
                    </div>
                </div>
            `;

    showCustomAlert({
        title: "🧱 تقرير رصيد المخزن الكلي",
        message: html,
        icon: "🧱",
        type: "success"
    });
}

function toggleSubscriptionModal(show) {
    const modal = document.getElementById('subscriptionModal');
    if (!modal) return;
    if (show) {
        if (typeof showSubscription === 'function') {
            showSubscription();
        } else {
            modal.classList.remove('hidden');
            modal.style.setProperty('display', 'flex', 'important');
        }
    } else {
        modal.classList.add('hidden');
        modal.style.setProperty('display', 'none', 'important');
    }
}

// --- وظائف شعار المؤسسة (Logo System) ---
function triggerLogoUpload() {
    document.getElementById('logoInputHidden').click();
}

function handleLogoUpload(input) {
    const file = input.files[0];
    if (!file) return;

    // التأكد من حجم الملف (اختياري)
    if (file.size > 2 * 1024 * 1024) {
        showToast("⚠️ حجم الصورة كبير جداً، يفضل أقل من 2 ميجابايت.", "warning");
        return;
    }

    const reader = new FileReader();
    reader.onload = function (e) {
        const rawBase64 = e.target.result;
        const img = new Image();
        img.onload = function () {
            let finalLogo = rawBase64;
            try {
                // ⚡ ضغط اللوجو تلقائياً إلى WebP بأبعاد قصوى 300x300 وحجم < 50KB بدلاً من 2MB
                const maxDim = 300;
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
                let webpLogo = canvas.toDataURL('image/webp', 0.78);
                if (!webpLogo || !webpLogo.startsWith('data:image/webp')) {
                    webpLogo = canvas.toDataURL('image/jpeg', 0.78);
                }
                // في حال كان الملف لا يزال أكبر من 50KB نضغطه بجودة أقل تلقائياً
                if (webpLogo.length > 68000) {
                    webpLogo = canvas.toDataURL('image/webp', 0.62);
                }
                finalLogo = webpLogo;
            } catch (_) {
                finalLogo = rawBase64;
            }

            try {
                setStore('bayan_business_logo', finalLogo);
                setStore('bayan_user_confirmed_custom_logo', 'true');
                updateLogoDisplays(finalLogo);
                showToast("تم ضغط وتحديث الشعار بصيغة WebP الخفيفة بنجاح ✅", "success");
            } catch (err) {
                showToast("⚠️ عذراً، مساحة التخزين ممتلئة. حاول استخدام صورة أصغر حجماً.", "error");
            }
        };
        img.onerror = function () {
            try {
                setStore('bayan_business_logo', rawBase64);
                setStore('bayan_user_confirmed_custom_logo', 'true');
                updateLogoDisplays(rawBase64);
                showToast("تم تحديث الشعار بنجاح ✅", "success");
            } catch (err) {
                showToast("⚠️ عذراً، مساحة التخزين ممتلئة.", "error");
            }
        };
        img.src = rawBase64;
    };
    reader.readAsDataURL(file);
}

function updateLogoDisplays(src) {
    const headerLogo = document.getElementById('headerLogo');
    const placeholder = document.getElementById('logoPlaceholder');
    const dashboardLogo = document.getElementById('dashboardLogoDisplay');
    const settingsPreview = document.getElementById('settingsLogoPreview');

    if (src) {
        if (headerLogo) {
            headerLogo.src = src;
            headerLogo.style.display = 'block';
        }
        if (placeholder) placeholder.style.display = 'none';

        if (dashboardLogo) {
            dashboardLogo.style.backgroundImage = `url(${src})`;
            dashboardLogo.innerHTML = '';
        }

        if (settingsPreview) {
            settingsPreview.style.backgroundImage = `url(${src})`;
            settingsPreview.innerHTML = '';
        }
    } else {
        if (headerLogo) {
            headerLogo.src = '';
            headerLogo.style.display = 'none';
        }
        if (placeholder) placeholder.style.display = 'block';

        if (dashboardLogo) {
            dashboardLogo.style.backgroundImage = 'none';
            dashboardLogo.innerHTML = '<span style="font-size: 2rem;">🏪</span>';
        }

        if (settingsPreview) {
            settingsPreview.style.backgroundImage = 'none';
            settingsPreview.innerHTML = '<span style="font-size: 3rem; opacity: 0.25;">🏢</span>';
        }
    }
    if (window.BayanOnlineOrders && typeof window.BayanOnlineOrders.refreshProfileBadge === 'function') {
        try { window.BayanOnlineOrders.refreshProfileBadge(); } catch (_) { }
    }
}

window.removeBusinessLogo = function () {
    try {
        if (typeof removeStore === 'function') removeStore('bayan_business_logo');
        if (window.AppStore) delete window.AppStore['bayan_business_logo'];
        updateLogoDisplays(null);
        showToast("تم حذف الشعار بنجاح ✅", "success");
    } catch (e) {
        console.error("Error removing business logo:", e);
    }
};

// --- نظام مغير الخلفيات (Wallpaper Logic) المطوّر ---
function toggleWallpaperMenu() {
    const menu = document.getElementById('wallpaperMenu');
    if (!menu) return;

    const isVisible = menu.classList.contains('visible');

    if (!isVisible) {
        menu.classList.remove('hidden');
        menu.classList.add('visible');
        // التأكد من تطبيق الحالة النشطة وتحديث المعرض عند الفتح
        const saved = getStore('bayan_wallpaper') || 'media/wallpapers/mountains.jpg';
        updateWallpaperActiveState(saved);
        loadCustomWallpapersToGallery();
    } else {
        menu.classList.remove('visible');
        menu.classList.add('hidden');
    }
}

// تطبيق فوري فائق السرعة للخلفية على كافة طبقات DOM وStyle Tags (0ms دون الحاجة لريلود)
function applyWallpaperToDom(bgCssVal) {
    let s = document.getElementById('bayan-instant-wallpaper-style');
    if (!s) {
        s = document.createElement('style');
        s.id = 'bayan-instant-wallpaper-style';
        document.head.appendChild(s);
    }
    if (!bgCssVal || bgCssVal === 'none') {
        s.textContent = '@media screen { html, body { background-image: none !important; background-color: #0f172a !important; } } @media print { html, body { background: #ffffff !important; background-image: none !important; } }';
        document.body.style.setProperty('background-image', 'none', 'important');
        document.body.style.setProperty('background-color', '#0f172a', 'important');
        document.documentElement.style.setProperty('background-image', 'none', 'important');
        document.documentElement.style.setProperty('background-color', '#0f172a', 'important');
        document.body.classList.remove('has-wallpaper');
        document.documentElement.classList.remove('has-wallpaper');
    } else {
        s.textContent = `
            @media screen { 
                html, body { 
                    background-image: ${bgCssVal} !important; 
                    background-size: cover !important; 
                    background-position: center !important; 
                    background-repeat: no-repeat !important; 
                } 
            }
            @media print {
                html, body, html.has-wallpaper, body.has-wallpaper, body.dark-mode {
                    background: #ffffff !important;
                    background-color: #ffffff !important;
                    background-image: none !important;
                    color: #000000 !important;
                }
            }
        `;
        document.body.style.setProperty('background-image', bgCssVal, 'important');
        document.body.style.setProperty('background-size', 'cover', 'important');
        document.body.style.setProperty('background-position', 'center', 'important');
        document.body.style.setProperty('background-repeat', 'no-repeat', 'important');
        document.documentElement.style.setProperty('background-image', bgCssVal, 'important');
        document.documentElement.style.setProperty('background-size', 'cover', 'important');
        document.documentElement.style.setProperty('background-position', 'center', 'important');
        document.body.classList.add('has-wallpaper');
        document.documentElement.classList.add('has-wallpaper');
    }
}
window.applyWallpaperToDom = applyWallpaperToDom;

// 🖨️ حماية دورة حياة الطباعة لمنع تسريب خلفيات الثيم والوضع الليلي للورق المطبوع
window.addEventListener('beforeprint', () => {
    document.body.style.setProperty('background-image', 'none', 'important');
    document.body.style.setProperty('background-color', '#ffffff', 'important');
    document.documentElement.style.setProperty('background-image', 'none', 'important');
    document.documentElement.style.setProperty('background-color', '#ffffff', 'important');
});
window.addEventListener('afterprint', () => {
    const curWp = (typeof getStore === 'function')
        ? (getStore('bayan_wallpaper') || getStore('pos_wallpaper') || 'media/wallpapers/mountains.jpg')
        : 'none';
    if (typeof applyWallpaperToDom === 'function') {
        if (curWp === 'none') {
            applyWallpaperToDom('none');
        } else if (curWp.startsWith('url(')) {
            applyWallpaperToDom(curWp);
        } else if (curWp.startsWith('data:') || curWp.startsWith('http') || curWp.startsWith('media/')) {
            applyWallpaperToDom(`url('${curWp}')`);
        } else {
            applyWallpaperToDom(`url(media/wallpapers/${curWp})`);
        }
    }
});

async function changeWallpaper(url, isCustom = false) {
    let bgCssVal = 'none';

    if (!url || url === 'none') {
        bgCssVal = 'none';
        applyWallpaperToDom('none');
        setStore('bayan_wallpaper', 'none');
        setStore('bayan_wallpaper_type', 'none');
        try {
            localStorage.setItem('bayan_wallpaper', 'none');
            localStorage.setItem('bayan_wallpaper_type', 'none');
        } catch (e) { }
    } else {
        if (url.startsWith('linear-gradient') || url.startsWith('radial-gradient')) {
            bgCssVal = url;
        } else if (url.startsWith('custom_')) {
            try {
                const custom = await db.wallpapers.where('name').equals(url).first();
                if (custom && custom.data) {
                    bgCssVal = `url('${custom.data}')`;
                } else {
                    bgCssVal = `url('${url}')`;
                }
            } catch (e) {
                console.error("Error retrieving custom wallpaper:", e);
                bgCssVal = `url('${url}')`;
            }
        } else {
            bgCssVal = `url('${url}')`;
            // تحميل مسبق للصورة لمنع أي وميض
            try {
                const preloader = new Image();
                preloader.src = url;
            } catch (e) { }
        }

        // تطبيق التغيير فوراً ولحظياً في نفس الثانية (0ms)
        applyWallpaperToDom(bgCssVal);
        setStore('bayan_wallpaper', url);
        setStore('bayan_wallpaper_type', isCustom ? 'custom' : 'preset');
        try {
            localStorage.setItem('bayan_wallpaper', url);
            localStorage.setItem('bayan_wallpaper_type', isCustom ? 'custom' : 'preset');
        } catch (e) { }
    }

    // إخفاء القائمة بعد الاختيار
    const menu = document.getElementById('wallpaperMenu');
    if (menu) {
        menu.classList.remove('visible');
        menu.classList.add('hidden');
    }

    // تنبيه نجاح فوري
    if (typeof showToast === 'function') showToast("تم تحديث مظهر البرنامج والخلفية فوراً ✨", "success");

    // تحديث العلامة النشطة فوراً في شريط شاشة الدخول وشاشات الاختيار
    updateWallpaperActiveState(url);
}
window.changeWallpaper = changeWallpaper;

function updateWallpaperActiveState(url) {
    const cleanUrl = String(url || 'none').trim();
    const noneBtn = document.getElementById('wp-btn-none');
    if (noneBtn) {
        if (cleanUrl === 'none' || !cleanUrl) {
            noneBtn.style.borderColor = '#d4af37';
            noneBtn.style.background = '#fff8e7';
            noneBtn.style.boxShadow = '0 0 0 3px rgba(212, 175, 55, 0.4)';
        } else {
            noneBtn.style.borderColor = '#999';
            noneBtn.style.background = '#eee';
            noneBtn.style.boxShadow = 'none';
        }
    }

    // تحديث كروت معرض الخلفيات داخل النافذة
    document.querySelectorAll('.wp-item-card').forEach(card => {
        card.classList.remove('active');
        const onclickAttr = card.getAttribute('onclick') || '';
        const bgStyle = card.style.backgroundImage || '';
        if (cleanUrl !== 'none') {
            if (onclickAttr.includes(cleanUrl) || bgStyle.includes(cleanUrl)) {
                card.classList.add('active');
            }
        }
    });

    // تحديث أزرار/كبسولات شريط الخلفيات السريع بشاشة تسجيل الدخول
    document.querySelectorAll('.wp-swatch').forEach(swatch => {
        swatch.classList.remove('active');
        const onclickAttr = swatch.getAttribute('onclick') || '';
        const bgStyle = swatch.style.background || swatch.style.backgroundImage || '';
        if (cleanUrl === 'none' || !cleanUrl) {
            if (swatch.classList.contains('swatch-default') || onclickAttr.includes("'none'")) {
                swatch.classList.add('active');
            }
        } else {
            if (onclickAttr.includes(cleanUrl) || bgStyle.includes(cleanUrl)) {
                swatch.classList.add('active');
            }
        }
    });
}
window.updateWallpaperActiveState = updateWallpaperActiveState;
window.toggleWallpaperMenu = toggleWallpaperMenu;

async function loadCustomWallpapersToGallery() {
    const grid = document.getElementById('customWallpapersGrid');
    if (!grid) return;

    try {
        grid.innerHTML = '';
        const customWps = await db.wallpapers.where('name').startsWith('custom_').toArray();
        if (customWps.length === 0) {
            grid.style.display = 'none';
            return;
        }
        grid.style.display = 'grid';

        const currentSaved = getStore('bayan_wallpaper');
        customWps.forEach(wp => {
            const div = document.createElement('div');
            div.className = 'wp-item-card' + (currentSaved === wp.name ? ' active' : '');
            div.style.background = `url('${wp.data}') center/cover`;
            div.onclick = () => changeWallpaper(wp.name, true);

            const label = document.createElement('div');
            label.className = 'wp-label';
            label.style.background = 'rgba(0,0,0,0.6)';
            label.textContent = 'مخصصة ';
            const delSpan = document.createElement('span');
            delSpan.textContent = '✖';
            delSpan.style.cssText = 'color: #f43f5e; float: left; cursor: pointer; padding: 0 5px;';
            delSpan.onclick = (e) => {
                e.stopPropagation();
                deleteCustomWallpaper(wp.name);
            };
            label.appendChild(delSpan);

            div.appendChild(label);
            grid.appendChild(div);
        });
    } catch (e) {
        console.error("Error loading custom wallpapers:", e);
    }
}

async function deleteCustomWallpaper(name) {
    try {
        await db.wallpapers.where('name').equals(name).delete();
        // If it was the current wallpaper, reset it
        if (getStore('bayan_wallpaper') === name) {
            changeWallpaper('none');
        }
        await loadCustomWallpapersToGallery();
        if (typeof showToast === 'function') showToast("تم حذف الخلفية بنجاح", "success");
    } catch (e) {
        console.error("Error deleting custom wallpaper:", e);
    }
}

async function uploadCustomWallpaper(event) {
    const file = event.target.files[0];
    if (!file) return;

    // السماح بملفات حتى 10MB قبل الضغط لأننا سنضغطها تلقائياً إلى WebP خفيفة
    if (file.size > 10 * 1024 * 1024) {
        return showToast("⚠️ حجم الصورة كبير جداً، يرجى اختيار صورة أقل من 10 ميجابايت.", "error");
    }

    const reader = new FileReader();
    reader.onload = async (e) => {
        const rawBase64 = e.target.result;
        const persistCompressed = async (finalData) => {
            try {
                // حفظ في SQLite مع الاحتفاظ بالخلفيات السابقة
                const customId = 'custom_' + Date.now();
                await db.wallpapers.add({ name: customId, data: finalData });

                // إضافة للمظهر فوراً باستخدام الـ ID وليس الـ Base64
                changeWallpaper(customId, true);

                // تحديث قائمة الخلفيات المخصصة
                await loadCustomWallpapersToGallery();

                showToast("✅ تم ضغط ورفع الخلفية المخصصة بصيغة WebP بنجاح", "success");
            } catch (err) {
                console.error("فشل حفظ الخلفية:", err);
                showToast("❌ حدث خطأ أثناء حفظ الصورة محلياً.", "error");
            }
        };

        // ⚡ ضغط الخلفية المخصصة إلى WebP بأبعاد قصوى 1920px وجودة 0.80 لحماية الرام و SQLite
        const img = new Image();
        img.onload = async () => {
            let finalWp = rawBase64;
            try {
                const maxDim = 1920;
                let w = img.width;
                let h = img.height;
                if (w > maxDim || h > maxDim) {
                    if (w >= h) {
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
                let webpWp = canvas.toDataURL('image/webp', 0.80);
                if (!webpWp || !webpWp.startsWith('data:image/webp')) {
                    webpWp = canvas.toDataURL('image/jpeg', 0.80);
                }
                if (webpWp.length > 480000) {
                    const lower = canvas.toDataURL('image/webp', 0.68);
                    if (lower && lower.startsWith('data:image/webp')) webpWp = lower;
                }
                finalWp = webpWp;
            } catch (_) {
                finalWp = rawBase64;
            }
            await persistCompressed(finalWp);
        };
        img.onerror = async () => {
            await persistCompressed(rawBase64);
        };
        img.src = rawBase64;
    };
    reader.readAsDataURL(file);
}

async function loadWallpaper() {
    let type = getStore('bayan_wallpaper_type');
    let saved = getStore('bayan_wallpaper');

    // فحص احتياطي مباشر من SQLite إذا لم تكن الذاكرة ممتلئة بعد
    if ((saved === null || saved === undefined) && typeof window.bayanDB !== 'undefined' && window.bayanDB && window.bayanDB.settings) {
        try {
            const row = await window.bayanDB.settings.get('bayan_wallpaper');
            if (row && row.value !== undefined) {
                saved = row.value;
                if (!window.AppStore) window.AppStore = {};
                window.AppStore['bayan_wallpaper'] = saved;
            }
            const rowType = await window.bayanDB.settings.get('bayan_wallpaper_type');
            if (rowType && rowType.value !== undefined) {
                type = rowType.value;
                if (!window.AppStore) window.AppStore = {};
                window.AppStore['bayan_wallpaper_type'] = type;
            }
        } catch (e) { }
    }

    // 🌟 الإلزام التلقائي لأول مرة يفتح فيها البرنامج على الإطلاق فقط (First Launch Only):
    // إذا لم يسبق للمستخدم اختيار أي شيء قط (saved === null أو undefined)
    if (saved === null || saved === undefined) {
        saved = 'media/wallpapers/mountains.jpg';
        setStore('bayan_wallpaper', saved);
        setStore('bayan_wallpaper_type', 'preset');
    }

    try {
        if (typeof localStorage !== 'undefined' && saved) {
            localStorage.setItem('bayan_wallpaper', saved);
        }
    } catch (e) { }

    // تحديث معرض الخلفيات المخصصة في الخلفية بدون تعطيل ظهور الشاشة
    loadCustomWallpapersToGallery().catch(() => { });

    // 🚫 إذا اختار العميل صراحة "بدون خلفية":
    if (saved === 'none') {
        applyWallpaperToDom('none');
        updateWallpaperActiveState('none');
        return;
    }

    // 🖼️ إذا كانت خلفية مخصصة رفعها العميل:
    if (type === 'custom' && saved) {
        try {
            const custom = await db.wallpapers.where('name').equals(saved).first();
            if (custom && custom.data) {
                applyWallpaperToDom(`url('${custom.data}')`);
                updateWallpaperActiveState(saved);
                return;
            } else if (saved.startsWith('data:image')) {
                applyWallpaperToDom(`url('${saved}')`);
                updateWallpaperActiveState(saved);
                return;
            }
        } catch (e) { console.error("Error loading custom wallpaper:", e); }
    }

    // 🏙️ في حالة الخلفيات الجاهزة (Preset) أو التدرجات:
    if (saved && saved !== 'none') {
        const bgCssVal = (saved.startsWith('linear-gradient') || saved.startsWith('radial-gradient'))
            ? saved
            : `url('${saved}')`;
        applyWallpaperToDom(bgCssVal);
        updateWallpaperActiveState(saved);
    }
}

async function initLicense() {
    if (!getStore('bayan_install_date')) {
        setStore('bayan_install_date', new Date().toISOString());
    }

    // تهيئة رقم الجهاز الحديث
    const hwid = await getUniqueHWID();
    updateUnifiedHwidDisplay(hwid);

    // تحديث قائمة التصنيفات في المخزن عند البداية لضمان عمل الفلتر
    setTimeout(() => {
        if (typeof updateCategoryFilterOptions === 'function') updateCategoryFilterOptions();
    }, 1500);
}

// تحديث وعرض كود الجهاز الموحد للمنظومة بالكامل
function updateUnifiedHwidDisplay(customHwid) {
    let hwid = customHwid;
    const isPairedClient = (typeof BayanNetworkHub !== 'undefined' && !BayanNetworkHub.isMasterServer);
    if (!hwid || hwid === 'LOCAL_DEVICE' || hwid === '---') {
        if (isPairedClient) {
            hwid = getStore('bayan_master_hwid');
        }
        if (!hwid) hwid = getStore('bayan_hwid') || '---';
    }

    const mainHwidEl = document.getElementById('displayHwid');
    if (mainHwidEl) mainHwidEl.innerText = hwid;

    const display = document.getElementById('displayMachineId');
    if (display) display.innerText = hwid;

    const hwidEl = document.getElementById('modalSubHwid');
    if (hwidEl) hwidEl.innerText = hwid;

    // توضيح شارة اقتران الجهاز بالماستر
    const subNoticeEl = document.getElementById('unifiedHwidNotice');
    if (isPairedClient && hwid && !hwid.includes('جاري') && !hwid.includes('---')) {
        if (!subNoticeEl && display && display.parentElement) {
            const badge = document.createElement('div');
            badge.id = 'unifiedHwidNotice';
            badge.style.cssText = 'display:inline-flex; align-items:center; gap:4px; font-size:0.75rem; color:#047857; background:#d1fae5; padding:2px 8px; border-radius:12px; margin-right:6px; font-weight:bold;';
            badge.innerHTML = '💻 كود ترخيص المنظومة (مقترن بالماستر) ✓';
            display.parentElement.appendChild(badge);
        }
    } else if (!isPairedClient && subNoticeEl) {
        subNoticeEl.remove();
    }
}
window.updateUnifiedHwidDisplay = updateUnifiedHwidDisplay;

// --- توليد وقراءة كود ترخيص المنظومة الموحد (Machine ID) ---
function getMachineId() {
    if (typeof BayanNetworkHub !== 'undefined' && !BayanNetworkHub.isMasterServer) {
        const masterHwid = getStore('bayan_master_hwid');
        if (masterHwid) return masterHwid;
    }
    return getStore('bayan_master_hwid') || getStore('bayan_hwid') || 'LOCAL_DEVICE';
}

function requestActivation(plan, price) {
    const currentPlan = window.getBayanPlan();
    const isPlanValid = (typeof window.isSubscriptionValid === 'function') ? window.isSubscriptionValid() : true;

    const tiers = {
        'باقة نسخة المجانية': 0,
        'الباقة الشهرية': 1, 'الباقة الأساسية': 1, 'الباقة الشهرية (أوفلاين)': 1, 'الباقة الشهرية (مزامنة سحابية)': 1, 'الباقة الشهرية (المتكاملة)': 1,
        'الباقة السنوية': 2, 'الباقة المتقدمة': 2, 'الباقة السنوية (أوفلاين)': 2, 'الباقة السنوية (مزامنة سحابية)': 2, 'الباقة السنوية (المتكاملة)': 2,
        'الباقة مدى الحياة': 3, 'الباقة الاحترافية': 3, 'الباقة مدى الحياة (أوفلاين)': 3, 'الباقة مدى الحياة (مع سنة سحابي)': 3, 'الباقة مدى الحياة (مزامنة سحابية)': 3, 'الباقة مدى الحياة (امتلاك دائم)': 3, 'الباقة مدى الحياة (مع المزامنة)': 3, 'الباقة مدى الحياة (أوفلاين دائم)': 3
    };
    const curTier = tiers[currentPlan] || 0;
    const newTier = tiers[plan] || 0;

    const isCloud = plan.includes('سحاب') || window.isCloudPricingActive;

    // إذا كان المستخدم يمتلك باقة مدى الحياة، يسمح له بطلب خدمة السيرفر السحابي
    if (curTier === 3 && isPlanValid && !isCloud) {
        showToast("أنت تمتلك النسخة مدى الحياة بالفعل! لا حاجة للاشتراك.", "warning");
        return;
    }

    // فحص منع الرجوع لباقة أقل يسري فقط إذا كانت الباقة الحالية سارية المفعول
    if (isPlanValid && newTier < curTier && !isCloud) {
        showToast(`أنت مشترك حالياً في باقة أعلى (${currentPlan}). لا يمكن الرجوع لباقة أقل أثناء سريان الاشتراك.`, "error");
        return;
    }

    // إذا كان مشتركاً بالفعل في نفس الباقة وما زالت سارية
    if (isPlanValid && newTier === curTier && curTier !== 0 && !isCloud) {
        const conf = confirm(`أنت مشترك في "${currentPlan}" واشتراكك سارٍ حالياً. هل تريد تجديد وتمديد الاشتراك الآن؟`);
        if (!conf) return;
    }

    const mId = getMachineId();
    const shopName = document.getElementById('shopName')?.value.trim();
    const phone = document.getElementById('shopPhone1')?.value.trim();

    if (!shopName || !phone) {
        showToast("⚠️ يرجى تسجيل بيانات المحل (الاسم ورقم الهاتف) في قسم الإعدادات أولاً عشان نقدر نرسل طلب الاشتراك.", "error");
        return;
    }

    const version = window.appVersion || '5.2.0';
    const modeText = isCloud ? 'مزامنة سحابية أونلاين ☁️' : 'ترخيص محلي أوفلاين 💻';

    const message = `السلام عليكم\nأريد الاشتراك في Bayan POS Fashion (بَيَان فاشون للملابس والأحذية)\n\nاسم المحل: ${shopName}\nMachine ID: ${mId}\nرقم الهاتف: ${phone}\nالباقة المطلوبة: ${plan}\nنوع النظام: ${modeText}\nالمبلغ: ${price} ج.م\nإصدار البرنامج: ${version}\n\nتم تحويل المبلغ وجاري انتظار كود التفعيل.`;

    const whatsappUrl = `https://wa.me/201006825905?text=${encodeURIComponent(message)}`;

    // Populate Modal
    const elPlanName = document.getElementById('payModalPlanName');
    const elPrice = document.getElementById('payModalPrice');
    const elTransferPhone = document.getElementById('payModalTransferPhone');
    const btnProceed = document.getElementById('proceedToWhatsappBtn');

    if (elPlanName) elPlanName.innerText = plan;
    if (elPrice) elPrice.innerText = price;

    const transferPhone = getStore('bayan_sub_transfer_phone');
    if (elTransferPhone) {
        if (transferPhone) {
            elTransferPhone.innerText = transferPhone;
            elTransferPhone.style.color = '#10b981'; // green if registered
        } else {
            elTransferPhone.innerText = 'غير مسجل';
            elTransferPhone.style.color = '#ef4444'; // red if not
        }
    }

    if (btnProceed) {
        btnProceed.onclick = function () {
            window.open(whatsappUrl, '_blank');
            document.getElementById('paymentConfirmModal').classList.add('hidden');
        };
    }

    const payModal = document.getElementById('paymentConfirmModal');
    if (payModal) {
        payModal.classList.remove('hidden');
    } else {
        // Fallback
        if (confirm(`هل أنت متأكد من المتابعة للاشتراك في ${plan}؟`)) window.open(whatsappUrl, '_blank');
    }
}

window.requestActivation = requestActivation;

// --- نظام التبديل الفاخر بين أسعار الأوفلاين والمزامنة السحابية ---
window.isCloudPricingActive = false;

window.syncSubscriptionPricingDisplay = function () {
    // ☁️ فحص ذكي وتلقائي لباقة المستخدم الحالية عند فتح نافذة الاشتراكات
    const curPlan = (typeof window.getBayanPlan === 'function') ? window.getBayanPlan() : '';
    const isUserOnCloud = (typeof window.isCloudSyncAllowed === 'function' && window.isCloudSyncAllowed()) ||
        (curPlan && (curPlan.includes('سحاب') || curPlan.includes('Cloud'))) ||
        ((typeof getStore === 'function') && getStore('bayan_cloud_sync_licensed') === 'true');

    window.isCloudPricingActive = !!isUserOnCloud;
    window.switchPricingMode(window.isCloudPricingActive ? 'cloud' : 'offline', true);
};

window.switchPricingMode = function (mode, isSyncOnly) {
    const isCloud = (mode === 'cloud');
    window.isCloudPricingActive = isCloud;

    const track = document.getElementById('pricingToggleTrack');
    const optOffline = document.getElementById('toggleOptionOffline');
    const optCloud = document.getElementById('toggleOptionCloud');
    const switchControl = document.getElementById('toggleSwitchControl');
    const switchStateLabel = document.getElementById('switchStateLabel');
    const switchStateBadge = document.getElementById('switchStateBadge');
    const switchIcon = document.getElementById('switchThumbIcon');
    const banner = document.getElementById('pricingModeBanner');
    const bannerIcon = document.getElementById('bannerIcon');
    const bannerText = document.getElementById('bannerText');
    const subModal = document.getElementById('subscriptionModal');
    const subPlans = document.getElementById('subPlansGrid') || document.querySelector('.sub-plans');

    function setPrice(elId, val) {
        const el = document.getElementById(elId);
        if (!el) return;
        if (!isSyncOnly && el.innerText !== val) {
            el.classList.remove('price-pop');
            void el.offsetWidth;
            el.classList.add('price-pop');
        }
        el.innerText = val;
    }

    function setText(elId, val) {
        const el = document.getElementById(elId);
        if (el) el.innerText = val;
    }

    function setHtml(elId, val) {
        const el = document.getElementById(elId);
        if (el) el.innerHTML = val;
    }

    const curPlan = (typeof window.getBayanPlan === 'function') ? window.getBayanPlan() : '';
    const isPlanValid = (typeof window.isSubscriptionValid === 'function') ? window.isSubscriptionValid() : true;

    if (isCloud) {
        if (track) track.classList.add('is-cloud');
        if (optOffline) optOffline.classList.remove('active');
        if (optCloud) optCloud.classList.add('active');
        if (switchControl) switchControl.classList.add('is-cloud');
        if (switchStateLabel) switchStateLabel.innerText = 'مزامنة سحابية';
        if (switchStateBadge) switchStateBadge.innerText = 'سيرفر أونلاين ☁️';
        if (switchIcon) switchIcon.innerText = '☁️';

        if (banner) banner.classList.add('is-cloud');
        if (bannerIcon) bannerIcon.innerText = '☁️';
        if (bannerText) bannerText.innerHTML = 'أنت تتصفح حالياً: <b>باقات المزامنة السحابية + تطبيق بَيَان للموبايل (أونلاين)</b> — تشمل سيرفراً سحابياً مخصصاً وتطبيقاً متكاملاً لمتابعة مبيعاتك وطلباتك ومخازنك من هاتفك لحظياً. <b>(تجديد السيرفر السحابي 150 ج.م شهرياً في جميع باقات المزامنة)</b>.';

        if (subModal) subModal.classList.add('cloud-mode-active');
        if (subPlans) subPlans.classList.add('cloud-mode-active');

        // 1. Monthly (300 EGP)
        setText('planMonthlyDesc', 'مرونة شهرية شاملة البرنامج + المزامنة السحابية والموبايل');
        setPrice('planMonthlyPrice', '300');
        setText('planMonthlyPeriod', '/ شهرياً');
        setText('planMonthlySubtext', '☁️ شاملة البرنامج + تطبيق الموبايل + السيرفر السحابي');
        setHtml('planMonthlyFeatCloud', '<span class="check-icon">✓</span> مزامنة سحابية + تطبيق بَيَان لمتابعة طلباتك من الهاتف 📱');

        const mBtn = document.getElementById('planMonthlyBtn');
        if (mBtn) {
            mBtn.setAttribute('onclick', "requestActivation('الباقة الشهرية (مزامنة سحابية)', 300)");
            if (curPlan === 'الباقة الشهرية' || curPlan === 'الباقة الأساسية') {
                mBtn.innerText = 'ترقية للمزامنة السحابية ☁️';
                mBtn.disabled = false;
                mBtn.style.cursor = 'pointer';
                mBtn.style.background = '';
            } else {
                mBtn.innerText = 'اشترك الآن سحابي ☁️';
            }
        }

        // 2. Annual (2000 EGP + 150 EGP/month server)
        const oldAnnual = document.getElementById('planAnnualOldPrice');
        if (oldAnnual) {
            oldAnnual.innerText = '3600';
            oldAnnual.style.display = 'inline';
        }
        setPrice('planAnnualPrice', '2000');
        setText('planAnnualPeriod', '/ سنوياً');
        setText('planAnnualSubtext', '☁️ شاملة تطبيق الموبايل + 150 ج.م / شهرياً تجديد السيرفر');
        setText('planAnnualDesc', 'الخيار الأذكى والأوفر (سيرفر سنوي + تطبيق الموبايل)');
        setHtml('planAnnualFeatCloud1', '<span class="check-icon">✓</span> سيرفر سحابي سنوي متواصل بدون انقطاع ☁️');
        setHtml('planAnnualFeatCloud2', '<span class="check-icon">✓</span> ربط تطبيق الموبايل ومزامنة الأجهزة الإضافية 📱');
        setHtml('planAnnualFeatBadge', '📱 تطبيق بَيَان لمتابعة طلباتك من الهاتف + تجديد سيرفر 150 ج.م/شهرياً');

        const aBtn = document.getElementById('planAnnualBtn');
        if (aBtn) {
            aBtn.setAttribute('onclick', "requestActivation('الباقة السنوية (مزامنة سحابية + 150 ج/شهر سيرفر)', 2000)");
            if (curPlan === 'الباقة السنوية' || curPlan === 'الباقة المتقدمة') {
                aBtn.innerText = 'ترقية للسحابي السنوي ☁️';
                aBtn.disabled = false;
                aBtn.style.cursor = 'pointer';
            } else {
                aBtn.innerText = 'اشترك الآن سحابي ☁️';
            }
        }

        // 3. Lifetime (4500 EGP + 150 EGP/month server)
        const oldLife = document.getElementById('planLifetimeOldPrice');
        if (oldLife) oldLife.innerText = '6000';
        setPrice('planLifetimePrice', '4500');
        setText('planLifetimePeriod', '/ مدى الحياة');
        setText('planLifetimeSubtext', '👑 امتلاك دائم + تطبيق الموبايل (+ 150 ج.م/شهرياً تجديد سيرفر)');
        setHtml('planLifetimeFeatBadge', '📱 تطبيق بَيَان لمتابعة طلباتك من الهاتف + تجديد سيرفر 150 ج.م/شهرياً');
        setHtml('planLifetimeGiftBox', '📱 <b>باقة الامتلاك + تطبيق بَيَان للموبايل:</b><br>تشمل تطبيق الهاتف لمتابعة مبيعاتك وطلباتك لحظياً بتجديد سيرفر شهري <b>(150 ج.م/شهرياً)</b> — والبرنامج يعمل أوفلاين على جهازك دائماً حتى لو لم يُجدد السيرفر.');

        const lBtn = document.getElementById('planLifetimeBtn');
        if (lBtn) {
            lBtn.setAttribute('onclick', "requestActivation('الباقة مدى الحياة (امتلاك دائم + 150 ج/شهر سيرفر)', 4500)");
            if (curPlan === 'الباقة مدى الحياة' || curPlan === 'الباقة الاحترافية') {
                lBtn.innerText = 'تجديد السيرفر السحابي (150 ج/شهر) 📱';
                lBtn.setAttribute('onclick', "requestActivation('تجديد السيرفر السحابي وتطبيق الموبايل (شهري)', 150)");
                lBtn.disabled = false;
                lBtn.style.cursor = 'pointer';
            } else {
                lBtn.innerText = 'اشترك الآن 👑';
            }
        }

    } else {
        // Offline Mode
        if (track) track.classList.remove('is-cloud');
        if (optOffline) optOffline.classList.add('active');
        if (optCloud) optCloud.classList.remove('active');
        if (switchControl) switchControl.classList.remove('is-cloud');
        if (switchStateLabel) switchStateLabel.innerText = 'ترخيص محلي';
        if (switchStateBadge) switchStateBadge.innerText = 'أوفلاين عادي 💻';
        if (switchIcon) switchIcon.innerText = '💻';

        if (banner) banner.classList.remove('is-cloud');
        if (bannerIcon) bannerIcon.innerText = '💻';
        if (bannerText) bannerText.innerHTML = 'أنت تتصفح حالياً: <b>باقات التراخيص المحلية (أوفلاين)</b> - تعمل على جهاز الكمبيوتر محلياً بدون إنترنت 100% وبدون سيرفر.';

        if (subModal) subModal.classList.remove('cloud-mode-active');
        if (subPlans) subPlans.classList.remove('cloud-mode-active');

        // 1. Monthly (150 EGP)
        setText('planMonthlyDesc', 'مرونة شهرية للعمل محلياً على جهازك بدون إنترنت');
        setPrice('planMonthlyPrice', '150');
        setText('planMonthlyPeriod', '/ شهرياً');
        setText('planMonthlySubtext', 'تجديد شهري مرن ومريح');
        setHtml('planMonthlyFeatCloud', '<span class="check-icon">✓</span> نظام مخازن وباركود وحسابات متكامل');

        const mBtn = document.getElementById('planMonthlyBtn');
        if (mBtn) {
            mBtn.setAttribute('onclick', "requestActivation('الباقة الشهرية (أوفلاين)', 150)");
            if ((curPlan === 'الباقة الشهرية' || curPlan === 'الباقة الأساسية') && isPlanValid) {
                mBtn.innerText = 'أنت مشترك بالفعل ✓';
                mBtn.disabled = true;
                mBtn.style.cursor = 'not-allowed';
            } else {
                mBtn.innerText = 'اشترك الآن 💳';
                mBtn.disabled = false;
                mBtn.style.cursor = 'pointer';
            }
        }

        // 2. Annual (1200 EGP)
        const oldAnnual = document.getElementById('planAnnualOldPrice');
        if (oldAnnual) oldAnnual.style.display = 'none';
        setPrice('planAnnualPrice', '1200');
        setText('planAnnualPeriod', '/ سنوياً');
        setText('planAnnualSubtext', '✨ يعادل 100 ج.م / شهر فقط');
        setText('planAnnualDesc', 'الخيار الأذكى والأوفر (ترخيص محلي سنوي بدون إنترنت)');
        setHtml('planAnnualFeatCloud1', '<span class="check-icon">✓</span> يعمل محلياً على جهازك بنسبة 100% بدون إنترنت 💻');
        setHtml('planAnnualFeatCloud2', '<span class="check-icon">✓</span> نسخ احتياطي محلي تلقائي + دعم فني وتحديثات مستمرة 🛡️');
        setHtml('planAnnualFeatBadge', '💰 خصم مميز: وفر 600 جنيه سنوياً!');

        const aBtn = document.getElementById('planAnnualBtn');
        if (aBtn) {
            aBtn.setAttribute('onclick', "requestActivation('الباقة السنوية (أوفلاين)', 1200)");
            if ((curPlan === 'الباقة السنوية' || curPlan === 'الباقة المتقدمة') && isPlanValid) {
                aBtn.innerText = 'أنت مشترك بالفعل ✓';
                aBtn.disabled = true;
                aBtn.style.cursor = 'not-allowed';
            } else {
                aBtn.innerText = 'اشترك الآن 🚀';
                aBtn.disabled = false;
                aBtn.style.cursor = 'pointer';
            }
        }

        // 3. Lifetime (2500 EGP)
        const oldLife = document.getElementById('planLifetimeOldPrice');
        if (oldLife) oldLife.innerText = '3500';
        setPrice('planLifetimePrice', '2500');
        setText('planLifetimePeriod', '/ مدى الحياة');
        setText('planLifetimeSubtext', '🔒 امتلاك دائم للأبد بدون أي تجديد إجباري');
        setHtml('planLifetimeFeatBadge', '⚡ "امتلاك دائم": اشترِ البرنامج مرة واحدة وللأبد!');
        setHtml('planLifetimeGiftBox', '💻 <b>ترخيص محلي أصيل:</b> يعمل على جهازك للأبد أوفلاين بدون أي نت، ويمكنك إضافة المزامنة وتطبيق الهاتف في أي وقت بتجديد سيرفر شهري (150 ج.م/شهر).');

        const lBtn = document.getElementById('planLifetimeBtn');
        if (lBtn) {
            lBtn.setAttribute('onclick', "requestActivation('الباقة مدى الحياة (أوفلاين دائم)', 2500)");
            if ((curPlan === 'الباقة مدى الحياة' || curPlan === 'الباقة الاحترافية') && isPlanValid) {
                lBtn.innerText = 'أنت مشترك بالفعل ✓';
                lBtn.disabled = true;
                lBtn.style.cursor = 'not-allowed';
            } else {
                lBtn.innerText = 'اشترك الآن 👑';
                lBtn.disabled = false;
                lBtn.style.cursor = 'pointer';
            }
        }
    }
};

window.togglePricingSwitch = function () {
    window.switchPricingMode(window.isCloudPricingActive ? 'offline' : 'cloud');
};

// --- تبديل ستايلات الطباعة ---
function setPrintStyle(style) {
    setStore('bayan_print_style', style);
    showToast(`تم تغيير نمط الطباعة إلى ${style} بنجاح ✅`, "success");
}

function savePrintSettings() {
    const printSettings = {
        paperSize: document.getElementById('printPaperSize').value,
        copies: document.getElementById('printCopies').value,
        showLogo: document.getElementById('printShowLogo').checked,
        showCompanyInfo: document.getElementById('printShowCompanyInfo').checked,
        showTaxID: document.getElementById('printShowTaxID').checked
    };
    setStore('bayan_print_settings', JSON.stringify(printSettings));
    showToast("تم حفظ خيارات الطباعة والتصميم بنجاح 🖨️", "success");
}

function loadPrintSettings() {
    const saved = getStore('bayan_print_settings');
    if (saved) {
        const s = JSON.parse(saved);
        if (document.getElementById('printPaperSize')) document.getElementById('printPaperSize').value = s.paperSize || '80mm';
        if (document.getElementById('printCopies')) document.getElementById('printCopies').value = s.copies || 1;
        if (document.getElementById('printShowLogo')) document.getElementById('printShowLogo').checked = s.showLogo !== false;
        if (document.getElementById('printShowCompanyInfo')) document.getElementById('printShowCompanyInfo').checked = s.showCompanyInfo !== false;
        if (document.getElementById('printShowTaxID')) document.getElementById('printShowTaxID').checked = s.showTaxID || false;
    }
}

function updateActiveTabTitle(nameValue, baseLabel) {
    if (!activeTabId || activeTabId === 'dashboard') return;

    const tab = openTabs.find(t => t.id === activeTabId);
    if (!tab) return;

    const sectionType = activeTabId.split('_')[0];
    let icon = '';
    let labelText = '';

    // قاموس الأيقونات والتسميات المختصرة لضمان "شياكة" الواجهة
    const icons = {
        'sales': { icon: '🛒', labelText: 'بيع: ' },
        'purchase': { icon: '📦', labelText: 'شراء: ' },
        'sales-return': { icon: '🔄', labelText: 'م.بيع: ' },
        'purchase-return': { icon: '📤', labelText: 'م.شراء: ' },
        'receipt': { icon: '💵', labelText: 'قبض: ' },
        'disbursement': { icon: '💸', labelText: 'صرف: ' }
    };

    const config = icons[sectionType];
    if (config) {
        icon = config.icon;
        labelText = config.labelText;
    } else {
        // إذا لم يكن قسماً مدعوماً من الاختصارات، نخرج
        return;
    }

    // قص الاسم إذا زاد عن 10 حروف لاختصار المساحة بجودة عالية
    let name = (nameValue || '').trim();
    if (name.length > 10) name = name.substring(0, 10) + '..';

    if (name && name !== '---' && name !== 'عميل نقدي' && name !== 'مورد عام') {
        tab.label = `${icon} ${labelText}${name}`;
    } else {
        // العودة للحالة العادية مع رقم التبويب (مثل: بيع 1)
        const tabNum = tab.id.split('_')[1] ? (openTabs.filter(t => t.type === sectionType).indexOf(tab) + 1) : '';
        const defaultLabels = {
            'sales': 'بيع', 'purchase': 'شراء', 'sales-return': 'مرتجع بيع',
            'purchase-return': 'مرتجع شراء', 'receipt': 'سند قبض', 'disbursement': 'سند صرف'
        };
        tab.label = `${icon} ${defaultLabels[sectionType] || sectionType} ${tabNum}`;
    }

    renderTabs();
}

// --- نظام تصميم نماذج الطباعة الاحترافي ---
let currentSelectedTemplateType = 'فاتورة المبيعات';
let currentSelectedTemplateId = '80mm Standard';

const SAMPLE_QR_INLINE_SVG = "data:image/svg+xml;utf8," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">' +
    '<rect width="64" height="64" fill="#ffffff"/>' +
    '<rect x="4" y="4" width="18" height="18" fill="none" stroke="#0f172a" stroke-width="4"/>' +
    '<rect x="9" y="9" width="8" height="8" fill="#0f172a"/>' +
    '<rect x="42" y="4" width="18" height="18" fill="none" stroke="#0f172a" stroke-width="4"/>' +
    '<rect x="47" y="9" width="8" height="8" fill="#0f172a"/>' +
    '<rect x="4" y="42" width="18" height="18" fill="none" stroke="#0f172a" stroke-width="4"/>' +
    '<rect x="9" y="47" width="8" height="8" fill="#0f172a"/>' +
    '<rect x="28" y="8" width="4" height="4" fill="#0f172a"/><rect x="34" y="14" width="4" height="4" fill="#0f172a"/>' +
    '<rect x="28" y="24" width="8" height="8" fill="#0f172a"/><rect x="40" y="28" width="6" height="6" fill="#0f172a"/>' +
    '<rect x="52" y="28" width="8" height="4" fill="#0f172a"/><rect x="28" y="40" width="6" height="6" fill="#0f172a"/>' +
    '<rect x="40" y="42" width="8" height="8" fill="#0f172a"/><rect x="52" y="46" width="8" height="14" fill="#0f172a"/>' +
    '<rect x="28" y="52" width="8" height="8" fill="#0f172a"/><rect x="40" y="54" width="8" height="6" fill="#0f172a"/>' +
    '</svg>'
);

function mapPrintDocTypeKey(typeName) {
    const t = String(typeName || '').trim();
    if (t.includes('شراء') || t.includes('مشتريات') || t === 'purchase') return 'purchase';
    if (t.includes('سند') || t.includes('قبض') || t.includes('صرف') || t === 'financial') return 'financial';
    if (t.includes('جرد') || t.includes('مخزن') || t.includes('أرصدة') || t === 'inventory') return 'inventory';
    return 'sales';
}

function getSavedTemplatesByTypeMap() {
    try {
        const raw = typeof getStore === 'function' ? getStore('bayan_print_templates_by_type') : null;
        if (raw) {
            const parsed = typeof raw === 'object' ? raw : JSON.parse(raw);
            if (parsed && typeof parsed === 'object') return parsed;
        }
    } catch (e) { }
    return {};
}

function selectTemplateType(el, typeName) {
    document.querySelectorAll('.template-type-item').forEach(item => {
        item.classList.remove('active');
        item.style.background = 'transparent';
        item.style.color = 'inherit';
    });
    el.classList.add('active');
    el.style.background = '#3498db';
    el.style.color = 'white';
    currentSelectedTemplateType = typeName;

    // تحميل القالب المحفوظ لهذا المستند تلقائياً إن وجد
    const byType = getSavedTemplatesByTypeMap();
    const docKey = mapPrintDocTypeKey(typeName);
    if (byType[docKey]) {
        currentSelectedTemplateId = byType[docKey];
        document.querySelectorAll('.template-item').forEach(item => {
            const oc = item.getAttribute('onclick') || '';
            const isMatch = oc.includes("'" + currentSelectedTemplateId + "'") || oc.includes('"' + currentSelectedTemplateId + '"');
            item.classList.toggle('active', isMatch);
            item.style.background = isMatch ? '#3498db' : 'transparent';
            item.style.color = isMatch ? 'white' : 'inherit';
        });
    }
    refreshPinnedVisuals();
    updatePrintPreview();
}

function selectPrintTemplate(el, templateId) {
    document.querySelectorAll('.template-item').forEach(item => {
        item.classList.remove('active');
        item.style.background = 'transparent';
        item.style.color = 'inherit';
    });
    el.classList.add('active');
    el.style.background = '#3498db';
    el.style.color = 'white';
    currentSelectedTemplateId = templateId;
    updatePrintPreview();
}

function updatePrintPreview() {
    const preview = document.getElementById('invoiceLivePreview');
    if (!preview) return;

    // 1. تحديث مقاس المعاينة (العرض)
    const tid = String(currentSelectedTemplateId || '80mm Standard').toLowerCase();
    if (tid.includes('a4')) preview.style.width = '450px';
    else if (tid.includes('a5')) preview.style.width = '380px';
    else if (tid.includes('57mm')) preview.style.width = '240px';
    else preview.style.width = '320px'; // الافتراضي 80mm

    // 2. تطبيق سمات التصميم بناءاً على القالب الفعلي
    preview.style.border = '1.5px solid #cbd5e1';
    preview.style.borderRadius = '6px';
    preview.style.boxShadow = '0 6px 18px rgba(0,0,0,0.06)';
    preview.style.padding = tid.includes('compact') || tid.includes('57mm') ? '8px 6px' : '12px';

    if (tid.includes('a4')) {
        preview.style.border = '2px double #334155';
    } else if (tid.includes('a5')) {
        preview.style.borderRadius = '12px';
        preview.style.boxShadow = '0 10px 26px rgba(0,0,0,0.1)';
    }

    const docKey = mapPrintDocTypeKey(currentSelectedTemplateType);

    if (docKey === 'inventory') {
        // عرض معاينة مبسطة لتقرير المخازن
        preview.innerHTML = `
                    <div style="padding: 15px;">
                        <div style="border-bottom: 2px solid #5e3370; text-align: center; padding-bottom: 10px; margin-bottom: 15px;">
                            <h2 style="margin: 0; font-size: 1.2rem; color: #5e3370;" id="prevShopName">بَيَان POS</h2>
                            <div style="font-size: 0.8rem; opacity: 0.7;">🧱 تقرير أرصدة المخازن (معاينة)</div>
                        </div>

                        <div style="display: grid; grid-template-columns: 1fr; gap: 10px; margin-bottom: 15px;">
                            <div style="border: 1px solid #eee; padding: 10px; border-radius: 8px; font-size: 0.8rem;">
                                🏠 المخزن الرئيسي<br>
                                📦 الأصناف: <b>25</b> | 🔢 الكمية: <b>1393</b><br>
                                <span style="font-weight: 900; color: #2c3e50;">22,704 ج.م</span>
                            </div>
                            <div style="border: 1px solid #eee; padding: 10px; border-radius: 8px; font-size: 0.8rem; background: #fbfbfb;">
                                🏠 مخزن الفرع 11<br>
                                📦 الأصناف: <b>0</b> | 🔢 الكمية: <b>0</b><br>
                                <span style="font-weight: 900; color: #2c3e50;">0 ج.م</span>
                            </div>
                        </div>

                        <div style="background: linear-gradient(135deg, #5e3370, #2c3e50); color: white; padding: 15px; border-radius: 12px; text-align: center; margin-bottom: 15px;">
                            <div style="font-size: 0.75rem; opacity: 0.9;">🌍 الإجمالي العام للبضاعة</div>
                            <div style="font-size: 1.5rem; font-weight: 900;">22,704 ج.م</div>
                        </div>

                        <div style="text-align: center; border-top: 1px dashed #ddd; padding-top: 10px;">
                            <div id="prevFooterMsg" style="font-size: 0.75rem; color: #555; white-space: pre-wrap;">رسالة تذييل التقرير...</div>
                            <img src="${SAMPLE_QR_INLINE_SVG}" alt="QR" style="margin-top: 10px; width: 50px; height: 50px;">
                        </div>
                    </div>
                `;
    } else {
        // استعادة شكل الفاتورة الافتراضي
        preview.innerHTML = `
                    <div style="padding: 15px;">
                        <div style="border-bottom: 2px solid #333; text-align: center; padding-bottom: 10px; margin-bottom: 15px;">
                            <h2 style="margin: 0; font-size: 1.2rem;" id="prevShopName">بَيَان POS</h2>
                            <div style="font-size: 0.8rem; opacity: 0.7;">${currentSelectedTemplateType} (${currentSelectedTemplateId})</div>
                        </div>

                        <div style="display: flex; justify-content: space-between; font-size: 0.75rem; margin-bottom: 12px; border-bottom: 1px dashed #eee; padding-bottom: 8px;">
                            <div>التاريخ: 2026-04-01<br>الوقت: 04:23 PM</div>
                            <div style="text-align: left;">رقم المستند: 1001<br>المستخدم: مدير النظام</div>
                        </div>

                        <table style="width: 100%; border-collapse: collapse; font-size: 0.8rem; direction: rtl; text-align: right;">
                            <thead style="background: #f1f1f1;">
                                <tr>
                                    <th style="border: 1px solid #ccc; padding: 4px;">الصنف</th>
                                    <th style="border: 1px solid #ccc; padding: 4px; text-align: center;">ك</th>
                                    <th style="border: 1px solid #ccc; padding: 4px; text-align: left;">إجمالي</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    <td style="border: 1px solid #eee; padding: 4px;">صنف تجريبي 1</td>
                                    <td style="border: 1px solid #eee; padding: 4px; text-align: center;">2</td>
                                    <td style="border: 1px solid #eee; padding: 4px; text-align: left;">100.0</td>
                                </tr>
                            </tbody>
                        </table>

                        <div style="margin-top: 12px; border-top: 1.5px solid #333; padding-top: 8px;">
                            <div style="display: flex; justify-content: space-between; font-weight: bold; font-size: 1rem; background: #f9f9f9; padding: 4px;">
                                <span>صافي المطلوب</span>
                                <span style="border-right: 3px solid #333; padding-right: 8px;">100.00 ج.م</span>
                            </div>
                        </div>

                        <div style="text-align: center; margin-top: 15px; border-top: 1px dashed #ddd; padding-top: 10px;">
                            <div id="prevFooterMsg" style="font-size: 0.75rem; color: #555; white-space: pre-wrap;">رسالة تذييل الفاتورة تظهر هنا...</div>
                            <img src="${SAMPLE_QR_INLINE_SVG}" alt="QR" style="margin-top: 10px; width: 50px; height: 50px;">
                        </div>
                    </div>
                `;
    }

    // 4. تحديث البيانات (الاسم والرسائل وأحجام الخطوط المحفوظة)
    const shopNameVal = document.getElementById('shopName') ? document.getElementById('shopName').value : '';
    const prevShopName = document.getElementById('prevShopName');
    if (prevShopName) prevShopName.innerText = shopNameVal || 'بَيَان POS لخدمات المنشآت';

    const footerVal = document.getElementById('printFooterMsg') ? document.getElementById('printFooterMsg').value : '';
    const prevFooter = document.getElementById('prevFooterMsg');
    if (prevFooter) prevFooter.innerText = footerVal || 'سيتم طباعة رسالتك هنا في تذييل الفاتورة';

    try {
        const posS = JSON.parse(getStore('pos_settings') || '{}');
        if (posS.tplHeaderFontSize && prevShopName) prevShopName.style.fontSize = posS.tplHeaderFontSize;
        if (posS.tplBodyFontSize) preview.style.fontSize = posS.tplBodyFontSize;
    } catch (e) { }

    if (typeof showToast === 'function') showToast(`جاري معاينة: ${currentSelectedTemplateType} ✅`);
}

function refreshPinnedVisuals() {
    const byType = getSavedTemplatesByTypeMap();
    const docKey = mapPrintDocTypeKey(currentSelectedTemplateType);
    const saved = getStore('bayan_print_template_choice');
    let pinnedTemplate = byType[docKey] || '80mm Standard';
    if (!byType[docKey] && saved) {
        try {
            const s = JSON.parse(saved);
            pinnedTemplate = s.template || '80mm Standard';
        } catch (e) { }
    }
    document.querySelectorAll('.template-item').forEach(item => {
        item.innerHTML = item.innerHTML.replace(' <span class="pinned-icon">📌</span>', '');
        const onclickAttr = item.getAttribute('onclick') || '';
        if (onclickAttr.includes("'" + pinnedTemplate + "'") || onclickAttr.includes('"' + pinnedTemplate + '"')) {
            item.innerHTML += ' <span class="pinned-icon">📌</span>';
        }
    });
}

function savePrintTemplateSettings() {
    const docKey = mapPrintDocTypeKey(currentSelectedTemplateType);
    const byType = getSavedTemplatesByTypeMap();
    byType[docKey] = currentSelectedTemplateId;
    setStore('bayan_print_templates_by_type', JSON.stringify(byType));

    // الإبقاء على المفتاح القديم كـ fallback متوافق مع جميع الأجزاء الأخرى
    let prevChoice = {};
    try { prevChoice = JSON.parse(getStore('bayan_print_template_choice') || '{}'); } catch (e) { }
    const settings = Object.assign({}, prevChoice, {
        type: currentSelectedTemplateType,
        template: currentSelectedTemplateId,
        byType: byType
    });
    setStore('bayan_print_template_choice', JSON.stringify(settings));
    refreshPinnedVisuals();
    showToast(`تم تثبيت قالب (${currentSelectedTemplateId}) لمستند [${currentSelectedTemplateType}] بنجاح 📌`, "success");
}

// --- وظائف Sidebar التصميم ---

function addToUserTemplates() {
    let userTemplates = JSON.parse(getStore('bayan_user_templates') || '[]');
    const exists = userTemplates.find(t => t.type === currentSelectedTemplateType && t.id === currentSelectedTemplateId);

    if (exists) {
        showToast("هذا التصميم موجود بالفعل في 'تصميماتي' ⚠️");
        return;
    }

    userTemplates.push({
        type: currentSelectedTemplateType,
        id: currentSelectedTemplateId,
        addedAt: new Date().toLocaleString('ar-EG')
    });

    setStore('bayan_user_templates', JSON.stringify(userTemplates));
    showToast("تمت الإضافة إلى 'تصميماتي' بنجاح! ➕");
}

function deleteSelectedTemplate() {
    let userTemplates = JSON.parse(getStore('bayan_user_templates') || '[]');
    const initialLength = userTemplates.length;

    userTemplates = userTemplates.filter(t => !(t.type === currentSelectedTemplateType && t.id === currentSelectedTemplateId));

    if (userTemplates.length === initialLength) {
        showToast("هذا التصميم ليس من ضمن 'تصميماتي' الخاصة ⚠️");
        return;
    }

    setStore('bayan_user_templates', JSON.stringify(userTemplates));
    showToast("تم حذف التصميم من 'تصميماتي' 🗑️");
}

function showTemplatesFolder() {
    const modal = document.getElementById('templatesFolderModal');
    const list = document.getElementById('userTemplatesList');
    if (!modal || !list) {
        if (typeof showToast === 'function') showToast("📂 مجلد التصميمات: لا توجد تصميمات إضافية حالياً", "info");
        return;
    }
    const userTemplates = JSON.parse(getStore('bayan_user_templates') || '[]');

    list.innerHTML = '';

    if (userTemplates.length === 0) {
        list.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #666; padding: 20px;">لا توجد تصميمات مضافة حالياً 📂<br><small style="color:#94a3b8">يمكنك حفظ أي تصميم بالضغط على "حفظ في قوالبي"</small></div>';
    } else {
        userTemplates.forEach((t, index) => {
            const card = document.createElement('div');
            card.style.cssText = 'background: #f8f9fa; border: 1.5px solid #e2e8f0; padding: 14px; border-radius: 12px; position: relative; display: flex; flex-direction: column; gap: 6px; box-shadow: 0 2px 6px rgba(0,0,0,0.03);';
            card.innerHTML = `
                        <div style="font-weight: 900; font-size: 0.95rem; color: #0f172a;">${t.type || 'نموذج فاتورة'}</div>
                        <div style="font-family: monospace; font-size: 0.8rem; color: #64748b;">النمط: ${t.id}</div>
                        <div style="font-size: 0.72rem; color: #94a3b8;">📅 ${t.addedAt}</div>
                        <button onclick="applySavedTemplate('${t.type}', '${t.id}')" style="margin-top: 8px; width: 100%; padding: 7px; background: linear-gradient(135deg, #10b981, #059669); color: white; border: none; border-radius: 8px; cursor: pointer; font-size: 0.82rem; font-weight: 800;">تفعيل هذا التصميم</button>
                    `;
            list.appendChild(card);
        });
    }

    modal.classList.remove('hidden');
}
window.showTemplatesFolder = showTemplatesFolder;

function applySavedTemplate(type, id) {
    currentSelectedTemplateType = type;
    currentSelectedTemplateId = id;
    updatePrintPreview();
    const modal = document.getElementById('templatesFolderModal');
    if (modal) modal.classList.add('hidden');
    showToast(`تم تفعيل التصميم المختار: ${type} ✅`);
}
window.applySavedTemplate = applySavedTemplate;

function toggleTemplateEditor(show) {
    const editor = document.getElementById('quickTemplateEditor');
    if (!editor) {
        if (typeof showToast === 'function') showToast("🎨 محرر المظهر: يمكنك تعديل رسالة التذييل والخيارات من الإعدادات", "info");
        return;
    }
    if (show) {
        const footerVal = document.getElementById('printFooterMsg')?.value || '';
        const tplFooter = document.getElementById('tplFooterText');
        if (tplFooter && !tplFooter.value) tplFooter.value = footerVal;

        // استرجاع أحجام خطوط الطباعة المحفوظة سابقاً في SQLite
        try {
            const posS = JSON.parse(getStore('pos_settings') || '{}');
            const hdrEl = document.getElementById('tplHeaderFontSize');
            const bodyEl = document.getElementById('tplBodyFontSize');
            if (hdrEl && posS.tplHeaderFontSize) hdrEl.value = posS.tplHeaderFontSize;
            if (bodyEl && posS.tplBodyFontSize) bodyEl.value = posS.tplBodyFontSize;
        } catch (e) { }

        editor.classList.remove('hidden');
    } else {
        editor.classList.add('hidden');
    }
}
window.toggleTemplateEditor = toggleTemplateEditor;

function applyCustomTemplateChanges() {
    const tplFooter = document.getElementById('tplFooterText')?.value;
    if (tplFooter !== undefined) {
        const printFooterMsg = document.getElementById('printFooterMsg');
        if (printFooterMsg) {
            printFooterMsg.value = tplFooter;
        }
    }

    const prevShopName = document.getElementById('prevShopName');
    const headerSize = document.getElementById('tplHeaderFontSize')?.value || '';
    if (prevShopName && headerSize) prevShopName.style.fontSize = headerSize;

    const livePreview = document.getElementById('invoiceLivePreview');
    const bodySize = document.getElementById('tplBodyFontSize')?.value || '';
    if (livePreview && bodySize) livePreview.style.fontSize = bodySize;

    const prevFooter = document.getElementById('prevFooterMsg');
    if (prevFooter && tplFooter) prevFooter.innerText = tplFooter;

    // ⚡ حفظ أحجام خطوط الفاتورة في SQLite لتسمّع فعلياً وقت الطباعة في print.js
    try {
        const posS = JSON.parse(getStore('pos_settings') || '{}');
        if (headerSize) posS.tplHeaderFontSize = headerSize;
        if (bodySize) posS.tplBodyFontSize = bodySize;
        if (tplFooter !== undefined) posS.printFooterMsg = tplFooter;
        setStore('pos_settings', JSON.stringify(posS));

        const choice = JSON.parse(getStore('bayan_print_template_choice') || '{}');
        if (headerSize) choice.tplHeaderFontSize = headerSize;
        if (bodySize) choice.tplBodyFontSize = bodySize;
        setStore('bayan_print_template_choice', JSON.stringify(choice));
    } catch (e) { }

    if (typeof saveSettings === 'function') {
        saveSettings();
    } else if (typeof savePrintTemplateSettings === 'function') {
        savePrintTemplateSettings();
    }

    const editor = document.getElementById('quickTemplateEditor');
    if (editor) editor.classList.add('hidden');

    if (typeof showToast === 'function') showToast("تم تطبيق وحفظ مظهر الفاتورة وأحجام الخطوط بنجاح ✨", "success");
}
window.applyCustomTemplateChanges = applyCustomTemplateChanges;

window.addToUserTemplates = addToUserTemplates;
window.deleteSelectedTemplate = deleteSelectedTemplate;

window.registerOnCloud = async function () {
    const shopName = document.getElementById('shopName')?.value?.trim();
    const shopPhone = document.getElementById('shopPhone1')?.value?.trim() || document.getElementById('shopPhone')?.value?.trim();

    if (!shopName || !shopPhone) {
        return showToast("❌ برجاء إدخال (اسم المحل) و (الموبايل الأساسي) في تبويب بيانات المؤسسة أولاً!", "warning");
    }

    try {
        showToast("جاري التفعيل المحلي... ⏳", "info");

        const hwid = typeof getUniqueHWID === 'function' ? await getUniqueHWID() : 'BNC-LOCAL';
        if (typeof startFreeTrial === 'function') {
            const success = await startFreeTrial(shopPhone, shopName, hwid);
            if (success) {
                showToast("🎉 تم التفعيل محلياً بنجاح!", "success");
                return true;
            }
        }
    } catch (e) {
        console.error("❌ خطأ في التفعيل المحلي:", e);
        showToast("❌ فشل التفعيل: " + e.message, "error");
    }
    return false;
};

window.handleCloudRegistration = async function () {
    const name = document.getElementById('regShopName')?.value?.trim();
    const phone = document.getElementById('regShopPhone')?.value?.trim();

    if (!name || !phone) return showToast("❌ يرجى إدخال الاسم ورقم الهاتف للمتابعة.", "warning");
    if (phone.length < 10) return showToast("❌ يرجى إدخال رقم هاتف صحيح (10 أو 11 رقم).", "warning");

    if (typeof showToast === 'function') showToast("⏳ جاري التفعيل المحلي الشامل...", "info");

    const hwid = typeof getUniqueHWID === 'function' ? await getUniqueHWID() : 'BNC-LOCAL';
    if (typeof startFreeTrial === 'function') {
        const success = await startFreeTrial(phone, name, hwid);
        if (success) {
            const regModal = document.getElementById('cloudRegistrationModal');
            if (regModal) regModal.style.display = 'none';
            if (document.getElementById('shopName')) document.getElementById('shopName').value = name;
            if (document.getElementById('shopPhone1')) document.getElementById('shopPhone1').value = phone;
            if (typeof saveData === 'function') saveData();
            location.reload();
        }
    }
};
