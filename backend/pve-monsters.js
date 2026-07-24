/**
 * PvE monster configuration: art, names and combat skill kits.
 * Stats are still scaled from enemy templates, but monsters get their own skill names.
 */

/** Bump when monster PNGs are regenerated (cache bust). */
const MONSTER_ART_VER = '9';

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
    name: 'Wraith',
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
  'undead-pirate-captain': {
    name: 'Cursed Captain',
    skills: [
      { slot: 1, icon: '🗡️', name: 'Клинок Мертвеца', unlockLevel: 1 },
      { slot: 2, icon: '☠️', name: 'Проклятие Глубин', unlockLevel: 1 },
      { slot: 3, icon: '🌊', name: 'Зов Пучины', unlockLevel: 30 },
      { slot: 4, icon: '💀', name: 'Гнев Утопленника', unlockLevel: 40 },
    ],
  },
  'skeleton-archer': {
    name: 'Skeleton Archer',
    skills: [
      { slot: 1, icon: '🏹', name: 'Костяная Стрела', unlockLevel: 1 },
      { slot: 2, icon: '☠️', name: 'Отравленный Наконечник', unlockLevel: 1 },
      { slot: 3, icon: '💨', name: 'Град Стрел', unlockLevel: 30 },
      { slot: 4, icon: '🎯', name: 'Выстрел в Упор', unlockLevel: 40 },
    ],
  },
  'skeleton-shield-warrior': {
    name: 'Skeleton Guard',
    skills: [
      { slot: 1, icon: '🛡️', name: 'Удар Щитом', unlockLevel: 1 },
      { slot: 2, icon: '⚔️', name: 'Костяной Клинок', unlockLevel: 1 },
      { slot: 3, icon: '🧱', name: 'Несокрушимый Строй', unlockLevel: 30 },
      { slot: 4, icon: '💥', name: 'Сокрушающий Натиск', unlockLevel: 40 },
    ],
  },
  'undead-foot-soldier': {
    name: 'Undead Footman',
    skills: [
      { slot: 1, icon: '⚔️', name: 'Ржавый Клинок', unlockLevel: 1 },
      { slot: 2, icon: '🩸', name: 'Гнилая Хватка', unlockLevel: 1 },
      { slot: 3, icon: '🛡️', name: 'Строй Мертвецов', unlockLevel: 30 },
      { slot: 4, icon: '☠️', name: 'Последний Марш', unlockLevel: 40 },
    ],
  },
  'skeleton-vanguard': {
    name: 'Skeleton Vanguard',
    skills: [
      { slot: 1, icon: '⚔️', name: 'Костяной Выпад', unlockLevel: 1 },
      { slot: 2, icon: '🛡️', name: 'Щит Мертвецов', unlockLevel: 1 },
      { slot: 3, icon: '💀', name: 'Строй Склепа', unlockLevel: 30 },
      { slot: 4, icon: '☠️', name: 'Марш Авангарда', unlockLevel: 40 },
    ],
  },
  'graveyard-archer': {
    name: 'Graveyard Archer',
    skills: [
      { slot: 1, icon: '🏹', name: 'Стрела Могилы', unlockLevel: 1 },
      { slot: 2, icon: '☠️', name: 'Ядовитый Наконечник', unlockLevel: 1 },
      { slot: 3, icon: '💨', name: 'Град Стрел', unlockLevel: 30 },
      { slot: 4, icon: '🎯', name: 'Выстрел в Упор', unlockLevel: 40 },
    ],
  },
  'crypt-reaper': {
    name: 'Crypt Reaper',
    skills: [
      { slot: 1, icon: '🌾', name: 'Коса Смерти', unlockLevel: 1 },
      { slot: 2, icon: '💀', name: 'Жатва Костей', unlockLevel: 1 },
      { slot: 3, icon: '☠️', name: 'Проклятие Жнеца', unlockLevel: 30 },
      { slot: 4, icon: '⚰️', name: 'Последний Срез', unlockLevel: 40 },
    ],
  },
  'bone-berserker': {
    name: 'Bone Berserker',
    skills: [
      { slot: 1, icon: '🗡️', name: 'Двойной Разрез', unlockLevel: 1 },
      { slot: 2, icon: '💢', name: 'Ярость Костей', unlockLevel: 1 },
      { slot: 3, icon: '🩸', name: 'Кровавый Шторм', unlockLevel: 30 },
      { slot: 4, icon: '💥', name: 'Безумный Натиск', unlockLevel: 40 },
    ],
  },
  'ossuary-spearman': {
    name: 'Ossuary Spearman',
    skills: [
      { slot: 1, icon: '🔱', name: 'Костяное Копьё', unlockLevel: 1 },
      { slot: 2, icon: '🏴', name: 'Знамя Мёртвых', unlockLevel: 1 },
      { slot: 3, icon: '🛡️', name: 'Строй Копий', unlockLevel: 30 },
      { slot: 4, icon: '⚔️', name: 'Пронзающий Бросок', unlockLevel: 40 },
    ],
  },
  'fallen-templar': {
    name: 'Fallen Templar',
    skills: [
      { slot: 1, icon: '⚔️', name: 'Клинок Ордена', unlockLevel: 1 },
      { slot: 2, icon: '🔥', name: 'Пепел Креста', unlockLevel: 1 },
      { slot: 3, icon: '🛡️', name: 'Щит Павших', unlockLevel: 30 },
      { slot: 4, icon: '💥', name: 'Суд Храмовника', unlockLevel: 40 },
    ],
  },
  'bone-hexer': {
    name: 'Bone Hexer',
    skills: [
      { slot: 1, icon: '🔮', name: 'Проклятие Склепа', unlockLevel: 1 },
      { slot: 2, icon: '💚', name: 'Некро-Искра', unlockLevel: 1 },
      { slot: 3, icon: '☠️', name: 'Поглощение Душ', unlockLevel: 30 },
      { slot: 4, icon: '🌑', name: 'Гнев Оссуария', unlockLevel: 40 },
    ],
  },
  'crypt-duelist': {
    name: 'Crypt Duelist',
    skills: [
      { slot: 1, icon: '🗡️', name: 'Изогнутый Удар', unlockLevel: 1 },
      { slot: 2, icon: '💨', name: 'Шаг Тени', unlockLevel: 1 },
      { slot: 3, icon: '🩸', name: 'Кровавый Парад', unlockLevel: 30 },
      { slot: 4, icon: '⚔️', name: 'Финальный Выпад', unlockLevel: 40 },
    ],
  },
  'tomb-guardian': {
    name: 'Tomb Guardian',
    skills: [
      { slot: 1, icon: '🛡️', name: 'Удар Щитом', unlockLevel: 1 },
      { slot: 2, icon: '🔨', name: 'Костяная Булава', unlockLevel: 1 },
      { slot: 3, icon: '🧱', name: 'Несокрушимый Строй', unlockLevel: 30 },
      { slot: 4, icon: '💥', name: 'Гнев Стража', unlockLevel: 40 },
    ],
  },
};

