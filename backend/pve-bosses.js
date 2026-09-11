/**
 * Super-boss builders for tower / monster floors — shared with balance sim.
 */

const { bossStanceImage, MONSTER_STAT_SCALE, monsterWeakness } = require('./pve-monsters');
const HEROES_CFG = require('../shared/heroes-config.json');
const HERO_BY_ID = new Map((HEROES_CFG.heroes || []).map((h) => [h.heroId, h]));

/**
 * Рубежные боссы подземелья — МИФИКИ (решение владельца): старые boss_*-монстры
 * из боя убраны, на 10/20/30/40/50 (и дальше по кругу) в центре стоит мифический
 * герой — со своим артом battle-arena, стихией и китом навыков.
 *
 * Боссовая прокачка НЕ тронута: statMult/hpBudget/dmgMult считаются прежними
 * формулами, меняется только личность врага (base/скиллы берём у героя). Поэтому
 * кривая сложности этажей остаётся той же, что была откалибрована симами.
 */
const MYTHIC_BOSSES = ['ba_dragonlord', 'ba_tempestgod', 'ba_chaos', 'ba_phoenix', 'ba_gaia'];

const BASE_KEYS = ['str', 'int', 'sta', 'agi', 'acc'];
const baseSum = (b) => BASE_KEYS.reduce((s, k) => s + (Number(b && b[k]) || 0), 0);

function mythicBossDefForFloor(floor) {
  const tier = Math.max(1, Math.floor(Number(floor) / 10));   // 10→1, 20→2, …
  const id = MYTHIC_BOSSES[(tier - 1) % MYTHIC_BOSSES.length];
  const h = HERO_BY_ID.get(id);
  if (!h || !h.base) return null;

  // Бюджет статов оставляем боссовым. Сырая база мифика крупнее шаблонной, и без
  // приведения рубеж становился толще откалиброванного (F10: 28.4к HP вместо
  // коридора ~12–26к) — сложность уехала бы вверх на всех босс-этажах. Приводим
  // сумму базы мифика к сумме базы прежнего босса того же рубежа: меняется ЛИЧНОСТЬ
  // врага (арт, стихия, кит навыков), а не стена.
  const key = floor <= 50 ? floor : (((Math.floor(floor / 10) - 1) % 5) + 1) * 10;
  const ref = SUPER_MONSTER_TEMPLATES[key] || SUPER_MONSTER_TEMPLATES[10];
  const k = ref && ref.base ? baseSum(ref.base) / Math.max(1, baseSum(h.base)) : 1;
  const base = {};
  for (const bk of BASE_KEYS) base[bk] = Math.max(1, Math.round((Number(h.base[bk]) || 0) * k));
  // 2.1.x (статы по ролям): база героев переразложена по ролям, и у мифика-
  // атакера выносливость упала почти вдвое (ba_dragonlord sta 50 → 26) — рубеж
  // потерял половину запаса (F10 12.3к HP при коридоре 13.5–27к), а с ним и
  // боссы подземелья (они идут этим же путём с opts.scale). Долю sta берём у
  // прежнего босса рубежа, остальное делим в пропорциях самого мифика: личность
  // (маг — интеллект, воин — сила) остаётся, запас — боссовый. Сумма та же.
  if (ref && ref.base && BASE_KEYS.includes('sta')) {
    const total = baseSum(ref.base);
    const staShare = (Number(ref.base.sta) || 0) / Math.max(1, total);
    const offKeys = BASE_KEYS.filter((bk) => bk !== 'sta');
    const offSum = offKeys.reduce((s, bk) => s + (Number(h.base[bk]) || 0), 0) || 1;
    base.sta = Math.max(1, Math.round(total * staShare));
    for (const bk of offKeys) {
      base[bk] = Math.max(1, Math.round(((Number(h.base[bk]) || 0) / offSum) * total * (1 - staShare)));
    }
  }

  return {
    templateId: id,
    isHero: true,
    name: h.name,
    nameKey: `heroName.${id}`,               // имя мифика — из heroName i18n (фолбэк — name)
    element: h.backendElement || h.element || 'neutral',
    role: h.combatRole || 'attacker',
    base,
    skills: h.skills || [],
    image: h.battleSide || h.portrait || null,
  };
}

