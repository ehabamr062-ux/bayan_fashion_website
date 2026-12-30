// اختبارات الحجز المستقبلي (للمدير فقط) — تشغيل: node --test tests/future-booking.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'js', 'layaway_bookings.js'), 'utf8');
const ENGINE_SRC = fs.readFileSync(path.join(__dirname, '..', 'js', 'inv_core.js'), 'utf8')
  .split('// تهيئة قائمة المعرفات المختارة')[0];
const STORAGE_KEY = 'bayan_layaway_bookings_v1';

function loadApp({ user, users, seedBookings = [], cart = [], products = [], withEngine = false } = {}) {
  const store = new Map();
  if (seedBookings.length) store.set(STORAGE_KEY, JSON.stringify(seedBookings));
  const elements = new Map();
  const insertedHtml = [];
  const toasts = [];

  function makeEl(id) {
    return {
      id, value: '', checked: true, textContent: '', innerHTML: '',
      style: {}, options: [],
      focus() {}, remove() { elements.delete(id); }
    };
  }
  function ensureEl(id) {
    if (!elements.has(id)) elements.set(id, makeEl(id));
    return elements.get(id);
  }

  const sandbox = { console, setTimeout, clearTimeout, queueMicrotask };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
  sandbox.document = {
    readyState: 'complete',
    getElementById: (id) => elements.get(id) || null,
    addEventListener() {},
    body: {
      insertAdjacentHTML(_pos, html) {
        insertedHtml.push(html);
        for (const m of html.matchAll(/id="([^"]+)"/g)) ensureEl(m[1]);
      }
    }
  };
  sandbox.currentUser = user;
  sandbox.users = users || (user ? [user] : []);
  sandbox.cart = cart;
  sandbox.accounts = [];
  sandbox.transactions = [];
  sandbox.productsDB = products;
  sandbox.showToast = (msg, type) => toasts.push({ msg, type });
  sandbox.resetBill = () => { sandbox.cart = []; };
  sandbox.open = () => ({ document: { write() {}, close() {} } });

  vm.createContext(sandbox);
  if (withEngine) vm.runInContext(ENGINE_SRC, sandbox);
  vm.runInContext(SRC, sandbox);
  return { sandbox, store, elements, ensureEl, insertedHtml, toasts, lay: sandbox.BayanLayaway };
}

const MANAGER = { id: 1, name: 'المدير', role: 'admin', isAdmin: true };
const CASHIER = { id: 7, name: 'كاشير', role: 'cashier' };

const futureInput = {
  name: 'جاكيت جلد بني', size: 'XL', color: 'بني',
  price: 1000, qty: 2, customerName: 'عميل مستقبلي',
  customerPhone: '01000000000', depositPaid: 500, depositMethod: 'كاش (نقدي)'
};

test('المدير ينشئ حجزاً مستقبلياً ببيانات يدوية من غير خصم مخزون حتى لو الاسم صادف صنفاً موجوداً', async () => {
  const products = [{ id: 5, name: 'جاكيت جلد بني', stock: 3, warehouseStocks: { 'المخزن الرئيسي': 3 } }];
  const app = loadApp({ user: MANAGER, products });

  const booking = await app.lay.createFutureBooking(futureInput);

  assert.ok(booking, 'الحجز اتعمل');
  assert.equal(booking.bookingType, 'future');
  assert.equal(booking.isFutureBooking, true);
  assert.equal(booking.totalAmount, 2000);
  assert.equal(booking.depositPaid, 500);
  assert.equal(booking.remainingAmount, 1500);
  assert.deepEqual(
    (({ name, size, color, qty, price, productId, isFuture }) =>
      ({ name, size, color, qty, price, productId, isFuture }))(booking.items[0]),
    { name: 'جاكيت جلد بني', size: 'XL', color: 'بني', qty: 2, price: 1000, productId: null, isFuture: true }
  );
  assert.equal(products[0].stock, 3, 'المخزون ما اتلمسش');
  assert.equal(products[0].warehouseStocks['المخزن الرئيسي'], 3);
  // سند قبض العربون اتسجل ومتوسم مستقبلي
  assert.equal(app.sandbox.transactions.length, 1);
  assert.equal(app.sandbox.transactions[0].bookingType, 'future');
  assert.equal(app.sandbox.transactions[0].total, 500);
  // اتحفظ في نفس مفتاح الحجوزات (اللي النسخ الاحتياطي بياخده كله)
  const saved = JSON.parse(app.store.get(STORAGE_KEY));
  assert.equal(saved[0].bookingType, 'future');
  assert.equal(saved[0].items[0].isFuture, true);
  // العميل اتربط بالحسابات زي الحجز العادي
  assert.equal(app.sandbox.accounts.length, 1);
  assert.equal(app.sandbox.accounts[0].category, 'عميل حجز / عربون');
});

test('حجز مستقبلي من غير عربون: ما يتعملش سند قبض', async () => {
  const app = loadApp({ user: MANAGER });
  const booking = await app.lay.createFutureBooking({ ...futureInput, depositPaid: 0 });
  assert.ok(booking);
  assert.equal(booking.depositPaid, 0);
  assert.equal(booking.remainingAmount, 2000);
  assert.equal(booking.depositTxId, null);
  assert.equal(app.sandbox.transactions.length, 0);
});

