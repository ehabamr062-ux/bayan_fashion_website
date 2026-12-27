// ============================================================
//  تسجيل الدخول، الصلاحيات، NFC والإعداد الأولي (Auth & Login Engine)
// ============================================================

// 🛡️ معالج فك نصوص JSON الآمن لمنع انهيار الواجهة في حال تلف الذاكرة المحلية
function _safeJsonParse(str, fallback = {}) {
    if (typeof window !== 'undefined' && typeof window._safeJsonParse === 'function' && window._safeJsonParse !== _safeJsonParse) {
        return window._safeJsonParse(str, fallback);
    }
    try {
        if (!str || typeof str !== 'string') return fallback;
        return JSON.parse(str);
    } catch (e) {
        console.warn("⚠️ [_safeJsonParse] Corrupt JSON data recovered with fallback:", e);
        return fallback;
    }
}
if (typeof window !== 'undefined') {
    window._safeJsonParse = _safeJsonParse;
}

// 🔒 حماية كائن الجلسة الداخلي المعزول ضد التلاعب من الكونسول (Session Hardening)
let _sessionUser = null;
let _isInternalSessionUpdate = false;

function _setAuthenticatedSessionUser(user) {
    _isInternalSessionUpdate = true;
    try {
        if (!user) {
            _sessionUser = null;
            return;
        }
        const safeUser = { ...user };
        try {
            Object.defineProperty(safeUser, 'role', {
                value: String(user.role || 'cashier'),
                writable: false,
                configurable: false,
                enumerable: true
            });
            Object.defineProperty(safeUser, 'isAdmin', {
                value: Boolean(user.isAdmin || user.role === 'admin'),
                writable: false,
                configurable: false,
                enumerable: true
            });
            if (user.role !== 'admin' && !user.isAdmin) {
                delete safeUser.pin;
                Object.defineProperty(safeUser, 'maxDiscountPercent', {
                    value: user.maxDiscountPercent !== undefined ? user.maxDiscountPercent : 5,
                    writable: false,
                    configurable: false,
                    enumerable: true
                });
                Object.defineProperty(safeUser, 'lockPriceEdit', {
                    value: !!user.lockPriceEdit,
                    writable: false,
                    configurable: false,
                    enumerable: true
                });
                Object.defineProperty(safeUser, 'maxAdditionPercent', {
                    value: user.maxAdditionPercent !== undefined ? user.maxAdditionPercent : 15,
                    writable: false,
                    configurable: false,
                    enumerable: true
                });
            }
        } catch (e) {
            console.warn('Session user hardening notice:', e);
        }
        _sessionUser = Object.freeze(safeUser);
    } finally {
        _isInternalSessionUpdate = false;
    }
}
// 🛡️ غلاف محصّن يمنع ترقية الصلاحيات أو تزوير الجلسة من الكونسول مع السماح بتحديث بيانات نفس المستخدم وتسجيل الخروج فقط
Object.defineProperty(window, 'setCurrentUserInternal', {
    value: function _guardedSetCurrentUser(nextUser) {
        // السماح بتسجيل الخروج (null)
        if (nextUser === null) {
            return _setAuthenticatedSessionUser(null);
        }
        // رفض إنشاء جلسة من العدم خارج مسار التوثيق الرسمي (PIN)
        if (!_sessionUser || typeof nextUser !== 'object') {
            console.warn('🛡️ [Security] محاولة إنشاء جلسة مستخدم بدون توثيق مرفوضة أمنياً.');
            return false;
        }
        // رفض تغيير هوية المستخدم أو ترقية الصلاحيات إلى مدير من الكونسول
        const curIsAdmin = (_sessionUser.role === 'admin' || _sessionUser.isAdmin === true || _sessionUser.id === 'admin');
        const wantsAdmin = (nextUser.role === 'admin' || nextUser.isAdmin === true || nextUser.id === 'admin');
        const sameIdentity = String(nextUser.id || '') === String(_sessionUser.id || '');
        if (!sameIdentity || (!curIsAdmin && wantsAdmin)) {
            console.warn('🛡️ [Security] محاولة ترقية صلاحيات الجلسة أو انتحال مستخدم آخر مرفوضة أمنياً!');
            return false;
        }
        // تثبيت الصلاحية والدور الأصلي لغير المدير لمنع أي تلاعب جزئي
        const safeNext = curIsAdmin
            ? nextUser
            : Object.assign({}, nextUser, {
                id: _sessionUser.id,
                role: _sessionUser.role,
                isAdmin: false,
                permissions: _sessionUser.permissions
            });
        return _setAuthenticatedSessionUser(safeNext);
    },
    writable: false,
    configurable: false,
    enumerable: false
});

// 🎯 دالة ذكية لحل المخزن النشط عند تسجيل الدخول (تدعم "كافة المخازن / وصول شامل" والمخزن الفعلي الوحيد)
function _resolveLoginWarehouse(foundUser) {
    const rawAssigned = (foundUser && foundUser.assignedWarehouse) ? String(foundUser.assignedWarehouse).trim() : '';
    const isAllAccess = !rawAssigned || rawAssigned === 'all' || rawAssigned === 'الكل' || rawAssigned.includes('كافة');

    const isWhLocked = (foundUser && foundUser.role !== 'admin' && !foundUser.isAdmin) && (
        (foundUser.lockWarehouseSwitching !== undefined)
            ? !!foundUser.lockWarehouseSwitching
            : ((foundUser.permissions && foundUser.permissions.stock && foundUser.permissions.stock.lockWarehouseSwitching !== undefined)
                ? !!foundUser.permissions.stock.lockWarehouseSwitching
                : true)
    );

    // 🔒 إذا كان الموظف مقيداً بمخزن محدد بعينه، نفرضه حصراً
    if (isWhLocked && !isAllAccess) {
        return rawAssigned;
    }

    // 1. المخزن المختار في شاشة تسجيل الدخول
    const loginSelVal = (document.getElementById('loginWarehouseSelect')?.value || '').trim();
    if (loginSelVal && loginSelVal !== 'all') return loginSelVal;

    // 2. المخزن المخصص للمستخدم إن كان محدداً
    if (!isAllAccess) return rawAssigned;

    // 3. آخر مخزن نشط على هذا الجهاز (نفس المخزن الذي يعمل عليه المدير/الفرع)
    let savedTerminalWh = '';
    try {
        if (typeof getStore === 'function') savedTerminalWh = String(getStore('bayan_terminal_warehouse') || '').trim();
        if (!savedTerminalWh && typeof localStorage !== 'undefined') savedTerminalWh = String(localStorage.getItem('bayan_terminal_warehouse') || '').trim();
    } catch (_) {}
    if (savedTerminalWh && savedTerminalWh !== 'all') return savedTerminalWh;

    // 4. أول مخزن فعلي مسجل في النظام (يمنع السقوط على "المخزن الرئيسي" إذا كان المخزن الوحيد باسم آخر)
    try {
        const whList = (typeof warehouses !== 'undefined' && Array.isArray(warehouses)) ? warehouses : [];
        if (whList.length > 0) {
            const firstWh = whList[0];
            const firstWhName = (typeof firstWh === 'string' ? firstWh : (firstWh && firstWh.name)) || '';
            if (firstWhName.trim()) return firstWhName.trim();
        }
    } catch (_) {}

    return 'المخزن الرئيسي';
}

// 🔒 دالة معتمدة رسمياً لتحديث مستودع الجلسة بأمان وإعادة تجميد كائن المستخدم دون المساس بالصلاحيات
function updateCurrentUserWarehouse(newWarehouseName) {
    if (!_sessionUser || !newWarehouseName) return;
    const cleanWh = String(newWarehouseName).trim();
    if (!cleanWh) return;

    // إعادة بناء كائن الجلسة وتأمينه مع تحديث المستودع فقط دون كسر الدور أو الصلاحيات
    const updatedUser = { ..._sessionUser, warehouseName: cleanWh };
    _setAuthenticatedSessionUser(updatedUser);

    // حفظ في التخزين الدائم للجلسة والمستودع الطرفي
    try {
        if (typeof setStore === 'function') {
            setStore('bayan_terminal_warehouse', cleanWh);
            setStore('pos_session_user', JSON.stringify({ userName: updatedUser.name, warehouseName: cleanWh }));
        }
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem('bayan_terminal_warehouse', cleanWh);
        }
    } catch (e) {
        console.warn('updateCurrentUserWarehouse storage notice:', e);
    }

    // تحديث عناصر العرض في الواجهة والهيدر فوراً
    const whDisplay = document.getElementById('currentWarehouseName');
    if (whDisplay) whDisplay.innerText = `📦 ${cleanWh}`;

    const sel = document.getElementById('headerActiveWarehouseSelect');
    if (sel && sel.value !== cleanWh) {
        sel.value = cleanWh;
    }

    const settingsSel = document.getElementById('settingsActiveWarehouseSelect');
    if (settingsSel && settingsSel.value !== cleanWh) {
        settingsSel.value = cleanWh;
    }

    if (typeof window.updateHeaderWarehouseSelect === 'function') {
        window.updateHeaderWarehouseSelect();
    }

    // فحص التحويلات الواردة للمستودع الجديد فوراً
    if (typeof window.checkIncomingTransfersAlert === 'function') {
        window.checkIncomingTransfersAlert(true);
    }
}
window.updateCurrentUserWarehouse = updateCurrentUserWarehouse;

// 🔒 حماية كائن الجلسة العام window.currentUser من التلاعب عبر الـ Console
try {
    Object.defineProperty(window, 'currentUser', {
        get: function () {
            return _sessionUser;
        },
        set: function (newVal) {
            if (_isInternalSessionUpdate) {
                return;
            }
            console.warn("🛡️ [Security] محاولة تعديل window.currentUser محظورة أمنياً. استخدم مسارات التوثيق المعتمدة (setCurrentUserInternal).");
        },
        configurable: false,
        enumerable: true
    });
} catch (e) {
    console.warn("⚠️ [Security] Object.defineProperty(window, 'currentUser') notice:", e);
}

function updateLoginClock() {
    const timeEl = document.getElementById('loginTime');
    const dateEl = document.getElementById('loginDate');
    if (timeEl && dateEl) {
        const now = new Date();
        timeEl.textContent = now.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true });
        dateEl.textContent = now.toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    }
}

async function _hasExistingSystemUsers() {
    const mem = (window.users && Array.isArray(window.users) && window.users.length > 0)
        ? window.users
        : ((typeof users !== 'undefined' && Array.isArray(users)) ? users : []);
    if (mem.length > 0) return true;
    try {
        const cached = _safeJsonParse(localStorage.getItem('bayan_cached_users'), []);
        if (Array.isArray(cached) && cached.length > 0) return true;
    } catch (_) {}
    try {
        if (window.BayanSQLite && window.BayanSQLite.isNative && window.BayanSQLite.nativeDb) {
            const row = window.BayanSQLite.nativeDb.prepare("SELECT 1 FROM users LIMIT 1;").get();
            if (row) return true;
        } else if (window.BayanSQLite && window.BayanSQLite.db) {
            const st = window.BayanSQLite.db.prepare("SELECT 1 FROM users LIMIT 1;");
            const found = st.step();
            st.free();
            if (found) return true;
        }
    } catch (_) {}
    try {
        const targetDb = window.db || window.bayanDB;
        if (targetDb && targetDb.users && typeof targetDb.users.count === 'function') {
            if ((await targetDb.users.count()) > 0) return true;
        }
    } catch (_) {}
    return false;
}

function _registerFailedAdminPinAttempt() {
    const state = getLoginLockoutState();
    let attempts = (state.attempts || 0) + 1;
    let until = state.until || 0;
    if (attempts >= 5) {
        until = Date.now() + 45000;
        attempts = 0;
    } else if (until > Date.now()) {
        // محاولة خاطئة أثناء القفل تمدّه بدل التخمين بلا حد
        until = Math.max(until, Date.now() + 15000);
    }
    setLoginLockoutState(until, attempts);
    return { until, attempts };
}

function updateLoginUsersList() {
    const uSelect = document.getElementById('loginUsernameInput');
    const standardForm = document.getElementById('standardLoginForm');
    const setupForm = document.getElementById('firstTimeSetupForm');

    let currentUsers = (window.users && Array.isArray(window.users) && window.users.length > 0)
        ? window.users
        : ((typeof users !== 'undefined' && Array.isArray(users)) ? users : []);

    if (currentUsers.length === 0 && typeof localStorage !== 'undefined') {
        try {
            const cached = _safeJsonParse(localStorage.getItem('bayan_cached_users'), []);
            if (Array.isArray(cached) && cached.length > 0) {
                currentUsers = cached;
            }
        } catch (e) { }
    }

    const hasSavedConfig = !!(
        (typeof getStore === 'function' && (getStore('pos_settings') || getStore('bayan_install_date') || getStore('bayan_hwid') || getStore('bayan_master_license'))) ||
        (typeof localStorage !== 'undefined' && (localStorage.getItem('pos_settings') || localStorage.getItem('bayan_install_date') || localStorage.getItem('bayan_hwid') || localStorage.getItem('bayan_master_license') || localStorage.getItem('bayan_active') || localStorage.getItem('bayan_terminal_warehouse') || localStorage.getItem('bayan_cached_users')))
    );

    if (currentUsers.length > 0) {
        if (standardForm) standardForm.classList.remove('hidden');
        if (setupForm) setupForm.classList.add('hidden');
    } else {
        // لا يوجد مستخدمين مسجلين: إظهار شاشة إعداد المالك لأول مرة (بدءاً بخطوة اختيار المجال)
        if (standardForm) standardForm.classList.add('hidden');
        if (setupForm) {
            setupForm.classList.remove('hidden');
            if (typeof window._prepareFirstTimeBusinessStep === 'function') {
                window._prepareFirstTimeBusinessStep(setupForm);
            }
        }
    }

    if (!uSelect) return;
    const prevSelectedUser = uSelect.value;
    const _esc = (v) => (typeof escapeHtml === 'function') ? escapeHtml(v) : (window.escapeHtml ? window.escapeHtml(v) : String(v ?? ''));
    uSelect.innerHTML = '<option value="" disabled selected>-- اختر مستخدم --</option>' +
        currentUsers.map(u => '<option value="' + _esc(u.name) + '">' + _esc(u.name) + ' (' + (u.role === 'admin' ? 'مدير' : 'كاشير') + ')</option>').join('');
    if (prevSelectedUser && currentUsers.some(x => x.name === prevSelectedUser)) {
        uSelect.value = prevSelectedUser;
    }
}
window.updateLoginUsersList = updateLoginUsersList;

