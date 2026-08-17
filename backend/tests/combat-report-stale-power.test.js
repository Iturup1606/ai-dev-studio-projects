// Регрессия: /api/battle/combat-report/:userId и /api/hero/combat-summary/:userId
// раньше читали игрока из users[userId] / req.gameUser, которые на GET приходят
// из preloadUserMiddleware с findUser(uid, { fresh: false }) — то есть доверяют
// памяти ЭТОГО инстанса без похода в KV. На serverless (Vercel) память между
// инстансами не общая: если мутация (ковка/перековка/экипировка/прокачка стата)
// сохранилась через ДРУГОЙ инстанс, «холодный» по этому игроку инстанс продолжал
// бы отдавать старую, заниженную мощь, пока сам не перезагрузит игрока с нуля.
//
// Харнес имитирует два инстанса общим мок-KV: `kv` — источник истины (то, что
// сохранил «инстанс A» после мутации, в обход мидлвари), `localUsers` — память
// «инстанса B», которая эту мутацию не видела. findUser-мок воспроизводит
// поведение реального findUser(uid, { fresh }) из server.js: fresh:false
// доверяет localUsers, fresh:true всегда идёт в kv.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { registerBattleRoutes } = require('../routes/battle');

function listen(app) {
  return new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
}

function makeFindUser(kv, localUsers) {
  return async (uid, { fresh = false } = {}) => {
    if (!fresh && localUsers[uid]) return localUsers[uid];
    const loaded = kv[uid] ? { ...kv[uid] } : null;
    if (loaded) localUsers[uid] = loaded;
    return loaded;
  };
}

function buildApp(kv, localUsers) {
  const app = express();
  app.use(express.json());
  registerBattleRoutes(app, {
    users: localUsers,
    findUser: makeFindUser(kv, localUsers),
    // Мощь — напрямую с профиля, как heroPower(user) в проде.
    heroPower: (u) => u.power || 0,
    buildBattleTeamSnapshot: (user) => ({
      ok: true,
      power: { final: user.power || 0 },
      heroes: [],
      bonuses: {},
    }),
    // Команда строится из user.power, чтобы «attack» в отчёте тоже отражал
    // свежесть профиля (не только accountPower из combat-report).
    buildPlayerBattleTeam: (user) => ({
      ok: true,
      team: [{
        uid: 'h1', stats: { str: user.power || 0, int: 0, agi: 0, acc: 0 },
        maxHp: 100, equipSpecials: {}, statBonuses: {},
      }],
    }),
  });
  return app;
}

test('combat-report/combat-summary: свежая мощь после мутации на другом «инстансе»', async (t) => {
  const kv = { u1: { id: 'u1', power: 100 } };
  // Память «инстанса B» — та, что будет обслуживать наши GET-запросы. Уже
  // содержит игрока (иначе findUser с fresh:false тоже сходил бы в kv и
  // регрессии было бы не увидеть).
  const localUsers = { u1: { id: 'u1', power: 100 } };

  const app = buildApp(kv, localUsers);
  const server = await listen(app);
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => server.close());

  // Сначала убеждаемся, что до мутации оба роута отдают согласованные 100.
  const before = await (await fetch(`${base}/api/battle/combat-report/u1`)).json();
  assert.equal(before.accountPower, 100, 'до мутации: combat-report видит 100');
  const beforeSummary = await (await fetch(`${base}/api/hero/combat-summary/u1`)).json();
  // 2.0.20: панель показывает БОЕВУЮ атаку (сила ×1.8 + интеллект ×1.1), а не
  // сырую сумму силы — раньше два экрана называли «атакой» разные величины.
  assert.equal(beforeSummary.attack, 180, 'до мутации: combat-summary видит боевую атаку от 100 силы');

  // «Инстанс A» выполнил equip и сохранил результат — мутируем ТОЛЬКО kv
  // (источник истины), в обход мидлвари и в обход localUsers («инстанс B»
  // про это ничего не знает, ровно как на serverless).
  kv.u1.power = 250;
  assert.equal(localUsers.u1.power, 100, 'память «инстанса B» мутацию не увидела — так и должно быть');

  const afterReport = await (await fetch(`${base}/api/battle/combat-report/u1`)).json();
  assert.equal(afterReport.accountPower, 250, 'combat-report обязан увидеть свежую мощь, а не залипшую в памяти инстанса');

  const afterSummary = await (await fetch(`${base}/api/hero/combat-summary/u1`)).json();
  assert.equal(afterSummary.attack, 450, 'combat-summary обязан увидеть свежую мощь (боевая атака от 250 силы), а не залипшую в памяти инстанса');

  // Побочный эффект fresh:true — findUser обновил localUsers на лету.
  assert.equal(localUsers.u1.power, 250, 'findUser(fresh:true) обновил память инстанса свежей копией');
});

test('контроль: без fresh:true findUser-мок воспроизводит баг (документирует регрессию)', async () => {
  // Этот тест не бьёт по роутам — он проверяет сам мок findUser, чтобы явно
  // задокументировать: fresh:false (старое поведение combat-report/summary)
  // отдало бы устаревшие 100 даже после мутации в kv.
  const kv = { u1: { id: 'u1', power: 100 } };
  const localUsers = { u1: { id: 'u1', power: 100 } };
  const findUser = makeFindUser(kv, localUsers);

  kv.u1.power = 250;
  const stale = await findUser('u1', { fresh: false });
  assert.equal(stale.power, 100, 'fresh:false отдаёт устаревшую память инстанса — это и был баг');

  const fresh = await findUser('u1', { fresh: true });
  assert.equal(fresh.power, 250, 'fresh:true отдаёт актуальные данные — это и есть фикс');
});
