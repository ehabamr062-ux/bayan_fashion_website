// اختبارات بحث وفلترة السلة — تشغيل: node --test tests/cart-filter.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fakeRow(background = '') {
  return {
    tagName: 'TR',
    style: { display: '', background },
    textContent: '',
    scrolls: 0,
    scrollIntoView() { this.scrolls++; }
  };
}

function fakeInput() {
  return {
    value: '',
    title: '',
    dataset: {},
    setAttribute() {},
    addEventListener() {}
  };
}

function fakeTbody(rows) {
  return {
    children: rows,
    listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; }
  };
}

const salesRows = [fakeRow('#fef2f2'), fakeRow(), fakeRow()];
const purchaseRows = [fakeRow(), fakeRow()];
const elements = {
  cartTableBody: fakeTbody(salesRows),
  cartFilterInput: fakeInput(),
  purchaseTableBody: fakeTbody(purchaseRows),
  purchaseCartFilterInput: fakeInput()
};

const observerCallbacks = [];
const sandbox = { console, queueMicrotask, setTimeout };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.document = {
  readyState: 'complete',
  getElementById: (id) => elements[id] || null,
  addEventListener() {}
};
sandbox.MutationObserver = class {
  constructor(callback) { observerCallbacks.push(callback); }
  observe() {}
};
sandbox.cart = [
  {
    id: 1, code: 'AB-123', name: 'قميص أبيض', qty: 2, price: 150,
    selectedSize: 'XL', selectedColor: 'أحمر',
    selectedVariant: { size: 'XL', color: 'أحمر', barcode: '622-001' },
    selectedUnit: { unitName: 'قطعة' }
  },
  {
    id: 2, code: 'CD-900', name: 'بنطلون جينز', qty: 1, price: 15,
    selectedSize: '42', selectedColor: 'أزرق',
    selectedVariant: { size: '42', color: 'أزرق', barcode: '622-002' },
    selectedUnit: { unitName: 'قطعة' }
  },
  {
    id: 3, code: 'EF-777', name: 'حذاء رياضي', qty: 3, price: 500,
    selectedSize: '43', selectedColor: 'أسود',
    selectedVariant: { size: '43', color: 'أسود', barcode: '622-003' },
    selectedUnit: { unitName: 'زوج' }
  }
];
sandbox.purchaseCart = [
  { id: 1, code: 'AB-123', name: 'قميص أبيض', qty: 10, price: 100, selectedSize: 'L', selectedColor: 'أخضر' },
  { id: 4, code: 'GH-111', name: 'جاكيت شتوي', qty: 4, price: 700, selectedSize: 'XXL', selectedColor: 'بني' }
];
sandbox.productsDB = [
  { id: 1, name: 'قميص أبيض', barcode: '999888', category: 'ملابس رجالي', brand: 'بيان' },
  { id: 2, name: 'بنطلون جينز', barcode: '777666', category: 'ملابس رجالي', brand: 'بيان' },
  { id: 3, name: 'حذاء رياضي', barcode: '555444', category: 'أحذية', brand: 'سبورت' },
  { id: 4, name: 'جاكيت شتوي', barcode: '333222', category: 'ملابس شتوية', brand: 'بيان' }
];

vm.createContext(sandbox);
vm.runInContext(
  fs.readFileSync(path.join(__dirname, '..', 'js', 'cart_filter.js'), 'utf8'),
  sandbox
);
const T = sandbox.window.BayanCartFilter._test;

test('الفلترة بالمقاس واللون المختارين فقط وبالعربي المطبّع', () => {
  assert.equal(sandbox.window.filterCartItems('قميص احمر'), 1);
  assert.deepEqual(salesRows.map((r) => r.style.display), ['', 'none', 'none']);
  // أخضر مش لون القميص المختار في البيع، فما يظهرش
  assert.equal(sandbox.window.filterCartItems('قميص اخضر'), 0);
  assert.deepEqual(salesRows.map((r) => r.style.display), ['none', 'none', 'none']);
  // ترتيب الكلمات مش مهم، والبحث الجزئي شغال
  assert.equal(sandbox.window.filterCartItems('احمر قمي'), 1);
  // التصنيف والبراند وباركود الصنف الأصلي
  assert.equal(sandbox.window.filterCartItems('ملابس رجالى'), 2);
  assert.equal(sandbox.window.filterCartItems('999888'), 1);
});