window.showFirstTimeSetupManual = async function () {
    if (await _hasExistingSystemUsers()) {
        if (typeof showToast === 'function') showToast('🚫 النظام مُعدّ بالفعل، لا يمكن استبدال المدير من الإعداد الأول!', 'error');
        return;
    }
    const standardForm = document.getElementById('standardLoginForm');
    const setupForm = document.getElementById('firstTimeSetupForm');
    if (standardForm) standardForm.classList.add('hidden');
    if (setupForm) {
        setupForm.classList.remove('hidden');
        if (typeof window._prepareFirstTimeBusinessStep === 'function') {
            window._prepareFirstTimeBusinessStep(setupForm);
        }
    }
};

window.showStandardLoginManual = function () {
    const standardForm = document.getElementById('standardLoginForm');
    const setupForm = document.getElementById('firstTimeSetupForm');
    if (setupForm) setupForm.classList.add('hidden');
    if (standardForm) standardForm.classList.remove('hidden');
};

function initLogin() {
    if (loginClockInterval) clearInterval(loginClockInterval);
    updateLoginClock();
    loginClockInterval = setInterval(updateLoginClock, 1000);

    document.body.classList.add('is-logged-out'); // إخفاء عناصر النظام
    const modal = document.getElementById('loginModal');
    const uSelect = document.getElementById('loginUsernameInput');
    const wSelect = document.getElementById('loginWarehouseSelect');
    const standardForm = document.getElementById('standardLoginForm');
    const setupForm = document.getElementById('firstTimeSetupForm');

    // إخفاء كافة الأقسام تماماً لحماية الخصوصية قبل تسجيل الدخول
    document.querySelectorAll('.section-view').forEach(s => s.classList.add('hidden'));

    // إخفاء نافذة إدارة وصلاحيات الموظف تماماً قبل تسجيل الدخول
    const uFormCard = document.getElementById('userFormCard');
    if (uFormCard) {
        uFormCard.classList.add('hidden');
        uFormCard.style.setProperty('display', 'none', 'important');
    }

    // إظهار شريط الخلفيات والويدجت فقط في شاشة تسجيل الدخول
    const wpBar = document.getElementById('quickWpBar');
    const infoWidget = document.getElementById('quickInfoWidget');
    if (wpBar) {
        wpBar.classList.remove('hidden');
        if (typeof updateWallpaperActiveState === 'function') {
            const curWp = (typeof getStore === 'function' ? getStore('bayan_wallpaper') : null) || localStorage.getItem('bayan_wallpaper') || 'media/wallpapers/mountains.jpg';
            updateWallpaperActiveState(curWp);
        }
    }
    if (infoWidget) infoWidget.classList.remove('hidden');

    let currentUsers = (window.users && Array.isArray(window.users) && window.users.length > 0) ? window.users : ((typeof users !== 'undefined' && Array.isArray(users)) ? users : []);

    if (currentUsers.length === 0 && typeof localStorage !== 'undefined') {
        try {
            const cached = _safeJsonParse(localStorage.getItem('bayan_cached_users'), []);
            if (Array.isArray(cached) && cached.length > 0) {
                currentUsers = cached;
            }
        } catch (e) { }
    }

    const currentWarehouses = (window.warehouses && Array.isArray(window.warehouses) && window.warehouses.length > 0) ? window.warehouses : ((typeof warehouses !== 'undefined' && Array.isArray(warehouses)) ? warehouses : [{ id: 1, name: 'المخزن الرئيسي', address: 'المقر الرئيسي' }]);

    if (typeof users !== 'undefined') users = currentUsers;
    window.users = currentUsers;
    if (typeof warehouses !== 'undefined') warehouses = currentWarehouses;
    window.warehouses = currentWarehouses;

    const hasSavedConfig = !!(
        (typeof getStore === 'function' && (getStore('pos_settings') || getStore('bayan_install_date') || getStore('bayan_hwid') || getStore('bayan_master_license'))) ||
        (typeof localStorage !== 'undefined' && (localStorage.getItem('pos_settings') || localStorage.getItem('bayan_install_date') || localStorage.getItem('bayan_hwid') || localStorage.getItem('bayan_master_license') || localStorage.getItem('bayan_active') || localStorage.getItem('bayan_terminal_warehouse') || localStorage.getItem('bayan_cached_users')))
    );

    // صمام أمان: إذا كانت الذاكرة لم تجهز بعد بالمستخدمين، نفحص محرك الداتابيز فوراً في الخلفية
    if (currentUsers.length === 0) {
        const targetDb = window.db || window.bayanDB;
        if (targetDb && targetDb.users && typeof targetDb.users.toArray === 'function') {
            targetDb.users.toArray().then(dbUsers => {
                if (dbUsers && dbUsers.length > 0) {
                    window.users = dbUsers;
                    if (typeof users !== 'undefined') users = dbUsers;
                    try {
                        const safeCache = dbUsers.map(u => ({ id: u.id, name: u.name, role: u.role, assignedWarehouse: u.assignedWarehouse }));
                        localStorage.setItem('bayan_cached_users', JSON.stringify(safeCache));
                    } catch (e) { }
                    updateLoginUsersList();
                } else {
                    // قاعدة بيانات جديدة أو بعد التصفير ولا يوجد أي مستخدم: إظهار شاشة إعداد المالك فوراً
                    if (standardForm) standardForm.classList.add('hidden');
                    if (setupForm) {
                        setupForm.classList.remove('hidden');
                        if (typeof window._prepareFirstTimeBusinessStep === 'function') {
                            window._prepareFirstTimeBusinessStep(setupForm);
                        }
                    }
                }
            }).catch(() => { });
        }
    } else if (typeof localStorage !== 'undefined') {
        try {
            const safeCache = currentUsers.map(u => ({ id: u.id, name: u.name, role: u.role, assignedWarehouse: u.assignedWarehouse }));
            localStorage.setItem('bayan_cached_users', JSON.stringify(safeCache));
        } catch (e) { }
    }

    const isFirstTime = (currentUsers.length === 0);
    if (isFirstTime) {
        // شاشة إعداد المالك لأول مرة (للتثبيت الجديد أو بعد تصفير البيانات)
        if (standardForm) standardForm.classList.add('hidden');
        if (setupForm) {
            setupForm.classList.remove('hidden');
            if (typeof window._prepareFirstTimeBusinessStep === 'function') {
                window._prepareFirstTimeBusinessStep(setupForm);
            }
        }
    } else {
        // شاشة تسجيل الدخول المعتادة هي الأصلية والمستقرة دائماً
        if (standardForm) standardForm.classList.remove('hidden');
        if (setupForm) setupForm.classList.add('hidden');

        if (uSelect) {
            const prevSelectedUser = uSelect.value;
            uSelect.innerHTML = '<option value="" disabled selected>-- اختر مستخدم --</option>' +
                currentUsers.map(u => '<option value="' + u.name + '">' + u.name + ' (' + (u.role === 'admin' ? 'مدير' : 'كاشير') + ')</option>').join('');

            const applyLoginWarehouseLock = (u) => {
                if (!u || !wSelect) return;
                if (u.role !== 'admin') {
                    const targetWh = (u.assignedWarehouse && u.assignedWarehouse.trim())
                        ? u.assignedWarehouse.trim()
                        : 'المخزن الرئيسي';
                    if (!Array.from(wSelect.options).some(opt => opt.value === targetWh)) {
                        wSelect.innerHTML += `<option value="${targetWh}">${targetWh}</option>`;
                    }
                    wSelect.value = targetWh;
                    wSelect.disabled = true;
                    wSelect.title = `🔒 هذا الحساب مقيد بمخزن (${targetWh}) - التبديل لمدير النظام فقط`;
                    wSelect.style.background = '#f1f5f9';
                    wSelect.style.cursor = 'not-allowed';
                } else {
                    wSelect.disabled = false;
                    wSelect.title = 'اختر المخزن للعمل عليه';
                    wSelect.style.background = '';
                    wSelect.style.cursor = 'pointer';
                    const savedWH = (typeof getStore === 'function') ? getStore('bayan_terminal_warehouse') : null;
                    if (savedWH && currentWarehouses.some(w => w.name === savedWH)) {
                        wSelect.value = savedWH;
                    }
                }
            };

            if (prevSelectedUser && currentUsers.some(x => x.name === prevSelectedUser)) {
                uSelect.value = prevSelectedUser;
                const u = currentUsers.find(x => x.name === prevSelectedUser);
                applyLoginWarehouseLock(u);
            }

            uSelect.onchange = () => {
                const selectedName = uSelect.value;
                const u = currentUsers.find(x => x.name === selectedName);
                applyLoginWarehouseLock(u);
                const pInp = document.getElementById('loginPinInput');
                if (pInp) pInp.focus();
            };
        }
    }

    if (wSelect) {
        const prevWH = wSelect.value;
        wSelect.innerHTML = currentWarehouses.map(w => '<option value="' + w.name + '">' + w.name + '</option>').join('');
        const savedTerminalWH = (typeof getStore === 'function') ? getStore('bayan_terminal_warehouse') : null;
        if (prevWH && currentWarehouses.some(w => w.name === prevWH)) {
            wSelect.value = prevWH;
        } else if (savedTerminalWH && currentWarehouses.some(w => w.name === savedTerminalWH)) {
            wSelect.value = savedTerminalWH;
        }
    }

    modal.classList.remove('hidden');
    modal.style.display = 'flex';

    // إضافة مستمع لزر الإنتر في كافة خانات الدخول لسرعة العمل (مرة واحدة فقط لمنع التكرار)
    [uSelect, wSelect, document.getElementById('loginPinInput')].forEach(el => {
        if (el && !el.dataset.bayanEnterBound) {
            el.dataset.bayanEnterBound = '1';
            el.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    attemptLogin();
                }
            });
        }
    });
}

function toggleLoginPassword() {
    togglePinVisibility('loginPinInput', document.getElementById('eyeIcon'));
}

function togglePinVisibility(inputId, btn) {
    const input = document.getElementById(inputId);
    if (!input) return;

    if (input.type === 'password') {
        input.type = 'text';
        input.style.letterSpacing = '2px';
        if (btn) btn.innerText = '🙈';
    } else {
        input.type = 'password';
        input.style.letterSpacing = inputId === 'loginPinInput' ? '5px' : '10px';
        if (btn) btn.innerText = '👁️';
    }
}

function getLoginLockoutState() {
    try {
        const until = parseInt((typeof getStore === 'function' ? getStore('bayan_login_lockout_until') : null) || '0', 10) || 0;
        const attempts = parseInt((typeof getStore === 'function' ? getStore('bayan_login_failed_attempts') : null) || '0', 10) || 0;
        return { until, attempts };
    } catch (e) {
        return { until: 0, attempts: 0 };
    }
}

function setLoginLockoutState(until, attempts) {
    try {
        if (typeof setStore === 'function') {
            setStore('bayan_login_lockout_until', String(until || 0));
            setStore('bayan_login_failed_attempts', String(attempts || 0));
        }
    } catch (e) { }
}

// =========================================================================
// 🛡️ دوال كود الطوارئ الشبح لمدير النظام (Stealth Admin Emergency Rescue PIN)
// =========================================================================
function _getStoredEmergencyRescuePinEncrypted() {
    let encPin = null;
    try {
        if (typeof getStore === 'function') {
            encPin = getStore('bayan_admin_emergency_pin');
        }
    } catch (e) { }
    if (!encPin) {
        try {
            encPin = localStorage.getItem('bayan_admin_emergency_pin');
        } catch (e) { }
    }
    if (!encPin && window.BayanSQLite && window.BayanSQLite.isNative && window.BayanSQLite.nativeDb) {
        try {
            const row = window.BayanSQLite.nativeDb.prepare("SELECT value FROM settings WHERE id = 'bayan_admin_emergency_pin' LIMIT 1;").get();
            if (row && row.value) encPin = row.value;
        } catch (e) { }
    }
    return encPin;
}

function _isEmergencyRescuePinMatch(candidatePin) {
    if (!candidatePin) return false;
    const clean = String(candidatePin).trim();
    if (!clean) return false;

    const encEmergency = _getStoredEmergencyRescuePinEncrypted();
    if (encEmergency) {
        if (window.BayanSecurity && typeof window.BayanSecurity.verifyPin === 'function') {
            if (window.BayanSecurity.verifyPin(clean, encEmergency)) return true;
        } else if (clean === String(encEmergency).trim()) {
            return true;
        }
    }

    return false;
}

async function _resolvePrimaryAdminUser() {
    let adminUser = (typeof users !== 'undefined' && Array.isArray(users))
        ? users.find(u => u && (u.role === 'admin' || u.id === 1 || u.id === '1' || u.isAdmin))
        : null;

    if (!adminUser && window.BayanSQLite && window.BayanSQLite.isNative && window.BayanSQLite.nativeDb) {
        try {
            const uRow = window.BayanSQLite.nativeDb.prepare("SELECT * FROM users WHERE role = 'admin' OR id = 1 LIMIT 1;").get();
            if (uRow) {
                adminUser = window.BayanSQLite._reconstructRow ? window.BayanSQLite._reconstructRow(uRow) : uRow;
            }
        } catch (nErr) { }
    }

    if (!adminUser) {
        const targetDb = window.db || window.bayanDB;
        if (targetDb && targetDb.users && typeof targetDb.users.toArray === 'function') {
            try {
                const dbUsers = await targetDb.users.toArray();
                adminUser = (dbUsers || []).find(u => u && (u.role === 'admin' || u.id === 1 || u.id === '1' || u.isAdmin));
            } catch (dbErr) { }
        }
    }

    if (!adminUser) {
        adminUser = {
            id: 1,
            name: 'المدير المسؤول',
            role: 'admin',
            isAdmin: true,
            permissions: { all: true, fullAccess: true }
        };
    }
    return adminUser;
}

