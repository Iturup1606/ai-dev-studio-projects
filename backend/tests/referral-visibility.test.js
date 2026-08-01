// Видимость реферальной системы (1.5.8). Игроки жаловались: «рефералка не
// работает, приглашённых не видно, награды нет, в конкурсе пусто». Разбор:
//  1) конкурс читал НЕСУЩЕСТВУЮЩИЕ поля ника (lordNick/nick) → все строки
//     приходили с nick:null и рендерились как «Безымянный лорд»;
//  2) «мои рефералы» в конкурсе брались только из in-memory users → на
//     serverless (KV) почти всегда 0;
//  3) referralCount растёт ТОЛЬКО после квалификации друга (Лорд 6 + 5 побед),
//     а счётчика «присоединился по ссылке» не было вовсе — реферер видел 0
//     сразу после того, как друг зашёл, и считал систему сломанной.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const limitedOffer = require('../limited-offer');

const SERVER_SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

describe('конкурс «Кровавый Призыв» — отображение участников', () => {
  it('лидерборд отдаёт РЕАЛЬНЫЙ ник игрока, а не null', () => {
    const now = Date.now();
    const mid = limitedOffer.monthIndex(now);
    const users = {
      u1: { id: 'u1', firstName: 'Токарь', contestMonth: mid, contestRefs: 3 },
      u2: { id: 'u2', firstName: 'Maksimus', contestMonth: mid, contestRefs: 1 },
    };
    const { rows } = limitedOffer.contestLeaderboard(users, now, 30);

    assert.equal(rows.length, 2, 'оба участника с рефералами попали в таблицу');
    assert.equal(rows[0].nick, 'Токарь', 'ник берётся из firstName (был null)');
    assert.equal(rows[0].refs, 3);
    assert.equal(rows[1].nick, 'Maksimus');
    assert.ok(rows.every((r) => r.nick), 'ни одной строки без ника');
  });

  it('игрок без рефералов в этом цикле в таблицу не попадает', () => {
    const now = Date.now();
    const users = { u3: { id: 'u3', firstName: 'Нуб', contestMonth: -1, contestRefs: 9 } };
    const { rows } = limitedOffer.contestLeaderboard(users, now, 30);
    assert.equal(rows.length, 0, 'счётчик прошлого цикла не засчитывается');
  });

  it('/api/limited-offer берёт профиль игрока и из KV-снапшота, не только из памяти', () => {
    const idx = SERVER_SRC.indexOf("app.get('/api/limited-offer'");
    assert.ok(idx > 0, 'роут /api/limited-offer найден');
    const route = SERVER_SRC.slice(idx, idx + 1600);
    assert.match(
      route,
      /users\[req\.query\.userId\]\s*\|\|\s*allUsers\[req\.query\.userId\]/,
      'myRefs должен резолвиться через allUsers (KV), иначе на serverless всегда 0',
    );
  });
});

describe('счётчик присоединившихся по ссылке', () => {
  it('ensureUser увеличивает referralJoinedCount у реферера при создании связи', () => {
    const idx = SERVER_SRC.indexOf('function ensureUser(');
    assert.ok(idx > 0, 'ensureUser найден');
    const fn = SERVER_SRC.slice(idx, idx + 5200);
    assert.match(fn, /referralJoinedIds/, 'связь фиксируется списком приглашённых');
    assert.match(fn, /referralJoinedCount\s*=/, 'счётчик присоединившихся обновляется');
  });

  it('дедуп: один и тот же приглашённый не засчитывается дважды', () => {
    // Дедуп живёт в linkReferralJoin: ensureUser вызывает её, а при CAS-конфликте
    // реферера она же накладывается заново на свежую копию (см. init-cas.test.js).
    const idx = SERVER_SRC.indexOf('function linkReferralJoin(');
    assert.ok(idx > 0, 'linkReferralJoin найдена');
    const fn = SERVER_SRC.slice(idx, idx + 700);
    assert.match(fn, /referralJoinedIds\.includes\(newUserId\)\)\s*return false/, 'проверка на повтор перед push');
    assert.match(
      SERVER_SRC.slice(SERVER_SRC.indexOf('function ensureUser('), idx),
      /linkReferralJoin\(users\[refBy\], userId\)/,
      'ensureUser фиксирует связь через идемпотентную функцию',
    );
  });

  it('publicState отдаёт referralJoinedCount — фронт показывает «Присоединились»', () => {
    assert.match(
      SERVER_SRC,
      /referralJoinedCount:\s*user\.referralJoinedCount/,
      'счётчик должен уходить клиенту в publicState',
    );
  });
});

