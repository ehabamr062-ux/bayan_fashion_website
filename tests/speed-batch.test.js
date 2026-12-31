const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

test('online orders load on demand, not at first open', () => {
  const index = read('index.html');
  assert.doesNotMatch(index, /<script src="js\/online_orders\.js/);
  const tabs = read('js/ui_tabs.js');
  assert.match(tabs, /ensureOnlineOrdersLoaded/);
  assert.match(tabs, /js\/online_orders\.js\?v=5\.2\.125/);
});

test('background timers are light and pause when hidden', () => {
  assert.match(read('index.html'), /visibilityState === 'visible'\) updateQuickWidget\(\); \}, 15000/);
  assert.match(read('js/fraud_radar.js'), /visibilityState === 'visible'\) updateAdminBadge\(\); \}, 15000/);
  assert.match(read('js/utils_helpers.js'), /visibilityState === 'visible'\) updateTime\(\); \}, 1000/);
  assert.match(read('js/ui_auth.js'), /setInterval\(updateLoginClock, 15000\)/);
  // فحص التحديث يفضل كل 3 ثواني بطلب عمرو
  assert.match(read('js/core.js'), /1000 \* 3/);
});

test('report covering index and slim daily-list columns', () => {
  const db = read('js/sqlite_manager.js');
  assert.match(db, /idx_tx_date_status_type_total ON transactions\(dateISO, status, type, total, profit\)/);
  assert.match(db, /json_extract\(raw_json, '\$\.voucherCategory'\) AS voucherCategory/);
  assert.doesNotMatch(db, /getDailyReportDetailsLists[\s\S]{0,400}SELECT \* FROM transactions/);
});

test('report covering index, scaled detail lists, minute-gated clock', () => {
  const db = read('js/sqlite_manager.js');
  assert.match(db, /idx_tx_report_cover ON transactions\(dateISO, type, method, status, invoiceId/);
  assert.match(db, /FROM transactions INDEXED BY idx_tx_report_cover/);
  assert.match(db, /sql\.replace\(' INDEXED BY idx_tx_report_cover', ''\)/);
  assert.match(read('js/acc_reports.js'), /detailsLimit = diffDays <= 31 \? 5000/);
  assert.match(read('js/utils_helpers.js'), /_lastMinuteKey/);
  assert.match(read('index.html'), /_purchaseObsQueued/);
});

test('versions bumped together', () => {
  assert.match(read('service-worker.js'), /bayan-pos-v5.2.143/);
  assert.match(read('js/core.js'), /BAYAN_BROWSER_VERSION = '5.2.143'/);
  assert.match(read('version.json'), /"version": "5\.2\.80"/);
});
