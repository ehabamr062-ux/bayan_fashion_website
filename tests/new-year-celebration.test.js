'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'login_update_card.js'), 'utf8');

test('new year celebration: fresh once-key, visible login only, flag after it finishes', () => {
  assert.match(src, /getItem\('bayan_new_year_2027_shown_v2'\)/);
  assert.doesNotMatch(src, /bayan_new_year_2027_shown'/);
  assert.match(src, /document\.hidden/);
  assert.match(src, /classList\.contains\('hidden'\)/);
  // flag is written only in the finishing branch, after the animation time
  const finish = src.indexOf('if (t < 6100)');
  const setFlag = src.indexOf("setItem('bayan_new_year_2027_shown_v2'");
  assert.ok(finish > 0 && setFlag > finish);
  assert.equal((src.match(/setItem\('bayan_new_year_2027_shown_v2'/g) || []).length, 1);
  // waits far longer than the old 10s for a heavy database/update to show login
  assert.match(src, /\+\+tries > 2250/);
});
