// Замена таблицы наград ПОСРЕДИ сезона (1.9.30).
//
// Владелец выкатывает новый пропуск на 9-й день текущего сезона и требует, чтобы
// он «продолжился»: прогресс не сбрасывается, письмо с остатками не уходит,
// уже забранные дни остаются забранными, а ещё не наступившие открываются
// календарём как обычно.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const sp = require('../season-pass');
const levels = require('../season-pass-levels');
const gameSeason = require('../game-season');

/** Игрок середины сезона: купил Diamond, забрал первые пять дней. */
function midSeasonUser() {
  return {
    id: 'u_mid',
    resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0 },
    mailbox: [],
    seasonPass: {
      seasonId: sp.seasonPassInfo().seasonPassId,
      tier: 'diamond',
      purchasedTier: 'diamond',
      claimed: { free: [1, 2, 3, 4, 5], gold: [1, 2, 3, 4, 5], diamond: [1, 2, 3, 4, 5] },
    },
  };
}

describe('пропуск продолжается после замены таблицы', () => {
  it('прогресс и купленная дорожка не сбрасываются', () => {
    const user = midSeasonUser();
    sp.ensureSeasonPassUser(user);
    assert.equal(user.seasonPass.tier, 'diamond');
    assert.deepEqual(user.seasonPass.claimed.diamond, [1, 2, 3, 4, 5]);
  });

  it('письмо с остатками при замене НЕ уходит — оно только на смене сезона', () => {
    // Смены сезона тут нет: seasonId прежний, значит и конверта быть не должно.
    const user = midSeasonUser();
    sp.ensureSeasonPassUser(user);
    sp.publicSeasonPass(user);
    assert.equal((user.mailbox || []).length, 0, 'никаких писем при замене таблицы');
  });

  it('старое поле xp не превращается в NaN', () => {
    // Опыт из уровневой версии убран; раньше восстановление умножало на
    // удалённую константу и клало в сохранение NaN.
    const user = midSeasonUser();
    delete user.seasonPass.xp;
    sp.ensureSeasonPassUser(user);
    assert.equal(user.seasonPass.xp, 0);
  });

  it('на 9-й день открыты дни 1–9, дальше закрыто', () => {
    const user = midSeasonUser();
    const info = sp.seasonPassInfo();
    // Считаем «сейчас» так, чтобы текущим днём сезона был девятый.
    const now = info.startAt + 8 * 86400000 + 3600000;
    const state = sp.publicSeasonPass(user, now);
    assert.equal(state.currentDay, 9);
    assert.equal(state.levels.length, 30);
    assert.deepEqual(state.levels.filter((r) => r.unlocked).map((r) => r.level), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // Забраны первые пять — значит забрать можно ровно дни 6–9 на трёх дорожках.
    assert.equal(state.unclaimedCount, 4 * 3);
  });

  it('день 9 отдаёт награду НОВОЙ таблицы, а не старой', () => {
    const user = midSeasonUser();
    const check = sp.canClaimSeasonPass(user, 9, 'diamond', sp.seasonPassInfo().startAt + 8 * 86400000 + 3600000);
    assert.equal(check.ok, true);
    assert.deepEqual(check.reward, levels.rewardForLevel(9, 'diamond'));
  });

  it('на смене сезона письмо по-прежнему приходит', () => {
    // Замена таблицы и конец сезона — разные события: страховку для тех, кто
    // не успел забрать оплаченное, оставляем.
    const user = midSeasonUser();
    user.seasonPass.seasonId = 'sp_old_season';
    gameSeason.rolloverUserSeason(user, Date.now());
    assert.ok((user.mailbox || []).some((m) => m.source === 'season_pass_leftovers'));
  });
});

describe('без покупки доступна только бесплатная дорожка', () => {
  const freeUser = () => ({
    id: 'u_free_track',
    resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0 },
    mailbox: [],
    seasonPass: { seasonId: sp.seasonPassInfo().seasonPassId, tier: 'free', claimed: { free: [], gold: [], diamond: [] } },
  });
  const day9 = sp.seasonPassInfo().startAt + 8 * 86400000 + 3600000;

  it('клейм платной дорожки отбивается 403-м', () => {
    const user = freeUser();
    for (const track of ['gold', 'diamond']) {
      const res = sp.canClaimSeasonPass(user, 2, track, day9);
      assert.equal(res.ok, false);
      assert.equal(res.status, 403, `${track}: должен быть отказ по доступу`);
    }
    assert.equal(sp.canClaimSeasonPass(user, 2, 'free', day9).ok, true);
  });

  it('«забрать всё» отдаёт только бесплатные награды', () => {
    const user = freeUser();
    const pending = sp.pendingSeasonPassClaims(user, day9);
    assert.ok(pending.length > 0);
    assert.deepEqual([...new Set(pending.map((p) => p.track))], ['free']);
  });

  it('в состоянии для клиента платные ячейки не claimable', () => {
    const user = freeUser();
    const state = sp.publicSeasonPass(user, day9);
    assert.equal(state.goldOwned, false);
    assert.equal(state.diamondOwned, false);
    const opened = state.levels.filter((r) => r.unlocked);
    assert.ok(opened.every((r) => r.free.claimable));
    assert.ok(opened.every((r) => !r.gold.claimable && !r.diamond.claimable));
    assert.equal(state.unclaimedCount, opened.length, 'счётчик считает только бесплатную дорожку');
  });

  it('покупка Gold открывает свою дорожку, Diamond остаётся закрытой', () => {
    const user = freeUser();
    user.seasonPass.tier = 'gold';
    assert.equal(sp.canClaimSeasonPass(user, 2, 'gold', day9).ok, true);
    assert.equal(sp.canClaimSeasonPass(user, 2, 'diamond', day9).status, 403);
    // Покупка ретроактивна: открыты все уже прошедшие дни, а не только новые.
    assert.equal(sp.canClaimSeasonPass(user, 1, 'gold', day9).ok, true);
  });

  it('день, который ещё не наступил, не забрать даже на Diamond', () => {
    const user = freeUser();
    user.seasonPass.tier = 'diamond';
    const res = sp.canClaimSeasonPass(user, 10, 'diamond', day9);
    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
  });
});
