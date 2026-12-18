const { app, BrowserWindow, ipcMain, shell, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const zlib = require('zlib');
const os = require('os');

let betterSqlite3 = null;
try {
    betterSqlite3 = require('better-sqlite3');
} catch (e) {
    console.warn("[main.js] better-sqlite3 not directly loaded in main:", e.message);
}

// 🎮 تفعيل تسريع كارت الشاشة (GPU Hardware Acceleration) للأداء الفائق وسلاسة 60 FPS
// مع صمام أمان ذكي للأجهزة القديمة في حال تعثر معالج الرسوميات
app.on('gpu-process-crashed', (event, killed) => {
    console.warn('⚠️ [GPU Guard] تعثر معالج الرسوميات، تحويل العرض تلقائياً للنمط الآمن...');
    try {
        app.disableHardwareAcceleration();
    } catch (e) { }
});

// =========================================================================
// 🚀 1. تسريع الأداء وضبط الرسوميات والمعالج (High-Performance POS Profile)
// =========================================================================
// 💾 تقليل العمليات الخلفية المجهدة للهارد الميكانيكي HDD
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling,CalculateNativeWinOcclusion,SpareRendererForSitePerProcess');
// 🧠 ضبط استهلاك الذاكرة لمحرك V8 لتحفيز تنظيف الذاكرة التلقائي (GC) مبكراً
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=2048 --expose-gc');
// 🎮 تفعيل تعدد مسارات المعالجة الرسومية
app.commandLine.appendSwitch('enable-raster-multithread');
app.commandLine.appendSwitch('disable-breakpad');


// =========================================================================
// 📁 نظام مسار البيانات والتخزين الموحد (AppData/Roaming/Bayan POS)
// يجب ضبطه قبل requestSingleInstanceLock لتوحيد ملف القفل (SingletonLock) ومنع Error code: 32
// =========================================================================
const isTestMode = process.argv.includes('--test-mode') || process.env.BAYAN_TEST_MODE === '1';
const testDataDir = process.env.BAYAN_TEST_DIR || (isTestMode ? path.join(os.tmpdir(), 'bayan_pos_test_' + process.pid) : null);
if (isTestMode && testDataDir) {
    process.env.BAYAN_TEST_MODE = '1';
    process.env.BAYAN_TEST_DIR = testDataDir;
}

function getBayanDbDir() {
    if (isTestMode && testDataDir) {
        return path.join(testDataDir, '.bayan_pos');
    }
    if (process.env.BAYAN_TEST_DIR) {
        return path.join(process.env.BAYAN_TEST_DIR, '.bayan_pos');
    }
    return path.join(os.homedir(), '.bayan_pos');
}

function getBayanDbPath() {
    return path.join(getBayanDbDir(), 'bayan_pos.db');
}

const userDataPath = isTestMode ? path.join(testDataDir, 'userData') : path.join(app.getPath('appData'), 'Bayan POS');
app.setPath('userData', userDataPath);
if (!fs.existsSync(userDataPath)) {
    fs.mkdirSync(userDataPath, { recursive: true });
}

const gotTheLock = isTestMode ? true : app.requestSingleInstanceLock();
if (!gotTheLock) {
    console.log('⚠️ نسخة أخرى من تطبيق Bayan POS تعمل بالفعل بالخلفية. جاري توجيه التركيز إليها وإغلاق النسخة المكررة...');
    app.quit();
} else if (!isTestMode) {
    app.on('second-instance', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            if (typeof mainWindow.moveTop === 'function') mainWindow.moveTop();
            mainWindow.focus();
        } else {
            // 🛡️ صمام أمان: فتح النافذة فوراً إذا كانت العملية تعمل بالخلفية بدون واجهة
            createWindow();
        }
    });
}

let openWindows = new Set();
let mainWindow;
let isQuitting = false;
let autoUpdater = null;
const isDev = !app.isPackaged;
const LICENSE_SECRET = 'BAYAN_POS_SECRET_KEY_2026';

function createWindow() {
    Menu.setApplicationMenu(null); // إلغاء القوائم الافتراضية

    const win = new BrowserWindow({
        width: 1200,
        height: 800,
        backgroundColor: '#0f172a', // لون خلفية داكن أنيق ومتطابق مع هوية بيان بدلاً من الوميض الأبيض المزعج
        show: false, // لا تظهر النافذة إلا بعد اكتمال الرسم لمنع أي وميض أو شاشة معلقة
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
            sandbox: false,
            devTools: !app.isPackaged, // متاح في وضع التطوير فقط ومغلق في الإنتاج
            spellcheck: false, // تعطيل التدقيق الإملائي لتوفير الرامات والمعالج
            backgroundThrottling: false, // ضمان استمرار عمل دورات المزامنة السحابية ومؤقتات الشبكة بسلاسة تامة دون انقطاع عند تصغير البرنامج
            webSecurity: false, // إلغاء حظر CORS وقيود البروتوكولات على الملفات المحلية (file:///)
            allowRunningInsecureContent: false
        },
        icon: path.join(__dirname, 'media', 'logo.ico')
    });

    // إظهار النافذة فور جاهزيتها
    win.once('ready-to-show', () => {
        if (!win.isDestroyed()) win.show();
    });

    // صمام أمان لظهور النافذة في حال تأخر حدث ready-to-show على الهاردات القديمة
    setTimeout(() => {
        if (!win.isDestroyed() && !win.isVisible()) {
            win.show();
        }
    }, 4000);

    // التعافي التلقائي في حال حدوث توقف
    win.webContents.on('render-process-gone', (event, details) => {
        console.error("⚠️ Renderer process gone:", details.reason);
        if (details.reason !== 'clean-exit') {
            win.reload();
        }
    });

    win.webContents.on('unresponsive', () => {
        console.warn("⚠️ [Main] Window is temporarily busy or unresponsive. Waiting for tasks to complete without reloading to preserve current invoice state.");
    });

    win.webContents.on('responsive', () => {
        console.log("✅ [Main] Window has recovered responsiveness.");
    });

    // 🛡️ حماية نسخة الإنتاج: إغلاق أدوات المطورين وحظر اختصارات الفحص والتفتيش
    if (app.isPackaged) {
        win.webContents.on('before-input-event', (event, input) => {
            // حظر مفتاح F12
            if (input.key === 'F12') {
                event.preventDefault();
                return;
            }
            // حظر Ctrl+Shift+I و Ctrl+Shift+J و Ctrl+Shift+C
            if (input.control && input.shift && ['I', 'i', 'J', 'j', 'C', 'c'].includes(input.key)) {
                event.preventDefault();
                return;
            }
            // حظر Ctrl+U (عرض كود المصدر)
            if (input.control && ['U', 'u'].includes(input.key)) {
                event.preventDefault();
                return;
            }
        });

        // حظر القائمة السياقية (Right-Click Context Menu) لمنع فحص العناصر
        win.webContents.on('context-menu', (e) => {
            e.preventDefault();
        });
    }

    // نافذة إلكترون تدير التركيز والمربعات تلقائياً عبر نواة كروميوم بدون سرقة التركيز

    if (!mainWindow || mainWindow.isDestroyed()) {
        mainWindow = win;
    }
    openWindows.add(win);

    // تمرير مسار جذر التطبيق الأصلي (app.asar) للواجهة لضمان إيجاد better-sqlite3 عند التشغيل من Hot Patch
    process.env.BAYAN_APP_ROOT = __dirname;

    // ⚡ تحميل واجهة التحديث الفوري الخفيف (Hot Patch) إن وُجدت وكانت أحدث وأكثر أماناً، وإلا النسخة الأصلية
    const entryHtml = (typeof resolveHotPatchEntryHtml === 'function')
        ? resolveHotPatchEntryHtml()
        : path.join(__dirname, 'index.html');

    // 🛡️ حارس التراجع التلقائي (Auto-Rollback) إذا فشل تحميل ملف التحديث الخفيف لأي سبب
    win.webContents.on('did-fail-load', (_ev, errorCode, errorDescription, validatedURL) => {
        if (errorCode === -3) return; // تجاهل الإلغاء المتعمد
        if (typeof handleHotPatchLoadFailure === 'function' && handleHotPatchLoadFailure(win, errorDescription, validatedURL)) {
            return;
        }
    });

    win.loadFile(entryHtml);

    // 🔒 تحصين أمان النوافذ والروابط الخارجية (Electron Security Hardening)
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:|^mailto:|^tel:|^anydesk:/i.test(url)) {
            shell.openExternal(url);
        }
        return { action: 'deny' };
    });

    win.webContents.on('will-navigate', (event, url) => {
        if (!url.startsWith('file://')) {
            event.preventDefault();
            if (/^https?:|^mailto:|^tel:|^anydesk:/i.test(url)) {
                shell.openExternal(url);
            }
        }
    });

    // منع اختصارات لوحة المفاتيح الخاصة بالـ Console والـ Reload + توجيه اختصار Ctrl+N لفتح فاتورة بيع جديدة بأمان
    win.webContents.on('before-input-event', (event, input) => {
        const key = input.key.toLowerCase();

        // Ctrl+N لفتح تبويب فاتورة بيع جديدة بأمان داخل نفس النافذة لمنع تضارب قاعدة بيانات SQLite
        if (input.control && key === 'n') {
            event.preventDefault();
            if (win && !win.isDestroyed() && win.webContents) {
                win.webContents.send('trigger-new-invoice-tab');
            }
            return;
        }

        // 🛠️ فتح وإغلاق أدوات المطورين والكونسول (DevTools & Console) في وضع التطوير فقط وممنوع تماماً في الإنتاج
        if (!app.isPackaged && input.control && input.shift && (key === 'i' || key === 'j')) {
            event.preventDefault();
            win.webContents.toggleDevTools();
            return;
        }

        // إعادة التحميل في تطبيق إلكترون المثبت ديسكتوب عبر Ctrl+R
        if (input.control && key === 'r') {
            event.preventDefault();
            win.reload();
            return;
        }

        // منع إعادة التحميل العادية F5 لحماية شاشة الكاشير وسلة المبيعات من التفريغ بالخطأ
        if (input.key === 'F5') {
            event.preventDefault();
            return;
        }

        // F11 للشاشة الكاملة
        if (input.key === 'F11') {
            win.setFullScreen(!win.isFullScreen());
            event.preventDefault();
            return;
        }
    });

    // 🔒 منع القائمة المنبثقة بالزر الأيمن لمنع أي فحص للعناصر نهائياً (Inspect Element)
    win.webContents.on('context-menu', (e) => {
        e.preventDefault();
    });

    // إغلاق نظيف وسريع مع حماية البيانات غير المحفوظة والنسخ الاحتياطي التلقائي
    win.on('close', (event) => {
        if (isQuitting) {
            // تم إنهاء النسخ مسبقاً والموافقة على الخروج
            openWindows.delete(win);
            return;
        }

        // إذا كان هناك أكثر من نافذة فرعية مفتوحة، نسمح بإغلاق هذه النافذة فقط
        if (openWindows.size > 1) {
            openWindows.delete(win);
            return;
        }

        // 🔒 صمام الأمان: إيقاف الإغلاق المؤقت لمنح الريندرر وقتاً لحفظ النسخة وفحص البيانات غير المحفوظة
        event.preventDefault();

        try {
            if (!win.isDestroyed() && win.webContents) {
                win.webContents.send('trigger-backup-before-quit');
            } else {
                isQuitting = true;
                app.quit();
                return;
            }
        } catch (err) {
            console.error('Error sending trigger-backup-before-quit:', err);
            isQuitting = true;
            app.quit();
            return;
        }

        // صمام أمان زمني (45 ثانية لإتاحة وقت كافٍ لنسخ وضغط قواعد البيانات الضخمة 180MB+ بدون تلف)
        if (global.quitTimeout) clearTimeout(global.quitTimeout);
        global.quitTimeout = setTimeout(() => {
            isQuitting = true;
            app.exit(0);
        }, 45000);
    });

    win.on('closed', () => {
        openWindows.delete(win);
        if (openWindows.size === 0) {
            app.exit(0);
        }
    });

    // إدارة التحميلات الآمنة
    win.webContents.session.on('will-download', (event, item, webContents) => {
        item.setSaveDialogOptions({
            defaultPath: path.join(app.getPath('desktop'), item.getFilename())
        });
    });

    // 🔒 صمام الأمان الفولاذي: منع فتح أي نوافذ جديدة داخل بيئة Electron وتوجيه الروابط الآمنة للمتصفح الافتراضي مع السماح بنوافذ الطباعة المحلية
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url) || /^tel:/i.test(url) || /^anydesk:/i.test(url)) {
            shell.openExternal(url);
            return { action: 'deny' };
        }
        // السماح بنوافذ الطباعة المحلية الفارغة (about:blank) لضمان عدم توقف الطباعة نهائياً
        if (url === 'about:blank' || !url || url === '') {
            return {
                action: 'allow',
                overrideBrowserWindowOptions: {
                    autoHideMenuBar: true,
                    webPreferences: {
                        nodeIntegration: false,
                        contextIsolation: true
                    }
                }
            };
        }
        return { action: 'deny' };
    });

    // 🔒 صمام الأمان الفولاذي: منع الانتقال خارج واجهة البرنامج index.html نهائياً لحماية صلاحيات Node.js
    win.webContents.on('will-navigate', (event, url) => {
        try {
            const parsedUrl = new URL(url);
            const indexFilePath = path.resolve(__dirname, 'index.html').replace(/\\/g, '/').toLowerCase();
            let parsedPath = decodeURIComponent(parsedUrl.pathname).replace(/\\/g, '/').toLowerCase();
            if (process.platform === 'win32' && parsedPath.startsWith('/')) {
                parsedPath = parsedPath.slice(1);
            }
            let normalizedIndex = indexFilePath;
            if (process.platform === 'win32' && normalizedIndex.startsWith('/')) {
                normalizedIndex = normalizedIndex.slice(1);
            }

            // السماح فقط بالبقاء داخل index.html (التنقل بالهاش أو نفس مسار الصفحة)
            if (parsedUrl.protocol === 'file:' && (parsedPath === normalizedIndex || parsedPath.endsWith('/index.html'))) {
                return;
            }
        } catch (e) {
            // URL غير صالح
        }

        event.preventDefault();
        if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url) || /^tel:/i.test(url)) {
            shell.openExternal(url);
        }
    });

    return win;
}

