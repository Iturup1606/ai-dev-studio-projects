/**
 * Строгая валидация чисел из клиентского ввода.
 *
 * Math.floor(clientValue) без проверки пропускает NaN/Infinity дальше по
 * логике: сравнения с NaN всегда false → проверки баланса «проходят», а в
 * профиль пишется NaN (в KV уезжает как null) — порча баланса, материалов,
 * статистики альянса одним запросом. Все мутирующие роуты с числами из
 * req.body должны прогонять их через parseBoundedInt и отвечать 400.
 */

/**
 * Строгое целое в диапазоне или null.
 * Принимает числа и числовые строки ('5' → 5); дробные, NaN, Infinity,
 * строки-мусор, значения вне [min, max] → null (роут отвечает 400).
 *
 * @param {*} value — сырое значение из req.body
 * @param {{ min?: number, max?: number }} bounds
 * @returns {number|null}
 */
function parseBoundedInt(value, { min = 1, max = 10000 } = {}) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return null;
  if (n < min || n > max) return null;
  return n;
}

module.exports = { parseBoundedInt };
