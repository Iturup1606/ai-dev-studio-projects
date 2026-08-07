// Запас HP босса не должен НИЧЕГО отнимать у игрока.
//
// Разбор 02.08 (жалоба тестера «у босса нет HP, там счётчик дамага»):
//  • HP в данных есть с 1.9.2 и реально уменьшается (прод: 31,7M из 49M);
//  • награды события — личные пороги (от СВОЕЙ нормы) и место в рейтинге;
//    за убийство босса не даётся ничего;
//  • при упоре в ноль атаки отбивались 409 «уже повержен»: опоздавшие теряли
//    три попытки, место в рейтинге и прогресс к порогам;
//  • последний удар обрезался: нанёс 2M по боссу с остатком 300K — записали
//    300K. Обрезка стояла в ДВУХ местах, включая Lua-скрипт в Redis, то есть на
//    боевом пути прода.
//
// Здесь закреплено: полный урон идёт в личный счёт, ноль HP не блокирует бои,
// потолок считается по вчерашним участникам с запасом 175%.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const wb = require('../world-boss');

const state = (over = {}) => ({
  date: '2026-08-02', bossId: 'x', maxHp: 1_000_000, hp: 1_000_000,
  damage: {}, best: {}, attacks: {}, claimed: {}, rankClaimed: {},
  closed: false, ranking: null, championId: null, updatedAt: 0, ...over,
});

describe('урон засчитывается полностью, даже если у босса не осталось HP', () => {
  it('обычный удар: и запас, и личный счёт уменьшаются одинаково', () => {
    const s = state();
    const dealt = wb.applyDamage(s, 'p1', 250_000);
    assert.equal(dealt, 250_000);
    assert.equal(s.hp, 750_000);
    assert.equal(s.damage.p1, 250_000);
    assert.equal(s.best.p1, 250_000);
  });

  it('удар БОЛЬШЕ остатка: в личный счёт идёт полный урон, запас в нуле', () => {
    const s = state({ hp: 300_000 });
    const dealt = wb.applyDamage(s, 'p1', 2_000_000);
    assert.equal(dealt, 2_000_000, 'игроку записан весь урон, а не остаток босса');
    assert.equal(s.damage.p1, 2_000_000);
    assert.equal(s.best.p1, 2_000_000, 'лучший удар тоже полный');
    assert.equal(s.hp, 0, 'запас босса не уходит в минус');
  });

  it('удар по УЖЕ поверженному боссу: счёт растёт дальше', () => {
    const s = state({ hp: 0, damage: { p1: 5_000_000 } });
    const dealt = wb.applyDamage(s, 'p1', 900_000);
    assert.equal(dealt, 900_000);
    assert.equal(s.damage.p1, 5_900_000, 'вечерние игроки не теряют вклад');
    assert.equal(s.hp, 0);
  });

  it('общий урон сервера = сумма личных, а не (maxHp − hp)', () => {
    const s = state({ hp: 0, maxHp: 1_000_000, damage: { p1: 900_000, p2: 800_000 } });
    // Прежняя формула дала бы ровно maxHp = 1 000 000 и «замерла» бы на нём.
    assert.equal(wb.totalDealtOf(s), 1_700_000);
    const pub = wb.publicWorldBoss({ current: s }, 'p1', Date.now(), { teamPower: 1000 });
    assert.equal(pub.totalDamage, 1_700_000);
    assert.ok(pub.progressPct > 100, `прогресс ${pub.progressPct}% — сервер перевыполнил потолок`);
  });

  it('поле defeated отдаётся для баннера, но событие не закрывает', () => {
    const alive = wb.publicWorldBoss({ current: state({ hp: 10 }) }, 'p1', Date.now(), { teamPower: 1 });
    const dead = wb.publicWorldBoss({ current: state({ hp: 0 }) }, 'p1', Date.now(), { teamPower: 1 });
    assert.equal(alive.defeated, false);
    assert.equal(dead.defeated, true);
  });

  it('мусор на входе не ломает счёт', () => {
    const s = state();
    assert.equal(wb.applyDamage(s, 'p1', -100), 0);
    assert.equal(wb.applyDamage(s, 'p1', null), 0);
    assert.equal(wb.applyDamage(s, 'p1', 'нет'), 0);
    assert.equal(s.hp, 1_000_000);
  });
});