if (gotTheLock) {
    app.whenReady().then(() => {
        createWindow();

        app.on('activate', function () {
            if (BrowserWindow.getAllWindows().length === 0) createWindow();
        });

        // فحص التحديثات تلقائياً بهدوء بعد 3 دقائق من تشغيل التطبيق لضمان استقرار شاشة البيع وعدم تعليق مدخلات الكاشير
        setTimeout(() => {
            if (typeof isAutoUpdatesFrozenOnDisk === 'function' && isAutoUpdatesFrozenOnDisk()) {
                console.log('[Updater] 🔒 تخطي الفحص التلقائي عند بدء التشغيل: التحديثات مجمدة تماماً بناءً على اختيار العميل.');
                return;
            }
            if (autoUpdater) {
                autoUpdater.checkForUpdates().catch(err => {
                    console.warn('Auto check for updates failed (safe to ignore if offline):', err.message);
                });
            }
        }, 180000);
    });
}

app.on('window-all-closed', function () {
    app.exit(0);
});

// قنوات الاتصال (IPC) لإنعاش تركيز نافذة الويندوز و webContents لمنع تجمد حقول الإدخال
ipcMain.on('fix-electron-focus', (event) => {
    try {
        const win = (event && event.sender ? BrowserWindow.fromWebContents(event.sender) : null) || mainWindow;
        if (win && !win.isDestroyed()) {
            win.blur();
            win.focus();
            if (win.webContents && !win.webContents.isDestroyed()) {
                win.webContents.focus();
            }
        }
    } catch (e) {
        console.warn('[Main] fix-electron-focus error:', e);
    }
    try {
        event.returnValue = true;
    } catch (_) { }
});

// قنوات الاتصال (IPC) لفتح نافذة جديدة - تركيز النافذة الحالية وتوجيه الأمر لفتح فاتورة بيع جديدة بأمان
ipcMain.handle('open-new-window', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('trigger-new-invoice-tab');
        return true;
    }
    createWindow();
    return true;
});

// 📂 اختيار ملف نسخة احتياطية مع التوجيه المباشر لمجلد النسخ في AppData/Roaming/Bayan POS/backups
ipcMain.handle('select-backup-file', async () => {
    try {
        const backupDir = path.join(app.getPath('appData'), 'Bayan POS', 'backups');
        if (!fs.existsSync(backupDir)) {
            await fs.promises.mkdir(backupDir, { recursive: true });
        }
        const result = await dialog.showOpenDialog({
            title: 'اختر ملف النسخة الاحتياطية',
            defaultPath: backupDir,
            properties: ['openFile'],
            filters: [
                { name: 'نسخ احتياطية لنظام بيان (*.bak, *.db, *.sqlite, *.json, *.bayan)', extensions: ['bak', 'db', 'sqlite', 'json', 'bayan'] },
                { name: 'كافة الملفات (*.*)', extensions: ['*'] }
            ]
        });
        if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
            return { canceled: true };
        }
        const chosenFile = result.filePaths[0];
        const stat = await fs.promises.stat(chosenFile);
        let content = '';
        const ext = path.extname(chosenFile).toLowerCase();
        if (ext === '.json') {
            content = await fs.promises.readFile(chosenFile, 'utf8');
        }
        return {
            canceled: false,
            filePath: chosenFile,
            fileName: path.basename(chosenFile),
            fileSize: stat.size,
            content: content
        };
    } catch (err) {
        console.error("select-backup-file error:", err);
        return { error: err.message };
    }
});

// 💬 نافذة حوار حفظ ملف النسخة الاحتياطية الرسمية في ويندوز (Save Dialog)
ipcMain.handle('show-save-backup-dialog', async (_e, opts = {}) => {
    try {
        const defaultName = opts.defaultFileName || `backup_pos_${new Date().toISOString().slice(0, 10)}.bak`;
        let defaultPath = '';
        try { defaultPath = path.join(app.getPath('desktop'), defaultName); } catch (e) {
            defaultPath = path.join(require('os').homedir(), 'Desktop', defaultName);
        }
        const win = BrowserWindow.getFocusedWindow() || (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null);
        const result = await dialog.showSaveDialog(win, {
            title: 'حفظ النسخة الاحتياطية لنظام بَيَان',
            defaultPath: defaultPath,
            filters: [
                { name: 'ملفات النسخ الاحتياطي لنظام بيان (*.bak)', extensions: ['bak'] },
                { name: 'قاعدة بيانات SQLite (*.db)', extensions: ['db'] },
                { name: 'كافة الملفات (*.*)', extensions: ['*'] }
            ]
        });
        if (result.canceled || !result.filePath) {
            return { canceled: true };
        }
        return { canceled: false, filePath: result.filePath };
    } catch (err) {
        console.error("show-save-backup-dialog error:", err);
        return { canceled: true, error: err.message };
    }
});

// 📦 إدارة ومسار قاعدة بيانات SQLite على القرص الصلب
ipcMain.handle('get-sqlite-status', () => {
    try {
        const sqliteFile = getBayanDbPath();
        const exists = fs.existsSync(sqliteFile);
        let size = 0;
        if (exists) {
            size = fs.statSync(sqliteFile).size;
        }
        return {
            enabled: true,
            filePath: sqliteFile,
            exists: exists,
            sizeBytes: size,
            sizeFormatted: exists ? (size / 1024).toFixed(1) + ' KB' : '0 KB'
        };
    } catch (e) {
        return { enabled: true, error: e.message };
    }
});

ipcMain.handle('open-sqlite-folder', () => {
    try {
        const sqliteDir = getBayanDbDir();
        if (!fs.existsSync(sqliteDir)) {
            fs.mkdirSync(sqliteDir, { recursive: true });
        }
        const dbPath = getBayanDbPath();
        if (fs.existsSync(dbPath)) {
            shell.showItemInFolder(dbPath);
        } else {
            shell.openPath(sqliteDir);
        }
        return true;
    } catch (e) { }
    return false;
});

// قنوات الاتصال (IPC)
ipcMain.on('save-backup-and-quit', async (event, backupData) => {
    try {
        // ⚡ خروج بصري فوري 0ms: إخفاء كافة النوافذ فوراً لمنع أي شعور بتجمد الواجهة أثناء كتابة الملفات
        BrowserWindow.getAllWindows().forEach(w => {
            try { if (!w.isDestroyed()) w.hide(); } catch (e) { }
        });

        const desktopDir = app.getPath('desktop');
        const timestamp = new Date().toISOString().split('T')[0].replace(/-/g, '_');

        // ⚡ مع القواعد الضخمة: نسخ غير متزامن فائق السرعة لملف SQLite دون استهلاك الرام ودون حظر الـ Main Thread
        const os = require('os');
        const dbPath = getBayanDbPath();
        if (fs.existsSync(dbPath)) {
            const backupDbPath = path.join(desktopDir, `backup_pos_${timestamp}.db`);
            await fs.promises.copyFile(dbPath, backupDbPath);
            console.log('⚡ Direct SQLite backup saved to:', backupDbPath);
        } else if (backupData && typeof backupData === 'string' && backupData.trim().length > 0) {
            const backupPath = path.join(desktopDir, 'backup_pos_' + timestamp + '.json');
            await fs.promises.writeFile(backupPath, backupData, 'utf-8');
            console.log('Backup saved to', backupPath);
        }
    } catch (err) {
        console.error('Failed to save backup:', err);
    } finally {
        isQuitting = true;
        app.exit(0);
    }
});

ipcMain.on('cancel-quit', () => {
    if (global.quitTimeout) {
        clearTimeout(global.quitTimeout);
        global.quitTimeout = null;
    }
    isQuitting = false;
    if (mainWindow && !mainWindow.isDestroyed()) {
        openWindows.add(mainWindow);
        mainWindow.show();
        mainWindow.focus();
    }
    console.log('Quit cancelled by Renderer (unsaved data found).');
});

ipcMain.on('proceed-quit', () => {
    if (global.quitTimeout) {
        clearTimeout(global.quitTimeout);
        global.quitTimeout = null;
    }
    isQuitting = true;
    BrowserWindow.getAllWindows().forEach(w => {
        try { if (!w.isDestroyed()) w.hide(); } catch (e) { }
    });
    app.exit(0);
});

ipcMain.on('quit-directly', () => {
    if (global.quitTimeout) {
        clearTimeout(global.quitTimeout);
        global.quitTimeout = null;
    }
    isQuitting = true;
    BrowserWindow.getAllWindows().forEach(w => {
        try { if (!w.isDestroyed()) w.hide(); } catch (e) { }
    });
    app.exit(0);
});

// فتح الروابط الخارجية بأمان مع التحقق من الـ Protocol
ipcMain.handle('open-url', async (event, url) => {
    try {
        if (!url || typeof url !== 'string') return false;
        const cleanUrl = url.trim();
        // بروتوكول AnyDesk المباشر
        if (/^anydesk:/i.test(cleanUrl)) {
            await shell.openExternal(cleanUrl);
            return true;
        }
        // ✅ أمان: السماح فقط بـ http و https و mailto و tel ومنع أي بروتوكول آخر قد ينفّذ أوامر نظام
        const parsedUrl = new URL(cleanUrl);
        const allowedProtocols = ['http:', 'https:', 'mailto:', 'tel:', 'anydesk:'];
        if (!allowedProtocols.includes(parsedUrl.protocol.toLowerCase())) {
            console.error('⚠️ محاولة فتح رابط غير مسموح: ' + cleanUrl);
            return false;
        }
        await shell.openExternal(parsedUrl.href);
        return true;
    } catch (err) {
        console.error('Failed to open URL:', err);
        return false;
    }
});

// 🖥️ فتح تطبيق AnyDesk والاتصال المباشر بالكود فوراً
ipcMain.handle('launch-anydesk', async (event, code) => {
    try {
        const cleanCode = String(code || '').replace(/[^a-zA-Z0-9@._-]/g, '').trim();
        const { spawn, exec } = require('child_process');
        const fs = require('fs');

        const possiblePaths = [
            'C:\\Program Files (x86)\\AnyDesk\\AnyDesk.exe',
            'C:\\Program Files\\AnyDesk\\AnyDesk.exe',
            process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'AnyDesk', 'AnyDesk.exe') : null,
            process.env.APPDATA ? path.join(process.env.APPDATA, 'AnyDesk', 'AnyDesk.exe') : null
        ].filter(Boolean);

        const anydeskExe = possiblePaths.find(p => fs.existsSync(p));

        if (anydeskExe) {
            const args = cleanCode ? [cleanCode] : [];
            const child = spawn(anydeskExe, args, { detached: true, stdio: 'ignore' });
            child.unref();
            return { success: true, method: 'direct_exe' };
        }

        // في حال عدم وجود المسار الثابت، استخدام بروتوكول anydesk أو أمر start
        const targetProtocol = cleanCode ? `anydesk:${cleanCode}` : 'anydesk:';
        try {
            await shell.openExternal(targetProtocol);
            return { success: true, method: 'protocol' };
        } catch (e) {
            exec(cleanCode ? `start anydesk ${cleanCode}` : 'start anydesk', (err) => {
                if (err) console.error('Error starting anydesk via start command:', err);
            });
            return { success: true, method: 'cmd' };
        }
    } catch (err) {
        console.error('Error launching AnyDesk:', err);
        return { success: false, error: err.message };
    }
});

// =========================================================================
// 🖨️ نظام الطباعة الصامتة المباشرة للإيصالات والفواتير (Direct Silent Printing)
// =========================================================================
ipcMain.handle('get-system-printers', async (event) => {
    try {
        const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
        if (!win || win.isDestroyed()) return [];
        const printers = await win.webContents.getPrintersAsync();
        return printers || [];
    } catch (err) {
        console.warn('[Printers] get-system-printers error:', err.message);
        return [];
    }
});

let _activePrintWin = null;
let _activePrintDestroyTimer = null;

