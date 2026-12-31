/**
 * بوابة نسخة احتياطية تلقائية قبل أول تشغيل لإصدار desktop الجديد.
 * تعمل في Electron فقط، وتبدأ قبل تهيئة SQLite. تهيئة قاعدة البيانات
 * تنتظر هذه البوابة، فلا تُزرع جداول الموظفين ولا تبدأ أي ترحيلات
 * قبل نجاح النسخة والتحقق منها.
 */
(function initPreUpdateBackupGate(root) {
    'use strict';

    var TARGET_VERSION = '5.2.77';
    var state = {
        version: TARGET_VERSION,
        status: 'pending',
        result: null,
        error: null
    };
    var readyPromise = null;

    function nodeRequire(name) {
        try {
            if (root && typeof root.require === 'function') return root.require(name);
        } catch (_) { }
        try {
            if (typeof require === 'function') return require(name);
        } catch (_) { }
        return null;
    }

    function markerPath(fs, os, path) {
        var testDir = (typeof process !== 'undefined' && process.env && process.env.BAYAN_TEST_DIR)
            ? process.env.BAYAN_TEST_DIR : '';
        var dbDir = testDir ? path.join(testDir, '.bayan_pos') : path.join(os.homedir(), '.bayan_pos');
        return path.join(dbDir, 'pre_update_backup_' + TARGET_VERSION + '.done.json');
    }

    function dbCandidates(os, path) {
        var list = [];
        var testDir = (typeof process !== 'undefined' && process.env && process.env.BAYAN_TEST_DIR)
            ? process.env.BAYAN_TEST_DIR : '';
        if (testDir) list.push(path.join(testDir, '.bayan_pos', 'bayan_pos.db'));
        list.push(path.join(os.homedir(), '.bayan_pos', 'bayan_pos.db'));
        if (typeof process !== 'undefined' && process.env && process.env.APPDATA) {
            list.push(path.join(process.env.APPDATA, 'Bayan POS', 'bayan_pos.db'));
        }
        if (typeof process !== 'undefined' && typeof process.cwd === 'function') {
            list.push(path.join(process.cwd(), 'bayan_pos.db'));
        }
        return list;
    }

    function verifyBackupFile(fs, filePath) {
        if (!filePath || !fs.existsSync(filePath)) return false;
        var stat = fs.statSync(filePath);
        if (!stat || stat.size < 100) return false;
        var fd = fs.openSync(filePath, 'r');
        try {
            var header = Buffer.alloc(16);
            var read = fs.readSync(fd, header, 0, 16, 0);
            return read === 16 && header.toString('utf8') === 'SQLite format 3\u0000';
        } finally {
            fs.closeSync(fd);
        }
    }

    function verifyWithSqlite(fs, path, filePath) {
        if (!verifyBackupFile(fs, filePath)) return false;
        var Database = nodeRequire('better-sqlite3');
        if (!Database && typeof process !== 'undefined' && process.env && process.env.BAYAN_APP_ROOT) {
            Database = nodeRequire(path.join(process.env.BAYAN_APP_ROOT, 'node_modules', 'better-sqlite3'));
        }
        if (!Database) return true; // فحص الترويسة والحجم تم، والموديول غير متاح في هذه البيئة.
        var db = new Database(filePath, { readonly: true, fileMustExist: true });
        try {
            var row = db.prepare('PRAGMA integrity_check;').get();
            var value = row && (row.integrity_check || Object.values(row)[0]);
            return String(value || '').toLowerCase() === 'ok';
        } finally {
            db.close();
        }
    }

    function showBlockingError(message) {
        try {
            if (!root.document) return;
            var show = function () {
                if (!root.document.body || root.document.getElementById('bayanPreUpdateBackupBlock')) return;
                var box = root.document.createElement('div');
                box.id = 'bayanPreUpdateBackupBlock';
                box.setAttribute('dir', 'rtl');
                box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#7f1d1d;color:#fff;display:flex;align-items:center;justify-content:center;padding:24px;font-family:Cairo,Arial,sans-serif;text-align:center;';
                box.innerHTML = '<div style="max-width:640px;background:rgba(0,0,0,.25);border:2px solid #fecaca;border-radius:18px;padding:28px">' +
                    '<div style="font-size:28px;font-weight:900;margin-bottom:12px">توقف التحديث لحماية بياناتك</div>' +
                    '<div style="font-size:17px;line-height:1.9">لم تنجح النسخة الاحتياطية التلقائية قبل تحديث Bayan POS ' + TARGET_VERSION +
                    '، لذلك لم نفتح قاعدة البيانات ولم نعدّل أي بيانات. أغلق البرنامج وافتحه مرة أخرى للمحاولة، أو تواصل مع الدعم.</div>' +
                    '<div style="margin-top:14px;font-size:13px;opacity:.9">' + String(message || '') + '</div></div>';
                root.document.body.appendChild(box);
            };
            if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', show);
            else show();
        } catch (_) { }
    }

    async function run(deps) {
        deps = deps || {};
        var fs = deps.fs || nodeRequire('fs');
        var os = deps.os || nodeRequire('os');
        var path = deps.path || nodeRequire('path');
        var ipcRenderer = deps.ipcRenderer || null;
        if (!ipcRenderer) {
            var electron = nodeRequire('electron');
            ipcRenderer = electron && electron.ipcRenderer ? electron.ipcRenderer : null;
        }

        // نسخة المتصفح لا تملك ملف قاعدة desktop ولا IPC، فلا بوابة عليها.
        if (!fs || !os || !path || !ipcRenderer || typeof ipcRenderer.invoke !== 'function') {
            state.status = 'skipped';
            state.result = { skipped: true, reason: 'not_electron' };
            return state.result;
        }

        var marker = markerPath(fs, os, path);
        if (fs.existsSync(marker)) {
            state.status = 'done';
            state.result = { skipped: true, reason: 'already_done', marker: marker };
            return state.result;
        }

        var existingDb = dbCandidates(os, path).find(function (p) { return fs.existsSync(p); });
        if (!existingDb) {
            state.status = 'done';
            state.result = { skipped: true, reason: 'no_existing_database' };
            return state.result;
        }

        var result = await ipcRenderer.invoke('create-pre-update-dual-backup');
        if (!result || result.success !== true) {
            throw new Error((result && result.error) || 'فشل إنشاء النسخة الاحتياطية قبل التحديث');
        }
        var desktopOk = verifyWithSqlite(fs, path, result.desktopPath);
        var sysOk = verifyWithSqlite(fs, path, result.sysPath);
        if (!desktopOk || !sysOk) {
            throw new Error('فشل التحقق من سلامة النسخة الاحتياطية قبل التحديث');
        }

        fs.mkdirSync(path.dirname(marker), { recursive: true });
        fs.writeFileSync(marker, JSON.stringify({
            version: TARGET_VERSION,
            completedAt: new Date().toISOString(),
            desktopPath: result.desktopPath,
            sysPath: result.sysPath,
            size: result.size || null
        }, null, 2), 'utf8');

        state.status = 'done';
        state.result = result;
        return result;
    }

    function ready(deps) {
        if (!readyPromise) {
            readyPromise = run(deps).catch(function (err) {
                state.status = 'failed';
                state.error = err && err.message ? err.message : String(err);
                showBlockingError(state.error);
                throw err;
            });
        }
        return readyPromise;
    }

    root.BayanPreUpdateBackupGate = {
        version: TARGET_VERSION,
        state: state,
        ready: ready,
        _runForTest: run,
        _resetForTest: function () {
            readyPromise = null;
            state.status = 'pending';
            state.result = null;
            state.error = null;
        }
    };

    // ابدأ فوراً عند تحميل الملف، قبل DOMContentLoaded وتهيئة SQLite.
    ready().catch(function () { });
})(typeof window !== 'undefined' ? window : globalThis);
