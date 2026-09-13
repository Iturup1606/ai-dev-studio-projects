/**
 * Цели и попадание: сидированный ГСЧ, центр строя, выбор цели, расчёт удара с критом, уклонение.
 * Вынесено из combat-engine.js (аудит боя, разбиение монолита) без изменения
 * поведения — сторожит tests/combat-golden.test.js.
 */
const { pickByFormation } = require('../formation');
const { THREAT_WEIGHT } = require('./roles');
const { ACC_CRIT_COEF, ACC_CRIT_SOFT_CAP, CRIT_CHANCE_CAP, CRIT_MULT_CAP, baseCritMultiplier, accCritDamageBonus, softCap, playerCritChance } = require('./crit-defense');
const { hasTaunt, statusPower } = require('./statuses');
const { passiveNum } = require('./passives');

/** Deterministic PRNG from session seed (hex string). Falls back to Math.random. */
function createSeededRng(seedStr) {
  if (seedStr == null || seedStr === '') return Math.random;
  let h = 2166136261;
  const s = String(seedStr);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6D2B79F5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}


/**
 * Кто стоит в ЦЕНТРЕ строя — тот и принимает удар (правило владельца, 1.9.21).
 *
 * Раньше центр был только на картинке: BattleScene двигал танка в средний слот,
 * а сервер о строе ничего не знал — ближники били танка лишь с весом агро, а
 * маг/лучник/ассасин целились в самого мягкого бойца тыла. Игрок видел танка
 * по центру и удары мимо него.
 *
 * Теперь правило одно и общее: есть в отряде танк — он и есть центр; нет танка
 * — центр занимает средний живой боец. Раскладка та же, что рисует клиент
 * (живые смыкают ряды и центрируются), поэтому «бьют того, кто в центре»
 * читается с экрана буквально.
 */
function frontlineOf(live) {
  const tanks = live.filter((e) => e.role === 'tank');
  // Танков в отряде может быть двое — в центре стоит тот, кто крепче держится.
  if (tanks.length) {
    return tanks.reduce((best, e) => (e.curHp > best.curHp ? e : best), tanks[0]);
  }
  return live[Math.floor(live.length / 2)];
}

// rng в сигнатуре остаётся ради совместимости вызовов: выбор цели с 1.9.21
// детерминирован строем, случайность из него ушла.
function pickTarget(attacker, enemies, focusTargetName, rng = Math.random, currentRound = 1) {
  const live = enemies.filter((e) => e.curHp > 0);
  if (!live.length) return null;

  // 1) Taunt always wins — a taunting fighter forces every attacker onto it.
  const taunted = live.filter((e) => hasTaunt(e, currentRound));
  if (taunted.length) {
    return taunted.reduce((best, e) =>
      ((THREAT_WEIGHT[e.role] || 1) > (THREAT_WEIGHT[best.role] || 1) ? e : best), taunted[0]);
  }

  // 2) Player-chosen focus target (side A only) — manual override.
  if (focusTargetName && attacker.side === 'A') {
    const focused = live.find((e) => e.name === focusTargetName);
    if (focused) return focused;
  }

  // 2b) МЕТКА (2026-09-13): весь отряд бьёт помеченного — это и отличает её от
  //     уязвимости (та просто повышает получаемый урон). Из нескольких
  //     помеченных — самый раненый.
  const marked = live.filter((e) => statusPower(e, 'mark', currentRound) > 0);
  if (marked.length) {
    return marked.reduce((best, e) => ((e.curHp / e.maxHp) < (best.curHp / best.maxHp) ? e : best), marked[0]);
  }

  // 3) СТРОЙ (1.9.40). Раньше центр выбирался автоматически: есть танк — бьют
  //    его, нет — среднего живого. Порядок слотов, который выставил игрок, ни
  //    на что не влиял, и расстановка была декорацией. Теперь бьют того, кого
  //    игрок поставил ВПЕРЁД, а ассасин с шансом прорывается в тыл — иначе тыл
  //    был бы бесплатным укрытием и выбор снова исчез бы.
  const byFormation = pickByFormation(attacker, live, rng);
  if (byFormation) return byFormation;

  // Фолбэк для отрядов без разметки строя (старые бои, враги без слотов).
  return frontlineOf(live);
}

