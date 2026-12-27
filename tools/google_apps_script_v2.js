/**
 * وسيط بيان الآمن v2 — Telegram + تقارير + أوامر إدارة
 * خطوات عمرو (مرة واحدة):
 * 1) افتح الشيت > الامتدادات > Apps Script، والصق هذا الملف كاملاً بدل القديم، واحفظ.
 * 2) إعدادات المشروع > خصائص السكربت: تأكد من TG_BOT_TOKEN وTG_CHAT_ID (قيم عندك فقط، لا تلصقها في الشات).
 *    اختياري: ALLOW_LEGACY_TEXT = true أثناء الانتقال، ثم false بعد وصول تحديث PWA الجديد للمحلات.
 * 3) نشر > نشر جديد > تطبيق ويب > الوصول: الجميع > انسخ الرابط الجديد وابعهته لي هنا (الرابط نفسه ليس توكناً).
 * 4) بعد ما أضع الرابط الجديد في PWA وأرفع بكلمتك ونتأكد أن الإشعارات تصل، أوقف النشر القديم من إدارة عمليات النشر.
 * الحماية: الشات من الخصائص فقط، أحداث منظمة بقائمة بيضاء، حد معدل، منع تكرار، لا نص حر إلا انتقالياً بمفتاح.
 */
/**
 * ==============================================================================
 *  بَيَان فاشون POS - كود المراقبة والمتابعة التلقائية في Google Sheets
 *  Bayan POS Fashion - Silent Cloud Telemetry Google Apps Script
 * ==============================================================================
 * 
 * طريقة التركيب السريعة في 3 خطوات:
 * 1. افتح جدول بيانات جديد في Google Sheets وسمّه مثلاً: "متابعة عملاء بَيَان POS".
 * 2. من القائمة العلوية اضغط على: (الامتدادات Extensions) -> ثم (Apps Script).
 * 3. امسح أي كود موجود هناك، والصق هذا الكود بالكامل، ثم اضغط على أيقونة الحفظ (Save 💾).
 * 4. اضغط على الزر الأزرق في الأعلى (نشر Deploy) -> ثم (نشر جديد New deployment).
 *    - اضغط على الترس ⚙️ واختر (تطبيق ويب Web app).
 *    - في خانة "من يملك حق الوصول Who has access" اختر: (الجميع Anyone).
 *    - اضغط (نشر Deploy)، وانسخ رابط تطبيق الويب (Web app URL).
 * 5. ضع الرابط المنسوخ في ملف js/cloud_telemetry.js داخل متغير GOOGLE_SCRIPT_URL.
 * ==============================================================================
 */