test('الكاشير لا يرى خيار المستقبلي ولا يقدر ينشئه برمجياً', async () => {
  const app = loadApp({ user: CASHIER });

  assert.equal(app.lay.isManager(), false);
  assert.equal(app.lay.openCreateFutureBookingModal(), false);
  assert.equal(app.insertedHtml.join('').includes('layawayFutureModal'), false, 'النموذج ما ظهرش');

  assert.equal(app.lay.searchFutureProducts('ج').length, 0, 'الكاشير ما يبحثش في الحجز المستقبلي');
  assert.equal(app.lay.selectFutureProduct(5), false);
  const booking = await app.lay.createFutureBooking({ ...futureInput, productId: 5, priceType: 'wholesale' });
  assert.equal(booking, null, 'الإنشاء البرمجي مرفوض');
  assert.equal(app.lay.getBookings().length, 0);
  assert.equal(app.sandbox.transactions.length, 0);

  // سلة فاضية عند الكاشير: نفس التحذير القديم، من غير نموذج مستقبلي
  app.lay.openCreateBookingModal();
  assert.equal(app.insertedHtml.join('').includes('layawayFutureModal'), false);
  assert.ok(app.toasts.some(t => t.msg.includes('أضف صنفاً')));

  // قائمة الحجوزات: زر المستقبلي مش موجود للكاشير
  app.ensureEl('layFutureBtnWrap');
  app.lay.renderModal();
  assert.equal(app.elements.get('layFutureBtnWrap').innerHTML, '');
});

test('المدير يرى زر المستقبلي في القائمة، والسلة الفاضية تفتح له النموذج', () => {
  const app = loadApp({ user: MANAGER });
  app.ensureEl('layFutureBtnWrap');
  app.lay.renderModal();
  assert.ok(app.elements.get('layFutureBtnWrap').innerHTML.includes('حجز مستقبلي'));

  app.lay.openCreateBookingModal();
  assert.ok(app.insertedHtml.join('').includes('layawayFutureModal'));
  assert.ok(app.insertedHtml.join('').includes('layFutureName'));
});

test('مدير اتغيرت رتبته أثناء الجلسة يفقد صلاحية المستقبلي', async () => {
  const app = loadApp({
    user: { id: 9, name: 'كان مدير', role: 'admin' },
    users: [{ id: 9, name: 'كان مدير', role: 'cashier' }]
  });
  assert.equal(app.lay.isManager(), false);
  assert.equal(await app.lay.createFutureBooking(futureInput), null);
});

test('حجز السلة العادي لسه شغال وبيخصم مخزون ومتوسم من المخزون (كاشير)', async () => {
  const products = [{ id: 5, name: 'قميص', stock: 10, warehouseStocks: { 'المخزن الرئيسي': 10 } }];
  const cart = [{ id: 5, name: 'قميص', qty: 2, price: 300, cost: 200, size: 'L', color: 'أبيض' }];
  const app = loadApp({ user: CASHIER, cart, products });

  app.lay.openCreateBookingModal();
  const html = app.insertedHtml.join('');
  assert.ok(html.includes('layawayCreateModal'));
  assert.equal(html.includes('حجز مستقبلي'), false, 'الكاشير ما يشوفش خيار المستقبلي في نافذة السلة');

  app.ensureEl('layCustName').value = 'عميل عادي';
  app.ensureEl('layCustPhone').value = '';
  app.ensureEl('layDepositAmt').value = '200';
  app.ensureEl('layDepositMethod').value = 'كاش (نقدي)';
  app.ensureEl('layExpireDate').value = '2099-01-01';
  app.ensureEl('layNotes').value = '';
  await app.lay.confirmCreateBooking();

  const bookings = app.lay.getBookings();
  assert.equal(bookings.length, 1);
  assert.equal(bookings[0].bookingType, 'stock');
  assert.equal(bookings[0].items[0].isFuture, false);
  assert.equal(products[0].stock, 8, 'اتخصم من المخزون زي قبل كده');
});

test('ترحيل آمن: حجز قديم من غير نوع يبقى من المخزون من غير ما يبوظ', () => {
  const old = {
    id: '3', status: 'active', createdTs: 1, createdDateISO: '2026-12-01',
    expiresDateISO: '2099-01-01', customerName: 'قديم', customerPhone: '',
    warehouse: 'المخزن الرئيسي', items: [{ id: 5, name: 'قميص', qty: 1, price: 100, total: 100 }],
    totalAmount: 100, depositPaid: 50, depositMethod: 'كاش (نقدي)', remainingAmount: 50
  };
  const app = loadApp({ user: MANAGER, seedBookings: [old] });
  const bookings = app.lay.getBookings();
  assert.equal(bookings[0].bookingType, 'stock');
  assert.equal(bookings[0].isFutureBooking, false);
  assert.equal(bookings[0].items[0].isFuture, false);
  assert.equal(bookings[0].totalAmount, 100);
  assert.equal(bookings[0].customerName, 'قديم');
});

test('القائمة تعرض نوع الحجز بوضوح', async () => {
  const app = loadApp({ user: MANAGER });
  await app.lay.createFutureBooking(futureInput);
  app.ensureEl('layFutureBtnWrap');
  app.ensureEl('layKpiStrip');
  const content = app.ensureEl('layListContent');
  app.lay.renderModal();
  assert.ok(content.innerHTML.includes('حجز مستقبلي — الخصم عند الاستكمال'));
  assert.ok(content.innerHTML.includes('جاكيت جلد بني'));
  assert.ok(content.innerHTML.includes('XL/بني'));
});

