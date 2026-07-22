/** Single source of truth for map worlds / biomes (hub cards, battle map, rating). */
export const WORLDS = [
  {
    id: 'forest',
    name: 'Зачарованный Лес',
    subtitle: 'Этажи 1–10',
    bg: '/images/battle-bg/forest.webp',
    icon: '🌲',
    color: '#3a8c4a',
    glow: 'rgba(45,150,60,0.7)',
    bossName: 'Лесной Страж',
    bossIcon: '🐉',
    stageNames: [
      'Лесная тропа', 'Дубовая роща', 'Грибная топь', 'Логово волков', 'Руины храма',
      'Туманный перевал', 'Гнездо гарпий', 'Логово троллей', 'Чёрный бурелом', '👹 Лесной Страж',
    ],
  },
  {
    id: 'desert',
    name: 'Пески Эрадона',
    subtitle: 'Этажи 11–20',
    bg: '/images/battle-bg/desert.webp',
    icon: '🏜️',
    color: '#c4872a',
    glow: 'rgba(196,135,42,0.7)',
    bossName: 'Владыка Песков',
    bossIcon: '🦂',
    stageNames: [
      'Пустынный тракт', 'Дюны скорпионов', 'Оазис теней', 'Пирамиды смерти', 'Гробница фараона',
      'Песчаный шторм', 'Лагерь мародёров', 'Арена Пустоши', 'Башня проклятых', '🦂 Владыка Песков',
    ],
  },
  {
    id: 'winter',
    name: 'Ледяная Пещера',
    subtitle: 'Этажи 21–30',
    bg: '/images/battle-bg/winter.webp',
    icon: '❄️',
    color: '#4ab0d4',
    glow: 'rgba(74,176,212,0.7)',
    bossName: 'Ледяной Тиран',
    bossIcon: '🧊',
    stageNames: [
      'Снежный перевал', 'Ледяные пещеры', 'Логово снежных волков', 'Замёрзшее озеро', 'Цитадель холода',
      'Ледяная тюрьма', 'Дворец бурь', 'Гора Вечной Ночи', 'Трон Льда', '🧊 Ледяной Тиран',
    ],
  },
];

/** Hub home backdrop per active world (matches battle-bg plates). */
export const HOME_BACKGROUNDS = {
  forest: { src: '/images/battle-bg/forest.webp', icon: '🌲', label: 'Лес' },
  desert: { src: '/images/battle-bg/desert.webp', icon: '🏜️', label: 'Пустыня' },
  winter: { src: '/images/battle-bg/winter.webp', icon: '❄️', label: 'Зима' },
};