function resolveHit(attacker, baseDamage, rng = Math.random, currentRound = 1) {
  const acc = attacker.stats.acc || 0;
  const specs = attacker.equipSpecials || {};
  const critBonus = (attacker.critChanceBonus || 0)
    + statusPower(attacker, 'buff_crit', currentRound) * 0.1
    // Крит-пассивки battle-arena (assassin/venomfang/shadowstep) — аддитивно
    // к шансу, как в доноре; общий потолок CRIT_CHANCE_CAP действует и на них.
    + passiveNum(attacker.passiveId, 'crit', 'pct');
  // 1.9.1: точность поднята ×3 вместе с остальными статами — коэффициент делим
  // на тот же множитель, чтобы кривая крита осталась прежней.
  //
  // 1.9.16 (замер после жалобы «купленные проценты ничего не дают»): точность
  // сама по себе выедала весь потолок крита. У развитого героя acc 300 давала
  // ровно 40%, у врагов башни с F100 (acc 900+) — все 55%, и купленный крит-шанс
  // просто обрезался. Теперь у ВКЛАДА ТОЧНОСТИ свой потолок, а купленные проценты
  // ложатся сверху и всегда работают; общий потолок поднят 0.55 → 0.65.
  const critFromAcc = Math.min(ACC_CRIT_SOFT_CAP, acc * ACC_CRIT_COEF);
  // Герой игрока (2026-09-13): общего потолка 0.65 нет — шанс ограничен только
  // 100%, а избыток уходит в силу крита (pc.overflow ниже). Точность сверх 4500
  // и раньше шла в силу крита (accCritDamageBonus), теперь без потолка +0.5.
  // Монстры — как прежде: их крит только от точности, сложность PvE не едет.
  const player = attacker.playerHero === true;
  const pc = player ? playerCritChance(critFromAcc + critBonus) : null;
  const critChance = player ? pc.chance : Math.max(0.05, Math.min(CRIT_CHANCE_CAP, critFromAcc + critBonus));
  // 1.9.82: steadyDamage — боец бьёт РОВНО, без кубика. Ставится мировому
  // боссу. Смысл события — «нанести как можно больше», отряд гибнуть ВПРАВЕ, но
  // погибать он должен на предсказуемом раунде: когда случаен ещё и удар босса,
  // случайным становится сам момент гибели, а с ним и весь итог. Замер (400
  // прогонов, сильный босс): с кубиком коридор p90/p10 ×1,78, без него ×1,57 —
  // при той же силе. Средний урон при этом не теряется: крит не выкидывается,
  // а заменяется своим МАТОЖИДАНИЕМ (ниже).
  const steady = attacker.steadyDamage === true;
  const isCrit = steady ? false : rng() < critChance;
  // Кап крит-множителя: критурон стакается из статов+талантов+легендарок без предела
  // и раньше сдерживался только HIT_CAP (что делало крит-билды сильнее против жирных
  // боссов). 1.9.16: потолок 3.5 → 4.0 — базовые 1.8 + до +2.2 бонусного крит-урона,
  // чтобы крит-билд из статов и снаряжения не упирался в стену на полпути.
  // Герой игрока (2026-09-13): без потолка ×4.0, а избыток шанса сверх 100%
  // добавляется к силе крита 1:1.
  const critMult = player
    ? baseCritMultiplier(attacker.rarity) + (specs.critDamage || 0) + accCritDamageBonus(acc, true) + pc.overflow
    : Math.min(
      CRIT_MULT_CAP,
      baseCritMultiplier(attacker.rarity) + (specs.critDamage || 0) + accCritDamageBonus(acc),
    );
  // Множитель строя (1.9.40): передний бьёт слабее — он занят обороной, тыл
  // сильнее. Отряд в сумме не становится мощнее, сила перераспределяется.
  const formationMult = Number(attacker.formationDamageMult) || 1;
  // Прибавка за отряд из трёх героев одной стихии (1.9.44).
  const squadElemMult = Number(attacker.squadElementDamageMult) || 1;
  // Аура командира (2.1.x): множитель урона всему отряду. Держим ОТДЕЛЬНО от
  // статов намеренно — иначе оценка мощи (estimateBattlerPower) и кап DoT
  // разъехались бы с отображаемой мощью. Это чистая боевая величина.
  const commanderMult = Number(attacker.commanderDmgMult) || 1;
  // У ровного бойца вместо «повезло/не повезло» — среднее по критам и разбросу:
  // сила удара сохраняется, пропадает только лотерея.
  const critFactor = steady ? 1 + critChance * (critMult - 1) : (isCrit ? critMult : 1);
  const spreadFactor = steady ? 1 : (0.9 + rng() * 0.2);
  let dmg = Math.round(baseDamage * formationMult * squadElemMult * commanderMult * critFactor * spreadFactor);
  if (specs.finalDamage) dmg = Math.round(dmg * (1 + specs.finalDamage));
  return { damage: dmg, isCrit };
}