test('إلغاء الحجز المستقبلي ما يلمسش المخزون، واستكمال بيانات يدوية من غير ربط يقف والحجز يفضل نشط', async () => {
  const products = [{ id: 5, name: 'جاكيت جلد بني', stock: 3, warehouseStocks: { 'المخزن الرئيسي': 3 } }];

  const app1 = loadApp({ user: MANAGER, products });
  const b1 = await app1.lay.createFutureBooking(futureInput);
  app1.ensureEl('layRefundDepositChk').checked = true;
  app1.ensureEl('layRefundMethod').value = 'كاش (نقدي)';
  await app1.lay.confirmCancelBooking(b1.id);
  assert.equal(app1.lay.getBookings()[0].status, 'cancelled');
  assert.equal(products[0].stock, 3, 'الإلغاء ما رجعش مخزون وهمي');

  // بيانات يدوية من غير productId: الاسم صادف صنفاً موجوداً، بس ممنوع
  // الخصم بالمطابقة بالاسم، فالاستكمال يقف والحجز يفضل زي ما هو.
  const app2 = loadApp({ user: MANAGER, products });
  const b2 = await app2.lay.createFutureBooking(futureInput);
  app2.ensureEl('layCompleteMethod').value = 'كاش (نقدي)';
  await app2.lay.confirmCompleteBooking(b2.id);
  assert.equal(app2.lay.getBookings()[0].status, 'active', 'الحجز فضل نشط');
  assert.equal(products[0].stock, 3, 'ما اتخصمش من صنف بالاسم');
  assert.equal(app2.sandbox.transactions.some(t => t.isLayawayCompletion), false, 'ما اتعملتش فاتورة');
  assert.ok(app2.toasts.some(t => t.msg.includes('مش مربوطة بصنف متسجل')));
});

test('بيانات ناقصة تترفض: من غير اسم أو سعر أو عميل', async () => {
  const app = loadApp({ user: MANAGER });
  assert.equal(await app.lay.createFutureBooking({ ...futureInput, name: '  ' }), null);
  assert.equal(await app.lay.createFutureBooking({ ...futureInput, price: 0 }), null);
  assert.equal(await app.lay.createFutureBooking({ ...futureInput, qty: 0 }), null);
  assert.equal(await app.lay.createFutureBooking({ ...futureInput, customerName: '' }), null);
  assert.equal(app.lay.getBookings().length, 0);
});

