// اختبارات الحجز المستقبلي (للمدير فقط) — تشغيل: node --test tests/future-booking.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'js', 'layaway_bookings.js'), 'utf8');
const STORAGE_KEY = 'bayan_layaway_bookings_v1';

function loadApp({ user, users, seedBookings = [], cart = [], products = [] } = {}) {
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

  const booking = await app.lay.createFutureBooking(futureInput);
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
  assert.ok(content.innerHTML.includes('حجز مستقبلي — غير موجود بالمخزون'));
  assert.ok(content.innerHTML.includes('جاكيت جلد بني'));
  assert.ok(content.innerHTML.includes('XL/بني'));
});

test('إلغاء واستكمال الحجز المستقبلي ما يلمسوش المخزون', async () => {
  const products = [{ id: 5, name: 'جاكيت جلد بني', stock: 3, warehouseStocks: { 'المخزن الرئيسي': 3 } }];

  const app1 = loadApp({ user: MANAGER, products });
  const b1 = await app1.lay.createFutureBooking(futureInput);
  app1.ensureEl('layRefundDepositChk').checked = true;
  app1.ensureEl('layRefundMethod').value = 'كاش (نقدي)';
  await app1.lay.confirmCancelBooking(b1.id);
  assert.equal(app1.lay.getBookings()[0].status, 'cancelled');
  assert.equal(products[0].stock, 3, 'الإلغاء ما رجعش مخزون وهمي');

  const app2 = loadApp({ user: MANAGER, products });
  const b2 = await app2.lay.createFutureBooking(futureInput);
  app2.ensureEl('layCompleteMethod').value = 'كاش (نقدي)';
  await app2.lay.confirmCompleteBooking(b2.id);
  assert.equal(app2.lay.getBookings()[0].status, 'completed');
  assert.equal(products[0].stock, 3, 'الاستكمال ما خصمش مخزون');
  const sale = app2.sandbox.transactions.find(t => t.isLayawayCompletion);
  assert.ok(sale);
  assert.equal(sale.bookingType, 'future');
  assert.equal(sale.paidAmount, 1500, 'المتبقي بس دخل خزينة يوم الاستكمال');
});

test('بيانات ناقصة تترفض: من غير اسم أو سعر أو عميل', async () => {
  const app = loadApp({ user: MANAGER });
  assert.equal(await app.lay.createFutureBooking({ ...futureInput, name: '  ' }), null);
  assert.equal(await app.lay.createFutureBooking({ ...futureInput, price: 0 }), null);
  assert.equal(await app.lay.createFutureBooking({ ...futureInput, qty: 0 }), null);
  assert.equal(await app.lay.createFutureBooking({ ...futureInput, customerName: '' }), null);
  assert.equal(app.lay.getBookings().length, 0);
});