const WEEKLY_BOSS_MODIFIERS = [
  { id: 'poison_miasma', name: 'Ядовитая аура', icon: '☠️', onHitStatus: 'poison', duration: 2 },
  { id: 'armor_break', name: 'Пробитие брони', icon: '🪓', damageTakenMult: 1.08 },
  // 1.9.3: freeze (пропуск хода с каждого удара, 100%) ронял винрейт босс-этажей
  // на 32-46 п.п. ниже остальных недель — «неделя стены». slow сохраняет ледяной
  // flavour, но это мягкая числовая качеля, а не бинарное «ход/нет хода».
  { id: 'frost_slow', name: 'Ледяной оцепенение', icon: '❄️', onHitStatus: 'slow', duration: 1 },
  { id: 'rage_surge', name: 'Прилив ярости', icon: '🔥', bossDamageMult: 1.1 },
  { id: 'regen_shell', name: 'Регенеративная чешуя', icon: '💚', bossHpMult: 1.12 },
];

// i18n (1.8.2): имена/скилы — русский фолбэк, перевод по ключу
// (frontend: t(nameKey) || name). Ключи monster.name.*/monster.skill.*/monster.modifier.*
// лежат в frontend/src/i18n/locales. Поле name НЕ переименовывать: на нём
// завязаны battle-effects (SKILL_OVERRIDES) и тесты.
for (const mod of WEEKLY_BOSS_MODIFIERS) {
  mod.nameKey = `monster.modifier.${mod.id}`;
}

const SUPER_MONSTER_TEMPLATES = {
  10: {
    templateId: 'boss_gravemaw_colossus',
    name: 'Колосс Могильной Пасти',
    element: 'neutral',
    role: 'tank',
    base: { str: 24, int: 9, sta: 32, agi: 8, acc: 11 },
    skills: [
      { slot: 1, icon: '🪓', name: 'Могильный Разлом', unlockLevel: 1 },
      { slot: 2, icon: '💀', name: 'Пасть Костяного Трона', unlockLevel: 1, behavior: { mark: true } },
      { slot: 3, icon: '🛡️', name: 'Некротическая Броня', unlockLevel: 1, behavior: { taunt: true } },
      { slot: 4, icon: '🔔', name: 'Погребальный Колокол', unlockLevel: 1 },
    ],
  },
  20: {
    templateId: 'boss_bloodroot_matriarch',
    name: 'Матриарх Кровавых Корней',
    element: 'neutral',
    role: 'mage',
    base: { str: 11, int: 30, sta: 18, agi: 14, acc: 20 },
    skills: [
      { slot: 1, icon: '🌿', name: 'Кровавые Лозы', unlockLevel: 1, behavior: { mark: true } },
      { slot: 2, icon: '☠️', name: 'Гнилостные Споры', unlockLevel: 1, behavior: { antiHeal: true } },
      { slot: 3, icon: '🕸️', name: 'Корневой Плен', unlockLevel: 1, behavior: { slow: true } },
      { slot: 4, icon: '🩸', name: 'Сердце Чащи', unlockLevel: 1 },
    ],
  },
  30: {
    templateId: 'boss_abyssal_chain_tyrant',
    name: 'Тиран Бездонных Цепей',
    element: 'fire',
    role: 'warrior',
    base: { str: 26, int: 11, sta: 30, agi: 10, acc: 13 },
    skills: [
      { slot: 1, icon: '⛓️', name: 'Цепной Рассекатель', unlockLevel: 1 },
      { slot: 2, icon: '🔗', name: 'Кандалы Бездны', unlockLevel: 1, behavior: { stun: true } },
      { slot: 3, icon: '🔥', name: 'Пылающие Оковы', unlockLevel: 1, behavior: { taunt: true } },
      { slot: 4, icon: '🪓', name: 'Приговор Тирана', unlockLevel: 1 },
    ],
  },
  40: {
    templateId: 'boss_frosthorn_behemoth',
    name: 'Мразорогий Бегемот',
    element: 'ice',
    role: 'tank',
    base: { str: 25, int: 10, sta: 33, agi: 8, acc: 11 },
    skills: [
      // 2.1.x: freeze → slow — тот же случай, что «неделя стены» 1.9.3 (там
      // freeze-модификатор заменён на frost_slow): пропуск хода с каждого
      // удара запирал стартовый отряд полностью — босс-этаж F40 давал 0–2%
      // побед при ЛЮБОЙ силе босса (замер, POWER 0.55–1.25), slow оставляет
      // ледяной flavour числовой качелей.
      { slot: 1, icon: '❄️', name: 'Ледяной Рог', unlockLevel: 1, behavior: { slow: true } },
      { slot: 2, icon: '🌨️', name: 'Метельная Ярость', unlockLevel: 1 },
      { slot: 3, icon: '🧊', name: 'Ледниковый Панцирь', unlockLevel: 1, behavior: { taunt: true } },
      { slot: 4, icon: '🏔️', name: 'Вечная Мерзлота', unlockLevel: 1 },
    ],
  },
  50: {
    templateId: 'boss_stormscale_devourer',
    name: 'Грозошкурый Пожиратель',
    element: 'lightning',
    role: 'warrior',
    base: { str: 27, int: 14, sta: 29, agi: 12, acc: 14 },
    skills: [
      { slot: 1, icon: '⚡', name: 'Грозовой Разряд', unlockLevel: 1 },
      { slot: 2, icon: '🐉', name: 'Оглушающий Рёв', unlockLevel: 1, behavior: { silence: true } },
      { slot: 3, icon: '🛡️', name: 'Штормовая Чешуя', unlockLevel: 1, behavior: { reflect: true } },
      { slot: 4, icon: '🌩️', name: 'Пожирание Бури', unlockLevel: 1 },
    ],
  },
};

