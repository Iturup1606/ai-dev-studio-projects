/**
 * Темп боя башни (решение владельца 13.09 после аудита: «все навыки должны
 * работать, бои длиннее»).
 *
 * Замер: у тяжёлого отряда на рубеже бой шёл 2–5 раундов — «Навык» не выходил в
 * 94% боёв, ульта в 48%. Растянуть такой бой запасом HP обеих сторон можно, но
 * растянутый бой — уже другой бой: в длинной схватке навыки героя игрока (шаг
 * уровня 0.40) переигрывают навыки врагов (мягкий шаг), и замер показал сдвиг
 * всей башни — тяжёлый отряд уходил на 50+ этажей дальше, свежий терял этажи,
 * а сложность становилась немонотонной (сильнее босс — чаще растяжка — легче).
 *
 * Поэтому ИСХОД решает обычный бой (как раньше — калибровка башни, коридоры и
 * прогресс тиров не меняются), а ПОКАЗЫВАЕТСЯ растянутая версия той же схватки:
 * бой короче minRounds пересчитывается с запасом HP обеих сторон под target
 * (потолок удара от исходного HP — hitCapOnBaseHp; лечение, DoT и щиты в
 * единицах урона — pctHpEffectScale) на производных сидах, и берётся первый,
 * чей победитель совпал с обычным боем. Не совпал ни один за `tries` —
 * остаётся обычный бой. Всё детерминировано сидом: `pace` в итоге несёт
 * hpScale и сид растянутого боя, повтор с ними даёт тот же лог.
 */
const { simulateBattle } = require('./combat-engine');
const { battleRounds } = require('./pvp-pace');

const TOWER_PACE = {
  minRounds: 12, // короче — показываем растянутую версию
  target: 15,    // под эту длину
  maxMult: 4,    // запас HP не больше ×4
  alpha: 0.8,    // раунды ≈ HP^alpha (как у арены)
  tries: 5,      // попыток растянутого боя на поиск того же исхода
};

/**
 * Запас HP попытки t: первые — полная растяжка, дальше всё мягче (1 − t/tries
 * от прибавки). Короткое поражение сильного отряда в полной растяжке почти
 * всегда становится победой (замер: тяжёлый тир на рубеже), а в мягкой исход
 * сохраняется чаще — бой всё равно длиннее исходного.
 */
function paceScaleAt(full, t) {
  return 1 + (full - 1) * (1 - t / TOWER_PACE.tries);
}

/**
 * Бой башни с темпом. Опции — как у simulateBattle. `simulate` — движок маршрута
 * (тесты подменяют). Итог: результат показанного боя + `pace`
 * { stretched, hpScale, rounds, baseRounds, seed }.
 */
function simulateTowerBattle(teamA, teamB, focusTargetName = null, options = {}, simulate = simulateBattle) {
  const base = simulate(teamA, teamB, focusTargetName, options);
  const baseRounds = battleRounds(base);
  const keepBase = () => {
    base.pace = { stretched: false, hpScale: 1, rounds: baseRounds, baseRounds };
    return base;
  };
  if (!(baseRounds > 0 && baseRounds < TOWER_PACE.minRounds)) return keepBase();
  const full = Math.min(TOWER_PACE.maxMult, (TOWER_PACE.target / baseRounds) ** (1 / TOWER_PACE.alpha));
  if (!(full > 1.05)) return keepBase();
  for (let t = 0; t < TOWER_PACE.tries; t += 1) {
    const hpScale = paceScaleAt(full, t);
    if (!(hpScale > 1.05)) break;
    const seed = options.seed != null ? `${options.seed}~pace${t}` : undefined;
    const r = simulate(teamA, teamB, focusTargetName, {
      ...options, ...(seed != null ? { seed } : {}), hpScale, hitCapOnBaseHp: true,
    });
    if (r.winner === base.winner) {
      r.pace = { stretched: true, hpScale, rounds: battleRounds(r), baseRounds, seed };
      return r;
    }
  }
  return keepBase();
}

module.exports = { TOWER_PACE, simulateTowerBattle, paceScaleAt };
