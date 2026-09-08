/**
 * Сброс прокачки героя (1.9.87, постановка владельца).
 *
 * Зачем. На рынок пускаем только «чистых» героев — без уровней, навыков и
 * улучшений. Значит игроку нужен способ откатить вложенное, иначе прокачанный
 * герой становится непродаваемым навсегда, а это ловушка: качал — потерял.
 *
 * Возврат — 75% потраченного. Четверть остаётся как плата за передумал: без
 * неё прокачка и откат становятся бесплатной песочницей, а вложение перестаёт
 * быть решением.
 *
 * Валюта навыков — АЛМАЗЫ, и только они (решение владельца). Золотая
 * альтернатива для уровней 0–2 существовала в таблице цен и в роуте, хотя
 * интерфейс её не слал; вместе со сбросом она стала бы обменником золота на
 * премиум-валюту, поэтому путь оплаты золотом закрыт в /api/hero/skill/upgrade.
 * Возвращаем то же, чем платили.
 *
 * СКИДКИ. Уровни дешевеют от исследования «обучение», навыки — от лаборатории
 * (потолок 25%). Считать возврат по базовым ценам нельзя: при скидке 25% игрок
 * получал бы обратно ровно уплаченное, а прокачка становилась бы бесплатной
 * каруселью. Берём те же формулы, что и списание в /api/hero/levelup и
 * /api/hero/skill/upgrade — здесь ЗЕРКАЛО ЦЕНЫ стоило бы денег.
 */
const { heroLevelUpCost, skillUpgradeCost } = require('./economy');
const { buildingDiscount, BUILDING_MAX_DISCOUNT } = require('./building-bonuses');
const { getResearchEffect } = require('./research');
const { heroLevelUpWood } = require('./hero-progression');
const {
  HERO_STAT_DEFS, upgradeCostFor, defaultStatLevels, ensureHeroStatLevels,
} = require('./hero-stats');

/** Доля возврата. Четверть — плата за передумал. */
const REFUND_RATE = 0.75;
const share = (n, rate = REFUND_RATE) => Math.floor(Math.max(0, n) * rate);

/** Скидка на уровни героя — исследование «обучение». Как в /api/hero/levelup. */
const levelDiscount = (user) => (user ? getResearchEffect(user, 'training') : 0);
/** Скидка на навыки — лаборатория. Как в /api/hero/skill/upgrade. */
const skillDiscount = (user) => buildingDiscount(user?.buildings?.laboratoriya?.level || 1);

/** Герой «чистый»: ничего не вложено. Только такого пускаем на рынок. */
function isUntouched(hero) {
  if (!hero) return false;
  if (Math.floor(Number(hero.level) || 1) > 1) return false;
  if ((hero.skills || []).some((s) => Number(s?.level) > 0)) return false;
  const exp = hero.expertise || {};
  if (Object.values(exp).some((v) => Number(v) > 0)) return false;
  const base = defaultStatLevels();
  const lv = hero.statLevels || {};
  return Object.keys(base).every((k) => (Number(lv[k]) || base[k]) <= base[k]);
}

/**
 * Сколько вернётся за сброс уровней: золото И ДЕРЕВО — уровни стоят обоих.
 *
 * Дерево считается от уже сниженной золотой цены (heroLevelUpWood), ровно как
 * при оплате: иначе за сброс возвращалось бы больше брёвен, чем ушло.
 */
function levelRefund(hero, user = null) {
  const level = Math.max(1, Math.floor(Number(hero?.level) || 1));
  const off = 1 - levelDiscount(user);
  let gold = 0;
  let wood = 0;
  // Платили ЗА КАЖДЫЙ переход: с 1 на 2, со 2 на 3 и так далее.
  for (let l = 1; l < level; l += 1) {
    const paid = Math.round(heroLevelUpCost(l) * off);
    gold += paid;
    wood += heroLevelUpWood(paid);
  }
  return { gold: share(gold), wood: share(wood) };
}

/** Цена уровней навыков героя по таблице, с заданной скидкой. */
function skillsPriceAt(hero, discount) {
  const off = 1 - discount;
  let crystals = 0;
  for (const s of hero?.skills || []) {
    const lvl = Math.max(0, Math.floor(Number(s?.level) || 0));
    for (let l = 0; l < lvl; l += 1) {
      crystals += Math.round(skillUpgradeCost(l, 'crystals') * off);
    }
  }
  return crystals;
}

