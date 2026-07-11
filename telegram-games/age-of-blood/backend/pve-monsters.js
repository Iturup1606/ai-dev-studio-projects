/**
 * PvE monster configuration: art, names and combat skill kits.
 * Stats are still scaled from enemy templates, but monsters get their own skill names.
 */

/** Bump when monster PNGs are regenerated (cache bust). */
const MONSTER_ART_VER = '5';

const DEFAULT_MONSTER_SKILLS = [
  { slot: 1, icon: '🗡️', name: 'Дикий Удар', unlockLevel: 1 },
  { slot: 2, icon: '🌀', name: 'Яростная Волна', unlockLevel: 1 },
  { slot: 3, icon: '🩸', name: 'Инстинкт Выживания', unlockLevel: 30 },
  { slot: 4, icon: '💥', name: 'Первобытная Ярость', unlockLevel: 40 },
];

const MONSTER_DEFS = {
  goblin: {
    name: 'Гоблин',
    skills: [
      { slot: 1, icon: '🔪', name: 'Ржавый Выпад', unlockLevel: 1 },
      { slot: 2, icon: '🧨', name: 'Грязная Засада', unlockLevel: 1 },
      { slot: 3, icon: '💨', name: 'Юркий Отскок', unlockLevel: 30 },
      { slot: 4, icon: '☠️', name: 'Шквал Клинков', unlockLevel: 40 },
    ],
  },
  wolf: {
    name: 'Волк',
    skills: [
      { slot: 1, icon: '🐺', name: 'Клык Охотника', unlockLevel: 1 },
      { slot: 2, icon: '🩸', name: 'Кровавый Прыжок', unlockLevel: 1 },
      { slot: 3, icon: '🌕', name: 'Вой Стаи', unlockLevel: 30 },
      { slot: 4, icon: '⚡', name: 'Разрывающий Бросок', unlockLevel: 40 },
    ],
  },
  skeleton: {
    name: 'Скелет',
    skills: [
      { slot: 1, icon: '🦴', name: 'Костяной Удар', unlockLevel: 1 },
      { slot: 2, icon: '⚔️', name: 'Ржавый Разрез', unlockLevel: 1 },
      { slot: 3, icon: '☠️', name: 'Прах Воскрешения', unlockLevel: 30 },
      { slot: 4, icon: '💀', name: 'Марш Мертвецов', unlockLevel: 40 },
    ],
  },
  slime: {
    name: 'Слизень',
    skills: [
      { slot: 1, icon: '🧪', name: 'Кислотный Плевок', unlockLevel: 1 },
      { slot: 2, icon: '🫧', name: 'Липкая Волна', unlockLevel: 1 },
      { slot: 3, icon: '♻️', name: 'Желе-Реген', unlockLevel: 30 },
      { slot: 4, icon: '☣️', name: 'Токсичный Разлив', unlockLevel: 40 },
    ],
  },
  spider: {
    name: 'Паук',
    skills: [
      { slot: 1, icon: '🕷️', name: 'Ядовитый Укус', unlockLevel: 1 },
      { slot: 2, icon: '🕸️', name: 'Паучья Сеть', unlockLevel: 1 },
      { slot: 3, icon: '🩸', name: 'Парализующий Яд', unlockLevel: 30 },
      { slot: 4, icon: '💢', name: 'Рой Хелицер', unlockLevel: 40 },
    ],
  },
  orc: {
    name: 'Орк',
    skills: [
      { slot: 1, icon: '🪓', name: 'Топор Вожака', unlockLevel: 1 },
      { slot: 2, icon: '💢', name: 'Боевой Рёв', unlockLevel: 1 },
      { slot: 3, icon: '🛡️', name: 'Кожа Воина', unlockLevel: 30 },
      { slot: 4, icon: '🌋', name: 'Разлом Земли', unlockLevel: 40 },
    ],
  },
  bat: {
    name: 'Летучая мышь',
    skills: [
      { slot: 1, icon: '🦇', name: 'Ночной Укус', unlockLevel: 1 },
      { slot: 2, icon: '🌫️', name: 'Тень Крыла', unlockLevel: 1 },
      { slot: 3, icon: '🌀', name: 'Эхо Пещеры', unlockLevel: 30 },
      { slot: 4, icon: '🩸', name: 'Кровавый Вихрь', unlockLevel: 40 },
    ],
  },
  zombie: {
    name: 'Зомби',
    skills: [
      { slot: 1, icon: '🧟', name: 'Гнилой Укус', unlockLevel: 1 },
      { slot: 2, icon: '🤢', name: 'Трупный Смрад', unlockLevel: 1 },
      { slot: 3, icon: '⛓️', name: 'Мёртвая Хватка', unlockLevel: 30 },
      { slot: 4, icon: '☠️', name: 'Чума Бездны', unlockLevel: 40 },
    ],
  },
  wraith: {
    name: 'Дух',
    skills: [
      { slot: 1, icon: '👻', name: 'Призрачный Каскад', unlockLevel: 1 },
      { slot: 2, icon: '🌫️', name: 'Туман Ужаса', unlockLevel: 1 },
      { slot: 3, icon: '🕯️', name: 'Саван Тишины', unlockLevel: 30 },
      { slot: 4, icon: '💀', name: 'Похищение Души', unlockLevel: 40 },
    ],
  },
  troll: {
    name: 'Тролль',
    skills: [
      { slot: 1, icon: '🔨', name: 'Дробящий Кулак', unlockLevel: 1 },
      { slot: 2, icon: '🪨', name: 'Камнепад', unlockLevel: 1 },
      { slot: 3, icon: '♻️', name: 'Грубая Регенерация', unlockLevel: 30 },
      { slot: 4, icon: '💥', name: 'Ярость Титана', unlockLevel: 40 },
    ],
  },
  imp: {
    name: 'Бес',
    skills: [
      { slot: 1, icon: '🔥', name: 'Искра Преисподней', unlockLevel: 1 },
      { slot: 2, icon: '😈', name: 'Подлый Смешок', unlockLevel: 1 },
      { slot: 3, icon: '🌀', name: 'Демонический Прыжок', unlockLevel: 30 },
      { slot: 4, icon: '🌋', name: 'Пекельный Всплеск', unlockLevel: 40 },
    ],
  },
  bear: {
    name: 'Медведь',
    skills: [
      { slot: 1, icon: '🐻', name: 'Удар Лапой', unlockLevel: 1 },
      { slot: 2, icon: '🩸', name: 'Разрыв Когтями', unlockLevel: 1 },
      { slot: 3, icon: '🛡️', name: 'Толстая Шкура', unlockLevel: 30 },
      { slot: 4, icon: '💢', name: 'Звериный Рывок', unlockLevel: 40 },
    ],
  },
  bandit: {
    name: 'Разбойник',
    skills: [
      { slot: 1, icon: '🗡️', name: 'Подлый Прокол', unlockLevel: 1 },
      { slot: 2, icon: '💣', name: 'Дымовая Бомба', unlockLevel: 1 },
      { slot: 3, icon: '👣', name: 'Шаг Разбойника', unlockLevel: 30 },
      { slot: 4, icon: '☠️', name: 'Казнь Тракта', unlockLevel: 40 },
    ],
  },
  lizardman: {
    name: 'Ящеролюд',
    skills: [
      { slot: 1, icon: '🦎', name: 'Копьё Чешуи', unlockLevel: 1 },
      { slot: 2, icon: '🛡️', name: 'Хвостовой Удар', unlockLevel: 1 },
      { slot: 3, icon: '♨️', name: 'Холодная Кровь', unlockLevel: 30 },
      { slot: 4, icon: '⚡', name: 'Древний Инстинкт', unlockLevel: 40 },
    ],
  },
  mushroom: {
    name: 'Гриб-монстр',
    skills: [
      { slot: 1, icon: '🍄', name: 'Споровый Удар', unlockLevel: 1 },
      { slot: 2, icon: '☣️', name: 'Ядовитое Облако', unlockLevel: 1 },
      { slot: 3, icon: '🌱', name: 'Мицелий Восстановления', unlockLevel: 30 },
      { slot: 4, icon: '💥', name: 'Взрыв Спор', unlockLevel: 40 },
    ],
  },
  ghost: {
    name: 'Привидение',
    skills: [
      { slot: 1, icon: '👻', name: 'Ледяное Касание', unlockLevel: 1 },
      { slot: 2, icon: '🌫️', name: 'Бестелесный Проход', unlockLevel: 1 },
      { slot: 3, icon: '🕯️', name: 'Плач Призрака', unlockLevel: 30 },
      { slot: 4, icon: '💀', name: 'Полуночный Приговор', unlockLevel: 40 },
    ],
  },
  harpy: {
    name: 'Гарпия',
    skills: [
      { slot: 1, icon: '🪽', name: 'Когти Бури', unlockLevel: 1 },
      { slot: 2, icon: '🌪️', name: 'Вихрь Перьев', unlockLevel: 1 },
      { slot: 3, icon: '🔊', name: 'Пронзительный Крик', unlockLevel: 30 },
      { slot: 4, icon: '⚡', name: 'Пикирование Смерти', unlockLevel: 40 },
    ],
  },
  minotaur: {
    name: 'Минотавр',
    skills: [
      { slot: 1, icon: '🪓', name: 'Лабиринтный Размах', unlockLevel: 1 },
      { slot: 2, icon: '💢', name: 'Бешеный Таран', unlockLevel: 1 },
      { slot: 3, icon: '🛡️', name: 'Шкура Чудовища', unlockLevel: 30 },
      { slot: 4, icon: '🌋', name: 'Гнев Лабиринта', unlockLevel: 40 },
    ],
  },
  gargoyle: {
    name: 'Горгулья',
    skills: [
      { slot: 1, icon: '🪨', name: 'Каменный Коготь', unlockLevel: 1 },
      { slot: 2, icon: '🪽', name: 'Падение с Небес', unlockLevel: 1 },
      { slot: 3, icon: '⛰️', name: 'Гранитный Панцирь', unlockLevel: 30 },
      { slot: 4, icon: '💥', name: 'Проклятый Обвал', unlockLevel: 40 },
    ],
  },
  swamp_hag: {
    name: 'Болотная Ведьма',
    skills: [
      { slot: 1, icon: '🧪', name: 'Болотный Сгусток', unlockLevel: 1 },
      { slot: 2, icon: '☣️', name: 'Топкий Туман', unlockLevel: 1 },
      { slot: 3, icon: '💜', name: 'Хворь Трясин', unlockLevel: 30 },
      { slot: 4, icon: '🌑', name: 'Проклятие Топи', unlockLevel: 40 },
    ],
  },
  frostfang: {
    name: 'Ледоклык',
    skills: [
      { slot: 1, icon: '🧊', name: 'Морозный Укус', unlockLevel: 1 },
      { slot: 2, icon: '❄️', name: 'Северный Вой', unlockLevel: 1 },
      { slot: 3, icon: '🛡️', name: 'Ледяная Шкура', unlockLevel: 30 },
      { slot: 4, icon: '🌨️', name: 'Вьюга Клыков', unlockLevel: 40 },
    ],
  },
  infernal_rift_demon: { name: 'Infernal Rift Demon', skills: [
    { slot: 1, icon: '🔥', name: 'Ember Claw', unlockLevel: 1 },
    { slot: 2, icon: '💥', name: 'Rift Roar', unlockLevel: 1 },
    { slot: 3, icon: '🌋', name: 'Molten Hide', unlockLevel: 20 },
    { slot: 4, icon: '☄️', name: 'Infernal Collapse', unlockLevel: 30 },
  ] },
  shadow_wolf: { name: 'Shadow Wolf', skills: [
    { slot: 1, icon: '🐺', name: 'Spectral Bite', unlockLevel: 1 },
    { slot: 2, icon: '🌑', name: 'Night Pounce', unlockLevel: 1 },
    { slot: 3, icon: '💨', name: 'Umbral Dash', unlockLevel: 20 },
    { slot: 4, icon: '🌀', name: 'Pack of Echoes', unlockLevel: 30 },
  ] },
  bloodwing_spider: { name: 'Bloodwing Spider', skills: [
    { slot: 1, icon: '🕷️', name: 'Crimson Fang', unlockLevel: 1 },
    { slot: 2, icon: '🕸️', name: 'Binding Web', unlockLevel: 1 },
    { slot: 3, icon: '🩸', name: 'Hemorrhage Venom', unlockLevel: 20 },
    { slot: 4, icon: '☠️', name: 'Broodfall', unlockLevel: 30 },
  ] },
  blood_beast: { name: 'Blood Beast', skills: [
    { slot: 1, icon: '🐾', name: 'Rending Claws', unlockLevel: 1 },
    { slot: 2, icon: '🩸', name: 'Blood Howl', unlockLevel: 1 },
    { slot: 3, icon: '🛡️', name: 'Crimson Carapace', unlockLevel: 20 },
    { slot: 4, icon: '💥', name: 'Abyssal Maul', unlockLevel: 30 },
  ] },
  mire_hydra: { name: 'Mire Hydra', skills: [
    { slot: 1, icon: '🐍', name: 'Threefold Bite', unlockLevel: 1 },
    { slot: 2, icon: '☣️', name: 'Toxic Spit', unlockLevel: 1 },
    { slot: 3, icon: '🌫️', name: 'Mire Coil', unlockLevel: 20 },
    { slot: 4, icon: '🌊', name: 'Hydra Surge', unlockLevel: 30 },
  ] },
  bone_scorpion: { name: 'Bone Scorpion', skills: [
    { slot: 1, icon: '🦂', name: 'Razor Pincer', unlockLevel: 1 },
    { slot: 2, icon: '☠️', name: 'Bone Venom', unlockLevel: 1 },
    { slot: 3, icon: '🦴', name: 'Ossified Shell', unlockLevel: 20 },
    { slot: 4, icon: '⚔️', name: 'Execution Sting', unlockLevel: 30 },
  ] },
  void_jelly: { name: 'Void Jelly', skills: [
    { slot: 1, icon: '🌀', name: 'Abyssal Pulse', unlockLevel: 1 },
    { slot: 2, icon: '🔮', name: 'Void Tendrils', unlockLevel: 1 },
    { slot: 3, icon: '✨', name: 'Shatterfield', unlockLevel: 20 },
    { slot: 4, icon: '🌌', name: 'Event Horizon', unlockLevel: 30 },
  ] },
  cavern_maw: { name: 'Cavern Maw', skills: [
    { slot: 1, icon: '🦷', name: 'Maw Crush', unlockLevel: 1 },
    { slot: 2, icon: '🪨', name: 'Burrow Shock', unlockLevel: 1 },
    { slot: 3, icon: '🌋', name: 'Deep Tremor', unlockLevel: 20 },
    { slot: 4, icon: '💥', name: 'Cavern Collapse', unlockLevel: 30 },
  ] },
};

