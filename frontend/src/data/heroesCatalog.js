// Hero portraits & battle art served from /images/heroes/ (see public/images/heroes/)
// Single source: shared/heroes-config.json

import heroesConfig from '../../../shared/heroes-config.json';
import { assetUrl } from '../utils/imageAssets.js';

const PLACEHOLDER = '/images/heroes/placeholder.png';
const warnedAssets = new Set();

function warnMissingAsset(templateId, kind) {
  if (!templateId) return;
  const key = `${templateId}:${kind}`;
  if (warnedAssets.has(key)) return;
  warnedAssets.add(key);
  console.warn(`Missing hero asset: ${templateId} ${kind}`);
}

export const HEROES_CATALOG = heroesConfig.heroes.map((h) => ({
  id: h.catalogId,
  templateId: h.heroId,
  name: h.name,
  rarity: h.rarity,
  class: h.class,
  element: h.element,
  elementLabel: h.elementLabel,
  // Ключ стихии для иконок (fire/ice/lightning/neutral) — как в combat-engine.
  elementKey: h.backendElement || null,
  role: h.role,
  // Явная боевая роль из конфига (может отличаться от flavor-поля role)
  combatRole: h.combatRole || null,
  stats: h.stats,
  combatProfile: h.combatProfile,
  skills: h.skills,
  passive: h.passive || null,
  classes: h.classes || null,
  mythicTrait: h.mythicTrait || null,
  // Сколько пыли даст разрушение одного дубликата. Не считается на клиенте:
  // значение приходит из того же shared/heroes-config.json, по которому платит
  // сервер (backend/economy-features.js dustPerCard). Копия формулы здесь
  // разошлась бы с сервером при первой же правке баланса.
  dustPerCard: Number.isFinite(h.dustPerCard) ? h.dustPerCard : null,
}));

export const HERO_LOCAL = Object.fromEntries(
  heroesConfig.heroes.map((h) => [
    h.heroId,
    {
      portrait: assetUrl(h.portrait),
      battleStance: assetUrl(h.battleSide),
      element: h.element,
      elementLabel: h.elementLabel,
      // Ключ стихии для иконок. Стихий три: fire/ice/lightning (1.9.44).
      elementKey: h.backendElement || null,
      role: h.role,
      class: h.class,
      rarity: h.rarity,
      // Анимированные листы battle-arena (idle/attack/super с fps и hit-кадром):
      // боевые юниты этих героев рисуются AnimatedSprite, а не статичной стойкой.
      animatedSheets: h.animatedSheets
        ? Object.fromEntries(Object.entries(h.animatedSheets).map(([k, v]) => [k, { ...v, src: assetUrl(v.src) }]))
        : null,
    },
  ]),
);

export function heroPortraitUrl(templateId) {
  if (!templateId) return PLACEHOLDER;
  const local = HERO_LOCAL[templateId];
  if (local?.portrait) return local.portrait;
  warnMissingAsset(templateId, 'portrait');
  return PLACEHOLDER;
}

/** Полнофигурная карточка героя (аватар профиля, бюст рейтинга, лот рынка,
 *  страница героя). Берём карточку нового ростера battle-arena — старые
 *  card-inserts_v1 были только у 5 из 54 и 404-ились для всех ba_-героев. */
export function heroCardInsertSrc(templateIdOrHero) {
  const templateId = typeof templateIdOrHero === 'string'
    ? templateIdOrHero
    : templateIdOrHero?.templateId;
  if (!templateId || !HERO_LOCAL[templateId]) {
    warnMissingAsset(templateId, 'card-insert');
    return PLACEHOLDER;
  }
  return assetUrl(`/images/battle-arena/heroes/${templateId}/card.webp`);
}

/**
 * Миниатюра для слотов отряда. Раньше отдавала кодексный портрет — в «Боевом
 * отряде» из-за этого стояли стойки, а не карточки героев (решение владельца:
 * в отряде должны быть карточки). Берём тот же card.webp, что и карточка героя;
 * <img> в слотах помечены loading="lazy", поэтому вес не бьёт по открытию.
 */