/**
 * Базовый шанс уклонения без статусов: плавная функция доли скорости защитника в
 * сумме «его скорость + точность атакующего» (см. checkDodge). Вынесено, чтобы
 * карточка героя показывала то же число, что бросает бой, без копии формулы.
 */
function baseDodgeChance(agi, acc) {
  const a = Math.max(0, Number(agi) || 0);
  const c = Math.max(0, Number(acc) || 0);
  const share = (a + c) > 0 ? a / (a + c) : 0.5;
  return Math.min(0.45, 0.45 * share * share);
}

function checkDodge(attacker, defender, rng = Math.random, currentRound = 1) {
  const evadeBonus = statusPower(defender, 'evasion', currentRound) * 0.08;
  const slowPenalty = statusPower(defender, 'slow', currentRound) * 0.05;
  // Blind on attacker: accuracy collapse → treated as miss/dodge from defender POV
  const blindMiss = statusPower(attacker, 'blind', currentRound) * 0.14;
  // Уклонение считается ОТНОШЕНИЕМ скорости к точности, а не разностью
  // (2.0.21, находка аудита).
  //
  // Разность ломалась на масштабе: (agi − acc) × 0.004 упиралось в потолок уже
  // при перевесе в 137 очков. На старте соотношение 3:2 давало 40%, а к
  // середине игры — те же 55% при любом перевесе, и отыграть их точностью было
  // нечем. При типовых же статах (скорость 200 против точности 300) уклонение
  // не срабатывало вовсе: замер показал, что +50% скорости не меняют исход боя,
  // то есть игрок вкладывался в стат-пустышку.
  //
  // Отношение самобалансируется на любых уровнях: равные бойцы — нулевое
  // уклонение, перевес 3:2 — 20%, и точность врага всегда его отыгрывает.
  // Доля уклонения — плавная функция от соотношения скорости и точности, без
  // порога. Порог («уклонение включается, когда скорость обгонит точность»)
  // делал стат ступенькой: у героев каталога точность выше скорости, и первые
  // вложения не давали ровно ничего, а после перехода границы отдача
  // вспыхивала разом. Квадрат доли даёт нужный размах: равные бойцы —
  // промах примерно каждый девятый удар, вдвое более быстрый — каждый пятый,
  // вдвое более меткий соперник срезает это до одного из двадцати.
  const speedEdge = baseDodgeChance(defender.stats.agi, attacker.stats.acc);
  const raw = speedEdge + evadeBonus - slowPenalty + blindMiss;
  // Уклонение героя игрока (его скорость и уклонение) — «колено» на 45% вместо
  // стены (2026-09-13); 0.95 — вероятность, а не баланс. Только у ЗАЩИТНИКА-
  // героя: у атакующего героя выше 0.45 поднимали бы чужие эффекты — уклонение
  // монстра и ослепление, повешенное монстром на героя (ревью 13.09).
  const chance = defender.playerHero
    ? Math.max(0, Math.min(0.95, softCap(raw, 0.45)))
    : Math.max(0, Math.min(0.45, raw));
  return rng() < chance;
}

module.exports = {
  createSeededRng,
  frontlineOf,
  pickTarget,
  resolveHit,
  baseDodgeChance,
  checkDodge,
};