function logPrintOperation(logData) {
    try {
        const logsDir = path.join(app.getPath('userData'), 'logs');
        if (!fs.existsSync(logsDir)) {
            fs.mkdirSync(logsDir, { recursive: true });
        }
        const logFile = path.join(logsDir, 'print.log');
        const timestamp = new Date().toISOString();
        const line = `[${timestamp}] printer="${logData.printer || 'NONE'}" reason="${logData.reason || 'NONE'}" totalMs=${logData.totalMs || 0} renderMs=${logData.renderMs || 0} printMs=${logData.printMs || 0} usedFallback=${logData.usedFallback ? 'YES' : 'NO'} failureReason="${logData.failureReason || 'NONE'}" success=${logData.success ? 'TRUE' : 'FALSE'}\n`;
        fs.appendFile(logFile, line, 'utf8', () => { });
    } catch (_) {
        // أي خطأ يتم بلعه تماماً لعدم حجب الطباعة
    }
}

// 🖨️ نافذة طباعة خفية واحدة مُعاد استخدامها + طابور طباعة متسلسل لمنع قفزات الرامات وتداخل الفواتير
let hiddenPrintWin = null;
let printQueueChain = Promise.resolve();

function getOrCreateHiddenPrintWindow(winWidthPx) {
    if (hiddenPrintWin && !hiddenPrintWin.isDestroyed()) {
        try {
            hiddenPrintWin.setContentSize(winWidthPx || 302, 1200);
        } catch (_) { }
        return hiddenPrintWin;
    }
    hiddenPrintWin = new BrowserWindow({
        width: winWidthPx || 302,
        height: 1200,
        show: false,
        paintWhenInitiallyHidden: true,
        backgroundColor: '#ffffff',
        focusable: false,
        skipTaskbar: true,
        frame: false,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            webSecurity: false,
            backgroundThrottling: false
        }
    });
    hiddenPrintWin.on('closed', () => { hiddenPrintWin = null; });
    hiddenPrintWin.webContents.on('render-process-gone', () => {
        try { if (hiddenPrintWin && !hiddenPrintWin.isDestroyed()) hiddenPrintWin.destroy(); } catch (_) { }
        hiddenPrintWin = null;
    });
    return hiddenPrintWin;
}

app.on('before-quit', () => {
    if (hiddenPrintWin && !hiddenPrintWin.isDestroyed()) {
        try { hiddenPrintWin.destroy(); } catch (_) { }
    }
    hiddenPrintWin = null;
});

ipcMain.handle('print-receipt-silent', async (event, payload) => {
    const runJob = () => new Promise(async (resolve) => {
        const startTime = Date.now();
        let renderEndTime = 0;
        let printWin = null;
        let resolved = false;
        let tempReceiptFile = null;

        const cleanup = (res, delayReset = false) => {
            if (!resolved) {
                resolved = true;
                clearTimeout(timeoutTimer);
                try {
                    if (printWin && !printWin.isDestroyed()) {
                        printWin.webContents.removeAllListeners('did-finish-load');
                        printWin.webContents.removeAllListeners('did-fail-load');
                    }
                } catch (_) { }

                const resetWindowAndTemp = () => {
                    try {
                        if (printWin && !printWin.isDestroyed()) {
                            printWin.loadURL('about:blank').catch(() => { });
                        }
                    } catch (_) { }
                    if (tempReceiptFile) {
                        try { if (fs.existsSync(tempReceiptFile)) fs.unlinkSync(tempReceiptFile); } catch (_) { }
                    }
                };

                if (delayReset) {
                    setTimeout(() => {
                        resetWindowAndTemp();
                        resolve(res);
                    }, 350);
                } else {
                    resetWindowAndTemp();
                    resolve(res);
                }
            }
        };

        const timeoutTimer = setTimeout(() => {
            logPrintOperation({
                printer: 'TIMEOUT',
                reason: 'TIMEOUT',
                totalMs: Date.now() - startTime,
                renderMs: renderEndTime ? (renderEndTime - startTime) : 0,
                printMs: 0,
                usedFallback: false,
                failureReason: 'Print operation timed out (20000ms)',
                success: false
            });
            cleanup({ success: false, error: 'Print operation timed out' }, false);
        }, 20000);

        try {
            const { html, printerName, pageWidth, excludedBarcodePrinter } = payload || {};
            if (!html || typeof html !== 'string' || !html.trim()) {
                logPrintOperation({
                    printer: 'NONE',
                    reason: 'NO_HTML',
                    totalMs: Date.now() - startTime,
                    renderMs: 0,
                    printMs: 0,
                    usedFallback: false,
                    failureReason: 'No invoice HTML provided',
                    success: false
                });
                return cleanup({ success: false, error: 'No invoice HTML provided' }, false);
            }

            const os = require('os');
            tempReceiptFile = path.join(os.tmpdir(), `bayan_receipt_${Date.now()}_${Math.floor(Math.random() * 1000)}.html`);
            await fs.promises.writeFile(tempReceiptFile, html, 'utf8');

            const winWidthPx = pageWidth === '57mm' ? 216
                : (pageWidth === 'A4' || pageWidth === '210mm') ? 794
                    : (pageWidth === 'A5' || pageWidth === '148mm') ? 559
                        : 302;

            printWin = getOrCreateHiddenPrintWindow(winWidthPx);
            printWin.webContents.removeAllListeners('did-fail-load');
            printWin.webContents.removeAllListeners('did-finish-load');

            printWin.webContents.on('did-fail-load', (_e, code, desc) => {
                logPrintOperation({
                    printer: 'NONE',
                    reason: 'LOAD_FAIL',
                    totalMs: Date.now() - startTime,
                    renderMs: 0,
                    printMs: 0,
                    usedFallback: false,
                    failureReason: desc || 'Failed to load receipt HTML',
                    success: false
                });
                cleanup({ success: false, error: desc || 'Failed to load receipt HTML' }, false);
            });

            printWin.webContents.on('did-finish-load', async () => {
                let targetDevice = '';
                let selectedReason = '';
                try {
                    const renderStatus = await printWin.webContents.executeJavaScript(`
                        new Promise(resolve => {
                            requestAnimationFrame(() => {
                                requestAnimationFrame(() => {
                                    setTimeout(() => {
                                        const el = document.getElementById('thermalReceipt') || document.body;
                                        const rectH = el ? Math.ceil(el.getBoundingClientRect().height) : 0;
                                        const scrollH = Math.max(rectH, document.body.scrollHeight || 0, document.documentElement.scrollHeight || 0);
                                        resolve({
                                            scrollHeight: scrollH,
                                            textLen: (document.body.innerText || '').trim().length
                                        });
                                    }, 180);
                                });
                            });
                        })
                    `).catch(() => ({ scrollHeight: 0, textLen: 0 }));

                    if (!renderStatus || renderStatus.textLen === 0) {
                        console.warn('[Print Silent] Refusing to print empty document content');
                        logPrintOperation({
                            printer: 'NONE',
                            reason: 'EMPTY_CONTENT',
                            totalMs: Date.now() - startTime,
                            renderMs: 0,
                            printMs: 0,
                            usedFallback: false,
                            failureReason: 'Invoice content is blank',
                            success: false
                        });
                        return cleanup({ success: false, error: 'Invoice content is blank' }, false);
                    }

                    renderEndTime = Date.now();
                    const renderMs = renderEndTime - startTime;

                    // 🛡️ فصل صارم بين طابعات الفواتير الحرارية (80mm/58mm) وطابعات الباركود والملصقات والطابعات الوهمية
                    const thermalRegex = /XP-?80|80C|XP-?58|XP-?Q\d+|XP-?C\d+|XP-?N\d+|XP-?A\d+|XP-?S\d+|XP-?V\d+|RP-?80|RP-?58|TM-?T\d+|Bixolon\s*SRP|SRP-?\d+|Thermal|Receipt|POS-?80|POS-?58|Cashier|Epson.*TM/i;
                    const barcodeRegex = /XP-?2\d{2}|XP-?3\d{2}|XP-?4\d{2}|XP-?D\d+|XP-?DT\d+|XP-?TT\d+|XP-?H\d+|XP-?T\d+|350B|360B|365B|370B|235B|236B|420B|460B|470B|490B|Barcode|Label|Sticker|Zebra|ZD\d+|GK\d+|GX\d+|LP\s?28\d+|TLP|TSC|TTP-|TE\d+|DA\d+|Gprinter|GP-?[123]\d+|4BARCODE|4B-\d+|Godex|Argox|Bixolon\s*SLP|SLP-|RP4\d{2}|HPRT\s*N\d+|Niimbot|Dymo|Brother\s*QL/i;
                    const virtualRegex = /PDF|OneNote|XPS|Fax|AnyDesk|TeamViewer|Snagit|Send To/i;
                    const excludedBcLower = (excludedBarcodePrinter && String(excludedBarcodePrinter).trim().toLowerCase()) || '';

                    const getPrinterSig = (p) => [
                        p && p.name,
                        p && p.displayName,
                        p && p.description,
                        p && p.options && p.options['printer-make-and-model']
                    ].filter(Boolean).join(' ');

                    const isBlockedPrinter = (p) => {
                        if (!p || !p.name) return true;
                        const sig = getPrinterSig(p);
                        if (virtualRegex.test(sig)) return true;
                        if (barcodeRegex.test(sig)) return true;
                        if (excludedBcLower && p.name.toLowerCase() === excludedBcLower) return true;
                        return false;
                    };

                    let skippedBarcodePrinter = false;

                    try {
                        const printers = await printWin.webContents.getPrintersAsync();
                        const pNameInput = (printerName && String(printerName).trim()) || '';

                        if (pNameInput && printers.some(p => p.name.toLowerCase() === pNameInput.toLowerCase())) {
                            const found = printers.find(p => p.name.toLowerCase() === pNameInput.toLowerCase());
                            targetDevice = found ? found.name : pNameInput;
                            selectedReason = 'settings';
                        } else {
                            // رصد وجود طابعة باركود لتقديم رسالة توضيحية دقيقة عند رفض الطباعة عليها
                            skippedBarcodePrinter = printers.some(p => {
                                if (!p || !p.name) return false;
                                const sig = getPrinterSig(p);
                                return barcodeRegex.test(sig) || (excludedBcLower && p.name.toLowerCase() === excludedBcLower);
                            });

                            const thermalMatch = printers.find(p => !isBlockedPrinter(p) && thermalRegex.test(getPrinterSig(p)));
                            if (thermalMatch) {
                                targetDevice = thermalMatch.name;
                                selectedReason = 'thermal_regex';
                            } else {
                                const defaultMatch = printers.find(p => p.isDefault && !isBlockedPrinter(p));
                                if (defaultMatch) {
                                    targetDevice = defaultMatch.name;
                                    selectedReason = 'default_not_virtual';
                                }
                            }
                        }
                    } catch (pe) {
                        console.warn('[Print Silent] getPrintersAsync error:', pe.message);
                    }

                    if (!targetDevice) {
                        const failCode = skippedBarcodePrinter ? 'BARCODE_PRINTER_BLOCKED' : 'NO_PRINTER';
                        logPrintOperation({
                            printer: 'NONE',
                            reason: failCode,
                            totalMs: Date.now() - startTime,
                            renderMs: renderMs,
                            printMs: 0,
                            usedFallback: false,
                            failureReason: failCode,
                            success: false
                        });
                        return cleanup({ success: false, error: failCode }, false);
                    }

                    const isA4 = (pageWidth === 'A4' || pageWidth === '210mm');
                    const isA5 = (pageWidth === 'A5' || pageWidth === '148mm');
                    const is57 = (pageWidth === '57mm');

                    const widthMicrons = isA4 ? 210000 : (isA5 ? 148000 : (is57 ? 57000 : 80000));
                    const heightMicrons = isA4 ? 297000
                        : (isA5 ? 210000
                            : Math.max(80000, Math.ceil((renderStatus.scrollHeight || 400) * 264.5833) + 25000));

                    const primaryPrintOptions = {
                        silent: true,
                        printBackground: true,
                        deviceName: targetDevice,
                        margins: { marginType: 'none' },
                        preferCSSPageSize: false,
                        pageSize: {
                            width: widthMicrons,
                            height: heightMicrons
                        }
                    };

                    console.log(`[Print Silent] 🖨️ Printing silently to: "${targetDevice}" (${widthMicrons}x${heightMicrons} microns, Reason: ${selectedReason})`);

                    const printStartTime = Date.now();

                    printWin.webContents.print(primaryPrintOptions, (success, failureReason) => {
                        if (!success) {
                            console.warn(`[Print Silent] Primary print failed (${failureReason}), attempting single fallback attempt...`);

                            const fallbackOptions = {
                                silent: true,
                                printBackground: true,
                                deviceName: targetDevice,
                                margins: { marginType: 'none' }
                            };

                            printWin.webContents.print(fallbackOptions, (fbSuccess, fbReason) => {
                                const fbEndTime = Date.now();
                                const printMs = fbEndTime - printStartTime;
                                const totalMs = fbEndTime - startTime;

                                if (!fbSuccess) {
                                    console.warn('[Print Silent] Fallback print also failed:', fbReason);
                                    logPrintOperation({
                                        printer: targetDevice,
                                        reason: selectedReason,
                                        totalMs: totalMs,
                                        renderMs: renderMs,
                                        printMs: printMs,
                                        usedFallback: true,
                                        failureReason: fbReason || failureReason || 'Fallback failed',
                                        success: false
                                    });
                                    cleanup({ success: false, error: fbReason || failureReason }, false);
                                } else {
                                    console.log('[Print Silent] Print job sent successfully via Fallback ✅');
                                    logPrintOperation({
                                        printer: targetDevice,
                                        reason: selectedReason,
                                        totalMs: totalMs,
                                        renderMs: renderMs,
                                        printMs: printMs,
                                        usedFallback: true,
                                        failureReason: failureReason || 'NONE',
                                        success: true
                                    });
                                    cleanup({ success: true, deviceName: targetDevice }, true);
                                }
                            });
                        } else {
                            const printEndTime = Date.now();
                            const printMs = printEndTime - printStartTime;
                            const totalMs = printEndTime - startTime;

                            console.log('[Print Silent] Print job sent successfully ✅');
                            logPrintOperation({
                                printer: targetDevice,
                                reason: selectedReason,
                                totalMs: totalMs,
                                renderMs: renderMs,
                                printMs: printMs,
                                usedFallback: false,
                                failureReason: 'NONE',
                                success: true
                            });
                            cleanup({ success: true, deviceName: targetDevice }, true);
                        }
                    });
                } catch (printErr) {
                    logPrintOperation({
                        printer: targetDevice || 'NONE',
                        reason: selectedReason || 'NONE',
                        totalMs: Date.now() - startTime,
                        renderMs: renderEndTime ? (renderEndTime - startTime) : 0,
                        printMs: 0,
                        usedFallback: false,
                        failureReason: printErr.message,
                        success: false
                    });
                    cleanup({ success: false, error: printErr.message }, false);
                }
            });

            printWin.loadFile(tempReceiptFile);

        } catch (err) {
            console.error('[Print Silent] Handler error:', err);
            logPrintOperation({
                printer: 'NONE',
                reason: 'HANDLER_ERROR',
                totalMs: Date.now() - startTime,
                renderMs: 0,
                printMs: 0,
                usedFallback: false,
                failureReason: err.message,
                success: false
            });
            cleanup({ success: false, error: err.message }, false);
        }
    });

    printQueueChain = printQueueChain.then(runJob, runJob);
    return printQueueChain;
});

