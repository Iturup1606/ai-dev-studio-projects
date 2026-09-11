/**
 * PvE-враги: рядовые этажи — герои battle-arena, боссы — монстры.
 *
 * Решение владельца (2.1.x): «удали всех монстров, вместо монстров будут
 * другие герои». Рядовые пулы подземелья и Карты больше не содержат монстров —
 * на поле встают герои из shared/heroes-config.json (unitType 'hero', родные
 * наборы навыков с behavior, спрайты battle-arena). Монстрами остаются только
 * боссы: супер-боссы этажей подземелья (pve-bosses.js, boss_*) и четыре
 * мировых босса (varkhan/morvella/tharos/gravemaw) — они же боссы 10-го этажа
 * каждой Карты и события «Мировой босс» (world-boss.js), со своим артом.
 *
 * Сложность режимов по-прежнему задаётся формулами (dungeonScaling, mapMult,
 * ступень Карты) — смена пула меняет «кто стоит на поле», его базу и навыки,
 * но не кривую сложности.
 */

const { counterRoleFor } = require('./combat-engine');
const HEROES_CFG = require('../shared/heroes-config.json');

/** Bump when monster PNGs are regenerated (cache bust). */
const MONSTER_ART_VER = '9';

/** Шаблоны героев battle-arena по heroId — источник рядовых PvE-врагов. */
const HERO_BY_ID = new Map(HEROES_CFG.heroes.map((h) => [h.heroId, h]));

const DEFAULT_MONSTER_SKILLS = [
  { slot: 1, icon: '🗡️', name: 'Дикий Удар', unlockLevel: 1 },
  { slot: 2, icon: '🌀', name: 'Яростная Волна', unlockLevel: 1 },
  { slot: 3, icon: '🩸', name: 'Инстинкт Выживания', unlockLevel: 30 },
  { slot: 4, icon: '💥', name: 'Первобытная Ярость', unlockLevel: 40 },
];

// Монстров в MONSTER_DEFS больше нет — только мировые боссы (см. шапку файла).
// Они стоят на 10-м этаже каждой карты (1.9.39, решение владельца): те же
// личности и та же графика, что у события «Мировой босс», — карта получает
// узнаваемого противника вместо безымянного капитана.
const MONSTER_DEFS = {
  varkhan_world_devourer: {
    name: 'Varkhan the World Devourer',
    skills: [
      { slot: 1, icon: '🌑', name: 'Пожирающая Длань', unlockLevel: 1 },
      { slot: 2, icon: '💀', name: 'Печать Небытия', unlockLevel: 1 },
      { slot: 3, icon: '🕳️', name: 'Провал в Пустоту', unlockLevel: 30 },
      { slot: 4, icon: '🌌', name: 'Конец Всего Сущего', unlockLevel: 40 },
    ],
  },
  morvella_blood_eclipse: {
    name: 'Morvella of the Blood Eclipse',
    skills: [
      { slot: 1, icon: '🩸', name: 'Кровавая Вуаль', unlockLevel: 1 },
      { slot: 2, icon: '🌘', name: 'Затмение', unlockLevel: 1 },
      { slot: 3, icon: '🔮', name: 'Алый Ритуал', unlockLevel: 30 },
      { slot: 4, icon: '☄️', name: 'Гибель Луны', unlockLevel: 40 },
    ],
  },
  tharos_abyssal_leviathan: {
    name: 'Tharos the Abyssal Leviathan',
    skills: [
      { slot: 1, icon: '🌊', name: 'Удар Глубин', unlockLevel: 1 },
      { slot: 2, icon: '🧊', name: 'Хватка Льда', unlockLevel: 1 },
      { slot: 3, icon: '🐋', name: 'Зов Бездны', unlockLevel: 30 },
      { slot: 4, icon: '🌀', name: 'Водоворот Забвения', unlockLevel: 40 },
    ],
  },
  gravemaw_colossus_prime: {
    name: 'Gravemaw Colossus Prime',
    skills: [
      { slot: 1, icon: '🪨', name: 'Могильный Разлом', unlockLevel: 1 },
      { slot: 2, icon: '⛓️', name: 'Оковы Праха', unlockLevel: 1 },
      { slot: 3, icon: '🦴', name: 'Костяной Вал', unlockLevel: 30 },
      { slot: 4, icon: '🌋', name: 'Пробуждение Колосса', unlockLevel: 40 },
    ],
  },
};

// i18n (1.8.2): ключи переводов проставляются программно — monster.name.<id> и
// monster.skill.<id>.<slot> (default-скилы — monster.skill.default.<slot>).
// Русские/английские name остаются фолбэком; фронт рендерит t(nameKey) || name.
// Поле name НЕ переименовывать: на точных строках завязаны battle-effects
// (SKILL_OVERRIDES/inferFromName) и backend-тесты.
for (const [id, def] of Object.entries(MONSTER_DEFS)) {
  def.nameKey = `monster.name.${id}`;
  for (const skill of def.skills || []) {
    skill.nameKey = `monster.skill.${id}.${skill.slot}`;
  }
}
for (const skill of DEFAULT_MONSTER_SKILLS) {
  skill.nameKey = `monster.skill.default.${skill.slot}`;
}

/** Ключ i18n имени монстра (null, если монстр неизвестен). */
function pveMonsterNameKey(id) {
  return MONSTER_DEFS[id]?.nameKey || null;
}

// Only monsters with complete combat stats may enter the server-authoritative PvE pool.
// Пул подземелья (2.1.x): герои battle-arena вместо монстров. Порядок важен —
// первый элемент детерминированно встаёт на первый этаж (см. тест F1 в
// tests/dungeon-lowfloor.test.js).
// Ростер сокращён 8 → 6 (2.1.x): ba_celestial и ba_magma убраны из пула
// ПОДЗЕМЕЛЬЯ (в башне и на картах остаются). Их AoE-наборы складывались в
// трио «танк + 2 AoE» — единственную непроходимую комбинацию пула: замер на
// стартовом отряде давал 1–7% побед именно на этих этажах (F23/F33) при
// 96–100% у соседей, и никакая нормализация статов это не лечила — урон
// трёх AoE по площади механически перекрывал лечение отряда. Остальные шесть
// наборов дают ровную монотонную кривую F1–F35 (замер — в комментарии к
// DUNGEON_TEMPLATE_SPREAD).
const PVE_MONSTER_STANCES = [
  'ba_inferno', 'ba_arachnid', 'ba_timewarden', 'ba_shadowpaw',
  'ba_duskblade', 'ba_lich',
];

/** Пул первой Карты (2.1.x): герои battle-arena вместо нежити. */
const UNDEAD_MONSTER_IDS = [
  'ba_cinderhorn', 'ba_duskthorn', 'ba_stormstone', 'ba_reeftide', 'ba_stonehoof',
  'ba_brassram', 'ba_frostleopard', 'ba_dustcobra', 'ba_briarback',
];

const BASE_STAT_KEYS = ['str', 'int', 'sta', 'agi', 'acc'];

/**
 * База врага из шаблона героя: форма статов — hero.base, роль — combatRole,
 * стихия — backendElement, редкость — из шаблона. scale приводит базу к
 * масштабу пула (см. MAP_HERO_POOL_ANCHOR_MEAN ниже).
 */
