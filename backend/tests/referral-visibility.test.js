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
    const idx = SERVER_SRC.indexOf('function ensureUser(');
    const fn = SERVER_SRC.slice(idx, idx + 5200);
    assert.match(fn, /referralJoinedIds\.includes\(userId\)/, 'проверка на повтор перед push');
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
    const route = SERVER_SRC.slice(idx, idx + 2500);
    assert.match(
      route,
      /requirement:\s*\{\s*lordLevel:\s*REFERRAL_QUALIFY_LEVEL,\s*wins:\s*REFERRAL_QUALIFY_WINS\s*\}/,
      'ответ конкурса содержит условие квалификации',
    );
  });
});
