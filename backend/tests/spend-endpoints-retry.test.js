// Релиз 1.4.5: withConflictRetry на оставшиеся траты ресурсов/ценностей.
// Часть роутов живёт inline в server.js, craft- и guild-роуты вынесены в
// routes/craft.js и routes/guild.js, buy-energy — в routes/battle.js (1.5.2):
// контракт проверяем по объединённым исходникам (как allianceSrc в
// request-replay.test.js), а поведение retry — живым харнесом на
// createConflictRetry, повторяющим форму op из роутов.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createConflictRetry } = require('../save-retry');
const { StorageConflictError } = require('../storage');

const src = ['../server.js', '../routes/craft.js', '../routes/guild.js', '../routes/battle.js']
  .map((p) => require('node:fs').readFileSync(require.resolve(p), 'utf8'))
  .join('\n');

const RETRY_ROUTES = [
  '/api/season/finale/attack',
  '/api/profile/rename',
  '/api/equipment/sell',
  // /api/hero/stats/upgrade удалён в 1.4.7 как мёртвый код (фронт его не вызывал).
  '/api/chest/open',
  '/api/craft/reforge',
  '/api/craft/reforge-epic',
  // 1.9.71: перековка снаряжения — трата рун, повтор requestId не должен
  // перекатывать предмет второй раз.
  '/api/gear/reforge',
  '/api/craft/sell-material',
  '/api/dust/exchange',
  '/api/castle/invest',
  // '/api/craft/create' — крафт по рецептам убран (2.0.15): роут отвечает 410,
  // ресурсов не тратит, повторять нечего.
  '/api/craft/material',
  '/api/crafted/use',
  '/api/guild/create',
  '/api/season-pass/buy',
  // 1.4.9: claim-all получил ту же обёртку и per-day recordClaim, что и одиночный claim.
  '/api/season-pass/claim-all',
  '/api/research/upgrade',
  '/api/hero/star-up',
  '/api/backpack/expand',
  '/api/hero/fuse',
  '/api/backpack/destroy',
  // 1.5.2: докупка боёв — повтор requestId не должен выдавать бои повторно.
  '/api/battle/buy-energy',
];

test('контракт: оставшиеся траты обёрнуты в withConflictRetry / withIdempotentResult', () => {
  for (const route of RETRY_ROUTES) {
    const re = new RegExp(
      `app\\.post\\('${route.replace(/\//g, '\\/')}', (?:guardAsync\\()?async \\(req, res\\) => \\{\\s*try \\{\\s*const \\{ status, body \\} = await (?:withConflictRetry|withIdempotentResult)\\(`,
    );
    assert.ok(re.test(src), `${route} должен быть обёрнут в withConflictRetry/withIdempotentResult`);
  }
});