<<<<<<< HEAD
const PVE_MONSTER_STANCES = Object.keys(MONSTER_DEFS);

/** Нежить для режима «Карта». */
const UNDEAD_MONSTER_IDS = [
  'skeleton', 'zombie', 'wraith', 'ghost', 'bone_scorpion', 'blood_beast',
];

=======
const PVE_MONSTER_STANCES = [
  'infernal_rift_demon', 'shadow_wolf', 'bloodwing_spider', 'blood_beast',
  'mire_hydra', 'bone_scorpion', 'void_jelly', 'cavern_maw',
];
>>>>>>> a7ca32dcc95cf5cc3c12abf7725355e3c8028b06
const MONSTER_PNG_ART = new Set([
  'infernal_rift_demon', 'shadow_wolf', 'bloodwing_spider', 'blood_beast',
  'mire_hydra', 'bone_scorpion', 'void_jelly', 'cavern_maw',
]);

const MONSTER_BASE_STATS = {
  infernal_rift_demon: { str: 34, int: 20, sta: 34, agi: 12, acc: 14, element: 'fire', role: 'attacker', rarity: 'epic' },
  shadow_wolf: { str: 28, int: 10, sta: 22, agi: 32, acc: 24, element: 'dark', role: 'assassin', rarity: 'rare' },
  bloodwing_spider: { str: 24, int: 18, sta: 24, agi: 28, acc: 26, element: 'poison', role: 'assassin', rarity: 'rare' },
  blood_beast: { str: 36, int: 8, sta: 38, agi: 16, acc: 16, element: 'blood', role: 'tank', rarity: 'epic' },
  mire_hydra: { str: 30, int: 24, sta: 40, agi: 10, acc: 18, element: 'poison', role: 'tank', rarity: 'legendary' },
  bone_scorpion: { str: 30, int: 12, sta: 30, agi: 20, acc: 22, element: 'dark', role: 'attacker', rarity: 'rare' },
  void_jelly: { str: 14, int: 38, sta: 26, agi: 18, acc: 30, element: 'arcane', role: 'mage', rarity: 'epic' },
  cavern_maw: { str: 40, int: 8, sta: 44, agi: 8, acc: 15, element: 'earth', role: 'tank', rarity: 'legendary' },
};

