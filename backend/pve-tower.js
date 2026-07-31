/**
 * Враги Башни (1.9.13) — вынесены из server.js, чтобы кривую сложности можно
 * было измерять и тестировать напрямую, как у подземелья (pve-monsters,
 * pve-bosses). Модуль чистый: шаблоны героев и масштаб статов приходят снаружи.
 *
 * ЖАЛОБА ИГРОКА, из-за которой правился модуль: «на 49 этаже у врагов 6К мощи,
 * а на 50 — уже 13К». Причины было две, обе здесь:
 *
 *  1. Босс этажа брался ТОЛЬКО из верхней редкости пула (легендарные) и сверх
 *     того получал ×1.4 к статам. Легендарная база сама по себе в 1.5–2 раза
 *     выше эпической — босс выходил втрое сильнее рядового врага.
 *  2. Состав обычных этажей — лотерея: сид выбирал шаблоны, и соседние этажи
 *     могли отличаться на 30–40% в любую сторону (три эпика против двух
 *     легендарных). Игрок видел «качели», а на боссовом этаже — стену.
 *
 * Теперь бонус босса — надбавка к силе ЭТАЖА (TOWER_BOSS_MULT), а разброс
 * шаблонов гасится нормализацией: статы врага считаются от СРЕДНЕЙ базы своей
 * редкости, а конкретный шаблон задаёт только внешность и небольшой характер
 * (±TOWER_TEMPLATE_SPREAD). Кривая стала монотонной, боссовый этаж — заметная,
 * но проходимая ступень.
 */

// Надбавка боссового этажа к силе врагов. Было 1.4 сверх принудительной
// легендарной базы (суммарно ~×3 к рядовому врагу) — отсюда «стена» на 50-м.
const TOWER_BOSS_MULT = 1.22;
// Насколько шаблон может отклоняться от средней базы своей редкости.
// Полный разброс баз (±40%) превращал соседние этажи в качели.
const TOWER_TEMPLATE_SPREAD = 0.12;

/** Допустимые редкости вражеских героев Башни по этажу (до легендарных, без мификов). */
function towerHeroRarities(floor) {
  const f = Number(floor) || 1;
  if (f < 5) return ['common'];
  if (f < 10) return ['common', 'uncommon'];
  if (f < 15) return ['uncommon', 'rare'];
  if (f < 22) return ['rare', 'epic'];
  if (f < 30) return ['epic'];
  return ['epic', 'legendary'];
}

const STAT_KEYS = ['str', 'int', 'sta', 'agi', 'acc'];
const DEFAULT_BASE = { str: 10, int: 6, sta: 12, agi: 9, acc: 10 };

/** Средняя база по редкости — опорная точка, вокруг которой ходят шаблоны. */
function averageBaseFor(templates, rarities) {
  const pool = templates.filter((t) => rarities.includes(t.rarity));
  const src = pool.length ? pool : templates;
  const avg = {};
  for (const key of STAT_KEYS) {
    avg[key] = src.reduce((s, t) => s + Number(t.base?.[key] ?? DEFAULT_BASE[key]), 0) / src.length;
  }
  return avg;
}

/**
 * База конкретного врага: средняя по редкости + характер шаблона в пределах
 * TOWER_TEMPLATE_SPREAD. Танковый шаблон остаётся танковым, но перестаёт быть
 * вдвое сильнее соседа по этажу.
 */
function normalizedBase(tpl, avgBase) {
  const own = tpl.base || DEFAULT_BASE;
  const out = {};
  for (const key of STAT_KEYS) {
    const mean = avgBase[key] || DEFAULT_BASE[key];
    const ratio = mean > 0 ? (Number(own[key] ?? mean) / mean) : 1;
    const clamped = Math.max(1 - TOWER_TEMPLATE_SPREAD, Math.min(1 + TOWER_TEMPLATE_SPREAD, ratio));
    out[key] = mean * clamped;
  }
  return out;
}

/**
 * Команда вражеских ГЕРОЕВ для Башни — редкость растёт с этажом.
 * @param {object} ctx { floor, isBoss, forceCount, difficulty }
 * @param {object} deps { templates, scaleHeroStats, heroStatScale, inferRole, enemyCount }
 */
