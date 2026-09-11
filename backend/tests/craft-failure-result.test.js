// БАГ 6: крафт легендарного оружия с камнем (шанс 75%) — ресурсы списались,
// предмет не выдан, сообщения об ошибке нет.
//
// Корневые причины закрыты в ab6093ba (проверка камня до списаний, requestId
// на попытку, сообщение при idempotentReplay, questProgress под try/catch).
// Здесь — контракт, чтобы регрессия не вернулась молча:
//
// 1. Провал ролла — это ОТВЕТ (failed:true + chance + costPaid), а не тишина:
//    ресурсы сгорают по правилам, но игрок обязан об этом узнать.
// 2. markResult вызывается на ОБЕИХ ветках (провал и успех) ДО saveDataToDisk:
//    потерянный HTTP-ответ + повторный клик с тем же requestId = replay
//    сохранённого результата, а не второе списание за тот же крафт.
// 3. Отказ grantEquipmentItem (рюкзак на пределе) не глотается — 400 с текстом
//    ошибки, а не 200 без предмета.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function routeChunk(routePath, size = 6800) {
  const idx = SRC.indexOf(`app.post('${routePath}'`);
  assert.ok(idx > 0, `${routePath}: роут должен существовать`);
  return SRC.slice(idx, idx + size);
}

for (const routePath of ['/api/equipment/craft', '/api/equipment/craft-random']) {
  describe(`БАГ 6: ${routePath}`, () => {
    const route = routeChunk(routePath);

    it('провал ролла возвращает failed:true с шансом и уплаченной ценой', () => {
      assert.match(route, /failed: true/, 'провал обязан быть помечен в ответе — иначе фронт молчит');
      assert.match(route, /chance: craftChance/, 'игроку показывают, какой был шанс');
      assert.match(route, /costPaid: cost/, 'игроку показывают, что именно сгорело');
    });

    it('успешный ролл выдаёт предмет через grantEquipmentItem и помечает failed:false', () => {
      assert.match(route, /grantEquipmentItem\(user, recipe\)/);
      assert.match(route, /failed: false/);
    });

    it('markResult стоит на обеих ветках ДО saveDataToDisk (replay потерянного ответа)', () => {
      const marks = [...route.matchAll(/markResult\(/g)].map((m) => m.index);
      assert.ok(marks.length >= 2, `markResult должен быть и на провале, и на успехе (нашли ${marks.length})`);
      for (const markIdx of marks) {
        const saveIdx = route.indexOf('await saveDataToDisk()', markIdx);
        assert.ok(saveIdx > markIdx, 'результат кэшируется до сохранения — в то же сохранение, что и выдача');
      }
    });

    it('отказ выдачи предмета не глотается — 400 с текстом ошибки', () => {
      assert.match(
        route,
        /if \(!granted\.ok\) return \{ status: 400, body: \{ error: granted\.error \} \}/,
        'выдача упала — игрок получает ошибку, а не 200 без предмета',
      );
    });

    it('шанс крафта считается с учётом камня верной руки и уровня кузницы', () => {
      assert.match(route, /gearCraftChance\(recipe, \{ luckStones: wantStone \? 1 : 0, forgeLevel: user\.buildings\?\.kuznitsa\?\.level \|\| 1 \}\)/);
    });

    it('камень сгорает при любом исходе — списание до ролла', () => {
      const stonePay = route.indexOf('payMaterials(user, { [LUCK_STONE_ID]: 1 })');
      const roll = route.indexOf('Math.random() >= craftChance');
      assert.ok(stonePay > 0 && roll > 0, 'обе метки должны быть в роуте');
      assert.ok(stonePay < roll, 'камень списывается до броска — при провале он тоже сгорает');
    });
  });
}