/** Per-monster combat modifiers applied when scaling PvE enemies. */
const MONSTER_TYPE_MODS = {
  goblin: { damageMult: 0.9, hpMult: 0.92 },
  wolf: { damageMult: 1.08, hpMult: 0.95, agiMult: 1.1 },
  skeleton: { damageMult: 1.0, hpMult: 1.0, defPct: 0.04 },
  slime: { hpMult: 1.15, damageMult: 0.88 },
  spider: { damageMult: 1.05, critBonus: 0.03 },
  orc: { damageMult: 1.12, hpMult: 1.05 },
  bat: { damageMult: 0.95, agiMult: 1.15 },
  zombie: { hpMult: 1.12, damageMult: 0.92 },
  wraith: { damageMult: 1.1, defPct: 0.02 },
  troll: { hpMult: 1.2, damageMult: 0.9 },
  ghost: { damageMult: 1.06, agiMult: 1.08 },
  harpy: { damageMult: 1.07, agiMult: 1.12 },
  minotaur: { damageMult: 1.14, hpMult: 1.08 },
  gargoyle: { hpMult: 1.18, defPct: 0.06 },
  swamp_hag: { damageMult: 1.05, healMult: 1.1 },
  frostfang: { damageMult: 1.1, defPct: 0.03 },
};

