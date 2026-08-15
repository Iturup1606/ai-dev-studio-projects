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

  it('до 13 уровня замок дороже по времени обычного здания в пять раз', () => {
    // Допуск в пару секунд: замок округляет произведение целиком, а здание —
    // до умножения на 5. Это разный порядок округления, а не разная формула.
    for (const lvl of [1, 5, 11, 13]) {
      const diff = Math.abs(castleUpgradeDuration(lvl) - 5 * buildingUpgradeDuration(lvl));
      assert.ok(diff <= 5, `уровень ${lvl}: расхождение ${diff}с`);
    }
  });

  /**
   * 2.0.9: после 13-го уровня у замка СВОЯ, более пологая кривая (1.25 против
   * 1.45 у зданий). На общей кривой лестница замка 13→20 занимала 33 дня при
   * сезоне в 30 — отстроить замок было нельзя в принципе.
   */
  it('после 13 уровня замок растёт медленнее зданий и укладывается в сезон', () => {
    // Выше 13-го замок уже НЕ ровно впятеро: своя полоса роста.
    assert.ok(
      castleUpgradeDuration(19) < 5 * buildingUpgradeDuration(19),
      'верх замка должен быть мягче пятикратного',
    );

    const DAY = 86400;
    let total = 0;
    for (let lvl = 1; lvl < 20; lvl += 1) total += castleUpgradeDuration(lvl);
    const days = total / DAY;
    // Сезон 30 дней: полный путь замка обязан помещаться в него с запасом на
    // здания в остальных слотах, но и мгновенным быть не должен.
    assert.ok(days < 24, `замок 1→20 занимает ${days.toFixed(1)} дн — не влезает в сезон`);
    assert.ok(days > 12, `замок 1→20 занимает ${days.toFixed(1)} дн — стал слишком лёгким`);
  });
});