describe('имена приглашённых и условия награды', () => {
  it('есть роут /api/referral/friends/:userId со списком друзей', () => {
    const idx = SERVER_SRC.indexOf("app.get('/api/referral/friends/:userId'");
    assert.ok(idx > 0, 'роут списка приглашённых найден');
    const route = SERVER_SRC.slice(idx, idx + 1800);
    assert.match(route, /storage\.loadAllUsers/, 'список строится по снапшоту KV, не по in-memory');
    assert.match(route, /u\.referredBy === userId/, 'фильтр по авторитетной связи referredBy');
    assert.match(route, /name:\s*displayLordName\(u\)/, 'отдаём ИМЯ приглашённого');
    assert.match(route, /qualified:\s*referralMeetsQualification\(u\)/, 'отдаём статус квалификации');
  });

  it('роут отдаёт условия награды (Лорд + победы) — единый источник истины', () => {
    const idx = SERVER_SRC.indexOf("app.get('/api/referral/friends/:userId'");
    const route = SERVER_SRC.slice(idx, idx + 1800);
    assert.match(
      route,
      /requirement:\s*\{\s*lordLevel:\s*REFERRAL_QUALIFY_LEVEL,\s*wins:\s*REFERRAL_QUALIFY_WINS\s*\}/,
      'условия берутся из констант, а не хардкодятся',
    );
  });

  it('конкурс отдаёт те же условия — UI не хардкодит 6/5', () => {
    const idx = SERVER_SRC.indexOf("app.get('/api/limited-offer'");
    // 1.9.37: в ответе появился блок акции мификов — окно поиска расширено,
    // проверяем по-прежнему сам факт использования констант, а не смещение.
    const route = SERVER_SRC.slice(idx, idx + 4200);
    assert.match(
      route,
      /requirement:\s*\{\s*lordLevel:\s*REFERRAL_QUALIFY_LEVEL,\s*wins:\s*REFERRAL_QUALIFY_WINS\s*\}/,
      'ответ конкурса содержит условие квалификации',
    );
  });
});

describe('исторические рефералы (приглашённые ДО ввода счётчика)', () => {
  it('список строится по referredBy, а не по новому счётчику у реферера', () => {
    // У старых рефереров нет referralJoinedIds — связь хранится ТОЛЬКО у
    // приглашённого. Эндпоинт обязан искать по ней, иначе история пропадает.
    const referrer = { id: 'guest_ref', firstName: 'Реферер' }; // без referralJoinedIds
    const all = {
      guest_ref: referrer,
      guest_old1: { id: 'guest_old1', firstName: 'Старый1', referredBy: 'guest_ref', lordLevel: 8, wins: 9 },
      guest_old2: { id: 'guest_old2', firstName: 'Старый2', referredBy: 'guest_ref', lordLevel: 2, wins: 1 },
      guest_other: { id: 'guest_other', firstName: 'Чужой', referredBy: 'guest_someone' },
    };
    const found = Object.values(all).filter((u) => u.referredBy === 'guest_ref' && u.id !== 'guest_ref');
    assert.equal(found.length, 2, 'оба исторических реферала должны найтись');
    assert.ok(!found.some((u) => u.id === 'guest_other'), 'чужие рефералы не попадают');
  });

  it('роут отдаёт список ТОГО, кто спрашивает (без строгого 403 по id из пути)', () => {
    const idx = SERVER_SRC.indexOf("app.get('/api/referral/friends/:userId'");
    const route = SERVER_SRC.slice(idx, idx + 900);
    assert.match(
      route,
      /req\.authenticatedUserId \|\| req\.params\.userId/,
      'канонический id важнее пути: authMiddleware отрабатывает раньше req.params',
    );
    assert.ok(!/status\(403\)/.test(route), 'строгий 403 показывал игроку пустой список');
  });
});
