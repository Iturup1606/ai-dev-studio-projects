// Обзор альянса по пакету alliance-ui-pack-v1 (1.9.22).
//
// Пакет требует на экране «Обзор» три вещи, которых у сервера не было:
// блок «Сегодня» (арена / атаки босса / помощь), недельную шкалу с ТРЕМЯ
// сундуками вместо одного и объявление альянса.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const alliance = require('../alliance');
const { ACTIVITY_WEEK_TARGET, HELP_DAILY_MAX, GUILD_BOSS_DAILY_MAX, ACTIVITY_STARS_DAILY_MAX } = require('../alliance-config');

const mkGuild = () => {
  const g = { id: 'g1', members: ['u1', 'u2'], ownerId: 'u1', name: 'Wrath', tag: 'WRTH' };
  alliance.ensureAllianceGuild(g);
  return g;
};
const today = () => new Date().toISOString().slice(0, 10);

describe('недельная шкала: три сундука', () => {
  it('пороги — треть, две трети и полная цель', () => {
    const g = mkGuild();
    const act = alliance.ensureGuildActivity(g);
    const tiers = alliance.activityChestTiers(act);
    assert.deepEqual(tiers.map((t) => t.id), ['bronze', 'silver', 'gold']);
    assert.deepEqual(tiers.map((t) => t.need), [
      Math.round(ACTIVITY_WEEK_TARGET / 3),
      Math.round((ACTIVITY_WEEK_TARGET * 2) / 3),
      ACTIVITY_WEEK_TARGET,
    ]);
    assert.equal(tiers[2].need, act.target, 'финальный порог — прежняя недельная цель');
  });

  it('каждый порог забирается отдельно и ровно один раз', () => {
    const g = mkGuild();
    const act = alliance.ensureGuildActivity(g);
    act.stars = ACTIVITY_WEEK_TARGET;
    for (const id of ['bronze', 'silver', 'gold']) {
      assert.equal(alliance.claimActivityChest(g, 'u1', { tierId: id }).ok, true, `порог ${id}`);
      assert.equal(alliance.claimActivityChest(g, 'u1', { tierId: id }).code, 'ACTIVITY_CLAIMED',
        `повтор ${id} не должен выдавать сундук снова`);
    }
    assert.equal(g.chests.length, 3, 'три сундука в общем списке альянса');
  });

  it('недобранный порог не отдаётся', () => {
    const g = mkGuild();
    alliance.ensureGuildActivity(g).stars = 10; // меньше бронзы
    const res = alliance.claimActivityChest(g, 'u1', { tierId: 'bronze' });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'ACTIVITY_NOT_READY');
  });

  it('без указания порога отдаётся самый старший доступный', () => {
    const g = mkGuild();
    alliance.ensureGuildActivity(g).stars = Math.round((ACTIVITY_WEEK_TARGET * 2) / 3);
    assert.equal(alliance.claimActivityChest(g, 'u1').tierId, 'silver', 'старый клиент без tierId не ломается');
  });

  it('сундуки забирают только офицеры и Магистр', () => {
    const g = mkGuild();
    alliance.ensureGuildActivity(g).stars = ACTIVITY_WEEK_TARGET;
    const res = alliance.claimActivityChest(g, 'u2', { tierId: 'gold' });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'ACTIVITY_NOT_MANAGER');
  });

  it('альянс со старой схемой не получает награду повторно', () => {
    // До 1.9.22 сундук был один, а факт клейма хранился в chestClaimedWeek.
    // Если журнала порогов нет, а финальный сундук недели уже взят — считаем
    // закрытыми все пороги, иначе тот же альянс забрал бы награду ещё дважды.
    const g = mkGuild();
    const week = alliance.ensureGuildActivity(g).weekKey;
    g.activity = { weekKey: week, stars: ACTIVITY_WEEK_TARGET, target: ACTIVITY_WEEK_TARGET, chestClaimedWeek: week };
    const act = alliance.ensureGuildActivity(g);
    assert.deepEqual(act.chestsClaimed, ['bronze', 'silver', 'gold']);
    assert.equal(alliance.claimActivityChest(g, 'u1', { tierId: 'gold' }).code, 'ACTIVITY_CLAIMED');
  });

  it('новая неделя открывает сундуки заново', () => {
    const g = mkGuild();
    const act = alliance.ensureGuildActivity(g);
    act.stars = ACTIVITY_WEEK_TARGET;
    alliance.claimActivityChest(g, 'u1', { tierId: 'bronze' });
    g.activity.weekKey = '2000-W01'; // «прошлая» неделя
    const fresh = alliance.ensureGuildActivity(g);
    assert.equal(fresh.stars, 0);
    assert.deepEqual(fresh.chestsClaimed, []);
  });
});

