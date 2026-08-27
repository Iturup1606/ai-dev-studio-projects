/**
 * PvE monster configuration: art, names and combat skill kits.
 * Stats are still scaled from enemy templates, but monsters get their own skill names.
 */

const { counterRoleFor } = require('./combat-engine');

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
  // Мировые боссы на 10-м этаже каждой карты (1.9.39, решение владельца).
  // Те же личности и та же графика, что у события «Мировой босс» — карта
  // получает узнаваемого противника вместо безымянного капитана.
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
  // Мировые боссы Карты. Числа заданы В МАСШТАБЕ КАРТЫ (сравнимо с прежним
  // капитаном 16/9/17/11/12), а не в масштабе подземелья: сложность 10-го этажа
  // задаётся ступенью карты и bossMult, а не тем, чей арт стоит в центре.
  gravemaw_colossus_prime: { str: 17, int: 7, sta: 24, agi: 8, acc: 11, element: 'earth', role: 'tank', rarity: 'legendary' },
  varkhan_world_devourer: { str: 20, int: 11, sta: 21, agi: 10, acc: 13, element: 'dark', role: 'tank', rarity: 'legendary' },
  tharos_abyssal_leviathan: { str: 19, int: 12, sta: 19, agi: 16, acc: 14, element: 'ice', role: 'cavalry', rarity: 'legendary' },
  morvella_blood_eclipse: { str: 10, int: 22, sta: 17, agi: 13, acc: 16, element: 'blood', role: 'mage', rarity: 'legendary' },
};

/** Обычные мобы Карты (босс-капитан подставляется отдельно на 10-м этаже). */
const MAP_UNDEAD_STANCES = [
  'skeleton-vanguard', 'graveyard-archer', 'crypt-reaper', 'bone-berserker',
  'ossuary-spearman', 'fallen-templar', 'bone-hexer', 'crypt-duelist', 'tomb-guardian',
];
/** @deprecated Босс Карты до 1.9.39 — капитан проклятых. Остался для старых тестов. */
const MAP_UNDEAD_BOSS = 'undead-pirate-captain';

/**
 * Тема каждой из трёх карт (1.9.39, решение владельца: «первая карта это
 * скелеты, вторая и третья — монстры с подземелья, а боссы из мировых боссов»).
 *
 * Карты стали независимыми маршрутами 1–10, и раньше все три выглядели
 * одинаково — нежить от первого этажа до тридцатого. Теперь у каждой свой
 * бестиарий и свой мировой босс в центре 10-го этажа.
 */
const MAP_WORLD_THEMES = [
  { art: 'undead', boss: 'gravemaw_colossus_prime' },
  { art: 'monsters', boss: 'varkhan_world_devourer' },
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
  // Мировые боссы Карты — характер, а не лишняя сила: множители скромные,
  // основную ступень 10-го этажа даёт bossMult.
  gravemaw_colossus_prime: { hpMult: 1.18, defPct: 0.06, damageMult: 1.05 },
  varkhan_world_devourer: { hpMult: 1.12, damageMult: 1.12 },
  tharos_abyssal_leviathan: { damageMult: 1.1, agiMult: 1.12 },
  morvella_blood_eclipse: { damageMult: 1.14, defPct: 0.02 },
};

/**
 * Слабость монстра: какой класс героев бьёт его особенно больно (1.9.1).
 *
 * По умолчанию берётся кольцо контр (counterRoleFor), но у части монстров
 * слабость задана вручную — иначе она однозначно выводилась бы из роли и все
 * танки были бы слабы к одному и тому же. Игроку слабость показывается до боя,
 * и урон «своего» класса выше на 35% (MONSTER_WEAKNESS_BONUS в combat-engine).
 */