test('بحث أول حرف يظهر صنفاً متسجلاً كميته صفر، والاختيار يملأ المربعات من غير ما يخفيها', async () => {
  const products = [{
    id: 11, name: 'جاكيت شتوي', barcode: 'JKT-11', stock: 0,
    warehouseStocks: { 'المخزن الرئيسي': 0 },
    price: 1200, wholesale: 900, cost: 650,
    variants: [
      { size: 'XL', color: 'أسود', barcode: 'JKT-XL-BLK', stock: 0, price: 1300, wholesale: 980, cost: 700 },
      { size: 'L', color: 'بني', barcode: 'JKT-L-BRN', stock: 0, price: 1250, wholesale: 940, cost: 680 }
    ]
  }, {
    id: 12, name: 'قميص صيفي', barcode: 'SH-12', stock: 4, price: 500, wholesale: 350, cost: 220
  }];
  const app = loadApp({ user: MANAGER, products });

  app.lay.openCreateFutureBookingModal();
  const html = app.insertedHtml.join('');
  for (const id of ['layFutureName', 'layFutureProductDropdown', 'layFutureVariantChoices',
    'layFutureSize', 'layFutureColor', 'layFuturePriceType', 'layFuturePrice', 'layFutureQty']) {
    assert.ok(html.includes(`id="${id}"`), `المربع ${id} ظاهر`);
  }
  assert.ok(html.includes('>قطاعي<') && html.includes('>جملة<') && html.includes('>شراء<'));
  // ترتيب الخانات وفهرس ظهور قائمة البحث فوق باقي النافذة
  const fieldOrder = ['layFutureName', 'layFutureSize', 'layFutureColor', 'layFuturePriceType',
    'layFuturePrice', 'layFutureQty', 'layCustName', 'layCustPhone', 'layFutureDeposit',
    'layDepositMethod', 'layExpireDate', 'layNotes'];
  const positions = fieldOrder.map(id => html.indexOf(`id="${id}"`));
  assert.ok(positions.every((pos, i) => pos >= 0 && (i === 0 || pos > positions[i - 1])), 'الخانات بترتيب منطقي');
  assert.ok(html.includes('lay-future-grid'));
  assert.ok(html.includes('lay-future-search-field'));
  assert.ok(html.includes('#layFutureProductDropdown'));
  assert.ok(html.includes('z-index:1000!important'));
  assert.ok(html.includes('@media (max-width:720px)'));
  assert.ok(html.includes('@media (max-width:520px)'));
  assert.ok(html.includes('body.dark-mode #layawayFutureModal'));

  // أول حرف بس: الصنف اللي كميته صفر يظهر، واللي مش مطابق ما يظهرش
  const results = app.lay.onFutureProductSearchInput('ج', true);
  assert.equal(results.length, 1);
  assert.equal(results[0].id, 11);
  const dd = app.elements.get('layFutureProductDropdown');
  assert.equal(dd.style.display, 'block');
  assert.ok(dd.innerHTML.includes('جاكيت شتوي'));
  assert.ok(dd.innerHTML.includes('الكمية الحالية: 0'));
  assert.equal(dd.innerHTML.includes('قميص صيفي'), false);

  // الدوس على الصنف ينزّل الاسم والسعر القطاعي الافتراضي p.price
  assert.equal(app.lay.selectFutureProductByIndex(0), true);
  assert.equal(app.elements.get('layFutureName').value, 'جاكيت شتوي');
  assert.equal(app.elements.get('layFuturePriceType').value, 'retail');
  assert.equal(Number(app.elements.get('layFuturePrice').value), 1200);
  assert.ok(app.elements.get('layFutureSelectedInfo').innerHTML.includes('JKT-11'));
  assert.ok(app.elements.get('layFutureSelectedInfo').innerHTML.includes('الكمية الحالية: <b>0</b>'));

  // اختيارات variants ظاهرة بأسعارها، والمقاس/اللون مربعات لسه موجودة
  const choices = app.elements.get('layFutureVariantChoices');
  assert.equal(choices.style.display, 'block');
  assert.ok(choices.innerHTML.includes('XL / أسود'));
  assert.ok(choices.innerHTML.includes('قطاعي 1300.00'));
  assert.ok(choices.innerHTML.includes('جملة 980.00'));
  assert.ok(choices.innerHTML.includes('شراء 700.00'));
  assert.ok(app.elements.has('layFutureSize') && app.elements.has('layFutureColor'));

  // اختيار variant يملأ مربعات المقاس واللون والسعر، ولا يستبدلها/يخفيها
  assert.equal(app.lay.selectFutureVariant(0), true);
  assert.equal(app.elements.get('layFutureSize').value, 'XL');
  assert.equal(app.elements.get('layFutureColor').value, 'أسود');
  assert.equal(Number(app.elements.get('layFuturePrice').value), 1300, 'سعر variant القطاعي');

  // نوع السعر يغيّر القيمة: جملة variant ثم شراء variant ثم جملة تاني للحفظ
  app.elements.get('layFuturePriceType').value = 'wholesale';
  app.lay.onFuturePriceTypeChange();
  assert.equal(Number(app.elements.get('layFuturePrice').value), 980);
  app.elements.get('layFuturePriceType').value = 'cost';
  app.lay.onFuturePriceTypeChange();
  assert.equal(Number(app.elements.get('layFuturePrice').value), 700);
  app.elements.get('layFuturePriceType').value = 'wholesale';
  app.lay.onFuturePriceTypeChange();
  assert.equal(Number(app.elements.get('layFuturePrice').value), 980);

  app.elements.get('layFutureQty').value = '2';
  app.ensureEl('layCustName').value = 'عميل الصنف الصفر';
  app.ensureEl('layCustPhone').value = '01000000000';
  app.ensureEl('layFutureDeposit').value = '500';
  app.ensureEl('layDepositMethod').value = 'كاش (نقدي)';
  app.ensureEl('layExpireDate').value = '2099-01-01';
  app.ensureEl('layNotes').value = '';
  const booking = await app.lay.confirmCreateFutureBooking();

  assert.ok(booking);
  assert.equal(booking.totalAmount, 1960);
  const item = booking.items[0];
  assert.equal(item.productId, 11);
  assert.equal(item.id, 11);
  assert.equal(item.barcode, 'JKT-XL-BLK');
  assert.equal(item.priceType, 'wholesale');
  assert.equal(item.price, 980);
  assert.equal(item.cost, 700);
  assert.equal(item.size, 'XL');
  assert.equal(item.color, 'أسود');
  assert.equal(item.isFuture, true);
  assert.equal(products[0].stock, 0, 'ما اتخصمش مخزون');
  assert.equal(products[0].warehouseStocks['المخزن الرئيسي'], 0);
  assert.equal(products[0].variants[0].stock, 0);
  const saved = JSON.parse(app.store.get(STORAGE_KEY));
  assert.equal(saved[0].items[0].productId, 11);
  assert.equal(saved[0].items[0].barcode, 'JKT-XL-BLK');
  assert.equal(saved[0].items[0].priceType, 'wholesale');
  assert.equal(saved[0].items[0].cost, 700);
});

test('صنف متسجل من غير variants: قطاعي/جملة/شراء من p.price وp.wholesale وp.cost ومن غير خصم', async () => {
  const products = [{
    id: 'p-20', name: 'بنطلون جينز', barcode: 'JN-20', stock: 6,
    warehouseStocks: { 'المخزن الرئيسي': 6 }, price: 800, wholesale: 600, cost: 420
  }];
  const app = loadApp({ user: MANAGER, products });
  app.lay.openCreateFutureBookingModal();
  assert.equal(app.lay.selectFutureProduct('p-20'), true);
  assert.equal(Number(app.elements.get('layFuturePrice').value), 800);
  assert.equal(app.elements.get('layFutureVariantChoices').style.display, 'none');
  // مربعات المقاس واللون لسه ظاهرة وقابلة للكتابة حتى من غير variants
  app.elements.get('layFutureSize').value = '34';
  app.elements.get('layFutureColor').value = 'أزرق';

  app.elements.get('layFuturePriceType').value = 'wholesale';
  app.lay.onFuturePriceTypeChange();
  assert.equal(Number(app.elements.get('layFuturePrice').value), 600);
  app.elements.get('layFuturePriceType').value = 'cost';
  app.lay.onFuturePriceTypeChange();
  assert.equal(Number(app.elements.get('layFuturePrice').value), 420);
  app.elements.get('layFuturePriceType').value = 'retail';
  app.lay.onFuturePriceTypeChange();
  assert.equal(Number(app.elements.get('layFuturePrice').value), 800);

  const booking = await app.lay.createFutureBooking({
    productId: 'p-20', priceType: 'wholesale', qty: 3,
    customerName: 'عميل جملة', customerPhone: '01000000000', depositPaid: 0
  });
  assert.ok(booking);
  assert.equal(booking.items[0].name, 'بنطلون جينز');
  assert.equal(booking.items[0].barcode, 'JN-20');
  assert.equal(booking.items[0].priceType, 'wholesale');
  assert.equal(booking.items[0].price, 600, 'السعر اتجاب من p.wholesale');
  assert.equal(booking.items[0].cost, 420, 'التكلفة اتحفظت من p.cost');
  assert.equal(products[0].stock, 6, 'حتى لو فيه كمية، المستقبلي ما يخصمش');
  assert.equal(products[0].warehouseStocks['المخزن الرئيسي'], 6);
});

