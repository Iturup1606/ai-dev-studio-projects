// Разбор мощи героя (powerParts) в снапшоте /api/battle/combat-report —
// прозрачность по жалобе «lvls don't vary in heroes combat power».
// Живой сервер (child process, временный AOB_LOCAL_DATA_FILE — боевой
// game-data.json не трогаем):
//   1) сумма частей === total (разбор не врёт игроку);
//   2) у стартового lvl-1 героя вклад уровня = 0, после прокачки до lvl 20
//      уровень — доминирующая составляющая, а total вырос ≈×2.14.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 6000 + (process.pid % 400);
const BASE = `http://127.0.0.1:${PORT}`;
const USER_ID = 'guest_powparts1';

function bootServer(tmpFile) {
  return spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(PORT),
      AOB_LOCAL_DATA_FILE: tmpFile,
      // Пустые строки: load-env не перезапишет, KV не подключится — file mode.
      KV_REST_API_URL: '',
      KV_REST_API_TOKEN: '',
      UPSTASH_REDIS_REST_URL: '',
      UPSTASH_REDIS_REST_TOKEN: '',
      VERCEL: '',
      AUTH_ALLOW_GUEST: '1',
      SESSION_SECRET: 'power-parts-test-secret-0123456789abcdef',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function waitForServer(child, attempts = 120) {
  for (let i = 0; i < attempts; i += 1) {
    if (child.exitCode != null) throw new Error(`сервер завершился раньше времени (code ${child.exitCode})`);
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch { /* ещё не поднялся */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('сервер не поднялся за 60 секунд');
}

async function stopServer(child) {
  try { child.kill('SIGTERM'); } catch { /* уже умер */ }
  for (let i = 0; i < 40 && child.exitCode == null; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
  }
}

const PART_KEYS = ['base', 'level', 'stars', 'rarity', 'expertise', 'accountTalents', 'statLevels'];

function assertPartsHonest(parts, label) {
  for (const k of PART_KEYS) {
    assert.equal(typeof parts[k], 'number', `${label}: нет части ${k}`);
  }
  const sum = PART_KEYS.reduce((s, k) => s + parts[k], 0);
  assert.ok(
    Math.abs(sum - parts.total) <= 1,
    `${label}: сумма частей ${sum} ≠ total ${parts.total} — разбор врёт игроку`,
  );
}

test('powerParts: честная сумма; уровень — видимая и доминирующая часть после прокачки', { timeout: 240000 }, async (t) => {
  const tmpFile = path.join(os.tmpdir(), `aob-powparts-${process.pid}.json`);
  t.after(() => { try { fs.rmSync(tmpFile, { force: true }); } catch { /* нет файла */ } });

  // ── Проход 1: стартовый отряд lvl 1 ──
  const child1 = bootServer(tmpFile);
  t.after(() => { try { child1.kill('SIGKILL'); } catch { /* уже умер */ } });
  await waitForServer(child1);
  const initRes = await fetch(`${BASE}/api/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: USER_ID, createGuest: true }),
  });
  assert.equal(initRes.status, 200, `init: ${initRes.status}`);
  const init = await initRes.json();
  const token = init.sessionToken;
  const userId = init.user.id;

  const rep1 = await fetch(`${BASE}/api/battle/combat-report/${userId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(rep1.status, 200, `combat-report: ${rep1.status}`);
  const report1 = await rep1.json();
  assert.ok(report1.heroes.length > 0, 'снапшот содержит героев');
  for (const h of report1.heroes) {
    assert.ok(h.powerParts, `у героя ${h.name} нет powerParts`);
    assertPartsHonest(h.powerParts, `${h.name} lvl1`);
    assert.equal(h.powerParts.level, 0, 'lvl-1 герой: вклад уровня = 0');
  }
  await stopServer(child1);

  // ── Между запусками: те же герои на lvl 20 ──
  const data = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
  for (const h of data.users[userId].heroes) h.level = 20;
  fs.writeFileSync(tmpFile, JSON.stringify(data));

  // ── Проход 2: lvl 20 ──
  const child2 = bootServer(tmpFile);
  t.after(() => { try { child2.kill('SIGKILL'); } catch { /* уже умер */ } });
  await waitForServer(child2);
  const rep2 = await fetch(`${BASE}/api/battle/combat-report/${userId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(rep2.status, 200, `combat-report (lvl20): ${rep2.status}`);
  const report2 = await rep2.json();

  for (const h of report2.heroes) {
    assertPartsHonest(h.powerParts, `${h.name} lvl20`);
    // Уровень ×2.14 к базе — вклад уровня больше самой базы и больше любой
    // другой части у свежего героя (без экспертизы/талантов/прокачки статов).
    assert.ok(
      h.powerParts.level > h.powerParts.base,
      `${h.name}: вклад уровня (${h.powerParts.level}) должен превышать базу (${h.powerParts.base}) на lvl 20`,
    );
    assert.ok(
      h.powerParts.level >= h.powerParts.stars
        && h.powerParts.level >= h.powerParts.rarity
        && h.powerParts.level >= h.powerParts.expertise,
      `${h.name}: уровень — не доминирующая часть: ${JSON.stringify(h.powerParts)}`,
    );
  }

  // total вырос ≈×2.14 (±округление) — как стат-мощь в контрольном тесте.
  const byId1 = Object.fromEntries(report1.heroes.map((h) => [h.templateId, h.powerParts.total]));
  for (const h of report2.heroes) {
    const before = byId1[h.templateId];
    if (!before) continue;
    const ratio = h.powerParts.total / before;
    assert.ok(
      ratio > 1.95 && ratio < 2.3,
      `${h.name}: total lvl20/lvl1 = ${ratio.toFixed(3)}, ожидали ≈2.14`,
    );
  }
});
