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

  it('коэффициент держит кратный запас над суточной способностью', () => {
    // Числом коэффициент не пиним: он менялся уже дважды (кап DoT, затем
    // ослабление удара босса в 1.9.81). Пин ломался при каждой правке баланса
    // и ничего не защищал — держим СВОЙСТВО: потолок недостижим.
    assert.ok(wb.HP_PER_PARTICIPANT > 962_036 * 2,
      `${wb.HP_PER_PARTICIPANT} — запас над способностью участника должен быть кратным`);
  });

  it('вчера били 21 — потолок кратно выше способности этих 21', () => {
    const hp = wb.plannedMaxHp(day(21));
    assert.equal(hp, 21 * wb.HP_PER_PARTICIPANT);
    assert.ok(hp > 962_036 * 21 * 1.7, `${hp} — запас кратно выше суточной способности`);
  });

  it('данных за вчера нет — считаем день типичным (20 участников)', () => {
    assert.equal(wb.plannedMaxHp(null), wb.DEFAULT_PARTICIPANTS * wb.HP_PER_PARTICIPANT);
    assert.equal(wb.plannedMaxHp({ damage: {}, ranking: [] }), wb.DEFAULT_PARTICIPANTS * wb.HP_PER_PARTICIPANT);
  });

  it('QA-аккаунты в число участников не входят', () => {
    // Явка заведомо выше предохранителя HP_MIN — иначе оба варианта упрутся
    // в него и тест перестанет проверять именно фильтр QA.
    const n = Math.ceil(wb.HP_MIN / wb.HP_PER_PARTICIPANT) + 2;
    const d = day(n);
    d.ranking.push({ userId: 'guest_qa_probe', damage: 5, rank: n + 1 });
    d.damage.guest_qa_probe = 5;
    const isQa = (id) => id === 'guest_qa_probe';
    assert.equal(wb.plannedMaxHp(d, isQa), n * wb.HP_PER_PARTICIPANT);
  });

  it('масштабируется линейно и держит запас над способностью игроков', () => {
    // Держим СВОЙСТВО модели, а не конкретный множитель: наклон один на любой
    // явке, а запас над суточной способностью кратный. Пин на «×1,77» ломался
    // при каждой правке баланса и ничего при этом не защищал (1.9.81: потолок
    // подняли, потому что событие упиралось в ноль).
    const floorFree = Math.ceil(wb.HP_MIN / wb.HP_PER_PARTICIPANT) + 1;
    const ratios = [];
    // Верхний край берём заведомо ниже HP_MAX, иначе тест меряет не наклон, а
    // срабатывание предохранителя.
    const ceilFree = Math.floor(wb.HP_MAX / wb.HP_PER_PARTICIPANT) - 1;
    for (const n of [floorFree, 21, 40, Math.min(100, ceilFree)]) {
      const hp = wb.plannedMaxHp(day(n));
      assert.equal(hp, n * wb.HP_PER_PARTICIPANT, `${n} уч.: наклон линейный`);
      ratios.push(hp / (962_036 * n)); // прогноз способности (замер 04.08)
    }
    for (const r of ratios) {
      assert.ok(r > 2, `запас над способностью ×${r.toFixed(2)} — потолок обязан быть недостижим`);
    }
    // Наклон один и тот же на любой явке.
    assert.ok(Math.max(...ratios) - Math.min(...ratios) < 0.001, 'наклон не должен плыть');
  });

  it('абсолютные предохранители: не ниже HP_MIN и не выше 500M', () => {
    assert.equal(wb.plannedMaxHp(day(1)), Math.max(wb.HP_MIN, wb.HP_PER_PARTICIPANT));
    assert.equal(wb.plannedMaxHp(day(100_000)), wb.HP_MAX);
  });

  it('нижняя граница «чтобы добивали» и потолок по вчерашнему урону убраны', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'world-boss.js'), 'utf8');
    assert.doesNotMatch(src, /HP_CAP_RATIO/, 'потолок по вчерашнему урону снят');
    assert.ok(wb.HP_MIN >= 30_000_000, 'нижний предохранитель не опускаем');
  });
});

// 1.9.82: босс обязан быть ОДИН И ТОТ ЖЕ для всех. Разница в уроне идёт от
// того, что игрок прокачал, а не от того, каким ему собрали противника.
describe('босс не подстраивается под игрока', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'world-boss.js'), 'utf8');
  const fn = src.slice(src.indexOf('function buildWorldBossTeam'));
  const body = fn.slice(0, fn.indexOf('\n  }\n', 10));

  it('сборщик боевой копии вообще не получает отряд игрока', () => {
    assert.match(src, /function buildWorldBossTeam\(state\)/,
      'второго аргумента (playerTeam) быть не должно');
    assert.doesNotMatch(body, /playerTeam/, 'отряд игрока внутрь не заходит');
  });

  it('уровень босса фиксированный, а не средний по отряду', () => {
    assert.match(body, /level: BOSS_LEVEL/);
    assert.match(src, /const BOSS_LEVEL = \d+;/);
  });

  it('статы босса — константы, без множителей от игрока', () => {
    const stats = body.slice(body.indexOf('stats: {'), body.indexOf('maxHp:'));
    assert.match(stats, /BOSS_STAT_BASE/);
    assert.doesNotMatch(stats, /playerTeam|user\.|hero/i,
      'ни один стат не считается от игрока');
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
    // CAS-откат пишет в ЖИВОЕ состояние (live), а не в захваченную до Lua-вызова
    // копию: при подмене ref.current урон и счётчики уходили в осиротевший объект
    // (откат урона на проде, 29.08).
    assert.match(src, /addDotTickCounters\(live, \{\s*capped: result\.dotTicksCapped/, 'CAS-откат тоже копит счётчики');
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