// =========================================================================
// 🔒 نظام التراخيص المحصن والأمان المشفر (Secure Licensing & Signature Core)
// =========================================================================

// دالة التحقق الرياضي الصارم من كود التفعيل ومطابقته لمعرف الجهاز
function verifyActivationCodeIntegrity(code, machineId) {
    if (!code || !machineId) return false;
    const sCode = String(code).trim().toUpperCase();
    const sMachineId = String(machineId).trim().toUpperCase();

    // 1. التنسيق الزمني الأحدث: BYN-DDMMYY-PLAN-HASH8
    const parts = sCode.split('-');
    if (parts.length === 4 && parts[0] === 'BYN') {
        const dateStr = parts[1];
        const planChar = parts[2];
        const providedHash = parts[3];
        const payload = dateStr + planChar;
        const expectedHashFull = crypto.createHmac('sha256', LICENSE_SECRET).update(sMachineId + payload).digest('hex').substring(0, 8).toUpperCase();
        return providedHash === expectedHashFull;
    }

    // 2. التنسيق السابق: BYN-XXXX-XXXX-XXXX-XXXX
    const legacyPlans = ['MONTHLY', 'ANNUAL', 'LIFETIME', 'p1', 'p2', 'p3', 'p4', 'trial', 'monthly', 'annual', 'lifetime', 'standard', 'pro', 'enterprise'];
    for (const p of legacyPlans) {
        const hash16 = crypto.createHmac('sha256', LICENSE_SECRET).update(sMachineId + p).digest('hex').substring(0, 16).toUpperCase();
        const expectedCode1 = `BYN-${hash16.substring(0, 4)}-${hash16.substring(4, 8)}-${hash16.substring(8, 12)}-${hash16.substring(12, 16)}`;
        if (sCode === expectedCode1 || sCode === hash16 || sCode === `BYN-${hash16}`) {
            return true;
        }
    }

    return false;
}

// دالة داخلية موحدة لتوليد التوقيع بعد التحقق الصارم
function internalVerifyAndSign({ plan, expiry, machineId, code, isInternalAuth }) {
    const cleanPlan = String(plan || '').trim();
    const cleanHwid = String(machineId || '').trim().toUpperCase();
    const cleanCode = String(code || '').trim().toUpperCase();

    // 1. السماح بالباقة التجريبية المجانية الافتراضية
    const isFreeTrial = cleanPlan === 'باقة نسخة المجانية' || cleanPlan.includes('مجانية');

    // 2. التحقق من كود التفعيل الحقيقي للجهاز
    const isCodeValid = verifyActivationCodeIntegrity(cleanCode, cleanHwid);

    // 3. التحقق من التفويض الداخلي المعتمد (تفعيل سحابي إداري أو استعادة باك أب مصرح)
    const isAuthorizedInternal = Boolean(isInternalAuth && (cleanCode === 'REMOTELY_ACTIVATED_CLOUD' || cleanCode === 'BACKUP_RESTORE_AUTHORIZED'));

    if (!isFreeTrial && !isCodeValid && !isAuthorizedInternal) {
        console.warn(`🛑 [License Shield] تم حظر محاولة توليد ترخيص غير مصرح بها! كود: "${cleanCode}" | خطة: "${cleanPlan}" | جهاز: "${cleanHwid}"`);
        return { success: false, signature: '', error: 'UNAUTHORIZED_OR_INVALID_CODE' };
    }

    const dataString = cleanPlan + '_' + (expiry || '') + '_' + cleanHwid;
    const signature = crypto.createHmac('sha256', LICENSE_SECRET).update(dataString).digest('hex').substring(0, 16).toUpperCase();
    return { success: true, signature };
}

// معالج التحقق والتوقيع الآمن الصارم المشترط لكود تفعيل حقيقي
ipcMain.handle('verify-and-sign-license', (event, payload) => {
    try {
        return internalVerifyAndSign(payload || {});
    } catch (err) {
        console.error('Failed to verify and sign license in Main Process:', err);
        return { success: false, signature: '', error: err.message };
    }
});

// تأمين معالج generate-license-signature القديم لمنع التوليد الأعمى من الكونسول
ipcMain.handle('generate-license-signature', (event, plan, expiry, machineId, code) => {
    try {
        // حظر التمرير الحر لـ isInternalAuth من الكونسول لقطع ثغرة توليد التراخيص الوهمية
        const res = internalVerifyAndSign({ plan, expiry, machineId, code, isInternalAuth: false });
        return res.signature || '';
    } catch (err) {
        console.error('Failed to generate signature in Main Process:', err);
        return '';
    }
});

// معالج التحقق من التوقيع في Main Process المعزول عن كونسول الواجهة
ipcMain.handle('verify-license-signature', (event, plan, expiry, machineId, userSig) => {
    try {
        if (!userSig || !plan || !machineId) return false;
        const dataString = String(plan).trim() + '_' + (expiry || '') + '_' + String(machineId).trim().toUpperCase();
        const expectedSig = crypto.createHmac('sha256', LICENSE_SECRET).update(dataString).digest('hex').substring(0, 16).toUpperCase();
        return userSig === expectedSig;
    } catch (err) {
        console.error('Failed to verify signature in Main Process:', err);
        return false;
    }
});

ipcMain.handle('hash-activation-payload', (event, payload) => {
    try {
        return crypto.createHmac('sha256', LICENSE_SECRET).update(payload).digest('hex').substring(0, 16).toUpperCase();
    } catch (err) {
        console.error('Failed to hash activation payload:', err);
        return '';
    }
});

// =========================================================================
// 📁 1. نظام إدارة مجلد والنسخ الاحتياطية (Smart Backup System)
// (تم ضبط userDataPath في أعلى الملف قبل requestSingleInstanceLock)
// =========================================================================

// 🔒 استرجاع وتوليد كود الجهاز المشفر الثابت من عتاد الويندوز الفعلي (Hardware UUID / Machine GUID)
ipcMain.handle('get-hardware-uuid', () => {
    try {
        let rawGuid = '';
        if (process.platform === 'win32') {
            try {
                const { execSync } = require('child_process');
                const out = execSync('reg query "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid', {
                    encoding: 'utf8',
                    stdio: ['pipe', 'pipe', 'ignore'],
                    timeout: 2000
                });
                const match = out.match(/MachineGuid\s+REG_SZ\s+([a-fA-F0-9-]+)/i);
                if (match && match[1]) rawGuid = match[1].trim();
            } catch (e) { }
        }

        if (!rawGuid) {
            rawGuid = `${os.hostname()}_${os.platform()}_${os.arch()}_${os.cpus()[0]?.model || 'CPU'}`;
        }

        const hash = crypto.createHash('sha256').update(rawGuid).digest('hex').toUpperCase();
        const part1 = hash.substring(0, 4);
        const part2 = hash.substring(4, 8);
        const hwid = `BNC-${part1}-${part2}`;

        // 🛡️ حفظ البصمة في الملف للعرض المرجعي فقط وليس كمصدر للقراءة لمنع تزوير الترخيص بنسخ الملف
        const keyFile = path.join(userDataPath, 'device_hwid.key');
        try {
            fs.writeFileSync(keyFile, hwid, 'utf8');
        } catch (e) { }

        return hwid;
    } catch (err) {
        console.warn('[Main] get-hardware-uuid fallback:', err.message);
        return null;
    }
});

const backupDir = path.join(userDataPath, 'backups');
if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
}

// دالة الهجرة الآمنة لنقل الملفات من المجلدات القديمة إلى AppData/Roaming/Bayan POS/backups
function autoMigrateLegacyBackups() {
    try {
        const legacyDirs = [
            path.join(os.homedir(), 'Downloads'),
            path.join(os.homedir(), 'bayan_backups'),
            path.join(__dirname, 'bayan_backups'),
            path.join(process.cwd(), 'bayan_backups'),
            path.join(process.cwd(), 'backups')
        ];

        legacyDirs.forEach(dir => {
            if (fs.existsSync(dir) && dir !== backupDir) {
                const files = fs.readdirSync(dir);
                files.forEach(file => {
                    if ((file.startsWith('backup_pos_') || file.startsWith('backup_complete_')) && (file.endsWith('.json') || file.endsWith('.db') || file.endsWith('.bak') || file.endsWith('.bayan'))) {
                        const src = path.join(dir, file);
                        const dest = path.join(backupDir, file);
                        if (!fs.existsSync(dest)) {
                            fs.copyFileSync(src, dest);
                            console.log(`📦 Synced backup file: ${file} -> ${dest}`);
                        }
                        // حذف الملفات القديمة فقط إذا لم تكن في مجلد التنزيلات
                        if (dir !== path.join(os.homedir(), 'Downloads')) {
                            try { fs.unlinkSync(src); } catch (e) { }
                        }
                    }
                });
                try {
                    if (dir !== path.join(os.homedir(), 'Downloads')) {
                        const remaining = fs.readdirSync(dir);
                        if (remaining.length === 0) {
                            fs.rmdirSync(dir);
                            console.log(`🧹 Cleaned up legacy backup folder: ${dir}`);
                        }
                    }
                } catch (e) { }
            }
        });
    } catch (err) {
        console.warn("⚠️ Legacy backup migration warning:", err.message);
    }
}
// تشغيل فحص ونقل النسخ الاحتياطية القديمة بعد 10 ثوانٍ في الخلفية بهدوء لعدم تعطيل إقلاع البرنامج نهائياً
setTimeout(() => {
    try {
        autoMigrateLegacyBackups();
    } catch (e) {
        console.warn("Background backup migration:", e);
    }
}, 10000);

// الحصول على المسار الحقيقي لمجلد النسخ الاحتياطية
ipcMain.handle('get-backup-dir', () => {
    if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir, { recursive: true });
    }
    return backupDir;
});

// حفظ نسخة احتياطية مباشرة في مجلد النظام عبر IPC (غير متزامن Asynchronous لمنع أي تجميد للواجهة)
ipcMain.handle('save-backup-data', async (_e, payload) => {
    try {
        if (!fs.existsSync(backupDir)) {
            fs.mkdirSync(backupDir, { recursive: true });
        }
        const pad = (n) => String(n).padStart(2, '0');
        const d = new Date();
        const timestamp = `${d.getFullYear()}_${pad(d.getMonth() + 1)}_${pad(d.getDate())}__${pad(d.getHours())}_${pad(d.getMinutes())}_${pad(d.getSeconds())}`;
        const prefix = payload?.isManual ? 'backup_pos_manual_' : 'backup_pos_auto_';
        const fileName = `${prefix}${timestamp}.json`;
        const filePath = path.join(backupDir, fileName);
        await fs.promises.writeFile(filePath, payload?.dataStr || '{}', 'utf8');

        // إذا كان النسخ يدوياً، نقوم بحفظ نسخة إضافية فورية على سطح المكتب Desktop ليجدها العميل أمامه مباشرة
        if (payload?.isManual) {
            try {
                const desktopDir = app.getPath('desktop');
                const desktopFilePath = path.join(desktopDir, fileName);
                await fs.promises.writeFile(desktopFilePath, payload?.dataStr || '{}', 'utf8');
                console.log("Manual backup also saved to Desktop:", desktopFilePath);
            } catch (deskErr) {
                console.warn("Could not save copy to desktop:", deskErr);
            }
        }

        // 🌟 حفظ نسخة ثنائية مباشرة وفورية من ملف SQLite الأصلي bayan_pos.db (0ms وبدون استهلاك ذاكرة)
        try {
            const os = require('os');
            const sqliteOriginalPath = getBayanDbPath();
            if (fs.existsSync(sqliteOriginalPath)) {
                const dbBackupName = `${prefix}${timestamp}.db`;
                const dbBackupPath = path.join(backupDir, dbBackupName);
                await fs.promises.copyFile(sqliteOriginalPath, dbBackupPath);
                console.log("Direct SQLite binary backup saved:", dbBackupPath);
            }
        } catch (dbCopyErr) {
            console.warn("SQLite direct copy notice:", dbCopyErr.message);
        }

        return { success: true, filePath, fileName, backupDir };
    } catch (err) {
        console.error("save-backup-data IPC error:", err);
        return { success: false, error: err.message };
    }
});

