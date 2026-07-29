// Роли админ-доступа + журнал действий (1.8.1).
//
// Зачем: панель умеет выдавать ресурсы, банить, сбрасывать сезон и стирать ВСЕХ
// игроков. Раньше вход был один на всех (полный доступ) и без следов — при
// нескольких админах спор или злоупотребление разобрать нечем.
//
//  • роль подписана В ТОКЕНЕ (подмена в браузере не проходит);
//  • токены старого формата (без роли) продолжают работать как владелец;
//  • analyst — только чтение, support — без разрушающих операций;
//  • журнал не пишет секреты и не роняет операцию при сбое хранилища.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  issueAdminSession, verifyAdminSession, roleAtLeast, ROLES,
} = require('../auth/admin-session');
const { createAdminAudit } = require('../admin-audit');

describe('роли в админ-сессии', () => {
  it('роль зашита в подписанный токен и читается обратно', () => {
    for (const role of [ROLES.OWNER, ROLES.SUPPORT, ROLES.ANALYST]) {
      const session = issueAdminSession(role);
      assert.equal(session.role, role);
      assert.equal(verifyAdminSession(session.token).role, role, `роль ${role} должна вернуться`);
    }
  });

  it('подменённая роль в токене отвергается (подпись не сходится)', () => {
    const { token } = issueAdminSession(ROLES.ANALYST);
    const parts = token.split('.');
    parts[3] = ROLES.OWNER; // аналитик пытается стать владельцем
    assert.equal(verifyAdminSession(parts.join('.')), null, 'подделка не должна проходить');
  });

  it('неизвестная роль при выпуске схлопывается во владельца, при проверке — отвергается', () => {
    assert.equal(issueAdminSession('superuser').role, ROLES.OWNER);
    const { token } = issueAdminSession(ROLES.OWNER);
    const parts = token.split('.');
    parts[3] = 'superuser';
    assert.equal(verifyAdminSession(parts.join('.')), null);
  });

  it('иерархия прав: analyst < support < owner', () => {
    assert.ok(roleAtLeast(ROLES.OWNER, ROLES.SUPPORT), 'владелец может всё, что саппорт');
    assert.ok(roleAtLeast(ROLES.SUPPORT, ROLES.SUPPORT));
    assert.ok(!roleAtLeast(ROLES.SUPPORT, ROLES.OWNER), 'саппорту нельзя владельческое');
    assert.ok(!roleAtLeast(ROLES.ANALYST, ROLES.SUPPORT), 'аналитику нельзя менять данные');
    assert.ok(roleAtLeast(ROLES.ANALYST, ROLES.ANALYST));
  });
});

describe('журнал действий админов', () => {
  const fakeReq = (role = ROLES.OWNER) => ({
    adminRole: role,
    headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' },
    socket: { remoteAddress: '10.0.0.1' },
  });

  it('пишет кто/что/кому и берёт первый IP из x-forwarded-for', async () => {
    const audit = createAdminAudit({ storage: null });
    audit.record(fakeReq(ROLES.SUPPORT), {
      action: 'player.grant',
      target: 'guest_100500',
      meta: { applied: { gold: 1000 }, reason: 'компенсация' },
    });

    const { entries } = await audit.list({ limit: 10 });
    const row = entries.find((e) => e.target === 'guest_100500');
    assert.ok(row, 'запись должна попасть в журнал');
    assert.equal(row.action, 'player.grant');
    assert.equal(row.role, ROLES.SUPPORT);
    assert.equal(row.ip, '203.0.113.9', 'берём клиентский IP, а не адрес прокси');
    assert.equal(row.meta.reason, 'компенсация');
    assert.ok(row.at > 0);
  });

  it('секреты в журнал не попадают', async () => {
    const audit = createAdminAudit({ storage: null });
    audit.record(fakeReq(), {
      action: 'test.secret',
      target: 'u1',
      meta: { key: 'ADMIN_API_KEY_VALUE', password: 'hunter2', token: 'abc', reason: 'ок' },
    });

    const { entries } = await audit.list({ limit: 10 });
    const row = entries.find((e) => e.action === 'test.secret');
    assert.ok(row);
    assert.equal(row.meta.key, undefined, 'ключ не логируем');
    assert.equal(row.meta.password, undefined, 'пароль не логируем');
    assert.equal(row.meta.token, undefined, 'токен не логируем');
    assert.equal(row.meta.reason, 'ок', 'обычные поля остаются');
  });

  it('фильтр по действию и по цели', async () => {
    const audit = createAdminAudit({ storage: null });
    audit.record(fakeReq(), { action: 'player.ban', target: 'guest_1' });
    audit.record(fakeReq(), { action: 'season.reset', target: null });

    const bans = await audit.list({ action: 'ban' });
    assert.ok(bans.entries.every((e) => e.action.includes('ban')), 'фильтр по действию');

    const byTarget = await audit.list({ target: 'guest_1' });
    assert.ok(byTarget.entries.every((e) => (e.target || '').includes('guest_1')), 'фильтр по цели');
  });

  it('сбой хранилища не роняет операцию админа', async () => {
    const brokenStorage = {
      useKv: true,
      getRedis: () => ({ lpush: async () => { throw new Error('KV down'); } }),
    };
    const audit = createAdminAudit({ storage: brokenStorage });
    assert.doesNotThrow(() => audit.record(fakeReq(), { action: 'player.ban', target: 'u9' }));
  });

  it('действие без имени не записывается', async () => {
    const audit = createAdminAudit({ storage: null });
    assert.equal(audit.record(fakeReq(), { target: 'u1' }), null);
  });
});

describe('проводка: журнал и гейты ролей в роутах', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const PLAYERS_SRC = fs.readFileSync(path.join(__dirname, '..', 'admin-players.js'), 'utf8');
  const SERVER_SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const MAIL_SRC = fs.readFileSync(path.join(__dirname, '..', 'mail-system.js'), 'utf8');

  it('разрушающие операции доступны только владельцу', () => {
    for (const route of ['wipe-all', 'season/reset', 'beta/start']) {
      const idx = PLAYERS_SRC.indexOf(route);
      assert.ok(idx > 0, `роут ${route} найден`);
      const decl = PLAYERS_SRC.slice(idx - 120, idx + 120);
      assert.match(decl, /gate\('owner'\)/, `${route} должен быть под ролью владельца`);
    }
  });

  it('выдача и бан закрыты от аналитика (нужен саппорт+)', () => {
    for (const route of ['/grant', '/ban', '/grant-heroes']) {
      const idx = PLAYERS_SRC.indexOf(`:userId${route}'`);
      assert.ok(idx > 0, `роут ${route} найден`);
      assert.match(PLAYERS_SRC.slice(idx, idx + 140), /gate\('support'\)/, `${route} должен требовать саппорта`);
    }
  });

  it('успешные операции пишутся в журнал', () => {
    for (const action of ['player.delete', 'players.wipe_all', 'season.reset', 'beta.start', 'player.grant', 'player.ban', 'player.grant_heroes']) {
      assert.ok(PLAYERS_SRC.includes(`'${action}'`), `действие ${action} должно логироваться`);
    }
    assert.match(MAIL_SRC, /action: 'mail\.send'/, 'рассылка тоже пишется в журнал');
  });

  it('роут журнала зарегистрирован и защищён adminAuth', () => {
    const idx = SERVER_SRC.indexOf("app.get('/api/admin/audit'");
    assert.ok(idx > 0, 'роут /api/admin/audit найден');
    assert.match(SERVER_SRC.slice(idx, idx + 120), /adminAuth/, 'журнал не должен быть публичным');
  });
});
