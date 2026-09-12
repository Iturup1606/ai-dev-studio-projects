/**
 * Core PvE/PvP battle simulation — shared by server and balance tools.
 */
const { resolveSkillFx, OFFENSIVE_STATUSES } = require('./battle-effects');
const { pickByFormation } = require('./formation');
const { designateCommander, isSupportRole } = require('./commander');
// Одно правило выбора основного стата на оба калькулятора мощи — иначе они
// снова разъедутся (см. комментарий в estimateBattlerPower).
const { powerUsesInt } = require('./hero-power');
// Общий делитель урона — одна ручка на длину боя, см. combat-scale.js.
const { DAMAGE_SCALE } = require('./combat-scale');
const {
  classifySkillAction,
  resolveSkillBehavior,
  isPureUtilitySkill,
  skillHasExplicitCombatFields,
  isAoeSkill,
  hasCatalogBehavior,
} = require('./skill-behavior');

/**
 * Fx навыка из каталога — только визуал. Статус, подобранный fx-маппингом по
 * ИМЕНИ, раньше вешался по-настоящему поверх behavior: Bloody Slash поджигал,
 * Heaven's Verdict замедлял, а The Unmaking оглушал дважды за удар (fx + behavior)
 * и вдвое быстрее выжигал затухание контроля цели. Статусы таких навыков вешает
 * behavior; лог берёт их оттуда же (ветка logStatus в pushHit).
 */
function catalogFx(fx, skill) {
  if (!hasCatalogBehavior(skill) || !fx?.statusApply) return fx;
  return { ...fx, statusApply: null, statusDuration: 0 };
}

function inferRole(base) {
  const { str, int, sta, agi, acc } = base;
  const max = Math.max(str, int, sta, agi, acc);
  if (sta === max) return 'tank';
  if (int === max) return 'mage';
  if (agi === max || acc === max) return 'archer';
  if (str === max && agi >= int) return 'cavalry';
  return 'assassin';
}

const THREAT_WEIGHT = { tank: 4, cavalry: 1.4, support: 1, mage: 0.8, archer: 0.8, assassin: 0.8, boss: 1, dummy: 1, melee: 1 };
// Ручка строя (одна, чтобы балансовые тесты и симуляторы её крутили):
//  rangedCoverPenalty — сколько урона теряет стрелок, бьющий МИМО живого танка.
//    С 1.9.21 обычная атака мимо центра не проходит вовсе, так что штраф ловит
//    оставшиеся обходы: провокацию (taunt) и ручной фокус игрока.
// Веса агро (tankFocus) больше нет: цель определяется строем, а не рулеткой.
const COMBAT_TARGETING = { rangedCoverPenalty: 0.12 };
/**
 * Семейство роли — то, что ВИДИТ игрок (2.1.x, решение владельца: «у нас нет
 * лучников и конницы»). Классов в игре четыре: танк, атакер, маг, поддержка.
 * Внутренние стили атакеров (cavalry/assassin/archer из combatRole) остаются
 * чертами набора — прорыв ассасина, аура командира, эффекты, — но всё, что
 * игроку показывается как роль (кольцо контр, слабость врага, синергия пар),
 * сравнивается по семейству. Иначе «уязвим к лучникам» срабатывало от одного
 * героя из 54, а «кавалерия» стояла в подписях без единого такого класса.
 */
const ROLE_FAMILY = { cavalry: 'attacker', assassin: 'attacker', archer: 'attacker', melee: 'attacker', attacker: 'attacker' };
function roleFamily(role) {
  const r = String(role || '').toLowerCase();
  return ROLE_FAMILY[r] || r || null;
}
// Треугольник контр по семействам: танк держит атакеров, атакер добирается до
// мага, магия пробивает танка. Это прежнее кольцо (танк→конница, ассасин→маг,
// маг→танк) без внутренних звеньев, которых игрок не видит. Поддержка вне его.
const ROLE_COUNTER = { tank: 'attacker', attacker: 'mage', mage: 'tank' };
const ROLE_COUNTER_BONUS = 1.18;
// 1.9.1 (решение владельца): «у монстров должны быть разные слабости, чтобы игрок
// менял составы». Кольцо контр в игре было и раньше, но давало всего +18% и
// нигде не показывалось — менять отряд ради него смысла не было. Теперь у каждого
// монстра есть ЯВНАЯ слабость (weakTo), она видна игроку до боя и бьёт заметно.
const MONSTER_WEAKNESS_BONUS = 1.35;

/** Роль, которая контрит цель по кольцу контр (кто «бьёт» эту роль). */
function counterRoleFor(role) {
  const fam = roleFamily(role);
  return Object.keys(ROLE_COUNTER).find((attacker) => ROLE_COUNTER[attacker] === fam) || null;
}
/**
 * Стихии и бой (1.9.44, решение владельца).
 *
 * Кольца камень-ножницы-бумага НЕТ: стихия не даёт прибавки к урону по чужой
 * стихии. Единственное, на что она влияет, — СИНЕРГИЯ ОТРЯДА: три героя одной
 * стихии бьются заметно лучше. Так выбор остаётся один и понятный — собрать
 * одностихийный отряд или взять сильнейших вразнобой, — вместо скрытого
 * налога на «неудачный» состав против конкретного соперника.
 *
 * Нейтральная стихия из каталога убрана: она была не стихией, а штрафом.
 */

/**
 * Отряд из трёх героев ОДНОЙ стихии получает прибавку к урону и здоровью.
 *
 * Держим на 12%: этого хватает, чтобы одностихийный состав был осмысленным
 * выбором, но меньше, чем разрыв между эпиком и легендаркой — иначе игрок с
 * мификом и двумя легендарками разных стихий оказался бы наказан за удачу.
 */
const SAME_ELEMENT_BONUS = 0.12;

/** Общая для всех троих стихия, либо null. */
function squadElement(team) {
  const els = (team || []).map((h) => h && h.element).filter(Boolean);
  if (els.length < 3 || els.length !== (team || []).length) return null;
  return els.every((e) => e === els[0]) ? els[0] : null;
}

/** Применить бонус одностихийного отряда. Вызывается при сборке команды. */
function applySquadElementBonus(team) {
  if (!squadElement(team)) return team || [];
  return team.map((h) => {
    const out = {
      ...h,
      sameElementSquad: true,
      squadElementDamageMult: (Number(h.squadElementDamageMult) || 1) * (1 + SAME_ELEMENT_BONUS),
    };
    if (out.maxHp) {
      out.maxHp = Math.round(out.maxHp * (1 + SAME_ELEMENT_BONUS));
      if (out.curHp != null) out.curHp = Math.min(out.curHp === h.maxHp ? out.maxHp : out.curHp, out.maxHp);
      if (out.hp != null) out.hp = out.maxHp;
    }
    return out;
  });
}

/**
 * Соперничество корон (1.9.56): два и больше мифика в одном отряде мешают друг
 * другу — каждый теряет свою уникальную черту и часть запаса прочности.
 *
 * Зачем правило вместо подгонки чисел. Мификов ровно трое, и собранные вместе
 * они выигрывали арену почти всегда. Срез урона это не лечил вовсе: при
 * истечении раундов побеждает тот, у кого выше процент здоровья, поэтому отряд
 * из трёх мификов держал 100% побед даже при уроне ×0.60 — он выигрывал не
 * уроном, а живучестью. Значит и штраф должен быть по живучести.
 *
 * Замер: при отключённых чертах и здоровье ×0.40 (это и есть трое) доля побед
 * падает со 100% до примерно 79% — мифики остаются сильными, но перестают быть
 * безальтернативными. Два мифика получают половину штрафа.
 */
const MYTHIC_RIVALRY_HP_PENALTY = 0.26;

const isMythic = (h) => String(h && h.rarity).toLowerCase() === 'mythic';

/** Сколько мификов в отряде. */
function mythicCount(team) {
  return (team || []).filter(isMythic).length;
}

/**
 * Соперничество корон ОТМЕНЕНО (1.9.70, решение владельца: «убери правило, что
 * мифики не подходят друг другу»).
 *
 * Раньше два мифика в отряде резали друг другу здоровье на 26% за каждого сверх
 * первого и полностью гасили уникальные черты. Игрок, собравший двух мификов,
 * получал отряд слабее, чем с одним, — и не понимал почему.
 *
 * Функция оставлена как no-op: её зовут из сборки команды в нескольких режимах,
 * и выкорчёвывать вызовы значит трогать боевые пути ради нуля пользы.
 */
function applyMythicRivalry(team) {
  return team || [];
}

/**
 * 2.0.20 (заказ владельца «посмотри, чтобы игроки не прокачивали крит слишком
 * быстро»). Было 0.004/3 — потолок вклада точности (55%) выбирался уже при
 * 412 очках, то есть у ЛЮБОГО развитого героя крит-шанс стоял на максимуме, а
 * дальнейшие вложения в точность не давали ничего. Стат переставал быть
 * выбором и превращался в галочку.
 *
 * Теперь потолок достигается около 4500 очков точности — это предел развития,
 * а не середина пути: по дороге каждое вложение видно, и крит-шанс снова
 * отличает вложившегося игрока от новичка.
 */
const ACC_CRIT_COEF = 0.55 / 4500; // 0.004 при исходном масштабе точности (HERO_STAT_SCALE)
// Потолок вклада ТОЧНОСТИ в шанс крита. Равен прежнему общему потолку (0.55)
// СПЕЦИАЛЬНО: точность работает ровно как раньше, никто не теряет ни процента —
// и монстры глубины, у которых крит только от точности, остаются на своих 55%,
// то есть сложность PvE не двигается. Меняется одно: общий потолок поднят до
// 0.65, и эти 10 пунктов сверху может занять ТОЛЬКО купленный крит-шанс и
// снаряжение. Раньше у героя с высокой точностью покупка не давала ничего.
//
// Замер, который к этому привёл: acc 300 → 40% крита, acc 600 → 80% сырых
// (обрезалось до 55%), враги башни с F100 (acc 900+) — 124%+ сырых. Вариант с
// более низким потолком точности (0.40) проверен симулятором и отброшен: он
// резал крит тем, кто ничего не покупал, и F100/F150 башни просели на 2 п.п.
const ACC_CRIT_SOFT_CAP = 0.55;
const CRIT_CHANCE_CAP = 0.65;
const CRIT_MULT_CAP = 4.0;

/**
 * ИЗЛИШЕК ТОЧНОСТИ → СИЛА КРИТА (2.0.11).
 *
 * Жалоба владельца: «крит больше 50 не поднимается, давай сделаем не проценты, а
 * что-то другое». Так и было: вклад точности в ШАНС насыщается на acc ≈ 413, а
 * это значение герой набирает уже к 20 уровню. Дальше вся точность — от
 * снаряжения, звёзд, уровней — не давала ровно ничего: на карточке всю игру
 * стояло одно и то же число.
 *
 * Шанс крита остаётся с потолком (крит в каждом ударе превратил бы бой в
 * лотерею), а вот всё, что накоплено СВЕРХ порога насыщения, теперь идёт в силу
 * крита. Вложение всегда во что-то превращается, и превращается в число, которое
 * видно на карточке.
 *
 * Коэффициент подобран так, чтобы прибавка была ощутимой, но не ломала PvE:
 * +50% крит-урона на максимуме (излишек ~5000 у героя 50 ур. / 10★ в полном
 * снаряжении), около +17% у развитого игрока и +4% на уровне скриншота владельца.
 * Средний множитель урона при шансе 55% растёт с ×1.44 до ×1.72 в самом верху.
 */
const ACC_CRIT_DMG_PER_POINT = 0.0001;
const ACC_CRIT_DMG_CAP = 0.5;

/**
 * БАЗОВАЯ СИЛА КРИТА ПО РЕДКОСТИ (2.0.11).
 *
 * Замечание владельца: «у обычного и у легендарки крит-урон одинаковый».
 * Так и было — множитель 1.8 стоял константой для всех, от ополченца до мифика,
 * и редкость в этой строке не читалась вовсе.
 *
 * Лестница построена от прежнего значения ВНИЗ: легендарка остаётся на своих
 * 1.8, чтобы не двигать верх баланса, а редкости ниже получают меньше. Мифик
 * чуть выше легендарки — по общему правилу «мифик равен вершине легендарок по
 * характеристикам, а отличается силой навыков», крит здесь на стороне навыков.
 *
 * Это работает симметрично: враги нижних этажей Башни — шаблоны обычных и
 * необычных героев, их криты слабеют ровно так же, как и у стартовой тройки
 * игрока.
 */
/**
 * ЗАЩИТА КАК ЧИСЛО (2.0.11).
 *
 * До этого стат «Защита» (точность×0.6 + стойкость×0.4) в бою не участвовал ни
 * в одной формуле: урон резали только процентные источники, а DEF на карточке
 * был украшением. Владелец попросил оставить его значением и дать ему формулу —
 * вот она.
 *
 * Снижение считается ОТНОСИТЕЛЬНО силы бьющего: def / (def + atk). Абсолютный
 * порог (def / (def + const)) здесь не годится — статы растут с уровнями,
 * звёздами и снаряжением, и любая константа означала бы, что к концу игры все
 * упираются в потолок. Относительная форма самобалансируется: пока защита
 * растёт вровень с атакой, снижение держится около 20–25%, а перекос в любую
 * сторону честно вознаграждается.
 *
 * Результат складывается с остальными источниками в общий бюджет митигации
 * (кап 80%) и так же пробивается `pierce`.
 */
/**
 * Точность в защите больше не участвует (2.0.21, решение владельца: «стойкость
 * = защита, а точность это отдельное»).
 *
 * Было 0.6 — и число «Защита» складывалось из двух разных статов, причём
 * точность весила в нём БОЛЬШЕ стойкости (0.6 против 0.4). Игрок этого не
 * видел и видеть не мог: вещь пишет «+1065 защиты», кладёт их в стойкость, а
 * клетка «Защита» растёт на 426 — ровно 1065×0.4. Жалоба «одел с защитой 1к,
 * а добавилось мало» была не про баланс, а про то, что подпись и стат — разные
 * величины. Теперь защита — это стойкость, один к одному, а точность отвечает
 * только за своё: шанс крита и его силу.
 */
const STAT_DEF_WEIGHT_ACC = 0;
/**
 * Вес стойкости в защитном значении (2.0.20).
 *
 * Было 0.4 — и защита не играла роли, сколько её ни поднимай. Разбор на
 * прокачанном танке: защитное значение 3272 против атакующего 19293, то есть
 * атака весила вшестеро больше, снималось 14.5% урона, а потолок в 35% был
 * недостижим в принципе. Причина арифметическая: у атаки коэффициенты 1.8/1.1
 * и сверху множитель 1.5, у защиты — 0.4.
 *
 * Теперь стойкость весит столько же, сколько сила у атакующего: защита
 * доходит до своего потолка у того, кто в неё вложился, и остаётся слабой у
 * того, кто не вкладывался. Потолок 0.35 при этом не тронут — глухой обороны
 * по-прежнему не получается.
 *
 * 2.0.21: 1.4 → 1.65. Это не усиление защиты, а компенсация выпавшей точности:
 * раньше она добавляла в защитное значение свои 0.6 веса. По каталогу средняя
 * стойкость 673, точность 283, старое значение 283×0.6 + 673×1.4 = 1112; чтобы
 * получить то же из одной стойкости, нужен вес 1112/673 ≈ 1.65. Снижение урона
 * в бою остаётся прежним, меняется только то, из чего оно складывается.
 */
const STAT_DEF_WEIGHT_STA = 1.65;
// Во сколько раз атака «весит» против защиты, и потолок вклада.
//
// Подобраны замером, а не на глаз: при весе 1.0 и потолке 0.45 герой упирался
// в потолок против мирового босса и получал вдвое меньше урона — PvE резко
// легчало там, где этого никто не просил. С весом 1.5 и потолком 0.30 типовой
// боец снимает ~17%, танк ~25%, маг ~12%, и роли читаются, не переворачивая
// сложность.
const STAT_DEF_ATTACK_WEIGHT = 1.5;
/**
 * 2.0.20 (заказ владельца «увеличим защиту героям и защиту в шмотках»):
 * потолок вклада поднят 0.15 → 0.35. Защита была самым слабым из вложений —
 * типовой боец снимал ей около 8% урона, и стат читался как декоративный,
 * хотя игрок платит за него теми же ресурсами, что за атаку.
 *
 * 2.0.20, вторая правка: 0.35 → 0.50. При обычных вложениях потолок и не
 * срабатывал (формула даёт 25–36%), но тому, кто вкладывается в стойкость, он
 * срезал отдачу сразу: при стойкости вдвое выше обычной защита дала бы 52.5%,
 * втрое — 62%. Теперь такой игрок видит результат вложений.
 *
 * Совсем убирать потолок нельзя: при стойкости ×5 формула даёт 73%, а вместе
 * с поглощением и щитом это упирается в общий кап 0.80 — до цели доходил бы
 * каждый пятый удар, и бой превращался бы в размен, который решает предел
 * раундов, а не отряд. Именно из-за этого защиту когда-то отключили на арене.
 */
const STAT_DEF_MAX = 0.50;
// 2.0.27 (решение владельца): в PvP потолок вклада стат-защиты поднят 0.50 → 0.70.
// ТОЛЬКО на арене — в PvE (данж/башня/боссы) потолок прежний 0.50, сложность не
// сдвигается. Общий кап митигации 0.80 при этом на месте везде.
const STAT_DEF_MAX_PVP = 0.70;

// 2.0.27: буст защиты В PvP. К доле, что снимает стат «Защита», добавляется
// плоская прибавка: всем +20 п.п., танкам +30 п.п. (танк держит на 10 п.п.
// больше остальных). Складывается до PvP-потолка и уходит в общий бюджет 0.80.
const STAT_DEF_ROLE_BONUS = 0.20;
const STAT_DEF_TANK_BONUS = 0.30;

/** Число «Защита» бойца — та же формула, что показывает карточка. */
function statDefenseValue(stats = {}) {
  return (stats.acc || 0) * STAT_DEF_WEIGHT_ACC + (stats.sta || 0) * STAT_DEF_WEIGHT_STA;
}

/**
 * Пробитие защиты точностью (2.0.21, находка аудита).
 *
 * После того как точность убрали из защиты (решение владельца «стойкость = это
 * защита, точность отдельная»), у неё остался только шанс крита — а он даёт
 * жалкие +1.8 процентных пункта на прибавку в полтора раза. Замер боёв показал
 * ровно это: +50% точности не меняли исход ВООБЩЕ. Стат, за который игрок
 * платит теми же ресурсами, был пустым.
 *
 * Теперь точность снимает часть чужой защиты. Роль читается сама собой: меткий
 * боец находит щели в броне. Потолок 35% — глухую оборону точность не отменяет,
 * а насыщение медленное, чтобы стат не выкачивался за пару уровней.
 */
const ACC_PIERCE_MAX = 0.50;
const ACC_PIERCE_HALF = 2000;

function accuracyPierce(attacker) {
  const acc = Math.max(0, attacker?.stats?.acc || 0);
  if (!acc) return 0;
  return Math.min(ACC_PIERCE_MAX, acc / (acc + ACC_PIERCE_HALF));
}

/** Доля урона, которую снимает стат «Защита» против конкретного атакующего.
 *  Ролевой буст (2.0.27) добавляется ТОЛЬКО в PvP (isPvp): всем +20 п.п., танкам
 *  +30 п.п., сумма зажата потолком STAT_DEF_MAX. Дальше уходит в общий бюджет
 *  0.80. В PvE (данж/башня/боссы) буста нет — сложность там не сдвигается. */
function statDefenseMitigation(defender, attacker, isPvp = false) {
  const cap = isPvp ? STAT_DEF_MAX_PVP : STAT_DEF_MAX;   // PvP-потолок 0.70, PvE 0.50
  const rawDef = statDefenseValue(defender?.stats);
  const def = rawDef * (1 - accuracyPierce(attacker));
  if (!(def > 0)) return 0;   // нет стойкости — нет защиты (и бонуса тоже нет)
  const bonus = isPvp ? (defender?.role === 'tank' ? STAT_DEF_TANK_BONUS : STAT_DEF_ROLE_BONUS) : 0;
  const s = attacker?.stats || {};
  const usesInt = powerUsesInt(s, attacker?.role);
  const primary = usesInt ? (s.int || 0) : (s.str || 0);
  const secondary = usesInt ? (s.str || 0) : (s.int || 0);
  const atk = (primary * 1.8 + secondary * 1.1) * STAT_DEF_ATTACK_WEIGHT;
  const base = atk > 0 ? def / (def + atk) : cap;
  return Math.min(cap, base + bonus);
}

/** Шаг усиления ПАССИВНОГО навыка за уровень (у активных — SKILL_STEP_HERO). */
const PASSIVE_LEVEL_STEP = 0.15;

const RARITY_CRIT_MULT = {
  common: 1.55,
  uncommon: 1.62,
  rare: 1.68,
  epic: 1.74,
  legendary: 1.80,
  mythic: 1.86,
};
const DEFAULT_CRIT_MULT = 1.8;

function baseCritMultiplier(rarity) {
  return RARITY_CRIT_MULT[String(rarity || '').toLowerCase()] ?? DEFAULT_CRIT_MULT;
}

// Урон НАВЫКОВ по редкости (решение владельца: «навыки по редкости тоже должны
// быть увеличены»). damagePct в каталоге НЕ монотонен по редкости (коммон 140%
// перебивал редких/эпиков, легендарные нюки — мификов), а редакция 216 описаний
// в трёх локалях рассинхронила бы карточки. Поэтому редкость усиливает урон
// навыка в РАНТАЙМЕ — тем же приёмом, что rarityStatBoost для статов. Кривая
// монотонна и умеренна: сила высокой редкости — сумма (статы × навыки), а не
// один рывок, чтобы не сжать длину боя.
const RARITY_SKILL_MULT = {
  common: 1.0,
  uncommon: 1.05,
  rare: 1.10,
  epic: 1.18,
  legendary: 1.28,
  mythic: 1.40,
};
function skillRarityMult(rarity) {
  return RARITY_SKILL_MULT[String(rarity || '').toLowerCase()] ?? 1;
}

// Лидерская аура КОМАНДИРА по роли — постоянный командный бафф (заказ владельца:
// «если командир, увеличивает союзным атаку/защиту»). Разные роли — разные
// способности. Значения скромные: обе стороны обычно с командиром, поэтому в
// PvP это ~нейтрально; в PvE растут обе стороны, длина боя чуть короче.
//
// ВАЖНО: аура НЕ мутирует статы. atk — чистый множитель исходящего урона
// (commanderDmgMult), def — passiveDefPct (снижение входящего). Оба НЕ входят в
// estimateBattlerPower и кап DoT, поэтому отображаемая мощь и «единая мощь»
// (squadPowers === powerA) остаются согласованными — иначе бой врал бы про силу.
// 2.1.x: числа переехали в shared/passives.json (leadership.aura) — карточка
// героя показывает эту строку в пассивке, и брать её ей больше неоткуда, кроме
// как из таблицы, по которой считает бой.
const COMMANDER_AURA = require('../shared/passives.json').leadership.aura;
// Бонд опоры (заказ владельца: «у лекарей, саппортов, танков — увеличивает себе
// и командиру атаку или защиту»). Интринзик, у КАЖДОГО танка/саппорта, поэтому в
// системе командира участвуют все герои, а не только те 6, у кого есть бафф-навык.
// Разные роли — разные способности: танк даёт защиту, саппорт — атаку.
const BOND_BUFF = require('../shared/passives.json').leadership.bond;
function applyBuffTo(f, buff) {
  if (!f || !buff) return;
  if (buff.atk) f.commanderDmgMult = (Number(f.commanderDmgMult) || 1) * (1 + buff.atk);
  if (buff.def) f.passiveDefPct = (f.passiveDefPct || 0) + buff.def;
}
function applyCommanderAura(team, commander) {
  if (!commander) return;
  // 1. Лидерская аура командира — на ВЕСЬ отряд.
  const aura = COMMANDER_AURA[String(commander.role || '').toLowerCase()];
  if (aura) for (const f of team || []) { if (f) { applyBuffTo(f, aura); f.commanderAura = true; } }
  // 2. Танки и саппорты кормят командира: их бонд идёт на СЕБЯ и КОМАНДИРА.
  for (const f of team || []) {
    if (!f || f === commander) continue;
    const bond = BOND_BUFF[String(f.role || '').toLowerCase()];
    if (!bond) continue;
    applyBuffTo(f, bond);
    applyBuffTo(commander, bond);
  }
}