function getProductImagesDir() {
    return path.join(getBayanDbDir(), 'product_images');
}

function writeChunkWithDrain(stream, chunk) {
    return new Promise((resolve, reject) => {
        if (stream.destroyed) return reject(new Error('Stream destroyed while writing backup'));
        const onErr = (err) => {
            stream.removeListener('drain', onDrain);
            reject(err);
        };
        const onDrain = () => {
            stream.removeListener('error', onErr);
            resolve();
        };
        stream.once('error', onErr);
        if (stream.write(chunk)) {
            stream.removeListener('error', onErr);
            resolve();
        } else {
            stream.once('drain', onDrain);
        }
    });
}

async function streamFilePayload(filePath, outStream) {
    const fd = await fs.promises.open(filePath, 'r');
    const buf = Buffer.allocUnsafe(65536);
    try {
        while (true) {
            const { bytesRead } = await fd.read(buf, 0, buf.length, null);
            if (bytesRead <= 0) break;
            const slice = bytesRead === buf.length ? Buffer.from(buf) : Buffer.from(buf.subarray(0, bytesRead));
            await writeChunkWithDrain(outStream, slice);
        }
    } finally {
        await fd.close();
    }
}

async function writeBundleEntry(outStream, kind, entryName, filePath) {
    const stat = await fs.promises.stat(filePath);
    const nameBuf = Buffer.from(String(entryName), 'utf8');
    const hdr = Buffer.alloc(1 + 2 + nameBuf.length + 8);
    hdr.writeUInt8(kind, 0);
    hdr.writeUInt16BE(nameBuf.length, 1);
    nameBuf.copy(hdr, 3);
    hdr.writeBigUInt64BE(BigInt(stat.size), 3 + nameBuf.length);
    await writeChunkWithDrain(outStream, hdr);
    await streamFilePayload(filePath, outStream);
}

async function createBayanBundleBak(dbSrcPath, imagesDir, destPath) {
    const imgEntries = [];
    if (imagesDir && fs.existsSync(imagesDir)) {
        const names = await fs.promises.readdir(imagesDir);
        for (const name of names) {
            const fullPath = path.join(imagesDir, name);
            try {
                const st = await fs.promises.stat(fullPath);
                if (st.isFile() && st.size > 0) imgEntries.push({ name, fullPath });
            } catch (_) { }
        }
    }

    const writeStream = fs.createWriteStream(destPath);
    const gzip = zlib.createGzip({ level: 6 });
    const pipeFinished = new Promise((resolve, reject) => {
        writeStream.on('finish', resolve);
        writeStream.on('error', reject);
        gzip.on('error', reject);
    });
    gzip.pipe(writeStream);

    await writeChunkWithDrain(gzip, Buffer.from('BAYANPKG1', 'ascii'));
    await writeBundleEntry(gzip, 1, 'bayan_pos.db', dbSrcPath);
    for (const img of imgEntries) {
        await writeBundleEntry(gzip, 2, img.name, img.fullPath);
    }
    await writeChunkWithDrain(gzip, Buffer.from([0]));
    gzip.end();
    await pipeFinished;
    return imgEntries.length;
}

async function readExactBytes(fd, length, position) {
    const buf = Buffer.alloc(length);
    let offset = 0;
    while (offset < length) {
        const { bytesRead } = await fd.read(buf, offset, length - offset, position + offset);
        if (bytesRead <= 0) throw new Error('نهاية غير متوقعة لملف النسخة الاحتياطية');
        offset += bytesRead;
    }
    return buf;
}

async function extractBayanBundleBak(rawBundlePath, destDbTempPath, stageImgDir) {
    const fd = await fs.promises.open(rawBundlePath, 'r');
    let offset = 9; // بعد ترويسة BAYANPKG1
    let hasDb = false;
    let restoredImages = 0;
    const copyBuf = Buffer.allocUnsafe(65536);

    try {
        const stat = await fd.stat();
        while (offset < stat.size) {
            const kindBuf = await readExactBytes(fd, 1, offset);
            offset += 1;
            const kind = kindBuf.readUInt8(0);
            if (kind === 0) break;

            const nameLenBuf = await readExactBytes(fd, 2, offset);
            offset += 2;
            const nameLen = nameLenBuf.readUInt16BE(0);
            const nameBuf = nameLen > 0 ? await readExactBytes(fd, nameLen, offset) : Buffer.alloc(0);
            offset += nameLen;

            const sizeBuf = await readExactBytes(fd, 8, offset);
            offset += 8;
            const dataLen = Number(sizeBuf.readBigUInt64BE(0));
            if (!Number.isFinite(dataLen) || dataLen < 0 || offset + dataLen > stat.size) {
                throw new Error('بيانات النسخة الاحتياطية تالفة أو غير مكتملة');
            }

            let targetPath = null;
            if (kind === 1) {
                targetPath = destDbTempPath;
                hasDb = true;
            } else if (kind === 2) {
                const safeName = path.basename(nameBuf.toString('utf8'));
                if (safeName && safeName !== '.' && safeName !== '..' && !safeName.includes('/') && !safeName.includes('\\')) {
                    if (!fs.existsSync(stageImgDir)) await fs.promises.mkdir(stageImgDir, { recursive: true });
                    targetPath = path.join(stageImgDir, safeName);
                    restoredImages++;
                }
            } else {
                throw new Error(`نوع عنصر غير معروف داخل النسخة: ${kind}`);
            }

            if (targetPath) {
                const outFd = await fs.promises.open(targetPath, 'w');
                try {
                    let rem = dataLen;
                    while (rem > 0) {
                        const chunkLen = Math.min(copyBuf.length, rem);
                        const { bytesRead } = await fd.read(copyBuf, 0, chunkLen, offset);
                        if (bytesRead <= 0) throw new Error('فشل قراءة محتوى النسخة الاحتياطية');
                        await outFd.write(copyBuf, 0, bytesRead);
                        offset += bytesRead;
                        rem -= bytesRead;
                    }
                } finally {
                    await outFd.close();
                }
            } else {
                offset += dataLen;
            }
        }
    } finally {
        await fd.close();
    }

    if (!hasDb) throw new Error('النسخة الاحتياطية لا تحتوي على قاعدة بيانات SQLite');
    return { restoredImages };
}

// ⚡ نسخ احتياطي فوري ومباشر لملف قاعدة البيانات SQLite + مجلد صور الأصناف (.bayan_pos/product_images) مع الضغط الفائق (zlib level: 6)
ipcMain.handle('save-sqlite-direct-backup', async (_e, payload) => {
    let tempCleanPath = null;
    try {
        if (!fs.existsSync(backupDir)) {
            fs.mkdirSync(backupDir, { recursive: true });
        }
        const pad = (n) => String(n).padStart(2, '0');
        const d = new Date();
        const timestamp = `${d.getFullYear()}_${pad(d.getMonth() + 1)}_${pad(d.getDate())}__${pad(d.getHours())}_${pad(d.getMinutes())}_${pad(d.getSeconds())}`;
        const prefix = payload?.isManual ? 'backup_pos_manual_' : 'backup_pos_auto_';
        const fileName = `${prefix}${timestamp}.bak`;
        const defaultFilePath = path.join(backupDir, fileName);

        const sqliteOriginalPath = getBayanDbPath();
        const sqliteBakPath = getBayanDbPath() + '.bak';

        // 🧹 1. تطبيق تقنية التفريغ النظيف VACUUM INTO لتقليص الحجم والتخلص من الـ Freelist والـ WAL فوراً
        let srcToCompress = null;
        if (payload?.cleanDbPath && fs.existsSync(payload.cleanDbPath)) {
            srcToCompress = payload.cleanDbPath;
            tempCleanPath = payload.cleanDbPath;
        } else {
            try {
                if (fs.existsSync(sqliteOriginalPath)) {
                    tempCleanPath = path.join(os.tmpdir(), `bayan_clean_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.db`);
                    if (fs.existsSync(tempCleanPath)) try { fs.unlinkSync(tempCleanPath); } catch (_) { }
                    if (betterSqlite3) {
                        const dbInstance = new betterSqlite3(sqliteOriginalPath);
                        dbInstance.exec(`VACUUM INTO '${tempCleanPath.replace(/\\/g, '/')}';`);
                        dbInstance.close();
                        if (fs.existsSync(tempCleanPath) && fs.statSync(tempCleanPath).size > 0) {
                            srcToCompress = tempCleanPath;
                            console.log(`🧹 [VACUUM INTO] تم التفريغ النظيف لقاعدة البيانات بنجاح: ${(fs.statSync(tempCleanPath).size / (1024 * 1024)).toFixed(2)} MB`);
                        }
                    }
                }
            } catch (vacErr) {
                console.warn("[save-sqlite-direct-backup] VACUUM INTO in main process fallback:", vacErr.message);
                if (tempCleanPath && fs.existsSync(tempCleanPath)) try { fs.unlinkSync(tempCleanPath); } catch (_) { }
                tempCleanPath = null;
            }
        }

        if (!srcToCompress || !fs.existsSync(srcToCompress)) {
            if (fs.existsSync(sqliteOriginalPath)) srcToCompress = sqliteOriginalPath;
            else if (fs.existsSync(sqliteBakPath)) srcToCompress = sqliteBakPath;
        }

        if (!srcToCompress || !fs.existsSync(srcToCompress)) {
            return { success: false, error: 'SQLite database file not found or inaccessible' };
        }

        // ⚡ 2. حزم قاعدة البيانات + مجلد صور الأصناف (.bayan_pos/product_images) في ملف .bak واحد مضغوط بـ gzip
        const bundledImagesCount = await createBayanBundleBak(srcToCompress, getProductImagesDir(), defaultFilePath);

        if (tempCleanPath && fs.existsSync(tempCleanPath)) {
            try { fs.unlinkSync(tempCleanPath); } catch (_) { }
        }

        let userChosenPath = payload?.targetPath || null;
        let finalPath = defaultFilePath;

        if (userChosenPath) {
            try {
                await fs.promises.copyFile(defaultFilePath, userChosenPath);
                finalPath = userChosenPath;
            } catch (cErr) {
                console.warn("[save-sqlite-direct-backup] Copy to user target path warning:", cErr.message);
            }
        } else if (payload?.isManual) {
            try {
                let desktopDir = '';
                try { desktopDir = app.getPath('desktop'); } catch (e) { }
                if (!desktopDir || !fs.existsSync(desktopDir)) {
                    desktopDir = path.join(os.homedir(), 'Desktop');
                }
                if (fs.existsSync(desktopDir)) {
                    const desktopFilePath = path.join(desktopDir, fileName);
                    await fs.promises.copyFile(defaultFilePath, desktopFilePath);
                    finalPath = desktopFilePath;
                }
            } catch (dErr) {
                console.warn("[save-sqlite-direct-backup] Desktop copy notice:", dErr.message);
            }
        }

        if (payload?.isManual && finalPath && fs.existsSync(finalPath)) {
            try {
                shell.showItemInFolder(finalPath);
            } catch (revealErr) {
                console.warn("[save-sqlite-direct-backup] Explorer reveal notice:", revealErr.message);
            }
        }

        const finalStats = fs.statSync(finalPath);
        return {
            success: true,
            filePath: finalPath,
            fileName: path.basename(finalPath),
            backupDir,
            bundledImagesCount,
            fileSizeBytes: finalStats.size,
            fileSizeFormatted: (finalStats.size / (1024 * 1024)).toFixed(2) + ' MB'
        };
    } catch (err) {
        console.error("save-sqlite-direct-backup error:", err);
        if (tempCleanPath && fs.existsSync(tempCleanPath)) {
            try { fs.unlinkSync(tempCleanPath); } catch (_) { }
        }
        return { success: false, error: err.message };
    }
});