describe('контракт: обрезка убрана в ОБОИХ местах', () => {
  it('Lua-скрипт в Redis клампит только запас босса', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'storage.js'), 'utf8');
    const whole = src.slice(src.indexOf('const WORLD_BOSS_ATTACK_LUA'), src.indexOf('/**', src.indexOf('const WORLD_BOSS_ATTACK_LUA')));
    // Только исполняемые строки: в комментариях старая обрезка процитирована
    // намеренно, чтобы было видно, что и почему изменилось.
    const lua = whole.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    assert.doesNotMatch(lua, /if dealt > hp then dealt = hp end/, 'старая обрезка личного урона');
    assert.match(lua, /local applied = dealt/);
    assert.match(lua, /if applied > hp then applied = hp end/);
    assert.match(lua, /cur\.hp = hp - applied/);
    assert.match(lua, /cur\.damage\[userId\] = \(tonumber\(cur\.damage\[userId\]\) or 0\) \+ dealt/,
      'в личный счёт идёт ПОЛНЫЙ урон');
  });

  it('роут больше не отбивает атаку по поверженному боссу', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'world-boss.js'), 'utf8');
    // Ищем ОТВЕТ с этим кодом и сам гейт, а не упоминание в комментарии
    // (там объяснено, что и почему снято).
    assert.doesNotMatch(src, /code:\s*'WORLD_BOSS_DEAD'/, 'отказ «уже повержен» снят');
    assert.doesNotMatch(src, /if \(state\.hp <= 0\)/, 'нулевой запас больше не гейт');
  });
});

describe('потолок суток: 175% способности, по вчерашним участникам', () => {
  const day = (participants, extra = {}) => ({
    date: '2026-08-01', maxHp: 49_000_000, hp: 10_000_000,
    damage: Object.fromEntries(Array.from({ length: participants }, (_, i) => [`p${i}`, 1000])),
    ranking: Array.from({ length: participants }, (_, i) => ({ userId: `p${i}`, damage: 1000, rank: i + 1 })),
    ...extra,
  });

  it('коэффициент = прогноз постфикс 962 036 × 1,75, округлённый вверх', () => {
    // Кап DoT (fix/boss-dot-cap): прежние 4 307 168 были сняты с burn-эксплоита.
    assert.equal(wb.HP_PER_PARTICIPANT, 1_700_000);
  });

  it('вчера били 21 — потолок 35,7M против способности 20,2M', () => {
    const hp = wb.plannedMaxHp(day(21));
    assert.equal(hp, 21 * 1_700_000);
    assert.ok(hp > 962_036 * 21 * 1.7, `${hp} — запас ~75% над суточной способностью`);
  });

  it('данных за вчера нет — считаем день типичным (20 участников)', () => {
    assert.equal(wb.plannedMaxHp(null), wb.DEFAULT_PARTICIPANTS * wb.HP_PER_PARTICIPANT);
    assert.equal(wb.plannedMaxHp({ damage: {}, ranking: [] }), wb.DEFAULT_PARTICIPANTS * wb.HP_PER_PARTICIPANT);
  });

  it('QA-аккаунты в число участников не входят', () => {
    // 6 участников — чтобы расчёт был выше предохранителя HP_MIN=10M.
    const d = day(6);
    d.ranking.push({ userId: 'guest_qa_probe', damage: 5, rank: 7 });
    d.damage.guest_qa_probe = 5;
    const isQa = (id) => id === 'guest_qa_probe';
    assert.equal(wb.plannedMaxHp(d, isQa), 6 * wb.HP_PER_PARTICIPANT);
  });

  it('масштабируется линейно — наклон совпадает со способностью игроков', () => {
    // n < 7 сюда не входят: там работает нижний предохранитель 10M, и запас
    // получается больше расчётного (это проверяется отдельным тестом ниже).
    for (const n of [7, 21, 40, 100]) {
      const hp = wb.plannedMaxHp(day(n));
      const capacity = 962_036 * n; // прогноз постфикс-способности (замер 04.08)
      const ratio = hp / capacity;
      assert.ok(ratio > 1.7 && ratio < 1.85, `${n} уч.: запас ×${ratio.toFixed(2)}, ожидали ~×1,77`);
    }
  });

  it('абсолютные предохранители: не ниже 10M и не выше 500M', () => {
    assert.equal(wb.plannedMaxHp(day(1)), Math.max(wb.HP_MIN, 1_700_000));
    assert.equal(wb.plannedMaxHp(day(1000)), wb.HP_MAX);
  });

  it('нижняя граница «чтобы добивали» и потолок по вчерашнему урону убраны', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'world-boss.js'), 'utf8');
    assert.doesNotMatch(src, /HP_CAP_RATIO/, 'потолок по вчерашнему урону снят');
    assert.equal(wb.HP_MIN, 10_000_000);
  });
});

