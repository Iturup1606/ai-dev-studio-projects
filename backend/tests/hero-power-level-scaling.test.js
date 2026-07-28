// Контрольный тест по жалобе «lvls don't vary in heroes combat power».
// Проверяем на ЖИВОМ сервере (child process, временный AOB_LOCAL_DATA_FILE —
// боевой game-data.json не трогаем): один и тот же отряд на lvl 1 и на lvl 20.
// Формула baseStatsAtLevel: mult = (1+(level-1)*0.06) → lvl 20 = ×2.14 к базе.
// Мощь отряда (power === snap.power.final) обязана вырасти почти пропорционально
// (чуть меньше 2.14 из-за аддитивных констант: синергия, % зданий — они не
// зависят от уровня и размывают отношение вниз, но не ниже ~1.9).
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 5200 + (process.pid % 400);
const BASE = `http://127.0.0.1:${PORT}`;
const USER_ID = 'guest_lvlscale1';

function bootServer(tmpFile) {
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
      SESSION_SECRET: 'level-scaling-test-secret-0123456789abcdef',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return child;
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

async function initUser(headers = {}) {
  const res = await fetch(`${BASE}/api/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ userId: USER_ID, createGuest: true }),
  });
  assert.equal(res.status, 200, `init: ${res.status}`);
  return res.json();
}

test('мощь отряда lvl 1 → lvl 20 растёт ~2.14× (уровень реально входит в CP)', { timeout: 240000 }, async (t) => {
  const tmpFile = path.join(os.tmpdir(), `aob-lvlscale-${process.pid}.json`);
  t.after(() => { try { fs.rmSync(tmpFile, { force: true }); } catch { /* нет файла */ } });

  // ── Проход 1: свежий гость, отряд lvl 1 ──
  const child1 = bootServer(tmpFile);
  t.after(() => { try { child1.kill('SIGKILL'); } catch { /* уже умер */ } });
  await waitForServer(child1);
  const init1 = await initUser();
  const token = init1.sessionToken;
  const userId = init1.user.id;
  const power1 = init1.user.power;
  assert.ok(token, 'init вернул sessionToken');
  assert.ok(power1 > 0, 'мощь lvl-1 отряда посчитана');
  assert.ok(init1.user.heroes.every((h) => h.level === 1), 'стартовые герои lvl 1');
  await stopServer(child1);

  // ── Между запусками: те же герои, но lvl 20 (как после честной прокачки) ──
  const data = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
  const stored = data.users[userId];
  assert.ok(stored, 'игрок сохранён во временный файл');
  for (const h of stored.heroes) h.level = 20;
  fs.writeFileSync(tmpFile, JSON.stringify(data));

  // ── Проход 2: тот же аккаунт, тот же отряд, lvl 20 ──
  const child2 = bootServer(tmpFile);
  t.after(() => { try { child2.kill('SIGKILL'); } catch { /* уже умер */ } });
  await waitForServer(child2);
  // Сессионный токен переживает рестарт (JWT, тот же SESSION_SECRET).
  const init2 = await initUser({ Authorization: `Bearer ${token}` });
  const power20 = init2.user.power;
  assert.ok(init2.user.heroes.every((h) => h.level === 20), 'уровни поднялись до 20');

  const ratio = power20 / power1;
  const bd1 = init1.user.powerBreakdown;
  const bd20 = init2.user.powerBreakdown;
  // Стат-составляющая мощи (powerBreakdown.heroes — взвешенные статы отряда)
  // обязана вырасти ровно по формуле уровня: ×(1+19*0.06) = 2.14 (±округление).
  const statRatio = bd20.heroes / bd1.heroes;
  assert.ok(
    statRatio > 1.95 && statRatio < 2.25,
    `стат-мощь lvl20/lvl1 = ${statRatio.toFixed(3)} (${bd1.heroes} → ${bd20.heroes}), ожидали ≈2.14 — уровень не влияет на статы героя`,
  );
  // Итоговая мощь (snap.power.final) растёт меньше 2.14 — это НЕ баг: в неё
  // входят аддитивные, не зависящие от уровня части (synergyBonus отряда,
  // % зданий/замка). Но рост обязан быть существенным — уровень реально влияет.
  assert.ok(
    ratio > 1.6,
    `мощь lvl20/lvl1 = ${ratio.toFixed(3)} (${power1} → ${power20}) — уровень почти не влияет на CP`,
  );
  assert.ok(ratio < statRatio + 0.01, 'итоговая мощь не может расти быстрее стат-составляющей');
});