// ⚡ استرجاع فوري ومباشر لملف قاعدة البيانات SQLite (.db / .bak / .sqlite) + صور الأصناف المدمجة مع فك الضغط التلقائي الشفاف
ipcMain.handle('restore-sqlite-direct-backup', async (_e, src) => {
    try {
        const sqliteOriginalPath = getBayanDbPath();
        const dir = path.dirname(sqliteOriginalPath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }

        let hasData = false;
        let isBuffer = false;
        let buf = null;
        let srcFilePath = null;

        if (typeof src === 'string') {
            srcFilePath = src;
            hasData = fs.existsSync(srcFilePath);
        } else if (src && src.buffer) {
            buf = Buffer.from(src.buffer);
            hasData = buf.length > 0;
            isBuffer = true;
        } else if (src && src.srcFilePath) {
            srcFilePath = src.srcFilePath;
            hasData = fs.existsSync(srcFilePath);
        }

        if (!hasData) {
            return { success: false, error: 'ملف النسخة الاحتياطية غير موجود على القرص أو تعذر قراءته' };
        }

        const walPath = sqliteOriginalPath + '-wal';
        const shmPath = sqliteOriginalPath + '-shm';
        const safeUnlink = async (filePath) => {
            for (let i = 0; i < 3; i++) {
                try {
                    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
                    return;
                } catch (e) {
                    await new Promise(r => setTimeout(r, 100));
                }
            }
        };
        // نسخة أمان كاملة (القاعدة + WAL + SHM) قبل أي حذف؛ فشلها يوقف الاستعادة
        if (fs.existsSync(sqliteOriginalPath)) {
            await fs.promises.copyFile(sqliteOriginalPath, sqliteOriginalPath + '.before_restore.bak');
            if (fs.existsSync(walPath)) await fs.promises.copyFile(walPath, walPath + '.before_restore.bak');
            if (fs.existsSync(shmPath)) await fs.promises.copyFile(shmPath, shmPath + '.before_restore.bak');
        }

        const rawRestoreTempPath = sqliteOriginalPath + '.raw_tmp_' + Date.now();
        const sqliteTempRestorePath = sqliteOriginalPath + '.restore_tmp_' + Date.now();
        const stageImgDir = path.join(dir, 'product_images_stage_' + Date.now());
        let restoredImages = 0;

        try {
            if (isBuffer && buf) {
                const isGzip = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
                if (isGzip) {
                    const decompressed = await new Promise((resolve, reject) => {
                        zlib.gunzip(buf, (err, result) => {
                            if (err) reject(err);
                            else resolve(result);
                        });
                    });
                    await fs.promises.writeFile(rawRestoreTempPath, decompressed);
                } else {
                    await fs.promises.writeFile(rawRestoreTempPath, buf);
                }
            } else if (srcFilePath) {
                let isGzip = false;
                let fd = null;
                try {
                    fd = await fs.promises.open(srcFilePath, 'r');
                    const headerBuf = Buffer.alloc(2);
                    const { bytesRead } = await fd.read(headerBuf, 0, 2, 0);
                    if (bytesRead >= 2 && headerBuf[0] === 0x1f && headerBuf[1] === 0x8b) {
                        isGzip = true;
                    }
                } catch (headErr) {
                    console.warn("[restore-sqlite-direct-backup] Header check warning:", headErr.message);
                } finally {
                    if (fd) await fd.close();
                }

                if (isGzip) {
                    await new Promise((resolve, reject) => {
                        const readStream = fs.createReadStream(srcFilePath);
                        const writeStream = fs.createWriteStream(rawRestoreTempPath);
                        const gunzip = zlib.createGunzip();
                        readStream.on('error', reject);
                        gunzip.on('error', reject);
                        writeStream.on('error', reject);
                        writeStream.on('finish', resolve);
                        readStream.pipe(gunzip).pipe(writeStream);
                    });
                } else {
                    await fs.promises.copyFile(srcFilePath, rawRestoreTempPath);
                }
            }

            // التمييز التلقائي بين صيغة الحزمة BAYANPKG1 وصيغة SQLite المفردة القديمة
            let rawHeader = '';
            let rawFd = null;
            try {
                rawFd = await fs.promises.open(rawRestoreTempPath, 'r');
                const hBuf = Buffer.alloc(16);
                const { bytesRead } = await rawFd.read(hBuf, 0, 16, 0);
                rawHeader = hBuf.toString('utf8', 0, bytesRead);
            } finally {
                if (rawFd) await rawFd.close();
            }

            if (rawHeader.startsWith('BAYANPKG1')) {
                const pkgInfo = await extractBayanBundleBak(rawRestoreTempPath, sqliteTempRestorePath, stageImgDir);
                restoredImages = pkgInfo.restoredImages || 0;
                await safeUnlink(rawRestoreTempPath);
            } else {
                await fs.promises.rename(rawRestoreTempPath, sqliteTempRestorePath);
            }

            // 🛡️ التحقق الصارم من سلامة ترويسة SQLite format 3 قبل استبدال القاعدة الأصلية
            let checkFd = null;
            let validMagic = false;
            try {
                checkFd = await fs.promises.open(sqliteTempRestorePath, 'r');
                const magicBuf = Buffer.alloc(16);
                const { bytesRead } = await checkFd.read(magicBuf, 0, 16, 0);
                validMagic = bytesRead >= 16 && magicBuf.toString('utf8', 0, 15) === 'SQLite format 3';
            } finally {
                if (checkFd) await checkFd.close();
            }
            if (!validMagic) {
                throw new Error('الملف المختار ليس قاعدة بيانات SQLite سليمة (تم إلغاء الاستعادة وحماية بياناتك الحالية).');
            }

            // فحص سلامة فعلي ووجود الجداول الأساسية قبل حذف WAL أو استبدال القاعدة
            if (!betterSqlite3) {
                throw new Error('تعذر فحص سلامة ملف الاستعادة، تم إلغاء العملية حمايةً لبياناتك الحالية.');
            }
            const checkDb = new betterSqlite3(sqliteTempRestorePath, { readonly: true, fileMustExist: true });
            try {
                const integrity = checkDb.pragma('integrity_check', { simple: true });
                if (integrity !== 'ok') throw new Error('فحص سلامة قاعدة البيانات المستعادة فشل: ' + integrity);
                const tables = new Set(checkDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name));
                const coreTables = ['products', 'transactions', 'accounts', 'users', 'warehouses', 'settings'];
                const missing = coreTables.filter(t => !tables.has(t));
                if (missing.length > 0) throw new Error('ملف الاستعادة ناقص، جداول أساسية مفقودة: ' + missing.join(', '));
            } finally {
                checkDb.close();
            }

            await safeUnlink(walPath);
            await safeUnlink(shmPath);
            await fs.promises.rename(sqliteTempRestorePath, sqliteOriginalPath);

            // استعادة صور الأصناف المدمجة إلى .bayan_pos/product_images بأمان بعد نجاح التحقق من القاعدة
            if (fs.existsSync(stageImgDir)) {
                const liveImgDir = getProductImagesDir();
                if (!fs.existsSync(liveImgDir)) {
                    await fs.promises.mkdir(liveImgDir, { recursive: true });
                }
                const stagedFiles = await fs.promises.readdir(stageImgDir);
                for (const sf of stagedFiles) {
                    const srcImg = path.join(stageImgDir, sf);
                    const dstImg = path.join(liveImgDir, sf);
                    try {
                        await fs.promises.copyFile(srcImg, dstImg);
                    } catch (_) { }
                }
                await fs.promises.rm(stageImgDir, { recursive: true, force: true });
            }

            console.log(`⚡ [Direct SQLite Restore] تم استعادة قاعدة البيانات ذرّياً بنجاح! (صور الأصناف المستعادة: ${restoredImages})`);
        } catch (restoreStepErr) {
            await safeUnlink(rawRestoreTempPath);
            await safeUnlink(sqliteTempRestorePath);
            if (fs.existsSync(stageImgDir)) {
                try { await fs.promises.rm(stageImgDir, { recursive: true, force: true }); } catch (_) { }
            }
            throw restoreStepErr;
        }

        return { success: true, restoredImages };
    } catch (err) {
        console.error("restore-sqlite-direct-backup error:", err);
        return { success: false, error: err.message };
    }
});

// فتح مجلد النسخ الاحتياطية بـ shell.openPath() أو explorer.exe المباشر
ipcMain.handle('open-backup-folder', async () => {
    try {
        if (!fs.existsSync(backupDir)) {
            fs.mkdirSync(backupDir, { recursive: true });
        }
        // مزامنة أي نسخ جديدة نزلت في مجلد التنزيلات أولاً لكي تظهر فوراً للمستخدم
        autoMigrateLegacyBackups();

        const openErr = await shell.openPath(backupDir);
        if (openErr) {
            console.warn("shell.openPath warning, using explorer fallback:", openErr);
            const { exec } = require('child_process');
            exec(`explorer.exe "${backupDir}"`);
        }
        return true;
    } catch (err) {
        console.error("Failed to open backup path, fallback to explorer:", err);
        try {
            const { exec } = require('child_process');
            exec(`explorer.exe "${backupDir}"`);
            return true;
        } catch (e2) {
            return false;
        }
    }
});

// إدارة وتدوير النسخ الاحتياطية الاحتفاظ بأحدث N (الافتراضي 30) وحذف الأقدم تلقائياً
ipcMain.handle('rotate-backups', async (event, maxKeep = 30) => {
    try {
        if (!fs.existsSync(backupDir)) return { success: true, count: 0 };

        const files = fs.readdirSync(backupDir)
            .filter(f => f.startsWith('backup_pos_') && (f.endsWith('.json') || f.endsWith('.db') || f.endsWith('.bak') || f.endsWith('.bayan')))
            .map(f => {
                const fp = path.join(backupDir, f);
                const stat = fs.statSync(fp);
                return { name: f, path: fp, time: stat.mtimeMs };
            })
            .sort((a, b) => b.time - a.time);

        let deleted = 0;
        if (files.length > maxKeep) {
            const toDelete = files.slice(maxKeep);
            for (const fileObj of toDelete) {
                fs.unlinkSync(fileObj.path);
                deleted++;
            }
            console.log(`🧹 Rotated backup folder: deleted ${deleted} old file(s).`);
        }
        return { success: true, count: files.length, deleted: deleted };
    } catch (err) {
        console.error("Failed to rotate backup files:", err);
        return { success: false, error: err.message };
    }
});

// =========================================================================
// 🔒 سياسة تجميد وإيقاف التحديثات التلقائية المباشرة (Auto-Updates Policy Storage)
// =========================================================================
function getUpdatePolicyFilePath() {
    try {
        return path.join(app.getPath('userData'), 'update-policy.json');
    } catch (e) {
        return null;
    }
}

function isAutoUpdatesFrozenOnDisk() {
    try {
        const p = getUpdatePolicyFilePath();
        if (p && fs.existsSync(p)) {
            const content = fs.readFileSync(p, 'utf8');
            const data = JSON.parse(content);
            return data && (data.autoUpdatesDisabled === true || data.disabled === true);
        }
    } catch (e) {
        console.warn('[Updater] Could not read update-policy.json:', e.message);
    }
    return false;
}

function setAutoUpdatesFrozenOnDisk(disabled) {
    try {
        const p = getUpdatePolicyFilePath();
        if (p) {
            fs.writeFileSync(p, JSON.stringify({
                autoUpdatesDisabled: !!disabled,
                version: app.getVersion(),
                updatedAt: new Date().toISOString()
            }, null, 2), 'utf8');
            console.log(`[Updater] 🔒 تم حفظ سياسة التحديثات على القرص: ${disabled ? 'مجمدة ومقفولة' : 'مفعلة'}`);
            return true;
        }
    } catch (e) {
        console.error('[Updater] Could not write update-policy.json:', e.message);
    }
    return false;
}

// =========================================================================
// 🚀 2. نظام التحديثات التلقائية المباشرة بالخلفية (Electron Auto Updater)
// =========================================================================
if (!isTestMode) {
    try {
        const { autoUpdater: updater } = require('electron-updater');
        autoUpdater = updater;
        autoUpdater.autoDownload = false; // التنزيل بالخلفية عند طلب المستخدم فقط
        autoUpdater.autoInstallOnAppQuit = true;
        autoUpdater.allowDowngrade = false;

        autoUpdater.on('checking-for-update', () => {
            console.log('[Updater] Checking for updates...');
            if (mainWindow) mainWindow.webContents.send('update-checking');
        });

        autoUpdater.on('update-available', (info) => {
            if (isAutoUpdatesFrozenOnDisk()) {
                console.log('[Updater] 🔒 تم حجب إشعار توفر التحديث لأن التحديثات التلقائية مجمدة ومقفولة.');
                return;
            }
            console.log('[Updater] Update available:', info ? info.version : 'unknown');
            if (mainWindow && !mainWindow.isDestroyed()) {
                if (mainWindow.isMinimized()) mainWindow.restore();
                mainWindow.show();
                mainWindow.focus();
                mainWindow.webContents.send('update-available', {
                    currentVersion: app.getVersion(),
                    newVersion: info ? info.version : '',
                    releaseNotes: info ? (info.releaseNotes || 'تحسينات جديدة وتحديثات أمان مستقرة.') : '',
                    releaseDate: info ? (info.releaseDate || '') : '',
                    files: info ? (info.files || []) : []
                });
            }
        });

        autoUpdater.on('update-not-available', (info) => {
            console.log('[Updater] Update not available. Current app version is latest:', info ? info.version : app.getVersion());
            if (mainWindow) mainWindow.webContents.send('update-not-available');
        });

        autoUpdater.on('error', (err) => {
            const errorMsg = err ? (err.message || String(err)) : 'Unknown updater error';
            console.error('[Updater] Error:', errorMsg);
            if (mainWindow) mainWindow.webContents.send('update-error', errorMsg);
        });

        autoUpdater.on('download-progress', (progressObj) => {
            const pct = Math.round(progressObj.percent || 0);
            console.log(`[Updater] Download progress: ${pct}% | Transferred: ${progressObj.transferred} / ${progressObj.total}`);
            if (mainWindow) {
                mainWindow.webContents.send('update-download-progress', {
                    percent: pct,
                    transferred: progressObj.transferred || 0,
                    total: progressObj.total || 0,
                    bytesPerSecond: progressObj.bytesPerSecond || 0
                });
            }
        });

        autoUpdater.on('update-downloaded', (info) => {
            console.log('[Updater] Download completed. Update downloaded successfully:', info ? info.version : '');
            if (mainWindow) {
                mainWindow.webContents.send('update-downloaded', {
                    version: info ? info.version : '',
                    releaseNotes: info ? info.releaseNotes : ''
                });
            }
        });

        autoUpdater.on('before-quit-for-update', () => {
            console.log('[Updater] 🛡️ before-quit-for-update event fired: Enforcing mandatory dual pre-update backup shield...');
            try {
                createPreUpdateDualBackup();
            } catch (e) {
                console.error('[Updater] before-quit-for-update backup error:', e);
            }
        });

    } catch (e) {
        console.warn('[Updater] electron-updater not loaded:', e.message);
    }
}