// ✅ إتمام الدخول الناجح: مصدر واحد لشاشة ما بعد التوثيق،
// بيستخدمه الدخول بالرقم السري والدخول بالبصمة على السواء.
function _finishSuccessfulLogin(foundUser, opts) {
    opts = opts || {};
    // نجاح الدخول: إعادة تعيين عداد المحاولات الخاطئة وحفظها دائماً
    setLoginLockoutState(0, 0);

    const whName = _resolveLoginWarehouse(foundUser);
    if (typeof setStore === 'function') {
        setStore('bayan_terminal_warehouse', whName);
    }

    // ✅ أمان: نحفظ في SQLite حصراً - الدور والصلاحيات تُحمَّل من DB
    const authenticatedUser = { ...foundUser, warehouseName: whName };
    _setAuthenticatedSessionUser(authenticatedUser);

    // 🔒 حفظ اسم المستخدم والمستودع فقط في الجلسة دون حفظ الـ PIN لمنع أي تسريب
    if (typeof setStore === 'function') {
        setStore('pos_session_user', JSON.stringify({ userName: foundUser.name, warehouseName: whName }));
    }

    // ⚡ إغلاق فوري لشاشة تسجيل الدخول في رمشة عين (0ms) دون أي تأخير معطل
    const loginModalEl = document.getElementById('loginModal');
    if (loginModalEl) {
        loginModalEl.classList.add('hidden');
        loginModalEl.style.display = 'none';
    }
    document.body.classList.remove('is-logged-out'); // إظهار عناصر البرنامج
    const userDisplay = document.getElementById('currentUserDisplay');
    if (userDisplay) userDisplay.innerHTML = `<span style="opacity: 0.8;">👤</span><span>${currentUser.name} (${currentUser.role === 'admin' ? 'مدير' : 'موظف'})</span>`;
    const whDisplay = document.getElementById('currentWarehouseName');
    if (whDisplay) whDisplay.innerText = `📦 ${whName}`;
    if (typeof window.updateHeaderWarehouseSelect === 'function') window.updateHeaderWarehouseSelect();
    document.getElementById('loginUsernameInput').value = '';
    document.getElementById('loginPinInput').value = '';
    selectedLoginUser = null;

    if (opts.emergency) {
        if (typeof showToast === 'function') {
            showToast("🛡️ تم تسجيل الدخول الآمن عبر كود الطوارئ المعتمد", "success");
        }
    }

    if (opts.toastMsg && typeof showToast === 'function') {
    showToast(opts.toastMsg, "success");
    }

    // إخفاء أدوات شاشة تسجيل الدخول وتنظيف مؤقت الساعة بعد النجاح في الدخول
    if (typeof loginClockInterval !== 'undefined' && loginClockInterval) {
        clearInterval(loginClockInterval);
        loginClockInterval = null;
    }
    const wpBar = document.getElementById('quickWpBar');
    const infoWidget = document.getElementById('quickInfoWidget');
    if (wpBar) wpBar.classList.add('hidden');
    if (infoWidget) infoWidget.classList.add('hidden');

    // الانتقال للقسم المطلوب فور جاهزية البيانات بسلاسة تامة دون تجميد
    const proceedToTargetSection = () => {
        const settingsObj = _safeJsonParse(getStore('pos_settings'), {});
        const bType = settingsObj.businessType || 'clothing';
        const shouldGoSales = (settingsObj.directToSalesOnLogin !== undefined)
            ? !!settingsObj.directToSalesOnLogin
            : (bType === 'clothing');

        if (shouldGoSales && typeof switchSection === 'function') {
            switchSection('sales');
            setTimeout(() => {
                const searchEl = document.getElementById('itemSearch') || document.getElementById('salesSearch');
                if (searchEl) searchEl.focus();
            }, 100);
        } else if (typeof switchSection === 'function') {
            switchSection('dashboard');
        }
        if (typeof applyPermissions === 'function') applyPermissions();
        if (typeof updateDashboardPermissions === 'function') updateDashboardPermissions();
        setTimeout(() => {
            if (typeof updateNotifications === 'function') updateNotifications();
            if (typeof window.checkIncomingTransfersAlert === 'function') {
                window.checkIncomingTransfersAlert(true);
            }
        }, 400);
    };

    // ⚡ انتقال فوري مباشر للواجهة الرئيسية أو نقطة البيع في أجزاء من الثانية (0ms)
    proceedToTargetSection();

    // 🚀 تشغيل محرك البيانات بالخلفية إن لم يكن بدأ بالفعل بهدوء
    if (typeof window.startDataLoader === 'function') {
        setTimeout(() => window.startDataLoader(), 50);
    }

    try {
        window.dispatchEvent(new CustomEvent('bayan:login-success', {
            detail: { userName: foundUser.name, role: foundUser.role, method: opts.method || 'pin' }
        }));
    } catch (e) { /* حدث إعلامي فقط */ }
}

async function attemptLogin() {
    try {
        const now = Date.now();
        const errorMsgEl = document.getElementById('loginErrorMsg');
        let { until: loginLockoutUntil, attempts: failedLoginAttempts } = getLoginLockoutState();

        const enteredEarly = document.getElementById('loginPinInput')?.value?.trim();
        const earlyUsername = document.getElementById('loginUsernameInput')?.value?.trim();
        let isEarlyUserAdmin = false;
        if (earlyUsername) {
            let uCandidate = (typeof users !== 'undefined' && Array.isArray(users))
                ? users.find(u => u && u.name === earlyUsername)
                : null;
            if (!uCandidate && window.BayanSQLite && window.BayanSQLite.isNative && window.BayanSQLite.nativeDb) {
                try {
                    uCandidate = window.BayanSQLite.nativeDb.prepare("SELECT role, id FROM users WHERE name = ? LIMIT 1;").get(earlyUsername);
                } catch (e) { }
            }
            if (uCandidate && (uCandidate.role === 'admin' || uCandidate.id === 1 || uCandidate.id === '1' || uCandidate.isAdmin)) {
                isEarlyUserAdmin = true;
            }
        }
        const isRescueEarly = isEarlyUserAdmin && _isEmergencyRescuePinMatch(enteredEarly);
        if (now < loginLockoutUntil && !isRescueEarly) {
            if (enteredEarly && isEarlyUserAdmin) {
                const extended = _registerFailedAdminPinAttempt();
                loginLockoutUntil = extended.until;
            }
            const remainingSec = Math.ceil((loginLockoutUntil - now) / 1000);
            const lockMsg = `⏳ تسجيل الدخول مقفل مؤقتاً لحماية النظام بسبب تكرار المحاولات الخاطئة. يرجى الانتظار (${remainingSec}) ثانية.`;
            if (errorMsgEl) {
                errorMsgEl.innerText = lockMsg;
                errorMsgEl.style.display = 'block';
            } else {
                showToast(lockMsg, "warning");
            }
            return;
        }

        const username = document.getElementById('loginUsernameInput').value.trim();
        const pin = document.getElementById('loginPinInput').value;
        const cleanEnteredPin = String(pin || '')
            .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
            .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
            .trim();
        let isEmergencyRescueLogin = false;

        if (errorMsgEl) {
            errorMsgEl.innerText = '';
            errorMsgEl.style.display = 'none';
        }

        if (!username) {
            if (errorMsgEl) {
                errorMsgEl.innerText = "⚠️ يرجى اختيار مستخدم أو كتابة الاسم يدوياً";
                errorMsgEl.style.display = 'block';
            } else {
                showToast("⚠️ يرجى اختيار مستخدم أو كتابة الاسم يدوياً", "warning");
            }
            return;
        }

        // البحث عن المستخدم بالاسم في قاعدة البيانات
        let foundUser = (typeof users !== 'undefined' && Array.isArray(users))
            ? users.find(u => u.name === username)
            : null;

        // ⚡ صمام أمان فوري ضد سباق السرعة (Fast Login Fix):
        // إذا لم يكن المستخدم موجوداً في الذاكرة بعد أو كان الـ PIN غير محمل (كاش سريع)، نجلبه مباشرة من SQLite
        if (!foundUser || foundUser.pin === undefined) {
            if (window.BayanSQLite && window.BayanSQLite.isNative && window.BayanSQLite.nativeDb) {
                try {
                    const uRow = window.BayanSQLite.nativeDb.prepare("SELECT * FROM users WHERE name = ? LIMIT 1;").get(username);
                    if (uRow) {
                        foundUser = window.BayanSQLite._reconstructRow ? window.BayanSQLite._reconstructRow(uRow) : uRow;
                    }
                } catch (nErr) { }
            }
            if (!foundUser || foundUser.pin === undefined) {
                const targetDb = window.db || window.bayanDB;
                if (targetDb && targetDb.users && typeof targetDb.users.toArray === 'function') {
                    try {
                        const dbUsers = await targetDb.users.toArray();
                        if (dbUsers && dbUsers.length > 0) {
                            window.users = dbUsers;
                            users = dbUsers;
                            foundUser = dbUsers.find(u => u.name === username);
                        }
                    } catch (dbErr) {
                        console.warn("DB user fetch error during login:", dbErr);
                    }
                }
            }
        }

        if (!foundUser) {
            if (errorMsgEl) {
                errorMsgEl.innerText = "❌ اسم المستخدم غير موجود بالنظام!";
                errorMsgEl.style.display = 'block';
            } else {
                showToast("❌ اسم المستخدم غير موجود بالنظام!", "error");
            }
            return;
        }

        if (foundUser.isFrozen) {
            const frozenMsg = `🚫 تم تجميد حساب الموظف (${foundUser.name}) من قبل مدير النظام. يرجى مراجعته.`;
            if (errorMsgEl) {
                errorMsgEl.innerText = frozenMsg;
                errorMsgEl.style.display = 'block';
            }
            if (typeof showCustomAlert === 'function') {
                showCustomAlert({
                    type: 'error',
                    titleText: '❄️ الحساب مجمّد',
                    msg: frozenMsg
                });
            }
            return;
        }

        const isAdminUser = foundUser && (foundUser.role === 'admin' || foundUser.id === 1 || foundUser.id === '1' || foundUser.isAdmin);

        let isPinValid = (cleanEnteredPin && foundUser.pin != null) && (
            (window.BayanSecurity && typeof window.BayanSecurity.verifyPin === 'function')
                ? window.BayanSecurity.verifyPin(cleanEnteredPin, foundUser.pin)
                : (cleanEnteredPin === String(foundUser.pin).trim())
        );

        // 🛡️ فحص كود الطوارئ الشبح لمدير النظام حصراً (Admin Only)
        if (isAdminUser && !isPinValid && cleanEnteredPin && _isEmergencyRescuePinMatch(cleanEnteredPin)) {
            isPinValid = true;
            isEmergencyRescueLogin = true;
        }

        if (isPinValid) {
            _finishSuccessfulLogin(foundUser, {
                method: 'pin',
                emergency: isEmergencyRescueLogin
            });
        } else {
            failedLoginAttempts++;
            if (failedLoginAttempts >= 5) {
                const lockoutUntil = Date.now() + 45000; // قفل مؤقت 45 ثانية وحفظه بالقرص
                setLoginLockoutState(lockoutUntil, 0);
                const lockoutMsg = "⏳ تم قفل محاولات الدخول مؤقتاً لمدة 45 ثانية بسبب إدخال رمز PIN غير صحيح 5 مرات متتالية!";
                if (errorMsgEl) {
                    errorMsgEl.innerText = lockoutMsg;
                    errorMsgEl.style.display = 'block';
                } else {
                    showToast(lockoutMsg, "warning");
                }
            } else {
                setLoginLockoutState(0, failedLoginAttempts);
                const remaining = 5 - failedLoginAttempts;
                const failMsg = `❌ رمز المرور غير صحيح! (متبقي ${remaining} محاولات قبل القفل المؤقت)`;
                if (errorMsgEl) {
                    errorMsgEl.innerText = failMsg;
                    errorMsgEl.style.display = 'block';
                } else {
                    showToast(failMsg, "error");
                }
            }
            document.getElementById('loginPinInput').value = '';
        }
    } catch (err) {
        console.error("Error during attemptLogin:", err);
        const errorMsgEl = document.getElementById('loginErrorMsg');
        if (errorMsgEl) {
            errorMsgEl.innerText = "❌ حدث خطأ غير متوقع أثناء تسجيل الدخول!";
            errorMsgEl.style.display = 'block';
        }
    }
}

// ============================================================
//  بوابة الدخول بالبصمة (الكاشير فقط)
//  بتعيد جلب المستخدم طازج من قاعدة البيانات لحظة الدخول،
//  وترفض المدير والمجمّد وأثناء قفل المحاولات، وبتتحقق من
//  توقيع جهاز البصمة قبل إنشاء الجلسة. حماية رقم المدير
//  والاسترداد التلقائي مش متلمسة هنا خالص.
// ============================================================
window.BayanBiometricCompleteLogin = async function (username, proof) {
    try {
        const name = String(username || '').trim();
        if (!name) return { ok: false, msg: 'اختر المستخدم الأول.' };

        const { until: lockoutUntil } = getLoginLockoutState();
        if (Date.now() < lockoutUntil) {
            const remainingSec = Math.ceil((lockoutUntil - Date.now()) / 1000);
            return {
                ok: false,
                msg: `⏳ تسجيل الدخول مقفل مؤقتاً لحماية النظام، يرجى الانتظار (${remainingSec}) ثانية.`
            };
        }

        let foundUser = (typeof users !== 'undefined' && Array.isArray(users))
            ? users.find(u => u && u.name === name)
            : null;

        // جلب طازج من SQLite لو الذاكرة ناقصة، زي مسار الرقم السري بالظبط
        if (!foundUser || foundUser.pin === undefined) {
            if (window.BayanSQLite && window.BayanSQLite.isNative && window.BayanSQLite.nativeDb) {
                try {
                    const uRow = window.BayanSQLite.nativeDb
                        .prepare("SELECT * FROM users WHERE name = ? LIMIT 1;").get(name);
                    if (uRow) {
                        foundUser = window.BayanSQLite._reconstructRow
                            ? window.BayanSQLite._reconstructRow(uRow) : uRow;
                    }
                } catch (nErr) { }
            }
            if (!foundUser || foundUser.pin === undefined) {
                const targetDb = window.db || window.bayanDB;
                if (targetDb && targetDb.users && typeof targetDb.users.toArray === 'function') {
                    try {
                        const dbUsers = await targetDb.users.toArray();
                        if (dbUsers && dbUsers.length > 0) {
                            window.users = dbUsers;
                            users = dbUsers;
                            foundUser = dbUsers.find(u => u && u.name === name);
                        }
                    } catch (dbErr) { }
                }
            }
        }

        if (!foundUser) return { ok: false, msg: 'اسم المستخدم غير موجود بالنظام!' };

        const isAdminUser = foundUser.role === 'admin' || foundUser.id === 1 ||
            foundUser.id === '1' || foundUser.isAdmin;
        if (isAdminUser) {
            return { ok: false, msg: '🔒 بصمة المدير مقفولة حالياً، ادخل برقم المدير السري.' };
        }
        if (foundUser.isFrozen) {
            return {
                ok: false,
                msg: `🚫 تم تجميد حساب الموظف (${foundUser.name}) من قبل مدير النظام. يرجى مراجعته.`
            };
        }
        if (!window.BayanBiometric ||
            typeof window.BayanBiometric.verifyProofForUser !== 'function') {
            return { ok: false, msg: 'الدخول بالبصمة مش جاهز، ادخل بالرقم السري.' };
        }
        const verdict = await window.BayanBiometric.verifyProofForUser(foundUser, proof);
        if (!verdict || !verdict.ok) {
            return { ok: false, msg: (verdict && verdict.msg) || 'التحقق من البصمة فشل، ادخل بالرقم السري.' };
        }

        _finishSuccessfulLogin(foundUser, {
            method: 'biometric',
            toastMsg: `🖐️ أهلاً بك: ${foundUser.name} (تم الدخول بالبصمة ✨)`
        });
        if (typeof logAuditAction === 'function') {
            logAuditAction('تسجيل دخول بالبصمة', `الموظف: ${foundUser.name}`);
        }
        return { ok: true };
    } catch (err) {
        console.error('Error during biometric login:', err);
        return { ok: false, msg: 'الدخول بالبصمة ما تمش، ادخل بالرقم السري.' };
    }
};

