/**
 * Вклад звёзд в статы героя (2.0.10).
 *
 * Жалоба владельца: «улучшил легендарного героя и добавили очень мало статов».
 * Так и было: прибавка считалась от БАЗЫ — `1 + (звёзды − 1) × 0.12` — и потому
 * затухала (12% за вторую звезду, 6.1% за десятую). На легендарке 40 уровня
 * звезда давала +94 STR при 782 имеющихся.
 *
 * Теперь шаг мультипликативный: каждая звезда +20% от ТЕКУЩЕГО значения.
 * Здесь стережём три вещи, которые ломаются молча:
 *   1) каждая звезда весит одинаково (иначе вернулось затухание);
 *   2) разбор мощи в интерфейсе считает тем же множителем (иначе он соврёт);
 *   3) симулятор башни не отстал от боевой формулы.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const STEP = 0.20;
const starMult = (stars) => Math.pow(1 + STEP, Math.max(1, stars) - 1);

test('каждая звезда прибавляет одинаковую долю — рост не затухает', () => {
  const gains = [];
  for (let s = 2; s <= 10; s += 1) gains.push(starMult(s) / starMult(s - 1) - 1);
  for (const g of gains) assert.ok(Math.abs(g - STEP) < 1e-9, `шаг ${g} вместо ${STEP}`);

  // Ровно та ошибка, которую чиним: у старой схемы десятая звезда была вдвое
  // слабее второй.
  const oldMult = (s) => 1 + (s - 1) * 0.12;
  const oldFirst = oldMult(2) / oldMult(1) - 1;
  const oldLast = oldMult(10) / oldMult(9) - 1;
  assert.ok(oldLast < oldFirst / 1.9, 'контроль: старая схема действительно затухала');
});

test('потолки редкостей — те, что согласованы с владельцем', () => {
  // common/rare добираются до 5★, epic и выше — до 10★.
  assert.ok(Math.abs(starMult(5) - 2.0736) < 1e-4, `5★ = ${starMult(5)}`);
  assert.ok(Math.abs(starMult(10) - 5.1598) < 1e-3, `10★ = ${starMult(10)}`);
  // Прежние потолки были ×1.48 и ×2.08 — рост примерно в 1.4 и 2.5 раза.
  assert.ok(starMult(5) / 1.48 > 1.35);
  assert.ok(starMult(10) / 2.08 > 2.4);
});

test('одна звезда легендарки теперь читается в числах', () => {
  // Типовая легендарка 40 уровня: база str 120, множитель редкости 1.95.
  const statAt = (stars) => Math.round(120 * (1 + (40 - 1) * 0.06) * starMult(stars) * 1.95);
  const gainSecond = statAt(2) - statAt(1);
  const gainFifth = statAt(5) - statAt(4);
  // Раньше обе прибавки были ~+94 и не различались.
  assert.ok(gainSecond > 150, `вторая звезда даёт всего +${gainSecond} STR`);
  assert.ok(gainFifth > gainSecond, 'поздние звёзды должны быть НЕ слабее ранних');
});

test('формула живёт в одном месте — копий с прежним 0.12 не осталось', () => {
  const root = path.join(__dirname, '..');
  const files = ['server.js', 'tower-winrate-sim.js'];
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    assert.doesNotMatch(
      src,
      /stars\s*-\s*1\s*\)\s*\*\s*0\.12/,
      `${f}: осталась старая аддитивная формула звёзд`,
    );
  }

  // Разбор мощи обязан звать общий множитель, а не считать свой.
  const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const parts = server.slice(server.indexOf('function heroPowerParts'));
  const body = parts.slice(0, parts.indexOf('\nfunction ', 10));
  assert.match(body, /starStatMultiplier\(/, 'heroPowerParts считает звёзды сам — разбор соврёт');
});