// Ключи i18n для имён боссов и их скилов (monster.name.<templateId>,
// monster.skill.<templateId>.<slot>) — проставляются программно, чтобы не
// расписывать 25 полей вручную; русские name остаются фолбэком.
for (const def of Object.values(SUPER_MONSTER_TEMPLATES)) {
  def.nameKey = `monster.name.${def.templateId}`;
  for (const skill of def.skills || []) {
    skill.nameKey = `monster.skill.${def.templateId}.${skill.slot}`;
  }
}

function weeklyBossModifier(now = Date.now()) {
  const week = Math.floor(now / (7 * 24 * 60 * 60 * 1000));
  return WEEKLY_BOSS_MODIFIERS[week % WEEKLY_BOSS_MODIFIERS.length];
}

function superMonsterTemplateForFloor(floor, now = Date.now()) {
  // Мифик-рубеж (2.1.x): в центре босс-этажа стоит мифический герой. Старые
  // boss_*-шаблоны остаются как фолбэк — если мифика вдруг нет в каталоге, бой
  // соберётся по-прежнему, а не упадёт.
  const mythic = mythicBossDefForFloor(floor);
  if (mythic) return { ...mythic, weeklyModifier: weeklyBossModifier(now) };
  const key = floor <= 50 ? floor : (((Math.floor(floor / 10) - 1) % 5) + 1) * 10;
  const template = SUPER_MONSTER_TEMPLATES[key] || SUPER_MONSTER_TEMPLATES[10];
  return { ...template, weeklyModifier: weeklyBossModifier(now) };
}

/**
 * Per-milestone stat budget for BOSS teams only — regular floors and hero stats
 * are untouched, so this tunes the milestones without weakening anyone globally.
 *
 * Калибровка под ELIMINATION (бой до уничтожения, 2d3ca1f): победа по очкам на
 * 24-м раунде ушла, теперь босса надо ДОБИТЬ. Старые бюджеты (1.78/1.5/0.8) были
 * выверены под «пережил босса = победа»: референс-отряд 10 уровня выигрывал F10
 * в 100% боёв, не убивая монстра. Под добиванием тот же отряд имел F10 = 0% —
 * HP-бюджет босса (×2.7+ к сумме отряда) просто не пробивался.
 *
 * Текущие бюджеты мерялись tower-winrate-sim на референс-отряде 10 уровня
 * (seeded, нейтральная неделя armor_break): F10 ≈ 82%, F20 ≈ 62%, F30 ≈ 52%.
 * Целевые коридоры — в tests/basic.test.js. Форма кривой (scale 1.003^этаж,
 * floorCurve, bossTier в HP) не менялась — только базовые множители. F30 поднят
 * выше F10/F20 относительно старой сетки: тиран с полным оффенсом при 0.8 под
 * добиванием схлопывался (100% побед игрока). Re-check с tests/basic.test.js
 * после любого изменения статов героев, роллов экипировки или движка боя.
 */
