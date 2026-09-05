/**
 * Per-hero combat tuning — small multipliers to correct outliers without rewriting stats.
 * Values stay close to 1.0 so roster power curve remains intact.
 */

const DEFAULT_MODS = Object.freeze({
  damageMult: 1,
  hpMult: 1,
  healMult: 1,
});

/** @type {Record<string, Partial<typeof DEFAULT_MODS>>} */
const HERO_BALANCE_MODS = {
  // Замер 05.09 (×0.3, 1v1 L40): briarback 21.5% — вершина редких (медиана
  // 11.1%); носитель thorns, пассивка всё ещё даёт ему ~+10 п.п. к когорте
  // (задокументировано, решение по thorns — за владельцем).
  // (silverwind перенесён вниз, к блоку lightning-дна.)
  ba_briarback: { damageMult: 1.06 },

  // Legendary underperformers — mostly buff-only kits with no damage in config.
  grave_king_malachar: { damageMult: 1.15 },
  ba_warlord: { damageMult: 1.18 },
  frostmourne_empress: { damageMult: 1.14 },
  infernal_war_god: { damageMult: 1.06 },

  // Legendary overperformers in solo — heavy self-sustain.
  ba_grimhorn: { healMult: 0.82, hpMult: 0.96 },
  // Замер 05.09 (×0.3, 1v1 L40 против поля, 40 боёв/пара): timewarden 40.1%
  // при медиане эпиков 32.5% — держится выше когорты, моды оставлены.
  // Правим множителем отсюда, а не процентами в каталоге: healMult в формулу
  // мощи не входит, поэтому число у владельцев этих героев не упадёт.
  ba_timewarden: { damageMult: 1.16, healMult: 0.45 },  // моды двух объединённых героев в одной записи
  ba_soulbinder: { healMult: 0.45 },

  // Замер 05.09 (×0.3): magma 87.3% — вершина легендарок, но уже НИЖЕ ядра
  // мификов (tempestgod 97.7 / chaos 94.0 / dragonlord 93.4 / gaia 86.9);
  // перекос эпохи ×8 (98% против поля, сильнее 4 из 5 мификов) ушёл с
  // перекалибровкой боя. Точечные пробы: damageMult не двигает (танк бьёт
  // мало в любом случае), hpMult 0.85 → 84.0%. Лёгкий срез, чтобы вершина
  // легендарок была плотной (ocean 92.4 / stormherald 87.8 / tempest 87.6),
  // без отрыва танка от кластера.
  ba_magma: { hpMult: 0.85 },

  // Common / uncommon healers — dampen solo sustain.
  // Замер 05.09 (×0.3, 1v1 L40): обоснование эпохи ×8 («неубиваема в
  // таймаут-мете», 98–100% побед) умерло вместе с таймаут-метой — в бое на
  // уничтожение чистое лечение в соло слабое: при 0.42 она на дне редких
  // (3.1%). Ослабляем срез: 0.6 → 4.0%, всё ещё ниже медианы редких (11.1%),
  // но без провала в ноль.
  ba_dawnacolyte: { healMult: 0.6 },
  // Замер 05.09: lunara 31.2% при медиане эпиков 32.5% — в когорте, моды
  // оставлены (эпоха «70% побед при ×0.15» относилась к таймаут-мете ×8).
  ba_lunara: { healMult: 0.40, damageMult: 0.8 },
  ba_dawnguard: { healMult: 0.93 },

  // Замер 05.09 (×0.3, 1v1 L40 против поля): duskthorn 0.0% (L10: 0.5%) —
  // строго слабее второго коммона (cinderhorn 5.8%): база ниже по всем
  // профильным статам (int 9/sta 17/agi 8/acc 8 против str 10/sta 19/agi 9/
  // acc 9 у cinderhorn), проценты навыков тоже ниже (130/100/130 против
  // 150/120/150). Моды это НЕ лечат: damageMult 1.7 → 0.2%, 2.2 → 1.8%
  // (урон упирается в крошечную базу, множитель крошечного — крошечный).
  // Лечится базой через генератор (scripts/build-new-heroes-config.mjs,
  // BASE_OVERRIDE.duskthorn до паритета с cinderhorn: int ~11, sta ~18,
  // agi/acc ~9) — отдельным решением владельца, т.к. трогает shared-конфиг.
  // Мод 1.25 оставлен: снимать — только хуже.
  ba_duskthorn: { damageMult: 1.25 },
  // Замер 05.09: inferno 58.4% — вершина эпиков, но ниже медианы легендарок
  // (73.6%), инверсии редкости нет. Мод оставлен.
  ba_inferno: { damageMult: 1.15 },
  ba_sovereign: { damageMult: 1.0 },  // срез снят: под добиванием он не выброс
  // Замер 05.09: plague 76.2% / lich 70.5% — середина легендарок (медиана
  // 73.6%), моды эпохи 1.9.61 подтверждены свежей матрицей.
  ba_plague: { damageMult: 1.5 },
  ba_lich: { damageMult: 1.4 },
  // Замер 05.09: starweaver 27.0% при 1.35 — ниже медианы эпиков (32.5%);
  // проба 1.5 → 28.4%. Дно lightning-стихии подтягиваем (см. stormstone/
  // silverwind ниже).
  ba_starweaver: { damageMult: 1.5, healMult: 0.88 },
  // Замер 05.09: frostleopard 12.0% — середина редких (медиана 11.1%),
  // сила по-прежнему в контроль-ките, damageMult её не двигает.
  ba_frostleopard: { damageMult: 1.0 },
  // Грозовой Клык — знаковый герой владельца («сильнее сверстников ~на 10%»).
  // Замер 05.09 (×0.3, 1v1 L40): при 1.25 — 32.8%, ровно медиана эпиков
  // (32.5%); при 1.0 — 29.0%. Проба 1.4 → 35.6% = медиана +9.6% — коридор
  // «+10% к сверстникам» выполнен, потолок эпиков (inferno 58.4%) не задет.
  ba_shadowpaw: { damageMult: 1.4 },
  // Замер 05.09: brassram 11.1% (медиана редких 11.1%), cinderhorn 5.8%
  // (лучший из двух коммонов) — моды подтверждены.
  ba_brassram: { damageMult: 1.4 },
  ba_cinderhorn: { damageMult: 1.4 },

  // Дно lightning-стихии (замер 05.09, средние по стихиям: fire 53.0 /
  // lightning 49.8 / ice 47.2 — провал стихии сосредоточен в этих двух).
  // stormstone 8.3% → проба 1.35 = 12.7% (выше медианы редких 11.1%).
  ba_stormstone: { damageMult: 1.35 },
  // silverwind — единственный archer ростера: 7.2% при 1.12, пробы
  // 1.5 → 10.3%, 1.65 → 11.7%. Берём 1.6 (~11%, медиана редких) — роль
  // archer больше не «мёртвая», но и без выхода над когортой.
  ba_silverwind: { damageMult: 1.6 },
};

function getHeroBalanceMods(templateId) {
  const patch = HERO_BALANCE_MODS[templateId] || {};
  return {
    damageMult: patch.damageMult ?? DEFAULT_MODS.damageMult,
    hpMult: patch.hpMult ?? DEFAULT_MODS.hpMult,
    healMult: patch.healMult ?? DEFAULT_MODS.healMult,
  };
}

module.exports = {
  DEFAULT_MODS,
  HERO_BALANCE_MODS,
  getHeroBalanceMods,
};
