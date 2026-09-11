/**
 * Отображаемое имя героя (i18n).
 *
 * Английское name в shared/heroes-config.json — каноническое: по нему бой
 * сопоставляет юнитов (BattleScene, battleOutcome, battleEffects), поэтому
 * само поле не переводится. Для показа игроку — ключ heroName.<heroId>
 * (словари ru/en/zh), фолбэк — исходное name.
 *
 * Порядок: явный nameKey юнита (монстры/боссы с бэка) → heroName.<templateId>
 * → name → templateId. t() без перевода возвращает сам ключ — это считаем
 * промахом и идём дальше по цепочке.
 *
 * @param {Function} t        t() из useI18n
 * @param {object|string} hero герой/юнит ({ templateId|heroId, name, nameKey }) или heroId
 * @param {string} [fallback] имя, если у объекта нет своего name
 */
export function heroDisplayName(t, hero, fallback = '') {
  if (!hero) return fallback || '';
  const obj = typeof hero === 'string' ? { templateId: hero } : hero;
  const tr = (key) => {
    if (!key || typeof t !== 'function') return null;
    const v = t(key);
    return v && v !== key ? v : null;
  };
  const id = obj.templateId || obj.heroId || null;
  return tr(obj.nameKey)
    || tr(id ? `heroName.${id}` : null)
    || obj.name
    || fallback
    || id
    || '';
}
