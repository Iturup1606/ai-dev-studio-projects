/**
 * Темп боя арены: бой укладывается в коридор раундов PVP_PACE (combat-scale).
 *
 * Общие ручки PvP (делитель урона, разгон, стойкость по мощи) двигают длину
 * ВСЕХ боёв разом и разброс не трогают, а он почти целиком от состава: одна
 * тройка раскатывает другую за 11 раундов, две живучие тянут до 40. Поэтому
 * запас здоровья подбирается под конкретный бой — пробный бой, поправка
 * множителя HP по его длине, повтор. Множитель один на обе стороны, как у
 * стойкости: кто сильнее, не меняется, меняется только длина.
 */
const { simulateBattle, estimateBattlerPower, PVP_MAX_ROUNDS } = require('./combat-engine');
const {
  PVP_DAMAGE_SCALE, PVP_HP_SCALE, PVP_DAMAGE_RAMP, PVP_PACE, pvpResilienceMult,
} = require('./combat-scale');

/** Последний раунд боя — по логу (итог боя отдельного счётчика не несёт). */
function battleRounds(result) {
  return (result?.log || []).reduce((m, e) => Math.max(m, Number(e.round) || 0), 0);
}

/** Стартовый множитель HP: стойкость по средней мощи бойца обеих сторон. */
function pvpStartHpScale(teamA, teamB) {
  const all = [...(teamA || []), ...(teamB || [])];
  const avg = all.reduce((s, h) => s + estimateBattlerPower(h), 0) / Math.max(1, all.length);
  return PVP_HP_SCALE * pvpResilienceMult(avg);
}

/**
 * Бой арены с подбором темпа. Опции — как у simulateBattle (seed, сезон,
 * noDefensePct…); pvp, делитель и разгон ставятся здесь, явные в options
 * сильнее. Итог — результат ПОСЛЕДНЕГО боя и `pace` { hpScale, passes, rounds }:
 * тот же сид с тем же hpScale даёт тот же лог. `simulate` — движок маршрута
 * (routes/battle.js получает его зависимостью, тесты подменяют).
 */
function simulatePvpBattle(teamA, teamB, focusTargetName = null, options = {}, simulate = simulateBattle) {
  const base = { pvp: true, damageScale: PVP_DAMAGE_SCALE, damageRamp: PVP_DAMAGE_RAMP, ...options };
  const startScale = Number(options.hpScale) > 0 ? Number(options.hpScale) : pvpStartHpScale(teamA, teamB);
  const lo = startScale * PVP_PACE.minMult;
  const hi = startScale * PVP_PACE.maxMult;
  const run = (hpScale) => simulate(teamA, teamB, focusTargetName, { ...base, hpScale });

  let hpScale = startScale;
  let result = run(hpScale);
  let rounds = battleRounds(result);
  let totalRounds = rounds;
  let passes = 1;
  let prev = null;
  // rounds 0 — боя не было (пустой отряд): подбирать нечего. Бюджет раундов —
  // страховка времени расчёта: пробный бой двух живучих отрядов идёт до 80
  // раундов, и четыре таких прогона на холодной функции — заметная пауза.
  while (rounds > 0 && passes < PVP_PACE.maxPasses
    && totalRounds + PVP_PACE.target <= PVP_PACE.maxTotalRounds
    && (rounds < PVP_PACE.minRounds || rounds > PVP_PACE.maxRounds)) {
    // Длина растёт с запасом HP примерно как HP^alpha. После второго боя
    // показатель берём из двух замеров этого же боя — он точнее общего.
    let alpha = PVP_PACE.alpha;
    if (prev && prev.hpScale !== hpScale) {
      const a = Math.log(rounds / prev.rounds) / Math.log(hpScale / prev.hpScale);
      // Длина почти не отвечает на запас HP: бой держат лечение и реген (они в
      // единицах урона, а не HP), и кончает его sudden death. Новые проходы
      // только жгут время — замер 13.09 на копии сейва: 88% боёв тратили весь
      // бюджет раундов, 5 проходов, 34 мс. Упёршийся в предел движка бой свою
      // длину не показал — его подбираем дальше.
      if (a <= 0.2 && rounds < PVP_MAX_ROUNDS) break;
      if (a > 0.2 && a < 3) alpha = a;
    }
    const next = Math.min(hi, Math.max(lo, hpScale * (PVP_PACE.target / Math.max(1, rounds)) ** (1 / alpha)));
    if (Math.abs(next - hpScale) < 1e-9) break; // упёрлись в предел поправки
    prev = { hpScale, rounds };
    hpScale = next;
    result = run(hpScale);
    rounds = battleRounds(result);
    totalRounds += rounds;
    passes += 1;
  }
  result.pace = { hpScale, passes, rounds, totalRounds };
  return result;
}

module.exports = { simulatePvpBattle, pvpStartHpScale, battleRounds };