describe('потолок текущих суток поднимается, если он ниже расчётного', () => {
  it('сегодняшние 20M поднимаются до расчётных, урон сохраняется', () => {
    const now = Date.parse('2026-08-02T08:00:00Z');
    const world = {
      current: {
        date: '2026-08-02', bossId: 'x', maxHp: 20_000_000, hp: 2_771_329,
        damage: { p1: 17_228_671 }, best: {}, attacks: {}, claimed: {}, rankClaimed: {},
        closed: false, ranking: null,
      },
      previous: {
        date: '2026-08-01',
        damage: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`p${i}`, 1000])),
        ranking: Array.from({ length: 21 }, (_, i) => ({ userId: `p${i}`, damage: 1000, rank: i + 1 })),
      },
    };
    const before = { maxHp: world.current.maxHp, hp: world.current.hp, dealt: world.current.damage.p1 };
    wb.ensureWorldBossState(world, now, {});

    const planned = 21 * wb.HP_PER_PARTICIPANT;
    assert.equal(world.current.maxHp, planned, 'потолок поднят до расчётного');
    assert.equal(world.current.hp, before.hp + (planned - before.maxHp), 'разница добавлена к остатку');
    assert.equal(world.current.damage.p1, before.dealt, 'нанесённый урон не тронут');
    assert.ok(world.current.hpRaisedAt, 'момент поднятия зафиксирован');
  });

  it('потолок НЕ опускается: уже открытый запас у игроков не отнимаем', () => {
    const now = Date.parse('2026-08-02T08:00:00Z');
    const world = {
      current: {
        date: '2026-08-02', maxHp: 200_000_000, hp: 200_000_000,
        damage: {}, best: {}, attacks: {}, claimed: {}, rankClaimed: {}, closed: false,
      },
      previous: { date: '2026-08-01', damage: { a: 1 }, ranking: [{ userId: 'a', damage: 1, rank: 1 }] },
    };
    wb.ensureWorldBossState(world, now, {});
    assert.equal(world.current.maxHp, 200_000_000);
  });
});

describe('наблюдаемость капа DoT: агрегат суток', () => {
  // «Кап применился N раз» — одним GET статуса босса, без симуляций.
  it('addDotTickCounters накапливает и инициализирует поля', () => {
    const s = state();
    wb.addDotTickCounters(s, { capped: 7, total: 9 });
    wb.addDotTickCounters(s, { capped: 5, total: 11 });
    assert.equal(s.dotTicksCapped, 12);
    assert.equal(s.dotTicksTotal, 20);
    // Мусор и старое состояние без полей не ломают счёт.
    const legacy = state();
    delete legacy.dotTicksCapped;
    delete legacy.dotTicksTotal;
    wb.addDotTickCounters(legacy, { capped: 'нет', total: undefined });
    wb.addDotTickCounters(legacy, { capped: 3, total: 4 });
    assert.equal(legacy.dotTicksCapped, 3);
    assert.equal(legacy.dotTicksTotal, 4);
  });

  it('publicWorldBoss отдаёт счётчики, у старого состояния — нули', () => {
    const withCounters = wb.publicWorldBoss(
      { current: state({ dotTicksCapped: 42, dotTicksTotal: 60 }) }, 'p1', Date.now(), { teamPower: 1000 });
    assert.equal(withCounters.dotTicksCapped, 42);
    assert.equal(withCounters.dotTicksTotal, 60);
    const legacy = state();
    delete legacy.dotTicksCapped;
    delete legacy.dotTicksTotal;
    const without = wb.publicWorldBoss({ current: legacy }, 'p1', Date.now(), { teamPower: 1000 });
    assert.equal(without.dotTicksCapped, 0);
    assert.equal(without.dotTicksTotal, 0);
  });

  it('Lua-скрипт атомарно копит оба счётчика', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'storage.js'), 'utf8');
    const whole = src.slice(src.indexOf('const WORLD_BOSS_ATTACK_LUA'), src.indexOf('/**', src.indexOf('const WORLD_BOSS_ATTACK_LUA')));
    const lua = whole.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    assert.match(lua, /cur\.dotTicksCapped = \(tonumber\(cur\.dotTicksCapped\) or 0\) \+ dotCapped/);
    assert.match(lua, /cur\.dotTicksTotal = \(tonumber\(cur\.dotTicksTotal\) or 0\) \+ dotTotal/);
  });

  it('роут передаёт счётчики боя и в Lua-путь, и в CAS-откат', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'world-boss.js'), 'utf8');
    assert.match(src, /applyAttack\(\{[\s\S]{0,400}dotTicksCapped: result\.dotTicksCapped/, 'Lua-путь получает счётчики боя');
    assert.match(src, /addDotTickCounters\(state, \{\s*capped: result\.dotTicksCapped/, 'CAS-откат тоже копит счётчики');
  });

  it('mergeWorldBoss: локальная незаписанная порция счётчиков не теряется', () => {
    const { mergeWorldBoss } = require('../storage');
    const day = (capped, total) => ({
      date: '2026-08-02', bossId: 'x', maxHp: 1_000_000, hp: 1_000_000,
      damage: {}, best: {}, attacks: {}, claimed: {}, rankClaimed: {},
      closed: false, ranking: null, dotTicksCapped: capped, dotTicksTotal: total,
    });
    const synced = { current: day(10, 100), previous: null, championId: null };
    // Другой инстанс дописал +2/+20, наш — +5/+50 поверх той же базы.
    const remote = { current: day(12, 120), previous: null, championId: null };
    const local = { current: day(15, 150), previous: null, championId: null };
    const merged = mergeWorldBoss(local, remote, synced);
    assert.equal(merged.current.dotTicksCapped, 17, '12 + (15 − 10)');
    assert.equal(merged.current.dotTicksTotal, 170, '120 + (150 − 100)');
  });
});
