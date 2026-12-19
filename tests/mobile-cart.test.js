// اختبارات حسابات سلة الموبايل — تشغيل: node --test tests/mobile-cart.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'mobile', 'js', 'mobile_fashion.js'), 'utf8');
const match = src.match(/function computeCartTotals[\s\S]*?\n    \}/);
assert.ok(match, 'computeCartTotals not found in mobile_fashion.js');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(match[0] + '\nthis.computeCartTotals = computeCartTotals;', sandbox);
const calc = (...a) => JSON.parse(JSON.stringify(sandbox.computeCartTotals(...a)));

test('سلة عادية بدون خصم أو إضافات', () => {
    const r = calc([{ price: 100, qty: 2 }, { price: 50, qty: 1 }], 0, 0);
    assert.deepStrictEqual(r, { subtotal: 250, discount: 0, extra: 0, tax: 0, taxRate: 0, total: 250 });
});

test('خصم وإضافات', () => {
    const r = calc([{ price: 200, qty: 1 }], 30, 10);
    assert.deepStrictEqual(r, { subtotal: 200, discount: 30, extra: 10, tax: 0, taxRate: 0, total: 180 });
});

test('الخصم لا يتجاوز الإجمالي', () => {
    const r = calc([{ price: 100, qty: 1 }], 500, 0);
    assert.strictEqual(r.discount, 100);
    assert.strictEqual(r.total, 0);
});

test('قيم سالبة أو فاسدة تُعامل كصفر', () => {
    const r = calc([{ price: 100, qty: 1 }], -50, 'abc');
    assert.deepStrictEqual(r, { subtotal: 100, discount: 0, extra: 0, tax: 0, taxRate: 0, total: 100 });
});

test('كميات كسرية وتقريب القروش', () => {
    const r = calc([{ price: 33.33, qty: 3 }], 0, 0);
    assert.strictEqual(r.subtotal, 99.99);
    assert.strictEqual(r.total, 99.99);
});

test('سلة فارغة', () => {
    assert.deepStrictEqual(calc([], 10, 5), { subtotal: 0, discount: 0, extra: 5, tax: 0, taxRate: 0, total: 5 });
    assert.deepStrictEqual(calc(null, 0, 0), { subtotal: 0, discount: 0, extra: 0, tax: 0, taxRate: 0, total: 0 });
});

test('أسعار كنصوص', () => {
    const r = calc([{ price: '150', qty: '2' }], '20', '0');
    assert.deepStrictEqual(r, { subtotal: 300, discount: 20, extra: 0, tax: 0, taxRate: 0, total: 280 });
});

test('خصم نسبي وضريبة مثل الرئيسي', () => {
    const r = calc([{ price: 200, qty: 1 }], 10, 0, { discountType: 'perc', taxRate: 14 });
    assert.strictEqual(r.discount, 20);
    assert.strictEqual(r.tax, 28);
    assert.strictEqual(r.total, 208);
});
test('خصم نسبي فوق 100% يُقص', () => {
    const r = calc([{ price: 100, qty: 1 }], 150, 0, { discountType: 'perc' });
    assert.strictEqual(r.discount, 100);
    assert.strictEqual(r.total, 0);
});
