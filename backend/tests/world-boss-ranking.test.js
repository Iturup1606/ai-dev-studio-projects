// Рейтинг мирового босса показывает ВСЕХ и держится сутки (1.9.54).
//
// Жалобы игроков: «в рейтинге не всех отображает» и «рейтинг обновляется
// каждый приход босса, а должен раз в сутки».
//
// Нашлось три вещи, и первые две действительно теряли людей из списка.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const wb = require('../world-boss');
const { mergeWorldBoss } = require('../storage');

const dayState = (over = {}) => ({
  date: '2026-08-04', bossId: 'b1', maxHp: 1000, hp: 500,
  damage: {}, best: {}, attacks: {}, claimed: {}, closed: false,
  ranking: null, rankClaimed: {}, championId: null, updatedAt: 1,
  ...over,
});

describe('рейтинг мирового босса: видно всех', () => {
  it('игрок ниже видимого предела ВСЁ РАВНО видит свою строку', () => {
    // Раньше список просто обрезался, и человек за пределами топа не видел ни
    // себя, ни своего места — со стороны это «рейтинг показывает не всех».
    const damage = {};
    const N = wb.WORLD_BOSS_RANK_VISIBLE + 12;
    for (let i = 0; i < N; i += 1) damage[`u${i}`] = (N - i) * 100;
    const me = `u${N - 1}`; // самый последний по урону
    const world = { current: dayState({ damage }) };

    const pub = wb.publicWorldBoss(world, me, Date.now(), { nameOf: (id) => id });
    const mine = pub.ranking.top.find((r) => r.isMe);
    assert.ok(mine, 'своя строка обязана быть в выдаче');
    assert.equal(mine.rank, N, 'и с настоящим местом, а не подставным');
    assert.equal(pub.ranking.total, N, 'общее число участников тоже отдаём');
  });

  it('игрок из верхних строк не дублируется', () => {
    const damage = { me: 900, other: 100 };
    const pub = wb.publicWorldBoss({ current: dayState({ damage }) }, 'me', Date.now(), { nameOf: (id) => id });
    assert.equal(pub.ranking.top.filter((r) => r.isMe).length, 1);
  });

  it('нулевой урон не попадает в живой список — как и в итоговый', () => {
    // Иначе игрок виднелся днём и пропадал после закрытия, сдвигая места всем.
    const pub = wb.publicWorldBoss(
      { current: dayState({ damage: { a: 500, b: 0 } }) }, 'a', Date.now(), { nameOf: (id) => id },
    );
    assert.deepEqual(pub.ranking.top.map((r) => r.name), ['a']);
  });
});

describe('рейтинг не теряет тех, чей урон доехал позже', () => {
  it('после закрытия список пересобирается из общей карты урона', () => {
    // Serverless: два инстанса писали параллельно. Один закрыл сутки со своим
    // снимком, второй принёс урон третьего игрока. Раньше побеждал снимок, и
    // третий в рейтинге не появлялся, хотя его урон лежал в damage.
    const closedSnapshot = dayState({
      closed: true,
      damage: { a: 900, b: 500 },
      ranking: [
        { userId: 'a', damage: 900, rank: 1 },
        { userId: 'b', damage: 500, rank: 2 },
      ],
    });
    const late = dayState({ closed: true, damage: { a: 900, b: 500, c: 700 }, ranking: null });

    // База слияния — ОБЩИЙ ПРЕДОК обеих версий. Урон сливается по дельте от
    // неё, поэтому подставлять сюда пустую карту нельзя: счётчики удвоятся.
    const base = { current: dayState({ damage: { a: 900, b: 500 } }) };
    const merged = mergeWorldBoss({ current: late }, { current: closedSnapshot }, base);
    const ids = merged.current.ranking.map((r) => r.userId);
    assert.ok(ids.includes('c'), 'опоздавший игрок обязан быть в рейтинге');
    assert.deepEqual(ids, ['a', 'c', 'b'], 'и на своём месте по урону');
  });

  it('пока сутки не закрыты, чужой снимок не затирается', () => {
    const l = dayState({ damage: { a: 100 } });
    const r = dayState({ damage: { a: 100, b: 50 } });
    const merged = mergeWorldBoss({ current: l }, { current: r }, { current: dayState() });
    assert.equal(merged.current.closed, false);
    assert.equal(merged.current.ranking, null, 'до закрытия итогового списка нет');
  });
});

describe('рейтинг живёт СУТКИ, а не одно появление босса', () => {
  it('одно окно на сутки, 3 атаки в день (2.0.22)', () => {
    assert.equal(wb.WINDOW_HOURS_UTC.length, 1);
    assert.equal(wb.ATTACKS_PER_WINDOW, 3);
    assert.equal(wb.PURCHASABLE_ATTACKS, 2);
  });

  it('состояние пересоздаётся только при смене UTC-даты', () => {
    const world = {};
    const day1 = Date.UTC(2026, 7, 4, 7, 0);   // первое окно
    wb.ensureWorldBossState(world, day1);
    world.current.damage.hero = 500;

    // Позже в ТЕХ ЖЕ сутках, третье окно — урон обязан сохраниться.
    wb.ensureWorldBossState(world, Date.UTC(2026, 7, 4, 19, 0));
    assert.equal(world.current.damage.hero, 500, 'внутри суток рейтинг не сбрасывается');

    // Следующие сутки — новый босс, старое уходит в previous.
    wb.ensureWorldBossState(world, Date.UTC(2026, 7, 5, 7, 0));
    assert.equal(world.current.damage.hero, undefined, 'новые сутки — чистый лист');
    assert.equal(world.previous.damage.hero, 500, 'вчерашнее сохранено для наград');
  });
});
