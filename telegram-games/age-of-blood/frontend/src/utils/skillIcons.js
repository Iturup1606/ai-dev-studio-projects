/** Иконки навыков — /public/images/skills/{slug}.png */

export const SKILL_ICON_VER = '15';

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

export function skillIconSrc(skillName) {
  if (!skillName) return null;
  return `/images/skills/${skillSlug(skillName)}.png?v=${SKILL_ICON_VER}`;
}