/** Сколько алмазов вернётся за сброс навыков. Навыки качаются только за них. */
function skillsRefund(hero, user = null, rate = REFUND_RATE) {
  // Возврат от ФАКТИЧЕСКИ уплаченного (поле копит роут прокачки). Расчёт по
  // ТЕКУЩЕЙ скидке лаборатории искажал цену в обе стороны: после сезонного
  // ролловера (лаборатория = 1 ур., скидка 0) сброс возвращал ~100% уплаченного
  // со скидкой — бесплатная карусель; наоборот, качал без скидки, сбросил со
  // скидкой — получал 56% вместо 75%. Для старых героев без поля — прежняя
  // формула (лучшая оценка, которую мы имеем).
  const spent = Math.floor(Number(hero?.skillCrystalsSpent) || 0);
  /**
   * ПОЛ ВОЗВРАТА (2.1.x). Жалоба владельца: «полная прокачка навыков героя —
   * 20 000, при сбросе обещают 75%, а отдают 9 500 вместо 15 000».
   *
   * Причина: счётчик уплаченного покрывает не все уровни, которые у героя
   * есть. Он появился позже самой прокачки (у старых героев часть уровней
   * куплена до учёта), и его не переносит слияние дубликатов — там уровни
   * навыков берутся МАКСИМУМОМ по слоту (server.js), а счётчик остаётся от
   * победителя. Уровни на герое есть, записи об оплате нет — и «75%»
   * превращались в произвольную долю.
   *
   * Пол — МИНИМАЛЬНО ВОЗМОЖНАЯ цена этих уровней: полная таблица со САМОЙ
   * большой скидкой лаборатории (BUILDING_MAX_DISCOUNT). Дешевле их не мог
   * купить никто, поэтому возврат ниже пола — всегда недоплата. Сверху
   * ничего не добавляем: карусель «купил со скидкой — сбросил без неё»
   * по-прежнему закрыта, ведь пол считается по МАКСИМАЛЬНОЙ скидке.
   */
  const floorPaid = skillsPriceAt(hero, BUILDING_MAX_DISCOUNT);
  if (spent > 0) return { crystals: share(Math.max(spent, floorPaid), rate) };
  return { crystals: share(skillsPriceAt(hero, skillDiscount(user)), rate) };
}

/** Сколько алмазов вернётся за сброс улучшений характеристик. */
function statLevelsRefund(hero, rate = REFUND_RATE) {
  const base = defaultStatLevels();
  const lv = hero?.statLevels || {};
  let crystals = 0;
  for (const key of Object.keys(HERO_STAT_DEFS)) {
    const cur = Math.max(base[key], Math.floor(Number(lv[key]) || base[key]));
    for (let l = base[key]; l < cur; l += 1) {
      crystals += upgradeCostFor(key, l)?.crystals || 0;
    }
  }
  return { crystals: share(crystals, rate) };
}

/** Обнулить уровни героя. Возвращает, сколько причитается. */
function resetLevel(hero, user = null) {
  const refund = levelRefund(hero, user);
  hero.level = 1;
  return refund;
}

/** Обнулить навыки. */
function resetSkills(hero, user = null) {
  const refund = skillsRefund(hero, user);
  for (const s of hero?.skills || []) if (s) s.level = 0;
  hero.skillCrystalsSpent = 0; // уплаченное возвращено — карусель закрыта
  return refund;
}

/**
 * Обнулить улучшения характеристик.
 *
 * Вместе с ними обнуляем и `expertise`: это ЛЕГАСИ-поле, которое при загрузке
 * вливается в statLevels (mergeHeroExpertise). Оставить его — значит вернуть
 * алмазы и тут же получить те же уровни обратно при следующем чтении профиля.
 */
function resetStatLevels(hero) {
  const refund = statLevelsRefund(hero);
  hero.statLevels = defaultStatLevels();
  if (hero.expertise) {
    for (const k of Object.keys(hero.expertise)) hero.expertise[k] = 0;
  }
  ensureHeroStatLevels(hero);
  return refund;
}

/**
 * Полная сводка для экрана: что и сколько вернёт каждый сброс.
 *
 * Считает СЕРВЕР и отдаёт готовые числа. Клиент такие формулы уже дублировал в
 * прошлом, и цена на экране расходилась со списанием — второй раз не повторяем.
 */
function resetSummary(hero, user = null) {
  return {
    refundRate: REFUND_RATE,
    untouched: isUntouched(hero),
    level: { current: Math.floor(Number(hero?.level) || 1), refund: levelRefund(hero, user) },
    skills: {
      total: (hero?.skills || []).reduce((s, x) => s + Math.max(0, Number(x?.level) || 0), 0),
      refund: skillsRefund(hero, user),
    },
    statLevels: { refund: statLevelsRefund(hero) },
  };
}

module.exports = {
  REFUND_RATE,
  isUntouched,
  levelRefund,
  skillsRefund,
  statLevelsRefund,
  resetLevel,
  resetSkills,
  resetStatLevels,
  resetSummary,
};
