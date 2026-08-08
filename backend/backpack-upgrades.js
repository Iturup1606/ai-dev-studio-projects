/**
 * «Апгрейд» — рюкзак сам считает, кому предмет усилит героя (1.9.80).
 *
 * Зачем: рюкзак на 100 слотов превращается в склад, по которому игрок не может
 * принять ни одного решения. Он видит два меча и не знает, который лучше того,
 * что уже надет, и на кого его вообще стоит вешать. Ответ требует прогнать
 * формулу мощи — а она живёт на сервере и обязана там остаться: копия на
 * клиенте разойдётся с выдачей ровно так же, как расходились награды.
 *
 * Считаем по слотам: предмет сравнивается только с тем, что стоит в ЕГО слоте
 * у каждого героя. Бонус зависит от носителя (проценты снаряжения считаются от
 * его статов), поэтому один и тот же меч по-разному сядет на разных героев —
 * это и делает подсказку осмысленной, а не «возьми предмет подороже».
 *
 * Предмет, который никому не улучшает слот и ни на ком не надет, помечается
 * хламом: только такие безопасно продавать пачкой.
 */

/**
 * @param {object} args
 * @param {Array}  args.heroes      герои игрока: { uid, name, gear: { slot: itemUid } }
 * @param {Array}  args.items       itemUid предметов в рюкзаке
 * @param {Function} args.slotOf    (itemUid) → slot | null
 * @param {Function} args.itemPowerFor (itemUid, hero) → number — вклад предмета
 *        в мощь ИМЕННО этого героя. null/undefined = предмет неизвестен.
 * @returns {{ upgrades: object, junk: string[], equipped: object }}
 */
function backpackUpgrades({ heroes = [], items = [], slotOf, itemPowerFor } = {}) {
  const upgrades = {};
  const equipped = {};
  const junk = [];
  if (typeof slotOf !== 'function' || typeof itemPowerFor !== 'function') {
    return { upgrades, junk, equipped };
  }

  // Кто что носит — одним проходом, иначе на 100 предметах × 30 героях это
  // превращается во вложенный поиск по массиву на каждой паре.
  for (const hero of heroes) {
    for (const [slot, uid] of Object.entries(hero?.gear || {})) {
      if (uid) equipped[uid] = { heroUid: hero.uid, heroName: hero.name || null, slot };
    }
  }

  for (const itemUid of items) {
    const slot = slotOf(itemUid);
    if (!slot) continue;
    // Надетый предмет апгрейдом не считается: он уже работает, и предлагать
    // «улучшить им же» — тот самый интерфейс, который врёт.
    if (equipped[itemUid]) continue;

    let best = null;
    for (const hero of heroes) {
      if (!hero) continue;
      const candidate = itemPowerFor(itemUid, hero);
      if (!Number.isFinite(candidate)) continue;
      const currentUid = hero.gear?.[slot] || null;
      const current = currentUid ? itemPowerFor(currentUid, hero) : 0;
      if (!Number.isFinite(current)) continue;
      const delta = Math.round(candidate - current);
      if (delta <= 0) continue;
      if (!best || delta > best.delta) {
        best = {
          heroUid: hero.uid,
          heroName: hero.name || null,
          slot,
          delta,
          // Пустой слот — это не «замена», а первое надевание: игроку полезно
          // видеть разницу, чтобы не искать, что он там якобы вытеснит.
          replaces: currentUid,
        };
      }
    }

    if (best) upgrades[itemUid] = best;
    else junk.push(itemUid);
  }

  return { upgrades, junk, equipped };
}

/**
 * Герой, на котором надет предмет, или null.
 *
 * Нужен продаже: раньше она молча снимала вещь с героя, и отряд слабел без
 * единого сообщения — игрок узнавал об этом в бою. Живёт здесь, а не в роуте,
 * чтобы это правило можно было проверить тестом.
 */
function wearerOfItem(user, itemUid) {
  if (!itemUid) return null;
  return (user?.heroes || []).find(
    (h) => h && Object.values(h.gear || {}).includes(itemUid),
  ) || null;
}

module.exports = { backpackUpgrades, wearerOfItem };