// ===== حماية الوسيط v2 =====
function relayRateLimit_(key, limit, windowSec) {
  try {
    var cache = CacheService.getScriptCache();
    var k = 'rl_' + key;
    var cur = parseInt(cache.get(k) || '0', 10) || 0;
    if (cur >= limit) return false;
    cache.put(k, String(cur + 1), windowSec);
    return true;
  } catch (e) { return true; }
}
function relaySeenNonce_(nonce) {
  if (!nonce) return false;
  try {
    var cache = CacheService.getScriptCache();
    var k = 'nonce_' + String(nonce).slice(0, 64);
    if (cache.get(k)) return true;
    cache.put(k, '1', 600);
    return false;
  } catch (e) { return false; }
}
function relayEsc_(v) {
  return String(v == null ? '' : v).slice(0, 300)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
var RELAY_EVENT_TITLES_ = {
  first_launch: '🎉 تثبيت وتشغيل جديد لمنظومة بيان POS',
  app_version_update: '🚀 تحديث جديد لبرنامج بيان POS لدى أحد المحلات',
  error: '⚠️ تنبيه خطأ برمجي - بيان POS',
  pos_invoice_first_invoice: '🌟 أول فاتورة POS تم إنشاؤها',
  pos_invoice_milestone: '🧾 نشاط فواتير POS - محطة استخدام جديدة',
  pos_invoice_trial_expired: '🔒 عميل استهلك كامل فواتير التجربة',
  online_store_first_use: '🆕 محل جديد بدأ طلبات الأونلاين',
  online_store_vip_activated: '👑 تفعيل باقة المتجر الأونلاين VIP',
  online_store_trial_expired: '🔒 انتهت تجربة الأونلاين',
  online_store_new_order: '🛒 طلب أونلاين جديد',
  online_store_order_converted: '🧾 طلب أونلاين تحول لفاتورة',
  online_store_products_synced: '🚀 مزامنة أصناف على المتجر',
  online_store_daily_heartbeat: '📊 متابعة يومية لطلبات الأونلاين'
};
var RELAY_FIELD_LABELS_ = {
  shop:'المحل', user:'المستخدم', phone:'الهاتف', address:'العنوان', shopId:'كود المتجر',
  machine:'معرف الجهاز', platform:'المنصة', plan:'الباقة', version:'الإصدار',
  fromVersion:'من إصدار', toVersion:'إلى إصدار', path:'المسار', context:'السياق',
  error:'الخطأ', stack:'التتبع', count:'الفواتير', maxLimit:'الحد', remaining:'المتبقي',
  storeUrl:'رابط المتجر', status:'الحالة', daysUsed:'أيام مستخدمة', daysMax:'أيام التجربة',
  ordersUsed:'طلبات مستخدمة', ordersMax:'حد الطلبات', totalSales:'مبيعات الأونلاين',
  publishedProducts:'أصناف منشورة', totalProducts:'إجمالي الأصناف', extra:'تفاصيل'
};
function relayBuildMessage_(data) {
  var type = String(data.event_type || '');
  var title = RELAY_EVENT_TITLES_[type];
  if (!title) return '';
  var fields = (data.fields && typeof data.fields === 'object') ? data.fields : {};
  var lines = ['<b>' + title + '</b>', '━━━━━━━━━━━━━━'];
  Object.keys(RELAY_FIELD_LABELS_).forEach(function (k) {
    if (fields[k] !== undefined && fields[k] !== '') {
      lines.push(RELAY_FIELD_LABELS_[k] + ': <code>' + relayEsc_(fields[k]) + '</code>');
    }
  });
  lines.push('الوقت: ' + new Date().toLocaleString('ar-EG'));
  return lines.join('\n').slice(0, 3500);
}
function relayJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// إعداد الترويسة وتجهيز الشيت تلقائياً
function setupSheetHeaders(sheet) {
  var headers = [
    "معرف الجهاز (HWID)",
    "اسم المحل",
    "رقم الهاتف",
    "الفواتير المستهلكة",
    "الفواتير المتبقية بالضبط",
    "نسبة الاستهلاك",
    "حالة التجربة",
    "الباقة الحالية",
    "تاريخ أول تشغيل",
    "تاريخ آخر عملية",
    "إصدار النظام",
    "تحديث أخير",
    "أمر الإدارة (Admin Action)"
  ];
  
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    var range = sheet.getRange(1, 1, 1, headers.length);
    range.setFontWeight("bold");
    range.setBackground("#0f172a");
    range.setFontColor("#f8fafc");
    range.setHorizontalAlignment("center");
    sheet.setFrozenRows(1);
    
    // ضبط أحجام الأعمدة لقراءة مريحة
    sheet.setColumnWidth(1, 210); // HWID
    sheet.setColumnWidth(2, 170); // Shop Name
    sheet.setColumnWidth(3, 140); // Phone
    sheet.setColumnWidth(4, 150); // Invoices Count
    sheet.setColumnWidth(5, 170); // Invoices Remaining [NEW]
    sheet.setColumnWidth(6, 130); // Percentage
    sheet.setColumnWidth(7, 170); // Status
    sheet.setColumnWidth(8, 140); // Plan
    sheet.setColumnWidth(9, 160); // Install Date
    sheet.setColumnWidth(10, 170); // Last Active
    sheet.setColumnWidth(11, 110); // Version
    sheet.setColumnWidth(12, 170); // Updated At
    sheet.setColumnWidth(13, 190); // Admin Action
  } else {
    var col5Val = String(sheet.getRange(1, 5).getValue() || '');
    // إذا لم يكن العمود 5 هو الفواتير المتبقية، نقوم بإدراجه وتحديث الترويسات تلقائياً
    if (!col5Val.includes('المتبقية')) {
      sheet.insertColumnAfter(4);
      sheet.setColumnWidth(5, 170);
    }
    
    // التأكد من وجود عمود أمر الإدارة في العمود 13
    if (sheet.getLastColumn() < 13) {
      sheet.getRange(1, 13).setValue("أمر الإدارة (Admin Action)")
        .setFontWeight("bold")
        .setBackground("#b91c1c")
        .setFontColor("#f8fafc")
        .setHorizontalAlignment("center");
      sheet.setColumnWidth(13, 190);
    }

    // كتابة الترويسات وتنسيقها
    var headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setValues([headers]);
    headerRange.setFontWeight("bold");
    headerRange.setBackground("#0f172a");
    headerRange.setFontColor("#f8fafc");
    headerRange.setHorizontalAlignment("center");

    // تمييز عمود المتبقي بالضبط بلون أزرق سماوي وعمود أمر الإدارة بلون أحمر
    sheet.getRange(1, 5).setBackground("#0284c7").setFontColor("#ffffff");
    sheet.getRange(1, 13).setBackground("#b91c1c").setFontColor("#ffffff");
  }
}

