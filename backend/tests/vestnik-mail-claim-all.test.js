// «Вестник» (1.9.3): кнопка «Забрать всё» и модерация чата.
//
// Bulk-получение опаснее одиночного: один запрос выдаёт награды сразу за
// несколько писем, и любая ошибка на середине списка не должна ни задваивать
// выданное, ни отменять уже выданное. Плюс жалобы — вход в чужой профиль,
// поэтому проверяем дедуп и защиту от накрутки.
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { claimAllMailRewards, claimMailReward, deliverRewardMail } = require('../mail-system');
const moderation = require('../chat-moderation');

const DAY = 86400000;
const NOW = Date.parse('2026-07-31T10:00:00Z');

function userWithMail(mails) {
  return { id: 'u1', mailbox: mails };
}

const letter = (id, rewards, extra = {}) => ({
  id,
  type: 'gift',
  title: id,
  body: '',
  rewards,
  createdAt: NOW - 1000,
  expiresAt: NOW + 7 * DAY,
  readAt: null,
  claimedAt: null,
  ...extra,
});

describe('«Забрать всё»', () => {
  it('собирает награды всех доступных писем и суммирует их', () => {
    const user = userWithMail([
      letter('a', { gold: 1000, crystals: 10 }),
      letter('b', { gold: 500 }),
    ]);
    const granted = [];
    const res = claimAllMailRewards(user, (rewards) => granted.push(rewards), NOW);

    assert.deepEqual(res.claimedIds, ['a', 'b']);
    assert.deepEqual(res.rewards, { gold: 1500, crystals: 10 });
    assert.equal(granted.length, 2, 'каждое письмо выдаётся отдельной проводкой');
    assert.deepEqual(res.failed, []);
  });

  it('повторный вызов ничего не выдаёт второй раз', () => {
    const user = userWithMail([letter('a', { gold: 1000 })]);
    let grants = 0;
    claimAllMailRewards(user, () => { grants += 1; }, NOW);
    const second = claimAllMailRewards(user, () => { grants += 1; }, NOW);

    assert.equal(grants, 1, 'вторая попытка не должна выдавать награду');
    assert.deepEqual(second.claimedIds, []);
    assert.deepEqual(second.rewards, {});
  });

  it('не трогает письма без награды, уже полученные и просроченные', () => {
    const user = userWithMail([
      letter('news', {}),
      letter('done', { gold: 100 }, { claimedAt: NOW - DAY }),
      letter('stale', { gold: 100 }, { expiresAt: NOW - 1 }),
      letter('fresh', { gold: 100 }),
    ]);
    const res = claimAllMailRewards(user, () => {}, NOW);

    assert.deepEqual(res.claimedIds, ['fresh']);
    assert.deepEqual(res.rewards, { gold: 100 });
  });

  it('ошибка на одном письме не отменяет остальные и не съедает награду', () => {
    // Именно то, ради чего bulk сделан серией одиночных claim: если бы выдача
    // шла одной проводкой, отказ анти-чита на втором письме откатывал бы первое.
    const user = userWithMail([
      letter('a', { gold: 100 }),
      letter('boom', { gold: 200 }),
      letter('c', { gold: 300 }),
    ]);
    const res = claimAllMailRewards(user, (_rewards, mail) => {
      if (mail.id === 'boom') throw new Error('лимит выдачи');
    }, NOW);

    assert.deepEqual(res.claimedIds, ['a', 'c']);
    assert.deepEqual(res.rewards, { gold: 400 });
    assert.equal(res.failed.length, 1);
    assert.equal(res.failed[0].id, 'boom');
    const boom = user.mailbox.find((m) => m.id === 'boom');
    assert.equal(boom.claimedAt, null, 'неудачное письмо остаётся доступным для повтора');
  });

  it('после «забрать всё» одиночный claim по тому же письму отказывает', () => {
    const user = userWithMail([letter('a', { gold: 100 })]);
    claimAllMailRewards(user, () => {}, NOW);
    assert.throws(() => claimMailReward(user, 'a', () => {}, NOW), /получена/);
  });

  it('письмо-награда из игры (deliverRewardMail) тоже попадает в общий сбор', () => {
    const user = { id: 'u1' };
    deliverRewardMail(user, { source: 'world_boss', title: 'Мировой босс', rewards: { gold: 5000 } }, NOW);
    const res = claimAllMailRewards(user, () => {}, NOW);
    assert.deepEqual(res.rewards, { gold: 5000 });
  });
});

