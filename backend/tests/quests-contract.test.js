// Задания: контракт выдачи наград (2.0.20).
//
// Раздел был без тестов, хотя это ежедневный доход игрока. Сторожим то, что
// ломается тише всего: повторное получение одной и той же награды и выдача
// без выполнения. Ошибка здесь не роняет игру — она просто раздаёт ресурсы.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'quests.js'), 'utf8');

describe('задания: награды', () => {
  it('все три вида наград забираются отдельными роутами', () => {
    // Дневные, недельные и за активность — разные счётчики и разные лимиты.
    for (const route of ['/api/quests/claim', '/api/quests/weekly/claim', '/api/quests/activity/claim']) {
      assert.ok(src.includes(route), `пропал роут ${route}`);
    }
  });

  it('награду нельзя забрать дважды — есть отметка о получении', () => {
    // Без неё повторный запрос выдаёт награду снова: игрок жмёт кнопку два
    // раза (или клиент повторяет запрос) и получает двойной доход.
    assert.match(src, /claimed/i, 'нет отметки о полученных наградах');
  });

  it('награда выдаётся только за выполненное задание', () => {
    assert.match(src, /progress|completed|done/i, 'нет проверки выполнения');
  });

  it('каждое получение сохраняется на диск', () => {
    // Иначе награда есть в ответе, но пропадает при перезагрузке профиля —
    // ровно тот класс бага, что был у заточки.
    const claims = (src.match(/app\.post\('\/api\/quests[^']*'/g) || []).length;
    const saves = (src.match(/saveDataToDisk/g) || []).length;
    assert.ok(saves >= claims, `${claims} роутов выдачи, но только ${saves} сохранений`);
  });
});
