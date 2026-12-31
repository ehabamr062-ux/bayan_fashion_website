const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const initSqlJs = require('../lib/sql-wasm.js');

function loadGate() {
  const code = fs.readFileSync(path.join(__dirname, '..', 'js', 'pre_update_backup_gate.js'), 'utf8');
  const ctx = { console, Buffer, process, setTimeout, clearTimeout };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx.BayanPreUpdateBackupGate;
}

async function makeOldDb(dir) {
  const SQL = await initSqlJs({ locateFile: f => path.join(__dirname, '..', 'lib', f) });
  const dbDir = path.join(dir, '.bayan_pos');
  fs.mkdirSync(dbDir, { recursive: true });
  const dbPath = path.join(dbDir, 'bayan_pos.db');
  const db = new SQL.Database();
  db.run("CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO products VALUES (1, 'قديم');");
  fs.writeFileSync(dbPath, Buffer.from(db.export()));
  db.close();
  return dbPath;
}
async function readDb(file) {
  const SQL = await initSqlJs({ locateFile: f => path.join(__dirname, '..', 'lib', f) });
  return new SQL.Database(new Uint8Array(fs.readFileSync(file)));
}
function query(db, sql) {
  const stmt = db.prepare(sql); const out=[];
  while (stmt.step()) out.push(stmt.getAsObject());
  stmt.free(); return out;
}

test('النسخة قبل التحديث تتعمل وتتأكد قبل جداول الموظفين والبيانات القديمة تفضل', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bayan-gate-'));
  const oldEnv = process.env.BAYAN_TEST_DIR;
  process.env.BAYAN_TEST_DIR = dir;
  try {
    const dbPath = await await makeOldDb(dir);
    fs.writeFileSync(path.join(dir, '.bayan_pos', 'pre_update_backup_5.2.67.done.json'), '{}');
    const gate = loadGate();
    gate._resetForTest();
    let invokeCount = 0;
    const ipcRenderer = {
      invoke: async (channel) => {
        invokeCount++;
        assert.equal(channel, 'create-pre-update-dual-backup');
        const desktopPath = path.join(dir, 'desktop-backup.db');
        const sysPath = path.join(dir, 'sys-backup.db');
        fs.copyFileSync(dbPath, desktopPath);
        fs.copyFileSync(dbPath, sysPath);
        return { success: true, desktopPath, sysPath, size: fs.statSync(desktopPath).size };
      }
    };
    const result = await gate._runForTest({ fs, os, path, ipcRenderer });
    assert.equal(result.success, true);

    const backup = await readDb(result.desktopPath);
    const tables = query(backup, "SELECT name FROM sqlite_master WHERE type='table'").map(r => r.name);
    assert.ok(tables.includes('products'));
    assert.ok(!tables.includes('employees'));
    assert.equal(query(backup, 'SELECT name FROM products WHERE id=1')[0].name, 'قديم');
    backup.close();

    const current = await readDb(dbPath);
    assert.equal(query(current, 'SELECT name FROM products WHERE id=1')[0].name, 'قديم');
    current.close();
    assert.ok(fs.existsSync(path.join(dir, '.bayan_pos', 'pre_update_backup_5.2.79.done.json')));
    assert.equal(invokeCount, 1);
    const second = await gate._runForTest({ fs, os, path, ipcRenderer });
    assert.equal(second.reason, 'already_done');
    assert.equal(invokeCount, 1);
  } finally {
    if (oldEnv === undefined) delete process.env.BAYAN_TEST_DIR;
    else process.env.BAYAN_TEST_DIR = oldEnv;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('لو النسخ فشل البوابة ترفض فلا تبدأ تهيئة القاعدة أو الترحيل', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bayan-gate-fail-'));
  const oldEnv = process.env.BAYAN_TEST_DIR;
  process.env.BAYAN_TEST_DIR = dir;
  try {
    await makeOldDb(dir);
    const gate = loadGate();
    gate._resetForTest();
    await assert.rejects(
      gate._runForTest({
        fs, os, path,
        ipcRenderer: { invoke: async () => { throw new Error('disk full'); } }
      }),
      /disk full/
    );
    assert.ok(!fs.existsSync(path.join(dir, '.bayan_pos', 'pre_update_backup_5.2.79.done.json')));
  } finally {
    if (oldEnv === undefined) delete process.env.BAYAN_TEST_DIR;
    else process.env.BAYAN_TEST_DIR = oldEnv;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('رقم إصدار Desktop موحد مع بوابة النسخة الاحتياطية', () => {
  const gate = loadGate();
  const version = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'version.json'), 'utf8'));
  assert.equal(gate.version, '5.2.79');
  assert.equal(version.version, gate.version);
  assert.equal(version.cacheVersion, 'v' + gate.version);
  assert.equal(fs.readFileSync(path.join(__dirname, '..', 'version.txt'), 'utf8').trim(), gate.version);
});
