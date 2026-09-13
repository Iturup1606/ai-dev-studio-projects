/**
 * Слияние героев ради звёзд (2.0.21, ТЗ владельца).
 *
 * Прежняя механика требовала только карты-дубли из рюкзака: `звёзды + 1` штук.
 * Новая просит два разных компонента — дубликаты И «любых других героев», —
 * поэтому звезда становится решением, а не накоплением: игрок отдаёт кого-то
 * из коллекции.
 *
 * Правило владельца:
 *   1-я звезда — 1 такой же герой + 1 любой ЛЕГЕНДАРНЫЙ;
 *   2-я звезда — 2 одинаковых + 2 любых других;
 *   дальше лестница продолжается тем же шагом.
 *
 * САМОЕ ВАЖНОЕ здесь — не формула, а защита. Слияние сжигает героев
 * безвозвратно, поэтому в жертвы годится только тот, кого игрок заведомо не
 * растил: без звёзд, без прокачки характеристик, без надетых вещей и не в
 * боевом отряде. Ошибиться и сжечь легендарку, которую человек выбивал неделю,
 * нельзя — откатить это будет нечем.
 */

const { defaultStatLevels } = require('./hero-stats');
const { backpackCount } = require('./backpack');

/**
 * Сколько и чего нужно для перехода на следующую звезду.
 *
 * @param {number} currentStars — сколько звёзд у героя сейчас
 * @param {string|null} heroRarity — редкость улучшаемого героя
 */
function fusionRequirements(currentStars, heroRarity = null) {
  const star = Math.max(1, Math.floor(Number(currentStars) || 1));
  return {
    // Столько же дубликатов, сколько текущая звезда: 1 → 1, 2 → 2, 3 → 3.
    sameHeroes: star,
    otherHeroes: star,
    /**
     * Жертва обязана быть ТОЙ ЖЕ редкости, что и улучшаемый герой (2.0.21,
     * замечание владельца: «на второй звезде можно любую карту выбрать, а надо
     * чтоб у лег было только легендарные, у эпика эпические»).
     *
     * Иначе легендарка растёт за счёт обычных новичков, которых у игрока
     * десятки, и звезда перестаёт что-либо стоить. Требование одной редкости
     * держит цену честной: за сильного героя платят таким же сильным.
     */
    otherRarity: heroRarity || null,
  };
}

/** Прокачивал ли игрок характеристики этого героя. */
function hasStatUpgrades(hero) {
  const base = defaultStatLevels();
  const lv = hero?.statLevels || {};
  return Object.keys(base).some((k) => (Number(lv[k]) || base[k]) > base[k]);
}

/** Надета ли на герое хоть одна вещь. */
function hasGear(hero) {
  const gear = hero?.gear;
  if (!gear || typeof gear !== 'object') return false;
  return Object.values(gear).some(Boolean);
}

/**
 * Можно ли отдать этого героя в слияние.
 *
 * Возвращает { ok, reason } — причина нужна интерфейсу: «нельзя» без
 * объяснения игрок читает как поломку и идёт писать в поддержку.
 */
function canSacrifice(hero, user, { targetUid = null } = {}) {
  if (!hero) return { ok: false, reason: 'HERO_NOT_FOUND' };
  if (hero.uid === targetUid) return { ok: false, reason: 'SAME_HERO' };
  if ((Number(hero.stars) || 1) > 1) return { ok: false, reason: 'HAS_STARS' };
  if ((Number(hero.level) || 1) > 1) return { ok: false, reason: 'HAS_LEVELS' };
  if (hasStatUpgrades(hero)) return { ok: false, reason: 'HAS_UPGRADES' };
  if (hasGear(hero)) return { ok: false, reason: 'HAS_GEAR' };
  const squad = [
    ...(Array.isArray(user?.battleTeam) ? user.battleTeam : []),
    ...(Array.isArray(user?.activeSquad) ? user.activeSquad : []),
  ].filter(Boolean);
  if (squad.includes(hero.uid)) return { ok: false, reason: 'IN_SQUAD' };
  return { ok: true, reason: null };
}

/** Понятные игроку причины отказа. */
const SACRIFICE_REASONS = {
  HERO_NOT_FOUND: 'Герой не найден',
  SAME_HERO: 'Нельзя отдать самого героя, которого улучшаешь',
  HAS_STARS: 'У героя есть звёзды',
  HAS_LEVELS: 'Герой прокачан по уровню',
  HAS_UPGRADES: 'У героя куплены характеристики',
  HAS_GEAR: 'На герое надета экипировка',
  IN_SQUAD: 'Герой стоит в боевом отряде',
};

/**
 * Кого игрок может отдать за звезду: отдельно дубликаты, отдельно остальные.
 * Интерфейсу нужны оба списка сразу — иначе он не сможет показать, чего именно
 * не хватает.
 */
function fusionCandidates(user, targetHero, { rarityOf = null } = {}) {
  const heroes = Array.isArray(user?.heroes) ? user.heroes : [];
  const same = [];
  const others = [];
  for (const hero of heroes) {
    const check = canSacrifice(hero, user, { targetUid: targetHero?.uid });
    if (!check.ok) continue;
    const row = {
      uid: hero.uid,
      templateId: hero.templateId,
      name: hero.name,
      rarity: hero.rarity || (rarityOf ? rarityOf(hero.templateId) : null),
    };
    if (hero.templateId === targetHero?.templateId) same.push(row);
    else others.push(row);
  }
  return { same, others };
}

/**
 * «Другие» карты за звезду (2026-09-13, владелец: «было 1 карта одинаковая и
 * плюс любая другая карта той же редкости, выше звезда — больше карт»).
 * Кроме карт самого героя звезда берёт столько же карт ДРУГИХ героев той же
 * редкости — какие именно, выбирает игрок (rawCards: { templateId: count }).
 * Правило то же, что у прежнего слияния (otherRarity), только без живых героев.
 *
 * @returns {{ ok: true, cards: Record<string, number> } | { ok: false, code: string, error: string, need?: number, have?: number }}
 */
function checkStarUpOtherCards(user, hero, rawCards, { need, rarity, rarityOf }) {
  const src = rawCards && typeof rawCards === 'object' && !Array.isArray(rawCards) ? rawCards : {};
  const cards = {};
  let given = 0;
  for (const [tpl, raw] of Object.entries(src)) {
    const count = Math.max(0, Math.floor(Number(raw) || 0));
    if (!count) continue;
    if (tpl === hero.templateId) {
      return { ok: false, code: 'SAME_HERO_CARD', error: 'Карты этого героя уже идут в цену звезды' };
    }
    if (rarity && rarityOf(tpl) !== rarity) {
      return { ok: false, code: 'OTHER_CARD_RARITY', error: 'Отдать можно только карты той же редкости' };
    }
    const have = backpackCount(user, 'card', tpl);
    if (have < count) {
      return { ok: false, code: 'OTHER_CARD_COUNT', error: `Карт всего ${have}, а выбрано ${count}` };
    }
    cards[tpl] = count;
    given += count;
  }
  if (given !== need) {
    return {
      ok: false,
      code: 'NEED_OTHER_CARDS',
      error: `Нужно отдать ${need} карт(ы) других героев той же редкости, выбрано ${given}`,
      need,
      have: given,
    };
  }
  return { ok: true, cards };
}

module.exports = {
  checkStarUpOtherCards,
  fusionRequirements,
  canSacrifice,
  fusionCandidates,
  hasStatUpgrades,
  hasGear,
  SACRIFICE_REASONS,
};