// =========================================================================
// 🛡️ درع الأمان: نظام النسخ الاحتياطي الإجباري المزدوج قبل أي تحديث في إلكترون
// (Mandatory Pre-Update Dual-Backup Shield)
// =========================================================================
async function createPreUpdateDualBackup() {
    try {
        console.log('[Pre-Update Shield] 🛡️ Starting mandatory dual pre-update backup...');
        const os = require('os');

        // أ) تحديد مسار ملف قاعدة البيانات الفعلي المستخدم في إلكترون
        const candidateDbPaths = [
            getBayanDbPath(),
            path.join(os.homedir(), '.bayan_pos', 'bayan_pos.db'),
            path.join(app.getPath('userData'), 'bayan_pos.db'),
            path.join(process.cwd(), 'bayan_pos.db')
        ];
        let dbPath = candidateDbPaths.find(p => fs.existsSync(p));

        if (!dbPath) {
            throw new Error('لم يتم العثور على ملف قاعدة بيانات SQLite الرئيسي (.bayan_pos/bayan_pos.db) لتأمينه!');
        }

        // تفريغ سجلات WAL لضمان اكتمال كافة العمليات داخل الملف الرئيسي قبل نسخه
        if (betterSqlite3) {
            try {
                const dbInstance = new betterSqlite3(dbPath, { timeout: 5000 });
                dbInstance.pragma('wal_checkpoint(TRUNCATE)');
                dbInstance.close();
                console.log('[Pre-Update Shield] ✅ WAL checkpoint completed.');
            } catch (walErr) {
                console.warn('[Pre-Update Shield] WAL checkpoint notice (continuing):', walErr.message);
            }
        }

        // ب) تحديد المسار الأول (سطح المكتب): مجلد نسخ_احتياطية_بيان_POS
        const desktopDir = path.join(app.getPath('desktop'), 'نسخ_احتياطية_بيان_POS');
        if (!fs.existsSync(desktopDir)) {
            fs.mkdirSync(desktopDir, { recursive: true });
        }

        // ج) تحديد المسار الثاني (مجلد النظام المحمي في userData): مجلد pre_update_backups
        const sysBackupDir = path.join(app.getPath('userData'), 'pre_update_backups');
        if (!fs.existsSync(sysBackupDir)) {
            fs.mkdirSync(sysBackupDir, { recursive: true });
        }

        const imagesDir = getProductImagesDir();
        const copyProductImagesSafe = (destBase) => {
            try {
                if (fs.existsSync(imagesDir)) {
                    fs.cpSync(imagesDir, path.join(destBase, 'product_images'), { recursive: true });
                }
            } catch (imgErr) {
                console.warn('[Pre-Update Shield] product_images copy notice:', imgErr.message);
            }
        };

        // د) توليد اسم الملف بالطابع الزمني الدقيق
        const fileName = `نسخة_أمان_قبل_تحديث_${new Date().toISOString().slice(0, 10)}_${Date.now()}.db`;
        const desktopPath = path.join(desktopDir, fileName);
        const sysPath = path.join(sysBackupDir, fileName);

        // هـ) نسخ قاعدة البيانات متزامناً إلى المسارين (سطح المكتب + مجلد النظام)
        fs.copyFileSync(dbPath, desktopPath);
        fs.copyFileSync(dbPath, sysPath);
        copyProductImagesSafe(desktopDir);
        copyProductImagesSafe(sysBackupDir);

        // نسخ ملفات wal و shm المرافقة إن وُجدت لضمان تكامل قاعدة البيانات 100%
        const walPath = dbPath + '-wal';
        const shmPath = dbPath + '-shm';
        if (fs.existsSync(walPath) && fs.statSync(walPath).size > 0) {
            try {
                fs.copyFileSync(walPath, desktopPath + '-wal');
                fs.copyFileSync(walPath, sysPath + '-wal');
            } catch (walCopyErr) {
                console.warn('[Pre-Update Shield] WAL copy notice:', walCopyErr.message);
            }
        }
        if (fs.existsSync(shmPath) && fs.statSync(shmPath).size > 0) {
            try {
                fs.copyFileSync(shmPath, desktopPath + '-shm');
                fs.copyFileSync(shmPath, sysPath + '-shm');
            } catch (shmCopyErr) {
                console.warn('[Pre-Update Shield] SHM copy notice:', shmCopyErr.message);
            }
        }

        // و) التحقق الصارم من سلامة النسخ (Strict Verification)
        if (!fs.existsSync(desktopPath) || !fs.existsSync(sysPath)) {
            throw new Error('فشل التحقق: ملفات النسخ الاحتياطي غير موجودة بعد محاولة النسخ.');
        }

        const deskSize = fs.statSync(desktopPath).size;
        const sysSize = fs.statSync(sysPath).size;

        if (deskSize === 0 || sysSize === 0) {
            throw new Error(`فشل التحقق: ملف النسخة الاحتياطية فارغ بحجم 0 بايت (سطح المكتب: ${deskSize} بايت، النظام: ${sysSize} بايت).`);
        }

        console.log(`[Pre-Update Shield] ✅ تم بنجاح إنشاء نسختين احتياطيتين سليمتين:\n  1️⃣ سطح المكتب: ${desktopPath} (${(deskSize / 1024).toFixed(1)} KB)\n  2️⃣ النظام الآمن: ${sysPath} (${(sysSize / 1024).toFixed(1)} KB)`);

        return {
            success: true,
            desktopPath,
            sysPath,
            size: deskSize,
            fileName
        };
    } catch (err) {
        console.error('[Pre-Update Shield Error] ❌ Mandatory backup failed:', err);
        return {
            success: false,
            error: err.message || String(err)
        };
    }
}

try { ipcMain.removeHandler('create-pre-update-dual-backup'); } catch (e) { }
ipcMain.handle('create-pre-update-dual-backup', async () => {
    const result = await createPreUpdateDualBackup();
    if (!result.success) {
        throw new Error(result.error || 'فشل غير معروف في إنشاء النسخة الاحتياطية المزدوجة');
    }
    return result;
});

ipcMain.handle('get-auto-updates-policy', () => {
    return { frozen: isAutoUpdatesFrozenOnDisk() };
});

ipcMain.handle('set-auto-updates-policy', (_event, disabled) => {
    const success = setAutoUpdatesFrozenOnDisk(disabled);
    return { success, frozen: !!disabled };
});

ipcMain.handle('check-for-updates', async () => {
    console.log('[Updater] Triggering check-for-updates via IPC...');
    if (isAutoUpdatesFrozenOnDisk()) {
        console.log('[Updater] 🔒 Check blocked via IPC: Auto-updates are frozen.');
        return { success: false, frozen: true, message: 'التحديثات التلقائية مجمدة ومقفولة بناءً على رغبة العميل.' };
    }
    // ⚡ فحص التحديث الفوري الخفيف (Hot Patch) أولاً قبل التحقق من المثبّت الكامل
    if (typeof checkAndApplyHotPatch === 'function' && !isTestMode && app.isPackaged) {
        try {
            const hpRes = await checkAndApplyHotPatch({ manual: true });
            if (hpRes && hpRes.updated) {
                return { success: true, hotPatch: true, updateInfo: { version: hpRes.version } };
            }
        } catch (_) { }
    }
    if (!autoUpdater) return { success: false, message: 'AutoUpdater not ready' };
    try {
        const checkResult = await autoUpdater.checkForUpdates();
        console.log('[Updater] checkResult version:', checkResult && checkResult.updateInfo ? checkResult.updateInfo.version : 'N/A');
        return { success: true, updateInfo: checkResult ? checkResult.updateInfo : null };
    } catch (err) {
        console.error("[Updater] Check updates failed:", err.message);
        if (mainWindow) mainWindow.webContents.send('update-error', err.message);
        return { success: false, error: err.message };
    }
});

ipcMain.handle('start-download-update', async () => {
    console.log('[Updater] Download started via IPC...');
    if (!autoUpdater) return { success: false, error: 'AutoUpdater not ready' };
    try {
        if (mainWindow) {
            mainWindow.webContents.send('trigger-auto-backup-before-update');
        }
        // إجبار فحص التحديثات إذا لم يكن كائن updateInfo مخزناً لضمان بدء التنزيل فوراً
        if (!autoUpdater.updateInfo) {
            console.log('[Updater] updateInfo is null, running checkForUpdates before download...');
            await autoUpdater.checkForUpdates();
        }
        console.log('[Updater] Calling autoUpdater.downloadUpdate()...');
        await autoUpdater.downloadUpdate();
        console.log('[Updater] autoUpdater.downloadUpdate() initiated.');
        return { success: true };
    } catch (err) {
        console.error("[Updater] downloadUpdate failed:", err.message);
        if (mainWindow) mainWindow.webContents.send('update-error', err.message);
        return { success: false, error: err.message };
    }
});

ipcMain.handle('quit-and-install-update', async () => {
    console.log('[Updater] quit-and-install-update requested via IPC.');
    if (autoUpdater) {
        // 🛡️ صمام أمان إجباري قبل الإغلاق: التأكد من إتمام النسخ المزدوج أولاً
        const backupRes = await createPreUpdateDualBackup();
        if (!backupRes || !backupRes.success) {
            console.error('[Updater] ⛔ Update aborted! Pre-update backup failed:', backupRes ? backupRes.error : 'Unknown');
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('pre-update-backup-failed', backupRes ? backupRes.error : 'فشل النسخ الاحتياطي');
            }
            return { success: false, error: backupRes ? backupRes.error : 'فشل إنشاء النسخة الاحتياطية! تم إلغاء التحديث لحماية بياناتك من الفقد.' };
        }

        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('trigger-auto-backup-before-update');
        }
        setTimeout(() => {
            isQuitting = true;
            autoUpdater.quitAndInstall(false, true);
        }, 800);
        return { success: true };
    }
    return { success: false, error: 'AutoUpdater not ready' };
});

try { ipcMain.removeHandler('get-app-version'); } catch (e) { }
ipcMain.handle('get-app-version', () => {
    if (typeof getEffectiveAppVersion === 'function') {
        return getEffectiveAppVersion();
    }
    return app.getVersion() || '5.2.1';
});

// =========================================================================
// ⚡ محرك التحديث الفوري الخفيف للواجهة (Hot UI Patch Engine — 1-2 sec reload)
// ينزّل فقط ملفات index.html / js / css المتغيرة مع فحص SHA-256 وتراجع تلقائي
// =========================================================================
const HOT_PATCH_BASE_URLS = [
    'https://ehabamr062-ux.github.io/bayan_fashion_website',
    'https://raw.githubusercontent.com/ehabamr062-ux/bayan_fashion_website/main'
];
const https = require('https');
let _activeHotPatchVersion = null;
let _hotPatchCheckInFlight = false;

function getHotPatchRootDir() {
    return path.join(getBayanDbDir(), 'hot_patch');
}
function getHotPatchActiveDir() {
    return path.join(getHotPatchRootDir(), 'active');
}
function getHotPatchMetaPath() {
    return path.join(getHotPatchRootDir(), 'meta.json');
}