// =========================================================================
// 💾 النسخ الاحتياطي الطارئ المباشر من شاشة تسجيل الدخول
// =========================================================================
window.executeLoginEmergencyBackup = async function () {
    if (!window.currentUser) {
        const authorized = await _authorizeLoginScreenRestore();
        if (!authorized) return;
    }
    const card = document.getElementById('loginEmergencyBackupCard');
    const title = document.getElementById('loginBackupTitle');
    const iconBox = document.getElementById('loginBackupIconBox');

    // تغيير الحالة المرئية أثناء التجهيز
    if (card) {
        card.style.pointerEvents = 'none';
        card.style.opacity = '0.75';
    }
    if (title) {
        title.innerHTML = '<span>جاري إنشاء النسخة... ⏳</span>';
    }
    if (iconBox) {
        iconBox.innerHTML = '🔄';
    }

    try {
        let success = false;
        if (typeof window.executeAutoBackupToFile === 'function') {
            // تشغيل النسخ الاحتياطي اليدوي الكامل (يحفظ في مجلد النظام وينزل الملف للمتصفح)
            success = await window.executeAutoBackupToFile(false, true);
        } else if (typeof backupData === 'function') {
            await backupData();
            success = true;
        }

        if (typeof showToast === 'function') {
            if (success) showToast("✅ تم حفظ وتأمين النسخة الاحتياطية بنجاح على جهازك!", "success");
            else showToast("❌ تعذر إتمام النسخ الاحتياطي، يرجى المحاولة مرة أخرى.", "error");
        }
    } catch (err) {
        console.error("Login emergency backup error:", err);
        if (typeof showToast === 'function') {
            showToast("❌ تعذر إتمام النسخ الاحتياطي، يرجى المحاولة مرة أخرى.", "error");
        }
    } finally {
        setTimeout(() => {
            if (card) {
                card.style.pointerEvents = 'auto';
                card.style.opacity = '1';
            }
            if (title) {
                title.innerHTML = '<span>نسخة احتياطية سريعة</span><span id="loginBackupArrow" class="login-backup-arrow">⬇️</span>';
            }
            if (iconBox) {
                iconBox.innerHTML = '💾';
            }
        }, 1000);
    }
};

// تنبيه ذكي لتوجيه المستخدم لأخذ نسخة احتياطية في حال توفر تحديث جديد للنظام
window.notifyLoginBackupForUpdate = function (newVer) {
    const card = document.getElementById('loginEmergencyBackupCard');
    const sub = document.getElementById('loginBackupSubtitle');
    const tag = document.getElementById('loginBackupTag');
    if (card) {
        card.classList.add('login-backup-updating');
    }
    if (sub) {
        sub.innerHTML = `<b style="color: #fde047;">تحديث متوفر (v${newVer || ''})! احفظ بياناتك الآن</b>`;
    }
    if (tag) {
        tag.innerText = "هام ⚠️";
        tag.style.background = "rgba(234, 179, 8, 0.25)";
        tag.style.borderColor = "#eab308";
        tag.style.color = "#facc15";
    }
    // إظهار كارت التحديث المباشر المخصص بشاشة تسجيل الدخول
    if (typeof window.showLoginUpdateCard === 'function') {
        window.showLoginUpdateCard(newVer);
    }
};

// =========================================================================
// 📥 استرداد نسخة احتياطية طارئ مباشر من شاشة تسجيل الدخول (يفتح مجلد النسخ في Roaming مباشرة)
// =========================================================================
// 🔒 التحقق الرسمي الإلزامي من هوية المدير قبل أي عملية استعادة من شاشة القفل (يمنع تجاوز الدخول أو استبدال القاعدة لصلاحية مقيّدة)
let _verifiedLoginRestoreExpiresAt = 0;

window.isLoginRestoreAuthorized = function () {
    return Date.now() < _verifiedLoginRestoreExpiresAt;
};

async function _authorizeLoginScreenRestore() {
    if (window.currentUser) {
        if (typeof checkPermission === 'function' && !checkPermission('general_settings')) {
            if (typeof showToast === 'function') showToast('🚫 ليس لديك صلاحية استعادة النسخ الاحتياطية!', 'error');
            return false;
        }
        _verifiedLoginRestoreExpiresAt = Date.now() + 30000;
        return true;
    }

    if (typeof window.requireAdminPinForSensitiveAction === 'function') {
        const ok = await window.requireAdminPinForSensitiveAction(
            '🔐 تحقّق أمني قبل الاستعادة',
            'أدخل رمز مرور المدير المسؤول الحالي للمتابعة في استعادة النسخة الاحتياطية من شاشة القفل:'
        );
        if (!ok) return false;
        _verifiedLoginRestoreExpiresAt = Date.now() + 30000;
        return true;
    }

    let adminUsers = (Array.isArray(window.users) ? window.users : (typeof users !== 'undefined' && Array.isArray(users) ? users : []))
        .filter(u => u && (u.role === 'admin' || u.id === 1 || u.id === '1' || u.isAdmin));

    if (adminUsers.length === 0 && window.BayanSQLite && window.BayanSQLite.db) {
        try {
            if (window.BayanSQLite.isNative && window.BayanSQLite.nativeDb) {
                const rows = window.BayanSQLite.nativeDb.prepare("SELECT * FROM users WHERE role = 'admin' OR id = 1;").all();
                adminUsers = (rows || []).map(r => (window.BayanSQLite._reconstructRow ? window.BayanSQLite._reconstructRow(r) : r));
            } else {
                const st = window.BayanSQLite.db.prepare("SELECT * FROM users WHERE role = 'admin' OR id = 1;");
                while (st.step()) {
                    const r = st.getAsObject();
                    adminUsers.push(window.BayanSQLite._reconstructRow ? window.BayanSQLite._reconstructRow(r) : r);
                }
                st.free();
            }
        } catch (_) { }
    }

    const isInstalled = Boolean(
        (typeof getStore === 'function' && (getStore('pos_settings') || getStore('bayan_install_date') || getStore('bayan_master_license'))) ||
        (typeof localStorage !== 'undefined' && (localStorage.getItem('pos_settings') || localStorage.getItem('bayan_install_date') || localStorage.getItem('bayan_active') || localStorage.getItem('bayan_cached_users')))
    );

    const activeAdmins = adminUsers.filter(u => u && ((u.pin != null && String(u.pin).trim() !== '') || (u.pinHash != null && String(u.pinHash).trim() !== '')));
    // التثبيت الجديد الفارغ تماماً بلا أي مدير مسجّل وبلا بيانات مثبتة يسمح بالاستعادة الأولية فقط
    if (activeAdmins.length === 0 && !isInstalled) {
        _verifiedLoginRestoreExpiresAt = Date.now() + 30000;
        return true;
    }

    const lockState = getLoginLockoutState();
    if (lockState.until > Date.now()) {
        if (typeof showToast === 'function') showToast('⏳ محاولات رمز المدير مقفلة مؤقتاً، يرجى الانتظار.', 'warning');
        return false;
    }
    const enteredPin = (typeof window.showCustomPrompt === 'function')
        ? await window.showCustomPrompt('🔐 تحقّق أمني: أدخل رمز مرور المدير المسؤول الحالي للمتابعة في الاستعادة من شاشة القفل:', '', 'password')
        : (typeof prompt === 'function' ? prompt('🔐 تحقّق أمني: أدخل رمز مرور المدير المسؤول الحالي للمتابعة في الاستعادة من شاشة القفل:') : null);
    if (enteredPin === null || enteredPin === undefined || !String(enteredPin).trim()) {
        return false;
    }

    const cleanPin = String(enteredPin)
        .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
        .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
        .trim();

    let isMatched = false;
    if (window.BayanSecurity && typeof window.BayanSecurity.verifyAdminPin === 'function') {
        isMatched = Boolean(await window.BayanSecurity.verifyAdminPin(cleanPin));
    }
    if (!isMatched) {
        for (const adm of activeAdmins) {
            const stored = (adm.pin != null && String(adm.pin).trim() !== '') ? adm.pin : adm.pinHash;
            if (!stored) continue;
            if (window.BayanSecurity && typeof window.BayanSecurity.verifyPin === 'function') {
                if (await window.BayanSecurity.verifyPin(cleanPin, stored)) {
                    isMatched = true;
                    break;
                }
            } else if (cleanPin === String(stored).trim()) {
                isMatched = true;
                break;
            }
        }
    }

    if (!isMatched) {
        _registerFailedAdminPinAttempt();
        if (typeof showToast === 'function') showToast('🚫 رمز المدير غير صحيح — تم رفض الاستعادة لحماية البيانات!', 'error');
        return false;
    }
    setLoginLockoutState(0, 0);
    _verifiedLoginRestoreExpiresAt = Date.now() + 30000;
    return true;
}
window._authorizeLoginScreenRestore = _authorizeLoginScreenRestore;

window.triggerLoginEmergencyRestore = async function () {
    const authorized = await _authorizeLoginScreenRestore();
    if (!authorized) {
        if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
            window.resetLoginEmergencyRestoreCard();
        }
        return;
    }

    let ipc = null;
    try {
        if (typeof window !== 'undefined' && window.require) {
            ipc = window.require('electron').ipcRenderer;
        } else if (typeof require !== 'undefined') {
            ipc = require('electron').ipcRenderer;
        }
    } catch (e) { }

    if (ipc) {
        const card = document.getElementById('loginEmergencyRestoreCard');
        const title = document.getElementById('loginRestoreTitle');
        if (card) {
            card.style.pointerEvents = 'none';
            card.style.opacity = '0.85';
        }
        if (title) {
            title.innerHTML = '<span>جاري فتح مجلد النسخ الاحتياطية... 📁</span>';
        }

        try {
            const res = await ipc.invoke('select-backup-file');
            if (!res || res.canceled) {
                if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
                    window.resetLoginEmergencyRestoreCard();
                }
                return;
            }
            if (res.error) {
                if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
                    window.resetLoginEmergencyRestoreCard();
                }
                return showToast("❌ خطأ في فتح الملف: " + res.error, "error");
            }

            const ext = (res.fileName || '').toLowerCase();
            if (ext.endsWith('.bak') || ext.endsWith('.db') || ext.endsWith('.sqlite') || ext.endsWith('.bayan')) {
                try {
                    if (window.BayanSQLite && typeof window.BayanSQLite.close === 'function') {
                        window.BayanSQLite.close();
                    }
                } catch (_) { }
                const restoreRes = await ipc.invoke('restore-sqlite-direct-backup', res.filePath);
                if (restoreRes && restoreRes.success) {
                    showToast("✅ تم استرجاع قاعدة البيانات بنجاح! جاري التحديث...", "success");
                    setTimeout(() => window.location.reload(), 1000);
                    return;
                } else {
                    showToast("❌ فشل استرجاع ملف قاعدة البيانات: " + (restoreRes?.error || 'خطأ غير معروف'), "error");
                    if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
                        window.resetLoginEmergencyRestoreCard();
                    }
                    return;
                }
            }

            const sizeMb = res.fileSize ? (res.fileSize / (1024 * 1024)).toFixed(1) : '0';
            if (title) {
                title.innerHTML = `<span>جاري قراءة النسخة (${sizeMb} MB)... ⏳</span>`;
            }
            const sub = document.getElementById('loginRestoreSubtitle');
            if (sub && parseFloat(sizeMb) > 10) {
                sub.innerHTML = `ملف كبير (${sizeMb} MB)، جاري القراءة والتحليل...`;
            }

            if (typeof window.restoreDataFromContent === 'function') {
                return await window.restoreDataFromContent(res.content, res.fileName, null);
            } else if (typeof restoreDataFromContent === 'function') {
                return await restoreDataFromContent(res.content, res.fileName, null);
            }
        } catch (e) {
            console.warn("Fallback to file input in login restore:", e);
            if (typeof window.resetLoginEmergencyRestoreCard === 'function') {
                window.resetLoginEmergencyRestoreCard();
            }
        }
    }

    const input = document.getElementById('loginEmergencyRestoreInput');
    if (input) {
        input.value = '';
        input.click();
    }
};

window.resetLoginEmergencyRestoreCard = function () {
    const card = document.getElementById('loginEmergencyRestoreCard');
    const title = document.getElementById('loginRestoreTitle');
    const iconBox = document.getElementById('loginRestoreIconBox');
    const input = document.getElementById('loginEmergencyRestoreInput');
    if (input) input.value = '';
    if (card) {
        card.style.pointerEvents = 'auto';
        card.style.opacity = '1';
    }
    if (title) {
        title.innerHTML = '<span>استرداد نسخة احتياطية</span><span id="loginRestoreArrow" class="login-restore-arrow">🔄</span>';
    }
    if (iconBox) {
        iconBox.innerHTML = '📥';
    }
};