test('تعديل المقاس يدوياً بعد اختيار variant يسيب المربعات والصنف ويلغي باركود الـvariant بس', async () => {
  const products = [{
    id: 31, name: 'حذاء رياضي', barcode: 'SHOE-31', stock: 0, price: 1000, wholesale: 750, cost: 500,
    variants: [{ size: '42', color: 'أبيض', barcode: 'SHOE-42-W', stock: 0, price: 1050, wholesale: 790, cost: 530 }]
  }];
  const app = loadApp({ user: MANAGER, products });
  app.lay.openCreateFutureBookingModal();
  app.lay.selectFutureProduct(31);
  app.lay.selectFutureVariant(0);
  assert.equal(app.lay.getFutureSelection().barcode, 'SHOE-42-W');

  app.elements.get('layFutureSize').value = '43';
  app.lay.onFutureVariantBoxInput();
  assert.equal(app.elements.get('layFutureSize').value, '43', 'المربع فضل بقيمته المعدلة');
  assert.equal(app.elements.get('layFutureColor').value, 'أبيض');
  assert.equal(app.lay.getFutureSelection().productId, 31);
  assert.equal(app.lay.getFutureSelection().variantIndex, null);
  assert.equal(app.lay.getFutureSelection().barcode, 'SHOE-31');

  app.elements.get('layFutureQty').value = '1';
  app.ensureEl('layCustName').value = 'عميل تعديل';
  app.ensureEl('layCustPhone').value = '';
  app.ensureEl('layFutureDeposit').value = '0';
  app.ensureEl('layDepositMethod').value = 'كاش (نقدي)';
  app.ensureEl('layExpireDate').value = '2099-01-01';
  app.ensureEl('layNotes').value = '';
  const booking = await app.lay.confirmCreateFutureBooking();
  assert.equal(booking.items[0].productId, 31);
  assert.equal(booking.items[0].barcode, 'SHOE-31');
  assert.equal(booking.items[0].size, '43');
  assert.equal(booking.items[0].cost, 500);
  assert.equal(products[0].stock, 0);
});

test('إلغاء حجز صنف متسجل كميته صفر ما يلمسش المخزون، واستكماله قبل الشراء يسجل خصماً معلقاً', async () => {
  const makeProducts = () => [{
    id: 41, name: 'شنطة يد', barcode: 'BAG-41', stock: 0,
    warehouseStocks: { 'المخزن الرئيسي': 0 }, price: 700, wholesale: 520, cost: 360,
    variants: [{ size: 'وسط', color: 'أسود', barcode: 'BAG-M-BLK', stock: 0, price: 720, wholesale: 540, cost: 375 }]
  }];
  const input = {
    productId: 41, variantIndex: 0, priceType: 'retail', qty: 2,
    customerName: 'عميلة شنطة', customerPhone: '01000000000', depositPaid: 400
  };

  const products1 = makeProducts();
  const app1 = loadApp({ user: MANAGER, products: products1 });
  const b1 = await app1.lay.createFutureBooking(input);
  assert.equal(b1.items[0].price, 720);
  assert.equal(b1.items[0].cost, 375);
  app1.ensureEl('layRefundDepositChk').checked = true;
  app1.ensureEl('layRefundMethod').value = 'كاش (نقدي)';
  await app1.lay.confirmCancelBooking(b1.id);
  assert.equal(products1[0].stock, 0);
  assert.equal(products1[0].variants[0].stock, 0);

  const products2 = makeProducts();
  const app2 = loadApp({ user: MANAGER, products: products2 });
  const b2 = await app2.lay.createFutureBooking(input);
  app2.ensureEl('layCompleteMethod').value = 'كاش (نقدي)';
  await app2.lay.confirmCompleteBooking(b2.id);
  assert.equal(app2.lay.getBookings()[0].status, 'completed', 'الاستكمال تم رغم النسيان');
  assert.equal(app2.lay.getBookings()[0].pendingStockDeductionQty, 2, 'القطعتين معلقتين');
  assert.equal(products2[0].stock, 0, 'الرصيد ما بقاش بالسالب');
  assert.equal(products2[0].variants[0].stock, 0);
  const sale2 = app2.sandbox.transactions.find(t => t.isLayawayCompletion);
  assert.ok(sale2);
  assert.equal(sale2.pendingStockDeductionQty, 2);
  assert.ok(app2.toasts.some(t => t.msg.includes('مستنية دخول شراء')));
});

test('productId مش متسجل يترفض بدل ما يتحفظ ربط وهمي', async () => {
  const app = loadApp({ user: MANAGER, products: [] });
  const booking = await app.lay.createFutureBooking({
    productId: 999, priceType: 'retail', qty: 1,
    customerName: 'عميل', customerPhone: '01000000000', depositPaid: 0
  });
  assert.equal(booking, null);
  assert.equal(app.lay.getBookings().length, 0);
});