// Milestone boss stat budgets (tunable; balance sim / tests sweep these).
// Bumped at F20/F30 to offset the new front-line "cover" mechanic, which lets a
// player's tanks shield their back row — without this compensation the milestone
// win rates drifted above their bands.
// Recalibrated for the 5-boss roster (v1.4.9+): F20 got the control-mage
// matriarch (offenseMult 0.5 → needed a higher budget), F30 got the full-offense
// chain tyrant (stun + taunt → needed a lower budget to stay playable).
// Бюджет ЗДОРОВЬЯ супер-монстра. Отдельно от силы: коридор HP закреплён своим
// тестом (F10 ~20–26 тысяч), и трогать его при правке сложности нельзя.
// 1.9.61: f10 1.37→1.32. Здоровье считается и от статов тоже, поэтому подъём
// СИЛЫ по дороге поднял и HP до 26501 — за верхнюю границу коридора. Здесь
// компенсируем ровно это: замер после правки 25534.
// 1.9.68: f20 поднят с 1.43 под затухание контроля. Монстры активно глушат, а с
// новым правилом их контроль после четвёртого применения не работает вовсе —
// F20 ушёл с 70% на 71.8%, за верхнюю границу «лёгкой зоны». Решение владельца:
// правило действует везде, PvE подтягиваем под него.
const BOSS_DIFF = { f10: 1.32, f20: 1.47, f30: 1.18 };
// 1.9.61: СИЛА супер-монстра — отдельная ручка. Наборы навыков героев
// переписаны (танки держат щитом и контролем вместо лечения, у каждого героя
// основной ударный навык с числом целей, навыки со второго раунда, перезарядка
// не меньше двух), отряд стал устойчивее, и прежние бюджеты сделали вход в
// башню бесплатным: F10 давал 99.2% вместо коридора 75–90%.
// Замер в условиях тестов (референс 10 уровня, 400 боёв, нейтральная неделя):
// F10 82%, F20 70%, F30 45% — все три в своих коридорах.
// 2.0.11: перекалибровка под стат «Защита», который наконец работает в бою.
// Новый слой митигации сдвинул все три рубежа сразу (F10 88→70%, F20 63→80%,
// F30 46→19% — причём в РАЗНЫЕ стороны: стартовая тройка игрока «толстая» и от
// защиты выигрывает, а на F30 выигрывают враги). Значения ниже возвращают
// коридоры тестов: F10 84.5%, F20 66%, F30 51.8%, F200 0%.
// 2.0.20: перекалибровка под живучесть героев и усиленную защиту. Карточный
// запас здоровья остался исходным (HP_PER_STA = 40, решение владельца «в
// показателях ничего не менять»), а длительность боя даёт боевой множитель
// BATTLE_HP_MULT в формуле боя — промежуточные подъёмы самого коэффициента
// (260/400/350) отменены: в карточке появлялись миллионы, а бой всё равно
// решался за десяток раундов. Следом защита стала вдвое сильнее (STAT_DEF_MAX
// 0.15 → 0.35, заказ владельца), и часть длительности взяла на себя она.
// У монстров здоровье прежнее: общий множитель делал рубежного босса
// неубиваемым. Сложность держим силой боссов.
// Замер (референс 10 уровня, 400 боёв, нейтральная неделя):
// 2.0.20 (вторая правка): порог насыщения крит-шанса отодвинут — крит у
// монстров глубины упал вместе с геройским, и рубежи пришлось поднять.
// 2.0.20 (третья правка): живучесть переехала в формулу боя — карточка
// показывает прежние числа, а в бой уходит запас, умноженный на
// BATTLE_HP_MULT. Бои удлинились, и в длинном бою решает суммарный урон, а
// не запас: при прежних множителях рубежи схлопнулись до 1.5% побед.
// 2.0.20 (четвёртая правка): живучесть в бою поднята с ×4 до ×8 — прежний
// замер был на голых героях и не видел, как вложения разгоняют урон. Отряд
// стал жить вдвое дольше, рубежи схлопнулись до 100% побед при ЛЮБОЙ силе
// босса, и поднимать пришлось её, а не HP.
// 2.0.20 (пятая правка): вес стойкости в защите поднят 0.4 → 1.4 — защита
// наконец режет урон (30–35% вместо 14.5%), отряд держится дольше.
// Замер: F10 81.5%, F20 66.3%, F30 50.7% — все три в своих коридорах.
// 2.1.x: перекалибровка под BATTLE_HP_MULT 0.3 (конец таймаут-меты, см.
// combat-scale). Запас здоровья обеих сторон упал в ~27 раз, лечение (оно
// абсолютное) перестало выдерживать урон босса, и прежние бюджеты дали
// 0% побед на всех трёх рубежах. Сила босса снижена (HP-бюджет BOSS_DIFF
// НЕ тронут — сложность снова возвращена силой ударов, а не запасом).
// Замер (референс 10 уровня, 200 боёв, нейтральная неделя):
// F10 81%, F20 68%, F30 50% — профиль соответствует прежним коридорам.
// ВАЖНО: живая башня с 2.1.x строится через pve-tower (buildTowerFloorTeam
// с целевой мощью), а ЭТОТ путь (buildSuperMonsterTeam без opts.scale)
// остаётся эталоном для тестов/симов и не вызывается боевой игрой;
// подземелье зовёт его с opts.scale (dungeonBossScale), BOSS_STAT_DIFF на
// него не влияет. Re-check: tests/basic.test.js (HP-банда), tower-winrate-sim.
const BOSS_STAT_DIFF = { f10: 2.8, f20: 2.4, f30: 1.55 };
function bossDifficultyMult(floor) {
  if (floor <= 10) return BOSS_DIFF.f10;
  if (floor <= 20) return BOSS_DIFF.f20;
  return BOSS_DIFF.f30;
}