export function heroCardThumbSrc(templateIdOrHero) {
  return heroCardInsertSrc(templateIdOrHero);
}

/** Side-view art for battle arena — never frontal codex portrait. */
export function heroBattleSpriteUrl(templateId, heroAssets = {}) {
  if (!templateId) return PLACEHOLDER;
  const local = heroAssets[templateId] || HERO_LOCAL[templateId] || {};
  if (local.battleStance) return local.battleStance;
  if (HERO_LOCAL[templateId]) warnMissingAsset(templateId, 'battleSide');
  return PLACEHOLDER;
}

export function isBattleArtUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return /\/battle-stance\//.test(url) || /\/images\/monsters\//.test(url);
}

/** Transparent, frameless placeholder — a missing battle stance renders nothing
 *  rather than a portrait or a framed card. */
export const BATTLE_STANCE_PLACEHOLDER =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="2" height="3"/>';

const STRICT_BATTLE_RE = /\/(battle-stance|battle-side)\//;
const NON_BATTLE_RE = /\/(portraits?|cards?|thumbs?|thumb|codex|avatars?)\/|frame/i;

/**
 * Strict battle sprite resolver for the arena. Returns ONLY a battle-stance /
 * battle-side URL — never a portrait, card, thumbnail, codex or framed image.
 * If a hero has no valid battle stance it warns once (with templateId) and
 * returns a transparent, frameless placeholder.
 */
export function getStrictBattleSprite(templateId, heroAssets = {}) {
  if (!templateId) return BATTLE_STANCE_PLACEHOLDER;
  const local = heroAssets[templateId] || HERO_LOCAL[templateId] || {};
  const candidate = local.battleStance;
  if (typeof candidate === 'string'
    && STRICT_BATTLE_RE.test(candidate)
    && !NON_BATTLE_RE.test(candidate)) {
    return candidate;
  }
  warnMissingAsset(templateId, 'strict-battle-stance');
  return BATTLE_STANCE_PLACEHOLDER;
}

export function getBattleStance(templateId) {
  return heroBattleSpriteUrl(templateId);
}

/** Боковая боевая стойка для арены / отряда. */
export function heroArenaStanceSrc(templateIdOrHero) {
  const templateId = typeof templateIdOrHero === 'string' ? templateIdOrHero : templateIdOrHero?.templateId;
  return heroBattleSpriteUrl(templateId);
}

export const DEFAULT_LORD_AVATAR_TEMPLATE_ID = 'bloodline_militia_spearman';

export function resolveLordAvatarTemplateId(user, heroes) {
  if (user?.lordAvatarTemplateId && HERO_LOCAL[user.lordAvatarTemplateId]) {
    return user.lordAvatarTemplateId;
  }
  const first = heroes?.find((h) => HERO_LOCAL[h.templateId]);
  if (first?.templateId) return first.templateId;
  return DEFAULT_LORD_AVATAR_TEMPLATE_ID;
}

export function resolveLordAvatar(user, heroes) {
  return heroCodexPortraitSrc(resolveLordAvatarTemplateId(user, heroes));
}

/** Полный рост для пьедестала рейтинга и крупных сцен. */
export function heroLordFullSrc(templateId) {
  const tid = templateId || DEFAULT_LORD_AVATAR_TEMPLATE_ID;
  const local = HERO_LOCAL[tid] || {};
  if (local.battleStance) return local.battleStance;
  if (local.portrait) return local.portrait;
  warnMissingAsset(tid, 'battleSide');
  return PLACEHOLDER;
}

/** Круглый аватар в списках рейтинга. */
export function heroLordCircleSrc(templateId) {
  const tid = templateId || DEFAULT_LORD_AVATAR_TEMPLATE_ID;
  return heroCodexPortraitSrc(tid);
}

export function heroCodexPortraitSrc(templateIdOrHero) {
  const templateId = typeof templateIdOrHero === 'string' ? templateIdOrHero : templateIdOrHero?.templateId;
  if (!templateId) return PLACEHOLDER;
  const local = HERO_LOCAL[templateId] || {};
  if (local.portrait) return local.portrait;
  warnMissingAsset(templateId, 'portrait');
  return PLACEHOLDER;
}