function heroBaseStats(hero, scale = 1) {
  const b = hero?.base || {};
  const r = (v) => Math.max(1, Math.round((Number(v) || 1) * scale));
  return {
    str: r(b.str), int: r(b.int), sta: r(b.sta), agi: r(b.agi), acc: r(b.acc),
    element: hero?.backendElement || 'neutral',
    role: hero?.combatRole || 'attacker',
    rarity: hero?.rarity || 'common',
  };
}

/** Средний стат «сырых» баз героев пула (без приведения масштаба). */
function rawHeroPoolMean(ids) {
  const rows = ids.map((id) => HERO_BY_ID.get(id)?.base).filter(Boolean);
  if (!rows.length) return 1;
  const total = rows.reduce(
    (sum, b) => sum + BASE_STAT_KEYS.reduce((s, k) => s + (Number(b[k]) || 0), 0), 0,
  );
  return total / (rows.length * BASE_STAT_KEYS.length);
}

/**
 * Масштаб пула Карты (2.1.x). База пула первой Карты исторически задана
 * «соразмерно стартовым героям» — средний стат 10.6 (наследие пула нежити):
 * сложность Карты задаётся ступенью (worldIdx × 10 + stageIdx), mapMult и
 * мировым боссом 10-го этажа, а не тем, чей арт стоит на поле. Базы героев
 * battle-arena сырьём вдвое крупнее (средний стат ~16.8) — без приведения
 * рядовые этажи стали бы на ~60% тяжелее, а мировой босс (его база записана
 * в масштабе Карты) оказался бы слабее собственных миньонов. Форма статов
 * героя (танк остаётся танком) сохраняется, меняется только величина.
 */
const MAP_HERO_POOL_ANCHOR_MEAN = 10.6;
const MAP_HERO_POOL_BASE_SCALE = MAP_HERO_POOL_ANCHOR_MEAN / rawHeroPoolMean(UNDEAD_MONSTER_IDS);

/**
 * Масштаб пула подземелья (2.1.x). У героев battle-arena, в отличие от удалённых
 * монстров, полные боевые наборы с behavior (оглушения, щиты, AoE) — при «сырой»
 * базе (средний стат ~22.6) этажи F8–F12 переставали быть тривиальными для
 * стартового отряда: замер их же симом (200 боёв на этаж, коридор
 * tests/dungeon-lowfloor.test.js) давал F8 37%, F11 15%. Приведение базы к
 * среднему стату ~15.8 (≈×0.7) возвращает коридор БЕЗ изменения формул
 * сложности: F1–12 ≥99%, боссовый F10 — 100%, дальше винрейт стартового отряда
 * уходит вниз по той же кривой. Меняется только величина базы — форма героя
 * (танк остаётся танком) сохраняется.
 */
const DUNGEON_HERO_POOL_ANCHOR_MEAN = 15.8;
const DUNGEON_HERO_POOL_BASE_SCALE = DUNGEON_HERO_POOL_ANCHOR_MEAN / rawHeroPoolMean(PVE_MONSTER_STANCES);

const MONSTER_BASE_STATS = {};
for (const id of PVE_MONSTER_STANCES) {
  MONSTER_BASE_STATS[id] = heroBaseStats(HERO_BY_ID.get(id), DUNGEON_HERO_POOL_BASE_SCALE);
}
for (const id of UNDEAD_MONSTER_IDS) {
  MONSTER_BASE_STATS[id] = heroBaseStats(HERO_BY_ID.get(id), MAP_HERO_POOL_BASE_SCALE);
}
// Мировые боссы Карты. Числа заданы В МАСШТАБЕ КАРТЫ (сравнимо с прежним
// капитаном 16/9/17/11/12), а не в масштабе подземелья: сложность 10-го этажа
// задаётся ступенью карты и bossMult, а не тем, чей арт стоит в центре.
Object.assign(MONSTER_BASE_STATS, {
  gravemaw_colossus_prime: { str: 17, int: 7, sta: 24, agi: 8, acc: 11, element: 'earth', role: 'tank', rarity: 'legendary' },
  varkhan_world_devourer: { str: 20, int: 11, sta: 21, agi: 10, acc: 13, element: 'dark', role: 'tank', rarity: 'legendary' },
  tharos_abyssal_leviathan: { str: 19, int: 12, sta: 19, agi: 16, acc: 14, element: 'ice', role: 'attacker', rarity: 'legendary' },
  morvella_blood_eclipse: { str: 10, int: 22, sta: 17, agi: 13, acc: 16, element: 'blood', role: 'mage', rarity: 'legendary' },
});

/** Обычные враги Карты (мировой босс подставляется отдельно на 10-м этаже). */
const MAP_UNDEAD_STANCES = UNDEAD_MONSTER_IDS;

/**
 * Тема каждой из трёх карт (1.9.39, решение владельца: «первая карта это
 * скелеты, вторая и третья — монстры с подземелья, а боссы из мировых боссов»;
 * 2.1.x — вместо скелетов и монстров в темах стоят герои соответствующих
 * пулов, боссы-монстры не тронуты).
 *
 * Карты стали независимыми маршрутами 1–10, и раньше все три выглядели
 * одинаково — нежить от первого этажа до тридцатого. Теперь у каждой свой
 * бестиарий и свой мировой босс в центре 10-го этажа.
 */
const MAP_WORLD_THEMES = [
  { art: 'undead', boss: 'gravemaw_colossus_prime' },
  // morvella вместо varkhan: varkhan выпилен из события «Мировой босс»
  // (WORLD_BOSSES = gravemaw/tharos/morvella), а контракт карты — все три
  // босса из того события. Статы/имя/4 навыка/слабость/арт у morvella есть.
  { art: 'monsters', boss: 'morvella_blood_eclipse' },
  { art: 'monsters', boss: 'tharos_abyssal_leviathan' },
];

/** Арт врагов карты по индексу мира. */
function mapWorldArt(worldIdx) {
  return (MAP_WORLD_THEMES[Number(worldIdx)] || MAP_WORLD_THEMES[0]).art;
}

/** Мировой босс, стоящий в центре 10-го этажа карты. */
function mapWorldBossId(worldIdx) {
  return (MAP_WORLD_THEMES[Number(worldIdx)] || MAP_WORLD_THEMES[0]).boss;
}

/** Per-monster combat modifiers applied when scaling PvE enemies. */
const MONSTER_TYPE_MODS = {
  // Мировые боссы Карты — характер, а не лишняя сила: множители скромные,
  // основную ступень 10-го этажа даёт bossMult.
  gravemaw_colossus_prime: { hpMult: 1.18, defPct: 0.06, damageMult: 1.05 },
  varkhan_world_devourer: { hpMult: 1.12, damageMult: 1.12 },
  tharos_abyssal_leviathan: { damageMult: 1.1, agiMult: 1.12 },
  morvella_blood_eclipse: { damageMult: 1.14, defPct: 0.02 },
};

/**
 * Слабость врага: какой класс героев бьёт его особенно больно (1.9.1).
 *
 * По умолчанию берётся кольцо контр (counterRoleFor), но у рядовых врагов и
 * боссов слабость задана вручную — иначе она однозначно выводилась бы из роли
 * и все танки были бы слабы к одному и тому же. Игроку слабость показывается
 * до боя, и урон «своего» класса выше на 35% (MONSTER_WEAKNESS_BONUS в
 * combat-engine).
 */
