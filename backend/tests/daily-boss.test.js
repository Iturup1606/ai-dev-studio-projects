/**
 * Ежедневный босс (1.8.1) — daily-boss.js + routes/daily-boss.js.
 * Покрытие спеки: ротация 5 боссов по дню года (dayOfYear % 5), пул
 * 5 боёв + реген 1/12 мин (сброс в новый UTC-день), масштаб босса от мощи
 * отряда ×1.2, атака с полным battleResult + battleMeta, награды (золото по
 * тиру данжа + пыль за бой; алмазы/карта/сундук за победу), пустой пул → 429,
 * replay по requestId без двойной выдачи.
 * Run: node --test tests/daily-boss.test.js
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const dailyBoss = require('../daily-boss');
const { registerDailyBossRoutes } = require('../routes/daily-boss');
const { simulateBattle } = require('../combat-engine');
const { createRequestReplay } = require('../request-replay');
const { applyResourceChange } = require('../anti-cheat/resource-ledger');
const { capRewardCrystals } = require('../economy-limits');
const { dungeonGoldForFloor } = require('../routes/battle');
const { SUPER_MONSTER_TEMPLATES } = require('../pve-bosses');

const EXPECTED_ROTATION = [
  'boss_gravemaw_colossus',
  'boss_bloodroot_matriarch',
  'boss_abyssal_chain_tyrant',
  'boss_frosthorn_behemoth',
  'boss_stormscale_devourer',
];

// ── Модуль: ротация, пул, масштаб, дроп ──

describe('daily-boss — ротация по дню года', () => {
  it('5 боссов циклом dayOfYear % 5, каждый день другой, период 5 дней', () => {
    // 1 января 2026 UTC — dayOfYear = 1 → индекс 1 (матриарх).
    const day0 = Date.UTC(2026, 0, 1);
    const seen = [];
    for (let d = 0; d < 5; d += 1) {
      seen.push(dailyBoss.dailyBossTemplateId(day0 + d * 86400000));
    }
    // Подряд идущие 5 дней — 5 РАЗНЫХ боссов, полный ростер.
    assert.deepEqual([...seen].sort(), [...EXPECTED_ROTATION].sort());
    assert.equal(new Set(seen).size, 5, 'каждый день — другой босс');
    // Период ротации — ровно 5 дней.
    for (let d = 0; d < 5; d += 1) {
      assert.equal(
        dailyBoss.dailyBossTemplateId(day0 + d * 86400000),
        dailyBoss.dailyBossTemplateId(day0 + (d + 5) * 86400000),
      );
    }
    // Ротация идёт по ростеру pve-bosses (все templateId существуют).
    const known = new Set(Object.values(SUPER_MONSTER_TEMPLATES).map((t) => t.templateId));
    for (const id of seen) assert.ok(known.has(id), id);
  });

  it('dailyBossInfo: карточка босса с именем и боевой стойкой', () => {
    const info = dailyBoss.dailyBossInfo(Date.UTC(2026, 0, 1));
    assert.equal(info.bossId, 'boss_bloodroot_matriarch');
    assert.equal(info.name, 'Матриарх Кровавых Корней');
    assert.match(info.image, /battle-stance\/boss_bloodroot_matriarch\.webp/);
    assert.equal(info.date, '2026-01-01');
  });
});

describe('daily-boss — пул боёв (5 макс + реген 1/12 мин)', () => {
  it('новый игрок: 5 боёв; трата уменьшает; кап не превышается', () => {
    const user = {};
    const now = Date.now();
    const st = dailyBoss.ensureDailyBossState(user, now);
    assert.equal(st.battles, dailyBoss.DAILY_BOSS_MAX_BATTLES);
    assert.equal(st.bossId, dailyBoss.dailyBossTemplateId(now));
    assert.ok(dailyBoss.spendDailyBossBattle(user, now));
    assert.equal(user.dailyBoss.battles, 4);
    // Реген сверх капа не копится.
    user.dailyBoss.battles = 5;
    user.dailyBoss.regenAt = now - 10 * dailyBoss.DAILY_BOSS_REGEN_MS;
    dailyBoss.ensureDailyBossState(user, now);
    assert.equal(user.dailyBoss.battles, 5);
  });

  it('реген: +1 бой за 12 минут до капа', () => {
    const now = Date.now();
    const user = { dailyBoss: { date: dailyBoss.utcDateKey(now), bossId: 'x', battles: 3, regenAt: now - 12 * 60 * 1000 } };
    dailyBoss.ensureDailyBossState(user, now);
    assert.equal(user.dailyBoss.battles, 4, '12 минут → +1 бой');
    user.dailyBoss.regenAt = now - 25 * 60 * 1000;
    dailyBoss.ensureDailyBossState(user, now);
    assert.equal(user.dailyBoss.battles, 5, 'кап 5, лишнее не копится');
    // msUntilNext: при battles 4 и 5 минутах с якоря — 7 минут до следующего.
    user.dailyBoss.battles = 4;
    user.dailyBoss.regenAt = now - 5 * 60 * 1000;
    assert.equal(dailyBoss.msUntilNextRegen(user, now), 7 * 60 * 1000);
    // Полный пул — ожидание 0.
    user.dailyBoss.battles = 5;
    assert.equal(dailyBoss.msUntilNextRegen(user, now), 0);
  });

  it('трата с полного пула запускает отсчёт регенa заново', () => {
    const now = Date.now();
    const user = { dailyBoss: { date: dailyBoss.utcDateKey(now), bossId: 'x', battles: 5, regenAt: now - 3600e3 } };
    dailyBoss.spendDailyBossBattle(user, now);
    assert.equal(user.dailyBoss.battles, 4);
    assert.equal(user.dailyBoss.regenAt, now, 'якорь сброшен на момент траты');
    assert.equal(dailyBoss.msUntilNextRegen(user, now), dailyBoss.DAILY_BOSS_REGEN_MS);
  });

  it('новый UTC-день: пул сброшен до 5, босс сменился', () => {
    const now = Date.now();
    const user = { dailyBoss: { date: '2020-01-01', bossId: 'boss_gravemaw_colossus', battles: 0, regenAt: 0 } };
    const st = dailyBoss.ensureDailyBossState(user, now);
    assert.equal(st.battles, 5);
    assert.equal(st.date, dailyBoss.utcDateKey(now));
    assert.equal(st.bossId, dailyBoss.dailyBossTemplateId(now));
  });

  it('пустой пул: spend → false', () => {
    const now = Date.now();
    const user = { dailyBoss: { date: dailyBoss.utcDateKey(now), bossId: 'x', battles: 0, regenAt: now } };
    assert.equal(dailyBoss.spendDailyBossBattle(user, now), false);
  });
});

describe('daily-boss — масштаб босса от мощи отряда ×1.2', () => {
  const mkHero = () => ({
    name: 'h', stats: { str: 60, int: 20, sta: 45, agi: 25, acc: 25 }, maxHp: 800, level: 10, role: 'warrior', skills: [],
  });

  it('колосс: статы = шаблон × (Σ статов отряда × 1.2 / Σ базы), HP = Σ HP × 1.2', () => {
    const team = [mkHero(), mkHero(), mkHero()];
    const [boss] = dailyBoss.buildDailyBossTeam('boss_gravemaw_colossus', team);
    // Σ статов отряда = 3 × 175 = 525; база колосса = 24+9+32+8+11 = 84.
    // statMult = 525 × 1.2 / 84 = 7.5.
    assert.equal(boss.stats.str, Math.round(24 * 7.5));
    assert.equal(boss.stats.sta, Math.round(32 * 7.5));
    assert.equal(boss.stats.acc, Math.round(11 * 7.5));
    assert.equal(boss.maxHp, Math.round(3 * 800 * 1.2));
    assert.equal(boss.level, 10, 'уровень = средний уровень отряда');
    assert.equal(boss.isBoss, true);
    assert.match(boss.image, /battle-stance\/boss_gravemaw_colossus\.webp/);
    assert.equal(boss.skills.length, 4, '4 скила из шаблона');
  });

  it('матриарх — контроль-босс: атакующие статы (str/int) занижены ×0.5', () => {
    const team = [mkHero(), mkHero(), mkHero()];
    const [boss] = dailyBoss.buildDailyBossTeam('boss_bloodroot_matriarch', team);
    // База матриарха = 11+30+18+14+20 = 93; statMult = 525 × 1.2 / 93.
    const statMult = (525 * 1.2) / 93;
    assert.equal(boss.stats.str, Math.round(11 * statMult * 0.5));
    assert.equal(boss.stats.int, Math.round(30 * statMult * 0.5));
    assert.equal(boss.stats.sta, Math.round(18 * statMult), 'защитные статы не занижаются');
  });

  it('босс усиливается вместе с отрядом игрока', () => {
    const weak = [mkHero()];
    const strong = [{ ...mkHero(), stats: { str: 600, int: 200, sta: 450, agi: 250, acc: 250 }, maxHp: 8000 }];
    const [b1] = dailyBoss.buildDailyBossTeam('boss_frosthorn_behemoth', weak);
    const [b2] = dailyBoss.buildDailyBossTeam('boss_frosthorn_behemoth', strong);
    assert.ok(b2.stats.str > b1.stats.str * 5);
    assert.ok(b2.maxHp > b1.maxHp * 5);
  });
});

describe('daily-boss — детерминированный дроп', () => {
  it('один seed — один результат; шансы близки к 10%/25%', () => {
    const a = dailyBoss.rollDailyBossDrops('seed_1');
    const b = dailyBoss.rollDailyBossDrops('seed_1');
    assert.deepEqual(a, b, 'детерминизм по seed');
    let cards = 0;
    let chests = 0;
    const N = 20000;
    for (let i = 0; i < N; i += 1) {
      const r = dailyBoss.rollDailyBossDrops(`seed_${i}`);
      if (r.summonCard) cards += 1;
      if (r.chest) chests += 1;
    }
    assert.ok(Math.abs(cards / N - 0.10) < 0.02, `карта ~10% (было ${cards / N})`);
    assert.ok(Math.abs(chests / N - 0.25) < 0.03, `сундук ~25% (было ${chests / N})`);
  });
});

// ── Роуты: атака, награды, пустой пул, replay ──

function mkUser() {
  return {
    id: 'u1',
    firstName: 'Tester',
    resources: { gold: 0, crystals: 0, summonCards: 0 },
    heroDust: 0,
    pveTier: 10,
    buildings: { kazarma: { level: 1 } },
    heroes: ['h1', 'h2', 'h3'].map((uid) => ({ uid, name: uid })),
    battleTeam: ['h1', 'h2', 'h3'],
    wins: 0,
    losses: 0,
  };
}

function mkApp(user, opts = {}) {
  const users = { [user.id]: user };
  const publicState = (u) => ({ id: u.id, resources: u.resources, heroDust: u.heroDust });
  const withConflictRetry = async (id, fn) => fn(users[id]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.securityContext = { requestId: req.headers['x-request-id'] || null };
    next();
  });
  registerDailyBossRoutes(app, {
    users,
    ac: {
      runAntiAbuseChecks: () => {},
      applyResourceChange: (u, deltas, ctx) => applyResourceChange(u, deltas, ctx || {}),
    },
    publicState,
    saveDataToDisk: async () => ({ ok: true }),
    respondPersistError: (res, e) => res.status(500).json({ error: String(e?.message || e) }),
    withIdempotentResult: createRequestReplay({ withConflictRetry, publicState }),
    requireServerBattleTeam: (u) => (
      (u.battleTeam || []).length
        ? { ok: true, heroUids: [...u.battleTeam] }
        : { ok: false, status: 400, error: 'no team', code: 'TEAM_EMPTY' }
    ),
    buildPlayerBattleTeam: (u) => ({
      ok: true,
      team: u.battleTeam.map((uid) => ({
        name: uid,
        stats: { str: 60, int: 20, sta: 45, agi: 25, acc: 25 },
        maxHp: 800,
        role: 'warrior',
        level: 10,
        skills: [],
      })),
      heroUids: [...u.battleTeam],
    }),
    simulateBattle: opts.simulateBattle || simulateBattle,
    applyBattleDmg: () => {},
    applyPassiveIncome: () => {},
    capRewardCrystals,
    backpackAddItem: opts.backpackAddItem || (() => ({ ok: true })),
    CHEST_TYPES: { iron: { id: 'iron', name: 'Железный сундук' } },
    findUser: async (id) => users[id] || null,
  });
  return app;
}

async function call(app, method, path, body, requestId) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(requestId ? { 'x-request-id': requestId } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

const attack = (app, requestId) => call(app, 'POST', '/api/daily-boss/attack', { userId: 'u1' }, requestId);

// Мок боя с управляемым исходом (как в alliance-war.test.js).
const mockSim = (winner) => () => ({
  winner,
  powerA: 6000,
  powerB: 7000,
  log: [{ targetSide: 'B', damage: 1000 }, { targetSide: 'A', damage: 800 }],
});

describe('daily-boss — роут attack', () => {
  it('победа: полный result + battleMeta, золото по тиру данжа, пыль, алмазы', async () => {
    const user = mkUser();
    const app = mkApp(user, { simulateBattle: mockSim('A') });
    const { status, body } = await attack(app, 'db-1');
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.won, true);
    assert.ok(body.result.winner, 'полный battleResult для BattleScene');
    assert.ok(body.battleLogHash);
    assert.equal(body.battleMeta.mode, 'daily_boss');
    assert.ok(body.battleMeta.backgroundTheme);
    assert.equal(body.battleMeta.enemies.length, 1);
    assert.equal(body.battleMeta.enemies[0].isBoss, true);
    assert.match(body.battleMeta.enemies[0].image, /battle-stance\//);
    // Золото по тиру данжа игрока (pveTier 10 → лестница minFloor 1).
    assert.equal(body.reward.gold, dungeonGoldForFloor(10));
    assert.equal(body.reward.heroDust, 3, 'пыль ×3 за бой');
    assert.equal(body.reward.crystals, 3, 'алмазы ×3 за победу');
    assert.equal(user.heroDust, 3);
    assert.equal(user.resources.crystals, 3);
    assert.equal(user.wins, 1);
    assert.equal(body.pool.battles, 4, 'попытка потрачена');
    assert.equal(body.pool.max, 5);
    assert.equal(body.boss.bossId, dailyBoss.dailyBossTemplateId());
  });

  it('поражение: золото и пыль всё равно платятся, алмазов нет, попытка сгорела', async () => {
    const user = mkUser();
    const app = mkApp(user, { simulateBattle: mockSim('B') });
    const { status, body } = await attack(app, 'db-2');
    assert.equal(status, 200);
    assert.equal(body.won, false);
    assert.equal(body.reward.gold, dungeonGoldForFloor(10), 'золото за бой при любом исходе');
    assert.equal(body.reward.heroDust, 3);
    assert.equal(body.reward.crystals, undefined, 'алмазы только за победу');
    assert.equal(user.resources.crystals, 0);
    assert.equal(user.losses, 1);
    assert.equal(body.pool.battles, 4);
  });

  it('шансовый дроп за победу: карта призыва и железный сундук по seed', async () => {
    // Подбираем requestId, чей seed даёт оба дропа (детерминированно).
    const date = dailyBoss.utcDateKey();
    let requestId = null;
    for (let i = 0; i < 5000; i += 1) {
      const candidate = `db-drop-${i}`;
      const rolls = dailyBoss.rollDailyBossDrops(`daily_boss_${date}_u1_${candidate}`);
      if (rolls.summonCard && rolls.chest) { requestId = candidate; break; }
    }
    assert.ok(requestId, 'seed с двойным дропом найден');
    const user = mkUser();
    const app = mkApp(user, { simulateBattle: mockSim('A') });
    const { status, body } = await attack(app, requestId);
    assert.equal(status, 200);
    assert.equal(body.summonCardDrop, true);
    assert.equal(user.resources.summonCards, 1, '+1 карта призыва');
    // name/nameKey: русский фолбэк + ключ i18n (1.8.2).
    assert.deepEqual(body.chestDrop, { id: 'iron', name: 'Железный сундук', nameKey: 'chest.name.iron' });
  });

  it('пустой пул → 429 DAILY_BOSS_EMPTY с msUntilNext, наград нет', async () => {
    const user = mkUser();
    const now = Date.now();
    user.dailyBoss = { date: dailyBoss.utcDateKey(now), bossId: dailyBoss.dailyBossTemplateId(now), battles: 0, regenAt: now };
    const app = mkApp(user, { simulateBattle: mockSim('A') });
    const { status, body } = await attack(app, 'db-3');
    assert.equal(status, 429);
    assert.equal(body.code, 'DAILY_BOSS_EMPTY');
    assert.ok(body.msUntilNext > 0 && body.msUntilNext <= dailyBoss.DAILY_BOSS_REGEN_MS);
    assert.equal(user.resources.gold, 0, 'награда не выдана');
  });

  it('replay: повтор requestId возвращает тот же ответ без двойной выдачи', async () => {
    const user = mkUser();
    const app = mkApp(user, { simulateBattle: mockSim('A') });
    const first = await attack(app, 'db-replay');
    assert.equal(first.status, 200);
    const second = await attack(app, 'db-replay');
    assert.equal(second.status, 200);
    assert.equal(second.body.reward.gold, first.body.reward.gold);
    assert.equal(user.heroDust, 3, 'пыль начислена один раз');
    assert.equal(user.resources.crystals, 3, 'алмазы начислены один раз');
    assert.equal(user.dailyBoss.battles, 4, 'попытка потрачена один раз');
  });

  it('бой идёт через честный движок с детерминированным seed', async () => {
    const user = mkUser();
    const app = mkApp(user); // настоящий simulateBattle
    const { status, body } = await attack(app, 'db-real');
    assert.equal(status, 200, JSON.stringify(body));
    assert.ok(body.result.log.length > 0, 'реальный лог боя');
    assert.ok(typeof body.won === 'boolean');
    assert.ok(body.result.teamBResult?.[0]?.isBoss, 'босс — сторона B боя');
  });

  it('GET state: босс дня + пул игрока', async () => {
    const user = mkUser();
    const app = mkApp(user);
    const { status, body } = await call(app, 'GET', `/api/daily-boss/state/${user.id}`);
    assert.equal(status, 200);
    assert.equal(body.boss.bossId, dailyBoss.dailyBossTemplateId());
    assert.ok(body.boss.name);
    assert.equal(body.pool.battles, 5);
    assert.equal(body.pool.max, 5);
  });
});
