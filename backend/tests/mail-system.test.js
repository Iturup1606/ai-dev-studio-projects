const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeMailDraft,
  buildMailPreview,
  deliverMailCampaign,
  publicMailSummary,
  markMailRead,
  claimMailReward,
} = require('../mail-system');
const { currentGameSeason, resetUserForGameSeason, restoreSeasonArchive, rolloverUserSeason } = require('../game-season');

function user(id, lastUpdate = Date.now()) {
  const season = currentGameSeason();
  return {
    id,
    lastUpdate,
    gameSeasonId: season.seasonId,
    resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 },
    heroes: [],
    mailbox: [],
  };
}

describe('in-game mail campaigns', () => {
  it('validates news and reward limits', () => {
    assert.throws(() => normalizeMailDraft({
      type: 'news', title: 'Новости', body: 'Текст', rewards: { crystals: 10 },
    }), /не должно содержать награду/);
    // Порог берём ИЗ САМОГО лимита, а не числом: он поднимался вместе с
    // призовыми рейтингов (2.0.25) и поднимется снова.
    const { REWARD_LIMITS } = require('../mail-system');
    assert.throws(() => normalizeMailDraft({
      type: 'gift', title: 'Подарок', body: 'Текст', rewards: { crystals: REWARD_LIMITS.crystals + 1 },
    }), /Превышен лимит/);
    assert.doesNotThrow(() => normalizeMailDraft({
      type: 'gift', title: 'Подарок', body: 'Текст', rewards: { crystals: REWARD_LIMITS.crystals },
    }), 'ровно лимит должен проходить');
  });

  it('previews totals and delivers only after matching confirmation', () => {
    const now = Date.now();
    const users = {
      a: user('a', now),
      b: user('b', now - 40 * 86400000),
    };
    const input = {
      type: 'compensation',
      title: 'Компенсация',
      body: 'Спасибо за терпение.',
      rewards: { crystals: 50, gold: 1000 },
      expiresDays: 30,
      audience: { type: 'active_30d' },
    };
    const prepared = buildMailPreview(users, input, 'test-secret', now);
    assert.equal(prepared.preview.recipientCount, 1);
    assert.deepEqual(prepared.preview.rewardTotals, { gold: 1000, crystals: 50 });
    const sent = deliverMailCampaign(users, prepared, prepared.previewToken, 'test-secret', {
      now,
      seasonId: currentGameSeason(now).seasonId,
    });
    assert.equal(sent.delivered, 1);
    assert.equal(users.a.mailbox.length, 1);
    assert.equal(users.b.mailbox.length, 0);
    assert.equal(publicMailSummary(users.a, now).claimableCount, 1);
    const retried = deliverMailCampaign(users, prepared, prepared.previewToken, 'test-secret', {
      now,
      seasonId: currentGameSeason(now).seasonId,
    });
    assert.equal(retried.delivered, 0);
    assert.equal(retried.alreadyDelivered, 1);
    assert.equal(users.a.mailbox.length, 1);
  });

  // Регрессия 1.9.0: на живой игре состав получателей между «рассчитать» и
  // «отправить» меняется всегда (кто-то зарегистрировался, у кого-то lastUpdate
  // перешёл границу активности), а предпросмотр считался по карточкам, доставка
  // — по другой карте. Админ получал «Предпросмотр устарел» на каждой отправке.
  it('новый игрок между расчётом и отправкой не ломает рассылку', () => {
    const now = Date.now();
    const users = { a: user('a', now) };
    const prepared = buildMailPreview(users, {
      type: 'news', title: 'Новость', body: 'Кузница обновлена', audience: { type: 'all' },
    }, 'test-secret', now);

    users.zzz_new = user('zzz_new', now); // зарегистрировался после расчёта

    const sent = deliverMailCampaign(users, prepared, prepared.previewToken, 'test-secret', { now });
    assert.equal(sent.delivered, 1, 'письмо должно уйти, а не упасть на устаревшем предпросмотре');
    assert.equal(users.a.mailbox.length, 1);
    assert.equal(users.zzz_new.mailbox.length, 0, 'доставка идёт по составу из предпросмотра');
  });

  it('пропавший получатель пропускается, остальные получают письмо', () => {
    const now = Date.now();
    const users = { a: user('a', now), b: user('b', now) };
    const prepared = buildMailPreview(users, {
      type: 'news', title: 'Новость', body: 'Текст', audience: { type: 'all' },
    }, 'test-secret', now);
    delete users.b;
    const sent = deliverMailCampaign(users, prepared, prepared.previewToken, 'test-secret', { now });
    assert.equal(sent.delivered, 1);
    assert.deepEqual(sent.recipientIds, ['a']);
    assert.equal(sent.missing, 1, 'пропавший получатель виден в ответе, а не теряется молча');
  });

  it('подмена аудитории после расчёта отклоняется', () => {
    const now = Date.now();
    const users = { a: user('a', now), b: user('b', now - 40 * 86400000) };
    const prepared = buildMailPreview(users, {
      type: 'news', title: 'Новость', body: 'Текст', audience: { type: 'active_30d' },
    }, 'test-secret', now);
    prepared.draft.audience = { type: 'all', userIds: [] };
    assert.throws(
      () => deliverMailCampaign(users, prepared, prepared.previewToken, 'test-secret', { now }),
      /устарел/,
    );
  });

  it('rejects a modified draft after preview', () => {
    const now = Date.now();
    const users = { a: user('a', now) };
    const prepared = buildMailPreview(users, {
      type: 'gift', title: 'Подарок', body: 'Первоначальный текст', rewards: { gold: 100 },
    }, 'test-secret', now);
    prepared.draft.rewards.gold = 100000;
    assert.throws(() => deliverMailCampaign(users, prepared, prepared.previewToken, 'test-secret', { now }), /устарел/);
  });

  it('marks mail read and grants its reward only once', () => {
    const now = Date.now();
    const profile = user('a', now);
    profile.mailbox.push({
      id: 'mail_1', title: 'Подарок', body: 'Текст', type: 'gift', rewards: { crystals: 25 },
      createdAt: now, expiresAt: now + 86400000, readAt: null, claimedAt: null,
    });
    markMailRead(profile, 'mail_1', now);
    assert.equal(profile.mailbox[0].readAt, now);
    let granted = 0;
    claimMailReward(profile, 'mail_1', (rewards) => { granted += rewards.crystals; }, now + 1);
    assert.equal(granted, 25);
    assert.throws(() => claimMailReward(profile, 'mail_1', () => {}, now + 2), /уже получена/);
  });

  it('removes unclaimed seasonal rewards on reset but keeps news and restores from archive', () => {
    const season = currentGameSeason();
    const profile = user('a', season.startAt + 1000);
    profile.mailbox = [
      { id: 'reward', title: 'Награда', rewards: { gold: 100 }, createdAt: season.startAt + 1000 },
      { id: 'news', title: 'Новости', rewards: {}, createdAt: season.startAt + 1000 },
    ];
    const result = resetUserForGameSeason(profile, season.endAt + 1);
    assert.deepEqual(profile.mailbox.map((mail) => mail.id), ['news']);
    assert.equal(restoreSeasonArchive(profile, result.archiveId), true);
    assert.deepEqual(profile.mailbox.map((mail) => mail.id), ['reward', 'news']);
  });

  it('rollover also removes reward mail so old-season rewards cannot bypass the reset (1.5.2)', () => {
    const season = currentGameSeason();
    const profile = user('a', season.startAt + 1000);
    profile.gameSeasonId = 'gs0';
    profile.mailbox = [
      { id: 'reward', title: 'Награда', rewards: { gold: 100 }, seasonId: 'gs0', createdAt: season.startAt + 1000 },
      { id: 'news', title: 'Новости', rewards: {}, createdAt: season.startAt + 1000 },
    ];
    rolloverUserSeason(profile, season.endAt + 1);
    assert.deepEqual(profile.mailbox.map((mail) => mail.id), ['news']);
  });
});