test('كتابة الاسم من غير دوس على نتيجة البحث ما تحفظش حجزاً من غير ربط بالصنف', async () => {
  const products = [{ id: 51, name: 'عباية سوداء', barcode: 'AB-51', stock: 0, price: 900, wholesale: 700, cost: 480 }];
  const app = loadApp({ user: MANAGER, products });
  app.lay.openCreateFutureBookingModal();
  app.elements.get('layFutureName').value = 'عباية سوداء';
  app.elements.get('layFuturePrice').value = '900';
  app.elements.get('layFutureQty').value = '1';
  app.ensureEl('layCustName').value = 'عميلة';
  app.ensureEl('layCustPhone').value = '';
  app.ensureEl('layFutureDeposit').value = '0';
  assert.equal(await app.lay.confirmCreateFutureBooking(), null);
  assert.equal(app.lay.getBookings().length, 0);
  assert.ok(app.toasts.some(t => t.msg.includes('اختر صنفاً متسجلاً')));
  // المربعات ما اختفتش ولا اتمسحت
  assert.equal(app.elements.get('layFutureName').value, 'عباية سوداء');
  assert.ok(app.elements.has('layFutureSize') && app.elements.has('layFutureColor'));
});

test('حالة عمرو: مقاس صفر وكلي 20، إكمال قطعة قبل الشراء، ثم شراء 5 من نفس المقاس فيبقى المقاس 4 والكلي 24', async () => {
  const products = [{
    id: 61, name: 'موديل تجربة', barcode: 'MDL-61', stock: 20,
    warehouseStocks: { 'المخزن الرئيسي': 20 }, price: 1000, wholesale: 800, cost: 600,
    variants: [
      { size: 'XL', color: 'أسود', barcode: 'MDL-XL-BLK', stock: 0, warehouseStocks: { 'المخزن الرئيسي': 0 }, price: 1000, wholesale: 800, cost: 600 },
      { size: 'L', color: 'أسود', barcode: 'MDL-L-BLK', stock: 20, warehouseStocks: { 'المخزن الرئيسي': 20 }, price: 1000, wholesale: 800, cost: 600 }
    ]
  }];
  const app = loadApp({ user: MANAGER, products, withEngine: true });
  const booking = await app.lay.createFutureBooking({
    productId: 61, variantIndex: 0, priceType: 'retail', qty: 1,
    customerName: 'عميل التجربة', customerPhone: '01000000000', depositPaid: 200
  });
  assert.ok(booking);
  assert.equal(products[0].variants[0].stock, 0, 'الإنشاء ما خصمش');
  assert.equal(products[0].stock, 20);

  // العميل نسي وكمل قبل دخول الشراء: الاستكمال يتم والخصم يبقى معلقاً
  app.ensureEl('layCompleteMethod').value = 'كاش (نقدي)';
  await app.lay.confirmCompleteBooking(booking.id);
  const completed = app.lay.getBookings()[0];
  assert.equal(completed.status, 'completed');
  assert.equal(completed.pendingStockDeductionQty, 1);
  assert.equal(completed.pendingStockDeductions[0].status, 'pending');
  assert.equal(completed.pendingStockDeductions[0].size, 'XL');
  assert.equal(products[0].variants[0].stock, 0, 'ما بقاش بالسالب');
  assert.equal(products[0].variants[1].stock, 20, 'ما اتخصمش من مقاس تاني');
  assert.equal(products[0].stock, 20);
  assert.ok(app.toasts.some(t => t.msg.includes('مستنية دخول شراء')));
  const sale = app.sandbox.transactions.find(t => t.isLayawayCompletion);
  assert.ok(sale);
  assert.equal(sale.pendingStockDeductionQty, 1);
  assert.equal(sale.paidAmount, 800, 'المتبقي بس');

  // شراء 5 من نفس المقاس عبر محرك المخزون: المعلق يتخصم تلقائياً
  app.sandbox.FashionStockEngine.applyMovement({
    product: products[0], variantRef: products[0].variants[0],
    qtyDelta: 5, warehouseName: 'المخزن الرئيسي', allowCreateVariant: false
  });
  assert.equal(products[0].variants[0].stock, 4, 'المقاس 5 ناقص قطعة الحجز');
  assert.equal(products[0].variants[0].warehouseStocks['المخزن الرئيسي'], 4);
  assert.equal(products[0].variants[1].stock, 20, 'المقاس التاني ما اتلمسش');
  assert.equal(products[0].stock, 24, 'الكلي 25 ناقص قطعة الحجز');
  assert.equal(products[0].warehouseStocks['المخزن الرئيسي'], 24);
  assert.equal(app.lay.getBookings()[0].pendingStockDeductionQty, 0, 'المعلق اتسوّى');
  assert.equal(app.lay.getBookings()[0].pendingStockDeductions[0].status, 'settled');
  assert.ok(app.toasts.some(t => t.msg.includes('اتخصمت 1 من حجز مستقبلي')));

  // زيادة رصيد تانية ما تخصمش المعلق مرتين
  app.sandbox.FashionStockEngine.applyMovement({
    product: products[0], variantRef: products[0].variants[0],
    qtyDelta: 3, warehouseName: 'المخزن الرئيسي', allowCreateVariant: false
  });
  assert.equal(products[0].variants[0].stock, 7);
  assert.equal(products[0].stock, 27);
});