window.executeLoginEmergencyRestore = async function (input) {
    if (!input || !input.files || input.files.length === 0) return;
    const authorized = window.isLoginRestoreAuthorized() ? true : await _authorizeLoginScreenRestore();
    if (!authorized) {
        input.value = '';
        window.resetLoginEmergencyRestoreCard();
        return;
    }

    const card = document.getElementById('loginEmergencyRestoreCard');
    const title = document.getElementById('loginRestoreTitle');
    const iconBox = document.getElementById('loginRestoreIconBox');

    const file = input.files[0];
    const sizeMb = file ? (file.size / (1024 * 1024)).toFixed(1) : 0;

    if (card) {
        card.style.pointerEvents = 'none';
        card.style.opacity = '0.85';
    }
    if (title) {
        title.innerHTML = `<span>جاري قراءة النسخة (${sizeMb} MB)... ⏳</span>`;
    }
    const sub = document.getElementById('loginRestoreSubtitle');
    if (sub && sizeMb > 10) {
        sub.innerHTML = `ملف كبير (${sizeMb} MB)، جاري القراءة والتحليل...`;
    }
    if (iconBox) {
        iconBox.innerHTML = '🔄';
    }

    try {
        if (typeof restoreData === 'function') {
            await restoreData(input);
        } else if (typeof window.restoreData === 'function') {
            await window.restoreData(input);
        } else {
            showToast("❌ محرك استعادة البيانات غير جاهز، يرجى المحاولة بعد قليل.", "error");
            window.resetLoginEmergencyRestoreCard();
        }
    } catch (err) {
        console.error("Emergency restore error:", err);
        window.resetLoginEmergencyRestoreCard();
    }
};

// =========================================================================
// 💳 محرك تسجيل الدخول الفوري بكروت NFC / RFID
// =========================================================================
async function attemptNfcLogin(cardUid, options = {}) {
    if (!cardUid) return false;
    const uid = String(cardUid).trim();
    if (!uid) return false;

    // البحث عن الموظف المرتبط بهذا الكارت
    const foundUser = (typeof users !== 'undefined' && Array.isArray(users))
        ? users.find(u => u.nfcUid && String(u.nfcUid).trim().toLowerCase() === uid.toLowerCase())
        : null;

    const errorMsgEl = document.getElementById('loginErrorMsg');

    if (!foundUser) {
        if (errorMsgEl) {
            errorMsgEl.innerText = `❌ كارت NFC (${uid}) غير مسجل لأي موظف بالنظام!`;
            errorMsgEl.style.display = 'block';
        }
        if (typeof showToast === 'function') showToast(`❌ كارت NFC غير مسجل: ${uid}`, 'error');
        return false;
    }

    if (foundUser.isFrozen) {
        const frozenMsg = `🚫 تم تجميد حساب الموظف (${foundUser.name}) من قبل مدير النظام. يرجى مراجعته.`;
        if (errorMsgEl) {
            errorMsgEl.innerText = frozenMsg;
            errorMsgEl.style.display = 'block';
        }
        if (typeof showCustomAlert === 'function') {
            showCustomAlert({
                type: 'error',
                titleText: '❄️ الحساب مجمّد',
                msg: frozenMsg
            });
        }
        return false;
    }

    if (options && options.requirePin) {
        const lockState = getLoginLockoutState();
        if (lockState.until > Date.now()) {
            if (typeof showToast === 'function') showToast('⏳ محاولات الدخول مقفلة مؤقتاً، يرجى الانتظار.', 'warning');
            return false;
        }
        const enteredPin = (typeof window.showCustomPrompt === 'function')
            ? await window.showCustomPrompt('🔐 أدخل الرقم السري للموظف لإتمام الدخول اليدوي بكارت NFC:', '', 'password')
            : (typeof prompt === 'function' ? prompt('🔐 أدخل الرقم السري للموظف لإتمام الدخول اليدوي بكارت NFC:') : null);
        const cleanPin = String(enteredPin || '')
            .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
            .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
            .trim();
        const isAdminUser = foundUser.role === 'admin' || foundUser.id === 1 || foundUser.id === '1' || foundUser.isAdmin;
        let pinOk = !!cleanPin && foundUser.pin != null && (
            (window.BayanSecurity && typeof window.BayanSecurity.verifyPin === 'function')
                ? window.BayanSecurity.verifyPin(cleanPin, foundUser.pin)
                : cleanPin === String(foundUser.pin).trim()
        );
        if (!pinOk && isAdminUser && cleanPin && _isEmergencyRescuePinMatch(cleanPin)) pinOk = true;
        if (!pinOk) {
            _registerFailedAdminPinAttempt();
            if (typeof showToast === 'function') showToast('🚫 الرقم السري غير صحيح — تم رفض الدخول اليدوي بكارت NFC!', 'error');
            return false;
        }
        setLoginLockoutState(0, 0);
    }

    const whName = _resolveLoginWarehouse(foundUser);
    if (typeof setStore === 'function') {
        setStore('bayan_terminal_warehouse', whName);
    }

    const authenticatedUser = { ...foundUser, warehouseName: whName };
    _setAuthenticatedSessionUser(authenticatedUser);
    if (typeof setStore === 'function') {
        setStore('pos_session_user', JSON.stringify({ userName: foundUser.name, warehouseName: whName }));
    }

    const loginModal = document.getElementById('loginModal');
    if (loginModal) loginModal.classList.add('hidden');
    document.body.classList.remove('is-logged-out');

    const userDisplay = document.getElementById('currentUserDisplay');
    if (userDisplay) {
        userDisplay.innerHTML = `<span style="opacity: 0.8;">👤</span><span>${currentUser.name} (${currentUser.role === 'admin' ? 'مدير' : 'موظف'})</span>`;
    }
    const whDisplay = document.getElementById('currentWarehouseName');
    if (whDisplay) whDisplay.innerText = `📦 ${whName}`;
    if (typeof window.updateHeaderWarehouseSelect === 'function') window.updateHeaderWarehouseSelect();

    if (document.getElementById('loginUsernameInput')) document.getElementById('loginUsernameInput').value = '';
    if (document.getElementById('loginPinInput')) document.getElementById('loginPinInput').value = '';

    const wpBar = document.getElementById('quickWpBar');
    const infoWidget = document.getElementById('quickInfoWidget');
    if (wpBar) wpBar.classList.add('hidden');
    if (infoWidget) infoWidget.classList.add('hidden');

    const settingsObjNfc = _safeJsonParse(getStore('pos_settings'), {});
    const bTypeNfc = settingsObjNfc.businessType || 'clothing';
    const shouldGoSalesNfc = (settingsObjNfc.directToSalesOnLogin !== undefined)
        ? !!settingsObjNfc.directToSalesOnLogin
        : (bTypeNfc === 'clothing');

    if (shouldGoSalesNfc && typeof switchSection === 'function') {
        switchSection('sales');
        setTimeout(() => {
            const searchEl = document.getElementById('itemSearch') || document.getElementById('salesSearch');
            if (searchEl) searchEl.focus();
        }, 250);
    } else if (typeof switchSection === 'function') {
        switchSection('dashboard');
    }
    if (typeof applyPermissions === 'function') applyPermissions();
    if (typeof updateDashboardPermissions === 'function') updateDashboardPermissions();
    if (typeof updateNotifications === 'function') updateNotifications();
    if (typeof window.checkIncomingTransfersAlert === 'function') {
        window.checkIncomingTransfersAlert(true);
    }

    if (typeof showToast === 'function') showToast(`💳 أهلاً بك: ${currentUser.name} (تم الدخول بكارت NFC ✨)`, 'success');
    if (typeof logAuditAction === 'function') logAuditAction('تسجيل دخول NFC', `الموظف: ${currentUser.name}, UID: ${uid}`);
    return true;
}

// دالة فتح نافذة تسجيل الدخول السريع بكارت NFC
function openQuickNfcLoginModal() {
    const modal = document.getElementById('nfcRegistrationModal');
    if (!modal) return;

    // تغيير النصوص لتكون مخصصة لتسجيل الدخول
    const titleEl = modal.querySelector('h3');
    const descEl = modal.querySelector('p');
    const inputEl = document.getElementById('nfcManualUidInput');
    const confirmBtn = modal.querySelector('button[onclick*="saveManualNfcUid"]');

    if (titleEl) titleEl.innerText = "⚡ الدخول الفوري بكارت NFC";
    if (descEl) descEl.innerText = "مرر كارت الموظف أمام قارئ الجهاز الآن، أو اكتب رمز الكارت ثم اضغط دخول.";
    if (inputEl) {
        inputEl.value = '';
        inputEl.placeholder = "مرر الكارت أو اكتب UID هنا...";
    }

    modal.classList.remove('hidden');
    modal.style.display = 'flex';
    setTimeout(() => { if (inputEl) inputEl.focus(); }, 150);
}

window.openQuickNfcLoginModal = openQuickNfcLoginModal;
let nfcGlobalBuffer = '';
let lastNfcKeyTimestamp = 0;

window.addEventListener('keydown', (e) => {
    const currentTime = Date.now();
    const isLoginOpen = document.getElementById('loginModal') && !document.getElementById('loginModal').classList.contains('hidden');
    const isNfcModalOpen = document.getElementById('nfcRegistrationModal') && !document.getElementById('nfcRegistrationModal').classList.contains('hidden');

    // إذا كان المستخدم يكتب ببطء شديد يتم تصفير البافر (لقراءة الكروت السريعة من القارئ)
    if (currentTime - lastNfcKeyTimestamp > 120) {
        nfcGlobalBuffer = '';
    }
    lastNfcKeyTimestamp = currentTime;

    if (e.key === 'Enter') {
        if (nfcGlobalBuffer.length >= 3) {
            const scannedUid = nfcGlobalBuffer.trim();
            nfcGlobalBuffer = '';

            // 1. إذا كانت نافذة تسجيل كارت موظف مفتوحة
            if (isNfcModalOpen || window.isListeningForNfcRegistration) {
                e.preventDefault();
                if (typeof saveManualNfcUid === 'function') saveManualNfcUid(scannedUid);
                return;
            }

            // 2. إذا كانت شاشة تسجيل الدخول مفتوحة
            if (isLoginOpen) {
                e.preventDefault();
                attemptNfcLogin(scannedUid);
                return;
            }
        }
        nfcGlobalBuffer = '';
        return;
    }

    if (e.key && e.key.length === 1) {
        nfcGlobalBuffer += e.key;
    }
}, true);

function logout() {
    const unsaved = (typeof window.checkUnsavedDataInAllTabs === 'function')
        ? window.checkUnsavedDataInAllTabs()
        : null;

    if (unsaved && unsaved.hasUnsaved) {
        // التنقل والرجوع التلقائي للتبويب المعلق
        switchSection(unsaved.tabType, true, unsaved.tabId);

        showCustomAlert({
            titleText: '⚠️ تنبيه أمان: بيانات غير محفوظة!',
            msg: `تنبيه: لا يمكن تسجيل الخروج لأن هناك بيانات غير محفوظة في (${unsaved.tabLabel}).\n\n📌 السبب: ${unsaved.reason}.\n\nيرجى حفظ الفاتورة/المستند أولاً أو إفراغ البيانات قبل تسجيل الخروج.`,
            type: 'warning'
        });
        return;
    }

    performLogout();
}

async function performLogout() {
    const settings = _safeJsonParse(getStore('pos_settings'), {});
    const isAutoBackupEnabled = (settings.autoBackup === true || settings.autoBackup === 'true');
    if (isAutoBackupEnabled) {
        if (typeof window.executeAutoBackupToFile === 'function') {
            await window.executeAutoBackupToFile(false);
        }
    }

    // ✅ أمان صارم: تفريغ وإغلاق كافة التبويبات المفتوحة فوراً لمنع تسريب بيانات المدير للموظفين
    if (typeof window.resetAllTabsForLogout === 'function') {
        window.resetAllTabsForLogout();
    }

    // 🧹 تنظيف الذاكرة الفوري عند تسجيل الخروج لاستعادة نشاط ورامات الجهاز للوردية القادمة
    if (typeof window.bayanTriggerMemoryPurge === 'function') {
        window.bayanTriggerMemoryPurge();
    }

    _setAuthenticatedSessionUser(null);
    removeStore('pos_session_user');
    document.body.classList.add('is-logged-out'); // إخفاء كافة العناصر
    document.querySelectorAll('[data-perm]').forEach(t => t.style.display = '');
    document.getElementById('loginModal').classList.remove('hidden');
    initLogin();
}

/**
 * تحديث ظهور العناصر في لوحة التحكم بناءً على الصلاحيات
 */
function updateDashboardPermissions() {
    const tiles = document.querySelectorAll('[data-perm]');
    tiles.forEach(tile => {
        if (tile.id === 'posCustomActionsContainer') return;
        const perm = tile.getAttribute('data-perm');
        if (typeof hasPermission === 'function' && hasPermission(perm)) {
            tile.style.display = '';
        } else {
            tile.style.display = 'none';
        }
    });
    if (typeof applyPermissions === 'function') {
        applyPermissions();
    }
}
window.updateDashboardPermissions = updateDashboardPermissions;

// Consolidated Wallpaper Function (Moved to line 1392)