// Only monsters with complete combat stats may enter the server-authoritative PvE pool.
const PVE_MONSTER_STANCES = [
  'infernal_rift_demon', 'shadow_wolf', 'bloodwing_spider', 'blood_beast',
  'mire_hydra', 'bone_scorpion', 'void_jelly', 'cavern_maw',
];

/** Нежить для режима «Карта». */
const UNDEAD_MONSTER_IDS = [
  'skeleton-vanguard', 'graveyard-archer', 'crypt-reaper', 'bone-berserker',
  'ossuary-spearman', 'fallen-templar', 'bone-hexer', 'crypt-duelist', 'tomb-guardian',
];

const MONSTER_BASE_STATS = {
  infernal_rift_demon: { str: 34, int: 20, sta: 34, agi: 12, acc: 14, element: 'fire', role: 'attacker', rarity: 'epic' },
  shadow_wolf: { str: 28, int: 10, sta: 22, agi: 32, acc: 24, element: 'dark', role: 'assassin', rarity: 'rare' },
  bloodwing_spider: { str: 24, int: 18, sta: 24, agi: 28, acc: 26, element: 'poison', role: 'assassin', rarity: 'rare' },
  blood_beast: { str: 36, int: 8, sta: 38, agi: 16, acc: 16, element: 'blood', role: 'tank', rarity: 'epic' },
  mire_hydra: { str: 30, int: 24, sta: 40, agi: 10, acc: 18, element: 'poison', role: 'tank', rarity: 'legendary' },
  bone_scorpion: { str: 30, int: 12, sta: 30, agi: 20, acc: 22, element: 'dark', role: 'attacker', rarity: 'rare' },
  void_jelly: { str: 14, int: 38, sta: 26, agi: 18, acc: 30, element: 'arcane', role: 'mage', rarity: 'epic' },
  cavern_maw: { str: 40, int: 8, sta: 44, agi: 8, acc: 15, element: 'earth', role: 'tank', rarity: 'legendary' },
  // Нежить для «Карты» — базы соразмерны стартовым героям (сложность растёт множителем этажа/мира).
  // Мобы ≈ герой игрока; капитан (босс 10-го этажа) заметно сильнее.
  'undead-foot-soldier': { str: 12, int: 5, sta: 12, agi: 9, acc: 10, element: 'dark', role: 'attacker', rarity: 'uncommon' },
  'skeleton-archer': { str: 11, int: 6, sta: 9, agi: 14, acc: 15, element: 'dark', role: 'archer', rarity: 'rare' },
  'skeleton-shield-warrior': { str: 10, int: 5, sta: 18, agi: 6, acc: 8, element: 'dark', role: 'tank', rarity: 'rare' },
  wraith: { str: 6, int: 16, sta: 11, agi: 9, acc: 13, element: 'dark', role: 'mage', rarity: 'epic' },
  'undead-pirate-captain': { str: 16, int: 9, sta: 17, agi: 11, acc: 12, element: 'dark', role: 'attacker', rarity: 'legendary' },
  'skeleton-vanguard': { str: 12, int: 5, sta: 13, agi: 9, acc: 10, element: 'dark', role: 'attacker', rarity: 'uncommon' },
  'graveyard-archer': { str: 11, int: 6, sta: 9, agi: 14, acc: 15, element: 'dark', role: 'archer', rarity: 'rare' },
  'crypt-reaper': { str: 14, int: 7, sta: 11, agi: 12, acc: 11, element: 'dark', role: 'assassin', rarity: 'rare' },
  'bone-berserker': { str: 16, int: 5, sta: 12, agi: 11, acc: 10, element: 'dark', role: 'attacker', rarity: 'rare' },
  'ossuary-spearman': { str: 13, int: 5, sta: 12, agi: 10, acc: 11, element: 'dark', role: 'attacker', rarity: 'uncommon' },
  'fallen-templar': { str: 15, int: 6, sta: 14, agi: 8, acc: 10, element: 'dark', role: 'attacker', rarity: 'epic' },
  'bone-hexer': { str: 6, int: 16, sta: 11, agi: 9, acc: 13, element: 'dark', role: 'mage', rarity: 'epic' },
  'crypt-duelist': { str: 13, int: 7, sta: 10, agi: 14, acc: 14, element: 'dark', role: 'assassin', rarity: 'rare' },
  'tomb-guardian': { str: 10, int: 5, sta: 18, agi: 6, acc: 8, element: 'dark', role: 'tank', rarity: 'rare' },
};