/** Прибавка к множителю крита за точность сверх порога насыщения шанса. */
function accCritDamageBonus(acc) {
  const surplus = Math.max(0, (Number(acc) || 0) - ACC_CRIT_SOFT_CAP / ACC_CRIT_COEF);
  return Math.min(ACC_CRIT_DMG_CAP, surplus * ACC_CRIT_DMG_PER_POINT);
}

const RAGE_PER_ACTION = 16;
const RAGE_PER_HIT_TAKEN = 12;
const RAGE_PER_CRIT_TAKEN = 20;
const RAGE_MAX = 100;
// Длина боя с БЮДЖЕТОМ УРОНА (мировой/ежедневный/гильд-босс): раунды — это
// бюджет, за который отряд должен снять с босса максимум. Такой бой обязан
// кончаться по пределу, иначе «бюджет» перестаёт быть бюджетом. Поведение
// такого боя (эскалация sudden death, исход по очкам) — прежнее.
const BOSS_BATTLE_ROUNDS = 24;
// 2.0.20: 36 → 50. Живучесть героев выросла (HP_PER_STA), бои стали длиннее,
// и прежняя страховка начала срабатывать как обычный исход у отрядов без
// снаряжения — 30% боёв упирались в предел и решались остатком здоровья.
const MAX_ROUNDS_HARD_CAP = 50;
// Обычный бой (арена, данж, башня, форты, война) идёт ДО УНИЧИТОЖЕНИЯ одной
// стороны — победы «по очкам» (выжившие → %HP → урон) как обычного исхода
// больше нет. Раунды остаются счётчиком и основой длительностей/кульдаунов;
// предел — только страховка, до которой бой доходить не должен: sudden death
// ниже усиливается, пока живые не начнут умирать.
// 1.9.61: страховка опущена 120 → 30. Замер 420 боёв разными составами:
// медиана 16 раундов, 90% укладываются в 28, 99% в 34, самый долгий 37 — то
// есть до тридцатого доживает 4% боёв, а прежний предел был втрое длиннее
// самого долгого реального боя и просто жёг время расчёта (бои считаются на
// бессерверных функциях с жёстким лимитом). Усиление sudden death при этом
// ОСТАЁТСЯ включённым — именно оно и доводит бой до добивания. Передавать
// предел через options.maxRounds для этого нельзя: явный предел включает
// бюджетный режим, а он усиление выключает, и доля боёв, решённых по
// здоровью, подскакивает с 4% до 16.4% (замер на тех же парах).
// 2.0.20: 30 → 44. Замер после подъёма живучести: отряд В СНАРЯЖЕНИИ кончает
// бой за 19.6 раунда (это и есть цель владельца), а голый отряд — за 28.1, и
// при прежнем пределе почти треть таких боёв не доводилась до добивания.
const ELIMINATION_MAX_ROUNDS = 44;
// Раунд, с которого начинается sudden death. Та же точка, что была при
// пределе 24 (maxRounds − 4 = 20): темп обычных боёв не меняется.
// Точка добивания сдвинута вместе с пределом (та же дистанция в 10 раундов до
// страховки): раньше sudden death включался в середине обычного боя и гнал темп
// там, где бой и так шёл нормально.
const SUDDEN_DEATH_FROM_ROUND = 34;
/** Per-hit damage caps as fraction of target maxHp (kind → pct). */
const HIT_CAP_PCT = {
  ultimate: 0.80,
  power: 0.60,
  aoe: 0.48,
  attack: 0.42,
  reflect: 0.35,
  default: 0.42,
};
const CC_SKIP_TURN = new Set(['stun', 'freeze']);
const CC_BLOCK_SKILLS = new Set(['silence']);

function hasTaunt(fighter, currentRound) {
  return hasActiveStatus(fighter, new Set(['taunt']), currentRound);
}

function seasonDamageMult(fighter, seasonModifier) {
  if (!seasonModifier) return 1;
  let mult = 1;
  if (seasonModifier.element && fighter.element === seasonModifier.element && seasonModifier.elementDamageBonus) {
    mult *= seasonModifier.elementDamageBonus;
  }
  if (seasonModifier.role && fighter.role === seasonModifier.role && seasonModifier.roleDamageBonus) {
    mult *= seasonModifier.roleDamageBonus;
  }
  return mult;
}

function seasonHealMult(seasonModifier) {
  if (!seasonModifier?.healFactor) return 1;
  return seasonModifier.healFactor;
}

