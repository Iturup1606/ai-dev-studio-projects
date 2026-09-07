// Клиентское зеркало backend/equipment-roll.js: gearBonusForWearer +
// combatBonusToFighterMods. Нужно странице героя: с v3 (1.9.1) roll.bonus
// пуст, бонус предмета = процент props × боевые статы НОСИТЕЛЯ, поэтому
// число считается только от конкретного героя — сервер отдаёт сырые роллы,
// а дельту для карточки считаем здесь теми же формулами.
//
// Ковка (backend/gear-forging.js: applyForgeToBonus) — тоже зеркалим здесь.
// Раньше карточка героя вообще не знала о forgeLevel: заковка предмета не
// меняла показанные статы, хотя бой/мощь/combat-summary уже считали бонус
// верно (сервер применяет forge ровно в одном месте — getHeroGearItems,
// server.js). Держать множитель синхронным с бэком.

/** Боевые ключи ролла (как COMBAT_STAT_KEYS на бэке). */
const COMBAT_KEYS = ['hp', 'atk', 'def', 'spd', 'crit', 'int'];

/** Как MAX_FORGE_LEVEL/FORGE_STAT_BONUS_PER_LEVEL в backend/gear-forging.js. */
const MAX_FORGE_LEVEL = 10;
const FORGE_STAT_BONUS_PER_LEVEL = 0.04;

/** Множитель характеристик от ковки: +4% за уровень, как forgeStatMultiplier на бэке. */
export function forgeStatMultiplier(forgeLevel) {
  const lvl = Math.max(0, Math.min(MAX_FORGE_LEVEL, Math.floor(forgeLevel || 0)));
  return 1 + lvl * FORGE_STAT_BONUS_PER_LEVEL;
}

/** Как applyForgeToBonus на бэке: масштабирует только числовые поля бонуса. */
export function applyForgeToBonus(bonus, forgeLevel) {
  const mult = forgeStatMultiplier(forgeLevel);
  if (!bonus || typeof bonus !== 'object' || mult === 1) return bonus;
  const out = {};
  for (const [key, value] of Object.entries(bonus)) {
    out[key] = typeof value === 'number' && Number.isFinite(value)
      ? Math.round(value * mult)
      : value;
  }
  return out;
}

function emptyBonus() {
  return { hp: 0, atk: 0, def: 0, spd: 0, crit: 0, int: 0 };
}

/** Легаси-маппинг str/int/sta/agi/acc → боевые (как legacyToCombatMid). */
function legacyToCombatMid(legacy = {}) {
  const str = Number(legacy.str) || 0;
  const int = Number(legacy.int) || 0;
  const sta = Number(legacy.sta) || 0;
  const agi = Number(legacy.agi) || 0;
  const acc = Number(legacy.acc) || 0;
  return {
    hp: Math.round(sta * 35),
    atk: str,
    def: Math.round(sta * 0.35 + acc * 0.25),
    spd: agi,
    crit: Math.max(0, Math.round(acc * 0.2)),
    int,
  };
}

/**
 * Плоская прибавка одного ролла конкретному носителю.
 * wearer — боевые значения героя БЕЗ снаряжения ({ hp, atk, def, spd, int }),
 * как heroCombatBase на сервере: процент считается от «чистого» героя,
 * иначе шмот усиливал бы шмот.
 */
export function rollBonusForWearer(roll, wearer = {}) {
  const out = emptyBonus();
  const props = Array.isArray(roll?.props) ? roll.props : null;
  if (props && props.length) {
    for (const prop of props) {
      if (!prop || !COMBAT_KEYS.includes(prop.key)) continue;
      if (prop.isPercent) {
        const own = Number(wearer[prop.key]) || 0;
        if (!own) continue;
        // Минимум +1 — как на бэке: на низких уровнях процент округлялся в
        // ноль, и предмет надевался «впустую».
        out[prop.key] += Math.max(1, Math.round(own * (Number(prop.value) || 0) / 100));
      } else {
        out[prop.key] += Math.round(Number(prop.value) || 0);
      }
    }
    return out;
  }
  // Роллы без props (до v3): плоский bonus.
  const raw = roll?.bonus || {};
  const b = (raw.str != null || raw.sta != null) ? legacyToCombatMid(raw) : raw;
  for (const key of COMBAT_KEYS) out[key] = Math.max(0, Math.round(Number(b[key]) || 0));
  return out;
}

/**
 * Суммарная прибавка всех надетых предметов героя.
 * wearerBase — боевые значения героя БЕЗ шмота (серверный combatProfile;
 * проценты всех предметов считаются от одной базы, как на бэке).
 * forgeLevels — user.forgeLevels с сервера, ключ ТОТ ЖЕ сырой gear[slot]
 * (itemUid экземпляра), что и на бэке (server.js getHeroGearItems: id из
 * hero.gear[slot] — ключ и в recipeOf/getRollData, и в user.forgeLevels[id]).
 * Форджд-множитель применяется К КАЖДОМУ предмету ДО суммирования — ровно
 * порядок бэка: rawBonus = gearBonusForWearer(...), bonus = applyForgeToBonus(rawBonus, forgeLevel).
 */
export function gearCombatBonusForHero(hero, rolls, resolveRecipeId, wearerBase = {}, forgeLevels = {}) {
  const total = emptyBonus();
  const gear = hero?.gear || {};
  for (const slot of Object.keys(gear)) {
    const rawId = gear[slot];
    const recipeId = resolveRecipeId(rawId);
    if (!recipeId) continue;
    const roll = rolls?.[recipeId];
    if (!roll) continue;
    const rawBonus = rollBonusForWearer(roll, wearerBase);
    const forgeLevel = Math.floor(forgeLevels?.[rawId] || 0);
    const b = applyForgeToBonus(rawBonus, forgeLevel);
    for (const key of COMBAT_KEYS) total[key] += b[key] || 0;
  }
  return total;
}

/**
 * Боевой бонус → дельта статов карточки (str/int/sta/agi/acc + hp) — как
 * combatBonusToFighterMods на бэке. Дальше HeroDetailPage прогоняет эти
 * дельты через боевые формулы (atk = str×1.8 + int×1.1 и т.д.).
 */
// Зеркало combatBonusToFighterMods на бэке (2.0.11): каждое свойство ложится
// на свой стат один в один, без развесовки — иначе интерфейс покажет одну
// прибавку, а бой применит другую.
//
// ЕДИНСТВЕННОЕ намеренное расхождение — здоровье. В бою очко HP со шмота
// весит HP_BATTLE_WEIGHT (backend/equipment-roll.js), здесь — один к одному.
// Это НЕ забытая синхронизация, не «чините» её. Карточка показывает HP в той
// же шкале, что и остальные статы (решение владельца 2.0.19: иначе две вещи
// не сравнить глазами), а бой считает по своей — ровно так же, как боевое
// здоровье героя уже умножается на BATTLE_HP_MULT и нигде не печатается.
export function combatBonusToStatDelta(bonus = {}) {
  return {
    str: Math.round(bonus.atk || 0),
    int: Math.round(bonus.int || 0),
    sta: Math.round(bonus.def || 0),
    agi: Math.round(bonus.spd || 0),
    acc: Math.round(bonus.crit || 0),
    hp: Math.round(bonus.hp || 0),
  };
}
