// ============================================================
// بحث وفلترة السلة (بيع / شراء) بفهرس ذاكرة سريع
// ------------------------------------------------------------
// المشكلة القديمة: كل حرف كان يقرأ innerText لكل صف من الشاشة،
// وده بطيء، وبيشوف كل اختيارات المقاس/اللون/الوحدة حتى غير المختارة،
// وكلام الأزرار، ومش بيشوف قيم خانات الكمية والسعر، ولا بيطبّع العربي
// والأرقام العربية، وبعد إعادة رسم السلة كانت الفلترة بتضيع.
//
// هنا الفهرس بيتبني مرة واحدة من بيانات السلة نفسها (الاسم، الكود،
// الباركود، المقاس واللون والوحدة المختارة فقط، التصنيف، البراند،
// الكمية والسعر والإجمالي)، وبعدين كل حرف بيبحث في الفهرس:
// كلمات وكود وأرقام مربوطة بسطورها، والبحث الجزئي في مفردات الفهرس،
// من غير قراءة الشاشة ولا إعادة حساب ولا لمس البيع أو الحسابات.
// ============================================================
(function () {
    'use strict';

    var DIGITS = {
        '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
        '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
        '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
        '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9'
    };

    function normalize(value) {
        if (typeof window !== 'undefined' && typeof window.normalizeSearchQuery === 'function') {
            return window.normalizeSearchQuery(value);
        }
        if (value === null || value === undefined) return '';
        return String(value).trim().toLowerCase()
            .replace(/[٠-٩۰-۹]/g, function (d) { return DIGITS[d] || d; })
            .replace(/[أإآٱ]/g, 'ا')
            .replace(/ة/g, 'ه')
            .replace(/[ىي]/g, 'ي')
            .replace(/ؤ/g, 'و')
            .replace(/ئ/g, 'ي')
            .replace(/[\u064B-\u065F\u0670]/g, '')
            .replace(/\u0640/g, '')
            .replace(/\s+/g, ' ');
    }

    function compact(value) {
        return normalize(value).replace(/[^a-z0-9\u0600-\u06FF]/g, '');
    }

    function pushValue(list, value) {
        if (value === null || value === undefined) return;
        if (typeof value === 'object') return;
        var text = String(value).trim();
        if (text && text !== '-' && text !== '---') list.push(text);
    }

    function pushFields(list, source, fields) {
        if (!source || typeof source !== 'object') return;
        for (var i = 0; i < fields.length; i++) pushValue(list, source[fields[i]]);
    }

    function canonicalNumber(value) {
        var num = parseFloat(String(value).replace(',', '.'));
        if (!isFinite(num)) return '';
        // 150 و150.00 و١٥٠ كلها نفس الرقم في البحث
        return String(Math.round(num * 100) / 100);
    }

    function addNumber(set, value) {
        if (value === null || value === undefined || value === '') return;
        var canon = canonicalNumber(value);
        if (canon) set.add(canon);
        var num = parseFloat(value);
        if (isFinite(num)) set.add(num.toFixed(2));
    }

    // بناء مدخل فهرس لصنف واحد في السلة.
    // مهم: المقاس واللون والوحدة المختارة فقط، مش كل الاختيارات المتاحة.
    function buildEntry(item, index, product, fallbackText) {
        item = (item && typeof item === 'object') ? item : {};
        product = (product && typeof product === 'object') ? product : {};

        var fields = [];
        pushFields(fields, item, [
            'name', 'productName', 'product', 'code', 'sysCode', 'barcode', 'sku',
            'modelCode', 'model_code', 'model', 'category', 'categoryName',
            'brand', 'supplier', 'supplierName', 'warehouse', 'warehouseName',
            'branch', 'branchName', 'selectedSize', 'size', 'itemSize',
            'selectedColor', 'color', 'expiry'
        ]);
        // بيانات الصنف الأصلي تكمل اللي مش محفوظ في سطر السلة
        pushFields(fields, product, [
            'name', 'code', 'sysCode', 'barcode', 'sku',
            'modelCode', 'model_code', 'model', 'category', 'categoryName',
            'brand', 'supplier', 'supplierName'
        ]);

        var variant = item.selectedVariant || item.variant || null;
        pushFields(fields, variant, ['size', 'color', 'barcode', 'code', 'sku']);

        var unit = item.selectedUnit || item.unit || null;
        if (typeof unit === 'string') pushValue(fields, unit);
        else pushFields(fields, unit, ['unitName', 'name', 'barcode', 'unitBarcode']);

        if (fallbackText) pushValue(fields, fallbackText);

        var normalizedFields = fields.map(normalize).filter(Boolean);
        var text = normalizedFields.join(' ');
        var words = new Set(text.split(/[^a-z0-9\u0600-\u06FF]+/).filter(Boolean));
        // صورة الحقل من غير مسافات أو شرطات: AB-123 تتلقى بـ ab123
        normalizedFields.forEach(function (field) {
            var fieldCompact = field.replace(/[^a-z0-9\u0600-\u06FF]/g, '');
            if (fieldCompact.length >= 2) words.add(fieldCompact);
        });

        var numbers = new Set();
        // رقم الصف مش رقم بحث، عشان ما يطلعش صنف غلط بالصدفة
        addNumber(numbers, item.qty);
        addNumber(numbers, item.price);
        addNumber(numbers, item.salePrice);
        addNumber(numbers, item.wholesalePrice);
        addNumber(numbers, item.discount);
        var qty = parseFloat(item.qty);
        var price = parseFloat(item.price);
        if (isFinite(qty) && isFinite(price)) addNumber(numbers, qty * price);

        return {
            text: text,
            // compact لكل حقل لوحده عشان البحث ما يركبش آخر حقل على أول اللي بعده
            compact: normalizedFields.map(function (field) {
                return field.replace(/[^a-z0-9\u0600-\u06FF]/g, '');
            }).filter(Boolean).join(' '),
            words: words,
            numbers: numbers
        };
    }

    function queryTokens(query) {
        var normalized = normalize(query);
        if (!normalized) return [];
        return normalized.split(/\s+/).map(function (token) {
            return token.replace(/^[^\w\u0600-\u06FF]+|[^\w\u0600-\u06FF]+$/g, '');
        }).filter(Boolean);
    }

    function tokenMatches(entry, token) {
        if (!token) return true;
        if (entry.words.has(token)) return true;
        if (entry.text.indexOf(token) !== -1) return true;

        var tokenCompact = compact(token);
        if (tokenCompact && entry.compact.indexOf(tokenCompact) !== -1) return true;

        if (/^\d+(?:\.\d+)?$/.test(token)) {
            var canon = canonicalNumber(token);
            if (canon && entry.numbers.has(canon)) return true;
            if (entry.numbers.has(token)) return true;
        }
        return false;
    }

    function entryMatches(entry, tokens) {
        for (var i = 0; i < tokens.length; i++) {
            if (!tokenMatches(entry, tokens[i])) return false;
        }
        return true;
    }

    function addPosting(map, key, index) {
        var list = map.get(key);
        if (list) list.push(index);
        else map.set(key, [index]);
    }

    // فهرس ذاكرة مقلوب: كل كلمة أو كود أو رقم دقيق مربوط بسطوره.
    // البحث الجزئي بيدور في مفردات الفهرس نفسها (مش في صفوف الشاشة)،
    // ونتيجة كل كلمة بحث بتتخزن مؤقتاً لحد ما السلة تتغير.
    function buildIndex(entries) {
        var wordIndex = new Map();
        var numberIndex = new Map();

        entries.forEach(function (entry, index) {
            entry.words.forEach(function (word) { addPosting(wordIndex, word, index); });
            entry.numbers.forEach(function (num) { addPosting(numberIndex, num, index); });
        });

        return {
            entries: entries,
            wordIndex: wordIndex,
            numberIndex: numberIndex,
            tokenCache: new Map()
        };
    }

    // مرشحين من الفهرس لكلمة بحث واحدة، أو null لو لازم مسح كامل
    // (حرف واحد فقط، والسلة أصلاً صغيرة في الحالة دي).
    function candidatesForToken(index, token) {
        if (index.tokenCache.has(token)) return index.tokenCache.get(token);

        var result = null;
        var seen = null;

        function merge(list) {
            if (!list || !list.length) return;
            if (!result) { result = []; seen = new Set(); }
            for (var i = 0; i < list.length; i++) {
                if (!seen.has(list[i])) {
                    seen.add(list[i]);
                    result.push(list[i]);
                }
            }
        }

        merge(index.wordIndex.get(token));

        if (/^\d+(?:\.\d+)?$/.test(token)) {
            merge(index.numberIndex.get(canonicalNumber(token)));
            merge(index.numberIndex.get(token));
        }

        var tokenCompact = compact(token);
        if (token.length < 2 && tokenCompact.length < 2) return null;

        index.wordIndex.forEach(function (list, word) {
            if (word === token) return;
            if (word.indexOf(token) !== -1 ||
                (tokenCompact && word.indexOf(tokenCompact) !== -1)) {
                merge(list);
            }
        });

        result = result || [];
        index.tokenCache.set(token, result);
        return result;
    }

    function searchIndex(index, query) {
        var tokens = queryTokens(query);
        if (!tokens.length) {
            return index.entries.map(function (_, i) { return i; });
        }

        var candidates = null;
        for (var t = 0; t < tokens.length; t++) {
            var tokenCandidates = candidatesForToken(index, tokens[t]);
            if (tokenCandidates === null) continue;
            if (!candidates || tokenCandidates.length < candidates.length) {
                candidates = tokenCandidates;
            }
            if (candidates.length === 0) return [];
        }

        var pool = candidates || index.entries.map(function (_, i) { return i; });
        var matches = [];
        for (var i = 0; i < pool.length; i++) {
            var entryIndex = pool[i];
            if (entryMatches(index.entries[entryIndex], tokens)) matches.push(entryIndex);
        }
        matches.sort(function (a, b) { return a - b; });
        return matches;
    }

    // ---------- ربط الفهرس بجداول البيع والشراء ----------
    var productMapCache = { list: null, length: -1, version: null, map: null };

    function productByIdMap() {
        var list = [];
        try {
            if (typeof productsDB !== 'undefined' && Array.isArray(productsDB)) list = productsDB;
            else if (Array.isArray(window.productsDB)) list = window.productsDB;
        } catch (e) { list = []; }

        var version = null;
        try {
            if (typeof _productIndexVersion !== 'undefined') version = _productIndexVersion;
        } catch (e) { version = null; }

        if (productMapCache.list === list &&
            productMapCache.length === list.length &&
            productMapCache.version === version &&
            productMapCache.map) {
            return productMapCache.map;
        }

        var map = new Map();
        for (var i = 0; i < list.length; i++) {
            var product = list[i];
            if (product && product.id !== null && product.id !== undefined) {
                map.set(String(product.id), product);
            }
        }
        productMapCache = { list: list, length: list.length, version: version, map: map };
        return map;
    }

    function rowFallbackText(row) {
        // احتياطي فقط لو بيانات السلة مش متاحة: نص الخلايا الظاهر
        // من غير اختيارات القوائم وكلام الأزرار.
        if (!row || typeof document === 'undefined' || !document.createTreeWalker) {
            return row && row.textContent ? row.textContent : '';
        }
        var parts = [];
        var walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT, {
            acceptNode: function (node) {
                var parent = node.parentElement;
                while (parent && parent !== row) {
                    var tag = parent.tagName;
                    if (tag === 'SELECT' || tag === 'BUTTON' || tag === 'OPTION' ||
                        tag === 'SCRIPT' || tag === 'STYLE') {
                        return NodeFilter.FILTER_REJECT;
                    }
                    parent = parent.parentElement;
                }
                return node.nodeValue && node.nodeValue.trim()
                    ? NodeFilter.FILTER_ACCEPT
                    : NodeFilter.FILTER_REJECT;
            }
        });
        var current;
        while ((current = walker.nextNode())) parts.push(current.nodeValue.trim());
        return parts.join(' ');
    }

    var CONFIG = {
        sales: {
            tbodyId: 'cartTableBody',
            inputId: 'cartFilterInput',
            highlight: 'rgba(39, 174, 96, 0.15)',
            items: function () {
                try {
                    if (typeof cart !== 'undefined' && Array.isArray(cart)) return cart;
                } catch (e) { /* تجاهل */ }
                return Array.isArray(window.cart) ? window.cart : [];
            }
        },
        purchase: {
            tbodyId: 'purchaseTableBody',
            inputId: 'purchaseCartFilterInput',
            highlight: 'rgba(52, 152, 219, 0.15)',
            items: function () {
                try {
                    if (typeof purchaseCart !== 'undefined' && Array.isArray(purchaseCart)) return purchaseCart;
                } catch (e) { /* تجاهل */ }
                return Array.isArray(window.purchaseCart) ? window.purchaseCart : [];
            }
        }
    };

    var states = {};

    function stateFor(kind) {
        if (!states[kind]) {
            states[kind] = {
                kind: kind,
                tbody: null,
                rows: [],
                index: null,
                visible: [],
                originalBackground: [],
                dirty: true,
                applying: false,
                scheduled: false,
                lastQuery: '',
                lastFirstMatch: -1,
                observedTbody: null
            };
        }
        return states[kind];
    }

    function currentRows(tbody) {
        if (!tbody || !tbody.children) return [];
        var rows = [];
        for (var i = 0; i < tbody.children.length; i++) {
            var child = tbody.children[i];
            if (child && child.tagName === 'TR') rows.push(child);
        }
        return rows;
    }

    function rowsChanged(state, rows) {
        if (state.rows.length !== rows.length) return true;
        for (var i = 0; i < rows.length; i++) {
            if (state.rows[i] !== rows[i]) return true;
        }
        return false;
    }

    function rebuild(state, tbody, rows) {
        var config = CONFIG[state.kind];
        var items = config.items();
        var products = productByIdMap();
        var entries = rows.map(function (row, index) {
            var item = items[index] || null;
            var product = item && item.id !== null && item.id !== undefined
                ? products.get(String(item.id))
                : null;
            return buildEntry(item, index, product, item ? '' : rowFallbackText(row));
        });

        state.tbody = tbody;
        state.rows = rows;
        state.index = buildIndex(entries);
        state.visible = rows.map(function () { return true; });
        state.originalBackground = rows.map(function (row) {
            return row.style ? (row.style.background || '') : '';
        });
        state.dirty = false;
        state.lastFirstMatch = -1;
    }

    function scheduleReapply(state) {
        if (state.scheduled || state.applying) return;
        state.scheduled = true;
        var run = function () {
            state.scheduled = false;
            var input = document.getElementById(CONFIG[state.kind].inputId);
            var query = input ? input.value : state.lastQuery;
            applyFilter(state.kind, query, true);
        };
        if (typeof queueMicrotask === 'function') queueMicrotask(run);
        else setTimeout(run, 0);
    }

    function observe(state, tbody) {
        if (!tbody || state.observedTbody === tbody) return;
        state.observedTbody = tbody;

        if (typeof MutationObserver === 'function') {
            var observer = new MutationObserver(function () {
                // إعادة رسم السلة بتبدل الصفوف؛ الفلترة لازم تفضل مطبقة
                state.dirty = true;
                if (state.lastQuery) scheduleReapply(state);
            });
            observer.observe(tbody, { childList: true });
            state.observer = observer;
        }

        if (typeof tbody.addEventListener === 'function') {
            tbody.addEventListener('input', function () { state.dirty = true; }, true);
            tbody.addEventListener('change', function () {
                state.dirty = true;
                if (state.lastQuery) scheduleReapply(state);
            }, true);
        }
    }

    function applyFilter(kind, query, fromObserver) {
        var config = CONFIG[kind];
        var state = stateFor(kind);
        var tbody = document.getElementById(config.tbodyId);
        if (!tbody) return 0;

        observe(state, tbody);

        var rows = currentRows(tbody);
        if (state.dirty || state.tbody !== tbody || !state.index || rowsChanged(state, rows)) {
            rebuild(state, tbody, rows);
        }

        var rawQuery = query === null || query === undefined ? '' : String(query);
        var tokens = queryTokens(rawQuery);
        var matches = searchIndex(state.index, rawQuery);
        var matchSet = new Set(matches);

        state.applying = true;
        try {
            for (var i = 0; i < rows.length; i++) {
                var shouldShow = !tokens.length || matchSet.has(i);
                if (state.visible[i] !== shouldShow) {
                    rows[i].style.display = shouldShow ? '' : 'none';
                    state.visible[i] = shouldShow;
                }
                var background = tokens.length && shouldShow
                    ? config.highlight
                    : state.originalBackground[i];
                if (rows[i].style.background !== background) {
                    rows[i].style.background = background;
                }
            }
        } finally {
            state.applying = false;
        }

        state.lastQuery = rawQuery;

        var input = document.getElementById(config.inputId);
        if (input) {
            input.dataset.matchCount = String(matches.length);
            input.title = tokens.length
                ? (matches.length
                    ? 'نتائج مطابقة في السلة: ' + matches.length
                    : 'لا توجد نتائج مطابقة في السلة')
                : 'تصفية وبحث سريع داخل جدول أصناف الفاتورة الحالية';
        }

        var firstMatch = matches.length ? matches[0] : -1;
        if (tokens.length && firstMatch !== -1 && firstMatch !== state.lastFirstMatch &&
            !fromObserver && rows[firstMatch] &&
            typeof rows[firstMatch].scrollIntoView === 'function') {
            // مرة واحدة عند تغير أول نتيجة، ومن غير حركة ناعمة مع كل حرف
            rows[firstMatch].scrollIntoView({ behavior: 'auto', block: 'nearest' });
        }
        state.lastFirstMatch = firstMatch;

        return matches.length;
    }

    window.filterCartItems = function (query) {
        return applyFilter('sales', query, false);
    };

    window.filterPurchaseCartItems = function (query) {
        return applyFilter('purchase', query, false);
    };

    window.BayanCartFilter = {
        refresh: function (kind) {
            var state = stateFor(kind === 'purchase' ? 'purchase' : 'sales');
            state.dirty = true;
            var input = document.getElementById(CONFIG[state.kind].inputId);
            return applyFilter(state.kind, input ? input.value : state.lastQuery, true);
        },
        clear: function (kind) {
            var normalizedKind = kind === 'purchase' ? 'purchase' : 'sales';
            var input = document.getElementById(CONFIG[normalizedKind].inputId);
            if (input) input.value = '';
            return applyFilter(normalizedKind, '', true);
        },
        _test: {
            normalize: normalize,
            compact: compact,
            buildEntry: buildEntry,
            entryMatches: function (entry, query) {
                return entryMatches(entry, queryTokens(query));
            },
            buildIndex: buildIndex,
            searchIndex: searchIndex,
            queryTokens: queryTokens
        }
    };

    function setupEscapeClear() {
        ['sales', 'purchase'].forEach(function (kind) {
            var input = document.getElementById(CONFIG[kind].inputId);
            if (!input || input.dataset.cartFilterReady) return;
            input.dataset.cartFilterReady = '1';
            input.setAttribute('autocomplete', 'off');
            input.addEventListener('keydown', function (event) {
                if (event.key === 'Escape' && input.value) {
                    event.preventDefault();
                    window.BayanCartFilter.clear(kind);
                }
            });
        });
    }

    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', setupEscapeClear);
        } else {
            setupEscapeClear();
        }
    }
})();