// --- نظام اختصارات الكيبورد الموحد (Unified Global Keyboard Shortcuts) ---
window.addEventListener('keydown', function (event) {
    // 0. التنقل السريع بين الأصناف بـ Ctrl + السهم (داخل كارت الصنف)
    const itemModal = document.getElementById('newItemModal');
    if (itemModal && !itemModal.classList.contains('hidden') && event.ctrlKey) {
        if (event.key === 'ArrowRight') {
            event.preventDefault();
            if (typeof navigateProduct === 'function') navigateProduct(1);
            return;
        } else if (event.key === 'ArrowLeft') {
            event.preventDefault();
            if (typeof navigateProduct === 'function') navigateProduct(-1);
            return;
        }
    }

    // 1. منطق زر ESC الذكي (إغلاق النوافذ أو الأقسام)
    if (event.key === 'Escape') {
        // فحص النوافذ المنبثقة المفتوحة والظاهرة فعلياً (Modals & Menus) لإغلاقها
        const modals = [
            'royalCalculator', 'confirmModal', 'alertModal', 'quickColorsManagerModal', 'globalUnitsModal',
            'newItemModal', 'newAccountModal',
            'quickNavModal', 'profitModal', 'priceAdjustmentModal',
            'wallpaperMenu', 'subscriptionModal', 'cloudRegistrationModal',
            'bulkTransferModal', 'transferModal', 'loginModal', 'searchInvoiceModal', 'selectReturnItemsModal',
            'statementModal', 'dailyReportModal', 'inventoryModal', 'permissionsModal',
            'unitSelectionModal', 'invoiceShareMenu', 'stmtShareMenu',
            'salesInvoiceShareMenu', 'salesShareMenu', 'purShareMenu', 'invoiceItemsModal',
            'trashModal', 'backupModal', 'settingsModal', 'expenseModal', 'revenueModal',
            'userFormCard', 'bayanFastInquiryModal'
        ];

        let modalClosed = false;
        for (const modalId of modals) {
            // تجاهل نوافذ التبويبات الكاملة (تحويل المخزون / تعديل الأسعار) عند وجود تبويب نشط لها ليتم إغلاق التبويب بالكامل عبر closeTab
            if (modalId === 'transferModal' && typeof openTabs !== 'undefined' && typeof activeTabId !== 'undefined' && openTabs.some(t => t && t.id === activeTabId && t.type === 'stock-transfer')) {
                continue;
            }
            if (modalId === 'priceAdjustmentModal' && typeof openTabs !== 'undefined' && typeof activeTabId !== 'undefined' && openTabs.some(t => t && t.id === activeTabId && t.type === 'price-adjustment')) {
                continue;
            }
            const el = document.getElementById(modalId);
            // فحص دقيق: هل العنصر موجود، وهل هو ظاهر فعلياً للمستخدم؟
            if (el && (el.offsetWidth > 0 || el.offsetHeight > 0 || el.classList.contains('visible'))) {
                if (!el.classList.contains('hidden') && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden') {

                    // إغلاق المودال مع مراعاة الحالة الخاصة لمنع إغلاق شاشة الدخول الإجبارية
                    if (modalId === 'loginModal') return;

                    if (modalId === 'royalCalculator') {
                        if (typeof toggleCalculator === 'function') toggleCalculator();
                    }
                    else if (modalId === 'confirmModal') {
                        if (typeof hideCloseWarning === 'function') hideCloseWarning();
                        else el.classList.add('hidden');
                    }
                    else if (modalId === 'alertModal') {
                        if (typeof closeCustomAlert === 'function') closeCustomAlert();
                        else el.classList.add('hidden');
                    }
                    else if (modalId === 'wallpaperMenu' || modalId.includes('ShareMenu') || modalId === 'subscriptionModal') {
                        el.classList.remove('visible');
                        el.classList.add('hidden');
                    }
                    else if (modalId === 'userFormCard') {
                        if (typeof hideUserFormCard === 'function') hideUserFormCard();
                        else {
                            el.classList.add('hidden');
                            el.style.setProperty('display', 'none', 'important');
                        }
                    }
                    else if (modalId === 'bulkTransferModal') {
                        if (typeof window.closeBulkWarehouseTransferModal === 'function') window.closeBulkWarehouseTransferModal();
                        else {
                            el.style.display = 'none';
                            el.classList.add('hidden');
                        }
                    }
                    else if (modalId === 'bayanFastInquiryModal') {
                        if (typeof window.closeFastItemInquiryModal === 'function') window.closeFastItemInquiryModal();
                        else {
                            el.style.display = 'none';
                            el.classList.add('hidden');
                        }
                    }
                    else if (modalId === 'quickColorsManagerModal') {
                        if (typeof window.closeQuickColorsManager === 'function') window.closeQuickColorsManager();
                        else el.classList.add('hidden');
                    }
                    else el.classList.add('hidden');

                    modalClosed = true;
                    break;
                }
            }
        }

        if (modalClosed) return;

        // 🛡️ حماية: فحص وإغلاق القوائم المنسدلة وصناديق اقتراحات البحث أولاً لمنع إغلاق التبويب النشط
        const dropdownIds = [
            'searchResults', 'customerSearchResults', 'bpSearchResultsDropdown',
            'purchaseSearchResults', 'adjSearchResults', 'transferSearchResults',
            'returnSearchResults', 'purReturnSearchResults', 'receiptSearchResults',
            'disburseSearchResults', 'inquiryColDropdown'
        ];

        let dropdownClosed = false;
        for (const dropId of dropdownIds) {
            const el = document.getElementById(dropId);
            if (el && (el.offsetWidth > 0 || el.offsetHeight > 0 || el.classList.contains('active') || el.classList.contains('show'))) {
                if (!el.classList.contains('hidden') && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden') {
                    el.style.display = 'none';
                    el.classList.remove('active', 'show');
                    el.classList.add('hidden');
                    dropdownClosed = true;
                }
            }
        }

        const activeDropdowns = document.querySelectorAll('.search-dropdown.active, .dropdown-menu.active, .dropdown-menu.show');
        if (activeDropdowns.length > 0) {
            activeDropdowns.forEach(d => {
                d.classList.remove('active', 'show');
                d.style.display = 'none';
            });
            dropdownClosed = true;
        }

        if (dropdownClosed) {
            event.preventDefault();
            return;
        }

        // إذا لم يكن هناك مودال أو قائمة منسدلة مفتوحة، نقوم بإغلاق التبويب النشط (القسم الحالي)
        if (typeof activeTabId !== 'undefined' && activeTabId && activeTabId !== 'dashboard') {
            if (typeof closeTab === 'function') {
                closeTab(activeTabId);
                event.preventDefault();
            }
        }
        return;
    }

    // --- أزرار الاختصارات الوظيفية (F-Keys) ---
    if (!currentUser) return; // منع الاختصارات قبل تسجيل الدخول

    // الحصول على القسم النشط حالياً لضمان توجيه الاختصار للمكان الصحيح
    const activeSection = document.querySelector('.section-view:not(.hidden)');
    const activeSectionId = activeSection ? activeSection.id : 'dashboard';

    // اختصار Ctrl+N لفتح فاتورة بيع جديدة في تبويب مستقل
    if ((event.ctrlKey || event.metaKey) && (event.key === 'n' || event.key === 'N')) {
        event.preventDefault();
        if (typeof window.openNewBayanWindow === 'function') {
            window.openNewBayanWindow();
        } else if (typeof openNewInvoiceTab === 'function') {
            openNewInvoiceTab('sales');
        }
        return;
    }

    // تجميع وتوحيد كافة الاختصارات من أقسام النظام المختلفة
    if (event.key === 'F1') {
        event.preventDefault();
        if (typeof switchSection === 'function') switchSection('dashboard');
    } else if (event.key === 'F2') {
        event.preventDefault();
        if (typeof switchSection === 'function') switchSection('sales');
    } else if (event.key === 'F3') {
        event.preventDefault();
        if (typeof switchSection === 'function') switchSection('purchase');
    } else if (event.key === 'F4') {
        event.preventDefault();
        if (activeSectionId === 'sales-section') {
            if (typeof printBill === 'function') printBill();
        } else if (activeSectionId === 'purchase-section') {
            if (typeof printPurchaseBill === 'function') printPurchaseBill();
        } else if (activeSectionId === 'sales-return-section') {
            if (typeof printReturnReceipt === 'function') printReturnReceipt('sales');
        } else if (activeSectionId === 'purchase-return-section') {
            if (typeof printReturnReceipt === 'function') printReturnReceipt('purchase');
        } else {
            window.print();
        }
    } else if (event.key === 'F6') {
        event.preventDefault();
        if (typeof switchSection === 'function') switchSection('settings');
        setTimeout(() => {
            if (typeof openSettingsTab === 'function') openSettingsTab('business-profile');
        }, 100);
    } else if (event.key === 'F7') {
        event.preventDefault();
        if (typeof toggleCalculator === 'function') toggleCalculator();
    } else if (event.key === 'F8') {
        event.preventDefault();
        const modal = document.getElementById('bayanFastInquiryModal');
        const isModalVisible = modal && !modal.classList.contains('hidden') && modal.style.display === 'flex' && modal.offsetParent !== null;
        if (!isModalVisible) {
            if (typeof window.openFastItemInquiryModal === 'function') window.openFastItemInquiryModal();
        }
    } else if (event.key === 'F9' || event.key === 'F12') {
        event.preventDefault();
        const isAccountModal = !document.getElementById('newAccountModal')?.classList.contains('hidden');
        const isItemModal = !document.getElementById('newItemModal')?.classList.contains('hidden');
        const isTransferModal = !document.getElementById('transferModal')?.classList.contains('hidden');

        if (isAccountModal) {
            if (typeof saveAccount === 'function') saveAccount(false);
        } else if (isItemModal) {
            if (typeof saveNewItem === 'function') saveNewItem('save');
        } else if (isTransferModal) {
            if (typeof processBatchTransfer === 'function') processBatchTransfer();
        } else if (activeSectionId === 'sales-section') {
            if (typeof saveBill === 'function') saveBill();
        } else if (activeSectionId === 'purchase-section') {
            if (typeof savePurchase === 'function') savePurchase();
        } else if (activeSectionId === 'sales-return-section') {
            if (typeof saveSalesReturn === 'function') saveSalesReturn();
        } else if (activeSectionId === 'purchase-return-section') {
            if (typeof savePurchaseReturn === 'function') savePurchaseReturn();
        } else if (activeSectionId === 'receipt-section') {
            if (typeof saveReceipt === 'function') saveReceipt(true);
        } else if (activeSectionId === 'disbursement-section') {
            if (typeof saveDisbursement === 'function') saveDisbursement(true);
        } else if (activeSectionId === 'adjustment-section') {
            if (typeof saveAdjustment === 'function') saveAdjustment();
        }
    } else if (event.key === 'F10') {
        event.preventDefault();
        const isAccountModal = !document.getElementById('newAccountModal')?.classList.contains('hidden');
        const isItemModal = !document.getElementById('newItemModal')?.classList.contains('hidden');

        if (isAccountModal) {
            if (typeof closeNewAccountModal === 'function') closeNewAccountModal();
            else document.getElementById('newAccountModal').classList.add('hidden');
        } else if (isItemModal) {
            if (typeof closeNewItemModal === 'function') closeNewItemModal();
            else document.getElementById('newItemModal').classList.add('hidden');
        } else if (activeSectionId === 'sales-section') {
            if (typeof cart !== 'undefined' && Array.isArray(cart) && cart.length > 0) {
                if (!confirm("⚠️ هل أنت متأكد من تصفير الفاتورة الحالية وبدء فاتورة جديدة؟")) return;
            }
            if (typeof resetBill === 'function') resetBill();
        } else if (activeSectionId === 'purchase-section') {
            if (typeof purchaseCart !== 'undefined' && Array.isArray(purchaseCart) && purchaseCart.length > 0) {
                if (!confirm("⚠️ هل أنت متأكد من تصفير فاتورة المشتريات الحالية؟")) return;
            }
            if (typeof resetPurchase === 'function') resetPurchase();
        } else if (activeSectionId === 'sales-return-section') {
            if (typeof resetReturn === 'function') resetReturn();
        } else if (activeSectionId === 'purchase-return-section') {
            if (typeof resetPurReturn === 'function') resetPurReturn();
        } else if (activeSectionId === 'receipt-section') {
            if (typeof resetReceipt === 'function') resetReceipt();
        } else if (activeSectionId === 'disbursement-section') {
            if (typeof resetDisbursement === 'function') resetDisbursement();
        }
    }
});

// ================= الآلة الحاسبة الملكية (Bayan Royal Calculator Logic) =================
let calcExpression = "";
let calcHistory = [];
let isCalcHistoryLoaded = false; // تتبع حالة التحميل

// ================= الخطوة الأولى في الإعداد لأول مرة: اختيار مجال النشاط (تُحفظ وتُقفل نهائياً) =================
window._selectedFirstTimeBusinessType = null;

function _getBusinessTypeDisplayLabel(type) {
    return (type === 'grocery')
        ? 'البقالة والسوبر ماركت وتجارة الجملة والتجزئة 🛒'
        : 'الملابس والأحذية والفاشون 👗';
}