test('تظبيط رصيد المقاس +5 من كارت الصنف يخصم المعلق مرة واحدة: المقاس 4 والكلي 24', async () => {
  const products = [{
    id: 65, name: 'موديل كارت', barcode: 'MDL-65', stock: 20,
    warehouseStocks: { 'المخزن الرئيسي': 20 }, price: 1000, wholesale: 800, cost: 600,
    variants: [
      { size: 'XL', color: 'أسود', barcode: 'MDL65-XL-BLK', stock: 0, warehouseStocks: { 'المخزن الرئيسي': 0 }, price: 1000 },
      { size: 'L', color: 'أسود', barcode: 'MDL65-L-BLK', stock: 20, warehouseStocks: { 'المخزن الرئيسي': 20 }, price: 1000 }
    ]
  }];
  const app = loadApp({ user: MANAGER, products, withEngine: true });
  const booking = await app.lay.createFutureBooking({
    productId: 65, variantIndex: 0, qty: 1,
    customerName: 'عميل', customerPhone: '01000000000', depositPaid: 0
  });
  app.ensureEl('layCompleteMethod').value = 'كاش (نقدي)';
  await app.lay.confirmCompleteBooking(booking.id);
  assert.equal(app.lay.getBookings()[0].pendingStockDeductionQty, 1);

  // كارت الصنف بيظبط الرصيد مباشرة (قيمة مطلقة) ثم ينادي تسوية المعلق
  // قبل الحفظ — نفس اللي بيعمله inv_products.js
  const invProductsSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'inv_products.js'), 'utf8');
  assert.ok(invProductsSrc.includes('settlePendingFutureBookingDeductions(newItem, activeWH)'),
    'حفظ كارت الصنف مربوط بتسوية المعلق');
  products[0].variants[0].stock = 5;
  products[0].variants[0].warehouseStocks['المخزن الرئيسي'] = 5;
  app.sandbox.FashionStockEngine.syncProductTotals(products[0], 'المخزن الرئيسي');
  assert.equal(products[0].stock, 25, 'قبل التسوية الكلي 25');
  app.sandbox.FashionStockEngine.settlePendingFutureBookingDeductions(products[0], 'المخزن الرئيسي');
  assert.equal(products[0].variants[0].stock, 4);
  assert.equal(products[0].variants[1].stock, 20, 'المقاس التاني ما اتبوظش');
  assert.equal(products[0].stock, 24, 'الكلي ما اتبوظش');
  assert.equal(products[0].warehouseStocks['المخزن الرئيسي'], 24);

  // حفظ الكارت تاني من غير زيادة ما يخصمش مرتين
  app.sandbox.FashionStockEngine.settlePendingFutureBookingDeductions(products[0], 'المخزن الرئيسي');
  assert.equal(products[0].variants[0].stock, 4);
  assert.equal(products[0].stock, 24);
});

test('تسوية مخزن بزيادة رصيد نفس المقاس تسوّي المعلق، وزيادة مقاس تاني ما تسوّيهوش', async () => {
  const products = [{
    id: 66, name: 'قميص تسوية', barcode: 'SH-66', stock: 20,
    warehouseStocks: { 'المخزن الرئيسي': 20 }, price: 500, wholesale: 400, cost: 300,
    variants: [
      { size: 'XL', color: 'أسود', barcode: 'SH66-XL-BLK', stock: 0, warehouseStocks: { 'المخزن الرئيسي': 0 }, price: 500 },
      { size: 'L', color: 'أسود', barcode: 'SH66-L-BLK', stock: 20, warehouseStocks: { 'المخزن الرئيسي': 20 }, price: 500 }
    ]
  }];
  const app = loadApp({ user: MANAGER, products, withEngine: true });
  const booking = await app.lay.createFutureBooking({
    productId: 66, variantIndex: 0, qty: 1,
    customerName: 'عميل', customerPhone: '01000000000', depositPaid: 0
  });
  app.ensureEl('layCompleteMethod').value = 'كاش (نقدي)';
  await app.lay.confirmCompleteBooking(booking.id);
  assert.equal(app.lay.getBookings()[0].pendingStockDeductionQty, 1);

  // تسوية بزيادة مقاس L: المعلق بتاع XL يفضل زي ما هو
  app.sandbox.FashionStockEngine.applyMovement({
    product: products[0], variantRef: products[0].variants[1],
    qtyDelta: 5, warehouseName: 'المخزن الرئيسي', allowCreateVariant: false
  });
  assert.equal(products[0].variants[1].stock, 25);
  assert.equal(products[0].variants[0].stock, 0);
  assert.equal(app.lay.getBookings()[0].pendingStockDeductionQty, 1, 'لسه معلق');

  // تسوية بزيادة نفس مقاس XL: يتخصم المعلق
  app.sandbox.FashionStockEngine.applyMovement({
    product: products[0], variantRef: products[0].variants[0],
    qtyDelta: 5, warehouseName: 'المخزن الرئيسي', allowCreateVariant: false
  });
  assert.equal(products[0].variants[0].stock, 4);
  assert.equal(products[0].stock, 29);
  assert.equal(app.lay.getBookings()[0].pendingStockDeductionQty, 0);
});