// 2.1.x (решение владельца: «лучников и конницы у нас нет»): слабости — только
// из классов игры (танк / атакер / маг). Прежние «конница», «лучник», «ассасин»
// стали «атакером»: их бьют все 18 атакеров, а не 10, 1 и 7 героев внутренних
// стилей, о которых игрок не знает.
const MONSTER_WEAKNESS = {
  // Пул подземелья (герои battle-arena)
  ba_inferno: 'mage',        // лавовый танк — броня плавится магией
  ba_arachnid: 'attacker',   // паук-ассасин — рой давится натиском
  ba_timewarden: 'attacker', // маг времени — снимается до каста
  ba_shadowpaw: 'tank',      // хищник вязнет об танка
  ba_duskblade: 'attacker',
  ba_celestial: 'attacker',  // небесный судья не ждёт клинка в спину
  ba_magma: 'attacker',      // медленный колосс — его обходят и рубят
  ba_lich: 'tank',           // лич не пробивает стену щитов
  // Пул первой Карты (герои battle-arena)
  ba_cinderhorn: 'mage',
  ba_duskthorn: 'attacker',
  ba_stormstone: 'attacker',
  ba_reeftide: 'attacker',
  ba_stonehoof: 'attacker',
  ba_brassram: 'mage',
  ba_frostleopard: 'tank',
  ba_dustcobra: 'attacker',
  ba_briarback: 'attacker',
  // Боссы башни и подземелья — по одному классу на каждого, чтобы состав
  // приходилось перекраивать от босса к боссу, а не собирать один «универсальный».
  boss_gravemaw_colossus: 'mage',
  boss_bloodroot_matriarch: 'attacker',
  boss_abyssal_chain_tyrant: 'tank',
  boss_frosthorn_behemoth: 'mage',
  boss_stormscale_devourer: 'attacker',
  // Мифик-боссы рубежей F10–F50: слабость меняется от рубежа к рубежу (маг →
  // атакер → танк → маг → атакер), чтобы один «универсальный» отряд не проходил
  // всё. Классов слабости три — повтор через рубеж неизбежен.
  ba_dragonlord: 'mage',
  ba_tempestgod: 'attacker',
  ba_chaos: 'tank',
  ba_phoenix: 'mage',
  ba_gaia: 'attacker',
  // Мировые боссы Карты — слабости те же, что в событии «Мировой босс»
  // (world-boss.js): игрок, разобравшийся с боссом на карте, знает, чем бить
  // его же в событии.
  varkhan_world_devourer: 'mage',
  morvella_blood_eclipse: 'attacker',
  tharos_abyssal_leviathan: 'tank',
  gravemaw_colossus_prime: 'mage',
};

function monsterWeakness(monsterId, role) {
  return MONSTER_WEAKNESS[monsterId] || counterRoleFor(role) || 'attacker';
}

function getMonsterTypeMods(monsterId) {
  return MONSTER_TYPE_MODS[monsterId] || { damageMult: 1, hpMult: 1 };
}

function pveMonsterIdFromPool(pool, index, difficulty = 0) {
  if (!pool?.length) return PVE_MONSTER_STANCES[0];
  return pool[(index + difficulty) % pool.length];
}

/** Пул врагов под режим: undead (Карта, мир 1) → свой пул героев, иначе — пул подземелья. */
function pveEnemyPool(enemyArt) {
  return enemyArt === 'undead' ? MAP_UNDEAD_STANCES : PVE_MONSTER_STANCES;
}

function pveMonsterId(index, difficulty = 0) {
  return pveMonsterIdFromPool(PVE_MONSTER_STANCES, index, difficulty);
}

function pveUndeadMonsterId(index, difficulty = 0) {
  return pveMonsterIdFromPool(UNDEAD_MONSTER_IDS, index, difficulty);
}

/** Режим врагов: monsters (подземелье), undead (карта, мир 1), heroes (башня / волны). */
function resolvePveEnemyArt(ctx = {}) {
  if (ctx.enemyArt) return ctx.enemyArt;
  // Карта: у каждого мира свой бестиарий (см. MAP_WORLD_THEMES).
  if (ctx.type === 'map') return mapWorldArt(ctx.worldIdx);
  if (ctx.type === 'tower') return 'heroes';
  if (ctx.type === 'pve') return 'monsters';
  return 'heroes';
}

/**
 * Нормализация Карты под смену бестиария (1.9.39).
 *
 * Пул подземелья задан в СВОЁМ масштабе: средний стат врага подземелья
 * примерно вдвое выше, чем у пула первой Карты (пулы тюнились порознь). Если
 * просто поставить врагов подземелья на вторую и третью карты, этажи мгновенно
 * станут вдвое тяжелее — при том, что сложность Карты задаётся ступенью
 * (worldIdx × 10 + stageIdx) и mapMult, а не тем, чей арт стоит на поле.
 *
 * Поэтому на Карте базы приводятся к масштабу её опорного пула. Форма врага
 * (танк остаётся танком) сохраняется, меняется только величина.
 */
const MAP_STAT_KEYS = ['str', 'int', 'sta', 'agi', 'acc'];

function poolStatMean(ids) {
  const rows = ids.map((id) => MONSTER_BASE_STATS[id]).filter(Boolean);
  if (!rows.length) return 1;
  const total = rows.reduce(
    (sum, b) => sum + MAP_STAT_KEYS.reduce((s, k) => s + (Number(b[k]) || 0), 0), 0,
  );
  return total / (rows.length * MAP_STAT_KEYS.length);
}

const MAP_STAT_ANCHOR = poolStatMean(UNDEAD_MONSTER_IDS);

/** Множитель приведения врага к масштабу Карты (1 — если он уже в нём). */
function mapArtScale(monsterId) {
  if (UNDEAD_MONSTER_IDS.includes(monsterId)) return 1;
  if (PVE_MONSTER_STANCES.includes(monsterId)) {
    // 2.1.x: приведение ПО ГЕРОЮ, а не по среднему пула. Разброс баз внутри
    // пула battle-arena (эпик ~19–23, легендарный ~25) заметно больше, чем был
    // у удалённых монстров, и единый множитель пула давал лотерею состава:
    // тройка с легендаркой на 2-й/3-й карте выходила на 13.6% тяжелее тройки
    // той же ступени 1-й карты (коридор 10% в tests/map-worlds-theme.test.js).
    // Приведение каждого героя к опорному среднему стату Карты делает подмену
    // бестиария незаметной для сложности: любая тройка весит одинаково,
    // откуда бы ни взялась. Форма героя (танк остаётся танком) сохраняется —
    // меняется только величина.
    const base = MONSTER_BASE_STATS[monsterId];
    if (!base) return 1;
    const mean = BASE_STAT_KEYS.reduce((s, k) => s + (Number(base[k]) || 0), 0) / BASE_STAT_KEYS.length;
    return mean > 0 ? MAP_STAT_ANCHOR / mean : 1;
  }
  // Мировые боссы Карты записаны сразу в масштабе Карты.
  return 1;
}

function pickMonsterIdForArt(enemyArt, index, difficulty) {
  if (enemyArt === 'undead') return pveUndeadMonsterId(index, difficulty);
  if (enemyArt === 'monsters') return pveMonsterId(index, difficulty);
  return null;
}

function pveMonsterDisplayName(id) {
  return MONSTER_DEFS[id]?.name || HERO_BY_ID.get(id)?.name || id;
}

