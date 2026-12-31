const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

test('db slim migration drops only measured-safe duplicate indexes once', () => {
  const db = read('js/sqlite_manager.js');
  assert.match(db, /db_slim_v1_done/);
  for (const name of ['idx_tx_invoiceId', 'idx_tx_isHead', 'idx_tx_orig_inv', 'idx_tx_wh_date',
    'idx_tx_date_cashier', 'idx_ti_barcode', 'idx_ti_active_prod_date',
    'idx_ti_active_barcode_date', 'idx_prod_category']) {
    assert.match(db, new RegExp(`'${name}'`));
    // لا يُعاد إنشاؤه كل فتح بعد حذفه
    assert.doesNotMatch(db, new RegExp(`CREATE INDEX IF NOT EXISTS ${name}\\b`));
  }
  // اللي قياسه بطّأ البحث يفضل موجود (مش في قائمة حذف التخفيف)
  const slimBlock = db.slice(db.indexOf('const dropSlim'), db.indexOf('const dropSlim') + 400);
  assert.doesNotMatch(slimBlock, /idx_tx_partner_date|idx_ti_prod_date/);
  assert.match(db, /CREATE INDEX IF NOT EXISTS idx_ti_prod_date/);
});

test('head items stripped from raw_json only when item rows exist', () => {
  const db = read('js/sqlite_manager.js');
  assert.match(db, /SELECT COUNT\(\*\) FROM transaction_items ti WHERE ti\.tx_id = transactions\.id\) >= json_array_length/);
  assert.match(db, /syncedItems >= item\.items\.length/);
  assert.match(db, /delete rawJson\.items/);
});

test('restore verifies fully and rolls back, safety copy is clean', () => {
  const main = read('main.js');
  assert.match(main, /createCleanDbCopy\(sqliteOriginalPath, safetyBackupPath\)/);
  assert.match(main, /dbSha256/);
  assert.match(main, /foreign_key_check/);
  assert.match(main, /counts\.users >= 1/);
  assert.match(main, /before_restore_img/);
  assert.doesNotMatch(main, /await safeUnlink\(walPath\);\s*\n\s*await safeUnlink\(shmPath\);\s*\n\s*await fs\.promises\.rename\(sqliteTempRestorePath/);
});

test('browser version bumped, desktop version untouched', () => {
  assert.match(read('service-worker.js'), /bayan-pos-v5.2.142/);
  assert.match(read('js/core.js'), /BAYAN_BROWSER_VERSION = '5.2.142'/);
  assert.match(read('version.json'), /"version": "5\.2\.80"/);
});