/** Обычные мобы Карты (босс-капитан подставляется отдельно на 10-м этаже). */
const MAP_UNDEAD_STANCES = [
  'skeleton-vanguard', 'graveyard-archer', 'crypt-reaper', 'bone-berserker',
  'ossuary-spearman', 'fallen-templar', 'bone-hexer', 'crypt-duelist', 'tomb-guardian',
];
/** Босс Карты — капитан проклятых, встаёт в центр на каждом 10-м этаже. */
const MAP_UNDEAD_BOSS = 'undead-pirate-captain';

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
  'undead-foot-soldier': { damageMult: 1.04, hpMult: 1.02 },
  'skeleton-archer': { damageMult: 1.06, critBonus: 0.04, agiMult: 1.05 },
  'skeleton-shield-warrior': { hpMult: 1.15, defPct: 0.06 },
  'undead-pirate-captain': { damageMult: 1.12, hpMult: 1.1 },
  'skeleton-vanguard': { damageMult: 1.04, hpMult: 1.02 },
  'graveyard-archer': { damageMult: 1.06, critBonus: 0.04, agiMult: 1.05 },
  'crypt-reaper': { damageMult: 1.1, agiMult: 1.06 },
  'bone-berserker': { damageMult: 1.12, hpMult: 0.98 },
  'ossuary-spearman': { damageMult: 1.05, defPct: 0.03 },
  'fallen-templar': { damageMult: 1.08, hpMult: 1.06, defPct: 0.04 },
  'bone-hexer': { damageMult: 1.1, defPct: 0.02 },
  'crypt-duelist': { damageMult: 1.07, critBonus: 0.03, agiMult: 1.08 },
  'tomb-guardian': { hpMult: 1.15, defPct: 0.06 },
};

