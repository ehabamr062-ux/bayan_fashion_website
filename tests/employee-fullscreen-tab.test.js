const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const emp = fs.readFileSync(path.join(root, 'js/employee_card.js'), 'utf8');
const tabs = fs.readFileSync(path.join(root, 'js/ui_tabs.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');

test('كارت الموظفين قسم كامل بتبويب فوق زي البيع والمخازن والفواتير', () => {
  assert.match(tabs, /'employee-card': '🪪 كارت الموظفين'/);
  assert.match(emp, /ov\.id = 'employee-card-section'/);
  assert.match(emp, /ov\.className = 'section-view hidden'/);
  assert.match(emp, /querySelector\('\.main-container'\)/);
  assert.match(emp, /switchSection\('employee-card'\)/);
  assert.match(emp, /closeCurrentSectionTab\('employee-card'\)/);
  assert.match(emp, /↩️ رجوع/);
  assert.match(tabs, /sectionType === 'employee-card'/);
  assert.match(tabs, /canViewEmployeeCardSection/);
  assert.match(tabs, /renderEmployeeCardSection/);
  assert.match(tabs, /empCardTabClosed/);
  // ملء الشاشة: لا نافذة ثابتة ولا عرض محدود
  assert.match(emp, /#employee-card-section\{position:relative/);
  assert.match(emp, /\.emp-wrap\{max-width:none;width:100%/);
  assert.doesNotMatch(emp, /#employee-card-section\{position:fixed[^}]*\}\s*#employee-card-section\.open/);
  assert.match(index, /js\/employee_card\.js\?v=5\.2\.131/);
  assert.match(index, /js\/ui_tabs\.js\?v=5\.2\.131/);
  assert.match(sw, /bayan-pos-v5\.2\.131/);
});