// دالة تحليل وتفسير أوامر الإدارة المكتوبة في الشيت
function parseAdminCommand(cmd) {
  var str = String(cmd || '').trim();
  if (!str) return { type: 'NORMAL', raw: '' };
  
  var lower = str.toLowerCase();
  
  // 1. أمر الحظر / الإيقاف
  if (str.includes('حظر') || lower.includes('block') || str.includes('إيقاف') || str.includes('ايقاف') || lower.includes('suspend') || lower.includes('kill')) {
    return {
      type: 'BLOCK',
      raw: str,
      message: 'تم تعليق ترخيص وصلاحية هذا الجهاز بقرار من إدارة بَيَان POS.\nيرجى التواصل مع إدارة النظام والدعم الفني للمتابعة.'
    };
  }
  
  // 2. أمر فك الحظر / السماح
  if (str.includes('فك') || str.includes('سماح') || lower.includes('unblock') || str.includes('عادي') || lower.includes('normal')) {
    return {
      type: 'UNBLOCK',
      raw: str,
      message: 'تم إلغاء الحظر واستعادة صلاحيات النظام بنجاح.'
    };
  }
  
  // 3. أمر تمديد أو إضافة فواتير تجريبية (مثل: +10 أو تمديد 10 أو زيادة 20 أو إضافة 15 أو منح 10 أو فتح 10)
  var matchExtend = str.match(/(?:تمديد|\+|زيادة|إضافة|اضافة|منح|فتح|extend|add)\s*(\d+)/i);
  if (matchExtend && matchExtend[1]) {
    var extra = Math.min(1000, parseInt(matchExtend[1], 10) || 0);
    var newTotal = 200 + extra;
    return {
      type: 'EXTEND_TRIAL',
      raw: str,
      extraLimit: extra,
      totalLimit: newTotal,
      message: 'تم منحك ' + extra + ' فاتورة إضافية لتجربة المنظومة من قبل المطور والإدارة (الحد الإجمالي: ' + newTotal + ' فاتورة).'
    };
  }

  // 3.1 أمر تعيين الحد الإجمالي المباشر (مثل: الحد 210 أو إجمالي 220 أو حد 250 أو limit 210)
  var matchTotal = str.match(/(?:الحد|إجمالي|اجمالي|حد|limit|total)\s*(\d+)/i);
  if (matchTotal && matchTotal[1]) {
    var total = Math.min(1200, parseInt(matchTotal[1], 10) || 200);
    var extraDiff = Math.max(0, total - 200);
    return {
      type: 'EXTEND_TRIAL',
      raw: str,
      extraLimit: extraDiff,
      totalLimit: total,
      message: 'تم ضبط الحد الأقصى للفواتير التجريبية إلى ' + total + ' فاتورة بقرار من المطور.'
    };
  }

  // 3.2 أمر تصفير أو إلغاء التمديد وإعادته للـ 200 الأساسية
  if (str.includes('تصفير') || str.includes('إلغاء التمديد') || str.includes('الغاء التمديد') || lower.includes('reset')) {
    return {
      type: 'RESET_TRIAL',
      raw: str,
      extraLimit: 0,
      totalLimit: 200,
      message: 'تم إعادة الحد التجريبي للوضع الافتراضي (200 فاتورة).'
    };
  }
  
  // 4. أمر التفعيل عن بُعد (دائم / سنوي / شهري)
  if (str.includes('تفعيل دائم') || str.includes('مدى الحياة') || lower.includes('lifetime')) {
    return { type: 'ACTIVATE', raw: str, plan: 'الباقة مدى الحياة', message: 'تم تفعيل باقة مدى الحياة بنجاح.' };
  }
  if (str.includes('تفعيل شهر') || lower.includes('monthly')) {
    return { type: 'ACTIVATE', raw: str, plan: 'الباقة الشهرية', message: 'تم تفعيل الباقة الشهرية بنجاح.' };
  }
  if (str.includes('تفعيل سنة') || lower.includes('annual') || lower.includes('yearly')) {
    return { type: 'ACTIVATE', raw: str, plan: 'الباقة السنوية', message: 'تم تفعيل الباقة السنوية بنجاح.' };
  }
  
  return { type: 'NORMAL', raw: str };
}

