/**
 * Отображаемый текст навыка героя (i18n).
 *
 * Английские name/desc в shared/heroes-config.json — канонические: на них
 * завязаны иконки (skillIcons), VFX-карта (battleVfxMap) и боевые регулярки
 * (skillStats), поэтому в конфиге они не меняются. Для показа игроку у
 * навыка есть nameKey/descKey — резолвим через t() с фолбэком на исходную
 * строку: локаль без перевода деградирует в английский, как было до i18n.
 */
export function heroSkillText(skill, field, t) {
  const key = field === 'desc' ? skill?.descKey : skill?.nameKey;
  const raw = field === 'desc' ? (skill?.desc || '') : (skill?.name || '');
  if (!key || typeof t !== 'function') return raw;
  const v = t(key);
  return v === key ? raw : v;
}
