/**
 * Отображаемый текст навыка героя (i18n).
 *
 * Английские name/desc в shared/heroes-config.json — канонические: на них
 * завязаны иконки (skillIcons), VFX-карта (battleVfxMap) и боевые регулярки
 * (skillStats), поэтому в конфиге они не меняются. Для показа игроку у
 * навыка есть nameKey/descKey — резолвим через t() с фолбэком на исходную
 * строку: локаль без перевода деградирует в английский, как было до i18n.
 */
import { skillCombatStats } from './skillStats';

/**
 * Описание в конфиге хранит БАЗОВЫЙ процент урона/лечения (level 0), а бейджи
 * навыка показывают эффективный — со шкалой уровня. Из-за этого текст «Наносит
 * 120% урона» не менялся при улучшении, хотя бейдж уже показывал 216%. Здесь
 * подменяем базовый процент на эффективный (то же число, что в бейдже), чтобы
 * текст и чип совпадали. Урон и лечение у навыка взаимоисключающи (второе = 0),
 * поэтому подмены не конфликтуют; статус-проценты (например «замедление 18%»)
 * имеют другое значение и под \b<base>% не попадают.
 */
function scaleDescNumbers(skill, text) {
  if (!skill || !text) return text;
  const eff = skillCombatStats(skill);
  const rawDmg = Math.max(0, Math.round(Number(skill.damagePct) || 0));
  const rawHeal = Math.max(0, Math.round(Number(skill.healPct) || 0));
  let out = text;
  if (rawDmg > 0 && eff.damagePct > 0 && eff.damagePct !== rawDmg) {
    out = out.replace(new RegExp('\\b' + rawDmg + '%'), eff.damagePct + '%');
  }
  if (rawHeal > 0 && eff.healPct > 0 && eff.healPct !== rawHeal) {
    out = out.replace(new RegExp('\\b' + rawHeal + '%'), eff.healPct + '%');
  }
  return out;
}

export function heroSkillText(skill, field, t) {
  const key = field === 'desc' ? skill?.descKey : skill?.nameKey;
  const raw = field === 'desc' ? (skill?.desc || '') : (skill?.name || '');
  const resolved = (!key || typeof t !== 'function') ? raw : ((v) => (v === key ? raw : v))(t(key));
  return field === 'desc' ? scaleDescNumbers(skill, resolved) : resolved;
}