function buildTowerHeroTeam(ctx = {}, deps = {}) {
  const {
    templates = [], scaleHeroStats = (s) => s, heroStatScale = 1,
    inferRole = () => 'attacker', enemyCount = 3,
  } = deps;

  const floor = Number(ctx.floor) || 1;
  const difficulty = ctx.difficulty ?? floor;
  const count = ctx.forceCount ?? enemyCount;
  const rarities = towerHeroRarities(floor);
  const bossRarity = rarities[rarities.length - 1];
  let pool = templates.filter((t) => t.rarity !== 'mythic' && rarities.includes(t.rarity));
  if (!pool.length) pool = templates.filter((t) => t.rarity !== 'mythic');

  const level = Math.max(1, Math.floor(2 + difficulty * 0.55));
  const powerMult = 1 + difficulty * 0.042;
  const bossMult = ctx.isBoss ? TOWER_BOSS_MULT : 1;
  // Опорная база — по редкостям ЭТАЖА, а не по редкости конкретного шаблона:
  // иначе легендарный босс снова оказался бы в другой весовой категории.
  const avgBase = averageBaseFor(templates, rarities);

  const used = new Set();
  const chosen = [];
  for (let i = 0; i < count; i += 1) {
    let candidatePool = pool;
    if (i === 0 && ctx.isBoss) {
      const bossPool = templates.filter((t) => t.rarity === bossRarity && !used.has(t.id));
      if (bossPool.length) candidatePool = bossPool;
    }
    const src = candidatePool.filter((t) => !used.has(t.id));
    const finalSrc = src.length ? src : pool.filter((t) => !used.has(t.id));
    if (!finalSrc.length) break;
    const seed = Math.abs(difficulty * 17 + i * 31 + floor * 7);
    const tpl = finalSrc[seed % finalSrc.length];
    chosen.push(tpl);
    used.add(tpl.id);
  }

  return chosen.map((tpl, i) => {
    const lvl = level + i;
    const statMult = (1 + (lvl - 1) * 0.055) * powerMult * bossMult;
    const dmgMult = 1 + difficulty * 0.02;
    const b = normalizedBase(tpl, avgBase);
    // 1.9.1: вражеские отряды из шаблонов героев идут тем же ×3, что и сами герои.
    const stats = scaleHeroStats({
      str: Math.round(b.str * statMult * dmgMult),
      int: Math.round(b.int * statMult * dmgMult),
      sta: Math.round(b.sta * statMult),
      agi: Math.round(b.agi * statMult),
      acc: Math.round(b.acc * statMult),
    });
    const skillLvl = Math.min(40, Math.max(1, Math.floor(lvl / 2)));
    return {
      templateId: tpl.id,
      unitType: 'hero',
      name: tpl.name,
      element: tpl.element || 'neutral',
      rarity: tpl.rarity,
      level: lvl,
      stats,
      maxHp: Math.round(stats.sta * 40 + 600 * heroStatScale),
      role: inferRole(stats),
      isBoss: !!ctx.isBoss && i === 0,
      image: tpl.battleSide || tpl.portrait || `/images/heroes/battle-stance/${tpl.id}.webp`,
      skills: (tpl.skills || []).map((s) => ({ ...s, level: s.unlockLevel <= skillLvl ? skillLvl : 0 })),
    };
  });
}

/** Полный отряд этажа: на боссовом — 1 босс + 2 миньона, иначе просто отряд. */
function buildTowerFloorTeam(ctx = {}, deps = {}) {
  if (!ctx.isBoss) return buildTowerHeroTeam(ctx, deps);
  const boss = buildTowerHeroTeam({ ...ctx, forceCount: 1 }, deps);
  const minions = buildTowerHeroTeam({ ...ctx, isBoss: false, forceCount: 2 }, deps);
  return [...boss, ...minions];
}

module.exports = {
  TOWER_BOSS_MULT,
  TOWER_TEMPLATE_SPREAD,
  towerHeroRarities,
  averageBaseFor,
  normalizedBase,
  buildTowerHeroTeam,
  buildTowerFloorTeam,
};
