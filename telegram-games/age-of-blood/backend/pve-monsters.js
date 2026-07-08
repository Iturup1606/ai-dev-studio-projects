/**
 * PvE monster configuration: art, names and combat skill kits.
 * Stats are still scaled from enemy templates, but monsters get their own skill names.
 */

/** Bump when monster PNGs are regenerated (cache bust). */
const MONSTER_ART_VER = '4';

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
};

const PVE_MONSTER_STANCES = Object.keys(MONSTER_DEFS);

function pveMonsterId(index, difficulty = 0) {
  return PVE_MONSTER_STANCES[(index + difficulty) % PVE_MONSTER_STANCES.length];
}

function pveMonsterDisplayName(id) {
  return MONSTER_DEFS[id]?.name || id;
}

function pveMonsterSkills(id) {
  const skills = MONSTER_DEFS[id]?.skills || DEFAULT_MONSTER_SKILLS;
  return skills.map((s) => ({ ...s }));
}

function pveMonsterStanceImage(index, difficulty = 0) {
  const id = pveMonsterId(index, difficulty);
  return `/images/monsters/stance/${id}.png?v=${MONSTER_ART_VER}`;
}

function bossStanceImage(templateId) {
  return `/images/monsters/battle-stance/${templateId}.webp?v=${MONSTER_ART_VER}`;
}

module.exports = {
  PVE_MONSTER_STANCES,
  pveMonsterId,
  pveMonsterDisplayName,
  pveMonsterSkills,
  pveMonsterStanceImage,
  bossStanceImage,
};
