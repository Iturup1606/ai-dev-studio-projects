/** Иконки навыков — WebP с PNG fallback + алиасы для английских имён из heroes-config */

import SKILL_ICON_ALIASES from '../data/skillIconAliases.json';

export const SKILL_ICON_VER = '17';

const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e',
  ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u',
  ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function skillSlug(name = '') {
  const out = [];
  for (const ch of name.toLowerCase()) {
    if (TRANSLIT[ch] !== undefined) out.push(TRANSLIT[ch]);
    else if (/[a-z0-9]/.test(ch)) out.push(ch);
    else if (ch === ' ' || ch === '-') out.push('-');
  }
  return out.join('').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'skill';
}

/** Resolve icon file slug: explicit alias → transliterated skill name. */
export function resolveSkillIconSlug(skillName) {
  if (!skillName) return null;
  return SKILL_ICON_ALIASES[skillName] || skillSlug(skillName);
}

export function skillIconSrc(skillName, preferWebp = true) {
  const slug = resolveSkillIconSlug(skillName);
  if (!slug) return null;
  const ext = preferWebp ? 'webp' : 'png';
  return `/images/skills/${slug}.${ext}?v=${SKILL_ICON_VER}`;
}

export function skillIconFallback(skillName) {
  const slug = resolveSkillIconSlug(skillName);
  if (!slug) return null;
  return `/images/skills/${slug}.png?v=${SKILL_ICON_VER}`;
}