test('контракт: payCost больше не используется в server.js (только chargeResources)', () => {
  assert.ok(!/\bpayCost\(user/.test(src), 'payCost(user, ...) не должно остаться в server.js');
  // 1.9.14: 'hero_expertise_allocate' убран из списка — роут экспертизы удалён
  // вместе со слиянием прокачки; трата характеристик идёт как 'hero_stat_upgrade'.
  for (const actionType of ['equipment_craft', 'hero_stat_upgrade', 'hero_star_up', 'backpack_expand', 'profile_rename', 'guild_create']) {
    assert.ok(
      src.includes(`actionType: '${actionType}'`),
      `ожидается chargeResources с actionType '${actionType}'`,
    );
  }
});

test('контракт: research/upgrade списывает через resource-ledger, а не напрямую', () => {
  // 1.4.9: прямой декремент user.resources[...] миновал аудит-леджер.
  assert.ok(!src.includes('user.resources[node.costRes] -='), 'прямое списание в обход леджера');
  assert.ok(src.includes("actionType: 'research_upgrade'"), 'ожидается chargeResources с actionType research_upgrade');
});

test('контракт: сохранение в новых op ждётся (await saveDataToDisk)', () => {
  // В каждом обёрнутом op сохранение должно быть await — иначе ответ уйдёт
  // до персиста и конфликт не будет пойман retry.
  for (const route of RETRY_ROUTES) {
    const start = src.indexOf(`app.post('${route}'`);
    assert.ok(start >= 0, `${route} не найден`);
    const chunk = src.slice(start, start + 4000);
    assert.ok(/await saveDataToDisk\(/.test(chunk), `${route}: нет await saveDataToDisk`);
  }
});

// ── Поведенческий харнес: op повторяет форму /api/hero/star-up из server.js ──

const USER_ID = 'u1';

function freshUser() {
  return {
    id: USER_ID,
    heroDust: 1000,
    heroes: [{ uid: 'h1', stars: 1, maxStars: 5 }],
  };
}

test('star-up: STORAGE_CONFLICT → retry, пыль списана и звезда добавлена один раз', async () => {
  const users = { [USER_ID]: freshUser() };
  let saves = 0;
  const storage = { async loadUser() { return freshUser(); } };
  async function saveDataToDisk() {
    saves += 1;
    if (saves <= 1) throw new StorageConflictError(USER_ID, 1, 2);
    return { ok: true };
  }
  const chargeLog = [];
  const ac = {
    chargeResources: (user, cost, ctx) => {
      for (const [k, v] of Object.entries(cost)) {
        if ((user[k] || 0) < v) return { ok: false, error: `Недостаточно ${k}` };
      }
      for (const [k, v] of Object.entries(cost)) user[k] -= v;
      chargeLog.push(ctx.actionType);
      return { ok: true };
    },
  };
  const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile: () => {} });

  const cost = 200;
  const op = async (user) => {
    if (!user) return { status: 404, body: { error: 'not found' } };
    const hero = user.heroes.find((h) => h.uid === 'h1');
    if (!hero) return { status: 404, body: { error: 'hero not found' } };
    if (hero.stars >= hero.maxStars) return { status: 400, body: { error: 'max stars' } };
    const charge = ac.chargeResources(user, { heroDust: cost }, { actionType: 'hero_star_up' });
    if (!charge.ok) return { status: 400, body: { error: 'Недостаточно пыли героев' } };
    hero.stars += 1;
    await saveDataToDisk();
    return { status: 200, body: { ok: true } };
  };

  const { status } = await withConflictRetry(USER_ID, op);
  assert.equal(status, 200);
  const user = users[USER_ID];
  // Списание первой попытки осталось на протухшем объекте: итог — одна звезда
  // и одно списание на свежем состоянии.
  assert.equal(user.heroDust, 800);
  assert.equal(user.heroes[0].stars, 2);
  assert.equal(saves, 2);
});

test('star-up: постоянный конфликт — retry исчерпывается, фантомной звезды нет', async () => {
  const users = { [USER_ID]: freshUser() };
  const storage = { async loadUser() { return freshUser(); } };
  async function saveDataToDisk() {
    throw new StorageConflictError(USER_ID, 1, 2);
  }
  const ac = {
    chargeResources: (user, cost) => {
      for (const [k, v] of Object.entries(cost)) user[k] -= v;
      return { ok: true };
    },
  };
  const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile: () => {} });
  const op = async (user) => {
    const charge = ac.chargeResources(user, { heroDust: 200 }, { actionType: 'hero_star_up' });
    if (!charge.ok) return { status: 400, body: { error: 'dust' } };
    user.heroes[0].stars += 1;
    await saveDataToDisk();
    return { status: 200, body: { ok: true } };
  };

  await assert.rejects(
    withConflictRetry(USER_ID, op),
    (e) => e.code === 'STORAGE_CONFLICT',
  );
  const user = users[USER_ID];
  assert.equal(user.heroDust, 1000);
  assert.equal(user.heroes[0].stars, 1);
});