describe('блок «Сегодня»', () => {
  it('считает арену, атаки босса и помощь по РЕАЛЬНЫМ дневным лимитам', () => {
    const user = { id: 'u1', allianceHelpStats: { dailyDate: today(), clicks: 8 } };
    const t = alliance.todayActivityFor(user, { arenaLeft: 6, arenaMax: 10, bossAttacksLeft: 2 });
    assert.deepEqual(t.arena, { used: 4, max: 10 }, 'арена: истрачено из дневного пула');
    assert.deepEqual(t.boss, { used: GUILD_BOSS_DAILY_MAX - 2, max: GUILD_BOSS_DAILY_MAX });
    assert.deepEqual(t.help, { used: 8, max: HELP_DAILY_MAX });
    assert.equal(t.stars.max, ACTIVITY_STARS_DAILY_MAX);
  });

  it('вчерашняя помощь не засчитывается сегодня', () => {
    const user = { id: 'u1', allianceHelpStats: { dailyDate: '2020-01-01', clicks: 20 } };
    assert.equal(alliance.todayActivityFor(user, { arenaLeft: 10, arenaMax: 10, bossAttacksLeft: 5 }).help.used, 0);
  });

  it('счётчики не уходят в минус при рассинхроне лимитов', () => {
    const user = { id: 'u1' };
    const t = alliance.todayActivityFor(user, { arenaLeft: 99, arenaMax: 10, bossAttacksLeft: 99 });
    assert.equal(t.arena.used, 0);
    assert.equal(t.boss.used, 0);
  });
});

describe('объявление альянса', () => {
  it('ставит офицер или Магистр, рекрут — нет', () => {
    const g = mkGuild();
    assert.equal(alliance.setAllianceAnnouncement(g, 'u1', 'Сбор в 20:00').ok, true);
    assert.equal(g.announcement.text, 'Сбор в 20:00');
    const denied = alliance.setAllianceAnnouncement(g, 'u2', 'чужой текст');
    assert.equal(denied.ok, false);
    assert.equal(denied.code, 'ANNOUNCE_NOT_MANAGER');
    assert.equal(g.announcement.text, 'Сбор в 20:00', 'чужая попытка не переписала объявление');
  });

  it('пустой текст снимает объявление, длинный — обрезается', () => {
    const g = mkGuild();
    alliance.setAllianceAnnouncement(g, 'u1', 'x'.repeat(500));
    assert.equal(g.announcement.text.length, alliance.ANNOUNCEMENT_MAX_LEN);
    alliance.setAllianceAnnouncement(g, 'u1', '   ');
    assert.equal(g.announcement, null);
  });

  it('объявление и сундуки уезжают клиенту в публичной модели', () => {
    const g = mkGuild();
    alliance.setAllianceAnnouncement(g, 'u1', 'Готовимся к осаде');
    alliance.ensureGuildActivity(g).stars = Math.round(ACTIVITY_WEEK_TARGET / 3);
    const users = { u1: { id: 'u1', firstName: 'Магистр', lordLevel: 10 }, u2: { id: 'u2', firstName: 'Рекрут', lordLevel: 5 } };
    const pub = alliance.publicAlliance(g, users, () => 1000, { forUserId: 'u1' });
    assert.equal(pub.announcement.text, 'Готовимся к осаде');
    assert.equal(pub.announcement.authorName, 'Магистр');
    assert.equal(pub.activity.chests.length, 3);
    assert.deepEqual(pub.activity.chests.map((c) => c.reached), [true, false, false]);
    assert.deepEqual(pub.activity.chests.map((c) => c.claimed), [false, false, false]);
  });

  it('вместимость казны уезжает клиенту (состояние «казна полна» на фронте)', () => {
    // Донат в полную казну молча отклоняется сервером — без treasuryCap фронт
    // не мог показать, почему «не идёт донат» (два клана из четырёх в капе).
    const g = mkGuild();
    g.buildings = { council_hall: 1, barracks: 1, treasury: 3, academy: 1 };
    const users = { u1: { id: 'u1', firstName: 'Магистр', lordLevel: 10 }, u2: { id: 'u2', firstName: 'Рекрут', lordLevel: 5 } };
    const pub = alliance.publicAlliance(g, users, () => 1000, { forUserId: 'u1' });
    assert.equal(pub.treasuryCap, alliance.treasuryCapacity(g));
  });
});

describe('TTL сундуков шкалы', () => {
  it('все три сундука живут до конца недели, а не сутки', () => {
    // Регресс, пойманный при переезде на три порога: особый TTL был привязан к
    // строке reason === 'activity_week'. Новые сундуки называются
    // activity_week_<порог> и получали обычные сутки — клейм в пятницу сгорал
    // до того, как участники успевали забрать награду.
    const g = mkGuild();
    alliance.ensureGuildActivity(g).stars = ACTIVITY_WEEK_TARGET;
    for (const id of ['bronze', 'silver', 'gold']) alliance.claimActivityChest(g, 'u1', { tierId: id });
    assert.equal(g.chests.length, 3);
    for (const chest of g.chests) {
      assert.equal(chest.expiresAt, alliance.activityWeekEndAt(), `сундук ${chest.reason} живёт до конца недели`);
    }
  });
});