function compareSemverParts(v1, v2) {
    const p1 = String(v1 || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const p2 = String(v2 || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(p1.length, p2.length, 3); i++) {
        const a = p1[i] || 0;
        const b = p2[i] || 0;
        if (a > b) return 1;
        if (a < b) return -1;
    }
    return 0;
}

function readHotPatchMeta() {
    try {
        const metaPath = getHotPatchMetaPath();
        if (!fs.existsSync(metaPath)) return null;
        return JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch (_) {
        return null;
    }
}

function writeHotPatchMeta(meta) {
    try {
        const rootDir = getHotPatchRootDir();
        if (!fs.existsSync(rootDir)) fs.mkdirSync(rootDir, { recursive: true });
        fs.writeFileSync(getHotPatchMetaPath(), JSON.stringify(meta, null, 2), 'utf8');
    } catch (_) { }
}

function clearHotPatchActive(reason) {
    try {
        console.warn('[HotPatch] Clearing active hot patch:', reason || 'cleanup');
        const activeDir = getHotPatchActiveDir();
        if (fs.existsSync(activeDir)) fs.rmSync(activeDir, { recursive: true, force: true });
        const metaPath = getHotPatchMetaPath();
        if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
        _activeHotPatchVersion = null;
    } catch (e) {
        console.warn('[HotPatch] Cleanup warning:', e.message);
    }
}

function getEffectiveAppVersion() {
    const nativeVer = app.getVersion() || '5.2.1';
    if (_activeHotPatchVersion && compareSemverParts(_activeHotPatchVersion, nativeVer) > 0) {
        return _activeHotPatchVersion;
    }
    return nativeVer;
}

function resolveHotPatchEntryHtml() {
    const fallback = path.join(__dirname, 'index.html');
    // تعطيل Hot Patch في وضع الاختبار الآلي أو وضع التطوير غير المُحزَّم
    if (isTestMode || !app.isPackaged) return fallback;

    const meta = readHotPatchMeta();
    const activeHtml = path.join(getHotPatchActiveDir(), 'index.html');
    const nativeVer = app.getVersion() || '5.2.1';

    if (!meta || !meta.version || !fs.existsSync(activeHtml)) {
        return fallback;
    }

    // إذا تم تثبيت نسخة EXE أحدث من أو تساوي الباتش -> نظّف الباتش القديم واستخدم النسخة الأصلية
    if (compareSemverParts(meta.version, nativeVer) <= 0) {
        clearHotPatchActive('native_version_caught_up');
        return fallback;
    }

    // التحقق من توافق الحد الأدنى لنسخة Electron الأصلية
    if (meta.minNativeVersion && compareSemverParts(nativeVer, meta.minNativeVersion) < 0) {
        clearHotPatchActive('min_native_version_mismatch');
        return fallback;
    }

    // حارس الإقلاع: إذا فشل الباتش مرتين متتاليتين في الإقلاع -> تراجع تلقائي فوري للنسخة الأصلية
    const attempts = Number(meta.bootAttempts || 0);
    if (!meta.verified && attempts >= 2) {
        clearHotPatchActive('boot_attempts_exceeded');
        return fallback;
    }

    if (!meta.verified) {
        meta.bootAttempts = attempts + 1;
        writeHotPatchMeta(meta);
    }

    _activeHotPatchVersion = meta.version;
    console.log(`⚡ [HotPatch] Loading active UI patch v${meta.version} from ${activeHtml}`);
    return activeHtml;
}

function handleHotPatchLoadFailure(win, errorDescription, validatedURL) {
    if (!_activeHotPatchVersion) return false;
    console.error(`🛡️ [HotPatch] Load failed (${errorDescription} | ${validatedURL}) — rolling back to bundled index.html`);
    clearHotPatchActive('did_fail_load');
    if (win && !win.isDestroyed()) {
        win.loadFile(path.join(__dirname, 'index.html'));
    }
    return true;
}

function sha256Buffer(buf) {
    return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
    try {
        if (!fs.existsSync(filePath)) return null;
        return sha256Buffer(fs.readFileSync(filePath));
    } catch (_) {
        return null;
    }
}

function fetchHttpsBuffer(urlStr, timeoutMs = 15000, redirectsLeft = 4) {
    return new Promise((resolve, reject) => {
        const req = https.get(urlStr, { timeout: timeoutMs, headers: { 'User-Agent': 'BayanPOS-HotPatch/1.0', 'Cache-Control': 'no-cache' } }, (res) => {
            if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirectsLeft > 0) {
                res.resume();
                const nextUrl = new URL(res.headers.location, urlStr).toString();
                return fetchHttpsBuffer(nextUrl, timeoutMs, redirectsLeft - 1).then(resolve).catch(reject);
            }
            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error(`HTTP ${res.statusCode} for ${urlStr}`));
            }
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks)));
            res.on('error', reject);
        });
        req.on('timeout', () => { req.destroy(new Error(`Timeout fetching ${urlStr}`)); });
        req.on('error', reject);
    });
}

async function fetchFromMirrors(relPath) {
    let lastErr = null;
    const cleanRel = String(relPath || '').replace(/^\/+/, '');
    const cacheBust = `?t=${Date.now()}`;
    for (const base of HOT_PATCH_BASE_URLS) {
        try {
            const buf = await fetchHttpsBuffer(`${base}/${cleanRel}${cacheBust}`, 15000);
            return buf;
        } catch (e) {
            lastErr = e;
        }
    }
    throw lastErr || new Error('All mirrors failed for ' + cleanRel);
}

function isSafeRelPatchPath(relPath) {
    if (!relPath || typeof relPath !== 'string') return false;
    if (relPath.includes('..') || path.isAbsolute(relPath) || relPath.includes('\\')) return false;
    return /^(index\.html|version\.json|js\/[A-Za-z0-9_.-]+\.js|css\/[A-Za-z0-9_.-]+\.css)$/.test(relPath);
}

async function checkAndApplyHotPatch(opts = {}) {
    if (isTestMode || !app.isPackaged) {
        return { success: false, skipped: true, reason: 'dev_or_test_mode' };
    }
    if (isAutoUpdatesFrozenOnDisk() && !opts.manual) {
        return { success: false, frozen: true, reason: 'updates_frozen' };
    }
    if (_hotPatchCheckInFlight) {
        return { success: false, busy: true };
    }
    _hotPatchCheckInFlight = true;

    const rootDir = getHotPatchRootDir();
    const stagingDir = path.join(rootDir, 'staging_' + Date.now());
    try {
        const manifestBuf = await fetchFromMirrors('hot_patch_manifest.json');
        const manifest = JSON.parse(manifestBuf.toString('utf8'));
        if (!manifest || !manifest.version || !manifest.files || typeof manifest.files !== 'object') {
            return { success: false, reason: 'invalid_manifest' };
        }

        const nativeVer = app.getVersion() || '5.2.1';
        const currentVer = getEffectiveAppVersion();

        if (compareSemverParts(manifest.version, currentVer) <= 0) {
            return { success: true, upToDate: true, currentVersion: currentVer };
        }

        // إذا كان التحديث يتطلب نسخة Electron/main.js أحدث -> اتركه لـ electron-updater الكامل
        if (manifest.minNativeVersion && compareSemverParts(nativeVer, manifest.minNativeVersion) < 0) {
            return {
                success: false,
                needsFullInstaller: true,
                remoteVersion: manifest.version,
                minNativeVersion: manifest.minNativeVersion
            };
        }

        const baseLocalDir = (_activeHotPatchVersion && fs.existsSync(getHotPatchActiveDir()))
            ? getHotPatchActiveDir()
            : __dirname;

        const fileEntries = Object.entries(manifest.files).filter(([rel]) => isSafeRelPatchPath(rel));
        if (fileEntries.length === 0) {
            return { success: false, reason: 'empty_manifest' };
        }

        // تحديد الملفات المتغيرة فعلياً عبر SHA-256
        const changedFiles = [];
        for (const [relPath, expectedHash] of fileEntries) {
            const localFile = path.join(baseLocalDir, relPath);
            const curHash = sha256File(localFile);
            if (!curHash || curHash.toLowerCase() !== String(expectedHash || '').toLowerCase()) {
                changedFiles.push({ relPath, expectedHash: String(expectedHash || '').toLowerCase() });
            }
        }

        // دالة نسخ آمنة تعمل 100% داخل app.asar وخارجه (بدلاً من fs.cpSync التي قد تفشل مع asar)
        const copyDirAsarSafe = (srcDir, destDir) => {
            fs.mkdirSync(destDir, { recursive: true });
            const entries = fs.readdirSync(srcDir, { withFileTypes: true });
            for (const ent of entries) {
                const sPath = path.join(srcDir, ent.name);
                const dPath = path.join(destDir, ent.name);
                if (ent.isDirectory()) {
                    copyDirAsarSafe(sPath, dPath);
                } else if (ent.isFile()) {
                    fs.writeFileSync(dPath, fs.readFileSync(sPath));
                }
            }
        };

        // تجهيز مجلد staging بنسخ الأصول الثابتة والملفات غير المتغيرة محلياً
        fs.mkdirSync(stagingDir, { recursive: true });
        for (const staticDir of ['js', 'css', 'lib', 'fonts', 'media', 'mobile']) {
            const srcDir = path.join(baseLocalDir, staticDir);
            const fallbackDir = path.join(__dirname, staticDir);
            const pickDir = fs.existsSync(srcDir) ? srcDir : (fs.existsSync(fallbackDir) ? fallbackDir : null);
            if (pickDir) {
                copyDirAsarSafe(pickDir, path.join(stagingDir, staticDir));
            }
        }
        for (const rootFile of ['index.html', 'version.json', 'version.txt', 'manifest.json', 'announcements.json']) {
            const srcF = fs.existsSync(path.join(baseLocalDir, rootFile))
                ? path.join(baseLocalDir, rootFile)
                : path.join(__dirname, rootFile);
            if (fs.existsSync(srcF)) {
                fs.writeFileSync(path.join(stagingDir, rootFile), fs.readFileSync(srcF));
            }
        }

        // تنزيل الملفات المتغيرة فقط والتحقق من بصمة SHA-256 لكل ملف
        for (const item of changedFiles) {
            const buf = await fetchFromMirrors(item.relPath);
            const actualHash = sha256Buffer(buf).toLowerCase();
            if (item.expectedHash && actualHash !== item.expectedHash) {
                throw new Error(`SHA-256 mismatch for ${item.relPath}`);
            }
            const destPath = path.join(stagingDir, item.relPath);
            fs.mkdirSync(path.dirname(destPath), { recursive: true });
            fs.writeFileSync(destPath, buf);
        }

        // التأكد من وجود index.html سليم في staging
        if (!fs.existsSync(path.join(stagingDir, 'index.html'))) {
            throw new Error('Missing index.html in staged hot patch');
        }

        // تبديل ذري آمن staging -> active
        const activeDir = getHotPatchActiveDir();
        const backupOldDir = path.join(rootDir, 'active_prev_' + Date.now());
        if (fs.existsSync(activeDir)) {
            fs.renameSync(activeDir, backupOldDir);
        }
        fs.renameSync(stagingDir, activeDir);
        if (fs.existsSync(backupOldDir)) {
            try { fs.rmSync(backupOldDir, { recursive: true, force: true }); } catch (_) { }
        }

        writeHotPatchMeta({
            version: manifest.version,
            minNativeVersion: manifest.minNativeVersion || nativeVer,
            installedAt: new Date().toISOString(),
            changedFilesCount: changedFiles.length,
            bootAttempts: 0,
            verified: false
        });

        _activeHotPatchVersion = manifest.version;
        console.log(`⚡ [HotPatch] Staged & activated v${manifest.version} (${changedFiles.length} changed files downloaded)`);

        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('hot-patch-ready', {
                version: manifest.version,
                changedFilesCount: changedFiles.length
            });
        }

        return {
            success: true,
            updated: true,
            version: manifest.version,
            changedFilesCount: changedFiles.length
        };
    } catch (err) {
        console.warn('[HotPatch] Check/apply notice:', err.message);
        try { if (fs.existsSync(stagingDir)) fs.rmSync(stagingDir, { recursive: true, force: true }); } catch (_) { }
        return { success: false, error: err.message };
    } finally {
        _hotPatchCheckInFlight = false;
    }
}

ipcMain.on('hot-patch-boot-ok', () => {
    const meta = readHotPatchMeta();
    if (meta && !meta.verified) {
        meta.verified = true;
        meta.bootAttempts = 0;
        writeHotPatchMeta(meta);
        console.log(`✅ [HotPatch] Verified boot OK for v${meta.version}`);
    }
});

try { ipcMain.removeHandler('check-hot-patch'); } catch (e) { }
ipcMain.handle('check-hot-patch', async (_ev, opts) => {
    return await checkAndApplyHotPatch(opts || { manual: true });
});

try { ipcMain.removeHandler('apply-hot-patch-reload'); } catch (e) { }
ipcMain.handle('apply-hot-patch-reload', async () => {
    const activeHtml = path.join(getHotPatchActiveDir(), 'index.html');
    if (mainWindow && !mainWindow.isDestroyed() && fs.existsSync(activeHtml)) {
        await mainWindow.loadFile(activeHtml);
        return { success: true, version: getEffectiveAppVersion() };
    }
    return { success: false, error: 'No active hot patch found' };
});

// فحص صامت تلقائي للتحديثات الخفيفة بعد 25 ثانية من الإقلاع (بدون تعطيل العمل)
if (!isTestMode && app.isPackaged) {
    setTimeout(() => {
        checkAndApplyHotPatch({ manual: false }).catch(() => { });
    }, 25000);
}

// =========================================================================
// 🧹 حارس الذاكرة لنواة إلكترون وتفريغ الكاش (Memory Guard & Cache Trimmer)
// =========================================================================
try { ipcMain.removeHandler('bayan-trim-memory'); } catch (e) { }
ipcMain.handle('bayan-trim-memory', async () => {
    try {
        if (typeof global.gc === 'function') {
            global.gc();
        }
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && mainWindow.webContents.session) {
            await mainWindow.webContents.session.clearCache();
        }
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// تنظيف صامت دوري كل 30 دقيقة لنواة إلكترون لتحرير الذاكرة غير المستخدمة لنظام التشغيل
setInterval(() => {
    try {
        if (typeof global.gc === 'function') {
            global.gc();
        }
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && mainWindow.webContents.session) {
            mainWindow.webContents.session.clearCache().catch(() => { });
        }
    } catch (_) { }
}, 30 * 60 * 1000);

// =========================================================================
// ☁️ Terminal Mode: Standalone High-Speed SQLite (Prepared for Supabase)
// =========================================================================