function pveMonsterSkills(id) {
  const skills = MONSTER_DEFS[id]?.skills || DEFAULT_MONSTER_SKILLS;
  const slotUnlock = { 1: 1, 2: 10, 3: 20, 4: 30 };
  const slotDamage = { 1: 132, 2: 72, 3: 156, 4: 236 };
  const slotCd = { 1: 3, 2: 4, 3: 5, 4: 0 };
  return skills.map((s) => ({
    ...s,
    unlockLevel: slotUnlock[s.slot] || s.unlockLevel || 1,
    damagePct: s.damagePct ?? slotDamage[s.slot] ?? 120,
    healPct: s.healPct ?? 0,
    cooldown: s.cooldown ?? slotCd[s.slot] ?? 3,
  }));
}

/** Боевой спрайт врага: герой — battle-arena стойка, монстр (мировой босс) — battle-stance. */
function pveMonsterBattleImageById(id) {
  const hero = HERO_BY_ID.get(id);
  if (hero) return hero.battleSide || hero.portrait || null;
  return `/images/monsters/battle-stance/${id}.webp?v=${MONSTER_ART_VER}`;
}

function pveMonsterBattleImage(index, difficulty = 0, pool = PVE_MONSTER_STANCES) {
  const id = pveMonsterIdFromPool(pool, index, difficulty);
  return pveMonsterBattleImageById(id);
}

function bossStanceImage(templateId) {
  return `/images/monsters/battle-stance/${templateId}.webp?v=${MONSTER_ART_VER}`;
}

// ── Генерация вражеских команд PvE (перенесено из server.js, 1.5.0) ──
const { cfg } = require('./remote-config');
const { inferRole, skillsPowerFactor, estimateBattlerPower } = require('./combat-engine');

/**
 * Целевая МОЩЬ юнита подземелья (2.1.x) — та же идея, что спасла башню
 * (pve-tower.towerTargetPower): каждый враг доводится до мощи «среднего юнита
 * пула на этом этаже», и смертоносный набор навыков получает статы ниже, а
 * пустой — выше. Винрейт этажа перестаёт зависеть от лотереи состава и
 * становится функцией монотонной кривой dungeonScaling.
 *
 * Цель считается от средней базы пула с ТЕМИ ЖЕ множителями этажа (statMult,
 * dmgMult), поэтому средняя сложность этажа не меняется — выравнивается
 * только разброс между шаблонами. Сила врагов по-прежнему задаётся
 * dungeonScaling/DUNGEON_* константами — эта функция ничего не калибрует.
 */
/**
 * Локальная дооценка смертоносности набора для нормализации подземелья.
 * estimateBattlerPower оценивает все поведения одинаково (0.10), но в
 * коротком бою (BATTLE_HP_MULT 0.3) DoT и контроль решают в разы чаще:
 * burn-трио при равной мощи давало 0% побед игрока, «пустое» трио — 100%
 * (замер F18/F19). Надбавка вводится ТОЛЬКО в зонд нормализации — глобальная
 * мощь (лидерборды, подбор соперников) не трогается.
 */
const DUNGEON_BEHAVIOR_SURCHARGE = {
  aoe: 0.25, splash: 0.10, extraAttack: 0.15, preferLowHp: 0.08,
  burn: 0.12, bleed: 0.12, wither: 0.12, poison: 0.12, curseOnHit: 0.12,
  stun: 0.20, freeze: 0.20, slow: 0.06, silence: 0.06, expose: 0.06, antiHeal: 0.06,
};

function dungeonKitSurcharge(skills) {
  let w = 0;
  for (const s of skills || []) {
    for (const [key, value] of Object.entries(s.behavior || {})) {
      if (!(value === true || (value && typeof value === 'object'))) continue;
      w += DUNGEON_BEHAVIOR_SURCHARGE[key] || 0;
    }
  }
  return w;
}

const _dungeonSkillFactorCache = new Map();
function dungeonPoolSkillFactor(skillLvl) {
  const key = Math.max(1, skillLvl | 0);
  if (_dungeonSkillFactorCache.has(key)) return _dungeonSkillFactorCache.get(key);
  let sum = 0;
  let n = 0;
  for (const id of PVE_MONSTER_STANCES) {
    const hero = HERO_BY_ID.get(id);
    if (!hero) continue;
    const active = (hero.skills || []).filter((s) => (s.unlockLevel || 1) <= key);
    sum += skillsPowerFactor({ skills: active }) + dungeonKitSurcharge(active);
    n += 1;
  }
  const value = n ? sum / n : 0;
  _dungeonSkillFactorCache.set(key, value);
  return value;
}

function dungeonUnitTargetPower(statMult, dmgMult, skillLvl) {
  const mean = dungeonPoolMeanBase();
  const stats = {
    str: Math.round(mean.str * statMult * dmgMult * MONSTER_STAT_SCALE),
    int: Math.round(mean.int * statMult * dmgMult * MONSTER_STAT_SCALE),
    sta: Math.round(mean.sta * statMult * MONSTER_STAT_SCALE),
    agi: Math.round(mean.agi * statMult * MONSTER_STAT_SCALE),
    acc: Math.round(mean.acc * statMult * MONSTER_STAT_SCALE),
  };
  const core = estimateBattlerPower({ stats, skills: [], role: 'attacker' });
  return core * (1 + dungeonPoolSkillFactor(skillLvl));
}

/** Доводка юнита подземелья до целевой мощи (см. dungeonUnitTargetPower). */
function normalizeDungeonUnit(unit, statMult, dmgMult, skillLvl, hpExtraMult = 1) {
  const active = (unit.skills || []).filter((s) => (s.level || 0) > 0);
  const target = dungeonUnitTargetPower(statMult, dmgMult, skillLvl);
  let k = 1;
  for (let iter = 0; iter < 3; iter += 1) {
    const scaleStats = (mult) => ({
      str: Math.round(unit.stats.str * k * mult), int: Math.round(unit.stats.int * k * mult),
      sta: Math.round(unit.stats.sta * k * mult), agi: Math.round(unit.stats.agi * k * mult),
      acc: Math.round(unit.stats.acc * k * mult),
    });
    const measured = estimateBattlerPower({
      stats: scaleStats(1), skills: active, role: unit.role,
      statBonuses: unit.statBonuses, critChanceBonus: unit.critChanceBonus,
    }) || 0;
    if (!(measured > 0)) return unit;
    // DoT/контроль/AoE дооцениваются (см. dungeonKitSurcharge) — смертоносный
    // набор получает статы ниже, пустой выше, при той же средней по пулу.
    const effective = measured * (1 + dungeonKitSurcharge(active));
    const step = Math.max(0.05, Math.min(3, target / effective));
    k *= step;
    if (Math.abs(1 - step) < 0.02) break;
  }
  k = Math.max(0.05, Math.min(3, k));
  const stats = {
    str: Math.round(unit.stats.str * k), int: Math.round(unit.stats.int * k),
    sta: Math.round(unit.stats.sta * k), agi: Math.round(unit.stats.agi * k),
    acc: Math.round(unit.stats.acc * k),
  };
  return {
    ...unit,
    stats,
    // Запас здоровья следует за стойкостью (та же формула и те же внешние
    // множители, что у юнита до нормализации).
    maxHp: Math.round((stats.sta * MONSTER_HP_PER_STA + 600 * MONSTER_STAT_SCALE)
      * hpExtraMult * BATTLE_HP_MULT),
  };
}

/**
 * Навык героя-врага — та же проекция, что у HERO_TEMPLATES в server.js:
 * behavior доезжает до боевого движка, nameKey/descKey — до клиента.
 */
