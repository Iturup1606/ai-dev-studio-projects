// Смена суток мирового босса по расписанию (2.0.22).
//
// Просьба владельца: «рейтинг за день отправляется сразу после обновы дня и
// появления нового боса». Ленивый разбор ждал, пока кто-то откроет экран
// события — при живой игре это секунды, но в тихую ночь могли выйти часы.
//
// Своего таймера здесь быть не может: приложение живёт на serverless, между
// запросами процесса нет. Будильник внешний — Vercel Cron в 00:00 UTC.
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

describe('расписание в конфигурации', () => {
  it('vercel.json просыпается ровно в полночь UTC', () => {
    const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
    const cron = (cfg.crons || []).find((c) => c.path === '/api/cron/world-boss-day');
    assert.ok(cron, 'задача смены суток пропала из расписания');
    assert.equal(cron.schedule, '0 0 * * *', 'расписание разъехалось с границей суток события');
  });

  it('путь расписания публичен — у планировщика нет игровой сессии', () => {
    const mw = fs.readFileSync(path.join(__dirname, '..', 'auth', 'middleware.js'), 'utf8');
    assert.match(mw, /'\/api\/cron\/world-boss-day'/, 'роут расписания упрётся в авторизацию');
  });

  it('граница суток в конфиге совпадает с границей суток события', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'world-boss.js'), 'utf8');
    const hours = src.match(/WINDOW_HOURS_UTC\s*=\s*\[([^\]]*)\]/);
    assert.ok(hours, 'не найдено окно события');
    const first = Number(hours[1].split(',')[0].trim());
    const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
    const cron = cfg.crons.find((c) => c.path === '/api/cron/world-boss-day');
    assert.equal(Number(cron.schedule.split(' ')[1]), first,
      'расписание будит сервер не в тот час, когда у события начинаются сутки');
  });
});

describe('роут расписания', () => {
  const routes = {};
  const app = { get: (p, h) => { routes[p] = h; }, post: () => {} };
  let saved = null;
  // Состояние события ОДНО на весь прогон: getWorldBoss обязан отдавать один и
  // тот же объект, иначе смена суток мутирует временную копию и пропадает.
  const worldState = {};

  function reply() {
    const out = {};
    return {
      out,
      status(code) { out.status = code; return this; },
      json(body) { out.body = body; out.status = out.status || 200; return this; },
    };
  }

  beforeEach(() => {
    saved = process.env.CRON_SECRET;
    const { registerWorldBossRoutes } = require('../routes/world-boss');
    registerWorldBossRoutes(app, {
      users: {},
      getWorldBoss: () => worldState,
      buildPlayerBattleTeam: () => ({ ok: false }),
      teamPowerSum: () => 0,
      addMaterial: () => {},
      ac: {},
      publicState: () => ({}),
      saveDataToDisk: async () => {},
      respondPersistError: () => {},
      withIdempotentResult: null,
      requireServerBattleTeam: () => ({ ok: false }),
      simulateBattle: () => ({}),
      applyBattleDmg: () => {},
      consumeCraftBuffBattle: () => {},
      applyPassiveIncome: () => {},
      findUser: async () => null,
    });
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = saved;
  });

  // Работать расписание обязано СРАЗУ после выкатки. «Закрыто до ручной
  // настройки» означало бы «не работает, пока кто-то не зайдёт в панель
  // Vercel» — а награды в это время лежат неразосланными.
  it('без CRON_SECRET расписание всё равно работает', async () => {
    delete process.env.CRON_SECRET;
    const res = reply();
    await routes['/api/cron/world-boss-day']({ headers: {} }, res);
    assert.equal(res.out.status, 200, 'расписание молчит без ручной настройки');
    assert.equal(res.out.body.ok, true);
  });

  it('без секрета роут нельзя использовать как усилитель нагрузки', async () => {
    delete process.env.CRON_SECRET;
    const first = reply();
    await routes['/api/cron/world-boss-day']({ headers: {} }, first);
    assert.equal(first.out.status, 200);

    const second = reply();
    await routes['/api/cron/world-boss-day']({ headers: {} }, second);
    assert.equal(second.out.status, 429, 'окно тишины не сработало');
    assert.equal(second.out.body.code, 'CRON_THROTTLED');
    assert.ok(second.out.body.retryAfterMs > 0, 'не сказано, когда повторять');
  });

  // Секрет остаётся самым строгим режимом: задал переменную — и роут закрылся,
  // без единой правки кода.
  it('с заданным секретом окно тишины уступает место проверке', async () => {
    process.env.CRON_SECRET = 'правильный';
    for (let i = 0; i < 3; i += 1) {
      const res = reply();
      // eslint-disable-next-line no-await-in-loop
      await routes['/api/cron/world-boss-day']({ headers: { authorization: 'Bearer правильный' } }, res);
      assert.equal(res.out.status, 200, 'свой вызов упёрся в окно тишины');
    }
  });

  it('чужой секрет не пускает', async () => {
    process.env.CRON_SECRET = 'правильный';
    const res = reply();
    await routes['/api/cron/world-boss-day']({ headers: { authorization: 'Bearer чужой' } }, res);
    assert.equal(res.out.status, 401);
    assert.equal(res.out.body.code, 'CRON_UNAUTHORIZED');
  });

  it('запрос без заголовка не пускает', async () => {
    process.env.CRON_SECRET = 'правильный';
    const res = reply();
    await routes['/api/cron/world-boss-day']({ headers: {} }, res);
    assert.equal(res.out.status, 401);
  });

  it('со своим секретом открывает сутки и отвечает сводкой', async () => {
    process.env.CRON_SECRET = 'правильный';
    const res = reply();
    await routes['/api/cron/world-boss-day']({ headers: { authorization: 'Bearer правильный' } }, res);
    assert.equal(res.out.status, 200);
    assert.equal(res.out.body.ok, true);
    assert.ok(res.out.body.bossId, 'новый босс не открыт');
    assert.ok(res.out.body.date, 'сутки не проставлены');
    // orphanRepaid — счётчик доплаченных сирот (28.08, наблюдаемость добора).
    assert.deepEqual(res.out.body.payout, { paid: 0, skipped: 0, failed: 0, deferred: 0, orphanRepaid: 0 });
  });
});
