// 1.6.0: единая мощь везде. Контракт на ЖИВОМ сервере (child process с
// временным AOB_LOCAL_DATA_FILE — боевой game-data.json не трогаем):
//   squadPowerFor(боевой отряд) === heroPower === powerA симуляции того же
// отряда, а превью combat-report не раздваивается по ?mode=pvp.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4700 + (process.pid % 500);
const BASE = `http://127.0.0.1:${PORT}`;
const USER_ID = 'guest_powcontract1';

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

test('единая мощь: squadPowers[боевой] === power === powerA симуляции', { timeout: 120000 }, async (t) => {
  const tmpFile = path.join(os.tmpdir(), `aob-power-contract-${process.pid}.json`);
  const child = spawn(process.execPath, ['server.js'], {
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
      SESSION_SECRET: 'power-contract-test-secret-0123456789abcdef',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    try { child.kill('SIGTERM'); } catch { /* уже умер */ }
    try { fs.rmSync(tmpFile, { force: true }); } catch { /* нет файла */ }
  });

  await waitForServer(child);

  const initRes = await fetch(`${BASE}/api/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: USER_ID, createGuest: true }),
  });
  assert.equal(initRes.status, 200, `init: ${initRes.status}`);
  const init = await initRes.json();
  const user = init.user;
  const token = init.sessionToken;
  // Сервер заменяет клиентский guest-id на последовательный (guest_10000001…) —
  // дальше работаем с выданным id, он же в sessionToken (IDOR guard).
  const userId = user.id;
  assert.ok(token, 'init вернул sessionToken');
  assert.ok(user.battleTeam.length > 0, 'боевой отряд автособран из стартовых героев');
  assert.ok(user.power > 0, 'heroPower посчитан');

  // (a)+(e): мощь первого (боевого) отряда в панели === мощь на главной.
  assert.equal(user.squadPowers[0], user.power,
    'squadPowerFor(боевой отряд) должен совпадать с heroPower');

  // (e): powerA симуляции того же отряда === heroPower (±округление на бойца).
  const simRes = await fetch(`${BASE}/api/battle/combat-report/simulate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ userId, isPvp: false }),
  });
  assert.equal(simRes.status, 200, `simulate: ${simRes.status}`);
  const sim = await simRes.json();
  const roundingSlack = user.battleTeam.length; // per-боец Math.round в estimateBattlerPower
  assert.ok(Math.abs(sim.result.powerA - user.power) <= roundingSlack,
    `powerA боя (${sim.result.powerA}) ≈ heroPower (${user.power})`);

  // (d): превью combat-report — единое «паспортное» число даже с ?mode=pvp
  // (бонус арены применяется только в самом PvP-бою).
  const repRes = await fetch(`${BASE}/api/battle/combat-report/${userId}?mode=pvp`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(repRes.status, 200, `combat-report: ${repRes.status}`);
  const report = await repRes.json();
  assert.equal(report.accountPower, user.power, 'accountPower в превью = heroPower');
  assert.equal(Math.round(report.power.final), user.power,
    'снапшот превью без PvP-бонуса арены — то же число, что на главной');
});