function getMonsterTypeMods(monsterId) {
  return MONSTER_TYPE_MODS[monsterId] || { damageMult: 1, hpMult: 1 };
}

function pveMonsterIdFromPool(pool, index, difficulty = 0) {
  if (!pool?.length) return PVE_MONSTER_STANCES[0];
  return pool[(index + difficulty) % pool.length];
}

function pveMonsterId(index, difficulty = 0) {
  return pveMonsterIdFromPool(PVE_MONSTER_STANCES, index, difficulty);
}

function pveUndeadMonsterId(index, difficulty = 0) {
  return pveMonsterIdFromPool(UNDEAD_MONSTER_IDS, index, difficulty);
}

/** Режим врагов: monsters (подземелье), undead (карта), heroes (башня / волны). */
function resolvePveEnemyArt(ctx = {}) {
  if (ctx.enemyArt) return ctx.enemyArt;
  if (ctx.type === 'map') return 'undead';
  if (ctx.type === 'tower') return 'heroes';
  if (ctx.type === 'pve') return 'monsters';
  return 'heroes';
}

function pickMonsterIdForArt(enemyArt, index, difficulty) {
  if (enemyArt === 'undead') return pveUndeadMonsterId(index, difficulty);
  if (enemyArt === 'monsters') return pveMonsterId(index, difficulty);
  return null;
}