function heroEnemySkill(s) {
  return {
    slot: s.slot,
    // Флаг пассивки (слот 4) — как в HERO_TEMPLATES: движок распознаёт
    // пассивный навык именно по нему.
    ...(s.passive ? { passive: true } : {}),
    icon: s.icon,
    name: s.name,
    unlockLevel: s.unlockLevel,
    desc: s.desc,
    damagePct: s.damagePct ?? 0,
    healPct: s.healPct ?? 0,
    durationTurns: s.durationTurns ?? 0,
    cooldown: s.cooldown ?? 0,
    nameKey: s.nameKey,
    descKey: s.descKey,
    ...(s.behavior ? { behavior: s.behavior } : {}),
  };
}

/** Сложность PvE по контексту: этаж подземелья / клетка карты / волна. */
function pveDifficulty(user, ctx = {}) {
  if (ctx.worldIdx != null && ctx.stageIdx != null) return ctx.worldIdx * 10 + ctx.stageIdx + 1;
  if (ctx.floor != null) return ctx.floor;
  if (ctx.waveNum != null) return 3 + ctx.waveNum * 2;
  return Math.max(0, user.pveTier ?? user.wins ?? 0);
}

function enemyCountForDifficulty(d, ctx = {}) {
  if (ctx.forceCount != null) return ctx.forceCount;
  // Всегда 3 врага, начиная с 1 этажа (в т.ч. боссовые этажи собираются из 3 юнитов).
  return 3;
}

/**
 * Пологая кривая сложности подземелья (1.5.8). Только type 'pve' с floor ≥ 1 —
 * Башня, Карта, волны, PvP используют свою прежнюю формулу и НЕ затронуты.
 *
 * Игрок: «данж слишком сильный — первые 10 этажей должны быть совсем лёгкими,
 * дальше плавный подъём коэффициента, а средняя сложность — только к 60–80».
 *
 * Пул врагов подземелья — mid-game по базам (средний стат ~23 против ~10 у
 * стартового отряда). Вместо ступенчатого демпфера F1–20 + стены F21+ теперь
 * одна гладкая «эффективная сложность» dd, растущая медленно:
 *   F1–10   → dd 0.30…3.0   (тривиально; демпфер силы ~0.41→0.48)
 *   F10–70  → dd 3.0…20.4   (плавный подъём; ~F70 «средняя» зона, демпфер ~0.87)
 *   дальше  → dd растёт линейно (данж бесконечный, потолка этажей нет)
 * dd задаёт уровень врага, множитель статов (демпфер) и множитель урона — всё
 * монотонно и без ступеней. Калибровка: см. tests/dungeon-lowfloor.test.js.
 * 1.6.0: мид-гейм приглушён (демпфер F70 0.97→0.87, урон 1.09→1.06) — см.
 * DUNGEON_MID_STAT_SLOPE/DUNGEON_MID_DMG_SLOPE ниже.
 */
const DUNGEON_EASY_FLOORS = 10;   // сколько стартовых этажей держим тривиальными
const DUNGEON_EASY_SLOPE = 0.30;  // прирост dd на этаж в лёгкой зоне (F1–10)
// 1.9.1 (решение владельца): «до 500 этажа средне-легко, дальше сложность растёт
// по чуть-чуть». Раньше кривая упиралась в стену уже к F150–200 (враги вдвое
// сильнее развитого отряда), а после F110 шла по 0.5 dd за этаж и делала глубину
// бессмысленной. Теперь средняя зона растянута до F500 (dd 3 → 90 ≈ 0.85 мощи
// максимального отряда), а дальше наклон вчетверо мягче.
const DUNGEON_MID_FLOOR = 500;
const DUNGEON_MID_SLOPE = 0.178;  // F10 → F500
// Хвост после F500 — мягче (решение владельца, замер tail-variants): на глубоком
// фронтире бой шёл 2-4 раунда (враги ~93 уровня против L60-80) и HP/навыки не
// успевали отыграть. Сжатие 0.045 → 0.040: F1000 винрейт 32→55%, F2100 39→67%,
// бои 12.7→14.5-25 раундов, низ (F≤500) и таймауты не тронуты. Оверрайд — из
// админки ключом dungeon.tailSlope (remote-config, группа «Сложность»).
const DUNGEON_TAIL_SLOPE = 0.040; // после F500
// Старые зоны (RAMP F10–80, DEEP F80–110, HARD F110+) убраны в 1.9.1 вместе с
// «стеной» на F110: кривая теперь состоит из лёгкой зоны, средней до F500 и
// пологого хвоста (см. DUNGEON_MID_SLOPE / DUNGEON_TAIL_SLOPE выше).

function dungeonEffectiveDifficulty(floor) {
  const f = Math.max(1, Number(floor) || 1);
  const ddAtEasy = DUNGEON_EASY_FLOORS * DUNGEON_EASY_SLOPE;
  if (f <= DUNGEON_EASY_FLOORS) return f * DUNGEON_EASY_SLOPE;
  const midFloor = cfg('dungeon.midFloor', DUNGEON_MID_FLOOR);
  const midSlope = cfg('dungeon.midSlope', DUNGEON_MID_SLOPE);
  const tailSlope = cfg('dungeon.tailSlope', DUNGEON_TAIL_SLOPE);
  if (f <= midFloor) return ddAtEasy + (f - DUNGEON_EASY_FLOORS) * midSlope;
  const ddAtMid = ddAtEasy + (midFloor - DUNGEON_EASY_FLOORS) * midSlope;
  return ddAtMid + (f - midFloor) * tailSlope;
}

/** Уровень/демпфер статов/множитель урона врага для этажа подземелья. */
// 1.6.0: нёрф мид-гейма (владелец: «монстры стали слишком сильными»). Стартовая
// зона (dd≤3, F1–10) НЕ тронута; дальше демпфер и урон растут медленнее
// (0.028→0.022 и 0.012→0.010 за dd). Стена F110+ сохраняется: крутой рост dd
// (0.5/этаж) никуда не делся, множители монотонны и на глубине >1.
const DUNGEON_MID_STAT_SLOPE = 0.022; // было 0.028 — мид-гейм (F30–100) полегче
const DUNGEON_MID_DMG_SLOPE = 0.010;  // было 0.012
// 2.1.x: наклон УРОВНЯ врага подземелья за dd (см. buildEnemyHeroTeam) —
// слот-3 (unlock 5) открывается ~к F80, а не к F21–23.
const DUNGEON_LEVEL_SLOPE = 0.30;

// 1.7.0: владелец — «монстров подземелья уменьшить на 15%». Глобальный ×0.85 к
// демпферу статов (HP через sta и урон через str/int — оба идут от statMult,
// поэтому минус ровно 15% «силы»). Форма кривой (тривиальный старт F1–10, средняя
// зона к F60–80, стена F110+) сохранена — множитель идёт «поверх», slope'ы и dd
// не тронуты. dmgMult-кривую НЕ множим, иначе статы урона (statMult × dmgMult)
// получили бы двойной нёрф ×0.72. Боссы данжа — тот же ×0.85 через
// DUNGEON_BOSS_POWER в server.js (1.6→1.36); HP-бюджет босса сохранён.
const DUNGEON_MONSTER_NERF = 0.85;

