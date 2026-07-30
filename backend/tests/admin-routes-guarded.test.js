// Каждая админ-ручка обязана быть за adminAuth, разрушающая — ещё и за ролью.
//
// Повод: у рассылки слой авторизации не был покрыт ничем — тесты подставляли
// `adminAuth: (req,res,next) => next()`, а на проде она падала именно на нём
// (401 ADMIN_SESSION_REQUIRED). Сами по себе заглушки в тестах логики нормальны:
// проверять токен и CSRF на каждой ручке смысла нет, это делает
// admin-session.test.js. Но тогда нужен статический контракт: ни одна ручка
// /api/admin/* не должна появиться БЕЗ охраны — заглушка такую ошибку не поймает
// никогда, потому что в тесте охрана всегда пропускает.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const BACKEND = path.join(__dirname, '..');

/** Все .js бэкенда, кроме тестов и зависимостей. */
function sourceFiles(dir = BACKEND, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'tests' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(full, acc);
    else if (entry.name.endsWith('.js')) acc.push(full);
  }
  return acc;
}

// Публичны по замыслу: логин принимает ключ (за rate-limit'ом), logout снимает
// куки, session — проба живой сессии для панели после перезагрузки страницы.
const PUBLIC_BY_DESIGN = new Set([
  '/api/admin/login',
  '/api/admin/logout',
  '/api/admin/session',
]);

// Разрушающее и денежное: одного adminAuth мало, нужна роль.
const NEEDS_ROLE_GATE = [
  '/api/admin/players/wipe-all',
  '/api/admin/season/reset',
  '/api/admin/alliances/:id/disband',
  '/api/admin/alliances/:id/transfer',
];

function adminRoutes() {
  const found = [];
  for (const file of sourceFiles()) {
    const src = fs.readFileSync(file, 'utf8');
    const re = /app\.(get|post|put|patch|delete)\(\s*'(\/api\/admin\/[^']*)'([^\n]*)/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      found.push({
        file: path.relative(BACKEND, file),
        method: m[1].toUpperCase(),
        route: m[2],
        line: src.slice(0, m.index).split('\n').length,
        rest: m[3],
      });
    }
  }
  return found;
}

describe('охрана админ-роутов', () => {
  const routes = adminRoutes();

  it('роуты вообще найдены (иначе тест бесполезен)', () => {
    assert.ok(routes.length >= 20, `найдено ${routes.length} админ-роутов`);
  });

  it('каждая ручка /api/admin/* стоит за adminAuth', () => {
    const unguarded = routes
      .filter((r) => !PUBLIC_BY_DESIGN.has(r.route))
      .filter((r) => !r.rest.includes('adminAuth'));
    assert.deepEqual(
      unguarded.map((r) => `${r.method} ${r.route} (${r.file}:${r.line})`),
      [],
      'админ-ручка без adminAuth',
    );
  });

  it('публичные исключения — ровно логин, логаут и проба сессии', () => {
    const publicOnes = routes.filter((r) => !r.rest.includes('adminAuth')).map((r) => r.route);
    assert.deepEqual([...new Set(publicOnes)].sort(), [...PUBLIC_BY_DESIGN].sort());
  });

  it('логин закрыт rate-limit’ом (иначе ключ можно брутфорсить)', () => {
    const login = routes.find((r) => r.route === '/api/admin/login');
    assert.ok(login, 'роут логина найден');
    assert.match(login.rest, /authRateLimitMiddleware\(\)/);
  });

  it('разрушающие операции требуют роль, а не только сессию', () => {
    for (const route of NEEDS_ROLE_GATE) {
      const entry = routes.find((r) => r.route === route);
      assert.ok(entry, `роут ${route} найден`);
      assert.match(
        entry.rest,
        /gate\(|requireRole\(/,
        `${route} должен быть за ролевым гейтом, а не только за adminAuth`,
      );
    }
  });

  it('/api/debug и /api/dev закрыты admin-ключом целиком', () => {
    const src = fs.readFileSync(path.join(BACKEND, 'anti-cheat', 'index.js'), 'utf8');
    assert.match(src, /app\.use\('\/api\/debug', adminAuth\)/);
    assert.match(src, /app\.use\('\/api\/dev', adminAuth\)/);
  });
});

describe('где авторизация проверена поведением, а не только статикой', () => {
  // Заглушка adminAuth в тестах логики — нормально, но хотя бы один сквозной
  // тест на настоящей связке (логин → кука → CSRF → ручка) должен быть, иначе
  // разрыв между «логика работает» и «до логики не доходит» никто не заметит.
  it('есть сквозной тест рассылки через настоящий adminAuth', () => {
    const e2e = fs.readFileSync(path.join(__dirname, 'admin-mail-auth-e2e.test.js'), 'utf8');
    assert.match(e2e, /adminAuth, \/\/ НАСТОЯЩИЙ, не заглушка/);
    assert.match(e2e, /ADMIN_SESSION_REQUIRED/);
    assert.match(e2e, /ADMIN_CSRF_INVALID/);
  });

  it('есть сквозной тест security-роутов через настоящий adminAuth', () => {
    const readers = fs.readFileSync(path.join(__dirname, 'security-log-readers.test.js'), 'utf8');
    assert.match(readers, /registerAntiCheat\(app, \{/, 'роуты поднимаются настоящим регистратором');
    assert.match(readers, /без админ-ключа не отдаётся/);
  });

  it('слой сессии и CSRF покрыт отдельно', () => {
    const session = fs.readFileSync(path.join(__dirname, 'admin-session.test.js'), 'utf8');
    for (const expectation of [
      'a request with no cookie is 401',
      'an unsafe method without the CSRF header is 403',
      'rejects an expired token',
      'a player session token cannot be verified as an admin token',
    ]) {
      assert.ok(session.includes(expectation), `нет проверки: ${expectation}`);
    }
  });
});