function getMonsterTypeMods(monsterId) {
  return MONSTER_TYPE_MODS[monsterId] || { damageMult: 1, hpMult: 1 };
}

function pveMonsterIdFromPool(pool, index, difficulty = 0) {
  if (!pool?.length) return PVE_MONSTER_STANCES[0];
  return pool[(index + difficulty) % pool.length];
}

/** Пул монстров под режим: undead (Карта) → скелеты/нежить, иначе — общий пул подземелья/башни. */
function pveEnemyPool(enemyArt) {
  return enemyArt === 'undead' ? MAP_UNDEAD_STANCES : PVE_MONSTER_STANCES;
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

function pveMonsterBattleImageById(id) {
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
const { inferRole } = require('./combat-engine');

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
 * Низкоэтажный демпфер подземелья (1.5.0, расширен до 20 этажей в 1.5.7). Пул
 * монстров подземелья — mid-game по базам (str 24–40 против 7–13 у стартового
 * отряда), слабых мобов в пуле нет, а редкость при выборе не учитывалась — на
 * 1 этаже стояли эпик/легенда, непроходимые для новичка (0–22% винрейта).
 * Этажи 1–9 подобраны симуляцией (1000 боёв/этаж, стартовый отряд 1 уровня) под
 * целевую кривую F1 ~87% → F5 ~50% → F9 ~33%; значения немонотонны, т.к.
 * компенсируют фиксированный микс монстров этажа (два танка на F7 vs один на F6).
 * Этажи 10–20 (1.5.7): игрок жаловался, что ранние этажи уже слишком сильные —
 * демпфер продлён и плавно возвращается к 1.0 к F20, после чего с F21 работает
 * штатный коэффициент без демпфера.
 * Только type 'pve' с floor 1–20 — башня, карта, волны, PvP не затронуты.
 */
const DUNGEON_LOWFLOOR_STAT_MULT = {
  1: 0.72, 2: 0.74, 3: 0.82, 4: 0.75, 5: 0.71, 6: 0.71, 7: 0.65, 8: 0.60, 9: 0.58,
  10: 0.60, 11: 0.63, 12: 0.66, 13: 0.70, 14: 0.74, 15: 0.78, 16: 0.82, 17: 0.86, 18: 0.90, 19: 0.95, 20: 1.00,
};
/** Медленная кривая уровней на низких этажах: F1 → 1, F3 → 2, F6 → 3, F8 → 4. */
const DUNGEON_LOWFLOOR_LEVEL_K = 0.4;

/**
 * Нёрф статов врага в мид-гейме подземелья (этажи ≥10, только type 'pve').
 * Флоу «сила врага ×2 за 3 этажа» упирал игрока в стену задолго до паритета по
 * силе. ×0.75 нелинейно облегчает бой (падает и HP=sta·40, и урон → отряд
 * убивает быстрее), сдвигая полосу победы к ~1.3–1.5× силы игрока. Стартовый
 * коридор F1–9 и Башня/Карта/волны не затронуты. Данж бесконечный (потолка
 * этажей нет) — нёрф просто позволяет каждому дойти глубже по своей силе.
 */
const DUNGEON_MIDGAME_NERF = 0.60;

/**
 * Доп. ослабление стартового коридора (этажи 1–9): игрок жаловался, что вход в
 * подземелье слишком сильный. ×0.75 к демпферу делает F1–9 заметно проходимее
 * стартовым отрядом (винрейт-коридор поднимается, F9 ~23%→~76%), сохраняя
 * плавную кривую сложности. Этажи ≥10 не затронуты (у них свой мид-гейм-нёрф).
 */
const DUNGEON_LOWFLOOR_NERF = 0.75;

function isLowDungeonFloor(ctx = {}) {
  const floor = Number(ctx.floor);
  return ctx.type === 'pve' && Number.isFinite(floor) && floor >= 1 && floor < 21;
}

function dungeonLowFloorStatMult(floor) {
  const f = Number(floor);
  const base = DUNGEON_LOWFLOOR_STAT_MULT[f] ?? 1;
  return f >= 1 && f <= 9 ? base * DUNGEON_LOWFLOOR_NERF : base;
}

function dungeonLowFloorBaseLevel(floor) {
  const f = Number(floor);
  // Этажи 1–9 — прежняя пологая кривая (K=0.4), калибровка винрейта не меняется.
  if (f <= 9) return Math.max(1, Math.round(1 + (f - 1) * DUNGEON_LOWFLOOR_LEVEL_K));
  // Этажи 10–20 — уровни растут быстрее и сходятся к штатной кривой у F20 (≈12),
  // чтобы переход на F21 (штатная формула, ≈13) не был резкой стеной.
  return Math.round(4.2 + (f - 9) * 0.72);
}

function buildEnemyHeroTeam(user, ctx = {}) {
  const difficulty = ctx.difficulty ?? pveDifficulty(user, ctx);
  const count = enemyCountForDifficulty(difficulty, ctx);
  const used = new Set();
  const monsterIds = [];
  const pool = pveEnemyPool(ctx.enemyArt);

  // Форс-моб в центр (напр. босс-капитан Карты на 10-м этаже).
  if (ctx.forceMonsterId && MONSTER_BASE_STATS[ctx.forceMonsterId]) {
    monsterIds.push(ctx.forceMonsterId);
    used.add(ctx.forceMonsterId);
  }

  for (let i = monsterIds.length; i < count; i += 1) {
    const seed = difficulty * 17 + i * 31 + (Number(ctx.floor) || 0) * 7 + (Number(ctx.worldIdx) || 0) * 13;
    const candidates = pool.filter((id) => !used.has(id));
    if (!candidates.length) break;
      // если редкость выбрана, но все уже заняты — берём любую доступную из пула
    const id = candidates[Math.abs(seed) % candidates.length];
    monsterIds.push(id);
    used.add(id);
  }

  // Низкие этажи подземелья: уровни и статы приглушены, чтобы стартовый
  // отряд проходил вход в режим (см. DUNGEON_LOWFLOOR_STAT_MULT).
  const lowDungeon = isLowDungeonFloor(ctx);
  // Высокоэтажный демпфер роста (1.5.7): у Башни/Подземелья кривая была слишком
  // крутой — даже полностью прокачанный отряд упирался в стену на ~80 этаже
  // (уровень врага улетал за 70 при капе героев 50). С 21 этажа рост уровня/силы/
  // урона замедляется, кривая сходится к капу ~50 у ~F150, чтобы максовый игрок
  // доходил до ~150 в Подземелье и ~130–140 в Башне (там ×1.4 боссы каждые 10).
  // Стык на F20→F21 бесшовный. Этажи 1–20, Карта и волны не затронуты.
  const softHighFloor = (ctx.type === 'pve' || ctx.type === 'tower') && !lowDungeon && difficulty > 20;
  let level;
  if (lowDungeon) level = dungeonLowFloorBaseLevel(ctx.floor);
  else if (softHighFloor) level = Math.round(13 + (difficulty - 20) * 0.28);
  else level = Math.max(1, Math.floor(2 + difficulty * 0.55));
  const baseGrowth = softHighFloor
    ? 1.84 + (difficulty - 20) * 0.018
    : 1 + difficulty * 0.042;
  // Карта была слишком лёгкой (проходилась стартовыми героями без прокачки) —
  // множитель ×1.7 делает нежить ощутимо сильнее.
  const mapMult = ctx.type === 'map' ? 1.7 : 1;
  // Мид-гейм подземелья был слишком крутым: сила врага скакала ×2 за 3 этажа,
  // и отряд упирался в стену задолго до паритета по силе (игрок ~500 еле бил
  // «300»). Ослабляем статы врага на этажах ≥10 (стартовый коридор F1–9 не
  // трогаем — он откалиброван под новичка), чтобы игрок уверенно бил врагов
  // вплоть до ~1.3–1.5× своей силы + за счёт навыков (1.5.7).
  const midDungeonNerf = (ctx.type === 'pve' && Number(ctx.floor) >= 10) ? DUNGEON_MIDGAME_NERF : 1;
  const powerMult = baseGrowth * (lowDungeon ? dungeonLowFloorStatMult(ctx.floor) : 1) * mapMult * midDungeonNerf;
  const bossMult = ctx.isBoss ? 1.4 : 1;
  const waveMult = ctx.waveScale || 1;
  const dmgMult = softHighFloor ? 1.4 + (difficulty - 20) * 0.009 : 1 + difficulty * 0.02;

  return monsterIds.map((monsterId, i) => {
    const lvl = level + i;
    const statMult = (1 + (lvl - 1) * 0.055) * powerMult * bossMult * waveMult;
    const base = MONSTER_BASE_STATS[monsterId];
    const stats = {
      str: Math.round(base.str * statMult * dmgMult),
      int: Math.round(base.int * statMult * dmgMult),
      sta: Math.round(base.sta * statMult),
      agi: Math.round(base.agi * statMult),
      acc: Math.round(base.acc * statMult),
    };
    const skillLvl = Math.min(40, Math.max(1, Math.floor(lvl / 2)));
    const monsterSkills = pveMonsterSkills(monsterId);
    const typeMods = getMonsterTypeMods(monsterId);
    const maxHp = Math.round((stats.sta * 40 + 600) * waveMult * (typeMods?.hpMult || 1));
    return {
      templateId: monsterId,
      monsterId,
      unitType: 'monster',
      name: pveMonsterDisplayName(monsterId),
      element: base.element,
      rarity: base.rarity,
      level: lvl,
      stats: {
        ...stats,
        agi: Math.round(stats.agi * (typeMods?.agiMult || 1)),
      },
      maxHp,
      damageMult: (typeMods?.damageMult || 1),
      critChanceBonus: typeMods?.critBonus || 0,
      statBonuses: typeMods?.defPct ? { defensePct: typeMods.defPct } : {},
      role: base.role || inferRole(stats),
      isBoss: !!ctx.isBoss,
      image: pveMonsterBattleImageById(monsterId),
      skills: monsterSkills.map(s => ({
        ...s,
        level: s.unlockLevel <= skillLvl ? skillLvl : 0,
      })),
    };
  });
}

module.exports = {
  PVE_MONSTER_STANCES,
  MAP_UNDEAD_STANCES,
  MAP_UNDEAD_BOSS,
  UNDEAD_MONSTER_IDS,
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
  pveMonsterSkills,
  pveMonsterBattleImage,
  pveMonsterBattleImageById,
  bossStanceImage,
  pveDifficulty,
  enemyCountForDifficulty,
  DUNGEON_LOWFLOOR_STAT_MULT,
  isLowDungeonFloor,
  dungeonLowFloorStatMult,
  dungeonLowFloorBaseLevel,
  buildEnemyHeroTeam,
};