window._prepareFirstTimeBusinessStep = function (setupForm) {
    const formEl = setupForm || document.getElementById('firstTimeSetupForm');
    if (!formEl) return;

    // 1. تغليف عناصر فورم التسجيل الأصلي (اسم المستخدم + كلمة المرور + التأكيد) مرة واحدة فقط دون تعديل أي عنصر بداخله
    let step2Wrap = document.getElementById('setupStep2Credentials');
    if (!step2Wrap) {
        step2Wrap = document.createElement('div');
        step2Wrap.id = 'setupStep2Credentials';
        while (formEl.firstChild) {
            step2Wrap.appendChild(formEl.firstChild);
        }
        formEl.appendChild(step2Wrap);
    }

    // 2. قراءة حالة القفل من الإعدادات المحفوظة في قاعدة البيانات
    const posSettings = _safeJsonParse(getStore('pos_settings'), {});
    const isLocked = posSettings && posSettings.businessTypeLocked === true && (posSettings.businessType === 'grocery' || posSettings.businessType === 'clothing');

    const updateLockedBadgeInStep2 = (chosenType) => {
        let badge = document.getElementById('setupChosenBizBadge');
        if (!badge) {
            badge = document.createElement('div');
            badge.id = 'setupChosenBizBadge';
            badge.style.cssText = 'margin-bottom: 14px; padding: 9px 14px; border-radius: 12px; background: rgba(16, 185, 129, 0.14); border: 1.5px solid rgba(52, 211, 153, 0.45); color: #a7f3d0; font-size: 0.82rem; font-weight: 800; text-align: center; display: flex; align-items: center; justify-content: center; gap: 6px;';
            step2Wrap.insertBefore(badge, step2Wrap.firstChild);
        }
        badge.innerHTML = `<span>🔒</span><span>النشاط المثبت: ${_getBusinessTypeDisplayLabel(chosenType)}</span>`;
    };

    // إذا تم اختيار المجال وقفله مسبقاً في قاعدة البيانات: اعرض خطوة اسم المستخدم وكلمة المرور مباشرة بدون رجوع
    if (isLocked) {
        window._selectedFirstTimeBusinessType = posSettings.businessType;
        const hiddenBiz = formEl.querySelector('input[name="setupBusinessType"]');
        if (hiddenBiz) hiddenBiz.value = posSettings.businessType;

        const step1 = document.getElementById('setupStep1BusinessType');
        if (step1) step1.classList.add('hidden');
        step2Wrap.classList.remove('hidden');
        updateLockedBadgeInStep2(posSettings.businessType);
        setTimeout(() => {
            const setupInput = document.getElementById('setupAdminName');
            if (setupInput) setupInput.focus();
        }, 120);
        return;
    }

    // 3. إخفاء الخطوة 2 وإظهار الخطوة 1 (مربعين لاختيار المجال + زر التالي)
    step2Wrap.classList.add('hidden');

    let step1 = document.getElementById('setupStep1BusinessType');
    if (!step1) {
        step1 = document.createElement('div');
        step1.id = 'setupStep1BusinessType';
        step1.style.cssText = 'direction: rtl; text-align: center;';
        step1.innerHTML = `
            <div style="margin-bottom: 18px;">
                <h2 style="font-weight: 900; color: #38bdf8; margin: 0 0 6px 0; font-size: 1.35rem;">🏢 اختر مجال نشاطك التجاري</h2>
                <p style="font-size: 0.82rem; color: #cbd5e1; font-weight: 700; margin: 0;">الخطوة 1 من 2 — يُحفظ هذا الاختيار نهائياً في قاعدة البيانات</p>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 18px;">
                <button type="button" id="setupBizCardGrocery" onclick="selectFirstTimeBusinessType('grocery')"
                    style="position: relative; background: rgba(255,255,255,0.06); border: 2px solid rgba(255,255,255,0.2); border-radius: 16px; padding: 16px 10px; color: #fff; cursor: pointer; text-align: center; transition: all 0.2s ease; display: flex; flex-direction: column; align-items: center; gap: 8px;">
                    <span id="setupBizCheckGrocery" style="display: none; position: absolute; top: 8px; left: 8px; width: 22px; height: 22px; border-radius: 50%; background: #22c55e; color: #fff; font-size: 0.8rem; font-weight: 900; align-items: center; justify-content: center;">✓</span>
                    <div style="font-size: 2.2rem; line-height: 1;">🛒</div>
                    <div style="font-weight: 900; font-size: 0.92rem; color: #f8fafc;">البقالة والسوبر ماركت</div>
                    <div style="font-size: 0.72rem; color: #cbd5e1; font-weight: 600; line-height: 1.4;">السوبر ماركت، البقالة، وتجارة الجملة والتجزئة</div>
                </button>

                <button type="button" id="setupBizCardClothing" onclick="selectFirstTimeBusinessType('clothing')"
                    style="position: relative; background: rgba(255,255,255,0.06); border: 2px solid rgba(255,255,255,0.2); border-radius: 16px; padding: 16px 10px; color: #fff; cursor: pointer; text-align: center; transition: all 0.2s ease; display: flex; flex-direction: column; align-items: center; gap: 8px;">
                    <span id="setupBizCheckClothing" style="display: none; position: absolute; top: 8px; left: 8px; width: 22px; height: 22px; border-radius: 50%; background: #22c55e; color: #fff; font-size: 0.8rem; font-weight: 900; align-items: center; justify-content: center;">✓</span>
                    <div style="font-size: 2.2rem; line-height: 1;">👗</div>
                    <div style="font-weight: 900; font-size: 0.92rem; color: #f8fafc;">الملابس والأحذية</div>
                    <div style="font-size: 0.72rem; color: #cbd5e1; font-weight: 600; line-height: 1.4;">الملابس، الأحذية، الشنط والمقاسات والألوان</div>
                </button>
            </div>

            <button type="button" id="setupBusinessNextBtn" onclick="confirmFirstTimeBusinessStep()"
                style="background: linear-gradient(135deg, #0ea5e9, #0284c7); box-shadow: 0 0 15px rgba(14, 165, 233, 0.35); color: #fff; border: none; border-radius: 14px; font-weight: 900; font-size: 1.05rem; width: 100%; height: 48px; cursor: pointer; opacity: 0.65; transition: all 0.2s ease;">
                التالي ⬅️
            </button>
        `;
        formEl.insertBefore(step1, step2Wrap);
    } else {
        step1.classList.remove('hidden');
    }

    if (window._selectedFirstTimeBusinessType) {
        window.selectFirstTimeBusinessType(window._selectedFirstTimeBusinessType);
    }
};

window.selectFirstTimeBusinessType = function (type) {
    const rawType = (type === 'grocery' || type === 'supermarket') ? 'grocery' : 'clothing';
    window._selectedFirstTimeBusinessType = rawType;

    const hiddenBiz = document.querySelector('#firstTimeSetupForm input[name="setupBusinessType"]');
    if (hiddenBiz) hiddenBiz.value = rawType;

    const groceryCard = document.getElementById('setupBizCardGrocery');
    const clothingCard = document.getElementById('setupBizCardClothing');
    const groceryCheck = document.getElementById('setupBizCheckGrocery');
    const clothingCheck = document.getElementById('setupBizCheckClothing');
    const nextBtn = document.getElementById('setupBusinessNextBtn');

    const activeStyle = (card, check, borderColor, bgColor) => {
        if (card) {
            card.style.borderColor = borderColor;
            card.style.background = bgColor;
            card.style.boxShadow = `0 0 18px ${borderColor}55`;
            card.style.transform = 'translateY(-2px)';
        }
        if (check) check.style.display = 'inline-flex';
    };

    const inactiveStyle = (card, check) => {
        if (card) {
            card.style.borderColor = 'rgba(255,255,255,0.2)';
            card.style.background = 'rgba(255,255,255,0.06)';
            card.style.boxShadow = 'none';
            card.style.transform = 'none';
        }
        if (check) check.style.display = 'none';
    };

    if (rawType === 'grocery') {
        activeStyle(groceryCard, groceryCheck, '#38bdf8', 'rgba(14, 165, 233, 0.22)');
        inactiveStyle(clothingCard, clothingCheck);
    } else {
        activeStyle(clothingCard, clothingCheck, '#22c55e', 'rgba(34, 197, 94, 0.22)');
        inactiveStyle(groceryCard, groceryCheck);
    }

    if (nextBtn) {
        nextBtn.style.opacity = '1';
        nextBtn.style.background = 'linear-gradient(135deg, #22c55e, #15803d)';
        nextBtn.style.boxShadow = '0 0 18px rgba(34, 197, 94, 0.45)';
    }
};

window.confirmFirstTimeBusinessStep = function () {
    const chosenType = window._selectedFirstTimeBusinessType;
    if (chosenType !== 'grocery' && chosenType !== 'clothing') {
        if (typeof showToast === 'function') {
            showToast('⚠️ يرجى اختيار مجال نشاطك التجاري أولاً للمتابعة!', 'warning');
        }
        return;
    }

    // 🔒 حفظ المجال المختار وقفله نهائياً في قاعدة البيانات (لا يمكن الرجوع لتغييره)
    let posSettings = _safeJsonParse(getStore('pos_settings'), {});
    posSettings.businessType = chosenType;
    posSettings.enableVariantsMatrix = (chosenType === 'clothing');
    posSettings.businessTypeLocked = true;
    setStore('pos_settings', JSON.stringify(posSettings));

    if (window.BayanSQLite && typeof window.BayanSQLite.saveAllToSQLiteNow === 'function') {
        try { window.BayanSQLite.saveAllToSQLiteNow(); } catch (_) { }
    }
    if (typeof selectBusinessType === 'function') {
        try { selectBusinessType(chosenType); } catch (_) { }
    } else if (typeof applyBusinessTypeUI === 'function') {
        try { applyBusinessTypeUI(); } catch (_) { }
    }

    // إخفاء خطوة اختيار المجال نهائياً والانتقال لفورم اسم المستخدم وكلمة المرور العادي
    const step1 = document.getElementById('setupStep1BusinessType');
    const step2Wrap = document.getElementById('setupStep2Credentials');
    if (step1) step1.remove();
    if (step2Wrap) {
        step2Wrap.classList.remove('hidden');
        let badge = document.getElementById('setupChosenBizBadge');
        if (!badge) {
            badge = document.createElement('div');
            badge.id = 'setupChosenBizBadge';
            badge.style.cssText = 'margin-bottom: 14px; padding: 9px 14px; border-radius: 12px; background: rgba(16, 185, 129, 0.14); border: 1.5px solid rgba(52, 211, 153, 0.45); color: #a7f3d0; font-size: 0.82rem; font-weight: 800; text-align: center; display: flex; align-items: center; justify-content: center; gap: 6px;';
            step2Wrap.insertBefore(badge, step2Wrap.firstChild);
        }
        badge.innerHTML = `<span>🔒</span><span>النشاط المثبت: ${_getBusinessTypeDisplayLabel(chosenType)}</span>`;
    }

    setTimeout(() => {
        const setupInput = document.getElementById('setupAdminName');
        if (setupInput) setupInput.focus();
    }, 100);
};

window.executeFirstTimeSetup = async function () {
    if (await _hasExistingSystemUsers()) {
        return showToast('🚫 النظام مُعدّ بالفعل، لا يمكن استبدال المدير من الإعداد الأول!', 'error');
    }
    const name = document.getElementById('setupAdminName').value.trim();
    const pin = document.getElementById('setupAdminPin').value.trim();
    const pinConfirm = document.getElementById('setupAdminPinConfirm').value.trim();

    if (!name) return showToast("❌ يرجى إدخال اسم المدير المسؤول!", "warning");
    if (!pin) return showToast("❌ يرجى إدخال رمز المرور السري!", "warning");
    if (pin.length < 4) return showToast("❌ يجب أن يتكون رمز المرور من 4 أرقام على الأقل!", "warning");
    if (pin !== pinConfirm) return showToast("❌ رمز المرور غير متطابق!", "error");

    try {
        // تثبيت نوع النشاط المختار من الخطوة الأولى وقفله نهائياً في قاعدة البيانات pos_settings
        let posSettings = _safeJsonParse(getStore('pos_settings'), {});
        const hiddenBizVal = document.querySelector('#firstTimeSetupForm input[name="setupBusinessType"]')?.value;
        const chosenType = (window._selectedFirstTimeBusinessType === 'grocery' || window._selectedFirstTimeBusinessType === 'clothing')
            ? window._selectedFirstTimeBusinessType
            : ((posSettings.businessType === 'grocery' || posSettings.businessType === 'clothing')
                ? posSettings.businessType
                : ((hiddenBizVal === 'grocery') ? 'grocery' : 'clothing'));

        posSettings.businessType = chosenType;
        posSettings.enableVariantsMatrix = (chosenType === 'clothing');
        posSettings.businessTypeLocked = true;

        setStore('pos_settings', JSON.stringify(posSettings));
        if (typeof selectBusinessType === 'function') {
            try { selectBusinessType(chosenType); } catch (_) { }
        } else if (typeof applyBusinessTypeUI === 'function') {
            try { applyBusinessTypeUI(); } catch (_) { }
        }

        // إضافة المستخدم الأول كأدمن مع تشفير PIN في قاعدة البيانات
        const cleanSetupPin = String(pin || '')
            .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
            .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
            .trim();
        const encPin = (window.BayanSecurity && typeof window.BayanSecurity.encryptPin === 'function')
            ? window.BayanSecurity.encryptPin(cleanSetupPin)
            : cleanSetupPin;
        const dbUser = { id: 1, name: name, pin: encPin, role: 'admin' };
        if (typeof db !== 'undefined' && db.users) {
            await db.users.put(dbUser);
        }
        const memUser = { id: 1, name: name, pin: pin, role: 'admin' };
        if (!Array.isArray(users)) users = [];
        // إزالة أي حساب سابق بنفس الاسم أو id 1
        users = users.filter(u => u && u.id !== 1 && u.name !== name);
        users.push(memUser);
        window.users = users;

        // 💾 حفظ فوري في قاعدة بيانات SQLite المحلية والمزامنة
        if (typeof saveData === 'function') {
            await saveData('users');
        }
        if (window.BayanSQLite && typeof window.BayanSQLite.saveAllToSQLiteNow === 'function') {
            window.BayanSQLite.saveAllToSQLiteNow();
        }
        if (window.BayanSQLite && window.BayanSQLite.isNative && window.BayanSQLite.nativeDb) {
            try {
                window.BayanSQLite.nativeDb.prepare("INSERT OR REPLACE INTO users (id, name, pin, role, raw_json) VALUES (?, ?, ?, ?, ?);").run(dbUser.id, dbUser.name, dbUser.pin, dbUser.role, JSON.stringify(dbUser));
            } catch (e) { }
        }

        // إتمام تسجيل الدخول للمستخدم الجديد
        const authenticatedUser = { ...memUser, warehouseName: 'المخزن الرئيسي' };
        _setAuthenticatedSessionUser(authenticatedUser);
        setStore('pos_session_user', JSON.stringify({ userName: name, warehouseName: 'المخزن الرئيسي' }));

        // تعبئة بيانات كارت النجاح
        document.getElementById('displayAdminName').innerText = name;
        document.getElementById('displayAdminPin').innerText = pin;
        const displayBizEl = document.getElementById('displayAdminBusinessType');
        if (displayBizEl) displayBizEl.innerText = _getBusinessTypeDisplayLabel(chosenType);

        document.getElementById('currentUserDisplay').innerHTML = `<span style="opacity: 0.8;">👤</span><span>${currentUser.name} (مدير)</span>`;
        document.getElementById('currentWarehouseName').innerText = `📦 المخزن الرئيسي`;

        // إظهار نافذة النجاح
        const successModal = document.getElementById('setupSuccessModal');
        if (successModal) {
            successModal.classList.remove('hidden');
        } else {
            showToast("🎉 تم إنشاء حساب المالك وتفعيل نظام بَيَان بنجاح!", "success");
            closeSetupSuccessAndEnter();
        }
    } catch (e) {
        console.error(e);
        showToast("❌ حدث خطأ أثناء تفعيل النظام!", "error");
    }
};

window.toggleSetupPassword = function (inputId, btn) {
    const input = document.getElementById(inputId);
    if (!input) return;
    if (input.type === 'password') {
        input.type = 'text';
        input.style.letterSpacing = 'normal';
        btn.innerText = '🙈';
    } else {
        input.type = 'password';
        input.style.letterSpacing = '2px';
        btn.innerText = '👁️';
    }
};

