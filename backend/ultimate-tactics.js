/**
 * Тактика ультимейта (1.9.40).
 *
 * ЗАЧЕМ И ПОЧЕМУ ИМЕННО ТАК. В аудите предлагалось сделать ультимейт ручным:
 * навык копится и ждёт нажатия игрока. Реализовать это буквально нельзя без
 * переписывания боя: simulateBattle считает бой ЦЕЛИКОМ за один серверный
 * вызов и возвращает готовый лог, а клиент его лишь проигрывает. Живая кнопка
 * требует пораундового протокола «сервер спросил — игрок ответил», а это
 * ломает две вещи, на которых стоит игра: детерминизм симуляции и защиту от
 * читов (хеш боевого лога, реплей запросов).
 *
 * Поэтому решение принимается ДО боя и действует весь бой. Игрок выбирает не
 * момент нажатия, а ПРАВИЛО, по которому его отряд тратит ярость. Это тот же
 * тактический выбор, только в формате, который держит автобой.
 *
 * У каждой тактики есть цена — иначе выбор снова стал бы декорацией:
 *
 *   asap     — бьёт сразу, как накопилось. Надёжно, но ультимейт часто уходит
 *              в цель, которая и так умирала.
 *   finisher — копит, пока у врага не останется меньше половины здоровья.
 *              Добивает наверняка, но в затяжном бою ярость простаивает.
 *   crowd    — ждёт, пока живых врагов будет двое и больше. Максимум пользы от
 *              урона по площади, но против одиночного босса не сработает
 *              никогда, и это осознанный размен.
 */

const TACTICS = ['asap', 'finisher', 'crowd'];
const DEFAULT_TACTIC = 'asap';

/** Порог «добивания» для тактики finisher. */
const FINISHER_HP_PCT = 0.5;
/** Сколько живых врагов нужно тактике crowd. */
const CROWD_MIN_ENEMIES = 2;

/**
 * Сколько раундов боец готов копить, прежде чем ударить всё равно.
 * Без предохранителя ярость могла бы не потратиться за весь бой, и тактика
 * превращалась бы в «ультимейта нет».
 */
const HOLD_PATIENCE_ROUNDS = 4;

function normalizeTactic(value) {
  const v = String(value || '').toLowerCase();
  return TACTICS.includes(v) ? v : DEFAULT_TACTIC;
}

/**
 * Пора ли тратить накопленную ярость.
 *
 * @param {string} tactic     выбранная тактика
 * @param {object[]} enemies  живые враги
 * @param {number} heldRounds сколько раундов боец уже копит сверх готовности
 * @returns {boolean}
 */
function shouldUseUltimate(tactic, enemies, heldRounds = 0) {
  const live = (enemies || []).filter((e) => e && e.curHp > 0);
  if (!live.length) return false;
  // Терпение кончилось — бьём, что бы ни было выбрано.
  if (heldRounds >= HOLD_PATIENCE_ROUNDS) return true;

  switch (normalizeTactic(tactic)) {
    case 'finisher':
      return live.some((e) => (e.curHp / Math.max(1, e.maxHp || e.curHp)) <= FINISHER_HP_PCT);
    case 'crowd':
      return live.length >= CROWD_MIN_ENEMIES;
    case 'asap':
    default:
      return true;
  }
}

/** Описание тактик для интерфейса (тексты локализуются по ключу). */
function publicTactics(current) {
  return {
    current: normalizeTactic(current),
    options: TACTICS.map((id) => ({ id })),
    finisherHpPct: Math.round(FINISHER_HP_PCT * 100),
    crowdMinEnemies: CROWD_MIN_ENEMIES,
    patienceRounds: HOLD_PATIENCE_ROUNDS,
  };
}

module.exports = {
  TACTICS,
  DEFAULT_TACTIC,
  FINISHER_HP_PCT,
  CROWD_MIN_ENEMIES,
  HOLD_PATIENCE_ROUNDS,
  normalizeTactic,
  shouldUseUltimate,
  publicTactics,
};
