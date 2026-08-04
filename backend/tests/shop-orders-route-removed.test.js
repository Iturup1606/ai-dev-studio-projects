// Заказы читаются ТОЛЬКО через /api/real-shop/my-orders, где userId берётся из
// сессии. Роут-ровесник GET /api/real-shop/orders/:userId (1.4.2) удалён в
// 1.9.55: его никто ни разу не вызвал (UI ходит в my-orders, в логах Vercel
// обращений нет).
//
// Дырой он не был — центральный гард app.param('userId') в server.js отвечает
// 403 FORBIDDEN_USER_MISMATCH на чужой id, проверено на проде. Но роут, который
// читает чужие заказы по id из пути, держится на этом гарде целиком: снимут
// гард или добавят путь в PUBLIC_API_PATHS — и утечка появится молча. Меньше
// поверхности на денежном контуре — меньше поводов.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const BACKEND = path.join(__dirname, '..');

function sourceFiles(dir = BACKEND, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'tests' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(full, acc);
    else if (entry.name.endsWith('.js')) acc.push(full);
  }
  return acc;
}

describe('заказы читаются только через сессию', () => {
  it('роут /api/real-shop/orders/:userId нигде не зарегистрирован', () => {
    const offenders = [];
    for (const file of sourceFiles()) {
      const src = fs.readFileSync(file, 'utf8');
      // Именно регистрация роута, а не упоминание в комментарии.
      const re = /app\.(get|post|put|delete|patch)\(\s*['"`]\/api\/real-shop\/orders\/:userId['"`]/;
      if (re.test(src)) offenders.push(path.relative(BACKEND, file));
    }
    assert.deepEqual(offenders, [], `роут вернулся в: ${offenders.join(', ')}`);
  });

  it('my-orders на месте и берёт userId из сессии, а не из параметров', () => {
    const src = fs.readFileSync(path.join(BACKEND, 'shop-routes.js'), 'utf8');
    const start = src.indexOf("app.get('/api/real-shop/my-orders'");
    assert.ok(start > 0, 'роут my-orders исчез');
    const body = src.slice(start, start + 400);
    assert.match(body, /req\.authenticatedUserId/, 'my-orders обязан брать userId из сессии');
    assert.doesNotMatch(body, /req\.params\.userId|req\.query\.userId/, 'userId в my-orders не берётся из запроса');
  });
});
