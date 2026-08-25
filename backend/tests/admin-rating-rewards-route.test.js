// Кнопка «Разослать награды» в админке — сквозь настоящий роут (1.9.79).
//
// Модульные тесты (rating-rewards.test.js) держат таблицу призов и защиту от
// повтора. Здесь проверяется обвязка, которой у таблицы нет: валидация доски,
// сухой прогон, сохранение затронутых профилей ОДНИМ вызовом и запись в журнал
// администраторов. adminAuth тут заглушка — слой авторизации проверяют
// admin-session.test.js и статический контракт admin-routes-guarded.test.js.
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { registerAdminEconomyRoutes } = require('../admin-economy');
const { deliverRewardMail } = require('../mail-system');

const SEASON = 'season_test_1';

function player(id) {
  return {
    id,
    firstName: `Лорд ${id}`,
    resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 },
    heroes: [],
    mailbox: [],
  };
}

/** Поднимает роуты на живом express и возвращает fetch-хелпер + журнал вызовов. */
function harness({ winners, seasonId = SEASON } = {}) {
  const app = express();
  app.use(express.json());
  const calls = { saves: [], audit: [] };
  const users = Object.fromEntries(winners.filter(Boolean).map((u) => [u.id, u]));
  registerAdminEconomyRoutes(app, {
    users,
    adminAuth: (_req, _res, next) => next(),
    storage: null,
    topPlayersForBoard: async (_board, limit) => winners.slice(0, limit),
    deliverRewardMail,
    saveDataToDisk: async (...ids) => { calls.saves.push(ids); },
    currentSeasonId: () => seasonId,
    adminAudit: { record: (_req, entry) => calls.audit.push(entry) },
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (body) => {
    const res = await fetch(`${base}/api/admin/rating/grant-rewards`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  return { post, calls, users, close: () => server.close() };
}

let h;
const mkWinners = (n) => Array.from({ length: n }, (_, i) => player(`u${i + 1}`));

describe('роут выдачи наград рейтинга', () => {
  beforeEach(() => { h?.close(); h = null; });

  it('доска без наград отклоняется, а не выдаёт пустоту', async () => {
    h = harness({ winners: mkWinners(3) });
    const { status, body } = await h.post({ board: 'guilds' });
    assert.equal(status, 400);
    assert.equal(body.code, 'RATING_BOARD_NO_REWARDS');
    assert.equal(h.calls.audit.length, 0, 'отказ не пишется в журнал как выдача');
  });

  it('сухой прогон показывает будущую выдачу и ничего не начисляет', async () => {
    const winners = mkWinners(3);
    h = harness({ winners });
    const { status, body } = await h.post({ board: 'prosperity', dryRun: true });
    assert.equal(status, 200);
    assert.equal(body.dryRun, true);
    assert.deepEqual(body.granted.map((g) => g.crystals), [20000, 15000, 10000]);
    assert.deepEqual(winners.map((u) => u.mailbox.length), [0, 0, 0], 'писем не отправлено');
    assert.equal(h.calls.saves.length, 0, 'профили не сохранялись');
    assert.equal(h.calls.audit.length, 0, 'расчёт — не действие для журнала');
  });

  it('боевой прогон кладёт письма и отмечает выдачу в профиле', async () => {
    const winners = mkWinners(3);
    h = harness({ winners });
    const { status, body } = await h.post({ board: 'prosperity' });
    assert.equal(status, 200);
    assert.equal(body.paid, 3);
    // 1.9.83: grantHero маршрут не передаёт (в этом тесте нет каталога героев),
    // поэтому карта редкости уезжает прежним путём — по два письма на игрока.
    assert.deepEqual(winners.map((u) => u.mailbox.length), [2, 2, 2]);
    assert.ok(
      winners[0].mailbox.some((m) => m.rewards.crystals === 20000),
      'алмазы за первое место отправлены',
    );
    assert.deepEqual(winners[0].ratingRewardClaims, [`${SEASON}:prosperity`]);
  });

  it('профили сохраняются одним вызовом, а не по одному на игрока', async () => {
    h = harness({ winners: mkWinners(12) });
    await h.post({ board: 'pvp' });
    assert.equal(h.calls.saves.length, 1, 'один вызов saveDataToDisk на всю выдачу');
    assert.equal(h.calls.saves[0].length, 12);
  });

  it('повторное нажатие не отправляет второй комплект призов', async () => {
    const winners = mkWinners(5);
    h = harness({ winners });
    await h.post({ board: 'prosperity' });
    const mailsAfterFirst = winners.map((u) => u.mailbox.length);
    const { body } = await h.post({ board: 'prosperity' });
    assert.equal(body.paid, 0);
    assert.deepEqual(winners.map((u) => u.mailbox.length), mailsAfterFirst);
    assert.equal(h.calls.saves.length, 1, 'сохранять нечего — второй записи нет');
  });

  it('дыра в топе не сдвигает нижних на чужой приз', async () => {
    const winners = mkWinners(3);
    winners[1] = null; // профиль второго места не загрузился
    h = harness({ winners });
    const { body } = await h.post({ board: 'prosperity', dryRun: true });
    assert.deepEqual(body.granted.map((g) => g.place), [1, 2, 3]);
    assert.equal(body.granted[1].skipped, 'no_profile');
    assert.equal(body.granted[2].crystals, 10000, 'третий получает приз третьего');
  });

  it('выдача попадает в журнал администраторов', async () => {
    h = harness({ winners: mkWinners(4) });
    await h.post({ board: 'pvp' });
    assert.equal(h.calls.audit.length, 1);
    assert.equal(h.calls.audit[0].action, 'rating.grant-rewards');
    assert.equal(h.calls.audit[0].target, 'pvp');
    // source — откуда взяты победители: 'live' (текущий рейтинг) или
    // 'previous' (таблица на момент закрытия сезона). В журнале он обязателен:
    // по нему потом видно, за какой сезон ушли призы.
    assert.deepEqual(h.calls.audit[0].meta, { seasonId: SEASON, source: 'live', paid: 4, skipped: 0 });
  });

  it('без подключённых хелперов роут честно отвечает «не подключено»', async () => {
    const app = express();
    app.use(express.json());
    registerAdminEconomyRoutes(app, { users: {}, adminAuth: (_q, _s, next) => next() });
    const server = app.listen(0);
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/rating/grant-rewards`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ board: 'prosperity' }),
    });
    assert.equal(res.status, 501);
    assert.equal((await res.json()).code, 'RATING_GRANT_NOT_WIRED');
    server.close();
  });
});
