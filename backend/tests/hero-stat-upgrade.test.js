// 1.8.3: возврат прокачки характеристик героя (statLevels) — контракт на ЖИВОМ
// сервере (child process с временным AOB_LOCAL_DATA_FILE — боевой
// game-data.json не трогаем, порт свой). Проверяем:
//   - lite-ответы (/api/init, /api/user) несут statUpgrades с ценами;
//   - POST /api/hero/stats/upgrade: списание по цене из hero-stats.js,
//     рост уровня и статов героя (applyStatLevelsToStats);
//   - идемпотентность по x-request-id (кристаллы — без пассивного дохода,
//     точное сравнение);
//   - кап MAX_STAT_LEVEL, unknown stat, нехватку ресурсов.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { STAT_KEYS, MAX_STAT_LEVEL, upgradeCostFor } = require('../hero-stats');

const PORT = 5600 + (process.pid % 300);
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = 'hero-stats-test-secret-0123456789abcdef';

function spawnServer(tmpFile) {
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
      SESSION_SECRET: SECRET,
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

async function waitSavedUser(tmpFile, userId, attempts = 40) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const data = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
      if (data.users?.[userId]) return data;
    } catch { /* файл ещё не записан */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('профиль не сохранился на диск');
}

function auth(token) {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

async function statUpgrade(userId, token, body, requestId) {
  const res = await fetch(`${BASE}/api/hero/stats/upgrade`, {
    method: 'POST',
    headers: requestId ? { ...auth(token), 'x-request-id': requestId } : auth(token),
    body: JSON.stringify({ userId, ...body }),
  });
  return { status: res.status, body: await res.json() };
}

async function getUser(userId, token) {
  const res = await fetch(`${BASE}/api/user/${userId}`, { headers: auth(token) });
  assert.equal(res.status, 200, `GET /api/user: ${res.status}`);
  return (await res.json()).user;
}

test('hero stats upgrade: цены, рост статов, идемпотентность, кап', { timeout: 180000 }, async (t) => {
  const tmpFile = path.join(os.tmpdir(), `aob-hero-stats-${process.pid}.json`);
  let child = spawnServer(tmpFile);
  let userId;
  let token;
  let heroUid;

  t.after(() => {
    try { child.kill('SIGTERM'); } catch { /* уже умер */ }
    try { fs.rmSync(tmpFile, { force: true }); } catch { /* нет файла */ }
  });

  // ── Фаза 1: гость, lite-ответ /api/init уже несёт цены прокачки ──
  await waitForServer(child);
  const initRes = await fetch(`${BASE}/api/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'guest_stattest1', createGuest: true }),
  });
  assert.equal(initRes.status, 200, `init: ${initRes.status}`);
  const init = await initRes.json();
  userId = init.user.id;
  token = init.sessionToken;
  heroUid = init.user.heroes[0].uid;
  const initUp = init.user.heroes[0].statUpgrades;
  assert.ok(initUp, 'lite /api/init: statUpgrades на месте');
  for (const key of STAT_KEYS) {
    assert.ok(initUp[key], `lite /api/init: нет statUpgrades.${key}`);
    assert.equal(initUp[key].level, 1);
    // 1.9.14: цена только в алмазах (первая покупка 50, крит-шанс 100).
    assert.ok(initUp[key].upgradeCost?.crystals > 0, `${key}: есть цена следующего уровня`);
    assert.equal(initUp[key].maxed, false);
  }

  // Подкладываем ресурсы: кристаллы — премиум без пассивного дохода (точная
  // проверка списания), железа нет — для проверки нехватки.
  await waitSavedUser(tmpFile, userId);
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 500));
  const data = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
  const saved = data.users[userId];
  saved.resources.gold = 10_000_000;
  saved.resources.wood = 1_000_000;
  saved.resources.stone = 1_000_000;
  saved.resources.iron = 0;
  saved.resources.crystals = 1000;
  fs.writeFileSync(tmpFile, JSON.stringify(data));

  child = spawnServer(tmpFile);
  await waitForServer(child);

  // ── lite /api/user тоже несёт statUpgrades ──
  const before = await getUser(userId, token);
  const beforeHero = before.heroes.find((h) => h.uid === heroUid);
  assert.ok(beforeHero.statUpgrades?.attack?.upgradeCost?.crystals > 0, 'lite /api/user: statUpgrades с ценами');
  const staBefore = beforeHero.stats.sta;

  // ── Нехватка валюты: характеристики стоят алмазы (1.9.14) ──
  // Обнуляем алмазы отдельным рестартом — золото и мягкие ресурсы теперь
  // на цену не влияют вообще.
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 500));
  const poorData = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
  poorData.users[userId].resources.crystals = 0;
  fs.writeFileSync(tmpFile, JSON.stringify(poorData));
  child = spawnServer(tmpFile);
  await waitForServer(child);

  const poor = await statUpgrade(userId, token, { heroUid, stat: 'attack' });
  assert.equal(poor.status, 400);
  assert.equal(poor.body.error, 'NOT_ENOUGH_RESOURCES');
  assert.ok(poor.body.missing.crystals > 0, 'алмазы в списке нехватки');
  assert.ok(poor.body.missing.crystals <= upgradeCostFor('attack', 1).crystals);

  // Возвращаем алмазы для остальных фаз теста.
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 500));
  const richData = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
  richData.users[userId].resources.crystals = 1000;
  fs.writeFileSync(tmpFile, JSON.stringify(richData));
  child = spawnServer(tmpFile);
  await waitForServer(child);

  // ── Неизвестная характеристика ──
  const unknown = await statUpgrade(userId, token, { heroUid, stat: 'luck' });
  assert.equal(unknown.status, 400);

  // ── Успешный апгрейд крит-шанса (кристаллы): цена из hero-stats.js ──
  const critCost = upgradeCostFor('critChance', 1);
  const reqId = `stat-test-${Date.now()}`;
  const up1 = await statUpgrade(userId, token, { heroUid, stat: 'critChance' }, reqId);
  assert.equal(up1.status, 200, `upgrade: ${up1.status} ${JSON.stringify(up1.body)}`);
  assert.equal(up1.body.newLevel, 2);
  assert.deepEqual(up1.body.costPaid, critCost);
  assert.equal(up1.body.user.resources.crystals, 1000 - critCost.crystals, 'кристаллы списаны точно по цене');
  const upHero = up1.body.user.heroes.find((h) => h.uid === heroUid);
  assert.equal(upHero.statLevels.critChance, 2);
  assert.equal(upHero.statUpgrades.critChance.level, 2);
  assert.deepEqual(upHero.statUpgrades.critChance.upgradeCost, upgradeCostFor('critChance', 2), 'цена следующего уровня пересчитана');

  // ── Идемпотентность: повтор с тем же x-request-id — сохранённый ответ,
  // без второго списания и без второго уровня ──
  const replay = await statUpgrade(userId, token, { heroUid, stat: 'critChance' }, reqId);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.newLevel, 2, 'тот же результат');
  assert.equal(replay.body.user.resources.crystals, 1000 - critCost.crystals, 'повторного списания нет');
  assert.equal(replay.body.user.heroes.find((h) => h.uid === heroUid).statLevels.critChance, 2, 'второго уровня нет');

  // ── Апгрейд здоровья: растёт и уровень, и боевой стат героя (sta) ──
  const hpCost = upgradeCostFor('health', 1);
  const up2 = await statUpgrade(userId, token, { heroUid, stat: 'health' }, `stat-test-hp-${Date.now()}`);
  assert.equal(up2.status, 200, `upgrade health: ${up2.status} ${JSON.stringify(up2.body)}`);
  assert.deepEqual(up2.body.costPaid, hpCost);
  const hpHero = up2.body.user.heroes.find((h) => h.uid === heroUid);
  assert.equal(hpHero.statLevels.health, 2);
  // 1.9.1: боевые числа героев подняты общей шкалой (HERO_STAT_SCALE), поэтому
  // «+1 sta за уровень здоровья» доезжает до игрока умноженным на неё. Сама
  // прибавка не менялась — изменился масштаб, в котором она показывается.
  const SCALE = require('../combat-scale').HERO_STAT_SCALE;
  assert.equal(hpHero.stats.sta, staBefore + SCALE,
    `applyStatLevelsToStats: +1 sta за уровень здоровья (×${SCALE} масштаб)`);

  // ── Кап: statLevels.attack = MAX → 400 STAT_MAXED, цены нет ──
  await waitSavedUser(tmpFile, userId);
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 500));
  const data2 = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
  data2.users[userId].heroes.find((h) => h.uid === heroUid).statLevels.attack = MAX_STAT_LEVEL;
  fs.writeFileSync(tmpFile, JSON.stringify(data2));
  child = spawnServer(tmpFile);
  await waitForServer(child);

  const maxed = await statUpgrade(userId, token, { heroUid, stat: 'attack' });
  assert.equal(maxed.status, 400);
  assert.equal(maxed.body.code, 'STAT_MAXED');
  const maxedUser = await getUser(userId, token);
  const maxedUp = maxedUser.heroes.find((h) => h.uid === heroUid).statUpgrades.attack;
  assert.equal(maxedUp.maxed, true);
  assert.equal(maxedUp.upgradeCost, null);
});
