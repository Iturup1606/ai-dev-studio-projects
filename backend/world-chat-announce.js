/**
 * Объявления о редких дропах в общем чате (1.9.39).
 *
 * Решение владельца: «надо в общий чат добавить, чтоб при выбивании
 * легендарных или мифических героев писало там: игрок такой-то выбил
 * мифическую — красным текстом».
 *
 * Зачем это в отдельном модуле: сообщение должно быть ОДИНАКОВЫМ для всех
 * точек призыва (алтарь за алмазы/карты, золотой алтарь, будущие источники),
 * и оно не должно быть куском текста на русском — чат читают на трёх языках.
 * Поэтому в ленту уходит СТРУКТУРА (кто, кого, какой редкости), а клиент сам
 * собирает фразу на своём языке; `text` остаётся запасным вариантом для
 * старых клиентов, которые про `event` ничего не знают.
 *
 * Правило отбора: только legendary и mythic. Эпики падают часто, и лента
 * превратилась бы в поток служебных строк, в котором живой разговор утонет.
 */

const ANNOUNCED_RARITIES = new Set(['legendary', 'mythic']);

/** Стоит ли объявлять этого героя в общем чате. */
function isAnnounceable(rarity) {
  return ANNOUNCED_RARITIES.has(String(rarity || '').toLowerCase());
}

/**
 * Сообщение о дропе для ленты общего чата.
 *
 * @param {object} params
 * @param {string} params.userId      кто выбил
 * @param {string} params.userName    отображаемое имя лорда
 * @param {string} params.heroName    имя героя (запасной вариант, если нет ключа)
 * @param {string} params.templateId  id шаблона — по нему клиент берёт перевод имени
 * @param {string} params.rarity      legendary | mythic
 * @param {number} params.at          метка времени
 * @param {number} params.seq         номер в пачке ×10 — чтобы id не совпали
 */
function buildHeroDropMessage({ userId, userName, heroName, templateId, rarity, at = Date.now(), seq = 0 }) {
  const rar = String(rarity || '').toLowerCase();
  if (!isAnnounceable(rar)) return null;
  const label = rar === 'mythic' ? 'мифического' : 'легендарного';
  return {
    id: `drop_${at.toString(36)}_${String(seq)}_${String(userId).slice(-4)}`,
    // Системное сообщение: аватар и меню игрока к нему не применяются.
    system: true,
    event: 'hero_drop',
    rarity: rar,
    heroName: heroName || '',
    templateId: templateId || '',
    userId,
    userName: userName || '',
    at,
    text: `${userName || 'Лорд'} выбил ${label} героя — ${heroName || ''}`.trim(),
  };
}

/**
 * Отправляет объявления по списку выпавших героев. Ошибку чата глотаем
 * намеренно: призыв уже состоялся и оплачен, ронять ответ игроку из-за
 * недоступной ленты нельзя.
 */
async function announceHeroDrops(storage, { userId, userName, pulls }) {
  const rows = (pulls || []).filter((h) => isAnnounceable(h?.rarity));
  if (!rows.length) return { sent: 0 };
  const now = Date.now();
  let sent = 0;
  for (let i = 0; i < rows.length; i += 1) {
    const msg = buildHeroDropMessage({
      userId,
      userName,
      heroName: rows[i].name,
      templateId: rows[i].templateId,
      rarity: rows[i].rarity,
      at: now,
      seq: i,
    });
    if (!msg) continue;
    try {
      await storage.pushWorldChatMessage(msg);
      sent += 1;
    } catch (e) {
      console.error('⚠️  announceHeroDrops:', e.message);
    }
  }
  return { sent };
}

module.exports = {
  ANNOUNCED_RARITIES,
  isAnnounceable,
  buildHeroDropMessage,
  announceHeroDrops,
};