/** Deterministic PRNG from session seed (hex string). Falls back to Math.random. */
function createSeededRng(seedStr) {
  if (seedStr == null || seedStr === '') return Math.random;
  let h = 2166136261;
  const s = String(seedStr);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6D2B79F5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roleCounterMultiplier(attackerRole, defenderRole, defender = null) {
  // Явная слабость монстра сильнее общего кольца контр — ради неё и стоит
  // перекраивать отряд. У героев (PvP/арена) кольцо остаётся прежним.
  // Сравнение — по семейству: слабость «атакеры» бьют все атакеры, а не один
  // внутренний стиль (раньше «лучники» — ровно один герой из 54).
  const atk = roleFamily(attackerRole);
  if (defender?.weakTo && atk && roleFamily(defender.weakTo) === atk) {
    return MONSTER_WEAKNESS_BONUS;
  }
  return ROLE_COUNTER[atk] === roleFamily(defenderRole) ? ROLE_COUNTER_BONUS : 1;
}

/**
 * Кто стоит в ЦЕНТРЕ строя — тот и принимает удар (правило владельца, 1.9.21).
 *
 * Раньше центр был только на картинке: BattleScene двигал танка в средний слот,
 * а сервер о строе ничего не знал — ближники били танка лишь с весом агро, а
 * маг/лучник/ассасин целились в самого мягкого бойца тыла. Игрок видел танка
 * по центру и удары мимо него.
 *
 * Теперь правило одно и общее: есть в отряде танк — он и есть центр; нет танка
 * — центр занимает средний живой боец. Раскладка та же, что рисует клиент
 * (живые смыкают ряды и центрируются), поэтому «бьют того, кто в центре»
 * читается с экрана буквально.
 */
function frontlineOf(live) {
  const tanks = live.filter((e) => e.role === 'tank');
  // Танков в отряде может быть двое — в центре стоит тот, кто крепче держится.
  if (tanks.length) {
    return tanks.reduce((best, e) => (e.curHp > best.curHp ? e : best), tanks[0]);
  }
  return live[Math.floor(live.length / 2)];
}

// rng в сигнатуре остаётся ради совместимости вызовов: выбор цели с 1.9.21
// детерминирован строем, случайность из него ушла.
function pickTarget(attacker, enemies, focusTargetName, rng = Math.random, currentRound = 1) {
  const live = enemies.filter((e) => e.curHp > 0);
  if (!live.length) return null;

  // 1) Taunt always wins — a taunting fighter forces every attacker onto it.
  const taunted = live.filter((e) => hasTaunt(e, currentRound));
  if (taunted.length) {
    return taunted.reduce((best, e) =>
      ((THREAT_WEIGHT[e.role] || 1) > (THREAT_WEIGHT[best.role] || 1) ? e : best), taunted[0]);
  }

  // 2) Player-chosen focus target (side A only) — manual override.
  if (focusTargetName && attacker.side === 'A') {
    const focused = live.find((e) => e.name === focusTargetName);
    if (focused) return focused;
  }

  // 3) СТРОЙ (1.9.40). Раньше центр выбирался автоматически: есть танк — бьют
  //    его, нет — среднего живого. Порядок слотов, который выставил игрок, ни
  //    на что не влиял, и расстановка была декорацией. Теперь бьют того, кого
  //    игрок поставил ВПЕРЁД, а ассасин с шансом прорывается в тыл — иначе тыл
  //    был бы бесплатным укрытием и выбор снова исчез бы.
  const byFormation = pickByFormation(attacker, live, rng);
  if (byFormation) return byFormation;

  // Фолбэк для отрядов без разметки строя (старые бои, враги без слотов).
  return frontlineOf(live);
}

function resolveHit(attacker, baseDamage, rng = Math.random, currentRound = 1) {
  const acc = attacker.stats.acc || 0;
  const specs = attacker.equipSpecials || {};
  const critBonus = (attacker.critChanceBonus || 0)
    + statusPower(attacker, 'buff_crit', currentRound) * 0.1
    // Крит-пассивки battle-arena (assassin/venomfang/shadowstep) — аддитивно
    // к шансу, как в доноре; общий потолок CRIT_CHANCE_CAP действует и на них.
    + passiveNum(attacker.passiveId, 'crit', 'pct');
  // 1.9.1: точность поднята ×3 вместе с остальными статами — коэффициент делим
  // на тот же множитель, чтобы кривая крита осталась прежней.
  //
  // 1.9.16 (замер после жалобы «купленные проценты ничего не дают»): точность
  // сама по себе выедала весь потолок крита. У развитого героя acc 300 давала
  // ровно 40%, у врагов башни с F100 (acc 900+) — все 55%, и купленный крит-шанс
  // просто обрезался. Теперь у ВКЛАДА ТОЧНОСТИ свой потолок, а купленные проценты
  // ложатся сверху и всегда работают; общий потолок поднят 0.55 → 0.65.
  const critFromAcc = Math.min(ACC_CRIT_SOFT_CAP, acc * ACC_CRIT_COEF);
  const critChance = Math.max(0.05, Math.min(CRIT_CHANCE_CAP, critFromAcc + critBonus));
  // 1.9.82: steadyDamage — боец бьёт РОВНО, без кубика. Ставится мировому
  // боссу. Смысл события — «нанести как можно больше», отряд гибнуть ВПРАВЕ, но
  // погибать он должен на предсказуемом раунде: когда случаен ещё и удар босса,
  // случайным становится сам момент гибели, а с ним и весь итог. Замер (400
  // прогонов, сильный босс): с кубиком коридор p90/p10 ×1,78, без него ×1,57 —
  // при той же силе. Средний урон при этом не теряется: крит не выкидывается,
  // а заменяется своим МАТОЖИДАНИЕМ (ниже).
  const steady = attacker.steadyDamage === true;
  const isCrit = steady ? false : rng() < critChance;
  // Кап крит-множителя: критурон стакается из статов+талантов+легендарок без предела
  // и раньше сдерживался только HIT_CAP (что делало крит-билды сильнее против жирных
  // боссов). 1.9.16: потолок 3.5 → 4.0 — базовые 1.8 + до +2.2 бонусного крит-урона,
  // чтобы крит-билд из статов и снаряжения не упирался в стену на полпути.
  const critMult = Math.min(
    CRIT_MULT_CAP,
    baseCritMultiplier(attacker.rarity) + (specs.critDamage || 0) + accCritDamageBonus(acc),
  );
  // Множитель строя (1.9.40): передний бьёт слабее — он занят обороной, тыл
  // сильнее. Отряд в сумме не становится мощнее, сила перераспределяется.
  const formationMult = Number(attacker.formationDamageMult) || 1;
  // Прибавка за отряд из трёх героев одной стихии (1.9.44).
  const squadElemMult = Number(attacker.squadElementDamageMult) || 1;
  // Аура командира (2.1.x): множитель урона всему отряду. Держим ОТДЕЛЬНО от
  // статов намеренно — иначе оценка мощи (estimateBattlerPower) и кап DoT
  // разъехались бы с отображаемой мощью. Это чистая боевая величина.
  const commanderMult = Number(attacker.commanderDmgMult) || 1;
  // У ровного бойца вместо «повезло/не повезло» — среднее по критам и разбросу:
  // сила удара сохраняется, пропадает только лотерея.
  const critFactor = steady ? 1 + critChance * (critMult - 1) : (isCrit ? critMult : 1);
  const spreadFactor = steady ? 1 : (0.9 + rng() * 0.2);
  let dmg = Math.round(baseDamage * formationMult * squadElemMult * commanderMult * critFactor * spreadFactor);
  if (specs.finalDamage) dmg = Math.round(dmg * (1 + specs.finalDamage));
  return { damage: dmg, isCrit };
}

/**
 * Базовый шанс уклонения без статусов: плавная функция доли скорости защитника в
 * сумме «его скорость + точность атакующего» (см. checkDodge). Вынесено, чтобы
 * карточка героя показывала то же число, что бросает бой, без копии формулы.
 */
function baseDodgeChance(agi, acc) {
  const a = Math.max(0, Number(agi) || 0);
  const c = Math.max(0, Number(acc) || 0);
  const share = (a + c) > 0 ? a / (a + c) : 0.5;
  return Math.min(0.45, 0.45 * share * share);
}

function checkDodge(attacker, defender, rng = Math.random, currentRound = 1) {
  const evadeBonus = statusPower(defender, 'evasion', currentRound) * 0.08;
  const slowPenalty = statusPower(defender, 'slow', currentRound) * 0.05;
  // Blind on attacker: accuracy collapse → treated as miss/dodge from defender POV
  const blindMiss = statusPower(attacker, 'blind', currentRound) * 0.14;
  // Уклонение считается ОТНОШЕНИЕМ скорости к точности, а не разностью
  // (2.0.21, находка аудита).
  //
  // Разность ломалась на масштабе: (agi − acc) × 0.004 упиралось в потолок уже
  // при перевесе в 137 очков. На старте соотношение 3:2 давало 40%, а к
  // середине игры — те же 55% при любом перевесе, и отыграть их точностью было
  // нечем. При типовых же статах (скорость 200 против точности 300) уклонение
  // не срабатывало вовсе: замер показал, что +50% скорости не меняют исход боя,
  // то есть игрок вкладывался в стат-пустышку.
  //
  // Отношение самобалансируется на любых уровнях: равные бойцы — нулевое
  // уклонение, перевес 3:2 — 20%, и точность врага всегда его отыгрывает.
  // Доля уклонения — плавная функция от соотношения скорости и точности, без
  // порога. Порог («уклонение включается, когда скорость обгонит точность»)
  // делал стат ступенькой: у героев каталога точность выше скорости, и первые
  // вложения не давали ровно ничего, а после перехода границы отдача
  // вспыхивала разом. Квадрат доли даёт нужный размах: равные бойцы —
  // промах примерно каждый девятый удар, вдвое более быстрый — каждый пятый,
  // вдвое более меткий соперник срезает это до одного из двадцати.
  const speedEdge = baseDodgeChance(defender.stats.agi, attacker.stats.acc);
  const chance = Math.max(0, Math.min(0.45,
    speedEdge + evadeBonus - slowPenalty + blindMiss));
  return rng() < chance;
}

function hasActiveStatus(fighter, types, currentRound) {
  return (fighter.statuses || []).some((s) => types.has(s.type) && s.expiresRound > currentRound);
}


/**
 * ЗАТУХАНИЕ КОНТРОЛЯ (1.9.68).
 *
 * До этого повторный стан по той же цели длился полную длительность, и отряд с
 * двумя станящими навыками запирал героя насмерть: у нас нет ни сопротивления,
 * ни иммунитета, а бой идёт всего ~7 раундов — два стана по два хода это уже
 * больше половины боя. Стандартное решение жанра: каждое следующее применение
 * ТОГО ЖЕ типа контроля по той же цели короче предыдущего, а после четвёртого
 * цель невосприимчива, пока счётчик не остынет.
 *
 * Множители 1 → 0.6 → 0.35 → 0.15 → иммунитет. Счётчик живёт на самой цели и
 * сбрасывается, если контроля этого типа не было CC_DR_RESET_ROUNDS раундов.
 *
 * Кривая подобрана замером, а не на глаз: при более щедрых 0.5/0.25/0.1 контроль
 * слабел и у МОНСТРОВ тоже, и башня F20 уходила с 70% на 71.8% — за верхнюю
 * границу «лёгкой зоны», которую стережёт тест. Эти множители возвращают PvE в
 * рамки и при этом убирают бесконечный стан-лок.
 */
const CC_DR_TYPES = new Set(['stun', 'freeze', 'silence']);
const CC_DR_STEPS = [1, 0.6, 0.35, 0.15];
const CC_DR_RESET_ROUNDS = 3;
/** Потолок пропуска хода от одного наложения стана/заморозки (2.1.x). */
const CC_SKIP_MAX_TURNS = 2;

/** Во сколько раз короче будет следующий контроль этого типа по этой цели. */
function ccDiminishFactor(target, statusType, currentRound) {
  if (!CC_DR_TYPES.has(statusType)) return 1;
  const dr = target.ccDr && target.ccDr[statusType];
  if (!dr) return 1;
  if (currentRound - dr.lastRound > CC_DR_RESET_ROUNDS) return 1;  // остыл
  return CC_DR_STEPS[dr.count] ?? 0;                               // 0 = иммунитет
}

// Окно остывания считается от КОНЦА контроля (2.1.x, аудит боя), а не от
// момента наложения. Раньше стан на 5 ходов, повторяемый раз в 4–5 раундов,
// каждый раз заставал счётчик «остывшим» (с наложения прошло > 3 раундов) и
// шёл полной длительностью — затухание не срабатывало вовсе.
function noteCcApplied(target, statusType, currentRound, duration = 0) {
  if (!CC_DR_TYPES.has(statusType)) return;
  if (!target.ccDr) target.ccDr = {};
  const endsRound = currentRound + Math.max(0, Number(duration) || 0);
  const dr = target.ccDr[statusType];
  if (!dr || currentRound - dr.lastRound > CC_DR_RESET_ROUNDS) {
    target.ccDr[statusType] = { count: 1, lastRound: endsRound };
    return;
  }
  dr.count = Math.min(CC_DR_STEPS.length, dr.count + 1);
  dr.lastRound = Math.max(dr.lastRound, endsRound);
}

/**
 * СТАКИ УРОНА ПО ВРЕМЕНИ (1.9.68).
 *
 * Ожог и яд перезаписывались по максимуму силы: третий ожог не был сильнее
 * первого, хотя описание обещает обратное. Теперь они копятся до DOT_MAX_STACKS,
 * а сила стака складывается — архетип «навесил горение и отошёл» наконец
 * работает. Остальные статусы по-прежнему обновляются, а не множатся: два щита
 * или две провокации складывать нельзя, это ломает бой.
 */
const DOT_STACK_TYPES = new Set(['dot', 'burn', 'poison', 'bleed']);
const DOT_MAX_STACKS = 3;
/** Потолок суммарного тика урона по времени — доля максимума HP цели за раунд. */
const DOT_TICK_CAP_PCT = 0.045;

// Кап DoT-тика против мирового босса (аудит §10, docs/BALANCE_AUDIT.md):
// тик burn/poison/dot считается от maxHp ЦЕЛИ (1.2%/1.5% за раунд), а боевая
// копия мирового босса имеет фиксированные 30M HP — тик 360K превосходил средний
// удар героя в ~245 раз и в одиночку решал рейтинг события (98% урона топового
// dps по боссу — burn с «огненного» имени навыка). Кап = 3 × ожидаемый удар
// кастера (прецедент — кап maxHpScale-навыка в 1.9.64). Применяется только к
// целям с флагом capDotTicks (ставится только копии мирового босса): PvP,
// подземелье/башня, ежедневный и гильдейский боссы не затронуты — см. коммит.
const DOT_TICK_CAP_MULT = 3;
const DOT_TICK_STATUSES = new Set(['burn', 'poison', 'dot', 'bleed']);

/**
 * Пассивные способности battle-arena (перенос 2.1.x).
 *
 * Механика донора (battle-arena engine.js applyHit/tickStatuses) поверх
 * статовых бонусов applyPassives: условные множители урона, ауры, защита,
 * эффекты при ударе, тиковое лечение, крит-бонусы и воскрешение.
 * id механики приезжает в behavior пассивного слота как `passiveId`
 * (scripts/build-new-heroes-config.mjs) и выставляется бойцу в applyPassives.
 *
 * Статусы донора → наши имена: frozen → freeze, остальные совпадают
 * (burn/curse/slow/stun/bleed/wither/expose/poison уже есть в движке).
 */
/**
 * Пассивки battle-arena: числа и условия — из общей таблицы shared/passives.json.
 *
 * Раньше они стояли в этом файле литералами, и карточка героя показать их не
 * могла: игрок видел только общие прибавки «Атака +10%, Здоровье +5%»,
 * одинаковые почти у всех — отсюда жалоба «навыки как будто одинаковые».
 * Теперь бой и подпись читают одно и то же число, разойтись им негде.
 */
const PASSIVE_DEFS = require('../shared/passives.json').passives;
const PASSIVE_AURA_ATK = Object.entries(PASSIVE_DEFS).filter(([, d]) => d.kind === 'auraAtk');
const PASSIVE_AURA_DEF = Object.entries(PASSIVE_DEFS).filter(([, d]) => d.kind === 'auraDef');

/** Число механики, если у бойца именно эта пассивка (иначе 0). */
function passiveNum(pid, kind, field) {
  const d = pid ? PASSIVE_DEFS[pid] : null;
  return d && d.kind === kind ? (Number(d[field]) || 0) : 0;
}

/** Сработало ли условие усиливающей пассивки на этом ударе. */
function passiveTriggerFires(def, ctx) {
  switch (def.trigger) {
    case 'targetHpBelow': return ctx.tgtHpFrac < def.arg;
    case 'selfHpBelow': return ctx.atkHpFrac < def.arg;
    case 'selfHpAbove': return ctx.atkHpFrac > def.arg;
    case 'targetDebuffed': return ctx.tgtHas(BA_DEBUFFS);
    case 'targetStunSlow': return ctx.tgtHas(BA_STUN_SLOW);
    case 'targetSlowFrozen': return ctx.tgtHas(BA_SLOW_FROZEN);
    case 'targetCurseWither': return ctx.tgtHas(BA_CURSE_WITHER);
    case 'targetCursePoison': return ctx.tgtHas(BA_CURSE_POISON);
    case 'targetBleedBurn': return ctx.tgtHas(BA_BLEED_BURN);
    default: return false;
  }
}

const BA_PASSIVE_IDS = new Set([
  // усиление урона атакующего
  'execute', 'berserk', 'resonance', 'static', 'undertow', 'stormreap',
  'frostaura', 'lichlord', 'plaguemark', 'miasma', 'demonwrath', 'temporal',
  'predator', 'luminance', 'deathmark',
  // ауры (пока держатель жив)
  'warbanner', 'warcry', 'dawnward', 'aegisward',
  // защита держателя (bonearmor/guardian — в ростере нет, оставлены донором)
  'bonearmor', 'guardian', 'sandarmor', 'frostguard', 'ironshell',
  // при нанесении урона
  'lifesteal', 'aegisgen', 'bloodpact', 'soulreap', 'chill', 'thorns',
  // тик раунда / гибель союзника
  'naturebond', 'moonborn', 'valor', 'starblessing', 'timeless', 'soulward',
  // крит
  'assassin', 'venomfang', 'shadowstep',
]);
const BA_DEBUFFS = new Set(['burn', 'curse', 'slow', 'freeze', 'stun', 'bleed', 'wither', 'expose']);
const BA_STUN_SLOW = new Set(['stun', 'slow']);
const BA_SLOW_FROZEN = new Set(['slow', 'freeze']);
const BA_CURSE_WITHER = new Set(['curse', 'wither']);
const BA_CURSE_POISON = new Set(['curse', 'poison']);
const BA_BLEED_BURN = new Set(['bleed', 'burn']);

/**
 * Ожидаемый удар бойца для капа DoT: база × ожидание крита.
 * Детерминированная оценка — без статусов, разброса и sudden death.
 */
function expectedHitForDotCap(f) {
  const s = f.stats || {};
  // Правило выбора основного стата — общее с estimateBattlerPower (hero-power),
  // чтобы копии не разошлись: у мага и лекаря он int, у остальных str.
  const usesInt = powerUsesInt(s, f.role);
  const primary = usesInt ? (s.int || 0) : (s.str || 0);
  const secondary = usesInt ? (s.str || 0) : (s.int || 0);
  const base = (primary * 1.8 + secondary * 1.1) * (f.damageMult || 1);
  const critChance = Math.max(0.05, Math.min(CRIT_CHANCE_CAP,
    Math.min(ACC_CRIT_SOFT_CAP, (s.acc || 0) * ACC_CRIT_COEF) + (f.critChanceBonus || 0)));
  const critMult = Math.min(CRIT_MULT_CAP, 1.8 + (f.equipSpecials?.critDamage || 0));
  return base * (1 + critChance * (critMult - 1));
}

/** Кап одного DoT-тика против цели с capDotTicks: 3 × ожидаемый удар кастера. */
function dotTickCapForCaster(caster) {
  return Math.max(1, Math.round(expectedHitForDotCap(caster) * DOT_TICK_CAP_MULT));
}

/**
 * РОЛЬ ИНТЕЛЛЕКТА (2.0.11).
 *
 * До этого INT был «половиной стата»: он стоял в интерфейсе, но в бою делал
 * ровно одно — слагаемое в формуле урона (×1.8 у мага и лекаря, ×1.1 у всех
 * остальных). Лечение считалось процентом от здоровья лекаря и на интеллект не
 * смотрело вовсе, контроль и сопротивление ему — тоже.
 *
 * Решение владельца — дать интеллекту собственную роль, а не убирать его (как
 * сделано в RAID и AFK Arena, где стата нет вовсе). Интеллект теперь отвечает
 * за три вещи: силу лечения, силу контроля и сопротивление чужому контролю.
 *
 * Считаем от ДОЛИ интеллекта в паре «сила + интеллект», а не от абсолютного
 * значения: статы растут с уровнями, звёздами и снаряжением, и любая константа
 * в знаменателе означала бы, что к концу игры все упираются в потолок. Доля же
 * описывает характер героя и не зависит от масштаба — у мага она около 0.8, у
 * воина около 0.2, и такой она остаётся всю игру.
 */
function intShare(stats = {}) {
  const int = Number(stats.int) || 0;
  const str = Number(stats.str) || 0;
  const sum = int + str;
  return sum > 0 ? int / sum : 0;
}

// Лечение: маг-лекарь лечит примерно на треть сильнее воина с тем же навыком.
const INT_HEAL_BASE = 0.85;
const INT_HEAL_SPAN = 0.60;
// Сила контроля: интеллект усиливает статус, но мягче, чем лечение — контроль
// и так решает исход, удваивать его нельзя.
const INT_CC_BASE = 0.90;
const INT_CC_SPAN = 0.40;
// Сопротивление: доля срезаемой длительности чужого контроля, с потолком.
const INT_CC_RESIST_COEF = 0.45;
const INT_CC_RESIST_MAX = 0.35;

function intHealFactor(fighter) {
  return INT_HEAL_BASE + INT_HEAL_SPAN * intShare(fighter?.stats);
}

function intCcFactor(fighter) {
  return INT_CC_BASE + INT_CC_SPAN * intShare(fighter?.stats);
}

function intCcResist(fighter) {
  return Math.min(INT_CC_RESIST_MAX, intShare(fighter?.stats) * INT_CC_RESIST_COEF);
}

/** Статусы, которые интеллект помогает стряхнуть (только вражеские). */
const INT_RESISTABLE = new Set(['stun', 'freeze', 'silence', 'slow', 'blind', 'curse']);

function applyStatusToTarget(target, statusType, duration, currentRound, power = 1, tickCap = null, caster = null, skill = null) {
  // Возвращает ФАКТИЧЕСКУЮ длительность наложенного статуса (число ходов; для
  // stun/freeze — итоговый remainingSkips), либо 0 при отказе (иммунитет,
  // затухание контроля до нуля, нулевая длительность). Число ≥1 истинно, 0 —
  // ложно, поэтому вызовы `if (applyStatusToTarget(...))` работают как прежде.
  // Длительность нужна логу: DR и INT-резист цели урезают контроль, а бейдж
  // должен показывать РЕАЛЬНЫЙ срок, иначе оглушённый «бьёт» на лишних ходах.
  if (!statusType || duration <= 0) return 0;
  // immune (battle-arena): носитель невосприимчив к stun/freeze — контроль
  // просто не накладывается, пока висит иммунитет. Паритет с донором: там
  // addStatus блокирует ровно type==='stun'||'frozen', остальные статусы
  // иммунитет не отражает — сознательно оставлено как есть.
  if ((statusType === 'stun' || statusType === 'freeze') && statusPower(target, 'immune', currentRound) > 0) return 0;
  const dr = ccDiminishFactor(target, statusType, currentRound);
  if (dr <= 0) return 0;                      // цель невосприимчива к этому контролю
  // Интеллект цели срезает длительность вражеского контроля, интеллект кастера
  // усиливает его. Друг на друга (щиты, реген, баффы) это не действует — там
  // caster не передаётся, а тип не входит в INT_RESISTABLE.
  //
  // 2.0.19: на пятом уровне навык пробивает сопротивление — эффект держится
  // столько, сколько обещано. Это вторая половина последней ступени (первая —
  // рикошет по второй цели): прокачка перестаёт быть процентом и начинает
  // менять само поведение навыка.
  const piercing = hasSkillPerk(caster, skill, SKILL_SPLASH_LEVEL);
  const resist = (!piercing && INT_RESISTABLE.has(statusType)) ? intCcResist(target) : 0;
  // Потолок пропуска хода (2.1.x, аудит боя): стан/заморозка не длиннее
  // CC_SKIP_MAX_TURNS. Ульты с массовым станом на 3–5 ходов запирали героя —
  // 29–32% ходов терялись в контроле, рекорд 41 ход подряд.
  const rawDuration = Math.max(1, Math.round(duration * dr * (1 - resist)));
  const normalizedDuration = CC_SKIP_TURN.has(statusType) ? Math.min(CC_SKIP_MAX_TURNS, rawDuration) : rawDuration;
  const casterInt = caster && INT_RESISTABLE.has(statusType) ? intCcFactor(caster) : 1;
  const clampedPower = Math.max(0.5, Math.min(2.5, (power || 1) * casterInt));
  const newExpires = currentRound + normalizedDuration;
  if (!target.statuses) target.statuses = [];
  const existing = target.statuses.find((s) => s.type === statusType);
  if (existing) {
    if (DOT_STACK_TYPES.has(statusType)) {
      // Урон по времени копится стаками, а не перезаписывается. Сила растёт
      // ТОЛЬКО пока счётчик стаков не упёрся в потолок — иначе четвёртое и
      // последующие наложения продолжали бы усиливать эффект в обход лимита.
      const prevStacks = existing.stacks || 1;
      if (prevStacks < DOT_MAX_STACKS) {
        existing.stacks = prevStacks + 1;
        existing.power = Math.min(2.5 * DOT_MAX_STACKS, (existing.power || 1) + clampedPower);
      } else {
        existing.power = Math.max(existing.power || 1, clampedPower);
      }
      existing.expiresRound = Math.max(existing.expiresRound || 0, newExpires);
      // Сила стакуется сразу от нескольких кастеров, поэтому для DoT кап —
      // максимум капов всех внёсших стак (правило «кап более сильного
      // наложения» из ветки ниже здесь бы не сработало: power уже суммарная).
      if (Number.isFinite(tickCap)) {
        existing.tickCap = Math.max(existing.tickCap || 1, Math.max(1, Math.round(tickCap)));
      }
      return normalizedDuration;
    }
    // Re-applying the same status keeps the STRONGER value: never downgrade an
    // active status by overwriting it with a weaker/shorter fresh application.
    existing.power = Math.max(existing.power || 1, clampedPower);
    existing.expiresRound = Math.max(existing.expiresRound || 0, newExpires);
    if (CC_SKIP_TURN.has(statusType)) {
      existing.remainingSkips = Math.min(CC_SKIP_MAX_TURNS, Math.max(existing.remainingSkips || 0, normalizedDuration));
    }
    noteCcApplied(target, statusType, currentRound, normalizedDuration);
    // Кап тика принадлежит более сильному наложению: перевешивание более
    // слабым кастером не должно занижать уже стоящий кап и наоборот.
    if (Number.isFinite(tickCap) && clampedPower >= (existing.power || 1)) {
      existing.tickCap = Math.max(1, Math.round(tickCap));
    }
    // Для контроля с пропуском хода бейджу нужен итоговый remainingSkips
    // (усиление могло продлить уже висящий стан), остальным — новая длительность.
    return CC_SKIP_TURN.has(statusType) ? (existing.remainingSkips || normalizedDuration) : normalizedDuration;
  }
  target.statuses.push({
    type: statusType,
    expiresRound: newExpires,
    remainingSkips: CC_SKIP_TURN.has(statusType) ? normalizedDuration : undefined,
    stacks: DOT_STACK_TYPES.has(statusType) ? 1 : undefined,
    power: clampedPower,
    tickCap: Number.isFinite(tickCap) ? Math.max(1, Math.round(tickCap)) : undefined,
  });
  noteCcApplied(target, statusType, currentRound, normalizedDuration);
  return normalizedDuration;
}

function statusPower(fighter, type, currentRound) {
  const active = (fighter.statuses || []).filter((s) => s.type === type && s.expiresRound > currentRound);
  if (!active.length) return 0;
  return Math.max(...active.map((s) => s.power || 1));
}

/**
 * Вклад НАБОРА НАВЫКОВ в мощь (1.9.61).
 *
 * До этого мощь считалась только по характеристикам и снаряжению — а исход боя
 * решают навыки. Замер по легендаркам и мификам: связь показанной мощи с долей
 * побед была −0.24, то есть ОТРИЦАТЕЛЬНОЙ — герой с бо́льшим числом в витрине
 * чаще проигрывал. Живые примеры: Crimson Throne Queen 14-я по мощи и 1-я по
 * бою, Dragonblood Warden последний по мощи и четвёртый по бою.
 *
 * Прибавка ДОЛЕВАЯ, а не постоянная. Постоянная ломала кривую башни: на слабых
 * монстрах низких этажей она весила больше самих характеристик и давала скачки
 * сложности в полтора раза между соседними этажами.
 *
 * Веса подобраны по той же связи: с ними она поднимается с 0.11 до 0.51.
 * Поведения весят много осознанно — замер показал, что щит, провокация и
 * оглушение решают бой сильнее процентов урона: четыре легендарных танка с
 * почти равными характеристиками давали от 5% до 51% побед именно из-за набора.
 *
 * Побочный и желанный итог: мощь у всех вырастает примерно на 83%, потому что
 * раньше половина силы героя в витрине просто не считалась.
 */
const SKILL_POWER_DAMAGE = 0.02;    // доля за каждые 100% урона навыков
const SKILL_POWER_HEAL = 0.20;      // доля за каждые 100% лечения
const SKILL_POWER_BEHAVIOR = 0.10;  // доля за каждое поведение (щит, провокация, оглушение…)
const SKILL_POWER_HIT_CAP = Infinity; // 2.0.19: потолка урона навыка больше нет — в мощь идёт всё
const SKILL_POWER_HEAL_CAP = 70;    // тот же потолок, что у лечения в бою

/** Во сколько раз набор навыков увеличивает мощь героя (0 — навыков нет). */
function skillsPowerFactor(f) {
  const list = f.skills || [];
  if (!list.length) return 0;
  let dmg = 0;
  let heal = 0;
  let behaviors = 0;
  for (const sk of list) {
    // 1.9.73 (решение владельца): уровень навыка в мощь НЕ входит намеренно —
    // это скрытая сила. Прокачавший навыки бьёт на четверть больнее (замер:
    // 105 224 → 131 210 урона за десять раундов), а число мощи остаётся
    // прежним, и соперник по арене подбирается по старому. Взамен окно
    // прокачки показывает конкретные проценты навыка (effDamagePct), чтобы
    // игрок видел, за что платит.
    dmg += Math.min(SKILL_POWER_HIT_CAP, Number(sk.damagePct) || 0);
    heal += Math.min(SKILL_POWER_HEAL_CAP, Number(sk.healPct) || 0);
    for (const v of Object.values(sk.behavior || {})) {
      // Поведение считается, только если оно включено: в каталоге есть
      // намеренно выключенные (false) — они силы не дают.
      if (v === true || (v && typeof v === 'object')) behaviors += 1;
    }
  }
  // Урон навыка усилен редкостью в бою (RARITY_SKILL_MULT) — тем же множителем
  // усиливаем его вклад в мощь, иначе оценка недосчитывает высокоредких бойцов,
  // и нормализация PvE (towerTargetPower) не масштабирует их к цели → стена на
  // босс-этажах. Как rarityStatBoost для статов: мощь = реальная сила.
  const rm = skillRarityMult(f.rarity);
  return (dmg / 100) * SKILL_POWER_DAMAGE * rm
    + (heal / 100) * SKILL_POWER_HEAL
    + behaviors * SKILL_POWER_BEHAVIOR;
}

function estimateBattlerPower(f) {
  const s = f.stats || {};
  // 1.9.67 (находка аудита BALANCE_AUDIT §5.1): ролевые веса 1.9.66 применили
  // только в hero-power.js, а ЭТОТ путь остался на str×2.2 для всех. У мага и
  // лекаря получалось два разных числа мощи: разбивка в профиле по новой шкале,
  // а паспорт, лидерборды, подбор соперников и норма мирового босса — по старой.
  // Правило выбора основного стата берём из hero-power, чтобы копии не разошлись
  // снова: у мага и лекаря он int, у остальных str — ровно как в baseDamage.
  const usesInt = powerUsesInt(s, f.role);
  const primary = usesInt ? (s.int || 0) : (s.str || 0);
  const secondary = usesInt ? (s.str || 0) : (s.int || 0);
  // Живучесть сверх эталона (2.1.x): казармы, замок, строка «Здоровье», стихия,
  // строй, черты мификов. Раньше мощь читала только sta, а maxHp не видела
  // вовсе — прибавки HP бой выигрывали, а в числе мощи не появлялись. Лишнее HP
  // переводится в «эквивалент sta» (powerHpPerSta — боевое HP за единицу sta).
  // Эталон ставит heroToBattler; у врагов PvE его нет — их мощь не меняется.
  const hpExtraSta = (f.powerRefHp > 0 && f.powerHpPerSta > 0 && f.maxHp > 0)
    ? Math.max(-0.5 * (s.sta || 0), (f.maxHp - f.powerRefHp) / f.powerHpPerSta)
    : 0;
  const statCore = primary * 2.2
    + secondary * 1.4
    + ((s.sta || 0) + hpExtraSta) * 1.0
    + (s.agi || 0) * 0.9
    + (s.acc || 0) * 1.0;
  const core = statCore * (1 + skillsPowerFactor(f));
  const bonus = (f.statBonuses?.defensePct || 0) * 400
    + (f.critChanceBonus || 0) * 200
    + (f.equipSpecials?.attackSpeed || 0) * 150
    + (f.equipSpecials?.critDamage || 0) * 120
    + (f.equipSpecials?.finalDamage || 0) * 180
    + (f.equipSpecials?.damageAbsorb || 0) * 150
    + ((f.synergyBonus || 0) / 100) * 300;
  return Math.round(core + bonus);
}

function emptySideCombatStats() {
  return {
    directDamage: 0,
    damageTaken: 0,
    healing: 0,
    dotDamage: 0,
    dodges: 0,
    crits: 0,
    attacks: 0,
    skillUses: {},
    statusTicks: 0,
  };
}

function buildCombatReport(result) {
  const log = result.log || [];
  const aNames = new Set((result.teamAResult || []).map((h) => h.name));
  const sideOf = (name) => (aNames.has(name) ? 'A' : 'B');

  const sides = { A: emptySideCombatStats(), B: emptySideCombatStats() };
  const byActionType = {};

  log.forEach((e) => {
    if (e.actionType) byActionType[e.actionType] = (byActionType[e.actionType] || 0) + 1;

    // Додж-запись несёт actionType исходной атаки (фронт показывает «через ульту/площадь»),
    // поэтому считаем уклонения по kind, а не по actionType.
    if (e.kind === 'dodge') {
      sides[sideOf(e.target)].dodges += 1;
      return;
    }
    if (e.actionType === 'status_tick') {
      const tgtSide = sideOf(e.target);
      if (e.damage > 0) sides[tgtSide].dotDamage += e.damage;
      else if (e.damage < 0) sides[tgtSide].healing += -e.damage;
      sides[tgtSide].statusTicks += 1;
      return;
    }

    const atkSide = sideOf(e.attacker);
    const tgtSide = atkSide === 'A' ? 'B' : 'A';
    if (e.damage > 0) {
      sides[atkSide].directDamage += e.damage;
      sides[tgtSide].damageTaken += e.damage;
      if (e.kind === 'crit') sides[atkSide].crits += 1;
      if (e.skillName && e.skillName !== 'Доп. удар') {
        sides[atkSide].skillUses[e.skillName] = (sides[atkSide].skillUses[e.skillName] || 0) + 1;
      } else {
        sides[atkSide].attacks += 1;
      }
    } else if (e.damage < 0) {
      sides[atkSide].healing += -e.damage;
    }
  });

  const contribution = (sideStats, powerRating) => ({
    ...sideStats,
    estimatedCombatValue: Math.round(sideStats.directDamage + sideStats.dotDamage + sideStats.healing * 0.5),
    powerRating,
  });

  return {
    winner: result.winner,
    powerA: result.powerA,
    powerB: result.powerB,
    teamAResult: result.teamAResult,
    teamBResult: result.teamBResult,
    sides,
    byActionType,
    totalRounds: log.reduce((m, e) => Math.max(m, e.round || 0), 0),
    contributions: {
      A: contribution(sides.A, result.powerA),
      B: contribution(sides.B, result.powerB),
    },
  };
}

function expireStatuses(fighters, currentRound) {
  fighters.forEach((f) => {
    if (f.statuses) f.statuses = f.statuses.filter(
      (s) => (CC_SKIP_TURN.has(s.type) && (s.remainingSkips || 0) > 0) || s.expiresRound > currentRound,
    );
  });
}

/**
 * Первый раунд — только обычные удары (1.9.61, решение владельца).
 *
 * Раньше бой мог начаться с ультимейта или связки навыков, и исход решался
 * до того, как игрок вообще что-то увидел. Со второго раунда навыки доступны
 * как обычно. Правило общее для всех — и для героев, и для монстров.
 */
const SKILLS_FROM_ROUND = 2;

/**
 * СУПЕР-НАВЫК (слот 3) — не раньше четвёртого раунда (решение владельца).
 *
 * Замер до правки: супер срабатывал в РАУНДЕ 2 в 100% боёв — то есть при
 * первой же возможности, сразу после снятия запрета на навыки. Бой начинался
 * с самого сильного удара, и первые раунды не значили ничего.
 *
 * Почему гейт именно на слоте 3: ярость-ульта в chooseAction висит на слоте 4,
 * но активного слота 4 нет НИ У ОДНОГО из 54 героев нового ростера — там
 * пассивка, а она из выбора действия отфильтрована. Значит фактический «супер»
 * у всех — слот 3 (открывается на 5 уровне, самый большой процент урона,
 * перезарядка 4). Правило общее для героев и для боссов: chooseAction один
 * на всех.
 */
const SUPER_SLOT = 3;
const SUPER_FROM_ROUND = 4;

function chooseAction(attacker, options = {}, rng = Math.random) {
  const { skillsBlocked = false, round = SKILLS_FROM_ROUND } = options;
  if (skillsBlocked || round < SKILLS_FROM_ROUND) return { type: 'attack', skill: null };

  // Пассивные навыки в выбор действия НЕ попадают: они работают весь бой
  // множителем статов (см. applyPassives), и тратить на них ход нельзя —
  // иначе боец «использовал бы» пассивку вместо удара (2.0.10).
  const skills = (attacker.skills || []).filter((s) => !s?.passive);
  const lvl = attacker.level || 1;
  const s4 = skills.find(s => s.slot === 4);
  const s3 = skills.find(s => s.slot === 3);
  const s2 = skills.find(s => s.slot === 2);
  const s1 = skills.find(s => s.slot === 1);

  if (s4 && lvl >= (s4.unlockLevel || 40) && (attacker.rage || 0) >= RAGE_MAX) {
    attacker.rage = 0;
    const s4Type = classifySkillAction(s4, 'ultimate');
    // Slot-4 is the rage ultimate: keep buff/support/hybrid paths, force offensive (incl. AoE) to ultimate.
    if (s4Type === 'buff') return { type: 'buff', skill: s4 };
    if (s4Type === 'support') return { type: 'support', skill: s4 };
    if (s4Type === 'hybrid') return { type: 'hybrid', skill: s4 };
    return { type: 'ultimate', skill: s4 };
  }
  if (!s4 && (attacker.rage || 0) >= RAGE_MAX) {
    attacker.rage = 0;
    return { type: 'rage_power', skill: null };
  }
  // 2.0.19 (решение владельца: «навыки должны срабатывать каждый раз после
  // перезарядки»). Раньше готовый навык брался с шансом 30–40% за ход, и
  // перезарядка почти ничего не значила: замер показал 0.98 срабатывания за
  // бой при перезарядке в четыре хода — навык молчал целыми боями, а игрок не
  // мог понять, почему. Теперь готов — значит применяется.
  //
  // ОЧЕРЁДНОСТЬ. Прежний жёсткий порядок «слот 3 → 2 → 1» на живом герое
  // оставлял первый навык мёртвым: замер на Velvet Hellblade за 30 раундов —
  // слот 3 сработал 13 раз, слот 2 двадцать, а слот 1 не сработал НИ РАЗУ,
  // потому что старшие слоты перехватывали каждый ход. Прокачка первого навыка
  // была выброшенными ресурсами. Теперь среди готовых выбирается тот, что
  // дольше всех не применялся: очередь доходит до каждого, а порядок остаётся
  // предсказуемым (при равенстве — старший слот).
  //
  // rng остаётся в сигнатуре: он нужен вызывающему коду и другим веткам, а
  // выкидывать параметр — ломать совместимость ради экономии строки.
  const ready = [
    { slot: 3, skill: s3, unlock: 30, fallbackCd: 5, kind: 'power' },
    { slot: 2, skill: s2, unlock: 20, fallbackCd: 4, kind: 'aoe' },
    { slot: 1, skill: s1, unlock: 10, fallbackCd: 3, kind: 'power' },
  ].filter((e) => e.skill && lvl >= (e.skill.unlockLevel || e.unlock) && (attacker.cds[e.slot] || 0) === 0
    && !(e.slot === SUPER_SLOT && round < SUPER_FROM_ROUND));

  if (ready.length) {
    if (!attacker.skillLastUsed) attacker.skillLastUsed = {};
    // При РАВЕНСТВЕ очереди вперёд идёт бьющий навык, и только потом
    // поддержка (2.1.x). С переносом утилити во второй слот (лечение, щит,
    // снятие дебаффов у каждого героя) прежний тай-брейк «старший слот»
    // открывал бой поддержкой: в первом же ходу все навыки «ни разу не
    // применялись», и выбор падал на утилити. В коротких боях герой так и
    // умирал, не ударив ни разу ни одним навыком — замер на кастере DoT
    // против мирового босса: 10 боёв, 10 применений поддержки, ноль ударных.
    const dealsDamage = (e) => Number(e.skill?.damagePct || 0) > 0;
    const pick = ready.reduce((best, e) => {
      const a = attacker.skillLastUsed[e.slot] ?? -Infinity;   // ни разу — вперёд очереди
      const b = attacker.skillLastUsed[best.slot] ?? -Infinity;
      if (a !== b) return a < b ? e : best;
      if (dealsDamage(e) !== dealsDamage(best)) return dealsDamage(e) ? e : best;
      return e.slot > best.slot ? e : best;
    }, ready[0]);
    attacker.cds[pick.slot] = skillCooldownRounds(pick.skill, pick.fallbackCd, attacker);
    attacker.skillLastUsed[pick.slot] = round;
    return { type: classifySkillAction(pick.skill, pick.kind), skill: pick.skill };
  }
  return { type: 'attack', skill: null };
}

/**
 * Перезарядка навыка — НЕ МЕНЬШЕ ДВУХ раундов (1.9.61, решение владельца).
 *
 * Навык, срабатывающий каждый раунд, перестаёт быть навыком: замер показал, что
 * весь разрыв между легендарными танками (51% против 5% побед) держался именно
 * на перезарядке защитного набора, а не на характеристиках. Нижняя граница
 * убирает этот перекос в принципе, а не у отдельных героев.
 */
const MIN_SKILL_COOLDOWN = 2;

function skillCooldownRounds(skill, fallback = 0, caster = null) {
  // Третий уровень укорачивает перезарядку на ход (2.0.19). При базе 4 хода это
  // +33% к тому, как часто навык вообще случается, — прибавка, которую нельзя
  // купить снаряжением. Нижняя граница в два раунда остаётся неприкосновенной.
  // Седьмой уровень — ещё один ход (2.1.x): всего −2, пол в два раунда тот же.
  const cut = (hasSkillPerk(caster, skill, SKILL_COOLDOWN_LEVEL) ? 1 : 0)
    + (hasSkillPerk(caster, skill, SKILL_COOLDOWN2_LEVEL) ? 1 : 0);
  const raw = Number(skill?.cooldown);
  if (!Number.isFinite(raw) || raw < 0) return Math.max(MIN_SKILL_COOLDOWN, fallback - cut);
  return Math.max(MIN_SKILL_COOLDOWN, Math.round(raw) - cut);
}

/**
 * Множитель урона навыка: 300% в каталоге = ×3 к обычному удару.
 *
 * 2.0.19 (решение владельца: «потолка быть не должно»). Раньше значение
 * зажималось на ×4.5, и навык с 600% в описании бил как 450% — карточка
 * обещала одно, бой считал другое. Нижняя граница 0.1 осталась: она страхует
 * от опечатки вроде damagePct: 0.5, из-за которой навык не наносил бы урона.
 */
function skillDamageMultiplier(skill, fallback, attacker = null) {
  const rm = attacker ? skillRarityMult(attacker.rarity) : 1;
  const rawPct = Number(skill?.damagePct);
  if (!Number.isFinite(rawPct) || rawPct <= 0) return fallback * rm;
  return Math.max(0.1, rawPct / 100) * rm;
}

function skillHealMultiplier(skill, fallback) {
  const rawPct = Number(skill?.healPct);
  if (!Number.isFinite(rawPct) || rawPct <= 0) return fallback;
  return Math.max(0.02, Math.min(0.7, rawPct / 100));
}

function skillHasDamage(skill) {
  return Number(skill?.damagePct || 0) > 0;
}

function skillHasHeal(skill) {
  return Number(skill?.healPct || 0) > 0;
}

const NEGATIVE_STATUSES = new Set([
  'dot', 'anti_heal', 'stun', 'freeze', 'silence', 'blind', 'curse', 'mark',
  'burn', 'poison', 'slow', 'bleed', 'wither', 'expose',
]);
const TEAM_ALLY_RE = /ally|allies|союз|отряд|team|party|всех/i;

function applyUtilityBuffEffects(caster, allies, skill, round, enemies = []) {
  const behavior = resolveSkillBehavior(skill);
  let power = skillLevelScale(skill, SKILL_STEP_HERO);
  const duration = Math.max(1, Number(skill?.durationTurns) || 2);
  // Усиленная защита на низком HP (Unbreakable Core): «последний рубеж» —
  // щиты/баффы кастера сильнее, когда он уже при смерти.
  const guardBelow = behavior.guardBelow;
  if (guardBelow && caster.maxHp > 0) {
    const thr = Math.max(0, Math.min(0.9, Number(guardBelow.threshold) || 0));
    if (caster.curHp / caster.maxHp <= thr) {
      power = Math.min(2.5, power * Math.min(2, Number(guardBelow.powerMult) || 1));
    }
  }
  const liveAllies = allies.filter((f) => f.curHp > 0);
  const text = `${skill?.name || ''} ${skill?.desc || ''}`;
  const teamWide = behavior.teamHeal || TEAM_ALLY_RE.test(text);

  // КОМАНДИР (2.1.x): его баффы уходят на ВЕСЬ отряд. Танки и саппорты вместо
  // этого баффают себя И командира — «кормят» лидера. Прочие атакующие (не
  // командир) баффают по обычному правилу навыка. Хил у саппортов идёт другим
  // путём (applySupportHeal) и остаётся командным — здесь только атака/защита.
  const commander = liveAllies.find((f) => f.isCommander)
    || allies.find((f) => f.isCommander) || null;
  let targets;
  if (caster.isCommander) {
    targets = liveAllies.length ? liveAllies : [caster];
  } else if (isSupportRole(caster.role)) {
    targets = commander && commander !== caster && commander.curHp > 0
      ? [caster, commander]
      : [caster];
  } else if (behavior.allyTwo) {
    // battle-arena allyTwo: два союзника с минимальным HP (щит/хил по двоим).
    targets = [...liveAllies].sort((a, b) => (a.curHp / a.maxHp) - (b.curHp / b.maxHp)).slice(0, 2);
  } else {
    targets = teamWide && liveAllies.length ? liveAllies : [caster];
  }

  const applied = [];
  // applied несёт combatantId цели: фронт вешает/снимает иконки статусов по id,
  // а не по имени (PvP-зеркалки и одноимённые юниты).
  const track = (entry, fighter) => {
    applied.push({ ...entry, targetId: fighter.combatantId, targetSide: fighter.side });
  };
  for (const t of targets) {
    if (behavior.buffDef || behavior.shield) {
      applyStatusToTarget(t, 'shield', duration, round, power);
      track({ type: 'shield', target: t.name, duration }, t);
    }
    if (behavior.buffAtk) {
      applyStatusToTarget(t, 'buff', duration, round, power);
      track({ type: 'buff', target: t.name, duration }, t);
    }
    if (behavior.buffCrit) {
      applyStatusToTarget(t, 'buff_crit', duration, round, power);
      applyStatusToTarget(t, 'buff', duration, round, Math.max(0.8, power * 0.85));
      track({ type: 'buff_crit', target: t.name, duration }, t);
    }
    if (behavior.buffEvasion) {
      applyStatusToTarget(t, 'evasion', duration, round, power);
      track({ type: 'evasion', target: t.name, duration }, t);
    }
    // Ускорение (2.0.5): навыки вида «raises own SPD» / «grants SPD to allies»
    // раньше не делали НИЧЕГО — статуса скорости в движке не было.
    if (behavior.haste) {
      applyStatusToTarget(t, 'haste', duration, round, power);
      track({ type: 'haste', target: t.name, duration }, t);
    }
    if (behavior.regen) {
      applyStatusToTarget(t, 'regen', duration, round, power);
      track({ type: 'regen', target: t.name, duration }, t);
    }
    // battle-arena: союзные статусы — крепость (меньше входящего урона),
    // иммунитет к контролю, вампиризм (хил от наносимого урона).
    if (behavior.fortify) {
      applyStatusToTarget(t, 'fortify', duration, round, power);
      track({ type: 'fortify', target: t.name, duration }, t);
    }
    if (behavior.immune) {
      applyStatusToTarget(t, 'immune', duration, round, power);
      track({ type: 'immune', target: t.name, duration }, t);
    }
    if (behavior.vamp) {
      applyStatusToTarget(t, 'vamp', duration, round, power);
      track({ type: 'vamp', target: t.name, duration }, t);
    }
    if (behavior.reflect) {
      // Шипы — бафф (НЕ негативный статус): отражение считается в pushHit
      const refDur = Math.max(1, Math.round(Number(behavior.reflect.duration) || duration));
      const refPow = Math.max(0.5, Math.min(2.5, Number(behavior.reflect.power) || 1));
      applyStatusToTarget(t, 'thorns', refDur, round, refPow);
      track({ type: 'thorns', target: t.name, duration: refDur }, t);
    }
    if (behavior.cleanse) {
      t.statuses = (t.statuses || []).filter((s) => !NEGATIVE_STATUSES.has(s.type));
      track({ type: 'cleanse', target: t.name, duration: 0 }, t);
    }
  }
  if (behavior.taunt) {
    applyStatusToTarget(caster, 'taunt', duration, round, 1);
    track({ type: 'taunt', target: caster.name, duration }, caster);
  }
  // Добровольный self-debuff (Infernal Pact: ATK up ценой DEF down) — curse на
  // кастера, а не на врага: «DEF down» в описании относится к себе.
  if (behavior.selfCurse) {
    applyStatusToTarget(caster, 'curse', duration, round, 1);
    track({ type: 'curse', target: caster.name, duration }, caster);
  }

  // Debuffs from utility skills target enemies, not allies
  const liveEnemies = (enemies || []).filter((e) => e.curHp > 0);
  const aoeDebuff = /all\s+enem|delays?\s+all\s+enem/i.test(text) && (behavior.stun || behavior.slow || behavior.freeze);
  if (liveEnemies.length && (behavior.slow || behavior.silence || behavior.mark || behavior.antiHeal || behavior.curse || behavior.blind || behavior.stun || behavior.freeze || behavior.bleed || behavior.wither || behavior.expose || behavior.dispel)) {
    const foes = aoeDebuff
      ? liveEnemies
      : [liveEnemies.reduce((best, e) =>
        ((e.curHp / e.maxHp) < (best.curHp / best.maxHp) ? e : best), liveEnemies[0])];
    for (const foe of foes) {
      if (behavior.slow) {
        applyStatusToTarget(foe, 'slow', duration, round, power);
        track({ type: 'slow', target: foe.name, duration }, foe);
      }
      if (behavior.stun) {
        const stunDur = ccDurationTurns(Number(skill?.durationTurns) || 1, skill);
        applyStatusToTarget(foe, 'stun', stunDur, round, 1);
        track({ type: 'stun', target: foe.name, duration: stunDur }, foe);
      }
      if (behavior.freeze) {
        // Action-gauge freeze is brief; paired slow may use the full durationTurns.
        const freezeDur = behavior.slow
          ? ccDurationTurns(1, skill)
          : ccDurationTurns(Math.min(2, duration), skill);
        applyStatusToTarget(foe, 'freeze', freezeDur, round, 1);
        track({ type: 'freeze', target: foe.name, duration: freezeDur }, foe);
      }
      if (behavior.silence) {
        const silenceDur = ccDurationTurns(duration, skill);
        applyStatusToTarget(foe, 'silence', silenceDur, round, power);
        track({ type: 'silence', target: foe.name, duration: silenceDur }, foe);
      }
      if (behavior.blind) {
        applyStatusToTarget(foe, 'blind', Math.max(1, duration), round, power);
        track({ type: 'blind', target: foe.name, duration: Math.max(1, duration) }, foe);
      }
      if (behavior.mark) {
        applyStatusToTarget(foe, 'mark', Math.max(2, duration), round, power);
        track({ type: 'mark', target: foe.name, duration: Math.max(2, duration) }, foe);
      }
      if (behavior.antiHeal) {
        applyStatusToTarget(foe, 'anti_heal', Math.max(2, duration), round, power);
        track({ type: 'anti_heal', target: foe.name, duration: Math.max(2, duration) }, foe);
      }
      if (behavior.curse) {
        applyStatusToTarget(foe, 'curse', duration, round, power);
        track({ type: 'curse', target: foe.name, duration }, foe);
      }
      // battle-arena: кровотечение, иссушение, уязвимость — утилитарные дебаффы.
      if (behavior.bleed) {
        applyStatusToTarget(foe, 'bleed', duration, round, power);
        track({ type: 'bleed', target: foe.name, duration }, foe);
      }
      if (behavior.wither) {
        applyStatusToTarget(foe, 'wither', Math.max(2, duration), round, power);
        track({ type: 'wither', target: foe.name, duration: Math.max(2, duration) }, foe);
      }
      if (behavior.expose) {
        applyStatusToTarget(foe, 'expose', duration, round, power);
        track({ type: 'expose', target: foe.name, duration }, foe);
      }
      // battle-arena dispel: снятие ПОЛОЖИТЕЛЬНЫХ статусов с врагов (зеркало
      // cleanse для союзников — тот оставляет только негативные).
      if (behavior.dispel) {
        foe.statuses = (foe.statuses || []).filter((s) => NEGATIVE_STATUSES.has(s.type));
        track({ type: 'dispel', target: foe.name, duration: 0 }, foe);
      }
    }
  }

  if (!applied.length) {
    applyStatusToTarget(caster, 'buff', duration, round, power);
    applied.push({ type: 'buff', target: caster.name, duration });
  }
  return { targets, duration, power, applied };
}

function supportHealFactor(fighter, allies) {
  const live = allies.filter((f) => f.curHp > 0).length;
  const teamScale = Math.min(1, 0.52 + live * 0.16);
  // Интеллект лекаря — множитель силы лечения (2.0.11). Раньше лечение зависело
  // только от ЕГО ЖЕ здоровья, и качать интеллект лекарю было незачем.
  return teamScale * (fighter.healMult || 1) * intHealFactor(fighter);
}

// 1.9.13 (жалоба владельца: «улучшаются за алмазы, а процентов добавляется мало»).
// Навык игрока качается до 5 уровня, и при шаге 2–3.5% максимум давал +10–17% —
// апгрейд за алмазы не ощущался вообще, а у навыков без урона (замедление,
// молчание) не менялось ни одно видимое число.
//
// Шаг игрока поднят до +8% за уровень (уровень 5 = +40%), но у МОНСТРОВ «уровень
// навыка» производный от этажа (до 40, см. pve-monsters), и тот же шаг раздул бы
// им силу статусов в разы. Поэтому берём МАКСИМУМ из двух дорожек: крупный шаг
// работает на первых пяти уровнях (потолок игрока), а дальше действует прежняя
// линейная кривая монстров — их баланс не двигается.
const SKILL_MAX_LEVEL = 10;
/**
 * 2.0.19. Уровни навыка перестали быть одинаковыми ступеньками «+процент».
 *
 * Замер показал структурную проблему: урон навыка считается от статов, поэтому
 * прибавка к статам усиливает ВСЕ навыки сразу, а прокачка — только один. Пока
 * снаряжение даёт кратный прирост статов, никакой множитель навыка его не
 * догонит (навыки 5 уровня против статов +50% — 15% побед).
 *
 * Так это решают игры жанра: Epic Seven и Summoners War дают на средних узлах
 * «−1 ход перезарядки», Watcher of Realms на последних — «+1 цель». Это то,
 * что снаряжение не покупает ни за какие деньги, потому что оно не про числа.
 *
 * Раскладка уровней:
 *   1, 2, 4 — сила навыка (+40% каждый, итого +120% против прежних +125%);
 *   3       — перезарядка короче на ход;
 *   5       — одиночный удар задевает вторую цель, а эффекты навыка
 *             срабатывают гарантированно.
 */
// 2.1.x (решение владельца): урон растёт и ЗА пятым уровнем. Раньше силовых
// ступеней было три — с 4-го процент замирал, и уровни 6–10 покупались впустую.
// Зеркало frontend/src/utils/skillStats.js.
const SKILL_DAMAGE_LEVELS = [1, 2, 4, 6, 8, 10];
/** Потолок силовой шкалы. Поднят с 2.5 — иначе он съедал новые ступени. */
const SKILL_DAMAGE_CAP_MULT = 3.4;
/**
 * Потолок ГЛУБОКОЙ кривой (монстры: level = floor/2 до 40) остался прежним.
 * Он не должен ехать за геройским: подъём 2.5 → 3.4 задумывался для прокачки
 * игрока, а не для сложности PvE. Сегодня разницы не видно (на 40 уровне выходит
 * 2.2, ниже обоих потолков), но потолок — про то, что будет при следующем
 * расширении этажей, а не про то, что упирается сейчас.
 */
const SKILL_DEEP_CAP_MULT = 2.5;
/** Сколько «силовых» ступеней пройдено к этому уровню навыка. */
function skillDamageSteps(level) {
  return SKILL_DAMAGE_LEVELS.filter((l) => l <= level).length;
}
/**
 * Ступени 3 и 5 — привилегия ПРОКАЧКИ, а не всякого, у кого высокий «уровень
 * навыка». У монстров он производный от этажа и на F10 равен как раз пяти:
 * без этой проверки враги получали и вторую цель, и пробитие сопротивления —
 * замер показал F10 53% побед вместо коридора 75–90%.
 */
function hasSkillPerk(fighter, skill, level) {
  if (String(fighter?.unitType || '') === 'monster' || fighter?.isBoss) return false;
  const lv = Number(skill?.level) || 0;
  return lv >= level && lv <= SKILL_MAX_LEVEL;
}
const SKILL_COOLDOWN_LEVEL = 3;  // с этого уровня перезарядка короче на ход
const SKILL_SPLASH_LEVEL = 5;    // с этого — одиночный удар бьёт вторую цель
// 2.1.x (жалоба «уровни 7 и 9 берут кристаллы и ничего не дают»): верхние
// нечётные уровни повторяют перки нижних — процентом их не платим (урон растёт
// на 6/8/10), а поведением навыка, которое снаряжение не покупает.
const SKILL_COOLDOWN2_LEVEL = 7; // перезарядка короче ещё на ход (всего −2, не ниже 2)
const SKILL_SPLASH2_LEVEL = 9;   // рикошет задевает и третью цель
// Перк, которому некуда сработать (2.1.x, аудит боя). У навыка с перезарядкой 2
// «−1 ход» упирается в пол MIN_SKILL_COOLDOWN, у площадного «+цель» целей не
// добавляет — на главных навыках 4 уровня из 10 брали кристаллы впустую. Такой
// уровень платит +10% к ПРЯМОМУ урону навыка. Только героям (как и сами перки).
const DEAD_PERK_DAMAGE_BONUS = 0.10;
/** Сколько перков навыка на его уровне не могут сработать (0–4). */
function deadPerkCount(skill) {
  const lv = Number(skill?.level) || 0;
  if (lv < SKILL_COOLDOWN_LEVEL || lv > SKILL_MAX_LEVEL) return 0;
  if (!(Number(skill?.damagePct) > 0)) return 0;
  const cd = Math.round(Number(skill?.cooldown) || 0);
  const area = isAoeSkill(skill);
  let n = 0;
  if (lv >= SKILL_COOLDOWN_LEVEL && cd - 1 < MIN_SKILL_COOLDOWN) n += 1;
  if (lv >= SKILL_COOLDOWN2_LEVEL && cd - 2 < MIN_SKILL_COOLDOWN) n += 1;
  if (lv >= SKILL_SPLASH_LEVEL && area) n += 1;
  if (lv >= SKILL_SPLASH2_LEVEL && area) n += 1;
  return n;
}
function deadPerkDamageMult(fighter, skill) {
  if (String(fighter?.unitType || '') === 'monster' || fighter?.isBoss) return 1;
  return 1 + DEAD_PERK_DAMAGE_BONUS * deadPerkCount(skill);
}
// 2.0.19 (ТЗ владельца: «навыки должны быть на первом месте»). Замер до правки:
// полная прокачка навыков (1→5) проигрывала простому +20% к статам — 38.7%
// побед. Причина в том, что урон навыка и так считается от статов, поэтому
// прибавка к статам усиливает ВСЕ навыки сразу, а прокачка — только один.
// Шаг поднят с 0.08 до 0.25: навык 5 уровня даёт +125% силы вместо +40%.
const SKILL_STEP_HERO = 0.40;  // сила эффекта и урон, за СИЛОВУЮ ступень
const SKILL_STEP_SOFT = 0.05;  // хил и длительность — растут мягче
const SKILL_STEP_DEEP = 0.03;  // прежний шаг: «уровни» монстров выше пятого

function skillLevelScale(skill, perLevel = SKILL_STEP_HERO, cap = SKILL_DAMAGE_CAP_MULT) {
  const lv = Math.max(0, skill?.level || 0);
  // Две РАЗДЕЛЬНЫЕ дорожки, а не максимум из двух. Пока шаг игрока был мелким
  // (0.08), максимум работал правильно: на уровнях выше пятого перевешивала
  // кривая монстров. С шагом 0.25 геройская часть стала перебивать её и на
  // глубоких этажах — враг с «уровнем навыка 14» получал ×2.25 вместо ×1.42,
  // то есть сложность PvE уезжала там, где её никто не трогал.
  // Ступени (1/2/4) — только у СИЛОВОЙ ветки: там уровни 3 и 5 платят не
  // процентом, а перезарядкой и второй целью. Длительность контроля и лечение
  // растут по-прежнему ровно, иначе «стан на 5 уровне» перестал бы удлиняться
  // и прокачка контролёров молча обесценилась бы.
  const steps = perLevel === SKILL_STEP_HERO ? skillDamageSteps(lv) : Math.min(lv, SKILL_MAX_LEVEL);
  if (lv <= SKILL_MAX_LEVEL) return Math.min(cap, 1 + perLevel * steps);
  return Math.min(Math.min(cap, SKILL_DEEP_CAP_MULT), 1 + SKILL_STEP_DEEP * lv);
}

// 1.9.60 (заказ владельца: «все навыки должны иметь числовые значения для
// прокачки, а тем, кто замедляет/глушит, — придумать, что меняется при
// улучшении»). До этого у контроля росла только сила slow/mark/curse, а стан,
// молчание и анти-хил за 5 уровней не меняли ни одного числа.
//
// Рост CC по уровню навыка — две дорожки:
//  1) СИЛА эффекта (slow, blind, mark, curse, anti_heal): power ×=
//     skillLevelScale(skill, SKILL_STEP_HERO) — кривая урона (+8%/ур, ×1.4 на
//     5 ур). Сила читается в бою: slow −18%×pow к скорости и −10%×pow к урону,
//     blind +14%×pow к промаху, mark +12%×pow к урону по цели (кап 35%), curse
//     +10%×pow (кап 25%), anti_heal режет лечение на 55%×pow (пол 15%).
//  2) ДЛИТЕЛЬНОСТЬ (stun, freeze, silence): round(base × шкала), шкала =
//     skillLevelScale(skill, CC_STEP_DURATION, CC_DURATION_CAP). Шаг 10%, а не
//     мягкие 5%: раунды целые, и при +5% одноходовый стан (round(1×1.25)=1)
//     не вырос бы никогда — а рост «глушащих» навыков и был заказан. Итог:
//     база 1 → 2 хода на 5 ур, база 2 → 3 хода с 3 ур, база 3 → 4 хода со
//     2 ур. Потолок ×1.5 держит глубокие «уровни» монстров (skillLevelScale
//     берёт их прежнюю кривую, геройская часть обрезана пятым уровнем).
const CC_STEP_DURATION = 0.10; // длительность контроля, за уровень игрока
const CC_DURATION_CAP = 1.5;   // потолок роста длительности контроля

/** Длительность duration-CC с учётом уровня навыка (в ходах, минимум 1). */
function ccDurationTurns(baseTurns, skill) {
  const base = Math.max(1, Math.round(Number(baseTurns) || 1));
  return Math.max(1, Math.round(base * skillLevelScale(skill, CC_STEP_DURATION, CC_DURATION_CAP)));
}

/**
 * Множитель лечения под анти-хилом. Базово лечение режется на 55% (×0.45);
 * с ростом силы статуса (уровень навыка) режется сильнее. Пол 0.15: лечение
 * не обнуляется полностью даже на максимальной силе.
 */
function antiHealFactor(fighter, currentRound) {
  const pow = statusPower(fighter, 'anti_heal', currentRound);
  const factor = pow <= 0 ? 1 : Math.max(0.15, 1 - 0.55 * pow);
  // wither (battle-arena): цель получает меньше исцеления (−60% за единицу
  // силы статуса). Берётся худший из двух анти-хилов.
  const witherPow = statusPower(fighter, 'wither', currentRound);
  if (witherPow <= 0) return factor;
  return Math.min(factor, Math.max(0.1, 1 - 0.6 * witherPow));
}

function tickCooldowns(fighter) {
  for (const k of [1, 2, 3, 4]) {
    if (fighter.cds[k] > 0) fighter.cds[k] -= 1;
  }
}

/**
 * Версия формата лога боя. Поднимать, когда клиентский реплей
 * (frontend/public/arena/engine.js, ENGINE_LOG_VERSION) без обновления покажет
 * новый лог неверно: новое обязательное поле, смена смысла существующего.
 * Необязательные новые поля версию не требуют — движок их просто не читает.
 */
const BATTLE_LOG_VERSION = 1;

function simulateBattle(teamA, teamB, focusTargetName = null, options = {}) {
  const rng = createSeededRng(options.seed);
  const useCurrentHp = options.useCurrentHp === true;
  // Ручка выключения защитного процента (defPct, пассивная защита, стат
  // «Защита», BA-ауры). Арена её НЕ использует: routes/battle.js передаёт
  // noDefensePct: false — защита возвращена на арену в 2.0.20 (см. комментарий
  // у вызова). Флаг оставлен для будущих режимов.
  const noDefensePct = options.noDefensePct === true;
  // PvP-бой: включает ролевой буст стат-защиты (2.0.27, только арена). PvE не
  // ставит этот флаг — там защита и сложность прежние.
  const isPvp = options.pvp === true;
  const seasonModifier = options.seasonModifier || null;
  // Явный options.maxRounds = бой с бюджетом урона (боссы, тесты, симуляторы):
  // предел и эскалация прежние. Без него — бой на уничтожение: длинный
  // страховочный предел + усиливающийся sudden death (см. константы выше).
  const explicitMaxRounds = Number.isFinite(Number(options.maxRounds)) && Number(options.maxRounds) > 0
    ? Math.round(Number(options.maxRounds))
    : null;
  const budgetMode = explicitMaxRounds != null;
  const maxRounds = budgetMode
    ? Math.max(1, Math.min(MAX_ROUNDS_HARD_CAP, explicitMaxRounds))
    : ELIMINATION_MAX_ROUNDS;
  const suddenDeathFrom = budgetMode
    ? Math.max(1, maxRounds - 4)
    : SUDDEN_DEATH_FROM_ROUND;
  // Эскалация sudden death в бою на уничтожение: лечение затухает до нуля, а
  // потолок урона за удар поднимается — «вечной» раскладки (хил перекрывает
  // урон) быть не может, и бой обязан кончиться добиванием, а не пределом.
  // В бюджетном режиме обе ручки выключены: урон по боссу не должен съехать.
  const sdStep = () => Math.max(0, round - suddenDeathFrom + 1);
  const sdHealScale = () => (budgetMode || round < suddenDeathFrom ? 1 : Math.max(0, 1 - 0.15 * sdStep()));
  const sdHitCapPct = (basePct) => (budgetMode || round < suddenDeathFrom
    ? basePct
    : Math.min(1, basePct + Math.min(0.5, 0.04 * sdStep())));
  // Запас здоровья этого боя: PvP поднимает его (см. PVP_HP_SCALE), остальные
  // режимы считают как прежде.
  const hpScale = Number(options.hpScale) > 0 ? Number(options.hpScale) : 1;
  // Масштаб эффектов «% от макс. HP» (2.1.x, аудит боя). Лечение навыков,
  // пассивные хилы, реген и DoT считаются от maxHp, который hpScale уже
  // раздул, а прямой урон режется damageScale. На арене (÷10 урона, ×5 HP)
  // лечение шло 192–198% от урона, 80% боёв упирались в предел раундов и
  // решались процентом HP. Множитель возвращает соотношение «урон : лечение :
  // DoT» к тому же, что в PvE (там оба масштаба = 1 и множитель = 1).
  // Вампиризм и шипы считаются от уже уменьшенного урона — их не трогаем.
  const pctHpEffectScale = (Number(options.damageScale) > 0 ? Number(options.damageScale) : DAMAGE_SCALE) / hpScale;
  const prep = (list, side) => list.map((h, index) => ({
    ...h,
    combatantId: `${side}-${h.uid || h.templateId || h.name || 'unit'}-${index}`,
    curHp: Math.max(1, Math.round((useCurrentHp
      ? Math.max(1, Math.min(h.maxHp, Number.isFinite(h.hp) ? Math.round(h.hp) : h.maxHp))
      : Math.max(1, Math.round(h.maxHp || 1))) * hpScale)),
    maxHp: Math.max(1, Math.round((h.maxHp || 1) * hpScale)),
    side,
    // Статы КОПИРУЕМ (2.0.11). Спред выше поверхностный, поэтому боец получал
    // ту же ссылку, что и герой снаружи, — а applyPassives пишет в неё
    // напрямую. Пять боёв подряд одним объектом накручивали силу Морозной
    // Вдовы с 606 до 1067. Живые режимы это не задевало (там боец собирается
    // заново на каждый бой), а вот симуляторы баланса строят отряд ОДИН раз и
    // гоняют сотни боёв — калибровка сложности поехала бы вверх.
    stats: { ...(h.stats || {}) },
    // Делитель урона этого боя (PvP его понижает, см. PVP_DAMAGE_SCALE).
    // Живёт на бойце, а не глобально: иначе два одновременных боя
    // разных режимов затирали бы масштаб друг другу.
    damageScale: Number(options.damageScale) > 0 ? Number(options.damageScale) : DAMAGE_SCALE,
    role: h.role || inferRole(h.stats),
    skills: h.skills || [],
    level: h.level || 1,
    cds: { 1: 0, 2: 0, 3: 0, 4: 0 },
    rage: 0,
    statuses: Array.isArray(h.statuses)
      ? h.statuses
        .filter((s) => s && s.type)
        .map((s) => ({
          type: s.type,
          expiresRound: Number.isFinite(s.expiresRound) ? s.expiresRound : 99,
          power: Math.max(0.5, Math.min(2.5, s.power || 1)),
          // Остаток пропусков контроля переживает пересборку (useCurrentHp-
          // снапшоты): иначе оглушённый в снапшоте боец «оттаивал» мгновенно.
          remainingSkips: Number.isFinite(s.remainingSkips) ? s.remainingSkips : undefined,
          // Кап DoT-тика переживает пересборку статуса (useCurrentHp-снапшоты).
          tickCap: Number.isFinite(s.tickCap) ? s.tickCap : undefined,
        }))
      : [],
    cheatDeathUsed: false,
    mythicTraitKey: h.mythicTraitKey || null,
    voidClockUsed: false,
    abyssalDominionUsed: false,
    skipNextTurn: false,
    // Кэш behavior-флагов уровня бойца (срабатывают вне конкретного навыка),
    // чтобы не дергать resolveSkillBehavior на каждый удар.
    counterOnDodge: (h.skills || []).some((s) => resolveSkillBehavior(s).counterOnDodge),
  }));

  /**
   * ПАССИВНЫЕ НАВЫКИ (2.0.10).
   *
   * До этого все навыки были активными: боец раз в несколько раундов выбирал
   * один из четырёх и бил. Пассивка — навык с `passive: true`: он не занимает
   * ход, не имеет кулдауна и действует весь бой.
   *
   * Реализован не как статус с длительностью, а как ПОСТОЯННЫЙ МНОЖИТЕЛЬ статов
   * при сборке бойца. Причина: статусы истекают, чистятся `cleanse` и
   * перекрываются одноимённым баффом — пассивка не должна ни истекать, ни
   * сниматься врагом, иначе она перестаёт быть свойством героя.
   *
   * Что понимает: `passiveAtk`, `passiveDef`, `passiveHp`, `passiveSpd`,
   * `passiveCrit` — доли (0.12 = +12%). Уровень навыка НЕ учитываем: пассивка
   * открывается сразу и растёт вместе со статами героя.
   */
  const applyPassives = (fighter) => {
    let hpMult = 1;
    for (const skill of fighter.skills || []) {
      if (!skill?.passive) continue;
      // Пассивка — веха 10 уровня, как ульта у остальных героев. Неоткрытый
      // навык приходит в бой со `level: 0`, но остаётся в списке: без этой
      // проверки герой получал бы бонус с первого уровня в обход лестницы.
      const unlock = Number(skill.unlockLevel) || 1;
      if ((Number(fighter.level) || 1) < unlock) continue;
      const bh = resolveSkillBehavior(skill) || {};
      // Механика донора (battle-arena): id пассивки приезжает в behavior и
      // выставляется бойцу — дальше её разводят resolveHit/pushHit/тик раунда.
      // Тот же уровневый гейт, что у статовых бонусов: до вехи пассивки нет.
      if (bh.passiveId && !fighter.passiveId) {
        fighter.passiveId = bh.passiveId;
        fighter.passiveName = skill.name || null;
      }
      // Уровень навыка усиливает пассивку (2.0.13). Раньше он не учитывался
      // вовсе: игрок платил алмазы за улучшение, уровень рос, а проценты
      // стояли на месте.
      //
      // Шаг больше, чем у активных умений (15% против 8% за уровень): у
      // активного навыка прокачка двигает крупное число урона, а у пассивки —
      // проценты в районе десяти, и при шаге 8% пять уровней меняли силу героя
      // меньше чем на 4%. Такую прибавку за алмазы никто не заметит.
      const lvlScale = skillLevelScale(skill, PASSIVE_LEVEL_STEP);
      const gain = (v) => (Number(v) || 0) * lvlScale;
      if (bh.passiveAtk) {
        const atk = gain(bh.passiveAtk);
        fighter.stats.str = Math.round(fighter.stats.str * (1 + atk));
        fighter.stats.int = Math.round(fighter.stats.int * (1 + atk));
      }
      // Защита — процент снижения входящего урона, а НЕ прибавка к sta: в бою
      // sta не участвует вовсе (живучесть приходит готовым maxHp), и «+10% к
      // защите» через неё было бы пустышкой — замер показал ровно это.
      if (bh.passiveDef) fighter.passiveDefPct = (fighter.passiveDefPct || 0) + gain(bh.passiveDef);
      if (bh.passiveSpd) fighter.stats.agi = Math.round(fighter.stats.agi * (1 + gain(bh.passiveSpd)));
      if (bh.passiveCrit) fighter.critChanceBonus = (fighter.critChanceBonus || 0) + gain(bh.passiveCrit);
      if (bh.passiveHp) hpMult *= 1 + gain(bh.passiveHp);
    }
    if (hpMult !== 1) {
      // Живучесть поднимаем и у максимума, и у текущего HP: иначе боец начинал
      // бой раненым (curHp остался бы прежним при выросшем maxHp).
      const before = fighter.maxHp;
      fighter.maxHp = Math.max(1, Math.round(fighter.maxHp * hpMult));
      fighter.curHp = Math.max(1, Math.round(fighter.curHp * (fighter.maxHp / Math.max(1, before))));
    }
    return fighter;
  };

  const a = prep(teamA, 'A').map(applyPassives);
  const b = prep(teamB, 'B').map(applyPassives);

  // Командир каждого отряда — ближайший к первому слоту атакующий герой. Его
  // баффы уходят на весь отряд, а танки/саппорты баффают себя и командира
  // (см. applyUtilityBuffEffects). Метка живёт на бойце весь бой.
  const commanderA = designateCommander(a);
  const commanderB = designateCommander(b);
  // Лидерская аура: командир постоянно усиливает отряд (заказ владельца — «если
  // командир, то увеличивает союзным атаку/защиту»). Разные способности по роли:
  // это и есть «разные способности навыков» на уровне лидера. Модель — как у
  // пассивок: постоянный множитель статов при сборке, не истекающий статус.
  applyCommanderAura(a, commanderA);
  applyCommanderAura(b, commanderB);
  // Стартовый HP для реплея клиента (serializeSide → startHp). Только запись,
  // на ход боя не влияет; hpLeft в итоге — уже остаток ПОСЛЕ боя.
  for (const f of [...a, ...b]) f.startHp = f.curHp;
  const log = [];
  let round = 1;

  const aliveA = () => a.filter(f => f.curHp > 0);
  const aliveB = () => b.filter(f => f.curHp > 0);
  const sideTeam = (fighter) => (fighter.side === 'A' ? a : b);
  const baseDamage = (f) => {
    let mult = (f.damageMult || 1) * seasonDamageMult(f, seasonModifier);
    if (f.mythicTraitKey === 'first_vein') {
      const controlled = hasActiveStatus(f, CC_SKIP_TURN, round)
        || hasActiveStatus(f, CC_BLOCK_SKILLS, round);
      if (controlled) {
        // First Vein: mark ATK bonus resets while controlled
      } else {
        const foes = f.side === 'A' ? b : a;
        const marked = foes.filter((e) => e.curHp > 0 && statusPower(e, 'mark', round) > 0).length;
        mult *= 1 + Math.min(0.45, marked * 0.08);
      }
    }
    // Late-fight sudden death: escalate damage so regen stalemates resolve.
    if (round >= suddenDeathFrom) {
      mult *= 1 + 0.12 * (round - suddenDeathFrom + 1);
    }
    const role = String(f.role || '').toLowerCase();
    const usesInt = role === 'mage' || role === 'support';
    const primary = usesInt ? f.stats.int : f.stats.str;
    const secondary = usesInt ? f.stats.str : f.stats.int;
    return (primary * 1.8 + secondary * 1.1) * mult;
  };

  function tryAbyssalDominion(fighter) {
    if (fighter.mythicTraitKey !== 'abyssal_dominion' || fighter.abyssalDominionUsed) return;
    if (fighter.curHp <= 0 || fighter.curHp > fighter.maxHp * 0.5) return;
    fighter.abyssalDominionUsed = true;
    applyStatusToTarget(fighter, 'shield', 2, round, 2.2);
    applyStatusToTarget(fighter, 'taunt', 1, round, 1);
    log.push({
      round,
      attacker: fighter.name,
      target: fighter.name,
      attackerId: fighter.combatantId,
      targetId: fighter.combatantId,
      attackerSide: fighter.side,
      targetSide: fighter.side,
      damage: 0,
      targetHpLeft: fighter.curHp,
      kind: 'buff',
      skillName: 'Abyssal Dominion',
      actionType: 'mythic',
      statusApply: 'shield',
      statusDuration: 2,
      attackerRage: fighter.rage,
      targetRage: fighter.rage,
    });
  }

  function pushHit(attacker, target, dmgRaw, isCrit, kind, skillName, actionType, skill = null, isRiposte = false) {
    // ДЕЛИТЕЛЬ УРОНА — здесь, а не в resolveHit. Через resolveHit проходят не
    // все удары: замер показал, что обычная атака делилась правильно (÷9.7), а
    // площадная почти нет (÷1.8) — площадь и часть навыков считают урон своим
    // путём. pushHit же — единственная точка, через которую проходит КАЖДЫЙ
    // удар, поэтому масштаб применяется ровно один раз и ко всему.
    const dmgScale = attacker?.damageScale || DAMAGE_SCALE;
    if (dmgScale !== 1) dmgRaw = Math.max(0, Math.round(dmgRaw * dmgScale));
    // Что именно повесил behavior-путь — для лога (2.0.11). Раньше в событии
    // стоял только статус из fx, и по логу нельзя было доказать, что метка,
    // анти-хил или замедление вообще применились: аудит ловил их лишь по
    // состоянию цели.
    const behaviorStatuses = [];
    const applyBehaviorStatus = (type, duration, power, tickCap = null) => {
      // В лог попадает только ФАКТ наложения: иммунитет или затухание контроля
      // могли отклонить статус — тогда событие не должно его показывать.
      // Возвращает фактическую длительность (0 — не наложился) для правки бейджа.
      const applied = applyStatusToTarget(target, type, duration, round, power, tickCap, attacker, skill);
      if (applied) behaviorStatuses.push(type);
      return applied;
    };
    const fx = catalogFx(resolveSkillFx(skillName, kind, actionType, skill), skill);
    const skillBehavior = skill ? resolveSkillBehavior(skill) : {};
    if (checkDodge(attacker, target, rng, round)) {
      const dodgeStatus = (fx.statusApply && OFFENSIVE_STATUSES.has(fx.statusApply)) ? fx.statusApply : null;
      log.push({
        round, attacker: attacker.name, target: target.name, damage: 0, targetHpLeft: target.curHp,
        attackerId: attacker.combatantId, targetId: target.combatantId,
        attackerSide: attacker.side, targetSide: target.side,
        kind: 'dodge', skillName: skillName || null, actionType: actionType || kind,
        // Ключ i18n скилла (монстры/боссы); фронт: t(skillNameKey) || skillName.
        skillNameKey: skill?.nameKey || null,
        attackerRage: attacker.rage, targetRage: target.rage,
        fxType: fx.groundFx,
        statusApply: dodgeStatus,
        statusDuration: dodgeStatus ? (fx.statusDuration || 0) : 0,
      });
      // Veil Riposte: боец с counterOnDodge отвечает базовой атакой на любое
      // своё уклонение. isRiposte запрещает встречную контратаку — иначе два
      // дуэлянта с этим флагом зациклили бы друг друга.
      if (!isRiposte && target.counterOnDodge && target.curHp > 0 && attacker.curHp > 0) {
        const riposte = resolveHit(target, baseDamage(target), rng, round);
        pushHit(target, attacker, riposte.damage, riposte.isCrit, 'attack', null, 'attack', null, true);
      }
      return false;
    }
    const roleMult = roleCounterMultiplier(attacker.role, target.role, target);
    const counterMult = roleMult;
    const buffPow = statusPower(attacker, 'buff', round);
    const buffMult = buffPow > 0 ? 1 + buffPow * 0.08 : 1;
    const slowAtk = statusPower(attacker, 'slow', round);
    const slowDmgMult = slowAtk > 0 ? Math.max(0.7, 1 - 0.1 * slowAtk) : 1;
    const markPow = statusPower(target, 'mark', round);
    const markMult = markPow > 0 ? 1 + Math.min(0.35, 0.12 * markPow) : 1;
    const cursePow = statusPower(target, 'curse', round);
    const curseMult = cursePow > 0 ? 1 + Math.min(0.25, 0.1 * cursePow) : 1;
    // ── Пассивки battle-arena: усиление урона атакующего (донор applyHit) ──
    // Мультипликативно с остальными множителями, ДО бюджета митигации и капа
    // удара. Пороги HP проверяются на момент удара, статусы — активные.
    let baPassiveMult = 1;
    const baPid = attacker.passiveId;
    if (baPid) {
      const tgtHas = (types) => hasActiveStatus(target, types, round);
      const tgtHpFrac = target.maxHp > 0 ? target.curHp / target.maxHp : 1;
      const atkHpFrac = attacker.maxHp > 0 ? attacker.curHp / attacker.maxHp : 1;
      // Условие и множитель — из общей таблицы (shared/passives.json). Раньше
      // они стояли здесь литералами, и карточка героя не могла показать, что
      // именно делает пассивка: игрок видел только «Атака +10%», одинаковую у
      // всех. Теперь бой и подпись читают одно число.
      const pd = PASSIVE_DEFS[baPid];
      if (pd && pd.kind === 'damage' && passiveTriggerFires(pd, { tgtHpFrac, atkHpFrac, tgtHas })) {
        baPassiveMult *= pd.mult;
      }
    }
    // Ауры атаки: пока жив держатель на стороне атакующего — бьёт вся команда.
    const baAttackerTeam = sideTeam(attacker);
    for (const [pid, def] of PASSIVE_AURA_ATK) {
      if (baAttackerTeam.some((o) => o.curHp > 0 && o.passiveId === pid)) baPassiveMult *= def.mult;
    }
    let dmg = Math.max(1, Math.round(dmgRaw * counterMult * buffMult * markMult * curseMult * slowDmgMult * baPassiveMult));
    // Пороговые/условные множители навыков — все строго ДО HIT_CAP (кап остаётся
    // финальной линией защиты баланса). Клампы: mult ≤ 2, pct от maxHp ≤ 0.15.
    const execute = skillBehavior.execute;
    if (execute && target.maxHp > 0) {
      // Добивание: порог проверяется по HP цели ДО этого удара
      const thr = Math.max(0, Math.min(0.9, Number(execute.threshold) || 0));
      const mult = Math.min(2, Number(execute.mult) || 1);
      if (target.curHp / target.maxHp <= thr) {
        dmg = Math.max(1, Math.round(dmg * mult));
      } else if (target.isBoss) {
        // 2.0.21 (жалоба владельца: «первый в рейтинге босса нанёс слишком
        // много, хотя второй и третий сильнее»).
        //
        // У мирового босса запас здоровья измеряется десятками миллионов и за
        // заход не падает даже вполовину — порог добивания недостижим в
        // принципе. Значит герой, у которого добивание стоит на ДВУХ лучших
        // навыках (450% урона), выходил на босса фактически без них: замер дал
        // 6.7 М за сутки против 88.7 М у героя с пробитием — разброс в
        // тринадцать раз при том, что атака у первого ВЫШЕ. Рейтинг решал не
        // прокачка, а наличие пары «боссовых» героев.
        //
        // Против босса добивание теперь работает всегда, но вполсилы: половина
        // бонуса вместо полного. Смысл навыка сохранён — он по-прежнему сильнее
        // всего на добитой цели, — а мёртвым на боссе быть перестал.
        dmg = Math.max(1, Math.round(dmg * (1 + (mult - 1) * 0.5)));
      }
    }
    const rageBelow = skillBehavior.rageBelow;
    if (rageBelow && attacker.maxHp > 0) {
      // Ярость на низком HP атакующего
      const thr = Math.max(0, Math.min(0.9, Number(rageBelow.threshold) || 0));
      if (attacker.curHp / attacker.maxHp <= thr) {
        dmg = Math.max(1, Math.round(dmg * Math.min(2, Number(rageBelow.mult) || 1)));
      }
    }
    if (skillBehavior.vsDebuffed) {
      // Бонус по ослабленной цели: любой активный негативный статус
      const debuffed = (target.statuses || []).some(
        (s) => NEGATIVE_STATUSES.has(s.type) && s.expiresRound > round,
      );
      if (debuffed) {
        dmg = Math.max(1, Math.round(dmg * Math.min(2, Number(skillBehavior.vsDebuffed) || 1)));
      }
    }
    if (skillBehavior.maxHpScale) {
      // Плоская добавка от maxHp цели — анти-босс/анти-танк профиль.
      //
      // 1.9.64: добавка ограничена ТРОЙНЫМ собственным ударом героя. Без этого
      // она не зависела от прокачки вовсе: 6% от здоровья цели против героя —
      // это 1.8К, а против мирового босса с 30 миллионами HP — 1.8 МИЛЛИОНА за
      // удар. Замер: единственный герой с таким навыком (Ashen Dragon Hunter)
      // выбивал по боссу 5.6М за бой при 140–290К у любого другого, включая
      // мификов. Отсюда и жалоба владельца «игрок с 13.8К мощи обошёл игрока с
      // 54.1К»: у первого был этот лучник, и его вклад не зависел ни от статов,
      // ни от уровня.
      //
      // Против героев ограничение не срабатывает (там добавка и так меньше
      // обычного удара) — анти-танковая роль навыка сохранена.
      // 2.0.20: потолок добавки снижен с тройного удара до ОДНОГО. Жалоба
      // владельца — «слабые игроки наносят по мировому боссу больше сильных».
      // Разбор показал: доля от здоровья цели почти не зависит от вложений
      // игрока, поэтому у босса с огромным запасом HP она превращалась в
      // премию за наличие конкретного героя. При тройном потолке Ashen Dragon
      // Hunter выбивал 49 тыс. урона на 1000 мощи против 33 тыс. у следующего
      // за ним — то есть решал не отряд, а один навык. С одинарным потолком
      // разброс между героями упал с ×6.1 до ×4.5, а сам навык остался
      // анти-танковым: против героев ограничение по-прежнему не срабатывает.
      const pct = Math.max(0, Math.min(0.15, Number(skillBehavior.maxHpScale) || 0));
      dmg += Math.min(Math.round(target.maxHp * pct), dmg);
    }
    // Front-line cover: a bypass attacker (mage/archer/assassin) reaching past a
    // still-living tank at a non-tank target loses part of the hit — the tank
    // guards the back row, so going around it is never free.
    if ((attacker.role === 'mage' || attacker.role === 'archer' || attacker.role === 'assassin') && target.role !== 'tank') {
      const guarded = sideTeam(target).some((f) => f.role === 'tank' && f.curHp > 0 && f !== target);
      if (guarded) dmg = Math.max(1, Math.round(dmg * (1 - COMBAT_TARGETING.rangedCoverPenalty)));
    }
    // Единый бюджет митигации: поглощение (absorb) + щит + защита (defPct) складываются
    // и ограничены ОДНИМ капом 0.80 (мин. 20% урона проходит). Раньше absorb (кап 0.7) и
    // defPct (кап 0.75) применялись перемножением → до ~92.5% снижения, и танки стопорили
    // damage-race. Общий аддитивный кап это устраняет, оставляя защиту сильной, но не глухой.
    const absorb = target.equipSpecials?.damageAbsorb || 0;
    const shieldPow = statusPower(target, 'shield', round);
    const shieldAbsorb = shieldPow > 0 ? Math.min(0.35, 0.15 * shieldPow) : 0;
    // noDefensePct выключает весь защитный процент (defPct + пассивка + стат
    // «Защита»). Флаг оставлен как ручка: сейчас его НИКТО не передаёт — на
    // арене защита возвращена в 2.0.20 (routes/battle.js шлёт false), бои
    // удлиннила живучесть, и «оборонительный налог» 1.9.81 перестал решать исход.
    const defPct = noDefensePct ? 0 : (target.statBonuses?.defensePct || 0);
    // Пассивная защита героя (2.0.10) идёт в тот же бюджет митигации: она под тем
    // же капом 0.80 и так же пробивается pierce — свойство героя не должно быть
    // сильнее снаряжения. Выключается вместе с остальным defPct флагом выше.
    const passiveDef = noDefensePct ? 0 : (target.passiveDefPct || 0);
    // Стат «Защита» — с 2.0.11 он тоже режет урон, а не только украшает карточку.
    const statDef = noDefensePct ? 0 : statDefenseMitigation(target, attacker, isPvp);
    // fortify (battle-arena): носитель получает МЕНЬШЕ урона — идёт в общий
    // бюджет митигации с капом 0.80 (как щит, тоже эффект навыка).
    // expose — анти-fortify: цель получает БОЛЬШЕ урона (уходит в минус пула).
    const fortifyMit = Math.min(0.30, 0.10 * statusPower(target, 'fortify', round));
    const exposeAmp = Math.min(0.30, 0.10 * statusPower(target, 'expose', round));
    // pierce: удар навыком игнорирует весь пул митигации (absorb+щит+defPct);
    // контры и HIT_CAP при этом работают как обычно.
    const mitigation = skillBehavior.pierce
      ? 0
      : Math.max(-0.30, Math.min(0.80, absorb + shieldAbsorb + defPct + passiveDef + statDef + fortifyMit - exposeAmp));
    // Отрицательная митигация — тоже рабочее значение: expose против цели без
    // защитных источников УСИЛИВАЕТ урон на exposeAmp (нижний кап −0.30, как и
    // кап самого exposeAmp при наложении). Раньше усиление отбрасывалось
    // проверкой `> 0`, и expose-навыки против «голой» цели не делали ничего.
    if (mitigation !== 0) dmg = Math.max(1, Math.round(dmg * (1 - mitigation)));
    // Пассивки battle-arena защитника и защитные ауры — мультипликативно ПОСЛЕ
    // бюджета митигации, как в доноре (там — после def и до щита). Осознанное
    // решение при переносе: итоговый пол урона при полном стеке (кап пула 0.80
    // × 0.9 frostguard × 0.92 dawnward × 0.9 aegisward) ≈ 14.9%, а не 20% —
    // в доноре свой пол (~12%), нам такая глубина нужна не была, но и резать
    // перенесённые пассивки — тоже. Выключаются тем же флагом noDefensePct.
    if (!noDefensePct) {
      let baTakenMult = 1;
      const tgtPid = target.passiveId;
      const selfDef = PASSIVE_DEFS[tgtPid];
      if (selfDef && selfDef.kind === 'selfDef') baTakenMult *= selfDef.taken;
      const baTargetTeam = sideTeam(target);
      for (const [pid, def] of PASSIVE_AURA_DEF) {
        if (baTargetTeam.some((o) => o.curHp > 0 && o.passiveId === pid)) baTakenMult *= def.taken;
      }
      if (baTakenMult < 1) dmg = Math.max(1, Math.round(dmg * baTakenMult));
    }
    if (seasonModifier?.role === target.role && seasonModifier.damageTakenMult) {
      dmg = Math.max(1, Math.round(dmg * seasonModifier.damageTakenMult));
    }
    // Weekly boss modifier (armor_break): цель получает больше урона на этой неделе
    if (target.weeklyModifier?.damageTakenMult) {
      dmg = Math.max(1, Math.round(dmg * target.weeklyModifier.damageTakenMult));
    }
    // 1.9.71: «урон по боссу» с дополнительного слота перековки. Работает по
    // ЛЮБОМУ помеченному боссу PvE (мировой, альянсовый, подземелье, башня,
    // карта, ежедневный) и не действует в PvP — там боссов нет вовсе.
    //
    // Место выбрано до потолка удара (maxHit) намеренно: множитель усиливает
    // удар, но не пробивает ограничитель. Иначе повторилась бы история капа
    // DoT — процент, посчитанный от здоровья босса, обходил бы все рамки.
    if (target.isBoss) {
      const vsBoss = attacker.equipSpecials?.bossDamage || 0;
      if (vsBoss > 0) dmg = Math.max(1, Math.round(dmg * (1 + vsBoss)));
    }
    // Потолок за удар. В бою на уничтожение sudden death поднимает и его
    // (sdHitCapPct), иначе кап 42% + кап митигации 80% могли бы удержать
    // «вечную» раскладку против сильного лечения. В бюджетном режиме — как было.
    const maxHitPct = sdHitCapPct(HIT_CAP_PCT[kind] ?? HIT_CAP_PCT.default);
    const maxHit = Math.max(1, Math.round(target.maxHp * maxHitPct));
    dmg = Math.min(dmg, maxHit);

    const wouldDie = target.curHp - dmg <= 0;
    const alliesOfTarget = sideTeam(target);
    const voidClockBearer = alliesOfTarget.find(
      (f) => f.mythicTraitKey === 'void_clock' && f.curHp > 0 && !f.voidClockUsed,
    );
    if (wouldDie && voidClockBearer) {
      const before = target.curHp;
      dmg = Math.max(0, before - 1);
      target.curHp = 1;
      voidClockBearer.voidClockUsed = true;
      target.skipNextTurn = true;
      log.push({
        round,
        attacker: voidClockBearer.name,
        target: target.name,
        attackerId: voidClockBearer.combatantId,
        targetId: target.combatantId,
        attackerSide: voidClockBearer.side,
        targetSide: target.side,
        damage: 0,
        targetHpLeft: 1,
        kind: 'buff',
        skillName: 'Void Clock',
        actionType: 'mythic',
        attackerRage: voidClockBearer.rage,
        targetRage: target.rage,
      });
    } else if (wouldDie && target.cheatDeath && !target.cheatDeathUsed) {
      const before = target.curHp;
      dmg = Math.max(0, before - 1);
      target.curHp = 1;
      target.cheatDeathUsed = true;
      // Спасение от смерти должно быть видно игроку: иначе юнит выживает
      // с 1 HP после «смертельного» числа без объяснения.
      log.push({
        round,
        attacker: target.name,
        target: target.name,
        attackerId: target.combatantId,
        targetId: target.combatantId,
        attackerSide: target.side,
        targetSide: target.side,
        damage: 0,
        targetHpLeft: 1,
        kind: 'buff',
        skillName: 'Cheat Death',
        actionType: 'cheat_death',
        attackerRage: target.rage,
        targetRage: target.rage,
      });
    } else {
      dmg = Math.min(dmg, target.curHp);
      target.curHp = Math.max(0, target.curHp - dmg);
    }
    tryAbyssalDominion(target);
    // Пассивка soulward: гибель цели лечит живую команду ЕЁ стороны.
    if (target.curHp <= 0) noteFighterDeath(target);

    target.rage = Math.min(RAGE_MAX, (target.rage || 0) + (isCrit ? RAGE_PER_CRIT_TAKEN : RAGE_PER_HIT_TAKEN));

    const lifestealPct = (attacker.lifestealPct || 0)
      + (attacker.equipSpecials?.lifesteal || 0) // вампиризм с роллов экипировки
      // vamp (battle-arena): статус-вампиризм — хил от наносимого урона.
      + 0.15 * statusPower(attacker, 'vamp', round)
      // Пассивки battle-arena: lifesteal 15% / soulreap 5% от наносимого урона
      // (донор applyHit). Идут в общий кап вампиризма 0.45.
      + passiveNum(attacker.passiveId, 'lifesteal', 'pct')
      + (skillBehavior.lifesteal ? 0.08 : 0);
    let lifestealHeal = 0;
    if (lifestealPct > 0 && dmg > 0 && attacker.curHp > 0) {
      const antiHealMult = antiHealFactor(attacker, round);
      // sdHealScale: в бою на уничтожение вампиризм затухает в sudden death,
      // иначе самолечение могло бесконечно перекрывать урон.
      const heal = Math.round(dmg * Math.min(0.45, lifestealPct) * antiHealMult * sdHealScale());
      if (heal > 0) {
        attacker.curHp = Math.min(attacker.maxHp, attacker.curHp + heal);
        lifestealHeal = heal;
      }
    }

    // Пассивки battle-arena при нанесении урона (донор applyHit).
    if (attacker.passiveId === 'aegisgen' && dmg > 0 && attacker.curHp > 0) {
      // «Клинок и щит»: щит от нанесённого урона на 2 раунда. У донора щит —
      // фиксированная сумма (10% урона); у нас щит — процент поглощения
      // (0.15 за единицу силы, кап 0.35), поэтому сила привязана к доле удара
      // от maxHp атакующего: удар в 12.5% maxHp → сила 1.
      const sp = Math.max(0.5, Math.min(2, (dmg / Math.max(1, attacker.maxHp)) * 8));
      // Щит виден в логе событием (как прочие щиты) — иначе иконка на бойце
      // появлялась без объяснения, а фронт реплеит бой именно по логу.
      if (applyStatusToTarget(attacker, 'shield', 2, round, sp)) {
        log.push({
          round,
          attacker: attacker.name,
          target: attacker.name,
          attackerId: attacker.combatantId,
          targetId: attacker.combatantId,
          attackerSide: attacker.side,
          targetSide: attacker.side,
          damage: 0,
          targetHpLeft: attacker.curHp,
          kind: 'buff',
          skillName: attacker.passiveName || null,
          actionType: 'passive',
          fxType: 'shield',
          statusApply: 'shield',
          statusDuration: 2,
          attackerRage: attacker.rage,
          targetRage: attacker.rage,
        });
      }
    }
    if (attacker.passiveId === 'bloodpact' && dmg > 0) {
      // Командный вампиризм: 30% урона — самому раненому живому союзнику
      // (включая самого атакующего, как lowestAlly в доноре).
      const liveAllies = sideTeam(attacker).filter((o) => o.curHp > 0);
      const low = liveAllies.length
        ? liveAllies.reduce((m, o) => (o.curHp / o.maxHp) < (m.curHp / m.maxHp) ? o : m, liveAllies[0])
        : null;
      if (low) {
        const heal = Math.round(dmg * PASSIVE_DEFS.bloodpact.pct * antiHealFactor(low, round) * sdHealScale());
        if (heal > 0) {
          low.curHp = Math.min(low.maxHp, low.curHp + heal);
          // Лечение от пассивки видно в логе, как и обычный вампиризм.
          log.push({
            round,
            attacker: attacker.name,
            target: low.name,
            attackerId: attacker.combatantId,
            targetId: low.combatantId,
            attackerSide: attacker.side,
            targetSide: low.side,
            damage: -heal,
            targetHpLeft: low.curHp,
            kind: 'heal',
            skillName: attacker.passiveName || null,
            actionType: 'passive',
            attackerRage: attacker.rage,
            targetRage: low.rage,
          });
        }
      }
    }
    const chillDef = PASSIVE_DEFS[attacker.passiveId];
    if (chillDef && chillDef.kind === 'onHitStatus' && dmg > 0 && target.curHp > 0 && rng() < chillDef.chance) {
      // Мерзлота: шанс замедлить цель — через общий rng движка; попадает в
      // behaviorStatuses события удара. Числа — из shared/passives.json.
      applyBehaviorStatus(chillDef.status, chillDef.turns, 1);
    }

    // Бафф 'thorns' (reflect-навыки) добавляется к экипировочному thornsPct;
    // общий кап отражения остаётся 0.35. Пассивка thorns battle-arena (18%) —
    // в тот же пул под тем же капом.
    const thornsPct = (target.thornsPct || 0) + statusPower(target, 'thorns', round) * 0.08
      + passiveNum(target.passiveId, 'thorns', 'pct');
    let thornsDamage = 0;
    if (thornsPct > 0 && dmg > 0 && attacker.curHp > 0) {
      const reflect = Math.max(1, Math.round(dmg * Math.min(0.35, thornsPct)));
      // Отражение не обходит защиту от смерти: Void Clock и cheat-death
      // атакующего срабатывают так же, как от прямого удара или DoT-тика.
      if (attacker.curHp - reflect <= 0) {
        const alliesOfAttacker = sideTeam(attacker);
        const attackerVoidClock = alliesOfAttacker.find(
          (f) => f.mythicTraitKey === 'void_clock' && f.curHp > 0 && !f.voidClockUsed,
        );
        if (attackerVoidClock) {
          attacker.curHp = 1;
          attackerVoidClock.voidClockUsed = true;
          attacker.skipNextTurn = true;
          log.push({
            round,
            attacker: attackerVoidClock.name,
            target: attacker.name,
            attackerId: attackerVoidClock.combatantId,
            targetId: attacker.combatantId,
            attackerSide: attackerVoidClock.side,
            targetSide: attacker.side,
            damage: 0,
            targetHpLeft: 1,
            kind: 'buff',
            skillName: 'Void Clock',
            actionType: 'mythic',
            attackerRage: attackerVoidClock.rage,
            targetRage: attacker.rage,
          });
        } else if (attacker.cheatDeath && !attacker.cheatDeathUsed) {
          attacker.curHp = 1;
          attacker.cheatDeathUsed = true;
          log.push({
            round,
            attacker: attacker.name,
            target: attacker.name,
            attackerId: attacker.combatantId,
            targetId: attacker.combatantId,
            attackerSide: attacker.side,
            targetSide: attacker.side,
            damage: 0,
            targetHpLeft: 1,
            kind: 'buff',
            skillName: 'Cheat Death',
            actionType: 'cheat_death',
            attackerRage: attacker.rage,
            targetRage: attacker.rage,
          });
        } else {
          attacker.curHp = 0;
        }
      } else {
        attacker.curHp -= reflect;
      }
      thornsDamage = reflect;
    }
    // Отражение может убить атакующего — soulward его стороны срабатывает
    // так же, как от прямого удара (донор: смерть — она и в Африке смерть).
    if (attacker.curHp <= 0) noteFighterDeath(attacker);

    // Damage hits may only apply offensive statuses from FX (never shield/regen/buff on the foe)
    const offensiveFxStatus = (fx.statusApply && OFFENSIVE_STATUSES.has(fx.statusApply))
      ? fx.statusApply
      : null;
    const offensiveFxDuration = offensiveFxStatus ? (fx.statusDuration || 0) : 0;

    // Behavior-driven statuses for log/UI when FX has no offensive status
    let logStatus = offensiveFxStatus;
    let logDuration = offensiveFxDuration;
    if (!logStatus && skill) {
      const dur = Math.max(1, Number(skill?.durationTurns) || 2);
      // stun реально вешается на цель ниже — показываем его на самом ударе,
      // иначе стан был виден только в статус-панели, а не в записи лога.
      // Длительности duration-CC — уже с учётом уровня навыка (ccDurationTurns).
      if (skillBehavior.stun) { logStatus = 'stun'; logDuration = ccDurationTurns(Number(skill?.durationTurns) || 1, skill); }
      else if (skillBehavior.freeze) { logStatus = 'freeze'; logDuration = ccDurationTurns(1, skill); }
      else if (skillBehavior.blind) { logStatus = 'blind'; logDuration = Math.max(1, Number(skill?.durationTurns) || 1); }
      else if (skillBehavior.silence) { logStatus = 'silence'; logDuration = ccDurationTurns(dur, skill); }
      else if (skillBehavior.slow) { logStatus = 'slow'; logDuration = dur; }
      else if (skillBehavior.mark) { logStatus = 'mark'; logDuration = 3; }
      else if (skillBehavior.antiHeal) { logStatus = 'anti_heal'; logDuration = 2; }
    }
    // Weekly boss modifier (poison_miasma / frost_slow): удары босса вешают статус
    const weeklyOnHit = attacker.weeklyModifier?.onHitStatus || null;
    const weeklyOnHitDuration = weeklyOnHit
      ? Math.max(1, Number(attacker.weeklyModifier?.duration) || 1)
      : 0;
    if (!logStatus && weeklyOnHit) {
      logStatus = weeklyOnHit;
      logDuration = weeklyOnHitDuration;
    }
    // Кража ATK (stealAtk): в логе удара виден curse на цели
    if (!logStatus && skillBehavior.stealAtk) {
      logStatus = 'curse';
      logDuration = Math.max(1, Math.round(Number(skillBehavior.stealAtk.duration) || 2));
    }

    // Фактически применяемая длительность FX-статуса (после skillLevelScale) — чтобы
    // UI показывал «Nх» и гасил иконку по реальному сроку, а не по сырому значению.
    const offensiveFxDurationApplied = (offensiveFxStatus && offensiveFxDuration > 0)
      ? Math.max(1, Math.round(offensiveFxDuration * skillLevelScale(skill, SKILL_STEP_SOFT, 1.8)))
      : 0;

    const hitEntry = {
      round, attacker: attacker.name, target: target.name,
      attackerId: attacker.combatantId, targetId: target.combatantId,
      attackerSide: attacker.side, targetSide: target.side,
      damage: dmg, targetHpLeft: target.curHp,
      kind: isCrit ? 'crit' : kind, skillName: skillName || null,
      skillNameKey: skill?.nameKey || null,
      actionType: actionType || kind,
      isUltimate: kind === 'ultimate' || undefined, // крит ульты не должен терять кинематику
      isCounter: counterMult > 1,
      // Ответ на уклонение (counterOnDodge). Без этого поля контратаки шли, но
      // в логе были неотличимы от обычных ударов.
      isRiposte: isRiposte || undefined,
      // Статусы, наложенные behavior-путём: метка, анти-хил, замедление и т.д.
      behaviorStatuses: behaviorStatuses.length ? behaviorStatuses : undefined,
      roleCounter: roleMult > 1,    // ролевое преимущество (×) — для плашки «🔰 Контра»
      // Слабость монстра (weakTo, ×1.35) идёт тем же roleCounter, что и кольцо
      // ролей (×1.18), — клиент не отличал «СЛАБОСТЬ» от «КОНТРЫ». Флаг только
      // для показа: множитель выше считается как прежде.
      isWeakness: (roleMult > 1 && roleMult === MONSTER_WEAKNESS_BONUS) || undefined,
      attackerRage: attacker.rage, targetRage: target.rage,
      fxType: fx.groundFx,
      statusApply: logStatus,
      statusDuration: logDuration,
      statusDurationApplied: offensiveFxDurationApplied || undefined,
      lifestealHeal: lifestealHeal || undefined,
      thornsDamage: thornsDamage || undefined,
    };
    log.push(hitEntry);
    if (lifestealHeal > 0) {
      log.push({
        round,
        attacker: attacker.name,
        target: attacker.name,
        attackerId: attacker.combatantId,
        targetId: attacker.combatantId,
        attackerSide: attacker.side,
        targetSide: attacker.side,
        damage: -lifestealHeal,
        targetHpLeft: attacker.curHp,
        kind: 'heal',
        skillName: skillName || null,
        skillNameKey: skill?.nameKey || null,
        actionType: 'lifesteal',
        attackerRage: attacker.rage,
        targetRage: attacker.rage,
        fxType: 'heal',
        statusApply: null,
        statusDuration: 0,
      });
    }
    if (thornsDamage > 0) {
      log.push({
        round,
        attacker: target.name,
        target: attacker.name,
        attackerId: target.combatantId,
        targetId: attacker.combatantId,
        attackerSide: target.side,
        targetSide: attacker.side,
        damage: thornsDamage,
        targetHpLeft: attacker.curHp,
        kind: 'reflect',
        skillName: null,
        actionType: 'thorns',
        attackerRage: target.rage,
        targetRage: attacker.rage,
        fxType: 'physical',
        statusApply: null,
        statusDuration: 0,
      });
    }
    if (offensiveFxStatus && offensiveFxDuration > 0) {
      const statusPow = skill ? skillLevelScale(skill, SKILL_STEP_HERO) : 1;
      // Кап тика вычисляется в момент наложения и хранится на статусе — поэтому
      // работает и после смерти кастера (аудит §10: burn по 30M-HP боссу).
      const tickCap = (DOT_TICK_STATUSES.has(offensiveFxStatus) && target.capDotTicks)
        ? dotTickCapForCaster(attacker)
        : undefined;
      applyStatusToTarget(target, offensiveFxStatus, offensiveFxDurationApplied, round, statusPow, tickCap, attacker);
    }
    if (skillBehavior.mark) {
      applyBehaviorStatus('mark', 3, skillLevelScale(skill, SKILL_STEP_HERO));
    }
    if (skillBehavior.antiHeal) {
      // Сила анти-хила растёт с уровнем: лечение цели режется на 55%×pow.
      applyBehaviorStatus('anti_heal', 2, skillLevelScale(skill, SKILL_STEP_HERO));
    }
    if (skillBehavior.slow) {
      applyBehaviorStatus('slow', Math.max(1, Number(skill?.durationTurns) || 2), skillLevelScale(skill, SKILL_STEP_HERO));
    }
    if (skillBehavior.silence) {
      applyBehaviorStatus('silence', ccDurationTurns(Number(skill?.durationTurns) || 2, skill), 1);
    }
    if (skillBehavior.blind) {
      // Шанс промаха — сила статуса (×14% за power), она и растёт с уровнем.
      applyBehaviorStatus('blind', Math.max(1, Number(skill?.durationTurns) || 1), skillLevelScale(skill, SKILL_STEP_HERO));
    }
    if (skillBehavior.stun) {
      const applied = applyBehaviorStatus('stun', ccDurationTurns(Number(skill?.durationTurns) || 1, skill), 1);
      // Бейдж — на РЕАЛЬНЫЙ срок пропусков (INT-резист/DR цели могли урезать
      // стан): иначе клиент держит «оглушён» дольше, чем боец пропускает, и тот
      // «атакует под оглушением».
      if (applied && hitEntry.statusApply === 'stun') hitEntry.statusDuration = applied;
    }
    if (skillBehavior.freeze) {
      // Раньше freeze с удара жил только в логе (реально вешал его FX-маппинг);
      // behavior-заморозка теперь применяется по-настоящему, с ростом длительности.
      const applied = applyBehaviorStatus('freeze', ccDurationTurns(1, skill), 1);
      if (applied && hitEntry.statusApply === 'freeze') hitEntry.statusDuration = applied;
    }
    // battle-arena: статусы с удара по явному ключу поведения (а не только по
    // fx-маппингу имён): burn/bleed/wither/expose. Проклятие — ТОЛЬКО через
    // отдельный ключ curseOnHit: behavior.curse инферится из текста описаний
    // текущих навыков, и каждый такой удар получал бы лишнее проклятие.
    if (skillBehavior.burn) {
      applyBehaviorStatus('burn', Math.max(1, Number(skill?.durationTurns) || 2), skillLevelScale(skill, SKILL_STEP_HERO),
        target.capDotTicks ? dotTickCapForCaster(attacker) : null);
    }
    if (skillBehavior.curseOnHit) {
      applyBehaviorStatus('curse', Math.max(1, Number(skill?.durationTurns) || 2), skillLevelScale(skill, SKILL_STEP_HERO));
    }
    if (skillBehavior.bleed) {
      applyBehaviorStatus('bleed', Math.max(1, Number(skill?.durationTurns) || 2), skillLevelScale(skill, SKILL_STEP_HERO),
        target.capDotTicks ? dotTickCapForCaster(attacker) : null);
    }
    if (skillBehavior.wither) {
      applyBehaviorStatus('wither', Math.max(2, Number(skill?.durationTurns) || 2), skillLevelScale(skill, SKILL_STEP_HERO));
    }
    if (skillBehavior.expose) {
      applyBehaviorStatus('expose', Math.max(1, Number(skill?.durationTurns) || 2), skillLevelScale(skill, SKILL_STEP_HERO));
    }
    // battle-arena dispel с удара: снимаем с цели ПОЛОЖИТЕЛЬНЫЕ статусы.
    if (skillBehavior.dispel && target.curHp > 0) {
      const hadBuffs = (target.statuses || []).some((s) => !NEGATIVE_STATUSES.has(s.type));
      target.statuses = (target.statuses || []).filter((s) => NEGATIVE_STATUSES.has(s.type));
      // Маркер для фронта: без него dispel с удара был в логе невидим — снятые
      // баффы продолжали висеть на юните до раунда истечения. Дописываем в уже
      // запушенную запись (тот же приём, что behaviorStatuses ниже).
      if (hadBuffs) hitEntry.dispelledBuffs = true;
    }
    // Weekly boss modifier: статус с каждого удара босса (poison/freeze и т.п.)
    if (weeklyOnHit && dmg > 0 && target.curHp > 0) {
      applyStatusToTarget(target, weeklyOnHit, weeklyOnHitDuration, round, 1);
    }
    // Кража ATK: проклятие цели + равный бафф атакующему
    if (skillBehavior.stealAtk) {
      const stealDur = Math.max(1, Math.round(Number(skillBehavior.stealAtk.duration) || 2));
      const stealPow = skillLevelScale(skill, SKILL_STEP_HERO);
      applyStatusToTarget(target, 'curse', stealDur, round, stealPow, null, attacker);
      applyStatusToTarget(attacker, 'buff', stealDur, round, stealPow);
    }
    // Ускорение по помеченной цели: markPow посчитан до удара — «на момент удара»
    if (skillBehavior.hasteVsMark && markPow > 0) {
      const hasteDur = Math.max(1, Math.round(Number(skillBehavior.hasteVsMark.duration) || 2));
      applyStatusToTarget(attacker, 'evasion', hasteDur, round, 1);
    }
    // Статусы behavior-пути — в уже записанное событие: сам лог пишется выше,
    // до применения эффектов, поэтому дополняем запись здесь.
    if (behaviorStatuses.length) hitEntry.behaviorStatuses = behaviorStatuses;
    // Лог фиксирует только реально наложенный статус: запись собиралась ДО
    // применения, а иммунитет/затухание контроля могли его отклонить (или
    // weekly-статус не встал из-за dmg=0/гибели цели). Если на цели статуса
    // нет — убираем его из события, иначе фронт рисует эффект, которого не было.
    if (hitEntry.statusApply && statusPower(target, hitEntry.statusApply, round) <= 0) {
      hitEntry.statusApply = null;
      hitEntry.statusDuration = 0;
      delete hitEntry.statusDurationApplied;
    }
    return true;
  }

  // Наблюдаемость капа DoT (мировой босс): total — DoT-тиков за бой,
  // capped — из них урезанных per-caster капом (срабатывает только у целей
  // с capDotTicks). Возвращаются в результате боя; агрегат суток копит
  // роут мирового босса — ответ «кап применился N раз» одним запросом.
  let dotTicksTotal = 0;
  let dotTicksCapped = 0;

  /**
   * Гибель бойца: пассивка soulward («Хранитель душ», донор — spawnDeath).
   * Пока на стороне павшего жив держатель soulward, вся живая команда лечится
   * на 8% от maxHp каждого. Флаг deathHandled гарантирует один срабатывание
   * на смерть; воскрешение его сбрасывает — повторная гибель лечит снова,
   * как в доноре.
   */
  function noteFighterDeath(f) {
    if (f.curHp > 0 || f.deathHandled) return;
    f.deathHandled = true;
    const team = sideTeam(f);
    const keeper = team.find((o) => o.curHp > 0 && o.passiveId === 'soulward');
    if (!keeper) return;
    for (const al of team) {
      if (al.curHp <= 0) continue;
      const heal = Math.round(al.maxHp * PASSIVE_DEFS.soulward.pct * pctHpEffectScale * antiHealFactor(al, round) * sdHealScale());
      if (heal <= 0) continue;
      al.curHp = Math.min(al.maxHp, al.curHp + heal);
      log.push({
        round,
        attacker: al.name,
        target: al.name,
        attackerId: al.combatantId,
        targetId: al.combatantId,
        attackerSide: al.side,
        targetSide: al.side,
        damage: -heal,
        targetHpLeft: al.curHp,
        kind: 'regen',
        skillName: keeper.passiveName || 'Soul Keeper',
        actionType: 'passive',
        attackerRage: al.rage,
        targetRage: al.rage,
      });
    }
  }

  /**
   * Тиковые пассивки battle-arena (донор — tickStatuses), начало раунда.
   * Пока жив держатель: naturebond +3% от maxHp каждому союзнику,
   * starblessing +2%, timeless +3%, moonborn +4% себе; valor лечит самого
   * раненого союзника на 3% от maxHp ДЕРЖАТЕЛЯ. У донора срабатывает один
   * держатель каждого типа (units.find) — здесь так же. Лечение режется
   * анти-хилом и sudden death, как остальное исцеление движка.
   */
  function applyPassiveRoundHeals() {
    for (const team of [a, b]) {
      const live = team.filter((f) => f.curHp > 0);
      if (!live.length) continue;
      const has = (id) => live.some((f) => f.passiveId === id);
      const teamPct = (has('naturebond') ? PASSIVE_DEFS.naturebond.pct : 0)
        + (has('starblessing') ? PASSIVE_DEFS.starblessing.pct : 0)
        + (has('timeless') ? PASSIVE_DEFS.timeless.pct : 0);
      const healAndLog = (f, amount, sourceName) => {
        if (amount <= 0) return;
        f.curHp = Math.min(f.maxHp, f.curHp + amount);
        log.push({
          round,
          attacker: f.name,
          target: f.name,
          attackerId: f.combatantId,
          targetId: f.combatantId,
          attackerSide: f.side,
          targetSide: f.side,
          damage: -amount,
          targetHpLeft: f.curHp,
          kind: 'regen',
          skillName: sourceName || null,
          actionType: 'passive',
          attackerRage: f.rage,
          targetRage: f.rage,
        });
      };
      for (const f of live) {
        const pct = teamPct + (f.passiveId === 'moonborn' ? PASSIVE_DEFS.moonborn.pct : 0);
        if (pct <= 0) continue;
        healAndLog(f, Math.round(f.maxHp * pct * pctHpEffectScale * antiHealFactor(f, round) * sdHealScale()), f.passiveName);
      }
      const valorHolder = live.find((f) => f.passiveId === 'valor');
      if (valorHolder) {
        const low = live.reduce((m, f2) => (f2.curHp / f2.maxHp) < (m.curHp / m.maxHp) ? f2 : m, live[0]);
        healAndLog(low, Math.round(valorHolder.maxHp * PASSIVE_DEFS.valor.pct * pctHpEffectScale * antiHealFactor(low, round) * sdHealScale()), valorHolder.passiveName);
      }
    }
  }

  function applyRoundStatusEffects(fighters) {
    fighters.forEach((f) => {
      if (f.curHp <= 0) return;
      let delta = 0;
      const burnPow = statusPower(f, 'burn', round);
      const poisonPow = statusPower(f, 'poison', round);
      const dotPow = statusPower(f, 'dot', round);
      const bleedPow = statusPower(f, 'bleed', round);
      const regenPow = statusPower(f, 'regen', round);
      // Кап DoT против мирового босса (аудит §10): читается со статуса,
      // повесившего DoT, — работает и после смерти кастера. Для целей без
      // capDotTicks (PvP, данж, прочие боссы) всегда Infinity — тик прежний.
      const dotTickCapOf = (type) => {
        if (!f.capDotTicks) return Infinity;
        const active = (f.statuses || []).filter((s) => s.type === type && s.expiresRound > round);
        if (!active.length) return Infinity;
        const strongest = active.reduce((m, s) => ((s.power || 1) > (m.power || 1) ? s : m), active[0]);
        return Number.isFinite(strongest.tickCap) ? strongest.tickCap : Infinity;
      };
      // dotType — доминирующий источник тика, чтобы UI показывал верную иконку
      // (яд ≠ ожог), а не всегда 🔥.
      let dotType = null;
      let dotTop = 0;
      if (burnPow > 0) {
        const raw = Math.max(6, Math.round(f.maxHp * 0.012 * burnPow * pctHpEffectScale));
        const cap = dotTickCapOf('burn');
        const d = Math.min(cap, raw);
        dotTicksTotal += 1;
        if (cap < raw) dotTicksCapped += 1;
        delta -= d;
        if (d > dotTop) { dotTop = d; dotType = 'burn'; }
      }
      if (poisonPow > 0) {
        const raw = Math.max(8, Math.round(f.maxHp * 0.015 * poisonPow * pctHpEffectScale));
        const cap = dotTickCapOf('poison');
        const d = Math.min(cap, raw);
        dotTicksTotal += 1;
        if (cap < raw) dotTicksCapped += 1;
        delta -= d;
        if (d > dotTop) { dotTop = d; dotType = 'poison'; }
      }
      // Generic DoT (FX status "dot") ticks like a light burn
      if (dotPow > 0) {
        const raw = Math.max(6, Math.round(f.maxHp * 0.012 * dotPow * pctHpEffectScale));
        const cap = dotTickCapOf('dot');
        const d = Math.min(cap, raw);
        dotTicksTotal += 1;
        if (cap < raw) dotTicksCapped += 1;
        delta -= d;
        if (d > dotTop) { dotTop = d; dotType = 'dot'; }
      }
      // bleed (battle-arena): кровотечение — DoT со своей иконкой (🩸), тикает
      // между ожогом и ядом и стакается так же.
      if (bleedPow > 0) {
        const raw = Math.max(7, Math.round(f.maxHp * 0.014 * bleedPow * pctHpEffectScale));
        const cap = dotTickCapOf('bleed');
        const d = Math.min(cap, raw);
        dotTicksTotal += 1;
        if (cap < raw) dotTicksCapped += 1;
        delta -= d;
        if (d > dotTop) { dotTop = d; dotType = 'bleed'; }
      }
      // ПОТОЛОК УРОНА ПО ВРЕМЕНИ (1.9.68, вместе со стаками).
      //
      // Тик считается в процентах от максимума HP ЦЕЛИ. Со стаками сила ожога
      // растёт втрое, и по мировому боссу с 30 млн HP один тик доходил бы до
      // 2.7 млн — то же самое, на чём в 1.9.64 погорел «урон в процентах от HP».
      // Суммарный тик по времени ограничен DOT_TICK_CAP_PCT от максимума цели:
      // стаки остаются осмысленными на героях и не ломают боссов.
      const dotCap = Math.max(6, Math.round(f.maxHp * DOT_TICK_CAP_PCT * pctHpEffectScale));
      if (delta < -dotCap) {
        if (dotTop > dotCap) dotTop = dotCap;
        delta = -dotCap;
      }
      if (regenPow > 0) {
        // Бюджетный режим (боссы): прежняя формула с полом 0.25. Бой на
        // уничтожение: реген затухает до нуля вместе с остальным лечением.
        const regenScale = round >= suddenDeathFrom
          ? (budgetMode ? Math.max(0.25, 1 - 0.2 * (round - suddenDeathFrom + 1)) : sdHealScale())
          : 1;
        const antiHealMult = antiHealFactor(f, round);
        delta += Math.max(8, Math.round(f.maxHp * 0.02 * regenPow * regenScale * antiHealMult * pctHpEffectScale));
      }
      if (delta === 0) return;
      const before = f.curHp;
      f.curHp = Math.max(0, Math.min(f.maxHp, f.curHp + delta));
      if (before === f.curHp) return;
      // DoT (burn/poison/dot) can kill — give cheatDeath and Void Clock the same
      // protection they get against direct hits, so a burn/poison tick doesn't
      // bypass a death-prevention mechanic the player paid for.
      if (delta < 0 && f.curHp <= 0) {
        const alliesOfTarget = sideTeam(f);
        const voidClockBearer = alliesOfTarget.find(
          (a) => a.mythicTraitKey === 'void_clock' && a.curHp > 0 && !a.voidClockUsed,
        );
        if (voidClockBearer) {
          f.curHp = 1;
          voidClockBearer.voidClockUsed = true;
          f.skipNextTurn = true;
          log.push({
            round,
            attacker: voidClockBearer.name,
            target: f.name,
            attackerId: voidClockBearer.combatantId,
            targetId: f.combatantId,
            attackerSide: voidClockBearer.side,
            targetSide: f.side,
            damage: 0,
            targetHpLeft: 1,
            kind: 'buff',
            skillName: 'Void Clock',
            actionType: 'mythic',
            attackerRage: voidClockBearer.rage,
            targetRage: f.rage,
          });
        } else if (f.cheatDeath && !f.cheatDeathUsed) {
          f.curHp = 1;
          f.cheatDeathUsed = true;
          // Видимое спасение от DoT-тика (см. такую же запись в pushHit)
          log.push({
            round,
            attacker: f.name,
            target: f.name,
            attackerId: f.combatantId,
            targetId: f.combatantId,
            attackerSide: f.side,
            targetSide: f.side,
            damage: 0,
            targetHpLeft: 1,
            kind: 'buff',
            skillName: 'Cheat Death',
            actionType: 'cheat_death',
            attackerRage: f.rage,
            targetRage: f.rage,
          });
        }
      }
      // DoT-тик тоже может убить: soulward стороны павшего срабатывает и здесь
      // (спасённые Void Clock / cheat-death имеют curHp 1 — сюда не попадают).
      if (f.curHp <= 0) noteFighterDeath(f);
      tryAbyssalDominion(f);
      log.push({
        round,
        attacker: f.name,
        target: f.name,
        attackerId: f.combatantId,
        targetId: f.combatantId,
        attackerSide: f.side,
        targetSide: f.side,
        damage: before - f.curHp,
        targetHpLeft: f.curHp,
        kind: delta < 0 ? 'dot' : 'regen',
        dotType: delta < 0 ? dotType : undefined,
        skillName: null,
        actionType: 'status_tick',
        attackerRage: f.rage,
        targetRage: f.rage,
      });
    });
  }

  function actTurn(fighter, enemies, allies) {
    if (fighter.curHp <= 0) return;
    tickCooldowns(fighter);

    if (fighter.skipNextTurn) {
      fighter.skipNextTurn = false;
      log.push({
        round, attacker: fighter.name, target: fighter.name,
        attackerId: fighter.combatantId, targetId: fighter.combatantId,
        attackerSide: fighter.side, targetSide: fighter.side,
        damage: 0, targetHpLeft: fighter.curHp, kind: 'skip',
        skillName: 'Void Clock', actionType: 'mythic_delay',
        attackerRage: fighter.rage, targetRage: fighter.rage,
      });
      return;
    }

    // Пропуск хода по контролю (stun/freeze). Затухание СОВМЕСТНОЕ: за один
    // пропущенный ход уменьшаются ВСЕ статусы из CC_SKIP_TURN, а не только
    // первый. Иначе связка stun(2)+freeze(1) давала 3 пропуска подряд — два
    // разных типа контроля складывались аддитивно в обход затухания (DR
    // считается per-type и такую связку не видел). Суммарный пропуск теперь —
    // максимум из длительностей, как и задумано для одного статуса.
    const ccList = (fighter.statuses || []).filter(
      (s) => CC_SKIP_TURN.has(s.type) && (s.remainingSkips || 0) > 0,
    );
    if (ccList.length) {
      const cc = ccList.reduce((m, s) => ((s.remainingSkips || 0) > (m.remainingSkips || 0) ? s : m), ccList[0]);
      for (const s of ccList) {
        s.remainingSkips -= 1;
        if (s.remainingSkips <= 0) fighter.statuses = fighter.statuses.filter((x) => x !== s);
      }
      log.push({
        round, attacker: fighter.name, target: fighter.name,
        attackerId: fighter.combatantId, targetId: fighter.combatantId,
        attackerSide: fighter.side, targetSide: fighter.side,
        damage: 0, targetHpLeft: fighter.curHp, kind: 'skip',
        skillName: null, actionType: 'skip',
        statusApply: cc.type, statusDuration: Math.max(1, (cc.remainingSkips || 0) + 1),
        attackerRage: fighter.rage, targetRage: fighter.rage,
      });
      return;
    }

    const liveEnemies = enemies.filter(e => e.curHp > 0);
    if (!liveEnemies.length) return;

    const focus = fighter.side === 'A' ? focusTargetName : null;
    const skillsBlocked = hasActiveStatus(fighter, CC_BLOCK_SKILLS, round);
    const action = chooseAction(fighter, { skillsBlocked, round }, rng);
    fighter.rage = Math.min(RAGE_MAX, (fighter.rage || 0) + RAGE_PER_ACTION);
    const base = baseDamage(fighter);

    /**
     * Воскрешение павшего союзника (battle-arena: ульты Soul Gate / Undying
     * Rebirth, behavior.revive — доля maxHp, с которой союзник встаёт).
     * Донор воскрешает первого павшего; павших нет — воскрешать некого,
     * навык просто делает своё лечение (revive молча пропускается).
     * Воскрешённый очищается от статусов и сможет погибнуть снова
     * (deathHandled сброшен — soulward на повторной гибели сработает).
     * Паритет с донором: cheatDeathUsed, ярость и кулдауны НЕ сбрасываются —
     * донор чистит только статусы. Сознательно оставлено: бесплатный второй
     * cheat-death на одном бойце ломал бы ценность спасения от смерти.
     */
    function maybeReviveFallenAlly(skill, behavior) {
      const frac = Math.min(0.9, Number(behavior?.revive) || 0);
      if (frac <= 0) return;
      const fallen = allies.filter((al) => al.curHp <= 0);
      if (!fallen.length) return;
      const target = fallen[0];
      target.curHp = Math.max(1, Math.round(target.maxHp * frac));
      target.statuses = [];
      target.deathHandled = false;
      log.push({
        round,
        attacker: fighter.name,
        target: target.name,
        attackerId: fighter.combatantId,
        targetId: target.combatantId,
        attackerSide: fighter.side,
        targetSide: target.side,
        damage: 0,
        targetHpLeft: target.curHp,
        kind: 'revive',
        skillName: skill.name,
        skillNameKey: skill.nameKey || null,
        actionType: 'revive',
        attackerRage: fighter.rage,
        targetRage: target.rage,
      });
    }

    function applyHealToTarget(target, skill, healAmount) {
      if (healAmount <= 0) return;
      const antiHealMult = antiHealFactor(target, round);
      // sdHealScale: в бою на уничтожение лечение навыками затухает в sudden
      // death (до нуля) — гарантия, что бой кончится добиванием, а не пределом.
      const effectiveHeal = Math.round(healAmount * antiHealMult * sdHealScale());
      if (effectiveHeal <= 0) return;
      target.curHp = Math.min(target.maxHp, target.curHp + effectiveHeal);
      const fx = catalogFx(resolveSkillFx(skill.name, 'heal', 'support', skill), skill);
      log.push({
        round, attacker: fighter.name, target: target.name,
        attackerId: fighter.combatantId, targetId: target.combatantId,
        attackerSide: fighter.side, targetSide: target.side,
        damage: -effectiveHeal, targetHpLeft: target.curHp, kind: 'heal', skillName: skill.name,
        skillNameKey: skill.nameKey || null,
        actionType: 'support',
        attackerRage: fighter.rage, targetRage: target.rage,
        fxType: fx.groundFx, statusApply: fx.statusApply, statusDuration: fx.statusDuration,
      });
      if (fx.statusApply && fx.statusDuration > 0) {
        const statusPow = skillLevelScale(skill, SKILL_STEP_HERO);
        const duration = Math.max(1, Math.round(fx.statusDuration * skillLevelScale(skill, SKILL_STEP_SOFT, 1.8)));
        applyStatusToTarget(target, fx.statusApply, duration, round, statusPow, null, fighter, skill);
      }
    }

    function logBuffAction(skill, appliedStatuses = []) {
      const priority = ['freeze', 'stun', 'silence', 'blind', 'curse', 'mark', 'anti_heal', 'slow', 'taunt', 'shield', 'evasion', 'haste', 'buff_crit', 'buff', 'regen'];
      const primary = priority
        .map((t) => appliedStatuses.find((s) => s.type === t))
        .find(Boolean)
        || appliedStatuses.find((s) => s.type !== 'cleanse')
        || appliedStatuses[0]
        || null;
      const fxMap = {
        slow: 'ice', freeze: 'arcane', stun: 'arcane', shield: 'shield', buff: 'buff', buff_crit: 'buff',
        evasion: 'wind', haste: 'wind', taunt: 'shield', silence: 'dark', blind: 'dark', mark: 'physical', anti_heal: 'dark',
        curse: 'dark', regen: 'heal', thorns: 'shield',
      };
      log.push({
        round,
        attacker: fighter.name,
        target: primary?.target || fighter.name,
        attackerId: fighter.combatantId,
        attackerSide: fighter.side,
        // Иконки/эффекты цели по id — иначе в зеркалках бафф ложится на врага
        targetId: primary?.targetId || fighter.combatantId,
        targetSide: primary?.targetSide || fighter.side,
        damage: 0,
        targetHpLeft: fighter.curHp,
        kind: 'buff',
        skillName: skill.name,
        skillNameKey: skill.nameKey || null,
        actionType: 'buff',
        attackerRage: fighter.rage,
        targetRage: fighter.rage,
        fxType: fxMap[primary?.type] || 'buff',
        statusApply: primary?.type && primary.type !== 'cleanse' ? primary.type : null,
        statusDuration: primary?.duration || 0,
        appliedStatuses,
      });
    }

    function applyGuardBuffsIfNeeded(skill) {
      const behavior = resolveSkillBehavior(skill);
      if (!skillHasDamage(skill)) return null;
      if (!(behavior.shield || behavior.buffDef || behavior.buffAtk || behavior.buffCrit
        || behavior.buffEvasion || behavior.haste || behavior.taunt || behavior.cleanse || behavior.reflect)) {
        return null;
      }
      return applyUtilityBuffEffects(fighter, allies, skill, round, enemies);
    }

    function applySupportHeal(skill, healFallback = 0.18) {
      const behavior = resolveSkillBehavior(skill);
      // Воскрешение — до лечения: павший союзник встаёт и тоже получает хил
      // (донор сначала reviveUnit, потом heal по живым целям).
      maybeReviveFallenAlly(skill, behavior);
      const liveAllies = allies.filter((f) => f.curHp > 0);
      const rawHealPct = Number(skill?.healPct || 0);
      if (rawHealPct <= 0 && isPureUtilitySkill(skill)) {
        const util = applyUtilityBuffEffects(fighter, allies, skill, round, enemies);
        if (behavior.taunt) applyStatusToTarget(fighter, 'taunt', Math.max(1, Number(skill?.durationTurns) || 2), round, 1);
        logBuffAction(skill, util.applied);
        return;
      }
      // Explicit combat fields with healPct=0: no silent fallback heal
      if (rawHealPct <= 0 && skillHasExplicitCombatFields(skill)) {
        return;
      }
      const healMult = (rawHealPct > 0
        ? skillHealMultiplier(skill, healFallback)
        : healFallback * 0.45) * skillLevelScale(skill, SKILL_STEP_SOFT) * supportHealFactor(fighter, allies) * seasonHealMult(seasonModifier);
      // Утилити-эффекты навыка, который ВДОБАВОК лечит (2.0.11). Раньше эта
      // ветка выходила из applySupportHeal раньше вызова applyUtilityBuffEffects,
      // и всё, кроме самого лечения, пропадало: «Heals all allies and clears weak
      // debuffs» не снимал ничего, «raises squad defence and strips curses» не
      // снимал и не поднимал. У чистых утилити-навыков (healPct = 0) те же флаги
      // работали — отсюда и разное поведение двух навыков одного лекаря.
      const utilityApplied = applyUtilityBuffEffects(fighter, allies, skill, round, enemies);
      const healEach = Math.round((fighter.maxHp || 600) * Math.min(0.55, healMult) * (behavior.teamHeal ? 0.72 : 1) * pctHpEffectScale);

      if (behavior.teamHeal && liveAllies.length > 1) {
        liveAllies.forEach((ally) => applyHealToTarget(ally, skill, healEach));
      } else {
        const target = liveAllies.reduce((min, f) =>
          (f.curHp / f.maxHp) < (min.curHp / min.maxHp) ? f : min, fighter);
        applyHealToTarget(target, skill, healEach);
        if (healEach <= 0 && rawHealPct <= 0) {
          applyStatusToTarget(fighter, 'buff', 2, round, skillLevelScale(skill, SKILL_STEP_HERO));
        }
      }

      // Чисто-хильные навыки (damagePct=0, healPct>0) не проходят через
      // applyGuardBuffsIfNeeded — behavior-баффы союзникам (shield/cleanse/ATK/
      // CRIT/regen) и контроль по врагам применяем здесь (Sister's Ward,
      // Saint's Light, Candle Benediction, Chain Drag, Matriarch's Claim, ...).
      // Ударные навыки (damagePct>0) баффаются в power/hybrid-ветках — не дублируем.
      const healUtility = !skillHasDamage(skill) && (behavior.shield || behavior.buffDef
        || behavior.buffAtk || behavior.buffCrit || behavior.buffEvasion || behavior.haste || behavior.regen
        || behavior.cleanse || behavior.selfCurse || behavior.taunt || behavior.reflect
        || behavior.slow || behavior.stun || behavior.freeze || behavior.silence
        || behavior.blind || behavior.mark || behavior.antiHeal || behavior.curse);
      if (healUtility) {
        const util = applyUtilityBuffEffects(fighter, allies, skill, round, enemies);
        logBuffAction(skill, util.applied);
      }
      // taunt/reflect уже применены выше через applyUtilityBuffEffects
      if (behavior.taunt && !healUtility) {
        applyStatusToTarget(fighter, 'taunt', 2, round, 1);
      }
      // Reflect на heal-навыке (Dragon Wing Guard): шипы союзникам вместе с
      // лечением — heal-путь не проходит через applyUtilityBuffEffects.
      if (behavior.reflect && liveAllies.length && !healUtility) {
        const refDur = Math.max(1, Math.round(Number(behavior.reflect.duration) || 2));
        const refPow = Math.max(0.5, Math.min(2.5, Number(behavior.reflect.power) || 1));
        const applied = liveAllies.map((ally) => {
          applyStatusToTarget(ally, 'thorns', refDur, round, refPow);
          return { type: 'thorns', target: ally.name, duration: refDur };
        });
        logBuffAction(skill, applied);
      }
    }

    function applyCleaveSplash(primaryTarget, skill, actionMult, hitKind, actionType) {
      const behavior = resolveSkillBehavior(skill);
      // 2.0.19: пятый уровень сам даёт рикошет по второй цели. Раньше это было
      // свойством отдельных навыков (behavior.splash); теперь ещё и ступень
      // прокачки — «+1 цель» из Watcher of Realms. Числами снаряжение такое
      // не покупает: удар по двоим вместо одного не выражается в процентах.
      const fromLevel = hasSkillPerk(fighter, skill, SKILL_SPLASH_LEVEL);
      if (!behavior.splash && !fromLevel) return;
      // Шипы первой цели могли убить атакующего — мёртвый боец не бьёт вторую
      // цель (тот же гейт, что у AoE-пути выше: иначе труп наносил урон со
      // всеми on-hit пассивками и вампиризмом).
      if (fighter.curHp <= 0) return;
      const others = enemies.filter((e) => e.curHp > 0 && e.name !== primaryTarget.name);
      if (!others.length) return;
      const second = others.reduce((best, e) => (e.curHp < best.curHp ? e : best), others[0]);
      const splashMult = Math.max(0.35, actionMult * 0.5);
      // Рикошет помечаем в логе (isSplash): он идёт тем же именем навыка и вдвое
      // слабее — без пометки игрок видел мелкие цифры навыка и решал, что
      // прокачка не работает (жалоба 2026-09: «прокачал — бьёт как раньше»).
      const markSplash = (from, tgt) => {
        for (let i = from; i < log.length; i += 1) {
          if (log[i] && log[i].targetId === tgt.combatantId && log[i].skillName === skill.name) log[i].isSplash = true;
        }
      };
      let from = log.length;
      const { damage, isCrit } = resolveHit(fighter, base * splashMult, rng, round);
      pushHit(fighter, second, damage, isCrit, hitKind, skill.name, actionType, skill);
      markSplash(from, second);
      // Девятый уровень (2.1.x): рикошет идёт дальше — в третью цель той же силы.
      if (!hasSkillPerk(fighter, skill, SKILL_SPLASH2_LEVEL) || fighter.curHp <= 0) return;
      const rest = enemies.filter((e) => e.curHp > 0 && e.name !== primaryTarget.name && e.name !== second.name);
      if (!rest.length) return;
      const third = rest.reduce((best, e) => (e.curHp < best.curHp ? e : best), rest[0]);
      from = log.length;
      const hit3 = resolveHit(fighter, base * splashMult, rng, round);
      pushHit(fighter, third, hit3.damage, hit3.isCrit, hitKind, skill.name, actionType, skill);
      markSplash(from, third);
    }

    // preferHighAtk (Blade Orbit): цель — живой враг с макс. str+int вместо
    // стандартного pickTarget.
    function pickSkillTarget(behavior) {
      const live = enemies.filter((e) => e.curHp > 0);
      if (!live.length) return null;
      if (behavior.preferHighAtk) {
        return live.reduce((best, e) =>
          ((e.stats.str + e.stats.int) > (best.stats.str + best.stats.int) ? e : best), live[0]);
      }
      // battle-arena: таргет «lowest» — живой враг с минимальным HP.
      if (behavior.preferLowHp) {
        return live.reduce((best, e) => (e.curHp < best.curHp ? e : best), live[0]);
      }
      return pickTarget(fighter, live, focus, rng, round);
    }

    // doubleHit: второй удар по той же цели с ×0.6 урона, тоже через pushHit
    function maybeDoubleHit(behavior, first, actionMult, hitKind, actionType) {
      if (!behavior.doubleHit || !first.landed) return;
      if (fighter.curHp <= 0 || first.tgt.curHp <= 0) return;
      const { damage, isCrit } = resolveHit(fighter, base * actionMult * 0.6, rng, round);
      pushHit(fighter, first.tgt, damage, isCrit, hitKind, action.skill.name, actionType, action.skill);
    }

    // extraAttack: шанс бесплатно повторить навык один раз (кулдаун уже
    // выставлен; повтор не вызывает новый повтор — цепочек нет by design).
    // Скорость атаки (2.1.x, аудит боя): шанс дополнительного удара после
    // АТАКУЮЩЕГО навыка, а не только после обычной атаки. Навыки выходят каждый
    // раз, как готовы, и обычных атак почти нет — стат был пустышкой (+10 п. →
    // 50.8% побед в зеркале). Удар после навыка — половина базового урона.
    function maybeAttackSpeedHit() {
      const atkSpdSkill = fighter.equipSpecials?.attackSpeed || 0;
      if (!(atkSpdSkill > 0) || fighter.curHp <= 0 || rng() >= atkSpdSkill) return;
      const live3 = enemies.filter((e) => e.curHp > 0);
      if (!live3.length) return;
      const tgt3 = pickTarget(fighter, live3, focus, rng, round);
      const extra3 = resolveHit(fighter, base * 0.5, rng, round);
      pushHit(fighter, tgt3, extra3.damage, extra3.isCrit, 'attack', 'Доп. удар', 'attack', null);
    }

    function maybeExtraAttack(behavior, first, strike) {
      if (!behavior.extraAttack || !first?.landed || fighter.curHp <= 0) return;
      if (rng() < Math.min(1, Number(behavior.extraAttack.chance) || 0)) {
        strike();
      }
    }

    if (action.type === 'aoe') {
      const behavior = resolveSkillBehavior(action.skill);
      // Само/командные баффы AoE-навыка (щит, провокация, +атака, укреп): power/
      // hybrid-ветки их применяют, а площадная — нет, и «Challenge» не провоцировал,
      // «щит себе» у Everflame не появлялся. Применяем тем же путём, что и удары.
      const aoeGuard = applyGuardBuffsIfNeeded(action.skill);
      if (aoeGuard?.applied?.length) logBuffAction(action.skill, aoeGuard.applied);
      const actionMult = skillDamageMultiplier(action.skill, 0.65, fighter) * skillLevelScale(action.skill, SKILL_STEP_HERO)
        * deadPerkDamageMult(fighter, action.skill);
      const hitKind = (action.skill?.slot === 4) ? 'ultimate' : 'aoe';
      const strikeAll = (targets) => {
        let landed = false;
        for (const tgt of targets) {
          // Thorns from an earlier target can kill the caster mid-swing — stop the
          // AoE immediately so a dead attacker doesn't keep hitting the rest.
          if (fighter.curHp <= 0) break;
          const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
          if (pushHit(fighter, tgt, damage, isCrit, hitKind, action.skill.name, 'aoe', action.skill)) landed = true;
        }
        return landed;
      };
      const landed = strikeAll(liveEnemies);
      // extraAttack: шанс бесплатно повторить веер по ещё живым врагам (кулдаун
      // уже выставлен; повтор не может триггерить ещё один повтор).
      if (landed && fighter.curHp > 0 && behavior.extraAttack
        && rng() < Math.min(1, Number(behavior.extraAttack.chance) || 0)) {
        strikeAll(enemies.filter((e) => e.curHp > 0));
      }
      // Hybrid AoE (Bloodstorm, Siphon, …): area damage then heal
      if (skillHasHeal(action.skill)) applySupportHeal(action.skill, 0.14);
      if (landed) maybeAttackSpeedHit();
      return;
    }

    if (action.type === 'buff') {
      const util = applyUtilityBuffEffects(fighter, allies, action.skill, round, enemies);
      logBuffAction(action.skill, util.applied);
      return;
    }

    if (action.type === 'support') {
      if (isPureUtilitySkill(action.skill)) {
        const util = applyUtilityBuffEffects(fighter, allies, action.skill, round, enemies);
        logBuffAction(action.skill, util.applied);
        return;
      }
      applySupportHeal(action.skill, 0.18);
      // Only poke when skill has no explicit combat fields (legacy) and no heal.
      const canPoke = !skillHasDamage(action.skill)
        && !skillHasHeal(action.skill)
        && !isPureUtilitySkill(action.skill)
        && !skillHasExplicitCombatFields(action.skill);
      if (canPoke) {
        const buffDamage = Math.round(base * 0.35 * skillLevelScale(action.skill, SKILL_STEP_SOFT));
        if (buffDamage > 0) {
          const tgt = pickTarget(fighter, liveEnemies, focus, rng, round);
          const hit = resolveHit(fighter, buffDamage, rng, round);
          pushHit(fighter, tgt, hit.damage, hit.isCrit, 'power', action.skill.name, 'support', action.skill);
        }
      }
      return;
    }

    if (action.type === 'hybrid') {
      if (skillHasHeal(action.skill)) applySupportHeal(action.skill, 0.14);
      const behavior = resolveSkillBehavior(action.skill);
      const guard = applyGuardBuffsIfNeeded(action.skill);
      // Логируем guard-баффы и для hybrid с healPct>0: heal-ветка (applySupportHeal)
      // для damage-навыков buff-лог не пишет, так что двойной записи не будет.
      if (guard?.applied?.length) {
        logBuffAction(action.skill, guard.applied);
      }
      const actionMult = skillDamageMultiplier(action.skill, 1.25, fighter) * skillLevelScale(action.skill, SKILL_STEP_HERO)
        * deadPerkDamageMult(fighter, action.skill);
      const strike = () => {
        const tgt = pickSkillTarget(behavior);
        if (!tgt) return null;
        const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
        const landed = pushHit(fighter, tgt, damage, isCrit, 'power', action.skill.name, 'hybrid', action.skill);
        const res = { tgt, landed };
        maybeDoubleHit(behavior, res, actionMult, 'power', 'hybrid');
        return res;
      };
      const first = strike();
      if (!first) return;
      applyCleaveSplash(first.tgt, action.skill, actionMult, 'power', 'hybrid');
      maybeExtraAttack(behavior, first, strike);
      maybeAttackSpeedHit();
      return;
    }

    if (action.type === 'ultimate') {
      const ultHeal = Number(action.skill?.healPct || 0);
      const ultDamage = Number(action.skill?.damagePct || 0);
      if (isPureUtilitySkill(action.skill) || (ultDamage <= 0 && ultHeal <= 0 && skillHasExplicitCombatFields(action.skill))) {
        const util = applyUtilityBuffEffects(fighter, allies, action.skill, round, enemies);
        logBuffAction(action.skill, util.applied);
        return;
      }
      if (ultHeal > 0 && ultDamage <= 0) {
        applySupportHeal(action.skill, ultHeal / 100);
        return;
      }
      // Slot-4 AoE ultimates keep area targeting with ultimate FX/kind.
      if (isAoeSkill(action.skill)) {
        const actionMult = skillDamageMultiplier(action.skill, 0.85, fighter) * skillLevelScale(action.skill, SKILL_STEP_HERO)
          * deadPerkDamageMult(fighter, action.skill);
        for (const tgt of liveEnemies) {
          if (fighter.curHp <= 0) break; // dead caster stops the ultimate AoE
          const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
          pushHit(fighter, tgt, damage, isCrit, 'ultimate', action.skill.name, 'ultimate', action.skill);
        }
        if (skillHasHeal(action.skill)) applySupportHeal(action.skill, 0.14);
        return;
      }
      const tgt = pickTarget(fighter, liveEnemies, focus, rng, round);
      const actionMult = skillDamageMultiplier(action.skill, 2.2, fighter) * skillLevelScale(action.skill, SKILL_STEP_HERO)
        * deadPerkDamageMult(fighter, action.skill);
      const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
      pushHit(fighter, tgt, damage, isCrit, 'ultimate', action.skill.name, 'ultimate', action.skill);
      // Одиночная ульта тоже задевает вторую цель на пятом уровне.
      applyCleaveSplash(tgt, action.skill, actionMult, 'ultimate', 'ultimate');
      if (ultHeal > 0) applySupportHeal(action.skill, ultHeal / 100);
      return;
    }

    if (action.type === 'rage_power') {
      const tgt = pickTarget(fighter, liveEnemies, focus, rng, round);
      const { damage, isCrit } = resolveHit(fighter, base * 1.85, rng, round);
      pushHit(fighter, tgt, damage, isCrit, 'power', 'Прорыв ярости', 'ultimate', null);
      return;
    }

    if (action.type === 'power') {
      const behavior = resolveSkillBehavior(action.skill);
      const guard = applyGuardBuffsIfNeeded(action.skill);
      if (guard?.applied?.length) logBuffAction(action.skill, guard.applied);
      const actionMult = skillDamageMultiplier(action.skill, 1.4, fighter) * skillLevelScale(action.skill, SKILL_STEP_HERO)
        * deadPerkDamageMult(fighter, action.skill);
      const strike = () => {
        const tgt = pickSkillTarget(behavior);
        if (!tgt) return null;
        const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
        const landed = pushHit(fighter, tgt, damage, isCrit, 'power', action.skill.name, 'power', action.skill);
        const res = { tgt, landed };
        maybeDoubleHit(behavior, res, actionMult, 'power', 'power');
        return res;
      };
      const first = strike();
      if (!first) return;
      applyCleaveSplash(first.tgt, action.skill, actionMult, 'power', 'power');
      maybeExtraAttack(behavior, first, strike);
      maybeAttackSpeedHit();
      return;
    }

    const tgt = pickTarget(fighter, liveEnemies, focus, rng, round);
    const { damage, isCrit } = resolveHit(fighter, base, rng, round);
    pushHit(fighter, tgt, damage, isCrit, 'attack', null, 'attack');

    const atkSpd = fighter.equipSpecials?.attackSpeed || 0;
    if (atkSpd > 0 && rng() < atkSpd && tgt.curHp > 0) {
      const live2 = enemies.filter(e => e.curHp > 0);
      if (live2.length) {
        const tgt2 = pickTarget(fighter, live2, focus, rng, round);
        const extra = resolveHit(fighter, base * 0.75, rng, round);
        pushHit(fighter, tgt2, extra.damage, extra.isCrit, 'attack', 'Доп. удар', 'attack', null);
      }
    }
  }

  while (aliveA().length > 0 && aliveB().length > 0 && round <= maxRounds) {
    expireStatuses([...a, ...b], round);
    applyRoundStatusEffects([...a, ...b]);
    // Тиковые пассивки battle-arena (naturebond/starblessing/timeless/moonborn/
    // valor) — сразу после тика статусов, как tickStatuses в доноре.
    applyPassiveRoundHeals();
    const order = [...aliveA(), ...aliveB()]
      .map((f) => {
        const slowPow = statusPower(f, 'slow', round);
        const hastePow = statusPower(f, 'haste', round);
        // Скорость = agi. Замедление и ускорение симметричны (±18% за единицу
        // силы статуса), каждое со своим потолком: подряд висящие баффы не
        // должны выкручивать очередь до бесконечности.
        const agiMult = (slowPow > 0 ? Math.max(0.45, 1 - 0.18 * slowPow) : 1)
          * (hastePow > 0 ? Math.min(1.8, 1 + 0.18 * hastePow) : 1);
        return { f, roll: f.stats.agi * agiMult * (0.85 + rng() * 0.3) };
      })
      .sort((x, y) => y.roll - x.roll)
      .map((x) => x.f);

    for (const fighter of order) {
      if (fighter.curHp <= 0) continue;
      if (aliveA().length === 0 || aliveB().length === 0) break;
      if (fighter.side === 'A') actTurn(fighter, b, a);
      else actTurn(fighter, a, b);
    }
    round++;
  }

  const timedOut = aliveA().length > 0 && aliveB().length > 0;
  let winner = aliveA().length > aliveB().length ? 'A'
    : aliveB().length > aliveA().length ? 'B' : 'draw';
  if (winner === 'draw') {
    const hpSum = (list) => list.reduce((s, h) => s + h.curHp, 0);
    const maxSum = (list) => list.reduce((s, h) => s + h.maxHp, 0);
    const pctA = maxSum(a) > 0 ? hpSum(a) / maxSum(a) : 0;
    const pctB = maxSum(b) > 0 ? hpSum(b) / maxSum(b) : 0;
    if (pctA > pctB + 0.001) winner = 'A';
    else if (pctB > pctA + 0.001) winner = 'B';
    else if (timedOut) {
      // Near-equal HP%: break ties by damage dealt (regen stalemates).
      const dmgDealt = (side) => log.reduce((s, e) => {
        if (!(e.damage > 0)) return s;
        const fromA = e.attackerSide === 'A';
        if (side === 'A' && fromA) return s + e.damage;
        if (side === 'B' && !fromA) return s + e.damage;
        return s;
      }, 0);
      const dA = dmgDealt('A');
      const dB = dmgDealt('B');
      if (dA > dB) winner = 'A';
      else if (dB > dA) winner = 'B';
    }
  }

  const battlerPower = estimateBattlerPower;
  const serializeSide = (side) => side.map((h) => ({
    combatantId: h.combatantId,
    name: h.name,
    // Ключ i18n имени юнита (монстры/боссы/стражи); фронт: t(nameKey) || name.
    nameKey: h.nameKey || null,
    templateId: h.templateId,
    monsterId: h.monsterId || null,
    unitType: h.unitType || (h.monsterId ? 'monster' : null),
    image: h.image || null,
    hpLeft: h.curHp,
    maxHp: h.maxHp,
    // HP на старте боя (после пассивок/ауры, до первого хода). Реплею клиента
    // нужна та же шкала, что у targetHpLeft в логе: иначе полоска HP считалась
    // от своих статов арены, а текущее значение — от серверного абсолюта.
    startHp: Number.isFinite(h.startHp) ? h.startHp : h.maxHp,
    role: h.role,
    element: h.element || null,
    isBoss: !!h.isBoss,
    // Строй игрока (formation.js) решает исход боя, но раньше клиент об этом
    // не знал и рисовал "фронт" своей эвристикой (роль "танк"/средний живой) —
    // расходилось с тем, кого реально бьют первым. null — отряд без разметки
    // строя (PvE-враги, старые бои): клиент остаётся на прежней эвристике.
    formationSlot: Number.isFinite(h.formationSlot) ? h.formationSlot : null,
    isFront: Number.isFinite(h.formationSlot) ? h.formationSlot === 0 : null,
    statuses: (h.statuses || [])
      .filter((s) => s && s.type)
      .map((s) => ({
        type: s.type,
        power: s.power || 1,
        expiresRound: s.expiresRound,
      })),
  }));
  return {
    winner, log,
    // Версия формата лога для реплея клиента: движок боя сообщает свою в
    // ba:ready, и хост пересоздаёт устаревший (открытый до деплоя) движок.
    logVersion: BATTLE_LOG_VERSION,
    teamAResult: serializeSide(a),
    teamBResult: serializeSide(b),
    powerA: a.reduce((s, h) => s + battlerPower(h), 0),
    powerB: b.reduce((s, h) => s + battlerPower(h), 0),
    // Наблюдаемость капа DoT: тиков за бой и сколько из них урезал кап
    // (ненулевое только против целей с capDotTicks — боевой копии мирового босса).
    dotTicksTotal,
    dotTicksCapped,
  };
}

module.exports = {
  BATTLE_LOG_VERSION,
  skillsPowerFactor,
  SKILL_POWER_DAMAGE,
  SKILL_POWER_HEAL,
  SKILL_POWER_BEHAVIOR,
  SKILLS_FROM_ROUND,
  MIN_SKILL_COOLDOWN,
  // Пассивки battle-arena: список id, которые понимает движок (для теста
  // конфига — каждая пассивка ростера обязана быть из этого списка).
  BA_PASSIVE_IDS,
  counterRoleFor,
  baseDodgeChance,
  roleFamily,
  ROLE_COUNTER,
  SAME_ELEMENT_BONUS,
  squadElement,
  applySquadElementBonus,
  MYTHIC_RIVALRY_HP_PENALTY,
  mythicCount,
  applyMythicRivalry,
  ACC_CRIT_COEF,
  ACC_CRIT_SOFT_CAP,
  CRIT_CHANCE_CAP,
  CRIT_MULT_CAP,
  ACC_CRIT_DMG_PER_POINT,
  ACC_CRIT_DMG_CAP,
  accCritDamageBonus,
  RARITY_CRIT_MULT,
  baseCritMultiplier,
  PASSIVE_LEVEL_STEP,
  intShare,
  intHealFactor,
  intCcFactor,
  intCcResist,
  STAT_DEF_ATTACK_WEIGHT,
  STAT_DEF_MAX,
  statDefenseValue,
  accuracyPierce,
  statDefenseMitigation,
  MONSTER_WEAKNESS_BONUS,
  BOSS_BATTLE_ROUNDS,
  ELIMINATION_MAX_ROUNDS,
  SUDDEN_DEATH_FROM_ROUND,
  MAX_ROUNDS_HARD_CAP,
  inferRole,
  simulateBattle,
  createSeededRng,
  estimateBattlerPower,
  DOT_TICK_CAP_MULT,
  expectedHitForDotCap,
  dotTickCapForCaster,
  buildCombatReport,
  skillLevelScale,
  skillDamageMultiplier,
  applyCommanderAura,
  COMMANDER_AURA,
  BOND_BUFF,
  skillCooldownRounds,
  SKILL_COOLDOWN_LEVEL,
  SKILL_SPLASH_LEVEL,
  DEAD_PERK_DAMAGE_BONUS,
  deadPerkCount,
  SKILL_COOLDOWN2_LEVEL,
  SKILL_SPLASH2_LEVEL,
  SKILL_DAMAGE_LEVELS,
  PASSIVE_DEFS,
  COMMANDER_AURA,
  BOND_BUFF,
  SKILL_DAMAGE_CAP_MULT,
  SKILL_DEEP_CAP_MULT,
  SKILL_MAX_LEVEL,
  SKILL_STEP_HERO,
  SKILL_STEP_SOFT,
  SKILL_STEP_DEEP,
  ccDurationTurns,
  CC_STEP_DURATION,
  CC_DURATION_CAP,
  antiHealFactor,
  classifySkillAction,
  supportHealFactor,
  COMBAT_TARGETING,
  pickTarget,
};
