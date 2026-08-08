// Тайминги замка в окне подтверждения (1.9.82).
//
// Симптом со скриншота: замок 11 уровня, окно обещает «Build time: 1h 40m», а
// таймер на стройке идёт 11:36:37. Причина — замка не было в
// publicBuildingUpgrades, клиент не получал durationSec и падал на СВОЮ
// запасную формулу `300 × 1.35^(ур−1)`. Она давала ровно 1ч 40м.
//
// Это третий случай одной и той же болезни в проекте (лесопилка, бонусы замка,
// цена ускорения) — вторая реализация формулы на клиенте. Поэтому тест держит
// не только число, но и отсутствие запасного расчёта в интерфейсе.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { castleUpgradeDuration, buildingUpgradeDuration } = require('../build-time');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('окно подтверждения показывает настоящее время замка', () => {
  it('замок 11 уровня строится 11ч 36м 37с — как на таймере, а не 1ч 40м', () => {
    assert.equal(castleUpgradeDuration(11), 41797);
    // Старая клиентская подстраховка, из-за которой окно врало.
    const staleFallback = Math.round(300 * 1.35 ** 10);
    assert.equal(staleFallback, 6032, 'та самая «1ч 40м»');
    assert.ok(
      castleUpgradeDuration(11) / staleFallback > 6,
      'расхождение было почти семикратным — такое молча пропускать нельзя',
    );
  });

  it('сервер отдаёт длительность замка в publicState', () => {
    const src = read('server.js');
    assert.match(src, /castleUpgrade: publicCastleUpgrade\(user\)/, 'поле уходит клиенту');
    const fn = src.slice(src.indexOf('function publicCastleUpgrade'));
    const body = fn.slice(0, fn.indexOf('\nfunction ', 10));
    assert.match(body, /castleUpgradeDuration\(lvl\)/, 'той же функцией, что и роут');
  });

  it('окно и роут считают время замка ОДИНАКОВО', () => {
    // Роут не применяет скидку стройки к замку. Окно обязано повторять роут,
    // иначе вместо одного расхождения появится другое.
    const route = read('routes/buildings.js');
    assert.match(route, /const duration = castleUpgradeDuration\(lvl\);/);
    const server = read('server.js');
    const fn = server.slice(server.indexOf('function publicCastleUpgrade'));
    const body = fn.slice(0, fn.indexOf('\nfunction ', 10));
    assert.doesNotMatch(body, /discount/i, 'скидка не применяется — как в роуте');
  });

  it('в интерфейсе больше нет своей формулы времени постройки', () => {
    const ui = read('../frontend/src/components/IsoTownMap.jsx');
    assert.doesNotMatch(ui, /Math\.pow\(1\.35/, 'запасной расчёт удалён');
    assert.match(ui, /buildUpgradeMapMsgNoTime/, 'без данных срок не называется вовсе');
  });

  it('замок дороже по времени обычного здания в пять раз', () => {
    // Допуск в пару секунд: замок округляет произведение целиком, а здание —
    // до умножения на 5. Это разный порядок округления, а не разная формула.
    for (const lvl of [1, 5, 11, 20]) {
      const diff = Math.abs(castleUpgradeDuration(lvl) - 5 * buildingUpgradeDuration(lvl));
      assert.ok(diff <= 5, `уровень ${lvl}: расхождение ${diff}с`);
    }
  });
});
