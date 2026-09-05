/**
 * Реестр VFX-листов battle-arena (перенос из донора battle-arena, heroes.js → VFX).
 *
 * Каждый лист — webp с сеткой кадров (cols × rows), проигрывается один раз
 * через AnimatedSprite (loop=false). Перекраску под стихию (buildTintCanvas
 * в доноре) не делаем: лист выбирается по стихии/типу события как есть.
 *
 * fps: у донора ауры живут ~1 с (16 кадров → 16 fps), вспышки короче.
 * Листы без явного fps играют на BATTLE_ARENA_VFX_FPS.
 */
const VFX_BASE = '/images/battle-arena/vfx';
// SW кэширует /images/* CacheFirst на 30 дней: без ?v= замена листа на проде
// до игроков не доезжает. Бампить при замене любого листа из реестра.
export const BATTLE_ARENA_VFX_VER = '1';

function vfxSrc(file) {
  return `${VFX_BASE}/${file}.webp?v=${BATTLE_ARENA_VFX_VER}`;
}

export const BATTLE_ARENA_VFX_FPS = 14;

export const BATTLE_ARENA_VFX = {
  fireball:       { src: vfxSrc('fireball'),       cols: 5, rows: 5, frames: 25, fps: 24 },
  ice:            { src: vfxSrc('ice'),            cols: 5, rows: 5, frames: 25, fps: 24 },
  heal:           { src: vfxSrc('heal_tree'),      cols: 5, rows: 1, frames: 5,  fps: 9 },
  shield:         { src: vfxSrc('shield_bubble'),  cols: 1, rows: 1, frames: 1 },
  fx_fire:        { src: vfxSrc('fx_fire'),        cols: 4, rows: 3, frames: 10 },
  fx_burst:       { src: vfxSrc('fx_burst'),       cols: 4, rows: 3, frames: 10 },
  fx_spark:       { src: vfxSrc('fx_spark'),       cols: 4, rows: 3, frames: 10 },
  fx_water:       { src: vfxSrc('fx_water'),       cols: 4, rows: 3, frames: 10 },
  fx_poison:      { src: vfxSrc('fx_poison'),      cols: 4, rows: 3, frames: 10 },
  fx_nature:      { src: vfxSrc('fx_nature'),      cols: 4, rows: 3, frames: 10 },
  fx_quake:       { src: vfxSrc('fx_quake'),       cols: 4, rows: 3, frames: 10 },
  fx_dust:        { src: vfxSrc('fx_dust'),        cols: 4, rows: 3, frames: 10 },
  fx_nuke:        { src: vfxSrc('fx_nuke'),        cols: 4, rows: 3, frames: 10 },
  fx_wind:        { src: vfxSrc('fx_wind'),        cols: 4, rows: 3, frames: 12 },
  fx_flame:       { src: vfxSrc('fx_flame'),       cols: 4, rows: 3, frames: 12 },
  fx_heal:        { src: vfxSrc('fx_heal'),        cols: 4, rows: 3, frames: 12 },
  fx_mana:        { src: vfxSrc('fx_mana'),        cols: 4, rows: 3, frames: 12 },
  fx_strength:    { src: vfxSrc('fx_strength'),    cols: 4, rows: 3, frames: 12 },
  fx_buffaura:    { src: vfxSrc('fx_buffaura'),    cols: 4, rows: 4, frames: 16, fps: 16 },
  fx_debuffaura:  { src: vfxSrc('fx_debuffaura'),  cols: 4, rows: 4, frames: 16, fps: 16 },
  fx_revive:      { src: vfxSrc('fx_revive'),      cols: 4, rows: 4, frames: 16, fps: 16 },
  fx_slash:       { src: vfxSrc('fx_slash'),       cols: 4, rows: 3, frames: 11 },
  fx_slashx:      { src: vfxSrc('fx_slashx'),      cols: 4, rows: 3, frames: 12 },
};

/** Ауры (кольцо у земли + восходящий элемент) — якорь ниже, чем у вспышек попадания. */
const AURA_VFX = new Set([
  'heal', 'shield', 'fx_heal', 'fx_mana', 'fx_strength',
  'fx_buffaura', 'fx_debuffaura', 'fx_revive',
]);

export function isAuraVfx(name) {
  return AURA_VFX.has(name);
}

/** Вспышка попадания по стихии атакующего (донор тинтовал fireball/ice, мы берём лист стихии). */
export function elementBurstVfx(element) {
  const el = String(element || '').toLowerCase();
  if (/fire|flame|magma|lava|burn/.test(el)) return 'fx_fire';
  if (/ice|frost|water|snow/.test(el)) return 'ice';
  if (/lightning|thunder|storm/.test(el)) return 'fx_spark';
  return 'fx_burst';
}

// Статусы баффов/дебаффов — зеркало STATUS_META.isDebuff (battleEffects.js),
// продублировано здесь, чтобы data-модуль не тянул UI-утилиты.
const BUFF_AURA_STATUSES = new Set(['shield', 'taunt', 'thorns', 'evasion', 'haste']);
const STRENGTH_STATUSES = new Set(['buff', 'buff_crit']);
const DEBUFF_STATUSES = new Set([
  'slow', 'burn', 'poison', 'stun', 'blind', 'silence',
  'freeze', 'curse', 'mark', 'anti_heal', 'dot',
]);

/** Лист наложения статуса: щит/самобаффы — аура, усиление — strength, дебафф — debuffaura. */
export function statusVfxSheet(statusType) {
  if (!statusType) return null;
  if (statusType === 'regen') return 'fx_heal';
  if (STRENGTH_STATUSES.has(statusType)) return 'fx_strength';
  if (BUFF_AURA_STATUSES.has(statusType)) return 'fx_buffaura';
  if (DEBUFF_STATUSES.has(statusType)) return 'fx_debuffaura';
  return null;
}
