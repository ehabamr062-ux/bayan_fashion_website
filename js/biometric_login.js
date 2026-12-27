// ============================================================
//  الدخول بالبصمة من شاشة تسجيل الدخول — Bayan POS
//  ملف مستقل: WebAuthn (بصمة / وش / قفل الجهاز) للكاشير فقط.
//  بصمة المدير مقفولة في الأول، والدخول بالرقم السري شغال دايماً.
//  ما بنخزنش صورة بصمة ولا رقم سري: بنحفظ ربط الجهاز بالمستخدم
//  (معرّف الاعتماد + المفتاح العام) على الجهاز ده بس في localStorage،
//  فمش بيدخل النسخ الاحتياطي ولا بيتنقل لجهاز تاني.
// ============================================================
(function () {
    'use strict';

    var STORAGE_KEY = 'bayan_biometric_bindings_v1';
    var OPTOUT_KEY = 'bayan_biometric_optout_v1';

    // ---------- أدوات ترميز ----------
    function bufToB64url(buf) {
        var bytes = new Uint8Array(buf);
        var bin = '';
        for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    function b64urlToBuf(str) {
        var s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
        while (s.length % 4) s += '=';
        var bin = atob(s);
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return bytes.buffer;
    }
    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function randomChallenge() {
        var c = new Uint8Array(32);
        crypto.getRandomValues(c);
        return c;
    }

    // ---------- تعريف المستخدم ----------
    function isAdminUser(u) {
        return !!(u && (u.role === 'admin' || u.id === 1 || u.id === '1' || u.isAdmin));
    }
    function userKey(u) {
        if (u && u.id != null && String(u.id) !== '') return 'id:' + String(u.id);
        return 'name:' + String((u && u.name) || '');
    }
    function knownUsers() {
        var list = (typeof window !== 'undefined' && Array.isArray(window.users) && window.users.length)
            ? window.users : [];
        if (!list.length) {
            try {
                var cached = JSON.parse(localStorage.getItem('bayan_cached_users') || '[]');
                if (Array.isArray(cached)) list = cached;
            } catch (e) { /* كاش تالف: نكمل من غيره */ }
        }
        return list;
    }
    function findKnownUserByName(name) {
        var list = knownUsers();
        for (var i = 0; i < list.length; i++) {
            if (list[i] && list[i].name === name) return list[i];
        }
        return null;
    }

    // ---------- تخزين الربط على الجهاز ----------
    function loadBindings() {
        try {
            var raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
            return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
        } catch (e) { return {}; }
    }
    function saveBindings(map) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(map)); } catch (e) { /* ممتلئ/محظور */ }
    }
    function bindingForUser(u) {
        if (!u) return null;
        var map = loadBindings();
        var direct = map[userKey(u)];
        if (direct && direct.credentialId) return { key: userKey(u), binding: direct };
        // احتياطي بالاسم لو الـ id اتغير شكله بين الكاش وقاعدة البيانات
        var keys = Object.keys(map);
        for (var i = 0; i < keys.length; i++) {
            var b = map[keys[i]];
            if (b && b.credentialId && b.userName === u.name) return { key: keys[i], binding: b };
        }
        return null;
    }
    function bindingForName(name) {
        var u = findKnownUserByName(name);
        if (u) return bindingForUser(u);
        var map = loadBindings();
        var keys = Object.keys(map);
        for (var i = 0; i < keys.length; i++) {
            if (map[keys[i]] && map[keys[i]].userName === name) {
                return { key: keys[i], binding: map[keys[i]] };
            }
        }
        return null;
    }
    function removeBinding(key) {
        var map = loadBindings();
        if (map[key]) { delete map[key]; saveBindings(map); return true; }
        return false;
    }
    function loadOptouts() {
        try {
            var raw = JSON.parse(localStorage.getItem(OPTOUT_KEY) || '{}');
            return (raw && typeof raw === 'object') ? raw : {};
        } catch (e) { return {}; }
    }

    // ---------- دعم الجهاز ----------
    function supportState() {
        if (typeof window === 'undefined') return { ok: false, reason: 'غير متاح' };
        if (!window.isSecureContext) {
            return { ok: false, reason: 'البصمة محتاجة اتصال آمن (HTTPS) أو نسخة المتصفح المثبتة' };
        }
        if (!window.PublicKeyCredential || !navigator.credentials ||
            typeof navigator.credentials.create !== 'function' ||
            typeof navigator.credentials.get !== 'function') {
            return { ok: false, reason: 'المتصفح ده ما بيدعمش الدخول بالبصمة' };
        }
        if (!window.crypto || !crypto.subtle) {
            return { ok: false, reason: 'المتصفح ده ما بيدعمش التحقق الآمن للبصمة' };
        }
        return { ok: true };
    }
    var platformAvailable = null; // null = لسه ما اتفحصش
    function checkPlatformAuthenticator() {
        var s = supportState();
        if (!s.ok) { platformAvailable = false; return Promise.resolve(false); }
        if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') {
            platformAvailable = true;
            return Promise.resolve(true);
        }
        return PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
            .then(function (v) { platformAvailable = !!v; return platformAvailable; })
            .catch(function () { platformAvailable = false; return false; });
    }

    function showLoginError(msg) {
        var el = document.getElementById('loginErrorMsg');
        if (el) { el.innerText = msg; el.style.display = 'block'; }
        else if (typeof showToast === 'function') showToast(msg, 'error');
    }
    function clearLoginError() {
        var el = document.getElementById('loginErrorMsg');
        if (el) { el.innerText = ''; el.style.display = 'none'; }
    }
    function toast(msg, type) {
        if (typeof showToast === 'function') showToast(msg, type || 'success');
    }

    // ---------- التحقق من إثبات البصمة (توقيع الجهاز) ----------
    // توقيع ECDSA في WebAuthn بييجي بصيغة DER، وWebCrypto عايزه r||s خام.
    function derToRawEcdsa(der, size) {
        var bytes = new Uint8Array(der);
        if (bytes[0] !== 0x30) throw new Error('bad der');
        var offset = 2;
        if (bytes[1] & 0x80) offset += (bytes[1] & 0x7f);
        function readInt() {
            if (bytes[offset] !== 0x02) throw new Error('bad der int');
            var len = bytes[offset + 1];
            var start = offset + 2;
            var val = bytes.slice(start, start + len);
            offset = start + len;
            while (val.length > size && val[0] === 0) val = val.slice(1);
            var out = new Uint8Array(size);
            out.set(val, size - val.length);
            return out;
        }
        var r = readInt();
        var s = readInt();
        var raw = new Uint8Array(size * 2);
        raw.set(r, 0); raw.set(s, size);
        return raw.buffer;
    }

    function verifyProofForUser(user, proof) {
        // بيرجع {ok:true} أو {ok:false,msg}. بيتحقق من الربط والتحدي
        // والأصل والبصمة الفعلية (UV) وتوقيع الجهاز بالمفتاح العام المحفوظ.
        return Promise.resolve().then(function () {
            if (!user || isAdminUser(user)) {
                return { ok: false, msg: 'بصمة المدير مقفولة حالياً، ادخل برقم المدير السري.' };
            }
            if (user.isFrozen) {
                return { ok: false, msg: 'الحساب مجمّد من مدير النظام، راجعه الأول.' };
            }
            var found = bindingForUser(user);
            if (!found) return { ok: false, msg: 'البصمة مش مفعلة للحساب ده على الجهاز ده.' };
            var binding = found.binding;
            if (!proof || proof.credentialId !== binding.credentialId) {
                return { ok: false, msg: 'البصمة دي مش مربوطة بالحساب المختار.' };
            }
            var clientData;
            try {
                clientData = JSON.parse(new TextDecoder().decode(b64urlToBuf(proof.clientDataJSON)));
            } catch (e) {
                return { ok: false, msg: 'بيانات التحقق من البصمة مش سليمة.' };
            }
            if (clientData.type !== 'webauthn.get') {
                return { ok: false, msg: 'بيانات التحقق من البصمة مش سليمة.' };
            }
            if (clientData.challenge !== proof.challenge) {
                return { ok: false, msg: 'انتهت محاولة البصمة، جرّب تاني.' };
            }
            if (clientData.origin !== window.location.origin) {
                return { ok: false, msg: 'بيانات التحقق من البصمة مش سليمة.' };
            }
            var authData = new Uint8Array(b64urlToBuf(proof.authenticatorData));
            if (authData.length < 37) return { ok: false, msg: 'بيانات التحقق من البصمة مش سليمة.' };
            var flags = authData[32];
            var userPresent = !!(flags & 0x01);
            var userVerified = !!(flags & 0x04);
            if (!userPresent || !userVerified) {
                return { ok: false, msg: 'لازم تأكيد البصمة أو قفل الجهاز للدخول.' };
            }
            var signCount = ((authData[33] << 24) | (authData[34] << 16) |
                (authData[35] << 8) | authData[36]) >>> 0;
            if (signCount > 0 && binding.signCount > 0 && signCount <= binding.signCount) {
                return { ok: false, msg: 'محاولة بصمة قديمة مرفوضة، جرّب تاني.' };
            }
            return crypto.subtle.digest('SHA-256', new TextEncoder().encode(window.location.hostname))
                .then(function (rpHash) {
                    var expected = new Uint8Array(rpHash);
                    for (var i = 0; i < 32; i++) {
                        if (authData[i] !== expected[i]) {
                            return { ok: false, msg: 'بيانات التحقق من البصمة مش سليمة.' };
                        }
                    }
                    return crypto.subtle.digest('SHA-256', b64urlToBuf(proof.clientDataJSON))
                        .then(function (clientHash) {
                            var signed = new Uint8Array(authData.length + 32);
                            signed.set(authData, 0);
                            signed.set(new Uint8Array(clientHash), authData.length);
                            var isRsa = binding.alg === -257;
                            var importAlg = isRsa
                                ? { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
                                : { name: 'ECDSA', namedCurve: 'P-256' };
                            var verifyAlg = isRsa
                                ? { name: 'RSASSA-PKCS1-v1_5' }
                                : { name: 'ECDSA', hash: 'SHA-256' };
                            return crypto.subtle.importKey(
                                'spki', b64urlToBuf(binding.publicKey), importAlg, false, ['verify']
                            ).then(function (key) {
                                var signature = b64urlToBuf(proof.signature);
                                if (!isRsa) signature = derToRawEcdsa(signature, 32);
                                return crypto.subtle.verify(verifyAlg, key, signature, signed.buffer);
                            }).then(function (valid) {
                                if (!valid) {
                                    return { ok: false, msg: 'التحقق من البصمة فشل، ادخل بالرقم السري.' };
                                }
                                if (signCount > 0) {
                                    var map = loadBindings();
                                    if (map[found.key]) {
                                        map[found.key].signCount = signCount;
                                        saveBindings(map);
                                    }
                                }
                                return { ok: true };
                            });
                        });
                })
                .catch(function () {
                    return { ok: false, msg: 'التحقق من البصمة فشل، ادخل بالرقم السري.' };
                });
        });
    }

    // ---------- تفعيل البصمة بعد الدخول بالرقم السري ----------
    function enrollCurrentUser() {
        var user = window.currentUser;
        if (!user) return Promise.resolve({ ok: false, msg: 'سجّل دخولك بالرقم السري الأول.' });
        if (isAdminUser(user)) {
            return Promise.resolve({ ok: false, msg: 'بصمة المدير مقفولة حالياً.' });
        }
        if (user.isFrozen) return Promise.resolve({ ok: false, msg: 'الحساب مجمّد.' });
        var s = supportState();
        if (!s.ok) return Promise.resolve({ ok: false, msg: s.reason });
        return checkPlatformAuthenticator().then(function (available) {
            if (!available) {
                return { ok: false, msg: 'الجهاز ده ما فيهوش بصمة أو قفل جهاز مفعّل.' };
            }
            var existing = bindingForUser(user);
            var challenge = randomChallenge();
            var options = {
                publicKey: {
                    challenge: challenge,
                    rp: { name: 'Bayan POS' },
                    user: {
                        id: new TextEncoder().encode(userKey(user)),
                        name: String(user.name || ''),
                        displayName: String(user.name || '')
                    },
                    pubKeyCredParams: [
                        { type: 'public-key', alg: -7 },
                        { type: 'public-key', alg: -257 }
                    ],
                    authenticatorSelection: {
                        authenticatorAttachment: 'platform',
                        userVerification: 'required',
                        residentKey: 'preferred'
                    },
                    attestation: 'none',
                    timeout: 60000
                }
            };
            if (existing) {
                options.publicKey.excludeCredentials = [{
                    type: 'public-key',
                    id: b64urlToBuf(existing.binding.credentialId),
                    transports: ['internal']
                }];
            }
            return navigator.credentials.create(options).then(function (cred) {
                if (!cred || !cred.response ||
                    typeof cred.response.getPublicKey !== 'function' ||
                    !cred.response.getPublicKey()) {
                    return { ok: false, msg: 'المتصفح ما سلّمش مفتاح البصمة، ادخل بالرقم السري.' };
                }
                var clientData = JSON.parse(
                    new TextDecoder().decode(cred.response.clientDataJSON));
                if (clientData.type !== 'webauthn.create' ||
                    clientData.challenge !== bufToB64url(challenge.buffer) ||
                    clientData.origin !== window.location.origin) {
                    return { ok: false, msg: 'بيانات تفعيل البصمة مش سليمة.' };
                }
                var map = loadBindings();
                // شيل أي ربط قديم لنفس المستخدم قبل الحفظ
                Object.keys(map).forEach(function (k) {
                    if (map[k] && map[k].userName === user.name) delete map[k];
                });
                map[userKey(user)] = {
                    userId: user.id != null ? String(user.id) : null,
                    userName: String(user.name || ''),
                    credentialId: bufToB64url(cred.rawId),
                    publicKey: bufToB64url(cred.response.getPublicKey()),
                    alg: (typeof cred.response.getPublicKeyAlgorithm === 'function')
                        ? cred.response.getPublicKeyAlgorithm() : -7,
                    signCount: 0,
                    createdAt: new Date().toISOString()
                };
                saveBindings(map);
                var optouts = loadOptouts();
                delete optouts[userKey(user)];
                try { localStorage.setItem(OPTOUT_KEY, JSON.stringify(optouts)); } catch (e) {}
                refreshLoginBiometricUI();
                refreshManagerPanel();
                return { ok: true, msg: 'اتفعّلت البصمة على الجهاز ده لحسابك.' };
            }).catch(function (err) {
                if (err && err.name === 'InvalidStateError') {
                    return { ok: false, msg: 'البصمة مفعّلة أصلاً للحساب ده على الجهاز ده.' };
                }
                if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
                    return { ok: false, msg: 'اتلغت عملية البصمة، والدخول بالرقم السري شغال.' };
                }
                return { ok: false, msg: 'ما قدرناش نفعّل البصمة على الجهاز ده، والدخول بالرقم السري شغال.' };
            });
        });
    }

    // ---------- الدخول بالبصمة من شاشة تسجيل الدخول ----------
    var loginInProgress = false;
    function loginWithBiometric() {
        if (loginInProgress) return;
        clearLoginError();
        var select = document.getElementById('loginUsernameInput');
        var name = select ? String(select.value || '').trim() : '';
        if (!name) { showLoginError('⚠️ اختر المستخدم الأول، وبعدين دوس الدخول بالبصمة.'); return; }
        var known = findKnownUserByName(name);
        if (known && isAdminUser(known)) {
            showLoginError('🔒 بصمة المدير مقفولة حالياً، ادخل برقم المدير السري.');
            return;
        }
        if (known && known.isFrozen) {
            showLoginError('🚫 الحساب مجمّد من مدير النظام، راجعه الأول.');
            return;
        }
        var found = bindingForName(name);
        if (!found) {
            showLoginError('البصمة مش مفعّلة للحساب ده على الجهاز ده، ادخل بالرقم السري وفعّلها بعد الدخول.');
            return;
        }
        var s = supportState();
        if (!s.ok) { showLoginError(s.reason + '، ادخل بالرقم السري.'); return; }
        if (typeof window.BayanBiometricCompleteLogin !== 'function') {
            showLoginError('الدخول بالبصمة مش جاهز، ادخل بالرقم السري.');
            return;
        }
        loginInProgress = true;
        setLoginButtonBusy(true);
        var challenge = randomChallenge();
        navigator.credentials.get({
            publicKey: {
                challenge: challenge,
                allowCredentials: [{
                    type: 'public-key',
                    id: b64urlToBuf(found.binding.credentialId),
                    transports: ['internal']
                }],
                userVerification: 'required',
                timeout: 60000
            }
        }).then(function (assertion) {
            if (!assertion || !assertion.response) throw new Error('empty assertion');
            var proof = {
                credentialId: bufToB64url(assertion.rawId),
                challenge: bufToB64url(challenge.buffer),
                clientDataJSON: bufToB64url(assertion.response.clientDataJSON),
                authenticatorData: bufToB64url(assertion.response.authenticatorData),
                signature: bufToB64url(assertion.response.signature)
            };
            return window.BayanBiometricCompleteLogin(name, proof);
        }).then(function (result) {
            if (!result || !result.ok) {
                showLoginError((result && result.msg) || 'الدخول بالبصمة ما تمش، ادخل بالرقم السري.');
            }
        }).catch(function (err) {
            if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
                showLoginError('اتلغت عملية البصمة أو ما اتعرفتش، ادخل بالرقم السري.');
            } else {
                showLoginError('الدخول بالبصمة ما تمش على الجهاز ده، ادخل بالرقم السري.');
            }
        }).then(function () {
            loginInProgress = false;
            setLoginButtonBusy(false);
            refreshLoginBiometricUI();
        });
    }
    function setLoginButtonBusy(busy) {
        var btn = document.getElementById('bayanBiometricLoginBtn');
        if (btn) {
            btn.disabled = !!busy;
            btn.style.opacity = busy ? '0.65' : '1';
            var label = btn.querySelector('[data-bio-label]');
            if (label) label.textContent = busy ? 'جاري التحقق من البصمة…' : 'الدخول بالبصمة';
        }
    }

    // ---------- واجهة شاشة تسجيل الدخول ----------
    function ensureLoginUI() {
        var form = document.getElementById('standardLoginForm');
        if (!form || document.getElementById('bayanBiometricLoginWrap')) return;
        var wrap = document.createElement('div');
        wrap.id = 'bayanBiometricLoginWrap';
        wrap.style.cssText = 'margin-top:12px;';
        wrap.innerHTML =
            '<button type="button" id="bayanBiometricLoginBtn" ' +
            'style="width:100%;height:50px;border-radius:13px;border:1.5px solid rgba(167,243,208,.85);' +
            'background:rgba(255,255,255,.14);color:#ffffff;font-size:1.02rem;font-weight:900;cursor:pointer;' +
            'display:none;align-items:center;justify-content:center;gap:9px;">' +
            '<span style="font-size:1.25rem;">🖐️</span>' +
            '<span data-bio-label>الدخول بالبصمة</span></button>' +
            '<div id="bayanBiometricLoginNote" style="display:none;margin-top:8px;text-align:center;' +
            'color:#d1fae5;font-size:.82rem;font-weight:800;line-height:1.6;"></div>';
        // قبل شارة NFC عشان تفضل آخر عنصر في النموذج زي ما هي
        var nfc = form.lastElementChild;
        if (nfc) form.insertBefore(wrap, nfc);
        else form.appendChild(wrap);
        wrap.querySelector('#bayanBiometricLoginBtn')
            .addEventListener('click', loginWithBiometric);
        var select = document.getElementById('loginUsernameInput');
        if (select) select.addEventListener('change', refreshLoginBiometricUI);
    }
    function refreshLoginBiometricUI() {
        ensureLoginUI();
        var btn = document.getElementById('bayanBiometricLoginBtn');
        var note = document.getElementById('bayanBiometricLoginNote');
        if (!btn || !note) return;
        var select = document.getElementById('loginUsernameInput');
        var name = select ? String(select.value || '').trim() : '';
        btn.style.display = 'none';
        note.style.display = 'none';
        if (!name) return;
        var known = findKnownUserByName(name);
        if (known && isAdminUser(known)) {
            note.textContent = '🔒 بصمة المدير مقفولة حالياً، الدخول برقم المدير السري.';
            note.style.display = 'block';
            return;
        }
        var s = supportState();
        if (!s.ok) {
            note.textContent = s.reason + '، والدخول بالرقم السري شغال.';
            note.style.display = 'block';
            return;
        }
        if (platformAvailable === false) {
            note.textContent = 'الجهاز ده ما فيهوش بصمة أو قفل جهاز مفعّل، والدخول بالرقم السري شغال.';
            note.style.display = 'block';
            return;
        }
        if (bindingForName(name)) {
            btn.style.display = 'flex';
        } else {
            note.textContent = '🖐️ البصمة مش مفعّلة للحساب ده على الجهاز ده، ادخل بالرقم السري وفعّلها بعد الدخول.';
            note.style.display = 'block';
        }
    }

    // ---------- نافذة التفعيل بعد الدخول بالرقم السري ----------
    function closeEnrollModal() {
        var m = document.getElementById('bayanBiometricModal');
        if (m) m.remove();
    }
    function openEnrollModal() {
        var user = window.currentUser;
        if (!user || isAdminUser(user)) return;
        closeEnrollModal();
        var enrolled = !!bindingForUser(user);
        var modal = document.createElement('div');
        modal.id = 'bayanBiometricModal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:200000;background:rgba(2,20,14,.62);' +
            'display:flex;align-items:center;justify-content:center;padding:18px;box-sizing:border-box;';
        modal.innerHTML =
            '<div style="background:#ffffff;color:#0f172a;border-radius:20px;max-width:420px;width:100%;' +
            'padding:26px 24px;box-shadow:0 24px 60px rgba(0,0,0,.4);text-align:right;direction:rtl;">' +
            '<div style="font-size:2.2rem;text-align:center;">🖐️</div>' +
            '<h3 style="margin:8px 0 8px;text-align:center;font-size:1.2rem;font-weight:900;color:#045c40;">' +
            (enrolled ? 'البصمة مفعّلة على الجهاز ده' : 'الدخول بالبصمة على الجهاز ده') + '</h3>' +
            '<p style="margin:0 0 16px;text-align:center;color:#334155;font-weight:700;line-height:1.8;font-size:.95rem;">' +
            (enrolled
                ? 'حسابك (' + esc(user.name) + ') يقدر يدخل ببصمة الجهاز ده من شاشة تسجيل الدخول. الرقم السري شغال برضه في أي وقت.'
                : 'فعّل بصمتك على الجهاز ده عشان تدخل حسابك (' + esc(user.name) +
                  ') من شاشة تسجيل الدخول من غير ما تكتب الرقم السري كل مرة. الرقم السري هيفضل شغال دايماً.') +
            '</p>' +
            (enrolled ? '' :
                '<label style="display:flex;align-items:center;gap:9px;justify-content:center;margin:0 0 16px;' +
                'font-weight:800;color:#334155;cursor:pointer;">' +
                '<input type="checkbox" id="bayanBiometricDontShow" style="width:19px;height:19px;accent-color:#059669;">' +
                'ما تعرضش الاختيار ده تاني</label>') +
            '<div style="display:flex;gap:10px;flex-wrap:wrap;">' +
            (enrolled
                ? '<button type="button" id="bayanBiometricDisableBtn" style="flex:1;height:48px;border-radius:12px;' +
                  'border:1.5px solid #fca5a5;background:#fef2f2;color:#991b1b;font-weight:900;cursor:pointer;">إلغاء بصمتي على الجهاز ده</button>'
                : '<button type="button" id="bayanBiometricEnableBtn" style="flex:1;height:48px;border-radius:12px;' +
                  'border:none;background:linear-gradient(135deg,#10b981,#059669);color:#fff;font-weight:900;' +
                  'font-size:1rem;cursor:pointer;">فعّل البصمة</button>') +
            '<button type="button" id="bayanBiometricLaterBtn" style="flex:1;height:48px;border-radius:12px;' +
            'border:1.5px solid #cbd5e1;background:#f8fafc;color:#334155;font-weight:900;cursor:pointer;">' +
            (enrolled ? 'تمام' : 'مش دلوقتي') + '</button>' +
            '</div></div>';
        document.body.appendChild(modal);
        modal.querySelector('#bayanBiometricLaterBtn').addEventListener('click', function () {
            var dontShow = modal.querySelector('#bayanBiometricDontShow');
            if (dontShow && dontShow.checked && window.currentUser) {
                var optouts = loadOptouts();
                optouts[userKey(window.currentUser)] = true;
                try { localStorage.setItem(OPTOUT_KEY, JSON.stringify(optouts)); } catch (e) {}
            }
            closeEnrollModal();
        });
        var enableBtn = modal.querySelector('#bayanBiometricEnableBtn');
        if (enableBtn) enableBtn.addEventListener('click', function () {
            enableBtn.disabled = true;
            enableBtn.textContent = 'جاري التفعيل…';
            enrollCurrentUser().then(function (result) {
                toast(result.msg, result.ok ? 'success' : 'warning');
                closeEnrollModal();
                refreshHeaderButton();
            });
        });
        var disableBtn = modal.querySelector('#bayanBiometricDisableBtn');
        if (disableBtn) disableBtn.addEventListener('click', function () {
            var found = bindingForUser(window.currentUser);
            if (found) removeBinding(found.key);
            toast('اتلغت بصمتك على الجهاز ده، والدخول بالرقم السري شغال.', 'info');
            closeEnrollModal();
            refreshLoginBiometricUI();
            refreshManagerPanel();
            refreshHeaderButton();
        });
    }
    function maybeOfferEnrollment(method) {
        if (method !== 'pin') return; // التفعيل بعد الدخول بالرقم السري بس
        var user = window.currentUser;
        if (!user || isAdminUser(user) || user.isFrozen) return;
        if (bindingForUser(user)) return;
        if (loadOptouts()[userKey(user)]) return;
        if (!supportState().ok) return;
        checkPlatformAuthenticator().then(function (available) {
            if (!available) return;
            // استنى الشاشة تستقر بعد الدخول
            setTimeout(function () {
                if (window.currentUser && !bindingForUser(window.currentUser)) openEnrollModal();
            }, 900);
        });
    }

    // ---------- زرار البصمة في الشريط العلوي للكاشير ----------
    function ensureHeaderButton() {
        var display = document.getElementById('currentUserDisplay');
        if (!display || document.getElementById('bayanBiometricHeaderBtn')) return;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'bayanBiometricHeaderBtn';
        btn.title = 'بصمة الدخول على الجهاز ده';
        btn.textContent = '🖐️';
        btn.style.cssText = 'display:none;align-items:center;justify-content:center;width:38px;height:38px;' +
            'border-radius:10px;border:1.5px solid rgba(52,211,153,.7);background:rgba(16,185,129,.14);' +
            'font-size:1.05rem;cursor:pointer;flex-shrink:0;';
        btn.addEventListener('click', openEnrollModal);
        display.parentNode.insertBefore(btn, display.nextSibling);
    }
    function refreshHeaderButton() {
        ensureHeaderButton();
        var btn = document.getElementById('bayanBiometricHeaderBtn');
        if (!btn) return;
        var user = window.currentUser;
        var show = !!(user && !isAdminUser(user) && supportState().ok);
        btn.style.display = show ? 'inline-flex' : 'none';
    }

    // ---------- لوحة المدير: إلغاء بصمة أي كاشير على الجهاز ده ----------
    var lastPanelSignature = '';
    function refreshManagerPanel() {
        var tab = document.getElementById('set-tab-users');
        if (!tab) return;
        var panel = document.getElementById('bayanBiometricManagerPanel');
        var user = window.currentUser;
        if (!user || !isAdminUser(user)) {
            if (panel) panel.style.display = 'none';
            lastPanelSignature = '';
            return;
        }
        if (!panel) {
            panel = document.createElement('div');
            panel.id = 'bayanBiometricManagerPanel';
            panel.className = 'settings-modern-card';
            panel.style.cssText = 'margin-top:20px;background:#ffffff;border:1.5px solid #e2e8f0;' +
                'border-radius:14px;padding:18px 20px;direction:rtl;text-align:right;';
            var container = tab.firstElementChild || tab;
            container.appendChild(panel);
        }
        var map = loadBindings();
        var keys = Object.keys(map);
        var signature = keys.map(function (k) {
            return k + ':' + (map[k].userName || '') + ':' + (map[k].createdAt || '');
        }).join('|');
        panel.style.display = 'block';
        if (signature === lastPanelSignature && panel.innerHTML) return;
        lastPanelSignature = signature;
        var rows = keys.length ? keys.map(function (k) {
            var b = map[k];
            var when = '';
            try {
                when = b.createdAt
                    ? new Date(b.createdAt).toLocaleDateString('ar-EG') : '';
            } catch (e) { when = ''; }
            return '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;' +
                'flex-wrap:wrap;padding:12px 0;border-top:1px solid #e2e8f0;">' +
                '<div><div style="font-weight:900;color:#0f172a;">🖐️ ' + esc(b.userName || 'موظف') + '</div>' +
                '<div style="color:#64748b;font-size:.82rem;font-weight:700;">بصمة مفعّلة على الجهاز ده' +
                (when ? ' من ' + esc(when) : '') + '</div></div>' +
                '<button type="button" data-bio-revoke="' + esc(k) + '" style="height:40px;padding:0 16px;' +
                'border-radius:10px;border:1.5px solid #fca5a5;background:#fef2f2;color:#991b1b;' +
                'font-weight:900;cursor:pointer;">إلغاء البصمة</button></div>';
        }).join('')
            : '<p style="margin:12px 0 0;color:#64748b;font-weight:700;line-height:1.8;">' +
              'مفيش بصمات مفعّلة على الجهاز ده لسه. الكاشير يفعّل بصمته بنفسه بعد ما يدخل برقمه السري.</p>';
        panel.innerHTML =
            '<h3 style="margin:0;font-size:1.05rem;font-weight:900;color:#0f172a;">🖐️ بصمة دخول الكاشير</h3>' +
            '<p style="margin:6px 0 4px;color:#64748b;font-size:.85rem;font-weight:700;line-height:1.8;">' +
            'البصمة مربوطة بالجهاز ده بس ومش بتتنقل مع النسخ الاحتياطي. بصمة المدير مقفولة حالياً، ' +
            'والدخول بالرقم السري شغال دايماً. تقدر تلغي بصمة أي كاشير من هنا على الجهاز ده.</p>' + rows;
        panel.querySelectorAll('[data-bio-revoke]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                var key = btn.getAttribute('data-bio-revoke');
                var binding = loadBindings()[key];
                removeBinding(key);
                lastPanelSignature = '';
                toast('اتلغت بصمة ' + ((binding && binding.userName) || 'الكاشير') +
                    ' على الجهاز ده.', 'info');
                refreshManagerPanel();
                refreshLoginBiometricUI();
            });
        });
    }

    // ---------- التشغيل ----------
    function init() {
        ensureLoginUI();
        checkPlatformAuthenticator().then(refreshLoginBiometricUI);
        refreshLoginBiometricUI();
        refreshHeaderButton();
        refreshManagerPanel();
        window.addEventListener('bayan:login-success', function (ev) {
            var method = ev && ev.detail && ev.detail.method;
            refreshHeaderButton();
            refreshManagerPanel();
            maybeOfferEnrollment(method);
        });
        // قائمة المستخدمين بتتملى بعد تحميل البيانات، فبنحدّث الشكل دورياً بخفة
        setInterval(function () {
            var modal = document.getElementById('loginModal');
            var loginVisible = modal && !modal.classList.contains('hidden') &&
                modal.style.display !== 'none';
            if (loginVisible) refreshLoginBiometricUI();
            refreshHeaderButton();
            var tab = document.getElementById('set-tab-users');
            if (tab && !tab.classList.contains('hidden')) refreshManagerPanel();
        }, 2000);
    }
    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', init);
        } else {
            init();
        }
    }

    window.BayanBiometric = {
        isAdminUser: isAdminUser,
        supportState: supportState,
        verifyProofForUser: verifyProofForUser,
        enrollCurrentUser: enrollCurrentUser,
        loginWithBiometric: loginWithBiometric,
        bindingForName: bindingForName,
        _test: {
            bufToB64url: bufToB64url,
            b64urlToBuf: b64urlToBuf,
            derToRawEcdsa: derToRawEcdsa,
            userKey: userKey,
            loadBindings: loadBindings
        }
    };
})();