test('رصيد جزئي: المتاح يتخصم عند الاستكمال والباقي معلق، من غير خصم من لون تاني', async () => {
  const products = [{
    id: 62, name: 'قميص', barcode: 'SH-62', stock: 6,
    warehouseStocks: { 'المخزن الرئيسي': 6 }, price: 500, wholesale: 400, cost: 300,
    variants: [
      { size: 'XL', color: 'أسود', barcode: 'SH-XL-BLK', stock: 1, warehouseStocks: { 'المخزن الرئيسي': 1 }, price: 500 },
      { size: 'XL', color: 'أبيض', barcode: 'SH-XL-WHT', stock: 5, warehouseStocks: { 'المخزن الرئيسي': 5 }, price: 500 }
    ]
  }];
  const app = loadApp({ user: MANAGER, products, withEngine: true });
  const booking = await app.lay.createFutureBooking({
    productId: 62, variantIndex: 0, qty: 2,
    customerName: 'عميل', customerPhone: '01000000000', depositPaid: 0
  });
  app.ensureEl('layCompleteMethod').value = 'كاش (نقدي)';
  await app.lay.confirmCompleteBooking(booking.id);
  assert.equal(app.lay.getBookings()[0].status, 'completed');
  assert.equal(products[0].variants[0].stock, 0, 'المتاح اتخصم وما بقاش بالسالب');
  assert.equal(products[0].variants[1].stock, 5, 'ما اتخصمش من لون تاني');
  assert.equal(products[0].stock, 5);
  assert.equal(app.lay.getBookings()[0].pendingStockDeductionQty, 1, 'قطعة واحدة معلقة');

  app.sandbox.FashionStockEngine.applyMovement({
    product: products[0], variantRef: products[0].variants[0],
    qtyDelta: 5, warehouseName: 'المخزن الرئيسي', allowCreateVariant: false
  });
  assert.equal(products[0].variants[0].stock, 4);
  assert.equal(products[0].stock, 9);
  assert.equal(app.lay.getBookings()[0].pendingStockDeductionQty, 0);
});

test('شراء الأول ثم إكمال: يخصم عادي من غير معلق', async () => {
  const products = [{
    id: 67, name: 'جاكيت', barcode: 'JK-67', stock: 25,
    warehouseStocks: { 'المخزن الرئيسي': 25 }, price: 1000, wholesale: 800, cost: 600,
    variants: [
      { size: 'XL', color: 'أسود', barcode: 'JK-XL-BLK', stock: 5, warehouseStocks: { 'المخزن الرئيسي': 5 }, price: 1000 },
      { size: 'L', color: 'أسود', barcode: 'JK-L-BLK', stock: 20, warehouseStocks: { 'المخزن الرئيسي': 20 }, price: 1000 }
    ]
  }];
  const app = loadApp({ user: MANAGER, products, withEngine: true });
  const booking = await app.lay.createFutureBooking({
    productId: 67, variantIndex: 0, qty: 1,
    customerName: 'عميل', customerPhone: '01000000000', depositPaid: 0
  });
  app.ensureEl('layCompleteMethod').value = 'كاش (نقدي)';
  await app.lay.confirmCompleteBooking(booking.id);
  assert.equal(products[0].variants[0].stock, 4);
  assert.equal(products[0].stock, 24);
  assert.equal(app.lay.getBookings()[0].pendingStockDeductionQty, 0);
  assert.equal(app.lay.getBookings()[0].pendingStockDeductions.length, 0);
  // دوس تاني ما يخصمش مرتين
  await app.lay.confirmCompleteBooking(booking.id);
  assert.equal(products[0].variants[0].stock, 4);
  assert.equal(products[0].stock, 24);
});

test('صنف من غير مقاسات: إكمال قبل الشراء يعلّق، والشراء بعدها يخصم', async () => {
  const products = [{
    id: 63, name: 'شنطة', barcode: 'BAG-63', stock: 0,
    warehouseStocks: { 'المخزن الرئيسي': 0 }, price: 700, wholesale: 550, cost: 400
  }];
  const app = loadApp({ user: MANAGER, products, withEngine: true });
  const booking = await app.lay.createFutureBooking({
    productId: 63, qty: 2, customerName: 'عميلة', customerPhone: '01000000000', depositPaid: 0
  });
  app.ensureEl('layCompleteMethod').value = 'كاش (نقدي)';
  await app.lay.confirmCompleteBooking(booking.id);
  assert.equal(app.lay.getBookings()[0].status, 'completed');
  assert.equal(app.lay.getBookings()[0].pendingStockDeductionQty, 2);
  assert.equal(products[0].stock, 0);

  app.sandbox.FashionStockEngine.applyMovement({
    product: products[0], variantRef: null,
    qtyDelta: 3, warehouseName: 'المخزن الرئيسي', allowCreateVariant: false
  });
  assert.equal(products[0].stock, 1);
  assert.equal(products[0].warehouseStocks['المخزن الرئيسي'], 1);
  assert.equal(app.lay.getBookings()[0].pendingStockDeductionQty, 0);
});

test('نافذة الاستكمال مكتوب فيها الخصم المعلق ضد النسيان', async () => {
  const products = [{
    id: 64, name: 'حذاء', barcode: 'SHOE-64', stock: 0, price: 900, wholesale: 700, cost: 500,
    variants: [{ size: '42', color: 'أبيض', barcode: 'SHOE-42-W', stock: 0, price: 900 }]
  }];
  const app = loadApp({ user: MANAGER, products });
  const booking = await app.lay.createFutureBooking({
    productId: 64, variantIndex: 0, qty: 1,
    customerName: 'عميل', customerPhone: '01000000000', depositPaid: 0
  });
  app.lay.openCompleteModal(booking.id);
  const html = app.insertedHtml.join('');
  assert.ok(html.includes('هيتخصم نفس المقاس واللون من المخزون'));
  assert.ok(html.includes('خصم معلق يتخصم تلقائياً'));
  assert.equal(html.includes('الاستكمال هيقف'), false);
});