const MONSTER_WEAKNESS = {
  // Подземелье / башня
  infernal_rift_demon: 'mage',      // демон брони — рвётся магией
  shadow_wolf: 'archer',            // быстрый, но хрупкий — снимается стрелами
  bloodwing_spider: 'cavalry',      // рой давится натиском конницы
  blood_beast: 'assassin',          // туша с медленной защитой — уязвима к точечным ударам
  mire_hydra: 'mage',
  bone_scorpion: 'tank',            // ломает строй, но вязнет об танка
  void_jelly: 'archer',
  cavern_maw: 'cavalry',
  // Нежить Карты
  'undead-foot-soldier': 'cavalry',
  'skeleton-archer': 'assassin',
  'skeleton-shield-warrior': 'mage',
  'skeleton-vanguard': 'archer',
  'bone-berserker': 'tank',
  'bone-hexer': 'assassin',
  'crypt-reaper': 'mage',
  'crypt-duelist': 'archer',
  'graveyard-archer': 'cavalry',
  'tomb-guardian': 'mage',
  wraith: 'tank',
  'undead-pirate-captain': 'assassin',
  // Боссы башни и подземелья — по одному классу на каждого, чтобы состав
  // приходилось перекраивать от босса к боссу, а не собирать один «универсальный».
  boss_gravemaw_colossus: 'mage',
  boss_bloodroot_matriarch: 'archer',
  boss_abyssal_chain_tyrant: 'assassin',
  boss_frosthorn_behemoth: 'cavalry',
  boss_stormscale_devourer: 'tank',
  // Мировые боссы Карты — слабости те же, что в событии «Мировой босс»
  // (world-boss.js): игрок, разобравшийся с боссом на карте, знает, чем бить
  // его же в событии.
  varkhan_world_devourer: 'mage',
  morvella_blood_eclipse: 'assassin',
  tharos_abyssal_leviathan: 'archer',
  gravemaw_colossus_prime: 'cavalry',
};

function monsterWeakness(monsterId, role) {
  return MONSTER_WEAKNESS[monsterId] || counterRoleFor(role) || 'assassin';
}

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
  // Карта: у каждого мира свой бестиарий (см. MAP_WORLD_THEMES).
  if (ctx.type === 'map') return mapWorldArt(ctx.worldIdx);
  if (ctx.type === 'tower') return 'heroes';
  if (ctx.type === 'pve') return 'monsters';
  return 'heroes';
}

