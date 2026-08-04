// Удаление обращения игрока и лимит на публичный приём отчётов о крахах.
//
// Удаление чужой переписки — разрушающее действие: точечное по ticketId (массовое
// по игроку не заводим, снести не то слишком легко), за adminAuth + ролью, и
// обязано оставлять след в журнале админа.
//
// Лимит: /api/client-error публичен намеренно (ловим крахи до авторизации), а
// общий rateLimitMiddleware стоит НИЖЕ рубежа авторизации и сюда не достаёт.
// Буфер отчётов всего на 50 — без своего лимита полсотни запросов снаружи
// вытеснили бы настоящие отчёты.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
// split по /\r?\n/: файл лежит с CRLF, и regex с $ иначе не совпадает.
const LINES = SERVER.split(/\r?\n/);
const lineOf = (needle) => {
  const i = LINES.findIndex((l) => l.includes(needle));
  assert.ok(i >= 0, `не найдено в server.js: ${needle}`);
  return i + 1;
};

describe('удаление обращения игрока', () => {
  it('роут точечный: по userId И ticketId', () => {
    assert.match(SERVER, /app\.delete\('\/api\/admin\/tickets\/:userId\/:ticketId'/);
  });

  it('массового удаления по игроку нет', () => {
    assert.doesNotMatch(
      SERVER,
      /app\.delete\('\/api\/admin\/tickets\/:userId'/,
      'массовое удаление обращений заводить нельзя — восстановить нечем',
    );
  });

  it('закрыт adminAuth и ролью поддержки', () => {
    const start = SERVER.indexOf("app.delete('/api/admin/tickets/:userId/:ticketId'");
    const head = SERVER.slice(start, start + 200);
    assert.match(head, /adminAuth/, 'роут удаления обязан быть за adminAuth');
    assert.match(head, /requireRole\(ROLES\.SUPPORT\)/, 'разрушающее действие — за ролью');
  });

  it('оставляет след в журнале админа', () => {
    const start = SERVER.indexOf("app.delete('/api/admin/tickets/:userId/:ticketId'");
    const body = SERVER.slice(start, start + 1200);
    assert.match(body, /adminAudit\.record/, 'удаление обращения обязано попадать в аудит');
    assert.match(body, /action:\s*'ticket\.delete'/);
    assert.match(body, /ticketId/, 'в журнале должен быть виден конкретный тикет');
  });

  it('сохраняет профиль после удаления', () => {
    const start = SERVER.indexOf("app.delete('/api/admin/tickets/:userId/:ticketId'");
    const body = SERVER.slice(start, start + 1200);
    assert.match(body, /await saveDataToDisk\(user\.id\)/);
  });
});

describe('лимит на приём отчётов о крахах', () => {
  it('у публичного приёма есть свой лимит по IP', () => {
    const start = SERVER.indexOf("app.post('/api/client-error'");
    const body = SERVER.slice(start, start + 700);
    assert.match(body, /checkRateLimit/, 'публичный путь без лимита забивается за полсотни запросов');
    assert.match(body, /429/, 'превышение лимита обязано отвечать 429');
  });

  it('лимит применяется ДО записи в буфер', () => {
    const start = SERVER.indexOf("app.post('/api/client-error'");
    const body = SERVER.slice(start, start + 900);
    const limitAt = body.indexOf('checkRateLimit');
    const pushAt = body.indexOf('clientErrorLog.push');
    assert.ok(limitAt > 0 && pushAt > 0, 'не нашёл обе точки в обработчике');
    assert.ok(limitAt < pushAt, 'проверка лимита должна стоять до записи, иначе буфер всё равно вытесняется');
  });

  it('приём отчётов остаётся выше рубежа авторизации', () => {
    // Иначе потеряем крахи до входа — ради этого путь и оставлен публичным.
    assert.ok(
      lineOf("app.post('/api/client-error'") < lineOf('app.use(authMiddleware)'),
      'client-error ушёл под авторизацию — крахи до входа перестанут доходить',
    );
  });
});
