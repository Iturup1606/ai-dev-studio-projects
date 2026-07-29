// Админ-разделы «Альянсы» и «Сегменты» (1.8.1).
//
// Войны альянсов запустили, а модерации не было: посмотреть состав и казну,
// распустить мёртвый клан или передать лидерство ушедшему магистру было нечем.
// Рассылка умела только «все / активные 30 дней / список ID» — адресно писать
// китам или спящим не получалось.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { computeSegments, allianceRow } = require('../admin-alliances');

const DAY = 24 * 3600 * 1000;
const NOW = 1_800_000_000_000;

const player = (id, extra = {}) => ({
  id, firstName: `Лорд-${id}`, lordLevel: 10,
  lastUpdate: NOW, createdAt: NOW - 30 * DAY, purchaseHistory: [], ...extra,
});
const paid = (usd) => [{ status: 'fulfilled', finalPriceUsd: usd }];

describe('сегменты игроков', () => {
  const users = {
    whale: player('whale', { purchaseHistory: paid(120) }),
    small: player('small', { purchaseHistory: paid(5) }),
    sleeping: player('sleeping', { lastUpdate: NOW - 10 * DAY }),
    lost: player('lost', { lastUpdate: NOW - 60 * DAY }),
    rookie: player('rookie', { createdAt: NOW - DAY, lordLevel: 2 }),
    stuck: player('stuck', { createdAt: NOW - 20 * DAY, lordLevel: 3 }),
    clanless: player('clanless'),
    clanned: player('clanned', { guildId: 'g1' }),
  };
  const byId = Object.fromEntries(computeSegments(users, NOW).map((s) => [s.id, s]));

  it('киты — только реально платившие', () => {
    assert.equal(byId.whales.count, 2, 'обе оплаченные покупки попадают');
    assert.equal(byId.big_whales.count, 1, 'от $50 — только один');
    assert.ok(byId.big_whales.userIds.includes('whale'));
  });

  it('спящие и потерянные не пересекаются', () => {
    assert.deepEqual(byId.sleeping_7d.userIds, ['sleeping'], '7–30 дней');
    assert.deepEqual(byId.lost_30d.userIds, ['lost'], '30+ дней');
  });

  it('новички — по дате регистрации, а не по уровню', () => {
    assert.deepEqual(byId.newcomers_3d.userIds, ['rookie']);
  });

  it('застрявшие: низкий уровень И давно в игре', () => {
    assert.ok(byId.stuck_early.userIds.includes('stuck'));
    assert.ok(!byId.stuck_early.userIds.includes('rookie'), 'вчерашний новичок ещё не застрял');
  });

  it('без альянса — кандидаты на приглашение', () => {
    assert.ok(byId.no_alliance.userIds.includes('clanless'));
    assert.ok(!byId.no_alliance.userIds.includes('clanned'));
  });

  it('у каждого сегмента есть подпись и примеры для панели', () => {
    for (const seg of Object.values(byId)) {
      assert.ok(seg.label, `${seg.id}: нужна подпись`);
      assert.ok(seg.hint, `${seg.id}: нужна подсказка`);
      assert.ok(Array.isArray(seg.sample));
    }
  });

  it('пустая база не роняет расчёт', () => {
    assert.equal(computeSegments({}, NOW).every((s) => s.count === 0), true);
  });
});

describe('сводка по альянсу', () => {
  const users = {
    u1: player('u1', { purchaseHistory: paid(30) }),
    u2: player('u2', { lastUpdate: NOW - 5 * DAY }),
  };
  const guild = {
    id: 'g1', name: 'Кровавый Легион', tag: 'BLD', level: 3,
    ownerId: 'u1', members: ['u1', 'u2', 'ghost'],
    treasury: { gold: 5000 }, gloryXp: 1200,
    boss: { level: 4, hp: 100, maxHp: 500 },
    activeWar: { attackerId: 'g1', defenderId: 'g2', phase: 'battle', endsAt: NOW + DAY },
    createdAt: NOW - 10 * DAY,
  };

  it('показывает состав, казну, босса и войну', () => {
    const row = allianceRow(guild, users);
    assert.equal(row.name, 'Кровавый Легион');
    assert.equal(row.ownerName, 'Лорд-u1', 'имя магистра резолвится');
    assert.equal(row.treasury.gold, 5000);
    assert.equal(row.boss.level, 4);
    assert.equal(row.war.opponentId, 'g2', 'противник определяется с любой стороны');
  });

  it('различает заявленный состав и реально загруженные профили', () => {
    const row = allianceRow(guild, users);
    assert.equal(row.memberCount, 3, 'в списке гильдии трое');
    assert.equal(row.membersLoaded, 2, 'профиль ghost не найден — видно расхождение');
  });

  it('вклад участников в деньгах виден для оценки клана', () => {
    const row = allianceRow(guild, users);
    assert.equal(row.members.find((m) => m.id === 'u1').usd, 30);
  });

  it('альянс без войны и босса не ломает сводку', () => {
    const row = allianceRow({ id: 'g9', name: 'Пустой', members: [], ownerId: 'x' }, users);
    assert.equal(row.war, null);
    assert.equal(row.boss, null);
    assert.equal(row.memberCount, 0);
  });
});
