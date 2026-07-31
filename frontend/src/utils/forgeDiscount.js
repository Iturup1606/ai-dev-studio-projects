/**
 * Скидка кузницы на крафт — ЕДИНСТВЕННОЕ место на клиенте (1.9.16).
 *
 * Зеркало backend/server.js buildingDiscount: 0% на 1 уровне → 25% на 20-м,
 * промежуточные уровни пропорционально.
 *
 * Почему отдельным модулем: формула была скопирована в двух экранах кузницы, и
 * при снижении потолка (60% → 25%) один из них остался со старой — витрина
 * случайного крафта показывала 952 000, а сервер требовал 1 252 632, и игрок
 * видел «недостаточно камня» при полном кошельке. Теперь копия одна.
 */

export const BUILDING_MAX_LEVEL = 20;
export const BUILDING_MAX_DISCOUNT = 0.25;

export function forgeDiscount(level) {
  const lvl = Math.max(1, Math.min(BUILDING_MAX_LEVEL, Number(level) || 1));
  return ((lvl - 1) / (BUILDING_MAX_LEVEL - 1)) * BUILDING_MAX_DISCOUNT;
}

/** Цена со скидкой — округление такое же, как на сервере (applyCraftCost). */
export function applyForgeDiscount(cost, level) {
  const discount = forgeDiscount(level);
  const out = {};
  for (const [key, value] of Object.entries(cost || {})) {
    out[key] = Math.round(value * (1 - discount));
  }
  return out;
}
