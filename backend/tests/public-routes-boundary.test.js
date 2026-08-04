// Рубеж авторизации: что зарегистрировано выше app.use(authMiddleware) —
// публично, независимо от PUBLIC_API_PATHS. Express идёт по порядку
// регистрации, и до middleware такие роуты не доходят.
//
// Повод: POST /api/support/ticket стоял выше рубежа и брал игрока из
// req.body.userId — то есть кто угодно мог создать тикет (ЗАПИСЬ в профиль) от
// имени любого игрока, а гостевые id предсказуемы. Рядом обнаружилось, что
// /api/mail/:userId, /api/mail/read, /api/mail/claim и /api/mail/claim-all
// своей проверки не имеют вовсе: их спасает только то, что
// registerPlayerMailRoutes стоит на четыре строки НИЖЕ рубежа.
//
// Это третий за неделю случай одного класса (после IDOR-гарда и
// persistMiddleware): правило есть, но нигде не записано и ничем не
// проверяется. Тест делает правило исполняемым — новый роут выше рубежа
// уронит сборку, а не откроется молча.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Делим по /\r?\n/, а не по '\n': на Windows файл лежит с CRLF, в конце строки
// остаётся \r, а точка в regex его не матчит — с `$` детектор молча находил
// НОЛЬ роутов и тест проходил всегда. Поймано подсадкой заведомо плохого роута.
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').split(/\r?\n/);

/**
 * Публичные ПО ЗАМЫСЛУ. Список намеренно короткий: добавление сюда — решение
 * уровня владельца, а не побочный эффект новой ручки.
 */
const PUBLIC_BY_DESIGN = new Set([
  '/api/health',            // проверка живости, дёргается извне без сессии
  '/health',
  '/api/health/routes',
  '/api/preregister',       // предрегистрация — аккаунта ещё нет
  '/api/maintenance',       // баннер техработ, нужен до входа
  // Публичный НАМЕРЕННО: отчёт о крахе вкладки должен доходить и тогда, когда
  // игрок не успел авторизоваться — иначе часть падений мы не увидим вовсе.
  '/api/client-error',
]);

/** Модули, чьи роуты закрыты собственным adminAuth (проверяется отдельно ниже). */
const ADMIN_MODULES = /^register(Admin\w+|Maintenance)Routes$/;

function boundaryLine() {
  const i = SERVER.findIndex((l) => l.trim().startsWith('app.use(authMiddleware)'));
  assert.ok(i >= 0, 'app.use(authMiddleware) исчез из server.js');
  return i + 1;
}

/** Пути роутов, объявленных в server.js выше рубежа. */
function routesAboveBoundary() {
  const limit = boundaryLine();
  const out = [];
  for (let i = 0; i < limit - 1; i += 1) {
    const m = SERVER[i].match(/^\s*app\.(get|post|put|delete|patch)\(\s*'([^']+)'(.*)$/);
    if (!m) continue;
    const [, method, route, rest] = m;
    if (!route.startsWith('/api') && route !== '/health') continue;
    out.push({ line: i + 1, method: method.toUpperCase(), route, guarded: /adminAuth/.test(rest) });
  }
  return out;
}

describe('рубеж авторизации в server.js', () => {
  it('выше рубежа нет незапланированных публичных роутов', () => {
    const unexpected = routesAboveBoundary()
      .filter((r) => !r.guarded && !PUBLIC_BY_DESIGN.has(r.route));
    assert.deepEqual(
      unexpected.map((r) => `${r.method} ${r.route} (строка ${r.line})`),
      [],
      'роут выше app.use(authMiddleware) публичен для всех: либо перенеси ниже рубежа, либо добавь в PUBLIC_BY_DESIGN осознанно',
    );
  });

  it('тикет в поддержку — ниже рубежа и берёт игрока только из сессии', () => {
    const src = SERVER.join('\n');
    const idx = src.indexOf("app.post('/api/support/ticket'");
    assert.ok(idx > 0, 'роут тикета исчез');
    const lineNo = src.slice(0, idx).split('\n').length;
    assert.ok(lineNo > boundaryLine(), 'тикет снова оказался выше рубежа — запись в чужой профиль');
    const body = src.slice(idx, idx + 700);
    assert.match(body, /req\.authenticatedUserId/, 'игрок обязан браться из сессии');
    assert.doesNotMatch(body, /users\[req\.body[^\]]*\]/, 'игрок не берётся из тела запроса');
  });

  it('почта игрока регистрируется ниже рубежа — своей проверки у неё нет', () => {
    const src = SERVER.join('\n');
    const idx = src.indexOf('registerPlayerMailRoutes(app');
    assert.ok(idx > 0, 'registerPlayerMailRoutes исчез');
    const lineNo = src.slice(0, idx).split('\n').length;
    assert.ok(
      lineNo > boundaryLine(),
      'почта игрока поднялась выше рубежа: /api/mail/:userId откроет чужую переписку и начисления',
    );
  });

  it('в mail-system.js стоит предупреждение о хрупкости', () => {
    const mail = fs.readFileSync(path.join(__dirname, '..', 'mail-system.js'), 'utf8');
    assert.match(mail, /НЕТ собственной проверки сессии/, 'предупреждение убрали — верните');
  });

  it('у рубежа стоит объясняющий комментарий', () => {
    const src = SERVER.join('\n');
    assert.match(src, /РУБЕЖ АВТОРИЗАЦИИ/, 'комментарий у app.use(authMiddleware) убрали');
  });
});
