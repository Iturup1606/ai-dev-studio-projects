/**
 * PvE monster stance art — visual only; combat stats still use hero templates.
 */

/** Bump when monster PNGs are regenerated (cache bust). */
const MONSTER_ART_VER = '2';

const PVE_MONSTER_STANCES = [
  'goblin',
  'wolf',
  'skeleton',
  'slime',
  'spider',
  'orc',
  'bat',
  'zombie',
  'wraith',
  'troll',
  'imp',
  'bear',
  'bandit',
  'lizardman',
  'mushroom',
  'ghost',
];

const PVE_MONSTER_DISPLAY_NAMES = {
  goblin: 'Гоблин',
  wolf: 'Волк',
  skeleton: 'Скелет',
  slime: 'Слизень',
  spider: 'Паук',
  orc: 'Орк',
  bat: 'Летучая мышь',
  zombie: 'Зомби',
  wraith: 'Дух',
  troll: 'Тролль',
  imp: 'Бес',
  bear: 'Медведь',
  bandit: 'Разбойник',
  lizardman: 'Ящеролюд',
  mushroom: 'Гриб-монстр',
  ghost: 'Привидение',
};

function pveMonsterId(index, difficulty = 0) {
  return PVE_MONSTER_STANCES[(index + difficulty) % PVE_MONSTER_STANCES.length];
}

function pveMonsterDisplayName(id) {
  return PVE_MONSTER_DISPLAY_NAMES[id] || id;
}

function pveMonsterStanceImage(index, difficulty = 0) {
  const id = pveMonsterId(index, difficulty);
  return `/images/monsters/stance/${id}.png?v=${MONSTER_ART_VER}`;
}

function bossStanceImage(templateId) {
  return `/images/monsters/battle-stance/${templateId}.png?v=${MONSTER_ART_VER}`;
}

module.exports = {
  PVE_MONSTER_STANCES,
  pveMonsterId,
  pveMonsterDisplayName,
  pveMonsterStanceImage,
  bossStanceImage,
};