// الدالة الرئيسية لاستقبال التقارير وتحديث السطر المناسب
function doPost(e) {
  try {
    var data = {};
    if (e && e.postData && e.postData.contents) {
      try {
        data = JSON.parse(e.postData.contents);
      } catch (err) {
        data = e.parameter || {};
      }
    } else if (e && e.parameter) {
      data = e.parameter;
    }

    // 0. وسيط إشعارات تليجرام الآمن v2: الشات من الخصائص فقط، لا وجهة من العميل
    if (data && data.action === 'telegram_notify') {
      var props = PropertiesService.getScriptProperties();
      var tgToken = props.getProperty('TG_BOT_TOKEN') || '';
      var tgChatId = String(props.getProperty('TG_CHAT_ID') || '');
      if (!tgToken || !tgChatId) return relayJson_({ status: 'skipped', reason: 'missing_config' });
      var machineKey = String(data.machine_id || 'UNKNOWN').slice(0, 80);
      if (relaySeenNonce_(data.nonce)) return relayJson_({ status: 'skipped', reason: 'duplicate' });
      if (!relayRateLimit_('tg_global', 40, 3600) || !relayRateLimit_('tg_' + machineKey, 8, 3600)) {
        return relayJson_({ status: 'skipped', reason: 'rate_limited' });
      }
      var text = relayBuildMessage_(data);
      if (!text) {
        // مسار انتقالي فقط حتى يصل تحديث PWA المنظم، ثم ALLOW_LEGACY_TEXT=false
        if (String(props.getProperty('ALLOW_LEGACY_TEXT') || 'true') !== 'true' || !data.legacy_text) {
          return relayJson_({ status: 'skipped', reason: 'event_not_allowed' });
        }
        if (!relayRateLimit_('tg_legacy_global', 10, 3600)) return relayJson_({ status: 'skipped', reason: 'rate_limited' });
        text = '📡 إشعار بيان (مسار انتقالي)\n' + relayEsc_(String(data.legacy_text).slice(0, 1000));
      }
      var tgRes = UrlFetchApp.fetch('https://api.telegram.org/bot' + tgToken + '/sendMessage', {
        method: 'post', contentType: 'application/json',
        payload: JSON.stringify({ chat_id: tgChatId, text: text, parse_mode: 'HTML', disable_web_page_preview: true }),
        muteHttpExceptions: true
      });
      var tgCode = tgRes.getResponseCode();
      return relayJson_({ status: tgCode >= 200 && tgCode < 300 ? 'success' : 'error' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getActiveSheet();
    setupSheetHeaders(sheet);

    var machineId = String(data.machineId || "UNKNOWN-HWID").slice(0, 80);
    if (!/^[A-Za-z0-9._\- ]+$/.test(machineId)) return relayJson_({ status: 'error', reason: 'bad_machine_id' });
    if (!relayRateLimit_('telemetry_' + machineId, 60, 3600)) return relayJson_({ status: 'skipped', reason: 'rate_limited' });
    var shopName = String(data.shopName || "غير محدد").slice(0, 120);
    var phone = String(data.phone || "---").slice(0, 40);
    var trialCount = Math.max(0, Math.min(1000000, parseInt(data.trialCount, 10) || 0));
    var maxLimit = parseInt(data.maxLimit, 10) || 200;
    var plan = data.currentPlan || "باقة نسخة المجانية";
    var status = data.status || "نشطة";
    var installDate = data.installDate || "---";
    var lastActive = data.lastActive || new Date().toLocaleString("ar-EG");
    var version = data.appVersion || "V3.1.2";
    var timestampNow = new Date().toLocaleString("ar-EG");

    // البحث هل هذا الجهاز مسجل مسبقاً في الشيت؟
    var lastRow = sheet.getLastRow();
    var existingRow = -1;
    var currentAdminAction = "";

    if (lastRow > 1) {
      var idRange = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
      for (var i = 0; i < idRange.length; i++) {
        if (idRange[i][0] && String(idRange[i][0]).trim().toUpperCase() === String(machineId).trim().toUpperCase()) {
          existingRow = i + 2;
          break;
        }
      }
    }

    // قراءة أمر الإدارة المسجل مسبقاً للجهاز في العمود 13
    if (existingRow > 0) {
      try {
        currentAdminAction = sheet.getRange(existingRow, 13).getValue();
      } catch(e) {}
    }

    var parsedCmd = parseAdminCommand(currentAdminAction);

    // إذا كان هناك تمديد للفواتير في أمر الإدارة
    if (parsedCmd.type === 'EXTEND_TRIAL') {
      if (parsedCmd.totalLimit) {
        maxLimit = parsedCmd.totalLimit;
      } else if (parsedCmd.extraLimit > 0) {
        maxLimit = 200 + parsedCmd.extraLimit;
      }
    } else if (parsedCmd.type === 'RESET_TRIAL') {
      maxLimit = 200;
    }

    var invoicesDisplay = trialCount + " / " + maxLimit + " فاتورة";
    var remaining = Math.max(0, maxLimit - trialCount);
    var remainingDisplay = "";
    if (plan !== "باقة نسخة المجانية" && !plan.includes("تجريب")) {
      remainingDisplay = "👑 غير محدود (مشترك)";
    } else if (remaining === 0) {
      remainingDisplay = "🛑 0 (انتهت التجربة)";
    } else {
      remainingDisplay = "⏳ " + remaining + " متبقية";
    }

    var percentage = Math.min(100, Math.round((trialCount / maxLimit) * 100)) + "%";

    // تحديد حالة التجربة مع إيموجي مميز
    var statusDisplay = status;
    if (parsedCmd.type === 'BLOCK') {
      statusDisplay = "⛔ محظور بقرار الإدارة";
    } else if (plan !== "باقة نسخة المجانية" && !plan.includes("تجريب")) {
      statusDisplay = "👑 مشترك (باقة مدفوعة)";
    } else if (trialCount >= maxLimit) {
      statusDisplay = "🛑 انتهت التجربة (" + maxLimit + "/" + maxLimit + ")";
    } else if (trialCount >= (maxLimit - 40)) {
      statusDisplay = "⚠️ قاربت على الانتهاء (" + remaining + " متبقي)";
    } else {
      statusDisplay = "🌱 تجربة نشطة (" + remaining + " متبقي)";
    }

    var rowValues = [
      machineId,
      shopName,
      phone,
      invoicesDisplay,
      remainingDisplay,
      percentage,
      statusDisplay,
      plan,
      installDate,
      lastActive,
      version,
      timestampNow
    ];

    if (existingRow > 0) {
      // تحديث الأعمدة من 1 إلى 12 دون مسح أمر الإدارة الموجود في العمود 13
      sheet.getRange(existingRow, 1, 1, rowValues.length).setValues([rowValues]);
      applyStatusColor(sheet, existingRow, trialCount, maxLimit, plan, parsedCmd.type);
    } else {
      // إضافة سطر جديد للجهاز مع عمود أمر الإدارة فارغاً
      rowValues.push("");
      sheet.appendRow(rowValues);
      var newRow = sheet.getLastRow();
      applyStatusColor(sheet, newRow, trialCount, maxLimit, plan, parsedCmd.type);
    }

    // إرجاع رد JSON متكامل يتضمن أمر الإدارة الواجب تنفيذه على جهاز العميل
    var responseObj = {
      status: "success",
      updatedRow: existingRow > 0 ? existingRow : sheet.getLastRow(),
      command: parsedCmd.type,
      rawCommand: parsedCmd.raw,
      extraLimit: parsedCmd.extraLimit || 0,
      totalLimit: parsedCmd.totalLimit || (200 + (parsedCmd.extraLimit || 0)),
      commandId: 'CMD-' + (parsedCmd.type) + '-' + (parsedCmd.extraLimit || 0) + '-' + (parsedCmd.raw || '').replace(/\s+/g, ''),
      plan: parsedCmd.plan || "",
      message: parsedCmd.message || ""
    };

    return ContentService.createTextOutput(JSON.stringify(responseObj))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({ status: "error", message: error.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

// تلوين السطر تلقائياً حسب حالة الاستهلاك وأمر الإدارة
function applyStatusColor(sheet, rowNum, count, limit, plan, cmdType) {
  try {
    var statusCell = sheet.getRange(rowNum, 7);
    if (cmdType === 'BLOCK') {
      statusCell.setBackground("#450a0a").setFontColor("#fca5a5").setFontWeight("bold"); // أحمر داكن جداً
    } else if (plan !== "باقة نسخة المجانية" && !plan.includes("تجريب")) {
      statusCell.setBackground("#dbeafe").setFontColor("#1e40af").setFontWeight("bold"); // أزرق هادئ
    } else if (count >= limit) {
      statusCell.setBackground("#fee2e2").setFontColor("#991b1b").setFontWeight("bold"); // أحمر تحذيري
    } else if (count >= (limit - 40)) {
      statusCell.setBackground("#fef3c7").setFontColor("#92400e").setFontWeight("bold"); // أصفر تنبيهي
    } else {
      statusCell.setBackground("#dcfce7").setFontColor("#166534").setFontWeight("bold"); // أخضر سارٍ
    }
  } catch (e) {}
}

// دالة GET للتحقق من الأوامر أو فحص صحة الرابط ووسيط تليجرام بدون كتابة أي سطور في الشيت
function doGet(e) {
  try {
    if (e && e.parameter && e.parameter.action === 'tg_health') {
      var props = PropertiesService.getScriptProperties();
      var hasToken = !!(props.getProperty('TG_BOT_TOKEN') || '').trim();
      var hasChat = !!(props.getProperty('TG_CHAT_ID') || '').trim();
      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        relayReady: true,
        tgTokenConfigured: hasToken,
        chatConfigured: hasChat
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (e && e.parameter && e.parameter.action === 'check_command') {
      var machineId = String(e.parameter.machineId || '').slice(0, 80);
      if (!relayRateLimit_('cmd_' + machineId, 120, 3600)) return relayJson_({ status: 'skipped', reason: 'rate_limited', command: 'NORMAL' });
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var sheet = ss.getActiveSheet();
      setupSheetHeaders(sheet);
      
      var lastRow = sheet.getLastRow();
      var foundRow = -1;
      var currentAdminAction = "";
      
      if (lastRow > 1 && machineId) {
        var idRange = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
        for (var i = 0; i < idRange.length; i++) {
          if (idRange[i][0] && String(idRange[i][0]).trim().toUpperCase() === String(machineId).trim().toUpperCase()) {
            foundRow = i + 2;
            break;
          }
        }
      }
      
      if (foundRow > 0) {
        currentAdminAction = sheet.getRange(foundRow, 13).getValue();
      }
      
      var parsedCmd = parseAdminCommand(currentAdminAction);
      return ContentService.createTextOutput(JSON.stringify({
        status: "success",
        machineId: machineId,
        command: parsedCmd.type,
        rawCommand: parsedCmd.raw,
        extraLimit: parsedCmd.extraLimit || 0,
        totalLimit: parsedCmd.totalLimit || (200 + (parsedCmd.extraLimit || 0)),
        commandId: 'CMD-' + (parsedCmd.type) + '-' + (parsedCmd.extraLimit || 0) + '-' + (parsedCmd.raw || '').replace(/\s+/g, ''),
        plan: parsedCmd.plan || "",
        message: parsedCmd.message || ""
      })).setMimeType(ContentService.MimeType.JSON);
    }
    
    return ContentService.createTextOutput("✅ خادم استقبال بيانات وأوامر بَيَان فاشون POS يعمل بنجاح ومستعد لاستقبال التقارير وتنفيذ أوامر الإدارة!");
  } catch(err) {
    return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

// دالة اختبار وتفويض الاتصال بتليجرام لمرة واحدة من المحرر (لتفعيل صلاحية UrlFetchApp.fetch)
function authorizeAndTestTelegram() {
  var props = PropertiesService.getScriptProperties();
  var tgToken = props.getProperty('TG_BOT_TOKEN') || '';
  var tgChatId = String(props.getProperty('TG_CHAT_ID') );
  var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + tgToken + '/getMe', { muteHttpExceptions: true });
  Logger.log('Telegram Relay Auth Check: ' + res.getContentText());
  if (tgToken && tgChatId) {
    UrlFetchApp.fetch('https://api.telegram.org/bot' + tgToken + '/sendMessage', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        chat_id: tgChatId,
        text: '✅ <b>تم تفعيل صلاحية وسيط تليجرام في Google Apps Script بنجاح!</b>',
        parse_mode: 'HTML'
      }),
      muteHttpExceptions: true
    });
  }
}
