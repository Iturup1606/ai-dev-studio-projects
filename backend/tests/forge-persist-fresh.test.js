// Заточка не должна пропадать после обновления страницы (2.0.20).
//
// Жалоба игрока @nobrakes: «заточил вещи, вернулся — уровни ковки сбросились в
// ноль, ресурсы не вернулись, мощь падала на каждом обновлении».
//
// Причина была не в самой заточке: она сохранялась исправно. Профиль для GET
// брался из ПАМЯТИ инстанса, а заточка уходила в хранилище с другого — и
// следующий запрос отдавал снимок ДО заточки. Сторожим оба конца: и запись
// уровня, и то, что читающие роуты берут профиль свежим.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

describe('заточка переживает перезагрузку профиля', () => {
  it('роут заточки пишет уровень ЭКЗЕМПЛЯРА и сохраняет профиль', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'craft.js'), 'utf8');
    const route = src.slice(src.indexOf("app.post('/api/craft/forge'"));
    const body = route.slice(0, route.indexOf('\n  });'));
    assert.match(body, /user\.forgeLevels\[itemId\] = roll\.newLevel/, 'уровень ковки не записывается');
    assert.match(body, /await saveDataToDisk\(user\.id\)/, 'профиль не сохраняется после заточки');
  });

  it('роуты, отдающие профиль, читают его СВЕЖИМ, а не из памяти инстанса', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.match(src, /const returnsProfile = path\.startsWith\('\/api\/user\/'\)/,
      'список профильных роутов пропал — GET снова отдаст устаревший снимок');
    assert.match(src, /findUser\(uid, \{ fresh: mutating \|\| returnsProfile \}\)/,
      'профиль снова читается из памяти инстанса');
  });

  it('уровень ковки принадлежит экземпляру и доезжает до боевого бонуса', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    // Ключ — uid экземпляра, а не рецепт: две одинаковые вещи точатся порознь.
    assert.match(src, /user\.forgeLevels\?\.\[id\] \|\| 0/, 'бонус вещи перестал читать уровень ковки');
    assert.match(src, /forgeBonusFromBase\(/, 'заточка не входит в боевой бонус предмета');
  });
});
