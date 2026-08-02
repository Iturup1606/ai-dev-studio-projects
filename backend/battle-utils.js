/**
 * Общие опции симуляции боя.
 *
 * 1.9.40: сюда же попадает тактика ультимейта игрока. Она выбирается ДО боя и
 * действует весь бой — живой кнопки в этой архитектуре быть не может, бой
 * считается целиком за один серверный вызов (см. ultimate-tactics.js).
 */
const { normalizeTactic } = require('./ultimate-tactics');

function battleSimOpts(session, extra = {}, user = null) {
  const opts = session?.seed ? { seed: session.seed } : {};
  const tactic = user ? { ultimateTactic: normalizeTactic(user.ultimateTactic) } : {};
  return { ...opts, ...tactic, ...extra };
}

module.exports = { battleSimOpts };
