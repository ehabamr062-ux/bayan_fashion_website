// اختبارات محرك الفواتير والحسابات — تشغيل: node --test tests/invoice-engine.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sandbox = { console };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'engine_invoices.js'), 'utf8'), sandbox);
const E = sandbox.window.BayanInvoiceEngine;

test('التقريب المالي', () => {
  assert.equal(E.round(10.005), 10.01);
  assert.equal(E.round(10.004), 10);
  assert.equal(E.round(null), 0);
  assert.equal(E.round('abc'), 0);
  assert.equal(E.format(1234.5), '1234.50');
});

test('خصم نسبة وقيمة', () => {
  assert.equal(E.calculateDiscount(1000, 10, 'perc').amount, 100);
  assert.equal(E.calculateDiscount(1000, 150, 'val').amount, 150);
  assert.equal(E.calculateDiscount(333.33, 10, 'perc').amount, 33.33);
});

test('حد أقصى لخصم الموظف', () => {
  const r = E.calculateDiscount(1000, 50, 'perc', 20, true);
  assert.equal(r.amount, 200);
  assert.equal(r.capped, true);
  const r2 = E.calculateDiscount(1000, 500, 'val', 20, true);
  assert.equal(r2.amount, 200);
  assert.equal(r2.capped, true);
});

test('منع الخصم وعدم تجاوز الإجمالي', () => {
  assert.equal(E.calculateDiscount(1000, 100, 'val', 100, false).amount, 0);
  assert.equal(E.calculateDiscount(500, 800, 'val').amount, 500);
  assert.equal(E.calculateDiscount(0, 100, 'val').amount, 0);
});

test('الضريبة والمصاريف', () => {
  assert.equal(E.calculateTax(1000, 14, 'perc').amount, 140);
  assert.equal(E.calculateTax(1000, 50, 'val').amount, 50);
});

test('فاتورة بيع كاملة مع باقي', () => {
  const s = E.calculateInvoiceSummary({
    cart: [{ qty: 2, price: 250 }, { qty: 1, price: 100 }],
    discountVal: 10, discountType: 'perc',
    paidAmount: 600
  });
  assert.equal(s.subTotal, 600);
  assert.equal(s.discountAmount, 60);
  assert.equal(s.finalTotal, 540);
  assert.equal(s.remainingOrChange, 60);
  assert.equal(s.totalQty, 3);
  assert.equal(s.itemsCount, 2);
});

test('فاتورة مع رصيد سابق ومدفوع جزئي', () => {
  const s = E.calculateInvoiceSummary({
    cart: [{ qty: 1, price: 1000 }],
    prevBalance: 300,
    paidAmount: 500
  });
  assert.equal(s.finalTotal, 1000);
  assert.equal(s.grandTotalWithPrev, 1300);
  assert.equal(s.remainingOrChange, -800);
});

test('كميات كسرية وتقريب القروش', () => {
  const s = E.calculateInvoiceSummary({
    cart: [{ qty: 0.5, price: 99.99 }, { qty: 3, price: 33.335 }],
    paidAmount: 200
  });
  assert.equal(s.subTotal, 150.01);
  assert.equal(s.totalQty, 3.5);
});

test('سلة فارغة وقيم سالبة', () => {
  const s = E.calculateInvoiceSummary({ cart: [], paidAmount: 0 });
  assert.equal(s.subTotal, 0);
  assert.equal(s.finalTotal, 0);
  const s2 = E.calculateInvoiceSummary({ cart: [{ qty: 1, price: 100 }], discountVal: 9999, discountType: 'val' });
  assert.equal(s2.finalTotal, 0);
});

test('بحث الحسابات', () => {
  sandbox.window.accounts = [
    { name: 'أحمد محمد', code: 'C001', mobile: '01001234567', type: 'customer' },
    { name: 'مورد الملابس', code: 'S001', mobile: '01112223334', type: 'supplier' }
  ];
  assert.equal(E.searchAccounts('أحمد').length, 1);
  assert.equal(E.searchAccounts('0100').length, 1);
  assert.equal(E.searchAccounts('S001', 'supplier').length, 1);
  assert.equal(E.searchAccounts('S001', 'customer').length, 0);
  assert.equal(E.searchAccounts('').length, 0);
});
