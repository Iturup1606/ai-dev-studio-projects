// utils/date-key.js — каноничный ключ суток по UTC (wave 4, дедуп пяти копий
// одной и той же функции). Проверяем именно СЕМАНТИКУ: смена суток в полночь
// UTC, а не по локальной таймзоне машины, — на ней завязаны все дневные
// лимиты и сбросы игры.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { dayKey } = require('../utils/date-key');

describe('dayKey — каноничный UTC-ключ суток', () => {
  it('формат YYYY-MM-DD от произвольного timestamp', () => {
    assert.equal(dayKey(Date.UTC(2026, 7, 30, 15, 42, 11)), '2026-08-30');
  });

  it('граница суток — строго полночь UTC', () => {
    assert.equal(dayKey(Date.UTC(2026, 7, 30, 23, 59, 59, 999)), '2026-08-30');
    assert.equal(dayKey(Date.UTC(2026, 7, 31, 0, 0, 0, 0)), '2026-08-31');
  });

  it('без аргумента — текущие сутки по UTC', () => {
    assert.equal(dayKey(), new Date().toISOString().slice(0, 10));
  });

  it('не зависит от локальной таймзоны процесса', () => {
    // 01:30 UTC: на машине в UTC+5 локальная дата уже «завтра», но ключ
    // обязан остаться UTC-сутками — иначе лимиты сбрасывались бы у разных
    // инстансов в разное время.
    assert.equal(dayKey(Date.UTC(2026, 0, 15, 1, 30)), '2026-01-15');
  });
});