describe('жалобы и чёрный список', () => {
  beforeEach(() => moderation.__resetReportCooldowns());

  it('жалоба ложится на профиль нарушителя, а не жалующегося', () => {
    const reporter = { id: 'a' };
    const target = { id: 'b' };
    const res = moderation.reportMessage(reporter, target, { messageId: 'm1', channel: 'world', reason: 'spam' });

    assert.equal(res.ok, true);
    assert.equal(target.moderation.reports.length, 1);
    assert.equal(target.moderation.reports[0].by, 'a');
    assert.equal(reporter.moderation, undefined, 'у жалующегося ничего не появляется');
  });

  it('повтор по тому же сообщению не накручивает счётчик', () => {
    const reporter = { id: 'a' };
    const target = { id: 'b' };
    moderation.reportMessage(reporter, target, { messageId: 'm1' }, NOW);
    const again = moderation.reportMessage(reporter, target, { messageId: 'm1' }, NOW + 60_000);

    assert.equal(again.duplicate, true);
    assert.equal(target.moderation.reports.length, 1);
  });

  it('частые жалобы подряд отбиваются', () => {
    const reporter = { id: 'a' };
    moderation.reportMessage(reporter, { id: 'b' }, { messageId: 'm1' }, NOW);
    const fast = moderation.reportMessage(reporter, { id: 'c' }, { messageId: 'm2' }, NOW + 1000);
    assert.equal(fast.ok, false);
  });

  it('на себя пожаловаться нельзя', () => {
    const me = { id: 'a' };
    assert.equal(moderation.reportMessage(me, me, { messageId: 'm1' }).ok, false);
  });

  it('скрытый игрок пропадает из ленты, своё сообщение остаётся', () => {
    const user = { id: 'a' };
    moderation.setMuted(user, 'b', true);
    const feed = [
      { id: '1', userId: 'a', text: 'моё' },
      { id: '2', userId: 'b', text: 'скрытое' },
      { id: '3', userId: 'c', text: 'чужое' },
    ];
    assert.deepEqual(moderation.filterMuted(user, feed).map((m) => m.id), ['1', '3']);

    moderation.setMuted(user, 'b', false);
    assert.equal(moderation.filterMuted(user, feed).length, 3, 'снятие скрытия возвращает сообщения');
  });
});

describe('проводка маршрутов «Вестника»', () => {
  const MAIL = fs.readFileSync(path.join(__dirname, '..', 'mail-system.js'), 'utf8');
  const ROUTES = fs.readFileSync(path.join(__dirname, '..', 'routes', 'chat-moderation.js'), 'utf8');
  const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  it('bulk-получение идёт через тот же ledger-ключ, что и одиночное', () => {
    // Разные ключи означали бы, что «забрать всё» обходит защиту от повторной
    // выдачи одиночного claim.
    //
    // 2.0.21: у роутов больше нет своих копий начисления — оба зовут общий
    // grantMailPayload, и ключ там ровно один. Раньше копий было две, и они
    // успели разойтись: рубины из письма пропадали при «Забрать всё», потому
    // что bulk-копия гнала их через ресурсный леджер, которому этот ключ
    // неизвестен. Поэтому проверяем не «одинаковые строки», а единый путь.
    const key = MAIL.match(/transactionId: `mail:\$\{mail\.id\}:\$\{user\.id\}`/g) || [];
    assert.equal(key.length, 1, 'ключ начисления должен задаваться в одном месте');
    assert.match(MAIL, /function grantMailPayload\(/, 'общая проводка начисления пропала');
    const calls = MAIL.match(/(?<!function )grantMailPayload\(user, rewards, mail, materials, req/g) || [];
    assert.equal(calls.length, 2, 'и /claim, и /claim-all обязаны идти через общую проводку');
  });

  it('рубины из письма не теряются при «Забрать всё»', () => {
    // Рубины живут не в ресурсном леджере, а своим счётчиком в профиле.
    // Обработка должна быть внутри общей проводки — иначе один из маршрутов
    // снова начнёт отдавать их в applyResourceChange, который их не знает.
    const payload = MAIL.slice(MAIL.indexOf('function grantMailPayload('));
    assert.match(payload.slice(0, 900), /addBloodRubies\(user, bloodRubies/);
  });

  it('материалы из письма начисляются своим путём', () => {
    // addMaterial, а не applyResourceChange: ключей материалов ресурсный
    // леджер не знает и молча проглотил бы начисление.
    const payload = MAIL.slice(MAIL.indexOf('function grantMailPayload('));
    assert.match(payload.slice(0, 1400), /addMaterial\(user, key, amount\)/);
  });

  it('маршруты модерации зарегистрированы', () => {
    assert.match(ROUTES, /\/api\/social\/report/);
    assert.match(ROUTES, /\/api\/social\/mute/);
    assert.match(SERVER, /registerChatModerationRoutes\(app/);
  });

  it('жалоба сохраняет профиль нарушителя вторичным сейвом (§18.2)', () => {
    // Раньше здесь ждали saveDataToDisk(target.id). После правил 1.9.3–1.9.9
    // чужой профиль пишется ТОЛЬКО через saveSecondaryUser с reapply, иначе
    // CAS-конфликт откатит чужой прогресс stale-копией.
    assert.match(ROUTES, /saveSecondaryUser\(target\.id, \(fresh\) => moderation\.applyReport\(fresh, built\.entry\)\)/);
    assert.match(ROUTES, /findUser/);
  });
});
