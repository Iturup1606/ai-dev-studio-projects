/**
 * Ежедневные награды за вход (2.0.12).
 *
 * Жалоба игрока: «после первой недели награды не обновляются». Сервер считал
 * верно — ломался показ: модалка сравнивала день таблицы напрямую с
 * `loginStreak`, а тот с 1.9.40 не сбрасывается на седьмом дне. С восьмого дня
 * ни одна ячейка не была «сегодня», а все семь получали галочку «пройдено»,
 * и календарь выглядел застывшим.
 *
 * Второе: на седьмой день добавлены две карты призыва (решение владельца).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DAILY_REWARDS } = require('../daily-quests');
const { streakMultiplier, cycleDay } = require('../daily-streak');

test('седьмой день недели даёт две карты призыва', () => {
  const day7 = DAILY_REWARDS.find((d) => d.day === 7);
  assert.equal(day7.summonCards, 2, 'карты призыва пропали из вершины недели');
  for (const d of DAILY_REWARDS.filter((x) => x.day !== 7)) {
    assert.ok(!d.summonCards, `день ${d.day}: карты должны быть только на седьмой день`);
  }
});

test('карты выдаются фиксированно, ресурсы — с множителем серии', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'quests.js'), 'utf8');
  const claim = src.slice(src.indexOf("app.post('/api/daily/claim'"));
  const body = claim.slice(0, claim.indexOf('\n  });'));
  assert.match(body, /summonCards: base\.summonCards/, 'карты не выдаются вовсе');
  assert.doesNotMatch(body, /summonCards[^\n]*streakMult/, 'карты умножаются на серию — на длинной серии их станет 4');
});

test('таблица наград продолжается по кругу, а серия — нет', () => {
  // Ровно это расхождение и ломало показ: серия растёт бесконечно, а таблица
  // семидневная, поэтому день недели надо считать, а не сравнивать напрямую.
  assert.equal(cycleDay(8), 1, 'восьмой день серии — первый день таблицы');
  assert.equal(cycleDay(14), 7);
  assert.equal(cycleDay(15), 1);
  // Награда за один и тот же день недели растёт с длиной серии.
  assert.ok(streakMultiplier(14) > streakMultiplier(7), 'вторая неделя не даёт прибавки');
  assert.ok(streakMultiplier(21) > streakMultiplier(14), 'третья неделя не даёт прибавки');
});

test('интерфейс считает день недели, а не сравнивает со счётчиком серии', () => {
  const modal = fs.readFileSync(
    path.join(__dirname, '..', '..', 'frontend', 'src', 'components', 'DailyLoginModal.jsx'), 'utf8',
  );
  assert.match(modal, /const cycleDay = \(\(days - 1\) % 7\) \+ 1;/, 'модалка не приводит серию к дню недели');
  assert.doesNotMatch(modal, /d\.day === streak/, 'вернулось прямое сравнение со счётчиком серии');
  assert.doesNotMatch(modal, /d\.day < streak/, 'вернулась пометка «пройдено» по счётчику серии');
});