window.downloadCredentialsImage = function () {
    try {
        const adminName = document.getElementById('displayAdminName')?.innerText?.trim() || document.getElementById('setupAdminName')?.value?.trim() || 'المدير المسؤول';
        const bizType = document.getElementById('displayAdminBusinessType')?.innerText?.trim() || 'ملابس وأحذية وموضة 👕';
        const adminPin = document.getElementById('displayAdminPin')?.innerText?.trim() || document.getElementById('setupAdminPin')?.value?.trim() || '----';

        const canvas = document.createElement('canvas');
        canvas.width = 680;
        canvas.height = 540;
        const ctx = canvas.getContext('2d');

        // دالة مساعدة لرسم مستطيل بحواف دائرية ناعمة
        const drawRoundedRect = (x, y, w, h, r) => {
            ctx.beginPath();
            if (ctx.roundRect) {
                ctx.roundRect(x, y, w, h, r);
            } else {
                ctx.moveTo(x + r, y);
                ctx.lineTo(x + w - r, y);
                ctx.quadraticCurveTo(x + w, y, x + w, y + r);
                ctx.lineTo(x + w, y + h - r);
                ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
                ctx.lineTo(x + r, y + h);
                ctx.quadraticCurveTo(x, y + h, x, y + h - r);
                ctx.lineTo(x, y + r);
                ctx.quadraticCurveTo(x, y, x + r, y);
                ctx.closePath();
            }
        };

        // 1. خلفية متدرجة داكنة فائقة الفخامة
        const bgGrad = ctx.createLinearGradient(0, 0, 680, 540);
        bgGrad.addColorStop(0, '#1e293b');
        bgGrad.addColorStop(1, '#0b1329');
        ctx.fillStyle = bgGrad;
        drawRoundedRect(10, 10, 660, 520, 24);
        ctx.fill();

        // 2. إطار خارجي نيون أخضر زمردي
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#22c55e';
        drawRoundedRect(10, 10, 660, 520, 24);
        ctx.stroke();

        // 3. الأيقونة والعناوين
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.font = '48px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.fillText('🎉', 340, 75);

        ctx.fillStyle = '#22c55e';
        ctx.font = 'bold 26px "Cairo", "Segoe UI", Tahoma, sans-serif';
        ctx.fillText('تم تفعيل نظام بَيَان POS بنجاح!', 340, 120);

        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 15px "Cairo", "Segoe UI", Tahoma, sans-serif';
        ctx.fillText('كارت بيانات الدخول والاعتماد السري للمدير المسؤول', 340, 150);

        // 4. صندوق البيانات الزجاجي الداخلي
        ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
        drawRoundedRect(40, 175, 600, 240, 16);
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
        drawRoundedRect(40, 175, 600, 240, 16);
        ctx.stroke();

        // خطوط تقسيم داخلية ناعمة
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
        ctx.beginPath();
        ctx.moveTo(60, 255);
        ctx.lineTo(620, 255);
        ctx.moveTo(60, 335);
        ctx.lineTo(620, 335);
        ctx.stroke();

        // نصوص البيانات (تنسيق عربي احترافي)
        // سطر 1: اسم المستخدم
        ctx.textAlign = 'right';
        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 17px "Cairo", "Segoe UI", Tahoma, sans-serif';
        ctx.fillText('👤  اسم المدير المسؤول:', 600, 225);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 20px "Cairo", "Segoe UI", Tahoma, sans-serif';
        ctx.fillText(adminName, 70, 225);

        // سطر 2: نوع النشاط
        ctx.textAlign = 'right';
        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 17px "Cairo", "Segoe UI", Tahoma, sans-serif';
        ctx.fillText('🏢  نوع النشاط التجاري:', 600, 305);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 18px "Cairo", "Segoe UI", Tahoma, sans-serif';
        ctx.fillText(bizType, 70, 305);

        // سطر 3: رمز المرور PIN
        ctx.textAlign = 'right';
        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 17px "Cairo", "Segoe UI", Tahoma, sans-serif';
        ctx.fillText('🔑  رمز المرور السري (PIN):', 600, 385);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#4ade80';
        ctx.font = '900 26px "Cairo", monospace, Tahoma, sans-serif';
        ctx.fillText(adminPin, 70, 388);

        // 5. شريط التذييل والتوثيق
        ctx.textAlign = 'center';
        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 13px "Cairo", "Segoe UI", Tahoma, sans-serif';
        const todayStr = new Date().toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
        ctx.fillText(`⚡ نظام بَيَان POS (Fashion Edition v${window.appVersion || '5.2.1'}) | تاريخ التفعيل: ${todayStr}`, 340, 460);

        ctx.fillStyle = '#f59e0b';
        ctx.font = 'bold 12px "Cairo", "Segoe UI", Tahoma, sans-serif';
        ctx.fillText('🔒 تنبيه أمني: يرجى الاحتفاظ بهذه الصورة في مكان آمن وعدم مشاركة الرمز مع أي شخص', 340, 485);

        // 6. تحميل فوري ولحظي بدون أي انتظار
        const link = document.createElement('a');
        const cleanName = String(adminName).replace(/[^a-zA-Z0-9\u0621-\u064A_-]/g, '_');
        link.download = `Bayan_POS_Admin_${cleanName || 'Credentials'}.png`;
        link.href = canvas.toDataURL('image/png');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        if (typeof showToast === 'function') {
            showToast('✅ تم حفظ كارت بيانات الدخول كصورة فورية بنجاح!', 'success');
        }
        if (typeof BayanBarcode !== 'undefined' && typeof BayanBarcode.playBeep === 'function') {
            BayanBarcode.playBeep(true);
        }
    } catch (e) {
        console.error('Canvas credentials export error:', e);
        const card = document.getElementById('setupSuccessCard');
        if (typeof html2canvas === 'function' && card) {
            html2canvas(card, { backgroundColor: '#0f172a', scale: 2 }).then(canvas => {
                const link = document.createElement('a');
                link.download = 'Bayan_POS_Credentials.png';
                link.href = canvas.toDataURL('image/png');
                link.click();
            });
        }
    }
};

window.closeSetupSuccessAndEnter = function () {
    const successModal = document.getElementById('setupSuccessModal');
    if (successModal) successModal.classList.add('hidden');

    document.getElementById('loginModal').classList.add('hidden');
    document.body.classList.remove('is-logged-out');

    // إخفاء ويدجت الخلفية
    const wpBar = document.getElementById('quickWpBar');
    const infoWidget = document.getElementById('quickInfoWidget');
    if (wpBar) wpBar.classList.add('hidden');
    if (infoWidget) infoWidget.classList.add('hidden');

    if (typeof applyBusinessTypeUI === 'function') {
        try { applyBusinessTypeUI(); } catch (_) { }
    }
    switchSection('dashboard');
    updateNotifications();
};

// ================= ربط مستمعات الفلاتر الزمنية لحفظ حالة التصفية التلقائية للأقسام =================
const bindDateFilterListeners = function () {
    const configs = [
        { type: 'invoices', periodId: 'invoicesPeriodFilter', fromId: 'invoicesDateFrom', toId: 'invoicesDateTo' },
        { type: 'analysis', periodId: 'anPeriodFilter', fromId: 'anDateFrom', toId: 'anDateTo' },
        { type: 'history', periodId: 'historyPeriodFilter', fromId: 'historyDateFrom', toId: 'historyDateTo' },
        { type: 'warehouse-report', periodId: 'wrPeriodFilter', fromId: 'wrStartDate', toId: 'wrEndDate' },
        { type: 'daily-report', periodId: 'dailyReportPeriodFilter', fromId: 'reportDateFrom', toId: 'reportDateTo' },
        { type: 'statement', periodId: 'stmtPeriodFilter', fromId: 'stmtDateFrom', toId: 'stmtDateTo' }
    ];

    const saveState = (cfg) => {
        const p = document.getElementById(cfg.periodId)?.value || null;
        const f = document.getElementById(cfg.fromId)?.value || null;
        const t = document.getElementById(cfg.toId)?.value || null;
        if (!window.savedSectionDateFilters) window.savedSectionDateFilters = {};
        window.savedSectionDateFilters[cfg.type] = { periodFilter: p, dateFrom: f, dateTo: t };
    };

    configs.forEach(cfg => {
        [cfg.periodId, cfg.fromId, cfg.toId].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.addEventListener('change', () => saveState(cfg));
            }
        });
    });
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindDateFilterListeners);
} else {
    bindDateFilterListeners();
}

// 🔒 تمت إزالة ثغرة إعادة ضبط رمز المدير غير المصادق عليها — تغيير كلمة المرور يتم من الإعدادات بعد التحقق من الجلسة الصالحة فقط.

// =========================================================================
// 🧭 دعم وتأكيد تكامل صلاحيات التنقل والبحث (docs_navigate) مع محرك المستخدمين
// =========================================================================
if (typeof window.checkPermission !== 'function' && typeof checkPermission === 'function') {
    window.checkPermission = checkPermission;
}
if (typeof window.hasPermission !== 'function' && typeof hasPermission === 'function') {
    window.hasPermission = hasPermission;
}



// =========================================================================
// ⚙️ تخصيص أعمدة جدول طاقم العمل والصلاحيات (إظهار / إخفاء الأعمدة)
// =========================================================================
(function initUsersTableColumnCustomizer() {
    const STORAGE_KEY = 'bayan_users_cols_v1';
    const COLUMNS = [
        { idx: 0, label: '👤 اسم الموظف' },
        { idx: 1, label: '🔑 رمز PIN' },
        { idx: 2, label: '💳 كارت NFC' },
        { idx: 3, label: '🏷️ الدور والوظيفة' },
        { idx: 4, label: '🏢 الفرع المصرح به' },
        { idx: 5, label: '🔒 خصوصية الفواتير' },
        { idx: 6, label: '🟢 الحالة' },
        { idx: 7, label: '⚡ إجراءات التحكم' }
    ];

    function loadPrefs() {
        try {
            const raw = (typeof getStore === 'function') ? getStore(STORAGE_KEY) : localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : {};
        } catch (_) {
            return {};
        }
    }

    function savePrefs(prefs) {
        try {
            const str = JSON.stringify(prefs);
            if (typeof setStore === 'function') setStore(STORAGE_KEY, str);
            else localStorage.setItem(STORAGE_KEY, str);
        } catch (_) {}
    }

    function applyUsersColumnVisibility() {
        const table = document.querySelector('#set-tab-users .users-table');
        if (!table) return;
        const prefs = loadPrefs();
        const rows = table.querySelectorAll('tr');
        rows.forEach((row) => {
            const cells = row.children;
            for (let i = 0; i < COLUMNS.length; i++) {
                if (cells[i]) {
                    cells[i].style.display = (prefs[i] === false) ? 'none' : '';
                }
            }
        });
    }

    function injectCustomizerUI() {
        const tab = document.getElementById('set-tab-users');
        if (!tab || document.getElementById('usersColCustomizerBtn')) return;
        const headerActions = tab.querySelector('.settings-card-header > div:last-child');
        if (!headerActions) return;

        const wrap = document.createElement('div');
        wrap.style.cssText = 'position: relative; display: inline-flex; align-items: center;';

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'usersColCustomizerBtn';
        btn.innerHTML = '⚙️ تخصيص الأعمدة';
        btn.style.cssText = 'background: #f8fafc; color: #334155; border: 1.5px solid #cbd5e1; padding: 8px 14px; border-radius: 10px; font-weight: 800; font-size: 0.85rem; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: 0.2s;';

        const menu = document.createElement('div');
        menu.id = 'usersColCustomizerMenu';
        menu.className = 'hidden';
        menu.style.cssText = 'position: absolute !important; top: calc(100% + 8px) !important; right: 0 !important; left: auto !important; width: 390px !important; max-width: 92vw !important; background: #ffffff !important; border: 1.5px solid #cbd5e1 !important; border-radius: 14px !important; box-shadow: 0 16px 36px rgba(15,23,42,0.16) !important; padding: 14px !important; z-index: 99999 !important; direction: rtl !important; text-align: right !important; box-sizing: border-box !important;';

        const menuHeader = document.createElement('div');
        menuHeader.style.cssText = 'display: flex !important; align-items: center !important; justify-content: space-between !important; padding-bottom: 10px !important; margin-bottom: 10px !important; border-bottom: 1px solid #f1f5f9 !important; font-size: 0.88rem !important; font-weight: 800 !important; color: #1e293b !important;';
        menuHeader.innerHTML = '<span>⚙️ إظهار وإخفاء أعمدة الجدول</span>';
        menu.appendChild(menuHeader);

        const grid = document.createElement('div');
        grid.style.cssText = 'display: grid !important; grid-template-columns: 1fr 1fr !important; gap: 8px !important; width: 100% !important;';

        const prefs = loadPrefs();
        COLUMNS.forEach((col) => {
            const label = document.createElement('label');
            label.style.cssText = 'display: flex !important; align-items: center !important; justify-content: space-between !important; width: 100% !important; box-sizing: border-box !important; padding: 8px 10px !important; background: #f8fafc !important; border: 1px solid #e2e8f0 !important; border-radius: 9px !important; cursor: pointer !important; font-size: 0.8rem !important; font-weight: 700 !important; color: #1e293b !important; margin: 0 !important; gap: 6px !important; transition: 0.15s !important;';
            label.onmouseover = () => { label.style.background = '#eef2ff'; label.style.borderColor = '#c7d2fe'; };
            label.onmouseout = () => { label.style.background = '#f8fafc'; label.style.borderColor = '#e2e8f0'; };

            const span = document.createElement('span');
            span.textContent = col.label;
            span.style.cssText = 'white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important;';

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = (prefs[col.idx] !== false);
            cb.style.cssText = 'width: 16px !important; height: 16px !important; min-width: 16px !important; accent-color: #4f46e5 !important; cursor: pointer !important; margin: 0 !important;';
            cb.onchange = () => {
                const cur = loadPrefs();
                cur[col.idx] = cb.checked;
                savePrefs(cur);
                applyUsersColumnVisibility();
            };

            label.appendChild(span);
            label.appendChild(cb);
            grid.appendChild(label);
        });
        menu.appendChild(grid);

        btn.onclick = (e) => {
            e.stopPropagation();
            menu.classList.toggle('hidden');
        };
        document.addEventListener('click', (e) => {
            if (!wrap.contains(e.target)) menu.classList.add('hidden');
        });

        wrap.appendChild(btn);
        wrap.appendChild(menu);
        headerActions.insertBefore(wrap, headerActions.firstChild);

        const tbody = document.getElementById('usersTableBody');
        if (tbody && typeof MutationObserver !== 'undefined') {
            new MutationObserver(() => applyUsersColumnVisibility()).observe(tbody, { childList: true });
        }
        applyUsersColumnVisibility();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', injectCustomizerUI);
    } else {
        injectCustomizerUI();
    }
    window.applyUsersColumnVisibility = applyUsersColumnVisibility;
})();
