// 1.7.0: персональная экипировка героев — контракт на ЖИВОМ сервере
// (child process с временным AOB_LOCAL_DATA_FILE — боевой game-data.json
// не трогаем, порт свой). Две фазы:
//   1) init гостя → токен/userId, ждём сейва на диск;
//   2) в сейв подкладываем предметы и legacy-комплект лорда (user.equipped),
//      перезапускаем сервер и проверяем:
//      - миграцию (equipped обнулён, предметы в рюкзаке, бонус лорда не действует);
//      - POST /api/hero/gear/equip|unequip (валидации, замена слота,
//        «один предмет — один герой», чужой uid → 400);
//      - бой/мощь: бонус предмета только у носящего героя, мощь отряда растёт;
//      - идемпотентность по x-request-id.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 5200 + (process.pid % 300);
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = 'hero-gear-test-secret-0123456789abcdef';

function spawnServer(tmpFile) {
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
      SESSION_SECRET: SECRET,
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

async function gearEquip(userId, token, body, requestId) {
  const res = await fetch(`${BASE}/api/hero/gear/equip`, {
    method: 'POST',
    headers: requestId ? { ...auth(token), 'x-request-id': requestId } : auth(token),
    body: JSON.stringify({ userId, ...body }),
  });
  return { status: res.status, body: await res.json() };
}

async function gearUnequip(userId, token, body) {
  const res = await fetch(`${BASE}/api/hero/gear/unequip`, {
    method: 'POST',
    headers: auth(token),
    body: JSON.stringify({ userId, ...body }),
  });
  return { status: res.status, body: await res.json() };
}

async function combatReport(userId, token) {
  const res = await fetch(`${BASE}/api/battle/combat-report/${userId}`, { headers: auth(token) });
  assert.equal(res.status, 200, `combat-report: ${res.status}`);
  return res.json();
}

test('hero gear API: миграция лорда, equip/unequip, per-hero бонус в бою и мощи', { timeout: 180000 }, async (t) => {
  const tmpFile = path.join(os.tmpdir(), `aob-hero-gear-${process.pid}.json`);
  let child = spawnServer(tmpFile);
  let userId;
  let token;
  let battleTeam;

  t.after(() => {
    try { child.kill('SIGTERM'); } catch { /* уже умер */ }
    try { fs.rmSync(tmpFile, { force: true }); } catch { /* нет файла */ }
  });

  // ── Фаза 1: создать гостя ──
  await waitForServer(child);
  const initRes = await fetch(`${BASE}/api/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'guest_geartest1', createGuest: true }),
  });
  assert.equal(initRes.status, 200, `init: ${initRes.status}`);
  const init = await initRes.json();
  userId = init.user.id;
  token = init.sessionToken;
  battleTeam = init.user.battleTeam.filter(Boolean);
  assert.ok(token && battleTeam.length >= 2, 'нужны токен и боевой отряд ≥2 героев');

  // Ждём сейва, гасим сервер и подкладываем предметы + legacy-комплект лорда.
  await waitSavedUser(tmpFile, userId);
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 500));

  const data = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
  const saved = data.users[userId];
  saved.equipmentInventory = ['iron_sword', 'rusty_axe', 'leather_armor'];
  saved.equipmentRolls = {}; // роллы создаст legacy-миграция normalizeEquipment
  saved.equipped = { weapon: 'iron_sword' }; // комплект лорда до 1.7.0
  delete saved.gearMigratedV1;
  fs.writeFileSync(tmpFile, JSON.stringify(data));

  // ── Фаза 2: перезапуск с «старым» профилем ──
  child = spawnServer(tmpFile);
  await waitForServer(child);

  // (1) Миграция: бонус комплекта лорда больше не действует, мощь — базовая.
  const baseReport = await combatReport(userId, token);
  assert.equal(baseReport.power.deltas.equipment, 0, 'комплект лорда расформирован — дельта экипировки 0');
  const basePower = baseReport.power.final;
  const baseHeroStats = Object.fromEntries(baseReport.heroes.map((h) => [h.templateId, h.stats]));

  // (2) equip: меч на первого героя отряда.
  const heroA = battleTeam[0];
  const heroB = battleTeam[1];
  const eq1 = await gearEquip(userId, token, { heroUid: heroA, itemUid: 'iron_sword' });
  assert.equal(eq1.status, 200, `equip: ${eq1.status} ${JSON.stringify(eq1.body)}`);
  assert.equal(eq1.body.slot, 'weapon');
  assert.equal(eq1.body.replaced, null);
  const stateHeroA = eq1.body.user.heroes.find((h) => h.uid === heroA);
  assert.equal(stateHeroA.gear.weapon, 'iron_sword', 'hero.gear сохранён в профиле');
  assert.deepEqual(eq1.body.user.equipped, {}, 'user.equipped обнулён миграцией');
  assert.ok(eq1.body.user.equipmentInventory.includes('iron_sword'), 'предмет остаётся в рюкзаке (владение)');
  assert.deepEqual(eq1.body.user.gearEquippedItems, ['iron_sword']);

  // (3) Тот же предмет на второго героя → 400 (один предмет — один герой).
  const dup = await gearEquip(userId, token, { heroUid: heroB, itemUid: 'iron_sword' });
  assert.equal(dup.status, 400);
  assert.equal(dup.body.code, 'GEAR_ITEM_ON_OTHER_HERO');
  assert.equal(dup.body.holderUid, heroA);

  // (4) Занятый слот: второй меч заменяет первый, старый возвращается.
  const eq2 = await gearEquip(userId, token, { heroUid: heroA, itemUid: 'rusty_axe' });
  assert.equal(eq2.status, 200);
  assert.equal(eq2.body.replaced, 'iron_sword');
  assert.deepEqual(eq2.body.user.gearEquippedItems, ['rusty_axe']);
  // Теперь первый меч свободен — его можно надеть на второго героя.
  const eq3 = await gearEquip(userId, token, { heroUid: heroB, itemUid: 'iron_sword' });
  assert.equal(eq3.status, 200);

  // (5) Чужой uid → 400.
  const alien = await gearEquip(userId, token, { heroUid: 'uid_no_such', itemUid: 'leather_armor' });
  assert.equal(alien.status, 400);
  assert.equal(alien.body.code, 'GEAR_HERO_NOT_FOUND');
  // Предмет не из рюкзака → 400.
  const notOwned = await gearEquip(userId, token, { heroUid: heroA, itemUid: 'iron_helm' });
  assert.equal(notOwned.status, 400);
  assert.equal(notOwned.body.code, 'GEAR_ITEM_NOT_OWNED');

  // (6) Бой/мощь: бонус предметов — ТОЛЬКО у носящих героев.
  const gearedReport = await combatReport(userId, token);
  assert.ok(gearedReport.power.deltas.equipment > 0, 'дельта экипировки появилась');
  assert.ok(gearedReport.power.final > basePower, 'мощь отряда выросла с экипировкой героев');
  const templateByUid = Object.fromEntries(init.user.heroes.map((h) => [h.uid, h.templateId]));
  const tplA = templateByUid[heroA];
  const tplB = templateByUid[heroB];
  const tplNoGear = Object.keys(baseHeroStats).find((tpl) => tpl !== tplA && tpl !== tplB);
  for (const tpl of [tplA, tplB]) {
    const before = baseHeroStats[tpl];
    const after = gearedReport.heroes.find((h) => h.templateId === tpl).stats;
    const grew = ['str', 'int', 'sta', 'agi', 'acc'].some((k) => after[k] > before[k]);
    assert.ok(grew, `герой ${tpl} с предметом должен усилиться`);
  }
  if (tplNoGear) {
    const before = baseHeroStats[tplNoGear];
    const after = gearedReport.heroes.find((h) => h.templateId === tplNoGear).stats;
    assert.deepEqual(after, before, 'герой без предмета НЕ усилился (бонус только носящему)');
  }

  // (7) unequip: снял — мощь упала обратно, предмет вернулся в «свободные».
  // Изоляция (запрос владельца): у героев A и B надето по предмету; снятие
  // с A не трогает B — у B предмет остался, у A слот пуст, снятый предмет
  // остался в рюкзаке (владение не теряется).
  const un = await gearUnequip(userId, token, { heroUid: heroA, slot: 'weapon' });
  assert.equal(un.status, 200);
  assert.equal(un.body.removed, 'rusty_axe');
  assert.deepEqual(un.body.user.gearEquippedItems, ['iron_sword']);
  const unHeroA = un.body.user.heroes.find((h) => h.uid === heroA);
  const unHeroB = un.body.user.heroes.find((h) => h.uid === heroB);
  assert.equal(unHeroA.gear.weapon, null, 'у A слот пуст после снятия');
  assert.equal(unHeroB.gear.weapon, 'iron_sword', 'у B предмет остался — снятие с A его не тронуло');
  assert.ok(un.body.user.equipmentInventory.includes('rusty_axe'), 'снятый предмет остался в рюкзаке');
  assert.ok(un.body.user.equipmentInventory.includes('iron_sword'), 'предмет B остался в рюкзаке');
  const unReport = await combatReport(userId, token);
  assert.ok(unReport.power.final < gearedReport.power.final, 'снятие предмета снижает мощь');
  const emptySlot = await gearUnequip(userId, token, { heroUid: heroA, slot: 'weapon' });
  assert.equal(emptySlot.status, 400);
  assert.equal(emptySlot.body.code, 'GEAR_SLOT_EMPTY');

  // (8) Идемпотентность: повтор equip с тем же x-request-id — сохранённый ответ,
  // без повторного применения (слот и так занят этим же предметом).
  const reqId = `gear-test-${Date.now()}`;
  const r1 = await gearEquip(userId, token, { heroUid: heroA, itemUid: 'rusty_axe' }, reqId);
  assert.equal(r1.status, 200);
  const r2 = await gearEquip(userId, token, { heroUid: heroA, itemUid: 'rusty_axe' }, reqId);
  assert.equal(r2.status, 200);
  assert.equal(r2.body.user.gearEquippedItems.filter((id) => id === 'rusty_axe').length, 1, 'дубля предмета нет');

  // (9) Старые лорд-роуты — no-op с пояснением (фронт не падает).
  const legacy = await fetch(`${BASE}/api/equipment/equip`, {
    method: 'POST',
    headers: auth(token),
    body: JSON.stringify({ userId, recipeId: 'iron_sword' }),
  });
  assert.equal(legacy.status, 200);
  const legacyBody = await legacy.json();
  assert.equal(legacyBody.code, 'LORD_GEAR_REMOVED');
  assert.deepEqual(legacyBody.user.equipped, {});
});