function pveMonsterDisplayName(id) {
  return MONSTER_DEFS[id]?.name || id;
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

function pveMonsterStanceImage(index, difficulty = 0) {
  const id = pveMonsterId(index, difficulty);
  const ext = MONSTER_PNG_ART.has(id) ? 'png' : 'webp';
  const folder = MONSTER_PNG_ART.has(id) ? 'battle-stance' : 'stance';
  return `/images/monsters/${folder}/${id}.${ext}?v=${MONSTER_ART_VER}`;
}

<<<<<<< HEAD
function pveMonsterBattleImageById(id) {
=======
function pveMonsterBattleImage(index, difficulty = 0) {
  const id = pveMonsterId(index, difficulty);
  return monsterBattleImageForId(id);
}

function monsterBattleImageForId(id) {
>>>>>>> a7ca32dcc95cf5cc3c12abf7725355e3c8028b06
  const ext = MONSTER_PNG_ART.has(id) ? 'png' : 'webp';
  return `/images/monsters/battle-stance/${id}.${ext}?v=${MONSTER_ART_VER}`;
}

function pveMonsterBattleImage(index, difficulty = 0, pool = PVE_MONSTER_STANCES) {
  const id = pveMonsterIdFromPool(pool, index, difficulty);
  return pveMonsterBattleImageById(id);
}

function bossStanceImage(templateId) {
  return `/images/monsters/battle-stance/${templateId}.webp?v=${MONSTER_ART_VER}`;
}

module.exports = {
  PVE_MONSTER_STANCES,
  UNDEAD_MONSTER_IDS,
  MONSTER_TYPE_MODS,
  MONSTER_BASE_STATS,
  getMonsterTypeMods,
  resolvePveEnemyArt,
  pickMonsterIdForArt,
  pveMonsterIdFromPool,
  pveMonsterId,
  pveUndeadMonsterId,
  pveMonsterDisplayName,
  pveMonsterSkills,
  pveMonsterStanceImage,
  pveMonsterBattleImage,
<<<<<<< HEAD
  pveMonsterBattleImageById,
=======
  monsterBattleImageForId,
>>>>>>> a7ca32dcc95cf5cc3c12abf7725355e3c8028b06
  bossStanceImage,
};