/** Множитель СИЛЫ супер-монстра — на здоровье не влияет. */
function bossStatDifficultyMult(floor) {
  if (floor <= 10) return BOSS_STAT_DIFF.f10;
  if (floor <= 20) return BOSS_STAT_DIFF.f20;
  return BOSS_STAT_DIFF.f30;
}

function buildSuperMonsterTeam(floor, teamAvgLevel = 5, now = Date.now(), opts = {}) {
  const def = superMonsterTemplateForFloor(floor, now);
  const weekly = def.weeklyModifier || weeklyBossModifier(now);
  const bossTier = Math.floor(floor / 10);
  const heroCurve = 1 + teamAvgLevel * 0.014;
  // Матриарх — контроль-босс с anti-heal/замедлением; занижаем её сырой урон,
  // чтобы механики давили без вайп-стены (множитель переехал со старого Ледяного Лича).
  const offenseMult = def.templateId === 'boss_bloodroot_matriarch' ? 0.5 : 1;

  let lvl;
  let statMult;
  let dmgMult;
  let hpBudget;
  if (opts.scale) {
    // 1.5.8: подземелье передаёт пологую кривую (dungeonScaling) — босс идёт тем же
    // «эффективным» ростом, что и обычные этажи, только усиленный. Это убирает
    // экспоненциальный шип (F10 непроходим для новичка, F350-босс = 118М HP) и
    // выравнивает стену босс-этажей с калибровкой обычных этажей. Башня/симы/тесты
    // зовут без opts.scale — их формула ниже не меняется.
    lvl = opts.scale.level;
    statMult = opts.scale.statMult;
    dmgMult = opts.scale.dmgMult * (weekly.bossDamageMult || 1);
    // regen_shell (bossHpMult) применяем к HP-бюджету и здесь — раньше scale-ветка
    // его вообще игнорировала.
    hpBudget = opts.scale.hpMult * (weekly.bossHpMult || 1);
  } else {
    // A gentle growth curve leaves room for hero upgrades between milestones.
    // 1.9.1 (решение владельца): «в башне до 100 легко, дальше не слишком быстро».
    // Босс-этажи и были стеной: на F100 босс имел 357К HP и мощь на уровне всего
    // отряда, а HP-бюджет рос экспонентой 1.02^этаж (на F200 — ×42). Сглаживаем
    // и экспоненту (1.02 → 1.008), и уровень (0.52 → 0.20), и кривую этажа
    // (0.014 → 0.005 за этаж). Подземелье не затронуто — оно идёт своей ветвью
    // через opts.scale (dungeonScaling).
    const scale = Math.pow(1.003, Math.max(0, floor - 10));
    // bossHpMult — только в hpBudget: через diffMult он попадал и в statMult
    // (HP от sta), и в hpBudget — regen_shell давал ×1.24 вместо ×1.12.
    const diffMult = bossDifficultyMult(floor);
    lvl = Math.max(1, Math.floor(4 + floor * 0.12));
    const floorCurve = floor <= 10
      ? 1 + floor * 0.022
      : 1 + 10 * 0.022 + (floor - 10) * 0.003;
    statMult = (1 + (lvl - 1) * 0.055) * floorCurve * heroCurve * 1.2 * bossStatDifficultyMult(floor);
    dmgMult = (1 + floor * 0.004) * (weekly.bossDamageMult || 1);
    hpBudget = scale * diffMult * (weekly.bossHpMult || 1);
  }
  // 1.9.1: тот же ×3, что у героев и обычных монстров.
  const stats = {
    str: Math.round(def.base.str * statMult * dmgMult * offenseMult * MONSTER_STAT_SCALE),
    int: Math.round(def.base.int * statMult * dmgMult * offenseMult * MONSTER_STAT_SCALE),
    sta: Math.round(def.base.sta * statMult * 1.1 * MONSTER_STAT_SCALE),
    agi: Math.round(def.base.agi * statMult * MONSTER_STAT_SCALE),
    acc: Math.round(def.base.acc * statMult * MONSTER_STAT_SCALE),
  };
  // 2.0.20: тот же коэффициент живучести, что у героев и монстров, с прежней
  // боссовой надбавкой ×1.2 — иначе рубежный босс падал бы вдвое быстрее
  // рядового врага того же этажа.
  const bossHpPerSta = require('./combat-scale').MONSTER_HP_PER_STA * 1.2;
  const { BATTLE_HP_MULT } = require('./combat-scale');
  const maxHp = Math.round((stats.sta * bossHpPerSta + (620 + 260 * bossTier) * MONSTER_STAT_SCALE)
    * hpBudget * BATTLE_HP_MULT);
  const skillLvl = Math.min(40, Math.max(1, Math.floor(lvl / 2)));
  const skillDamagePctBySlot = { 1: 150, 2: 85, 3: 180, 4: 255 };
  const skillCdBySlot = { 1: 3, 2: 4, 3: 5, 4: 0 };
  return [{
    templateId: def.templateId,
    // Мифик-босс — это ГЕРОЙ: не ставим monsterId/unitType 'monster', иначе клиент
    // пошёл бы за монстро-стойкой /images/monsters/battle-stance/<id>.webp, которой
    // у героя нет. Без них арт резолвится штатно в battle-arena лист героя.
    ...(def.isHero ? {} : { monsterId: def.templateId, unitType: 'monster' }),
    name: def.name,
    nameKey: def.nameKey || null,
    element: def.element,
    level: lvl,
    stats,
    maxHp,
    role: def.role,
    // 1.9.1: у босса тоже своя слабость — иначе на босс-этажах состав не решает.
    weakTo: monsterWeakness(def.templateId, def.role),
    isBoss: true,
    weeklyModifier: weekly,
    image: def.isHero ? def.image : bossStanceImage(def.templateId),
    skills: def.skills.map(s => ({
      ...s,
      // Мифик-босс: личность героя (арт/имя/стихия/эффекты навыков) остаётся,
      // но ЧИСЛА кита — бюджет старого монстрового шаблона. Геройские значения
      // (первичка 200%/cd2 против монстровых 150%/cd3, хил и ревайв у
      // phoenix/gaia) давали рубежу +78% DPS и превращали босс-этаж в стену:
      // винрейт стартового отряда F10 упал 100% → 9% (бисект по коммитам —
      // слом ровно на вводе мифик-боссов). Приведение только суммы базы
      // (выше) бюджет урона не держало — держим и его.
      damagePct: def.isHero
        ? (skillDamagePctBySlot[s.slot] ?? 140)
        : (s.damagePct ?? skillDamagePctBySlot[s.slot] ?? 140),
      healPct: def.isHero ? 0 : (s.healPct ?? 0),
      cooldown: def.isHero
        ? (skillCdBySlot[s.slot] ?? 3)
        : (s.cooldown ?? skillCdBySlot[s.slot] ?? 3),
      level: s.unlockLevel <= skillLvl ? skillLvl : 0,
    })),
  }];
}

module.exports = {
  SUPER_MONSTER_TEMPLATES,
  WEEKLY_BOSS_MODIFIERS,
  weeklyBossModifier,
  superMonsterTemplateForFloor,
  buildSuperMonsterTeam,
  BOSS_DIFF,
  BOSS_STAT_DIFF,
};