/**
 * Надбавки сложности подземелья, по решениям владельца. Держим их СПИСКОМ, а не
 * одним слитым числом: так видно каждое решение и любое можно отменить, не
 * гадая, что означает, скажем, 1.3225.
 *
 *   2.0.19 — «данж игроки проходят много уровней, сделай сложнее на 15%»;
 *   2.0.28 — «усложни подземелье процентов на 15» (ещё раз, поверх первой);
 *   2.0.29 — «подыми сложность ещё на 15 процентов» (третья, поверх обеих).
 *
 * Множитель идёт ПОВЕРХ демпфера DUNGEON_MONSTER_NERF, а не правкой его самого:
 * прежнее решение «уменьшить на 15%» тоже должно оставаться читаемым.
 *
 * Боссы этажей поднимаются тем же множителем — DUNGEON_BOSS_POWER в server.js
 * выведен из него же, иначе боссовый этаж оказался бы легче обычного.
 */
const DUNGEON_DIFFICULTY_BUMPS = [1.15, 1.15, 1.15];
const DUNGEON_DIFFICULTY_BUMP = DUNGEON_DIFFICULTY_BUMPS.reduce((a, b) => a * b, 1);

/**
 * Константы босс-этажей подземелья — ЕДИНЫЙ источник для server.js
 * (dungeonBossScale → buildSuperMonsterTeam) и dungeon-winrate-sim (2.1.x).
 * Раньше значения дублировались в трёх местах и регулярно расходились:
 * к моменту переноса сим считал босса с POWER 0.9, а боевая игра — с
 * 0.82×BUMP = 1.25, то есть замеры сима занижали силу живого босса на 28%.
 */
// 1.9.59+ (elimination, бой до уничтожения): босса надо ДОБИТЬ, «пережить по
// очкам» больше нельзя. POWER < 1 не «слабее моба»: у босса базовые статы
// шаблона и +4 уровня (DUNGEON_BOSS_LEVEL_BONUS). Ежедневный/мировой/гильд-
// боссы не затронуты — у них свои модули (daily-boss.js, routes/world-boss.js,
// routes/guild.js).
// 2.1.x: перекалибровка под BATTLE_HP_MULT 0.3 и новую кривую миньонов
// (скелет + нормализация мощи). Свип POWER на стартовом отряде (200 боёв на
// этаж, нейтральная неделя): 1.25 → F30 = 18% (стена посреди лёгкой зоны),
// 1.0 → 77%, 0.85 → 95%, при F10/F20 = 100% во всех точках. Выбрано
// 0.56×BUMP ≈ 0.85: босс-этаж — заметная, но проходимая ступень на фоне
// ~99–100% соседних этажей, коридор F10 ≥75% держится с запасом.
const DUNGEON_BOSS_POWER = 0.56 * DUNGEON_DIFFICULTY_BUMP;  // во сколько раз босс сильнее обычного моба этажа
const DUNGEON_BOSS_HP = 1.1;      // множитель HP-бюджета босса
const DUNGEON_BOSS_LEVEL_BONUS = 4;

/** Масштаб босс-этажа подземелья (scale-ветка buildSuperMonsterTeam). */
function dungeonBossScale(floor) {
  const s = dungeonScaling(floor);
  const level = s.level + DUNGEON_BOSS_LEVEL_BONUS;
  return {
    level,
    statMult: (1 + (level - 1) * 0.055) * s.powerMult * DUNGEON_BOSS_POWER,
    dmgMult: s.dmgMult,
    hpMult: DUNGEON_BOSS_HP,
  };
}
// 1.9.1: герои подняты ×3 (scaleHeroStats в server.js). Враги идут тем же
// множителем — сложность PvE от подъёма не меняется, растут только числа.
const { MONSTER_STAT_SCALE, MONSTER_HP_PER_STA, BATTLE_HP_MULT } = require('./combat-scale');
function dungeonScaling(floor) {
  const dd = dungeonEffectiveDifficulty(floor);
  const easyDd = Math.min(dd, DUNGEON_EASY_FLOORS * DUNGEON_EASY_SLOPE);
  const midDd = Math.max(0, dd - DUNGEON_EASY_FLOORS * DUNGEON_EASY_SLOPE);
  return {
    dd,
    level: Math.max(1, Math.round(1 + dd * 0.68)),
    powerMult: 0.40 + easyDd * 0.028 + midDd * DUNGEON_MID_STAT_SLOPE, // ~0.41 (F1) → ~0.87 (F70)
    dmgMult: 0.85 + easyDd * 0.012 + midDd * DUNGEON_MID_DMG_SLOPE,    // ~0.85 (F1) → ~1.06 (F70)
  };
}

function isDungeonFloor(ctx = {}) {
  const floor = Number(ctx.floor);
  return ctx.type === 'pve' && Number.isFinite(floor) && floor >= 1;
}

/**
 * Нормализация шаблонов подземелья (2.1.x) — по образцу башни
 * (TOWER_TEMPLATE_SPREAD в pve-tower): характер шаблона ограничен spread'ом
 * вокруг средней базы пула. Танк остаётся танком (форма статов сохраняется
 * в пределах spread), но перестаёт быть вдвое сильнее соседа по этажу.
 *
 * Зачем: состав этажа выбирался сидом из пула, и соседние этажи качало на
 * 30–100 п.п. винрейта (аудит: стена F22→F23 100%→8.7%, F25 легче F24) —
 * три AoE-мага против трёх ассасинов при одинаковой «силе этажа».
 *
 * ВАЖНО: одного spread'а оказалось недостаточно — после него качели
 * сохранялись (80–95 п.п.), потому что решает не стат-вес шаблона, а его
 * НАБОР НАВЫКОВ и архетип трио. Полная связка, давшая монотонную кривую:
 *   1. spread-нормализация баз (эта константа);
 *   2. доводка каждого юнита до целевой мощи этажа с дооценкой DoT/контроля
 *      (normalizeDungeonUnit + dungeonKitSurcharge);
 *   3. архетипный скелет отряда «1 танк + 1 боец + 1 маг» с серийной
 *      ротацией (один слот за этаж) — см. buildEnemyHeroTeam;
 *   4. ростер пула 8 → 6 (ba_celestial/ba_magma убраны — единственное
 *      непроходимое трио пула, см. PVE_MONSTER_STANCES);
 *   5. замедленный рост уровня врага (DUNGEON_LEVEL_SLOPE) — AoE-нюки слота-3
 *      открываются ~к F80, а не к F21–23.
 * Итоговый замер на стартовом отряде (200 боёв/этаж, нейтральная неделя):
 * F1–F35 винрейт 98–100% на КАЖДОМ этаже — ни обрывов, ни подъёмов; глубина
 * для развитых отрядов: L15 → F80 76%, L25 → F80 95%, L40 → F150 3%
 * (стена глубины уходит дальше зоны «средне к F60–80»).
 */
const DUNGEON_TEMPLATE_SPREAD = 0.10;

/** Средняя база пула подземелья по каждому стату (источник опоры spread'а). */
function dungeonPoolMeanBase() {
  const rows = PVE_MONSTER_STANCES.map((id) => MONSTER_BASE_STATS[id]).filter(Boolean);
  const mean = {};
  for (const key of BASE_STAT_KEYS) {
    mean[key] = rows.reduce((s, b) => s + (Number(b[key]) || 0), 0) / (rows.length || 1);
  }
  return mean;
}

