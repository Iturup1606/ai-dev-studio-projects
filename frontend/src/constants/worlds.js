/** Single source of truth for map worlds / biomes (hub cards, battle map, rating). */

/**
 * 1.9.39 (решение владельца): «поменяй у всех 3 карт фоны и сделай как фоны у
 * осады боя в альянс; первая карта — скелеты, вторая и третья — монстры с
 * подземелья, а боссы из мировых боссов».
 *
 * Карты уже стали тремя независимыми маршрутами 1–10, но выглядели одинаково:
 * нежить от первого этажа до тридцатого на пасторальных фонах. Теперь у каждой
 * карты осадный фон, свой бестиарий и мировой босс на десятом этаже. Пары
 * «фон ↔ бестиарий ↔ босс» держатся серверными MAP_WORLD_THEMES и
 * battleBackgroundTheme — здесь только витрина.
 *
 * Уровень героя для входа (unlockHeroLevel) дублирует
 * MAP_WORLD_UNLOCK_HERO_LEVEL из token-events.js: экран обязан показывать тот
 * же замок, что проверяет сервер.
 */
export const WORLDS = [
  {
    id: 'forest',
    name: 'Костяные Поля',
    subtitle: 'Этапы 1–10',
    bg: '/images/battle-bg/siege-grove.webp',
    icon: '💀',
    color: '#5f8c4a',
    glow: 'rgba(95,140,74,0.7)',
    unlockHeroLevel: 1,
    bossName: 'Первородный Колосс Могильной Пасти',
    bossIcon: '🪨',
    stageNames: [
      'Разорённый лагерь', 'Костяной частокол', 'Могильная роща', 'Ров мертвецов', 'Руины часовни',
      'Туманный вал', 'Стрелковый курган', 'Склеп павших', 'Врата некрополя', '🪨 Колосс Могильной Пасти',
    ],
  },
  {
    id: 'desert',
    name: 'Пепелище Разлома',
    subtitle: 'Этапы 1–10',
    bg: '/images/battle-bg/siege-ash.webp',
    icon: '🔥',
    color: '#c4872a',
    glow: 'rgba(196,135,42,0.7)',
    unlockHeroLevel: 15,
    bossName: 'Вархан, Пожиратель Миров',
    bossIcon: '🌑',
    stageNames: [
      'Выжженный тракт', 'Пепельные дюны', 'Логово тварей', 'Кровавый источник', 'Стан осаждающих',
      'Пепельная буря', 'Гнездо разлома', 'Арена Пустоши', 'Башня проклятых', '🌑 Вархан, Пожиратель Миров',
    ],
  },
  {
    id: 'winter',
    name: 'Ледяная Осада',
    subtitle: 'Этапы 1–10',
    bg: '/images/battle-bg/siege-frost.webp',
    icon: '🧊',
    color: '#4ab0d4',
    glow: 'rgba(74,176,212,0.7)',
    unlockHeroLevel: 30,
    bossName: 'Тарос, Левиафан Бездны',
    bossIcon: '🌊',
    stageNames: [
      'Мёрзлый вал', 'Ледяные траншеи', 'Логово хладнокровных', 'Замёрзшее озеро', 'Цитадель холода',
      'Ледяная тюрьма', 'Дворец бурь', 'Гора Вечной Ночи', 'Трон Льда', '🌊 Тарос, Левиафан Бездны',
    ],
  },
];

/** Hub home backdrop per active world (matches battle-bg plates). */
export const HOME_BACKGROUNDS = {
  forest: { src: '/images/battle-bg/siege-grove.webp', icon: '💀', label: 'Костяные Поля' },
  desert: { src: '/images/battle-bg/siege-ash.webp', icon: '🔥', label: 'Пепелище' },
  winter: { src: '/images/battle-bg/siege-frost.webp', icon: '🧊', label: 'Ледяная Осада' },
};
