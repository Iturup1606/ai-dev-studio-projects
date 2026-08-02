/**
 * Строй отряда — расстановка, которая решает исход боя (1.9.40).
 *
 * ЧТО БЫЛО. Единственным вводом игрока за весь бой было имя цели для фокуса.
 * Порядок героев в отряде не значил НИЧЕГО по двум причинам сразу:
 *
 *  1. Он до боя не доезжал. Команда собиралась как
 *     `user.heroes.filter((h) => heroUids.includes(h.uid))` — то есть в порядке
 *     КОЛЛЕКЦИИ игрока, а не в порядке слотов, которые он выставил.
 *  2. Даже доехав, он ни на что не влиял: центр строя (кого бьют) выбирался
 *     автоматически — есть танк, значит он, нет танка — средний живой боец.
 *
 * В итоге 53 героя с ролями, кольцо контр-классов и слабости монстров
 * простаивали: игрок ставил трёх самых сильных по мощи и жал «В бой».
 *
 * ЧТО СТАЛО. Слот, в который игрок поставил героя, — это его место в строю:
 *
 *   слот 0 — ПЕРЕДНИЙ: принимает удары за всех, получает прибавку к защите;
 *   слоты 1–2 — ТЫЛ: бьют сильнее, но уязвимы для тех, кто прорывается.
 *
 * Отсюда честный размен: поставишь танка вперёд — отряд живёт дольше, но бьёт
 * слабее; поставишь ассасина — урон выше, а строй рассыпается быстрее.
 *
 * Почему тыл НЕ абсолютно безопасен. Если бы все всегда били переднего, тыл
 * стал бы бесплатным укрытием и выбор снова исчез бы. Поэтому ассасины (и
 * только они) с некоторым шансом прорываются за строй — это и есть их роль в
 * кольце контр-классов. Ответ на них — свой ассасин или крепкий тыл.
 */

/** Слот 0 — передний. Остальные — тыл. */
const FRONT_SLOT = 0;

/**
 * Прибавки по месту в строю. Держим скромными: строй должен быть выбором, а не
 * новым источником силы. Суммарно отряд не становится сильнее — он
 * перераспределяет: передний меняет урон на живучесть, тыл наоборот.
 */
const FRONT_DEFENSE_BONUS = 0.25;  // +25% к выносливости переднего
const FRONT_DAMAGE_PENALTY = 0.10; // −10% к его урону: он занят обороной
const BACK_DAMAGE_BONUS = 0.15;    // +15% к урону тыла — он бьёт спокойно

/** Шанс ассасина ударить мимо строя, в тыл. */
const ASSASSIN_BREAKTHROUGH = 0.45;

/**
 * Расставить бойцов в порядке слотов игрока.
 *
 * heroUids — порядок, который выставил игрок; heroes — его коллекция.
 * Возвращает героев В ПОРЯДКЕ СЛОТОВ. Именно этой строчки не хватало: раньше
 * порядок брался у коллекции и строй игрока терялся по дороге в бой.
 */
function orderByFormation(heroes, heroUids) {
  const byUid = new Map((heroes || []).map((h) => [h.uid, h]));
  const ordered = (heroUids || []).map((uid) => byUid.get(uid)).filter(Boolean);
  // Подстраховка: если в heroUids чего-то нет, добираем остальных — бой не
  // должен падать из-за рассинхрона отряда и коллекции.
  if (ordered.length < (heroUids || []).length) {
    for (const h of heroes || []) {
      if (!ordered.includes(h) && (heroUids || []).includes(h.uid)) ordered.push(h);
    }
  }
  return ordered;
}

/** Есть ли у бойца ЯВНАЯ разметка строя. */
function hasSlot(fighter) {
  const idx = Number(fighter?.formationSlot);
  return Number.isFinite(idx) && idx >= 0;
}

/** Индекс слота бойца в его отряде (0 — передний). */
function slotOf(fighter) {
  return hasSlot(fighter) ? Number(fighter.formationSlot) : 0;
}

function isFront(fighter) {
  return slotOf(fighter) === FRONT_SLOT;
}

/**
 * Проставить бойцам их место в строю и применить прибавки.
 * Вызывается ОДИН раз при сборке команды, до боя.
 */
function applyFormation(team) {
  return (team || []).map((fighter, idx) => {
    const stats = { ...(fighter.stats || {}) };
    if (idx === FRONT_SLOT) {
      stats.sta = Math.round((stats.sta || 0) * (1 + FRONT_DEFENSE_BONUS));
    }
    const out = {
      ...fighter,
      formationSlot: idx,
      stats,
      // Множитель урона по строю — combat-engine умножает на него базовый урон.
      formationDamageMult: idx === FRONT_SLOT
        ? 1 - FRONT_DAMAGE_PENALTY
        : 1 + BACK_DAMAGE_BONUS,
    };
    if (idx === FRONT_SLOT && out.maxHp) {
      // HP пересчитываем вслед за выносливостью, иначе прибавка не видна.
      out.maxHp = Math.round(out.maxHp * (1 + FRONT_DEFENSE_BONUS));
      if (out.curHp != null) out.curHp = out.maxHp;
    }
    return out;
  });
}

/**
 * Кого атаковать с учётом строя.
 *
 * Обычный боец бьёт переднего. Ассасин с шансом ASSASSIN_BREAKTHROUGH
 * прорывается в тыл и выбирает там самую мягкую цель — ради этого его и берут.
 * Если передних не осталось, строй сомкнулся: тыл становится передним.
 *
 * @returns {object|null} цель или null, если решение оставлено вызывающему
 */
function pickByFormation(attacker, live, rng = Math.random) {
  if (!live || !live.length) return null;
  // Отряд без разметки строя (враги PvE, старые бои) идёт по прежнему правилу
  // «бьют центр» — решение принимает вызывающий. Без этой проверки любой боец
  // без слота считался бы передним, и правило центра сломалось бы.
  if (!live.some(hasSlot)) return null;
  const front = live.filter(isFront);
  const back = live.filter((e) => !isFront(e));

  // Строй рассыпался — бьём кого есть (ближайшего по слоту).
  if (!front.length) {
    return back.reduce((best, e) => (slotOf(e) < slotOf(best) ? e : best), back[0]);
  }
  // Тыла нет — все удары в передних.
  if (!back.length) {
    return front.reduce((best, e) => (e.curHp > best.curHp ? e : best), front[0]);
  }

  const role = String(attacker?.role || '').toLowerCase();
  if (role === 'assassin' && rng() < ASSASSIN_BREAKTHROUGH) {
    // Прорыв: в тылу ассасин выбирает самого слабого по текущему HP.
    return back.reduce((best, e) => (e.curHp < best.curHp ? e : best), back[0]);
  }
  return front.reduce((best, e) => (e.curHp > best.curHp ? e : best), front[0]);
}

module.exports = {
  FRONT_SLOT,
  FRONT_DEFENSE_BONUS,
  FRONT_DAMAGE_PENALTY,
  BACK_DAMAGE_BONUS,
  ASSASSIN_BREAKTHROUGH,
  orderByFormation,
  hasSlot,
  slotOf,
  isFront,
  applyFormation,
  pickByFormation,
};