/**
 * База врага подземелья после spread-нормализации: средняя пула + характер
 * шаблона, обрезанный до ±DUNGEON_TEMPLATE_SPREAD. Для ид из чужих пулов
 * (Карта, мировые боссы) — исходная база без изменений.
 */
function dungeonNormalizedBase(monsterId) {
  const own = MONSTER_BASE_STATS[monsterId];
  if (!own || !PVE_MONSTER_STANCES.includes(monsterId)) return own;
  const mean = dungeonPoolMeanBase();
  const out = { ...own };
  for (const key of BASE_STAT_KEYS) {
    const m = mean[key] || 1;
    const ratio = m > 0 ? (Number(own[key]) || m) / m : 1;
    out[key] = m * Math.max(1 - DUNGEON_TEMPLATE_SPREAD, Math.min(1 + DUNGEON_TEMPLATE_SPREAD, ratio));
  }
  return out;
}

function buildEnemyHeroTeam(user, ctx = {}) {
  const difficulty = ctx.difficulty ?? pveDifficulty(user, ctx);
  const count = enemyCountForDifficulty(difficulty, ctx);
  const used = new Set();
  const monsterIds = [];
  const pool = pveEnemyPool(ctx.enemyArt);
  const dungeon = isDungeonFloor(ctx);

  // Форс-моб в центр (напр. мировой босс Карты на 10-м этаже).
  if (ctx.forceMonsterId && MONSTER_BASE_STATS[ctx.forceMonsterId]) {
    monsterIds.push(ctx.forceMonsterId);
    used.add(ctx.forceMonsterId);
  }

  for (let i = monsterIds.length; i < count; i += 1) {
    const candidates = pool.filter((id) => !used.has(id));
    if (!candidates.length) break;
    let id;
    if (dungeon) {
      /**
       * Подземелье: АРХЕТИПНЫЙ СКЕЛЕТ отряда с ротацией (2.1.x). Отряд этажа —
       * ровно 1 танк + 1 боец + 1 маг из подпулов, конкретные герои меняются
       * с разными периодами (3/4/5 этажей по слотам), поэтому за этаж меняется
       * максимум один слот (два — на НОК-парах 12/15/20…, все три — на каждом
       * 30-м, он же боссовый).
       *
       * Почему так: лотерея сида собирала синергийные ловушки — «2 танка +
       * AoE-маг» (стена: игрок не пробивает две стены, пока AoE выжигает
       * отряд) и «три ассасина» (бесплатный этаж). Замер после spread- и
       * power-нормализаций: качели сохранялись 80–95 п.п. между соседними
       * этажами — дело не в статах шаблонов, а в АРХЕТИПЕ трио. Скелет
       * ограничивает класс синергий; плавность добивается периодами ротации
       * (за этаж меняется не больше одного слота, кроме каждого 30-го).
       */
      const roleOf = (mid) => MONSTER_BASE_STATS[mid]?.role || 'attacker';
      const tanks = pool.filter((mid) => roleOf(mid) === 'tank');
      const magesRaw = pool.filter((mid) => roleOf(mid) === 'mage');
      const fighters = pool.filter((mid) => !tanks.includes(mid) && !magesRaw.includes(mid));
      // Порядок слотов — от МЯГКОГО к ЖЁСТКОМУ (замер смертоносности соло-трио
      // против стартового отряда на скейлинге F21: timewarden 100% побед,
      // lich 21%, celestial 9%; танки и ассасины см. комментарий к скелету).
      // Ротация идёт по нарастающей — ступени сложности не прыгают вниз.
      const MAGE_ORDER = ['ba_timewarden', 'ba_lich', 'ba_celestial'];
      const mages = MAGE_ORDER.filter((id) => magesRaw.includes(id))
        .concat(magesRaw.filter((id) => !MAGE_ORDER.includes(id)));
      const f = Math.max(1, Number(ctx.floor) || 1);
      // СЕРИЙНАЯ ротация: за этаж меняется ровно ОДИН слот (танк — на f%3==0,
      // боец — на f%3==1, маг — на f%3==2). Замер: при смене двух слотов
      // разом (периоды 3/4/5, НОК-пары) соседние этажи качало до 80 п.п.
      const skeleton = [];
      if (tanks.length) skeleton.push(tanks[Math.floor(f / 3) % tanks.length]);
      if (fighters.length) skeleton.push(fighters[Math.floor((f + 2) / 3) % fighters.length]);
      if (mages.length) skeleton.push(mages[Math.floor((f + 1) / 3) % mages.length]);
      // ctx.skeletonOffset — сдвиг по скелету (босс-этаж: миньоны берутся со
      // слотов боец+маг, слот танка занимает босс; иначе босс-танк + танк
      // скелета собирали архетип «две стены» — стену F40, замер 0–2%).
      const offset = Math.max(0, Number(ctx.skeletonOffset) || 0);
      const pick = skeleton[i + offset];
      id = pick && !used.has(pick)
        ? pick
        : candidates[0];
    } else {
      const seed = difficulty * 17 + i * 31 + (Number(ctx.floor) || 0) * 7 + (Number(ctx.worldIdx) || 0) * 13;
      // если редкость выбрана, но все уже заняты — берём любую доступную из пула
      id = candidates[Math.abs(seed) % candidates.length];
    }
    monsterIds.push(id);
    used.add(id);
  }

  // Подземелье (type 'pve' с floor): пологая кривая dungeonScaling — F1–10
  // тривиальны, плавный подъём, «средне» к F60–80 (см. коммент выше).
  // Высокоэтажный демпфер роста Башни (1.5.7): кривая была слишком крутой — даже
  // максовый отряд упирался в стену на ~80 этаже. С 21 этажа рост уровня/силы/
  // урона замедляется. Подземелье теперь идёт своей кривой; Карта и волны — нет.
  const softHighFloor = ctx.type === 'tower' && difficulty > 20;
  let level;
  let baseGrowth;
  let dmgMult;
  let dungeonPower = 1;
  let levelFloat = null;
  if (dungeon) {
    const s = dungeonScaling(ctx.floor);
    // Уровень врага — СВОЯ формула, а не s.level (2.1.x): движок открывает
    // навыки по уровню юнита (unlock 5 = слот-3), и прежний рост (dd×0.68)
    // открывал AoE-нюки и стан-чейны уже к F21–23 — посреди лёгкой зоны это
    // давало обрыв винрейта 100→1 за этаж (замер). Теперь слот-3 открывается
    // ~к F80 (dd 13.3), где ему и место по задумке «средне к F60–80».
    // Сила при этом идёт демпфером s.powerMult (она от уровня не зависит).
    level = Math.max(1, Math.round(1 + s.dd * DUNGEON_LEVEL_SLOPE));
    // Гладкий рост силы — по НЕОКРУГЛЁННОМУ уровню (2.1.x): округление level
    // давало квантование statMult до +4% между этажами, а на «ноже» зоны
    // паритета это обрыв винрейта в 30 п.п. при том же составе. Целое level
    // остаётся для отображения и skillLvl.
    levelFloat = 1 + s.dd * 0.68;
    baseGrowth = 1;            // весь рост силы подземелья заложен в демпфер s.powerMult
    dungeonPower = s.powerMult * DUNGEON_MONSTER_NERF * DUNGEON_DIFFICULTY_BUMP;
    dmgMult = s.dmgMult;
  } else if (softHighFloor) {
    // 1.9.1 (решение владельца): «в башне до 100 легко, потом сложность растёт,
    // но не слишком быстро». Прежние наклоны (0.28 уровня, 0.018 статов, 0.009
    // урона за этаж) ставили стену уже к F50–60: развитый отряд середины игры
    // видел на F100 врагов вдвое сильнее себя. Новые наклоны держат F100 на
    // ~0.7 от мощи такого отряда, паритет уходит к F170–180, дальше рост пологий.
    level = Math.round(13 + (difficulty - 20) * 0.08);
    baseGrowth = 1.84 + (difficulty - 20) * 0.004;
    dmgMult = 1.4 + (difficulty - 20) * 0.002;
  } else {
    level = Math.max(1, Math.floor(2 + difficulty * 0.55));
    baseGrowth = 1 + difficulty * 0.042;
    dmgMult = 1 + difficulty * 0.02;
  }
  // Карта была слишком лёгкой (проходилась стартовыми героями без прокачки) —
  // множитель ×1.7 делает врагов карты ощутимо сильнее.
  const mapMult = ctx.type === 'map' ? 1.7 : 1;
  const powerMult = baseGrowth * mapMult * dungeonPower;
  const bossMult = ctx.isBoss ? 1.4 : 1;
  const waveMult = ctx.waveScale || 1;

  return monsterIds.map((monsterId, i) => {
    const lvl = level + i;
    const lvlF = levelFloat != null ? levelFloat + i : lvl;
    const statMult = (1 + (lvlF - 1) * 0.055) * powerMult * bossMult * waveMult;
    // Подземелье: spread-нормализация характера шаблона вокруг опоры пула
    // (2.1.x, см. dungeonNormalizedBase) — убирает стат-лотерею составов.
    const base = dungeon ? dungeonNormalizedBase(monsterId) : MONSTER_BASE_STATS[monsterId];
    // Карта: приводим базу к масштабу её опорного пула, иначе враги
    // подземелья на 2-й и 3-й картах оказались бы вдвое сильнее пула 1-й.
    const artScale = ctx.type === 'map' ? mapArtScale(monsterId) : 1;
    const stats = {
      str: Math.round(base.str * artScale * statMult * dmgMult * MONSTER_STAT_SCALE),
      int: Math.round(base.int * artScale * statMult * dmgMult * MONSTER_STAT_SCALE),
      sta: Math.round(base.sta * artScale * statMult * MONSTER_STAT_SCALE),
      agi: Math.round(base.agi * artScale * statMult * MONSTER_STAT_SCALE),
      acc: Math.round(base.acc * artScale * statMult * MONSTER_STAT_SCALE),
    };
    const skillLvl = Math.min(40, Math.max(1, Math.floor(lvl / 2)));
    const typeMods = getMonsterTypeMods(monsterId);
    // Тот же боевой множитель, что у героев (см. heroToBattler): сложность
    // PvE не должна ехать от того, что бои стали длиннее.
    const maxHp = Math.round((stats.sta * MONSTER_HP_PER_STA + 600 * MONSTER_STAT_SCALE)
      * waveMult * (typeMods?.hpMult || 1) * BATTLE_HP_MULT);
    const scaledStats = {
      ...stats,
      agi: Math.round(stats.agi * (typeMods?.agiMult || 1)),
    };
    const role = base.role || inferRole(scaledStats);
    // Слабость видна игроку до боя (карточка этажа) и усиливает урон «своего» класса.
    const weakTo = monsterWeakness(monsterId, role);
    const common = {
      templateId: monsterId,
      element: base.element,
      rarity: base.rarity,
      level: lvl,
      stats: scaledStats,
      maxHp,
      damageMult: (typeMods?.damageMult || 1),
      critChanceBonus: typeMods?.critBonus || 0,
      statBonuses: typeMods?.defPct ? { defensePct: typeMods.defPct } : {},
      role,
      weakTo,
      isBoss: !!ctx.isBoss,
    };
    // Герой battle-arena (2.1.x): unitType 'hero', родной набор навыков с
    // behavior и спрайт battle-arena — тот же путь отрисовки, что у врагов Башни.
    const hero = HERO_BY_ID.get(monsterId);
    if (hero) {
      const unit = {
        ...common,
        unitType: 'hero',
        name: hero.name || monsterId,
        image: hero.battleSide || hero.portrait || null,
        skills: (hero.skills || []).map((s) => ({
          ...heroEnemySkill(s),
          level: s.unlockLevel <= skillLvl ? skillLvl : 0,
        })),
      };
      // Подземелье: доводка до целевой мощи этажа (2.1.x) — винрейт этажа
      // перестаёт быть лотереей набора навыков конкретного шаблона.
      return dungeon ? normalizeDungeonUnit(unit, statMult, dmgMult, skillLvl, waveMult * (typeMods?.hpMult || 1)) : unit;
    }
    // Мировой босс (forceMonsterId) — монстр со своим артом и набором навыков.
    const monsterSkills = pveMonsterSkills(monsterId);
    return {
      ...common,
      monsterId,
      unitType: 'monster',
      name: pveMonsterDisplayName(monsterId),
      nameKey: pveMonsterNameKey(monsterId),
      image: pveMonsterBattleImageById(monsterId),
      skills: monsterSkills.map(s => ({
        ...s,
        level: s.unlockLevel <= skillLvl ? skillLvl : 0,
      })),
    };
  });
}