test('الكود والباركود من غير شرطات، والأرقام العربية', () => {
  assert.equal(sandbox.window.filterCartItems('ab123'), 1);
  assert.equal(sandbox.window.filterCartItems('٦٢٢٠٠١'), 1);
  assert.equal(sandbox.window.filterCartItems('XL'), 1);
});

test('السعر والكمية والإجمالي أرقام دقيقة مش جزء من رقم تاني', () => {
  // 15 سعر البنطلون بس، مش جزء من 150 سعر القميص
  assert.equal(sandbox.window.filterCartItems('15'), 1);
  assert.deepEqual(salesRows.map((r) => r.style.display), ['none', '', 'none']);
  assert.equal(sandbox.window.filterCartItems('١٥٠'), 1);
  assert.deepEqual(salesRows.map((r) => r.style.display), ['', 'none', 'none']);
  // إجمالي القميص 300
  assert.equal(sandbox.window.filterCartItems('300'), 1);
  assert.deepEqual(salesRows.map((r) => r.style.display), ['', 'none', 'none']);
});

test('مسح البحث يرجع كل الصفوف ولونها الأصلي', () => {
  sandbox.window.filterCartItems('قميص');
  assert.equal(salesRows[0].style.background, 'rgba(39, 174, 96, 0.15)');
  sandbox.window.filterCartItems('');
  assert.deepEqual(salesRows.map((r) => r.style.display), ['', '', '']);
  assert.equal(salesRows[0].style.background, '#fef2f2');
});

test('فلترة الشراء مستقلة عن البيع', () => {
  assert.equal(sandbox.window.filterPurchaseCartItems('قميص اخضر'), 1);
  assert.deepEqual(purchaseRows.map((r) => r.style.display), ['', 'none']);
  sandbox.window.filterPurchaseCartItems('');
});

test('إعادة رسم السلة ما تضيعش الفلترة', async () => {
  elements.cartFilterInput.value = 'حذاء';
  assert.equal(sandbox.window.filterCartItems('حذاء'), 1);
  const newRows = [fakeRow(), fakeRow(), fakeRow()];
  elements.cartTableBody.children = newRows;
  observerCallbacks[0](); // مراقب جدول البيع
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(newRows.map((r) => r.style.display), ['none', 'none', '']);
  elements.cartTableBody.children = salesRows;
  elements.cartFilterInput.value = '';
  sandbox.window.BayanCartFilter.refresh('sales');
});

test('فهرس كبير: بناء وبحث سريع ونتائج صحيحة', () => {
  const colors = ['أحمر', 'أزرق', 'أخضر', 'أسود', 'أبيض'];
  const entries = [];
  for (let i = 0; i < 20000; i++) {
    entries.push(T.buildEntry({
      id: i + 1,
      code: 'SKU-' + (100000 + i),
      name: 'صنف تجريبي رقم ' + i + (i % 10 === 0 ? ' قميص' : ' بنطلون'),
      qty: (i % 5) + 1,
      price: 50 + (i % 200),
      selectedSize: String(38 + (i % 10)),
      selectedColor: colors[(i + Math.floor(i / 10)) % colors.length]
    }, i, null, ''));
  }

  const buildStart = performance.now();
  const index = T.buildIndex(entries);
  const buildMs = performance.now() - buildStart;

  const queries = ['قميص احمر', 'sku119999', 'صنف 19999', 'بنطلون ازرق 42', 'لا يوجد هذا الصنف'];
  const searchStart = performance.now();
  const results = queries.map((q) => T.searchIndex(index, q));
  const searchMs = performance.now() - searchStart;

  assert.equal(results[0].length, 400); // كل عاشر صنف قميص، وخمسهم أحمر
  assert.deepEqual([...results[1]], [19999]);
  assert.deepEqual([...results[2]], [19999]);
  assert.ok(results[3].length > 0);
  assert.deepEqual([...results[4]], []);
  assert.ok(buildMs < 3000, 'build took ' + buildMs.toFixed(1) + 'ms');
  assert.ok(searchMs < 250, 'search took ' + searchMs.toFixed(1) + 'ms');
  console.log(
    'cart-filter bench: build 20000 entries=' + buildMs.toFixed(1) +
    'ms, 5 searches=' + searchMs.toFixed(2) + 'ms'
  );
});
