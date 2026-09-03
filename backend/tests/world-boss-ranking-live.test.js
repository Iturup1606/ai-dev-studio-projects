// Аудит рейтинга мирового босса (03.09, жалобы «рейтинг меняется»):
//  1. rankOf обязан совпадать со строкой списка (единое место при ничьей);
//  2. порядок при равном уроне детерминирован (тай-брейк по userId) —
//     иначе равные строки тасовались между инстансами/устройствами;
//  3. publicWorldBoss отдаёт блок previous с итогом прошлых суток —
//     игрок сверяет письмо с экраном;
//  4. participants считает с тем же фильтром >0, что и строки рейтинга.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const wb = require('../world-boss');

const dayState = (damage, over = {}) => ({
  date: '2026-09-02', bossId: 'varkhan_world_devourer', maxHp: 10_000_000, hp: 5_000_000,
  damage: { ...damage }, best: {}, attacks: {}, claimed: {}, rankClaimed: {},
  closed: false, ranking: null, ...over,
});

describe('rankOf совпадает со списком рейтинга', () => {
  it('при ничьей место в personal.rank и в списке ОДИНАКОВОЕ', () => {
    // Раньше rankOf считал «сколько строго больше + 1» — обоим с равным
    // уроном давал одно место, а список — разные последовательные.
    const state = dayState({ u_a: 1000, u_b: 1000, u_c: 500 });
    const preview = wb.rankingPreview(state);
    const rankA = wb.rankOf(state, 'u_a');
    const rowA = preview.find((r) => r.userId === 'u_a');
    assert.equal(rankA, rowA.rank, 'личное место = место в списке');
    assert.equal(new Set(preview.map((r) => r.rank)).size, preview.length, 'места в списке уникальны');
  });

  it('без урона места нет (null), в списке строки нет', () => {
    const state = dayState({ u_a: 100 });
    assert.equal(wb.rankOf(state, 'u_zero'), null);
    assert.equal(wb.rankingPreview(state).length, 1);
  });
});

describe('детерминированный тай-брейк при равном уроне', () => {
  it('порядок не зависит от порядка вставки ключей', () => {
    const s1 = dayState({ u_b: 1000, u_a: 1000, u_c: 1000 });
    const s2 = dayState({ u_c: 1000, u_a: 1000, u_b: 1000 });
    const r1 = wb.rankingPreview(s1).map((r) => r.userId);
    const r2 = wb.rankingPreview(s2).map((r) => r.userId);
    assert.deepEqual(r1, r2, 'одинаковый порядок на любых исходных данных');
    assert.deepEqual(r1, ['u_a', 'u_b', 'u_c'], 'при ничьей — по userId');
  });

  it('closeRanking использует тот же тай-брейк', () => {
    const state = dayState({ u_b: 1000, u_a: 1000 });
    wb.closeRanking(state, Date.now());
    assert.deepEqual(state.ranking.map((r) => r.userId), ['u_a', 'u_b']);
    assert.equal(state.closed, true);
  });
});

describe('блок previous — итоги прошлых суток', () => {
  it('отдаёт дату, своё финальное место, урон и топ прошлых суток', () => {
    const world = {
      current: dayState({ me: 100 }),
      previous: dayState(
        { me: 8000, top_dog: 9000, other: 7000 },
        { closed: true, ranking: [
          { userId: 'top_dog', damage: 9000, rank: 1 },
          { userId: 'me', damage: 8000, rank: 2 },
          { userId: 'other', damage: 7000, rank: 3 },
        ] },
      ),
      championId: 'top_dog',
    };
    const pub = wb.publicWorldBoss(world, 'me', Date.now(), { teamPower: 1000 });
    assert.ok(pub.previous, 'блок итогов присутствует');
    assert.equal(pub.previous.date, '2026-09-02');
    assert.equal(pub.previous.myRank, 2, 'своё финальное место за вчера');
    assert.equal(pub.previous.myDamage, 8000);
    assert.equal(pub.previous.participants, 3);
    assert.equal(pub.previous.top[0].rank, 1);
    assert.equal(pub.previous.top.length, 3);
  });

  it('без прошлых суток блока нет', () => {
    const pub = wb.publicWorldBoss({ current: dayState({ me: 1 }), previous: null }, 'me');
    assert.equal(pub.previous, null);
  });

  it('своя строка доезжает, даже если место ниже топ-10', () => {
    const damage = { me: 100 };
    for (let i = 0; i < 15; i += 1) damage[`u_${String(i).padStart(2, '0')}`] = 1000 - i;
    const world = {
      current: dayState({ me: 1 }),
      previous: dayState(damage, { closed: true }),
      championId: null,
    };
    const pub = wb.publicWorldBoss(world, 'me');
    assert.equal(pub.previous.myRank, 16, 'своё место известно и за пределами топ-10');
    assert.equal(pub.previous.top[pub.previous.top.length - 1].isMe, true, 'своя строка добавлена в конец');
  });
});

describe('participants — тот же фильтр >0, что и строки рейтинга', () => {
  it('запись с нулевым уроном участником не считается', () => {
    const pub = wb.publicWorldBoss({ current: dayState({ u_a: 100, u_zero: 0 }) }, 'u_a');
    assert.equal(pub.personal.participants, 1);
    assert.equal(pub.ranking.total, 1, 'строк столько же — расхождения «34 vs 33» нет');
  });
});