/**
 * Нормализация Карты под смену бестиария (1.9.39).
 *
 * Пул подземелья задан в СВОЁМ масштабе: средний стат монстра подземелья
 * примерно вдвое выше, чем у нежити Карты (пулы тюнились порознь). Если просто
 * поставить монстров подземелья на вторую и третью карты, этажи мгновенно
 * станут вдвое тяжелее — при том, что сложность Карты задаётся ступенью
 * (worldIdx × 10 + stageIdx) и mapMult, а не тем, чей арт стоит на поле.
 *
 * Поэтому на Карте базы приводятся к масштабу её опорного пула — нежити.
 * Форма монстра (танк остаётся танком) сохраняется, меняется только величина.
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

/** Множитель приведения монстра к масштабу Карты (1 — если он уже в нём). */
function mapArtScale(monsterId) {
  if (UNDEAD_MONSTER_IDS.includes(monsterId)) return 1;
  if (PVE_MONSTER_STANCES.includes(monsterId)) {
    const mean = poolStatMean(PVE_MONSTER_STANCES);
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
const { cfg } = require('./remote-config');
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
 * Пологая кривая сложности подземелья (1.5.8). Только type 'pve' с floor ≥ 1 —
 * Башня, Карта, волны, PvP используют свою прежнюю формулу и НЕ затронуты.
 *
 * Игрок: «данж слишком сильный — первые 10 этажей должны быть совсем лёгкими,
 * дальше плавный подъём коэффициента, а средняя сложность — только к 60–80».
 *
 * Пул монстров подземелья — mid-game по базам (str 24–40 против 7–13 у стартового
 * отряда). Вместо ступенчатого демпфера F1–20 + стены F21+ теперь одна гладкая
 * «эффективная сложность» dd, растущая медленно:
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
const DUNGEON_TAIL_SLOPE = 0.045; // после F500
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

// 1.9.1: герои подняты ×3 (scaleHeroStats в server.js). Монстры идут тем же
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

  // Подземелье (type 'pve' с floor): пологая кривая dungeonScaling — F1–10
  // тривиальны, плавный подъём, «средне» к F60–80 (см. коммент выше).
  const dungeon = isDungeonFloor(ctx);
  // Высокоэтажный демпфер роста Башни (1.5.7): кривая была слишком крутой — даже
  // максовый отряд упирался в стену на ~80 этаже. С 21 этажа рост уровня/силы/
  // урона замедляется. Подземелье теперь идёт своей кривой; Карта и волны — нет.
  const softHighFloor = ctx.type === 'tower' && difficulty > 20;
  let level;
  let baseGrowth;
  let dmgMult;
  let dungeonPower = 1;
  if (dungeon) {
    const s = dungeonScaling(ctx.floor);
    level = s.level;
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
  // множитель ×1.7 делает нежить ощутимо сильнее.
  const mapMult = ctx.type === 'map' ? 1.7 : 1;
  const powerMult = baseGrowth * mapMult * dungeonPower;
  const bossMult = ctx.isBoss ? 1.4 : 1;
  const waveMult = ctx.waveScale || 1;

  return monsterIds.map((monsterId, i) => {
    const lvl = level + i;
    const statMult = (1 + (lvl - 1) * 0.055) * powerMult * bossMult * waveMult;
    const base = MONSTER_BASE_STATS[monsterId];
    // Карта: приводим базу к масштабу её опорного пула, иначе монстры
    // подземелья на 2-й и 3-й картах оказались бы вдвое сильнее нежити 1-й.
    const artScale = ctx.type === 'map' ? mapArtScale(monsterId) : 1;
    const stats = {
      str: Math.round(base.str * artScale * statMult * dmgMult * MONSTER_STAT_SCALE),
      int: Math.round(base.int * artScale * statMult * dmgMult * MONSTER_STAT_SCALE),
      sta: Math.round(base.sta * artScale * statMult * MONSTER_STAT_SCALE),
      agi: Math.round(base.agi * artScale * statMult * MONSTER_STAT_SCALE),
      acc: Math.round(base.acc * artScale * statMult * MONSTER_STAT_SCALE),
    };
    const skillLvl = Math.min(40, Math.max(1, Math.floor(lvl / 2)));
    const monsterSkills = pveMonsterSkills(monsterId);
    const typeMods = getMonsterTypeMods(monsterId);
    // Тот же боевой множитель, что у героев (см. heroToBattler): сложность
    // PvE не должна ехать от того, что бои стали длиннее.
    const maxHp = Math.round((stats.sta * MONSTER_HP_PER_STA + 600 * MONSTER_STAT_SCALE)
      * waveMult * (typeMods?.hpMult || 1) * BATTLE_HP_MULT);
    return {
      templateId: monsterId,
      monsterId,
      unitType: 'monster',
      name: pveMonsterDisplayName(monsterId),
      nameKey: pveMonsterNameKey(monsterId),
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
      // Слабость видна игроку до боя (карточка этажа) и усиливает урон «своего» класса.
      weakTo: monsterWeakness(monsterId, base.role || inferRole(stats)),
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
  MONSTER_STAT_SCALE,
  MONSTER_HP_PER_STA,
  DUNGEON_DIFFICULTY_BUMP,
  DUNGEON_DIFFICULTY_BUMPS,
  MONSTER_WEAKNESS,
  monsterWeakness,
  PVE_MONSTER_STANCES,
  MAP_UNDEAD_STANCES,
  MAP_UNDEAD_BOSS,
  MAP_WORLD_THEMES,
  MAP_STAT_ANCHOR,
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
  DUNGEON_MONSTER_NERF,
  buildEnemyHeroTeam,
};