module.exports = {
  MONSTER_STAT_SCALE,
  MONSTER_HP_PER_STA,
  DUNGEON_DIFFICULTY_BUMP,
  DUNGEON_DIFFICULTY_BUMPS,
  MONSTER_WEAKNESS,
  monsterWeakness,
  PVE_MONSTER_STANCES,
  MAP_UNDEAD_STANCES,
  MAP_WORLD_THEMES,
  MAP_STAT_ANCHOR,
  MAP_HERO_POOL_ANCHOR_MEAN,
  MAP_HERO_POOL_BASE_SCALE,
  DUNGEON_HERO_POOL_ANCHOR_MEAN,
  DUNGEON_HERO_POOL_BASE_SCALE,
  mapWorldArt,
  mapWorldBossId,
  mapArtScale,
  poolStatMean,
  UNDEAD_MONSTER_IDS,
  MONSTER_DEFS,
  DEFAULT_MONSTER_SKILLS,
  MONSTER_TYPE_MODS,
  MONSTER_BASE_STATS,
  getMonsterTypeMods,
  resolvePveEnemyArt,
  pickMonsterIdForArt,
  pveEnemyPool,
  pveMonsterIdFromPool,
  pveMonsterId,
  pveUndeadMonsterId,
  pveMonsterDisplayName,
  pveMonsterNameKey,
  pveMonsterSkills,
  pveMonsterBattleImage,
  pveMonsterBattleImageById,
  bossStanceImage,
  pveDifficulty,
  enemyCountForDifficulty,
  isDungeonFloor,
  dungeonEffectiveDifficulty,
  dungeonScaling,
  DUNGEON_TEMPLATE_SPREAD,
  dungeonPoolMeanBase,
  dungeonNormalizedBase,
  dungeonUnitTargetPower,
  dungeonKitSurcharge,
  normalizeDungeonUnit,
  DUNGEON_MONSTER_NERF,
  DUNGEON_LEVEL_SLOPE,
  DUNGEON_BOSS_POWER,
  DUNGEON_BOSS_HP,
  DUNGEON_BOSS_LEVEL_BONUS,
  dungeonBossScale,
  buildEnemyHeroTeam,
};