export function heroMissingAssetWarning(templateId, kind = 'portrait') {
  warnMissingAsset(templateId, kind);
}

/** @deprecated use heroCodexPortraitSrc — kept for legacy imports */
export function heroThumbSrc(templateId) {
  return heroCodexPortraitSrc(templateId);
}

export function heroCodexPortraitStyle() {
  return undefined;
}

export function normalizeHeroRarity(rarity) {
  const map = {
    common: 'common',
    blue: 'common',
    uncommon: 'uncommon',
    purple: 'uncommon',
    rare: 'rare',
    epic: 'epic',
    gold: 'epic',
    legendary: 'legendary',
    mythic: 'mythic',
    diamond: 'mythic',
  };
  return map[rarity] || 'common';
}

/** CSS suffix: common=gray … legendary=red, mythic=diamond/prismatic */
export function rarityFrameClass(rarity) {
  return normalizeHeroRarity(rarity);
}

export function catalogCodexFrameClass(hero) {
  return rarityFrameClass(hero?.rarity);
}

export function heroCodexFrameClass(hero) {
  const local = HERO_LOCAL[hero.templateId] || {};
  const rarity = local.rarity || (hero.maxStars > 5 ? 'epic' : 'common');
  return rarityFrameClass(rarity);
}

export const CLASS_SYNERGY = {
  'танк':      { strength: 'Огромный запас HP, тянет удары противников на себя', pairsWith: ['маг','лучник','ассасин'], tip: 'Ставь первым в отряд — прикроет хрупких союзников от урона', classKey: 'synergy.class.tank', strengthKey: 'synergy.tank.strength', tipKey: 'synergy.tank.tip', pairKeys: ['mage','archer','assassin'] },
  'маг':       { strength: 'Бьёт по самым незащищённым целям противника',        pairsWith: ['танк'],                   tip: 'Без прикрытия гибнет быстро — держи рядом Танка', classKey: 'synergy.class.mage', strengthKey: 'synergy.mage.strength', tipKey: 'synergy.mage.tip', pairKeys: ['tank'] },
  'лучник':    { strength: 'Добивает противников с наименьшим остатком HP',      pairsWith: ['танк','маг'],             tip: 'Раскрывается во второй половине боя, когда враги уже ослаблены', classKey: 'synergy.class.archer', strengthKey: 'synergy.archer.strength', tipKey: 'synergy.archer.tip', pairKeys: ['tank','mage'] },
  'ассасин':   { strength: 'Высокий шанс крита, фокусит ослабленных врагов',     pairsWith: ['танк','маг'],             tip: 'Лучший напарник — Танк, отвлекающий на себя внимание', classKey: 'synergy.class.assassin', strengthKey: 'synergy.assassin.strength', tipKey: 'synergy.assassin.tip', pairKeys: ['tank','mage'] },
  'конница':   { strength: 'Высокая Ловкость — часто бьёт первым в раунде',      pairsWith: ['маг','лучник'],           tip: 'Открывает бой раньше остальных, задаёт темп', classKey: 'synergy.class.cavalry', strengthKey: 'synergy.cavalry.strength', tipKey: 'synergy.cavalry.tip', pairKeys: ['mage','archer'] },
  'универсал': { strength: 'Сбалансированные статы без явных слабостей',        pairsWith: ['любой класс'],            tip: 'Хорошо закрывает любую недостающую роль в отряде', classKey: 'synergy.class.universal', strengthKey: 'synergy.universal.strength', tipKey: 'synergy.universal.tip', pairKeys: ['any'] },
  'атакер':    { strength: 'Высокий урон в прямом столкновении',                 pairsWith: ['танк'],                   tip: 'Нуждается в прикрытии, чтобы успеть реализовать урон', classKey: 'synergy.class.attacker', strengthKey: 'synergy.attacker.strength', tipKey: 'synergy.attacker.tip', pairKeys: ['tank'] },
};
