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

/**
 * Опорная величина базы врага по этажу (1.9.39).
 *
 * Раньше опорой была средняя база редкостей пула — и на каждой смене пула
 * (этажи 5, 10, 15, 22, 30) кривая делала ступень: 12–14%, а на 30-м все 27%.
 * Тест этого не ловил только потому, что боссовые этажи он пропускает. Когда
 * полосы редкостей развели по мощи (легендарки перестали быть «эпиками с
 * плюсом»), ступень на 15-м этаже выросла до 21% и вылезла наружу.
 *
 * Теперь сила врага зависит ТОЛЬКО от этажа, а редкость задаёт внешность,
 * навыки и характер статов. Кривая ниже повторяет прежние опорные значения
 * (9.3 на первом этаже → 18.1 к тридцатому), но идёт гладко, без ступеней.
 * Выше 30-го этажа опора не растёт — дальше силу добирают уровень и powerMult,
 * как и было.
 */
const TOWER_ANCHOR_BASE = 9.28;
const TOWER_ANCHOR_GROWTH = 0.0326;
const TOWER_ANCHOR_CAP_FLOOR = 30;

function towerAnchorBase(floor) {
  const f = Math.max(1, Math.min(TOWER_ANCHOR_CAP_FLOOR, Number(floor) || 1));
  return TOWER_ANCHOR_BASE * (1 + (f - 1) * TOWER_ANCHOR_GROWTH);
}

/**
 * Опорная база этажа: форма статов берётся у редкостей пула (танковые пулы
 * остаются танковыми), а МАСШТАБ приводится к опоре этажа.
 */
function averageBaseFor(templates, rarities, floor = null) {
  const pool = templates.filter((t) => rarities.includes(t.rarity));
  const src = pool.length ? pool : templates;
  const avg = {};
  for (const key of STAT_KEYS) {
    avg[key] = src.reduce((s, t) => s + Number(t.base?.[key] ?? DEFAULT_BASE[key]), 0) / src.length;
  }
  if (floor == null) return avg;
  const mean = STAT_KEYS.reduce((s, k) => s + avg[k], 0) / STAT_KEYS.length;
  if (!(mean > 0)) return avg;
  const k = towerAnchorBase(floor) / mean;
  for (const key of STAT_KEYS) avg[key] *= k;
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
  const avgBase = averageBaseFor(templates, rarities, floor);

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
    /**
     * Выбор монстра — по ХЕШУ ШАБЛОНА, а не по остатку от длины пула (2.0.10).
     *
     * Было `finalSrc[seed % finalSrc.length]`. Длина пула входила в формулу,
     * поэтому добавление ОДНОГО героя в каталог перетасовывало башню целиком:
     * при вводе двух легендарок худшая боссовая ступень подскочила с ×1.55 до
     * ×1.68, причём на этаже, где новых героев нет вовсе — просто сместились
     * все остальные.
     *
     * Rendezvous-хеш (highest random weight) от пары «шаблон + этаж» этим не
     * страдает: новый герой занимает те этажи, где его вес оказался старшим, а
     * остальные остаются на своих местах. Порядок элементов в массиве тоже
     * перестаёт влиять — сортировка каталога больше не меняет содержимое башни.
     */
    const seed = Math.abs(difficulty * 17 + i * 31 + floor * 7);
    let tpl = null;
    let best = -1;
    for (const cand of finalSrc) {
      let h = seed >>> 0;
      const id = String(cand.id);
      for (let k = 0; k < id.length; k += 1) {
        h = Math.imul(h ^ id.charCodeAt(k), 2654435761) >>> 0;
      }
      if (h > best) { best = h; tpl = cand; }
    }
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
      maxHp: Math.round((stats.sta * require('./combat-scale').MONSTER_HP_PER_STA + 600 * heroStatScale)
        * require('./combat-scale').BATTLE_HP_MULT),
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
  TOWER_ANCHOR_BASE,
  TOWER_ANCHOR_GROWTH,
  TOWER_ANCHOR_CAP_FLOOR,
  towerAnchorBase,
  towerHeroRarities,
  averageBaseFor,
  normalizedBase,
  buildTowerHeroTeam,
  buildTowerFloorTeam,
};
