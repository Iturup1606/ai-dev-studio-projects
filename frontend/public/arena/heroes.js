// Battle roster. Each hero = a kit of 4 abilities: 2 active + ult + passive (+ basic attack).
// Data-driven engine: to add a hero — add an entry with a portrait, sprites and a kit.
//
// Ability: {
//   id, name, ult?:true, cd (rounds), anim:'attack'|'super',
//   target: 'one'|'lowest'|'two'|'all'   (enemies)  |  'allyLow'|'allyAll'|'self'  (allies),
//   mult (damage multiplier; 0 = pure support),
//   vfx: 'melee'|'proj'|'shards'|'wave'|'meteors'|'buff',
//   onHit: [ { st, n, chance?, self?:true } ]  — statuses (on target, or on self when self),
//   heal: fraction of target ally's maxhp,  shield: fraction of maxhp (shield on ally).
// }
// Passive: { id, name, desc } — triggers in the engine by trigger (id).
// Sheet: { src, cols, rows, frames, fps, hit?, crop?: [ox, oy, cw, ch], frameW?, frameH? }
//   crop — лист обрезан по общей рамке силуэта (scripts/crop-battle-sheets.py): ячейка
//   cw×ch — это кусок исходного кадра frameW×frameH со смещением ox,oy. Раскладка и
//   sheet-fit.js считаются по исходному кадру; см. sheet-geom.js.
export const ROSTER = [
  // ===== YOUR SIDE (left, facing right) =====
  {
    id: 'helena', name: 'Velvet Hellblade', side: 'left', role: 'melee',
    hp: 22000, atk: 700, spd: 1.15, portrait: 'assets/cut/helena.webp', card: 'assets/card/helena.webp',
    passive: { id: 'lifesteal', icon: 'assets/skills/lifesteal.webp', name: 'Vampiric Blood', desc: 'Heals 15% of damage dealt' },
    abilities: [
      { id: 'hel_cut', icon: 'assets/skills/hel_cut.webp', name: 'Bloody Slash', cd: 2, anim: 'attack', target: 'one', mult: 1.7, vfx: 'melee' },
      { id: 'hel_rally', icon: 'assets/skills/hel_rally.webp', name: 'Battle Cry', cd: 3, anim: 'attack', target: 'allyAll', mult: 0, vfx: 'buff', onHit: [{ st: 'buff', n: 2 }] },
      { id: 'hel_bless', icon: 'assets/skills/hel_bless.webp', name: 'Blessing of Light', ult: true, cd: 4, anim: 'super', target: 'allyAll', mult: 0, cleanse: true, vfx: 'heal', heal: 0.10, onHit: [{ st: 'regen', n: 3 }, { st: 'buff', n: 3 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/helena_idle.webp',   cols: 1, rows: 1, frames: 1, fps: 1, crop: [131, 187, 138, 203], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/helena_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [56, 0, 272, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'stormherald', name: 'Storm Herald', side: 'left', role: 'melee',
    hp: 23000, atk: 740, spd: 1.1, portrait: 'assets/cut/stormherald.webp', card: 'assets/card/stormherald.webp',
    passive: { id: 'static', icon: 'assets/skills/static.webp', name: 'Static Charge', desc: '+30% damage to stunned/slowed targets' },
    abilities: [
      { id: 'sto_jolt', icon: 'assets/skills/sto_jolt.webp',  name: 'Glaive Discharge',  cd: 2, anim: 'attack', target: 'one', mult: 1.55, vfx: 'melee', onHit: [{ st: 'slow', n: 2 }] },
      { id: 'sto_chain', icon: 'assets/skills/sto_chain.webp', name: 'Chain Lightning', cd: 3, anim: 'attack', target: 'two', mult: 1.25, vfx: 'storm', dispel: true, onHit: [{ st: 'stun', n: 1, chance: 0.4 }] },
      { id: 'sto_wrath', icon: 'assets/skills/sto_wrath.webp', name: 'Wrath of Heavens', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.8, vfx: 'storm', onHit: [{ st: 'stun', n: 1, chance: 0.5 }, { st: 'slow', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/stormherald_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [146, 185, 107, 208], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/stormherald_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [67, 143, 268, 251], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/stormherald_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [104, 186, 221, 208], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'ocean', name: 'Ocean Corsair', side: 'left', role: 'melee', bench: true,
    hp: 24000, atk: 710, spd: 1.25, portrait: 'assets/cut/ocean.webp', card: 'assets/card/ocean.webp',
    passive: { id: 'execute', icon: 'assets/skills/execute.webp', name: 'Ocean Surge', desc: '+20% damage to enemies below 50% HP' },
    abilities: [
      { id: 'oce_double', icon: 'assets/skills/oce_double.webp', name: 'Double Strike', cd: 2, anim: 'attack', target: 'two', mult: 1.3, vfx: 'melee' },
      { id: 'oce_stun', icon: 'assets/skills/oce_stun.webp', name: 'Stunning Lunge', cd: 3, anim: 'attack', target: 'one', mult: 1.4, vfx: 'melee', onHit: [{ st: 'stun', n: 1 }] },
      { id: 'oce_cleave', icon: 'assets/skills/oce_cleave.webp', name: 'Cleaving Wave', ult: true, cd: 4, anim: 'super', target: 'all', mult: 3.0, vfx: 'wave', onHit: [{ st: 'stun', n: 1, chance: 0.4 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/ocean_idle.webp',   cols: 1, rows: 1, frames: 1, fps: 1, crop: [133, 187, 135, 203], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/ocean_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 12, crop: [106, 158, 231, 242], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'frostmourne', name: 'Frostmourne Empress', side: 'left', role: 'caster',
    hp: 21000, atk: 760, spd: 0.95, portrait: 'assets/cut/frostmourne.webp', card: 'assets/card/frostmourne.webp',
    passive: { id: 'chill', icon: 'assets/skills/chill.webp', name: 'Permafrost', desc: '25% chance to slow on attack' },
    abilities: [
      { id: 'fro_arrow', icon: 'assets/skills/fro_arrow.webp', name: 'Ice Arrow', cd: 2, anim: 'attack', target: 'lowest', mult: 1.35, vfx: 'proj', onHit: [{ st: 'slow', n: 2 }] },
      { id: 'fro_grip', icon: 'assets/skills/fro_grip.webp', name: 'Frost Grip', cd: 3, anim: 'attack', target: 'lowest', mult: 1.0, vfx: 'shards', onHit: [{ st: 'frozen', n: 1 }] },
      { id: 'fro_doom', icon: 'assets/skills/fro_doom.webp', name: 'Ice Execution', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.8, vfx: 'shards', onHit: [{ st: 'frozen', n: 1 }, { st: 'slow', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/frostmourne_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [149, 185, 97, 205], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/frostmourne_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [67, 183, 317, 209], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/frostmourne_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [62, 129, 277, 266], frameW: 400, frameH: 400 },
    },
  },
  // ===== ENEMIES (right, facing left) =====
  {
    id: 'malachar', name: 'Grave King Malachar', side: 'right', role: 'melee',
    hp: 26000, atk: 610, spd: 1.0, portrait: 'assets/cut/malachar.webp', card: 'assets/card/malachar.webp',
    passive: { id: 'aegisward', icon: 'assets/skills/aegisward.webp', name: 'Burial Aegis', desc: 'While alive — team takes -10% damage' },
    abilities: [
      { id: 'mal_grave', icon: 'assets/skills/mal_grave.webp', name: 'Grave Strike', cd: 2, anim: 'attack', target: 'one', mult: 1.4, vfx: 'melee', onHit: [{ st: 'curse', n: 3 }] },
      { id: 'mal_ward', icon: 'assets/skills/mal_ward.webp', name: 'Grave Ward', cd: 3, anim: 'attack', target: 'allyTwo', mult: 0, vfx: 'buff', shield: 0.13, onHit: [{ st: 'taunt', n: 2, self: true }] },
      { id: 'mal_dark', icon: 'assets/skills/mal_dark.webp', name: 'Dark Healing', ult: true, cd: 4, anim: 'super', target: 'allyAll', mult: 0, cleanse: true, vfx: 'heal', heal: 0.13, shield: 0.1 },
    ],
    sheets: {
      idle:   { src: 'assets/norm/malachar_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [125, 185, 144, 206], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/malachar_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [96, 161, 231, 232], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/malachar_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [71, 144, 259, 256], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'infernal', name: 'Infernal War God', side: 'right', role: 'melee',
    hp: 24000, atk: 770, spd: 0.9, portrait: 'assets/cut/infernal.webp', card: 'assets/card/infernal.webp',
    passive: { id: 'berserk', icon: 'assets/skills/berserk.webp', name: 'Flame of Wrath', desc: '+25% damage when below 50% HP' },
    abilities: [
      { id: 'inf_split', icon: 'assets/skills/inf_split.webp', name: 'Fire Cleave', cd: 2, anim: 'attack', target: 'one', mult: 1.55, vfx: 'melee', onHit: [{ st: 'burn', n: 3 }] },
      { id: 'inf_rage', icon: 'assets/skills/inf_rage.webp', name: 'Battle Frenzy', cd: 3, anim: 'attack', target: 'self', mult: 0, vfx: 'buff', onHit: [{ st: 'rage', n: 2, self: true }] },
      { id: 'inf_hell', icon: 'assets/skills/inf_hell.webp', name: 'Infernal Fury', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.5, vfx: 'wave', onHit: [{ st: 'burn', n: 3 }, { st: 'rage', n: 2, self: true }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/infernal_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [116, 186, 165, 204], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/infernal_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [2, 144, 396, 253], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/infernal_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [51, 122, 299, 273], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'chronarch', name: 'Chronarch of the Void', side: 'right', role: 'caster',
    hp: 20000, atk: 790, spd: 1.05, portrait: 'assets/cut/chronarch.webp', card: 'assets/card/chronarch.webp',
    passive: { id: 'resonance', icon: 'assets/skills/resonance.webp', name: 'Void Resonance', desc: '+30% damage to debuffed targets' },
    abilities: [
      { id: 'chr_bolt', icon: 'assets/skills/chr_bolt.webp', name: 'Void Volley', cd: 2, anim: 'attack', target: 'lowest', mult: 1.75, vfx: 'proj' },
      { id: 'chr_expose', icon: 'assets/skills/chr_expose.webp', name: 'Void Unravel', cd: 3, anim: 'attack', target: 'one', mult: 0.9, vfx: 'proj', dispel: true, onHit: [{ st: 'expose', n: 3, amt: 0.25 }, { st: 'curse', n: 2 }] },
      { id: 'chr_meteor', icon: 'assets/skills/chr_meteor.webp', name: 'Meteor Storm', ult: true, cd: 4, anim: 'super', target: 'all', mult: 2.0, vfx: 'meteors' },
    ],
    sheets: {
      idle:   { src: 'assets/norm/chronarch_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [122, 185, 139, 206], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/chronarch_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [76, 181, 246, 214], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/chronarch_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [94, 170, 252, 230], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'aeon', name: 'Aeon Oracle', side: 'right', role: 'caster',
    hp: 20000, atk: 660, spd: 1.1, portrait: 'assets/card/aeon.webp', card: 'assets/card/aeon.webp',
    passive: { id: 'timeless', icon: 'assets/skills/starblessing.webp', name: 'Timeless Grace', desc: 'Heals all allies for 3% max HP each round' },
    abilities: [
      { id: 'aeo_mend', icon: 'assets/skills/hel_bless.webp', name: 'Temporal Mend', cd: 2, anim: 'attack', target: 'allyLow', mult: 0, vfx: 'heal', heal: 0.20, onHit: [{ st: 'regen', n: 3 }] },
      { id: 'aeo_nova', icon: 'assets/skills/lich_nova.webp', name: 'Astral Collapse', cd: 3, anim: 'attack', target: 'all', mult: 1.4, vfx: 'shards', onHit: [{ st: 'expose', n: 2, amt: 0.15 }, { st: 'curse', n: 2 }] },
      { id: 'aeo_rewind', icon: 'assets/skills/sw_nova.webp', name: 'Eternal Rewind', ult: true, cd: 4, anim: 'super', target: 'allyAll', mult: 0, vfx: 'heal', heal: 0.20, shield: 0.12, cleanse: true, onHit: [{ st: 'regen', n: 3 }, { st: 'immune', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/aeon_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [92, 139, 205, 259], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/aeon_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [86, 136, 249, 261], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/aeon_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [94, 169, 224, 224], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'warlord', name: 'Runecleave Warlord', side: 'left', role: 'melee',
    hp: 27000, atk: 560, spd: 0.85, portrait: 'assets/cut/warlord.webp', card: 'assets/card/warlord.webp',
    passive: { id: 'warbanner', icon: 'assets/skills/warbanner.webp', name: 'War Banner', desc: 'While alive — team deals +12% damage' },
    abilities: [
      { id: 'war_taunt', icon: 'assets/skills/war_taunt.webp', name: 'Challenge', cd: 2, anim: 'attack', target: 'all', mult: 1.1, vfx: 'wave', onHit: [{ st: 'taunt', n: 2, self: true }] },
      { id: 'war_wall', icon: 'assets/skills/war_wall.webp', name: 'Iron Wall', cd: 3, anim: 'attack', target: 'allyAll', mult: 0, vfx: 'buff', shield: 0.12, onHit: [{ st: 'fortify', n: 3, amt: 0.18 }] },
      { id: 'war_sunder', icon: 'assets/skills/war_sunder.webp', name: 'Earth Sunder', ult: true, cd: 4, anim: 'super', target: 'all', mult: 2.0, vfx: 'wave', onHit: [{ st: 'stun', n: 1, chance: 0.5 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/warlord_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [163, 185, 76, 208], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/warlord_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [3, 84, 360, 314], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/warlord_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [106, 174, 225, 221], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'reaper', name: 'Moonshade Reaper', side: 'right', role: 'melee',
    hp: 18000, atk: 830, spd: 1.3, portrait: 'assets/cut/reaper.webp', card: 'assets/card/reaper.webp',
    passive: { id: 'assassin', icon: 'assets/skills/assassin.webp', name: 'Killer', desc: '+20% crit chance' },
    abilities: [
      { id: 'rea_swift', icon: 'assets/skills/rea_swift.webp', name: 'Swift Stroke', cd: 2, anim: 'attack', target: 'lowest', mult: 1.4, vfx: 'melee' },
      { id: 'rea_bleed', icon: 'assets/skills/rea_bleed.webp', name: 'Hemorrhage', cd: 3, anim: 'attack', target: 'lowest', mult: 1.1, vfx: 'melee', onHit: [{ st: 'bleed', n: 3 }, { st: 'buff', n: 2, self: true }] },
      { id: 'rea_exec', icon: 'assets/skills/rea_exec.webp', name: 'Execution', ult: true, cd: 4, anim: 'super', target: 'lowest', mult: 2.8, vfx: 'melee', execute: 0.35 },
    ],
    sheets: {
      idle:   { src: 'assets/norm/reaper_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [154, 185, 89, 208], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/reaper_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [73, 122, 298, 273], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/reaper_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [103, 180, 251, 213], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'sovereign', name: 'Bloodthorn Sovereign', side: 'right', role: 'caster',
    hp: 21000, atk: 700, spd: 1.0, portrait: 'assets/cut/sovereign.webp', card: 'assets/card/sovereign.webp',
    passive: { id: 'bloodpact', icon: 'assets/skills/bloodpact.webp', name: 'Blood Pact', desc: 'Her damage heals the most wounded ally for 30%' },
    abilities: [
      { id: 'sov_wither', icon: 'assets/skills/sov_wither.webp', name: 'Blight', cd: 2, anim: 'attack', target: 'lowest', mult: 1.2, vfx: 'proj', onHit: [{ st: 'wither', n: 3 }, { st: 'bleed', n: 2 }] },
      { id: 'sov_offer', icon: 'assets/skills/sov_offer.webp', name: 'Dark Offering', cd: 3, anim: 'attack', target: 'allyAll', mult: 0, vfx: 'heal', heal: 0.09, onHit: [{ st: 'regen', n: 2 }] },
      { id: 'sov_reap', icon: 'assets/skills/sov_reap.webp', name: 'Soul Harvest', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.6, vfx: 'wave', onHit: [{ st: 'bleed', n: 3 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/sovereign_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [103, 184, 194, 209], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/sovereign_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [62, 0, 304, 400], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/sovereign_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [65, 134, 277, 261], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'soulbinder', name: 'Soulbinder Matriarch', side: 'left', role: 'caster',
    hp: 20000, atk: 620, spd: 1.0, portrait: 'assets/cut/soulbinder.webp', card: 'assets/card/soulbinder.webp',
    passive: { id: 'soulward', icon: 'assets/skills/soulward.webp', name: 'Soul Keeper', desc: 'When an ally dies, the whole team heals for 8% max HP' },
    abilities: [
      { id: 'sou_call', icon: 'assets/skills/sou_call.webp', name: 'Soul Summon', cd: 2, anim: 'attack', target: 'allyLow', mult: 0, vfx: 'heal', heal: 0.15, cleanse: true, onHit: [{ st: 'regen', n: 3 }] },
      { id: 'sou_chains', icon: 'assets/skills/sou_chains.webp', name: 'Soul Chains', cd: 3, anim: 'attack', target: 'lowest', mult: 1.05, vfx: 'proj', onHit: [{ st: 'curse', n: 3 }, { st: 'slow', n: 2 }] },
      { id: 'sou_gate', icon: 'assets/skills/sou_gate.webp', name: 'Soul Gate', ult: true, cd: 5, anim: 'super', target: 'allyAll', mult: 0, cleanse: true, vfx: 'heal', heal: 0.12, revive: 0.40, onHit: [{ st: 'regen', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/soulbinder_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [131, 182, 137, 211], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/soulbinder_attack.webp', cols: 5, rows: 5, frames: 25, fps: 28, hit: 13, crop: [66, 2, 266, 398], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/soulbinder_super.webp',  cols: 5, rows: 5, frames: 25, fps: 26, hit: 15, crop: [84, 2, 237, 398], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'crusher', name: 'Frostmane Crusher', side: 'left', role: 'melee',
    hp: 27000, atk: 640, spd: 0.95, portrait: 'assets/cut/crusher.webp', card: 'assets/card/crusher.webp',
    passive: { id: 'thorns', icon: 'assets/skills/thorns.webp', name: 'Thorn Armor', desc: 'Reflects 18% of damage taken back to the attacker' },
    abilities: [
      { id: 'cru_sweep', icon: 'assets/skills/cru_sweep.webp', name: 'Cleaving Sweep', cd: 2, anim: 'attack', target: 'all', mult: 1.15, vfx: 'wave', onHit: [{ st: 'bleed', n: 2 }] },
      { id: 'cru_bulwark', icon: 'assets/skills/cru_bulwark.webp', name: 'Runic Bulwark', cd: 3, anim: 'attack', target: 'self', mult: 0, vfx: 'buff', shield: 0.2, onHit: [{ st: 'taunt', n: 2, self: true }, { st: 'fortify', n: 2, amt: 0.25, self: true }] },
      { id: 'cru_cataclysm', icon: 'assets/skills/cru_cataclysm.webp', name: 'Earth Cataclysm', ult: true, cd: 4, anim: 'super', target: 'all', mult: 2.1, vfx: 'wave', onHit: [{ st: 'stun', n: 1, chance: 0.5 }, { st: 'bleed', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/crusher_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [120, 182, 159, 211], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/crusher_attack.webp', cols: 5, rows: 5, frames: 25, fps: 28, hit: 13, crop: [75, 2, 275, 398], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/crusher_super.webp',  cols: 5, rows: 5, frames: 25, fps: 26, hit: 15, crop: [85, 175, 223, 225], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'dawnguard', name: 'Dawnguard Paladin', side: 'left', role: 'melee',
    hp: 25000, atk: 640, spd: 1.0, portrait: 'assets/cut/dawnguard.webp', card: 'assets/card/dawnguard.webp',
    passive: { id: 'dawnward', icon: 'assets/skills/dawnward.webp', name: 'Dawn Protector', desc: 'While alive, team takes -8% damage' },
    abilities: [
      { id: 'dawn_smite', icon: 'assets/skills/dawn_smite.webp', name: 'Dawn Crescent', cd: 2, anim: 'attack', target: 'two', mult: 1.3, vfx: 'holy', onHit: [{ st: 'expose', n: 2, amt: 0.2 }] },
      { id: 'dawn_light', icon: 'assets/skills/dawn_light.webp', name: 'Sunrise', cd: 3, anim: 'attack', target: 'allyLow', mult: 0, vfx: 'heal', heal: 0.22, onHit: [{ st: 'regen', n: 3 }] },
      { id: 'dawn_judgment', icon: 'assets/skills/dawn_judgment.webp', name: 'Dawn Judgment', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.7, vfx: 'holy', onHit: [{ st: 'expose', n: 2, amt: 0.2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/dawnguard_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [151, 183, 107, 210], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/dawnguard_attack.webp', cols: 5, rows: 5, frames: 25, fps: 28, hit: 13, crop: [19, 115, 323, 285], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/dawnguard_super.webp',  cols: 5, rows: 5, frames: 25, fps: 26, hit: 14, crop: [66, 158, 266, 236], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'ember', name: 'Emberscale Duelist', side: 'right', role: 'melee',
    hp: 23000, atk: 720, spd: 1.05, portrait: 'assets/cut/ember.webp', card: 'assets/card/ember.webp',
    passive: { id: 'aegisgen', icon: 'assets/skills/aegisgen.webp', name: 'Blade and Shield', desc: 'Each attack grants a shield (10% of damage dealt)' },
    abilities: [
      { id: 'emb_slash', icon: 'assets/skills/emb_slash.webp', name: 'Flame Edge', cd: 2, anim: 'attack', target: 'one', mult: 1.6, vfx: 'melee', onHit: [{ st: 'burn', n: 3 }] },
      { id: 'emb_bash', icon: 'assets/skills/emb_bash.webp', name: 'Shield Bash', cd: 3, anim: 'attack', target: 'one', mult: 1.0, vfx: 'melee', onHit: [{ st: 'stun', n: 1 }] },
      { id: 'emb_whirl', icon: 'assets/skills/emb_whirl.webp', name: 'Fire Whirlwind', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.9, vfx: 'firewhirl', onHit: [{ st: 'burn', n: 3 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/ember_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [106, 183, 189, 210], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/ember_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [44, 137, 301, 263], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/ember_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [59, 153, 281, 247], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'naga', name: 'Tidecaller Naga', side: 'right', role: 'melee',
    hp: 22000, atk: 750, spd: 1.0, portrait: 'assets/cut/naga.webp', card: 'assets/card/naga.webp',
    passive: { id: 'undertow', icon: 'assets/skills/undertow.webp', name: 'Undertow', desc: '+25% damage to slowed and frozen targets' },
    abilities: [
      { id: 'naga_pierce', icon: 'assets/skills/naga_pierce.webp', name: 'Tidal Trident', cd: 2, anim: 'attack', target: 'one', mult: 1.6, vfx: 'melee', onHit: [{ st: 'slow', n: 2 }] },
      { id: 'naga_surge', icon: 'assets/skills/naga_surge.webp', name: 'Tidal Wave', cd: 3, anim: 'attack', target: 'two', mult: 1.2, vfx: 'wave', onHit: [{ st: 'slow', n: 2 }] },
      { id: 'naga_maelstrom', icon: 'assets/skills/naga_maelstrom.webp', name: 'Great Maelstrom', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.9, vfx: 'watervortex', onHit: [{ st: 'slow', n: 2 }, { st: 'stun', n: 1, chance: 0.4 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/naga_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [110, 184, 183, 210], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/naga_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [91, 185, 247, 211], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/naga_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [72, 143, 258, 257], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'tempest', name: 'Tempest Reaper', side: 'left', role: 'melee',
    hp: 19500, atk: 810, spd: 1.15, portrait: 'assets/cut/tempest.webp', card: 'assets/card/tempest.webp',
    passive: { id: 'stormreap', icon: 'assets/skills/stormreap.webp', name: 'Storm Reaper', desc: '+25% damage to stunned and slowed targets' },
    abilities: [
      { id: 'tmp_reap', icon: 'assets/skills/tmp_reap.webp', name: 'Storm Scythe', cd: 2, anim: 'attack', target: 'one', mult: 1.6, vfx: 'melee', onHit: [{ st: 'stun', n: 1, chance: 0.35 }] },
      { id: 'tmp_chain', icon: 'assets/skills/tmp_chain.webp', name: 'Lightning Chain', cd: 3, anim: 'attack', target: 'two', mult: 1.25, vfx: 'storm', onHit: [{ st: 'slow', n: 2 }, { st: 'stun', n: 1, chance: 0.3 }] },
      { id: 'tmp_harvest', icon: 'assets/skills/tmp_harvest.webp', name: 'Storm Harvest', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.9, vfx: 'storm', onHit: [{ st: 'slow', n: 2 }, { st: 'stun', n: 1, chance: 0.4 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/tempest_idle.webp',   cols: 5, rows: 5, frames: 10, fps: 9, crop: [91, 187, 213, 208], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/tempest_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 14, crop: [88, 166, 233, 229], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/tempest_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [87, 162, 239, 231], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'blade', name: 'Sylvan Bladedancer', side: 'right', role: 'melee',
    hp: 18000, atk: 850, spd: 1.35, portrait: 'assets/cut/blade.webp', card: 'assets/card/blade.webp',
    passive: { id: 'assassin', icon: 'assets/skills/assassin.webp', name: 'Dancing Death', desc: '+20% crit chance' },
    abilities: [
      { id: 'blade_slash', icon: 'assets/skills/blade_slash.webp', name: 'Blade Dance', cd: 2, anim: 'attack', target: 'lowest', mult: 1.7, vfx: 'melee' },
      { id: 'blade_gale', icon: 'assets/skills/blade_gale.webp', name: 'Blade Gale', cd: 3, anim: 'attack', target: 'two', mult: 1.2, vfx: 'melee', onHit: [{ st: 'bleed', n: 3 }] },
      { id: 'blade_storm', icon: 'assets/skills/blade_storm.webp', name: 'Blade Storm', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.9, vfx: 'wave', onHit: [{ st: 'bleed', n: 3 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/blade_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 10, crop: [102, 184, 194, 210], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/blade_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 8, crop: [94, 156, 247, 239], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/blade_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 12, crop: [98, 2, 248, 398], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'glacia', name: 'Frostspear Sentinel', side: 'left', role: 'melee',
    hp: 24000, atk: 720, spd: 1.0, portrait: 'assets/cut/glacia.webp', card: 'assets/card/glacia.webp',
    passive: { id: 'frostaura', icon: 'assets/skills/frostaura.webp', name: 'Frost Aura', desc: '+25% damage to slowed and frozen targets' },
    abilities: [
      { id: 'gla_lance', icon: 'assets/skills/gla_lance.webp', name: 'Ice Lance', cd: 2, anim: 'attack', target: 'one', mult: 1.6, vfx: 'melee', onHit: [{ st: 'slow', n: 2 }] },
      { id: 'gla_shards', icon: 'assets/skills/gla_shards.webp', name: 'Ice Shards', cd: 3, anim: 'attack', target: 'two', mult: 1.2, vfx: 'shards', onHit: [{ st: 'frozen', n: 1, chance: 0.5 }] },
      { id: 'gla_blizzard', icon: 'assets/skills/gla_blizzard.webp', name: 'Ice Storm', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.9, vfx: 'shards', onHit: [{ st: 'frozen', n: 1 }, { st: 'slow', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/glacia_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [124, 184, 146, 209], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/glacia_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [83, 185, 238, 209], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/glacia_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [98, 162, 232, 238], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'lich', name: 'Lich Sovereign', side: 'right', role: 'caster',
    hp: 20000, atk: 800, spd: 1.0, portrait: 'assets/cut/lich.webp', card: 'assets/card/lich.webp',
    passive: { id: 'lichlord', icon: 'assets/skills/lichlord.webp', name: 'Lich Dominion', desc: '+25% damage to cursed and withered targets' },
    abilities: [
      { id: 'lich_bolt', icon: 'assets/skills/lich_bolt.webp', name: 'Soul Volley', cd: 2, anim: 'attack', target: 'lowest', mult: 1.65, vfx: 'proj', onHit: [{ st: 'curse', n: 3 }] },
      { id: 'lich_wither', icon: 'assets/skills/lich_wither.webp', name: 'Wither', cd: 3, anim: 'attack', target: 'one', mult: 1.0, vfx: 'proj', onHit: [{ st: 'wither', n: 3 }, { st: 'expose', n: 3, amt: 0.2 }] },
      { id: 'lich_nova', icon: 'assets/skills/lich_nova.webp', name: 'Soul Nova', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.8, vfx: 'shards', onHit: [{ st: 'curse', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/lich_idle.webp',   cols: 1, rows: 1, frames: 1, fps: 1, crop: [140, 185, 122, 208], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/lich_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [102, 195, 216, 198], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/lich_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [90, 2, 236, 398], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'magma', name: 'Magma Warbringer', side: 'right', role: 'melee',
    hp: 26000, atk: 780, spd: 0.9, portrait: 'assets/cut/magma.webp', card: 'assets/card/magma.webp',
    passive: { id: 'berserk', icon: 'assets/skills/berserk.webp', name: 'Magma Blood', desc: '+25% damage when below 50% HP' },
    abilities: [
      { id: 'mag_cleave', icon: 'assets/skills/mag_cleave.webp', name: 'Lava Cleave', cd: 2, anim: 'attack', target: 'one', mult: 1.7, vfx: 'melee', onHit: [{ st: 'burn', n: 3 }] },
      { id: 'mag_rupture', icon: 'assets/skills/mag_rupture.webp', name: 'Magma Rupture', cd: 3, anim: 'attack', target: 'two', mult: 1.2, vfx: 'wave', onHit: [{ st: 'burn', n: 2 }] },
      { id: 'mag_eruption', icon: 'assets/skills/mag_eruption.webp', name: 'Eruption', ult: true, cd: 4, anim: 'super', target: 'all', mult: 2.0, vfx: 'wave', onHit: [{ st: 'burn', n: 3 }, { st: 'stun', n: 1, chance: 0.4 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/magma_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [118, 182, 157, 211], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/magma_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [104, 193, 222, 203], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/magma_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [84, 184, 222, 214], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'plague', name: 'Plaguebringer', side: 'left', role: 'caster',
    hp: 21000, atk: 760, spd: 1.05, portrait: 'assets/cut/plague.webp', card: 'assets/card/plague.webp',
    passive: { id: 'plaguemark', icon: 'assets/skills/plaguemark.webp', name: 'Plague Mark', desc: '+25% damage to poisoned and cursed targets' },
    abilities: [
      { id: 'pla_bolt', icon: 'assets/skills/pla_bolt.webp', name: 'Poison Orb', cd: 2, anim: 'attack', target: 'lowest', mult: 1.6, vfx: 'proj', onHit: [{ st: 'wither', n: 3 }] },
      { id: 'pla_cloud', icon: 'assets/skills/pla_cloud.webp', name: 'Plague Cloud', cd: 3, anim: 'attack', target: 'two', mult: 1.0, vfx: 'proj', onHit: [{ st: 'wither', n: 2 }, { st: 'slow', n: 2 }] },
      { id: 'pla_pandemic', icon: 'assets/skills/pla_pandemic.webp', name: 'Pandemic', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.8, vfx: 'shards', onHit: [{ st: 'wither', n: 3 }, { st: 'curse', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/plague_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [135, 183, 128, 210], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/plague_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [138, 194, 189, 199], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/plague_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [91, 2, 216, 398], frameW: 400, frameH: 400 },
    },
  },

  // ===== EPIC HEROES (lower stats, simpler kits) =====
  {
    id: 'pharaoh', name: 'Sandstorm Pharaoh', side: 'right', role: 'melee', rarity: 'epic', bench: true,
    hp: 22000, atk: 510, spd: 0.9, portrait: 'assets/card/pharaoh.webp', card: 'assets/card/pharaoh.webp',
    passive: { id: 'sandarmor', icon: 'assets/skills/sandarmor.webp', name: 'Sand Armor', desc: '-8% incoming damage' },
    abilities: [
      { id: 'pha_slash', icon: 'assets/skills/pha_slash.webp', name: 'Desert Slash', cd: 2, anim: 'attack', target: 'one', mult: 1.3, vfx: 'melee', onHit: [{ st: 'slow', n: 2 }] },
      { id: 'pha_dust', icon: 'assets/skills/pha_dust.webp', name: 'Dust Storm', cd: 3, anim: 'attack', target: 'all', mult: 0.9, vfx: 'wave', onHit: [{ st: 'curse', n: 2 }] },
      { id: 'pha_wrath', icon: 'assets/skills/pha_wrath.webp', name: 'Pharaoh\'s Wrath', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.5, vfx: 'wave', onHit: [{ st: 'stun', n: 1, chance: 0.3 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/pharaoh_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [90, 196, 176, 201], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/pharaoh_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [90, 184, 220, 213], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/pharaoh_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [90, 184, 220, 216], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'thornweaver', name: 'Thornweaver Druid', side: 'left', role: 'caster', rarity: 'epic', bench: true,
    hp: 18000, atk: 490, spd: 1.0, portrait: 'assets/card/thornweaver.webp', card: 'assets/card/thornweaver.webp',
    passive: { id: 'naturebond', icon: 'assets/skills/naturebond.webp', name: 'Nature Bond', desc: 'Team heals 3% max HP at round start' },
    abilities: [
      { id: 'tho_mend', icon: 'assets/skills/tho_mend.webp', name: 'Root Mend', cd: 2, anim: 'attack', target: 'allyLow', mult: 0, vfx: 'heal', heal: 0.15, onHit: [{ st: 'regen', n: 2 }] },
      { id: 'tho_bark', icon: 'assets/skills/tho_bark.webp', name: 'Bark Shield', cd: 3, anim: 'attack', target: 'allyAll', mult: 0, vfx: 'buff', shield: 0.08 },
      { id: 'tho_over', icon: 'assets/skills/tho_over.webp', name: 'Overgrowth', ult: true, cd: 4, anim: 'super', target: 'allyAll', mult: 0, vfx: 'heal', heal: 0.10, cleanse: true, onHit: [{ st: 'regen', n: 3 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/thornweaver_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [152, 189, 89, 211], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/thornweaver_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [90, 184, 220, 216], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/thornweaver_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [90, 184, 220, 216], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'arachnid', name: 'Voidweaver Arachnid', side: 'right', role: 'melee', rarity: 'epic', bench: true,
    hp: 15500, atk: 690, spd: 1.2, portrait: 'assets/card/arachnid.webp', card: 'assets/card/arachnid.webp',
    passive: { id: 'venomfang', icon: 'assets/skills/venomfang.webp', name: 'Venom Fangs', desc: '+15% crit chance' },
    abilities: [
      { id: 'ara_fang', icon: 'assets/skills/ara_fang.webp', name: 'Fang Strike', cd: 2, anim: 'attack', target: 'lowest', mult: 1.4, vfx: 'melee', onHit: [{ st: 'wither', n: 2 }] },
      { id: 'ara_web', icon: 'assets/skills/ara_web.webp', name: 'Web Snare', cd: 3, anim: 'attack', target: 'one', mult: 1.0, vfx: 'proj', onHit: [{ st: 'slow', n: 2 }, { st: 'stun', n: 1 }] },
      { id: 'ara_death', icon: 'assets/skills/ara_death.webp', name: 'Death Weave', ult: true, cd: 4, anim: 'super', target: 'lowest', mult: 2.2, vfx: 'melee', onHit: [{ st: 'wither', n: 3 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/arachnid_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [93, 206, 193, 189], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/arachnid_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [90, 184, 220, 213], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/arachnid_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [90, 184, 220, 214], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'frostclaw', name: 'Frostclaw Berserker', side: 'left', role: 'melee', rarity: 'epic', bench: true,
    hp: 24000, atk: 480, spd: 0.85, portrait: 'assets/card/frostclaw.webp', card: 'assets/card/frostclaw.webp',
    passive: { id: 'frostguard', icon: 'assets/skills/frostguard.webp', name: 'Frostguard', desc: '-10% incoming damage' },
    abilities: [
      { id: 'frc_cleave', icon: 'assets/skills/frc_cleave.webp', name: 'Frost Cleave', cd: 2, anim: 'attack', target: 'one', mult: 1.3, vfx: 'melee', onHit: [{ st: 'slow', n: 2 }] },
      { id: 'frc_roar', icon: 'assets/skills/frc_roar.webp', name: 'Blizzard Roar', cd: 3, anim: 'attack', target: 'all', mult: 0.85, vfx: 'wave', onHit: [{ st: 'stun', n: 1, chance: 0.25 }] },
      { id: 'frc_annihil', icon: 'assets/skills/frc_annihil.webp', name: 'Arctic Annihilation', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.6, vfx: 'wave', onHit: [{ st: 'slow', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/frostclaw_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [134, 174, 131, 223], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/frostclaw_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [111, 135, 226, 261], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/frostclaw_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [59, 0, 310, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'inferno', name: 'Inferno Ravager', side: 'right', role: 'melee', rarity: 'epic', bench: true,
    hp: 26000, atk: 560, spd: 0.80, portrait: 'assets/card/inferno.webp', card: 'assets/card/inferno.webp',
    passive: { id: 'demonwrath', icon: 'assets/skills/demonwrath.webp', name: "Demon's Wrath", desc: '+15% ATK when below 50% HP' },
    abilities: [
      { id: 'inf_demolish', icon: 'assets/skills/inf_demolish.webp', name: 'Demolish', cd: 2, anim: 'attack', target: 'one', mult: 1.4, vfx: 'melee', onHit: [{ st: 'stun', n: 1, chance: 0.35 }] },
      { id: 'inf_roar', icon: 'assets/skills/inf_roar.webp', name: 'Infernal Roar', cd: 3, anim: 'attack', target: 'all', mult: 0.9, vfx: 'wave', onHit: [{ st: 'burn', n: 2 }, { st: 'slow', n: 1 }] },
      { id: 'inf_hellstorm', icon: 'assets/skills/inf_hellstorm.webp', name: 'Hellstorm', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.5, vfx: 'meteors', onHit: [{ st: 'burn', n: 3 }, { st: 'stun', n: 1, chance: 0.30 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/inferno_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [79, 161, 236, 235], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/inferno_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [0, 102, 364, 298], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/inferno_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [65, 0, 251, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'timewarden', name: 'Timewarden Sage', side: 'left', role: 'caster', rarity: 'epic', bench: true,
    hp: 17000, atk: 600, spd: 1.05, portrait: 'assets/card/timewarden.webp', card: 'assets/card/timewarden.webp',
    passive: { id: 'temporal', icon: 'assets/skills/temporal.webp', name: 'Temporal Mastery', desc: '+10% damage to slowed/stunned targets' },
    abilities: [
      { id: 'tw_bolt', icon: 'assets/skills/tw_bolt.webp', name: 'Time Bolt', cd: 2, anim: 'attack', target: 'one', mult: 1.3, vfx: 'proj', onHit: [{ st: 'slow', n: 2 }] },
      { id: 'tw_cage', icon: 'assets/skills/tw_cage.webp', name: 'Chrono Cage', cd: 3, anim: 'attack', target: 'two', mult: 1.0, vfx: 'shards', onHit: [{ st: 'stun', n: 1 }, { st: 'slow', n: 2 }] },
      { id: 'tw_collapse', icon: 'assets/skills/tw_collapse.webp', name: 'Temporal Collapse', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.4, vfx: 'shards', onHit: [{ st: 'slow', n: 3 }, { st: 'stun', n: 1, chance: 0.40 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/timewarden_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [110, 169, 179, 227], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/timewarden_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [82, 154, 254, 245], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/timewarden_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [89, 180, 223, 219], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'shadowpaw', name: 'Shadowpaw Predator', side: 'right', role: 'melee', rarity: 'epic', bench: true,
    hp: 14500, atk: 720, spd: 1.25, portrait: 'assets/card/shadowpaw.webp', card: 'assets/card/shadowpaw.webp',
    passive: { id: 'predator', icon: 'assets/skills/predator.webp', name: "Predator's Sense", desc: '+20% damage to bleeding/burning targets' },
    abilities: [
      { id: 'sp_fang', icon: 'assets/skills/sp_fang.webp', name: 'Twin Fang', cd: 2, anim: 'attack', target: 'lowest', mult: 1.5, vfx: 'melee', onHit: [{ st: 'bleed', n: 2 }] },
      { id: 'sp_pounce', icon: 'assets/skills/sp_pounce.webp', name: 'Shadow Pounce', cd: 3, anim: 'attack', target: 'one', mult: 1.8, vfx: 'melee', onHit: [{ st: 'expose', n: 2, amt: 0.15 }] },
      { id: 'sp_rend', icon: 'assets/skills/sp_rend.webp', name: 'Ember Rend', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.3, vfx: 'wave', onHit: [{ st: 'bleed', n: 3 }, { st: 'burn', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/shadowpaw_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [79, 185, 235, 212], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/shadowpaw_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [69, 215, 279, 185], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/shadowpaw_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [70, 0, 262, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'ironwolf', name: 'Ironwolf Guardian', side: 'left', role: 'melee', rarity: 'epic', bench: true,
    hp: 28000, atk: 420, spd: 0.75, portrait: 'assets/card/ironwolf.webp', card: 'assets/card/ironwolf.webp',
    passive: { id: 'moonborn', icon: 'assets/skills/moonborn.webp', name: 'Moonborn', desc: 'Heals 4% max HP per round' },
    abilities: [
      { id: 'iw_bash', icon: 'assets/skills/iw_bash.webp', name: 'Shield Bash', cd: 2, anim: 'attack', target: 'one', mult: 1.1, vfx: 'melee', onHit: [{ st: 'stun', n: 1, chance: 0.40 }] },
      { id: 'iw_ward', icon: 'assets/skills/iw_ward.webp', name: 'Lunar Ward', cd: 3, anim: 'attack', target: 'allyAll', mult: 0, vfx: 'buff', shield: 0.12, onHit: [{ st: 'fortify', n: 2, amt: 0.15 }, { st: 'taunt', n: 2, self: true }] },
      { id: 'iw_moonfall', icon: 'assets/skills/iw_moonfall.webp', name: 'Moonfall', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.2, vfx: 'shards', onHit: [{ st: 'stun', n: 1, chance: 0.50 }, { st: 'slow', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/ironwolf_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [129, 170, 138, 226], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/ironwolf_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [99, 122, 265, 275], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/ironwolf_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [81, 0, 240, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'lunara', name: 'Lunara Enchantress', side: 'right', role: 'caster', rarity: 'epic', bench: true,
    hp: 16000, atk: 550, spd: 1.00, portrait: 'assets/card/lunara.webp', card: 'assets/card/lunara.webp',
    passive: { id: 'luminance', icon: 'assets/skills/luminance.webp', name: 'Luminance', desc: '+12% ATK while above 70% HP' },
    abilities: [
      { id: 'lun_beam', icon: 'assets/skills/lun_beam.webp', name: 'Moonbeam', cd: 2, anim: 'attack', target: 'one', mult: 1.3, vfx: 'proj', onHit: [{ st: 'slow', n: 2 }] },
      { id: 'lun_dust', icon: 'assets/skills/lun_dust.webp', name: 'Dream Dust', cd: 3, anim: 'attack', target: 'two', mult: 0.9, vfx: 'shards', onHit: [{ st: 'stun', n: 1, chance: 0.40 }, { st: 'expose', n: 2, amt: 0.12 }] },
      { id: 'lun_eclipse', icon: 'assets/skills/lun_eclipse.webp', name: 'Lunar Eclipse', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.3, vfx: 'shards', onHit: [{ st: 'slow', n: 3 }, { st: 'burn', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/lunara_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [127, 175, 143, 220], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/lunara_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [82, 145, 265, 255], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/lunara_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [92, 0, 220, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'stoneshell', name: 'Stoneshell Warden', side: 'left', role: 'melee', rarity: 'epic', bench: true,
    hp: 32000, atk: 380, spd: 0.65, portrait: 'assets/card/stoneshell.webp', card: 'assets/card/stoneshell.webp',
    passive: { id: 'ironshell', icon: 'assets/skills/ironshell.webp', name: 'Iron Shell', desc: 'Takes 10% less damage' },
    abilities: [
      { id: 'ss_smash', icon: 'assets/skills/ss_smash.webp', name: 'Hammer Smash', cd: 2, anim: 'attack', target: 'one', mult: 1.2, vfx: 'melee', onHit: [{ st: 'stun', n: 1, chance: 0.35 }] },
      { id: 'ss_fortify', icon: 'assets/skills/ss_fortify.webp', name: 'Tidal Fortify', cd: 3, anim: 'attack', target: 'allyAll', mult: 0, vfx: 'buff', shield: 0.15, onHit: [{ st: 'fortify', n: 2, amt: 0.20 }, { st: 'taunt', n: 2, self: true }] },
      { id: 'ss_quake', icon: 'assets/skills/ss_quake.webp', name: 'Earthshatter', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.1, vfx: 'wave', onHit: [{ st: 'stun', n: 1, chance: 0.45 }, { st: 'slow', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/stoneshell_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [82, 176, 227, 220], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/stoneshell_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [81, 136, 271, 260], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/stoneshell_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [77, 0, 231, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'duskblade', name: 'Duskblade Reaper', side: 'right', role: 'melee', rarity: 'epic', bench: true,
    hp: 18000, atk: 680, spd: 1.10, portrait: 'assets/card/duskblade.webp', card: 'assets/card/duskblade.webp',
    passive: { id: 'soulreap', icon: 'assets/skills/soulreap.webp', name: 'Soul Reap', desc: 'Heals 5% of damage dealt' },
    abilities: [
      { id: 'db_slash', icon: 'assets/skills/db_slash.webp', name: 'Crescent Slash', cd: 2, anim: 'attack', target: 'one', mult: 1.5, vfx: 'melee', onHit: [{ st: 'bleed', n: 2 }] },
      { id: 'db_sand', icon: 'assets/skills/db_sand.webp', name: 'Sandstorm', cd: 3, anim: 'attack', target: 'all', mult: 0.9, vfx: 'wave', onHit: [{ st: 'expose', n: 2, amt: 0.12 }, { st: 'slow', n: 1 }] },
      { id: 'db_harvest', icon: 'assets/skills/db_harvest.webp', name: 'Soul Harvest', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.4, vfx: 'wave', onHit: [{ st: 'bleed', n: 3 }, { st: 'burn', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/duskblade_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [111, 170, 168, 228], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/duskblade_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [90, 165, 229, 231], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/duskblade_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [85, 169, 230, 230], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'lionheart', name: 'Lionheart Crusader', side: 'left', role: 'melee', rarity: 'epic', bench: true,
    hp: 30000, atk: 400, spd: 0.70, portrait: 'assets/card/lionheart.webp', card: 'assets/card/lionheart.webp',
    passive: { id: 'valor', icon: 'assets/skills/valor.webp', name: 'Valor', desc: 'Heals lowest HP ally for 3% of max HP each round' },
    abilities: [
      { id: 'lh_strike', icon: 'assets/skills/lh_strike.webp', name: 'Holy Strike', cd: 2, anim: 'attack', target: 'one', mult: 1.2, vfx: 'melee', onHit: [{ st: 'stun', n: 1, chance: 0.30 }] },
      { id: 'lh_aegis', icon: 'assets/skills/lh_aegis.webp', name: "Lion's Aegis", cd: 3, anim: 'attack', target: 'allyAll', mult: 0, vfx: 'buff', shield: 0.12, onHit: [{ st: 'fortify', n: 2, amt: 0.15 }, { st: 'taunt', n: 2, self: true }] },
      { id: 'lh_judgment', icon: 'assets/skills/lh_judgment.webp', name: 'Divine Judgment', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.2, vfx: 'holy', onHit: [{ st: 'stun', n: 1, chance: 0.40 }, { st: 'burn', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/lionheart_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [103, 176, 193, 220], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/lionheart_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [73, 0, 295, 400], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/lionheart_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [70, 0, 303, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'voidreaper', name: 'Voidreaper Knight', side: 'right', role: 'melee', rarity: 'epic', bench: true,
    hp: 16000, atk: 700, spd: 1.15, portrait: 'assets/card/voidreaper.webp', card: 'assets/card/voidreaper.webp',
    passive: { id: 'deathmark', icon: 'assets/skills/deathmark.webp', name: 'Death Mark', desc: '+25% damage to targets below 30% HP' },
    abilities: [
      { id: 'vr_cleave', icon: 'assets/skills/vr_cleave.webp', name: 'Void Cleave', cd: 2, anim: 'attack', target: 'one', mult: 1.4, vfx: 'melee', onHit: [{ st: 'bleed', n: 2 }] },
      { id: 'vr_consume', icon: 'assets/skills/vr_consume.webp', name: 'Soul Consume', cd: 3, anim: 'attack', target: 'lowest', mult: 1.6, vfx: 'melee', onHit: [{ st: 'expose', n: 2, amt: 0.15 }] },
      { id: 'vr_annihil', icon: 'assets/skills/vr_annihil.webp', name: 'Annihilation', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.3, vfx: 'wave', onHit: [{ st: 'bleed', n: 3 }, { st: 'curse', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/voidreaper_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [96, 171, 208, 224], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/voidreaper_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [68, 0, 287, 400], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/voidreaper_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [84, 0, 232, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'starweaver', name: 'Starweaver Oracle', side: 'left', role: 'caster', rarity: 'epic', bench: true,
    hp: 15000, atk: 580, spd: 1.05, portrait: 'assets/card/starweaver.webp', card: 'assets/card/starweaver.webp',
    passive: { id: 'starblessing', icon: 'assets/skills/starblessing.webp', name: 'Star Blessing', desc: 'Heals all allies for 2% max HP per round' },
    abilities: [
      { id: 'sw_bolt', icon: 'assets/skills/sw_bolt.webp', name: 'Arcane Bolt', cd: 2, anim: 'attack', target: 'one', mult: 1.3, vfx: 'proj', onHit: [{ st: 'curse', n: 2 }] },
      { id: 'sw_barrier', icon: 'assets/skills/sw_barrier.webp', name: 'Astral Empower', cd: 3, anim: 'attack', target: 'allyAll', mult: 0, vfx: 'buff', onHit: [{ st: 'buff', n: 2 }] },
      { id: 'sw_nova', icon: 'assets/skills/sw_nova.webp', name: 'Starfall Grace', ult: true, cd: 4, anim: 'super', target: 'allyAll', mult: 0, vfx: 'heal', heal: 0.16, shield: 0.10, cleanse: true, onHit: [{ st: 'regen', n: 3 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/starweaver_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [130, 174, 145, 222], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/starweaver_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [90, 0, 251, 400], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/starweaver_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [94, 164, 241, 234], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'grimhorn', name: 'Grimhorn Titan', side: 'right', role: 'melee', rarity: 'epic', bench: true,
    hp: 24000, atk: 580, spd: 0.85, portrait: 'assets/card/grimhorn.webp', card: 'assets/card/grimhorn.webp',
    passive: { id: 'warcry', icon: 'assets/skills/warcry.webp', name: 'War Cry', desc: 'All allies deal +8% damage' },
    abilities: [
      { id: 'gh_cleave', icon: 'assets/skills/gh_cleave.webp', name: 'Titan Cleave', cd: 2, anim: 'attack', target: 'two', mult: 1.2, vfx: 'melee', onHit: [{ st: 'bleed', n: 2 }] },
      { id: 'gh_roar', icon: 'assets/skills/gh_roar.webp', name: 'Thunder Roar', cd: 3, anim: 'attack', target: 'all', mult: 0.8, vfx: 'wave', onHit: [{ st: 'stun', n: 1, chance: 0.30 }, { st: 'slow', n: 1 }] },
      { id: 'gh_rampage', icon: 'assets/skills/gh_rampage.webp', name: 'Rampage', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.3, vfx: 'wave', onHit: [{ st: 'bleed', n: 3 }, { st: 'stun', n: 1, chance: 0.35 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/grimhorn_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [90, 170, 224, 227], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/grimhorn_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [78, 175, 241, 222], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/grimhorn_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [67, 0, 267, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'celestial', name: 'Celestial Arbiter', side: 'left', role: 'caster', rarity: 'epic', bench: true,
    hp: 20000, atk: 780, spd: 1.0, portrait: 'assets/card/celestial.webp', card: 'assets/card/celestial.webp',
    passive: { id: 'starblessing', icon: 'assets/skills/starblessing.webp', name: 'Astral Grace', desc: 'Heals all allies for 2% max HP per round' },
    abilities: [
      { id: 'cel_moonfire', icon: 'assets/skills/sw_bolt.webp', name: 'Moonfire', cd: 2, anim: 'attack', target: 'one', mult: 1.7, vfx: 'proj', onHit: [{ st: 'burn', n: 3 }, { st: 'expose', n: 2, amt: 0.15 }] },
      { id: 'cel_nova', icon: 'assets/skills/lich_nova.webp', name: 'Star Nova', cd: 3, anim: 'attack', target: 'all', mult: 1.25, vfx: 'shards', onHit: [{ st: 'curse', n: 2 }] },
      { id: 'cel_cataclysm', icon: 'assets/skills/chr_meteor.webp', name: 'Celestial Cataclysm', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.9, vfx: 'wave', onHit: [{ st: 'stun', n: 1, chance: 0.4 }, { st: 'expose', n: 2, amt: 0.2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/celestial_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [120, 175, 156, 220], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/celestial_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [103, 128, 269, 270], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/celestial_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [100, 150, 251, 247], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'silverwind', name: 'Silverwind Scout', side: 'left', role: 'melee', rarity: 'rare', bench: true,
    hp: 13000, atk: 560, spd: 1.3, portrait: 'assets/card/silverwind.webp', card: 'assets/card/silverwind.webp',
    passive: { id: 'shadowstep', icon: 'assets/skills/blade_slash.webp', name: 'Shadow Step', desc: '+12% crit chance' },
    abilities: [
      { id: 'siw_twin', icon: 'assets/skills/blade_slash.webp', name: "Twin Slash", cd: 2, anim: 'attack', target: 'one', mult: 1.5, vfx: 'melee', onHit: [{ st: 'bleed', n: 2 }] },
      { id: 'siw_dash', icon: 'assets/skills/db_slash.webp', name: "Wind Dash", cd: 3, anim: 'attack', target: 'lowest', mult: 1.6, vfx: 'melee', onHit: [{ st: 'expose', n: 2, amt: 0.15 }] },
      { id: 'siw_gale', icon: 'assets/skills/blade_storm.webp', name: "Gale Barrage", ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.5, vfx: 'wave', onHit: [{ st: 'bleed', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/silverwind_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [118, 172, 171, 224], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/silverwind_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [89, 105, 294, 293], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/silverwind_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [95, 141, 271, 258], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'reeftide', name: 'Reeftide Guardian', side: 'right', role: 'melee', rarity: 'rare', bench: true,
    hp: 20000, atk: 380, spd: 0.8, portrait: 'assets/card/reeftide.webp', card: 'assets/card/reeftide.webp',
    passive: { id: 'ironshell', icon: 'assets/skills/guardian.webp', name: 'Coral Shell', desc: 'Takes 10% less damage' },
    abilities: [
      { id: 'ree_bash', icon: 'assets/skills/oce_cleave.webp', name: "Tide Bash", cd: 2, anim: 'attack', target: 'one', mult: 1.1, vfx: 'melee', onHit: [{ st: 'stun', n: 1, chance: 0.35 }] },
      { id: 'ree_ward', icon: 'assets/skills/mal_ward.webp', name: "Reef Ward", cd: 3, anim: 'attack', target: 'allyAll', mult: 0, vfx: 'buff', shield: 0.12, onHit: [{ st: 'taunt', n: 2, self: true }] },
      { id: 'ree_sanct', icon: 'assets/skills/hel_bless.webp', name: "Tidal Sanctuary", ult: true, cd: 4, anim: 'super', target: 'allyAll', mult: 0, vfx: 'heal', heal: 0.12, shield: 0.08, cleanse: true, onHit: [{ st: 'regen', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/reeftide_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [79, 173, 248, 224], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/reeftide_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [79, 151, 259, 247], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/reeftide_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [91, 170, 222, 227], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'cinderhorn', name: 'Cinderhorn Brawler', side: 'right', role: 'melee', rarity: 'common', bench: true,
    hp: 16000, atk: 520, spd: 1.0, portrait: 'assets/card/cinderhorn.webp', card: 'assets/card/cinderhorn.webp',
    passive: { id: 'berserk', icon: 'assets/skills/frc_roar.webp', name: 'Blazing Fury', desc: '+25% damage when below 50% HP' },
    abilities: [
      { id: 'cin_fist', icon: 'assets/skills/emb_slash.webp', name: "Ember Fist", cd: 2, anim: 'attack', target: 'one', mult: 1.5, vfx: 'melee', onHit: [{ st: 'burn', n: 3 }] },
      { id: 'cin_charge', icon: 'assets/skills/gh_cleave.webp', name: "Horn Charge", cd: 3, anim: 'attack', target: 'two', mult: 1.2, vfx: 'melee', onHit: [{ st: 'stun', n: 1, chance: 0.30 }] },
      { id: 'cin_rampage', icon: 'assets/skills/inf_hellstorm.webp', name: "Cinder Rampage", ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.5, vfx: 'firewhirl', onHit: [{ st: 'burn', n: 3 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/cinderhorn_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [143, 168, 120, 229], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/cinderhorn_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [96, 116, 254, 280], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/cinderhorn_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [43, 130, 310, 270], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'dawnacolyte', name: 'Dawnchapel Acolyte', side: 'left', role: 'caster', rarity: 'rare', bench: true,
    hp: 13500, atk: 440, spd: 1.05, portrait: 'assets/card/dawnacolyte.webp', card: 'assets/card/dawnacolyte.webp',
    passive: { id: 'valor', icon: 'assets/skills/hel_bless.webp', name: 'Chapel Vigil', desc: 'Heals lowest HP ally for 3% of max HP each round' },
    abilities: [
      { id: 'daw_bolt', icon: 'assets/skills/sw_bolt.webp', name: "Sunbolt", cd: 2, anim: 'attack', target: 'lowest', mult: 1.4, vfx: 'proj', onHit: [{ st: 'expose', n: 2, amt: 0.12 }] },
      { id: 'daw_mend', icon: 'assets/skills/lh_aegis.webp', name: "Mend", cd: 3, anim: 'attack', target: 'allyLow', mult: 0, vfx: 'heal', heal: 0.18, onHit: [{ st: 'regen', n: 3 }] },
      { id: 'daw_bless', icon: 'assets/skills/hel_bless.webp', name: "Dawn Blessing", ult: true, cd: 4, anim: 'super', target: 'allyAll', mult: 0, vfx: 'heal', heal: 0.14, cleanse: true, onHit: [{ st: 'regen', n: 3 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/dawnacolyte_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [126, 163, 166, 232], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/dawnacolyte_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [62, 144, 266, 252], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/dawnacolyte_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [111, 163, 171, 232], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'brassram', name: 'Brass Ram Shieldward', side: 'left', role: 'melee', rarity: 'rare', bench: true,
    hp: 21000, atk: 360, spd: 0.75, portrait: 'assets/card/brassram.webp', card: 'assets/card/brassram.webp',
    passive: { id: 'aegisward', icon: 'assets/skills/aegisward.webp', name: 'Brass Aegis', desc: 'While alive — team takes -10% damage' },
    abilities: [
      { id: 'bra_slam', icon: 'assets/skills/ss_smash.webp', name: "Ram Slam", cd: 2, anim: 'attack', target: 'one', mult: 1.15, vfx: 'melee', onHit: [{ st: 'stun', n: 1, chance: 0.40 }] },
      { id: 'bra_bulwark', icon: 'assets/skills/lh_aegis.webp', name: "Bulwark", cd: 3, anim: 'attack', target: 'self', mult: 0, vfx: 'buff', shield: 0.2, onHit: [{ st: 'taunt', n: 2, self: true }, { st: 'fortify', n: 2, amt: 0.25, self: true }] },
      { id: 'bra_quake', icon: 'assets/skills/ss_quake.webp', name: "Quaking Guard", ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.2, vfx: 'wave', onHit: [{ st: 'stun', n: 1, chance: 0.45 }, { st: 'slow', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/brassram_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [50, 176, 262, 219], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/brassram_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [134, 173, 187, 223], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/brassram_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [70, 137, 260, 260], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'duskthorn', name: 'Duskthorn Hexer', side: 'right', role: 'caster', rarity: 'common', bench: true,
    hp: 14000, atk: 470, spd: 0.95, portrait: 'assets/card/duskthorn.webp', card: 'assets/card/duskthorn.webp',
    passive: { id: 'miasma', icon: 'assets/skills/lich_bolt.webp', name: 'Miasma', desc: '+6% extra damage to cursed enemies' },
    abilities: [
      { id: 'dus_bolt', icon: 'assets/skills/pla_bolt.webp', name: "Hex Bolt", cd: 2, anim: 'attack', target: 'one', mult: 1.3, vfx: 'proj', onHit: [{ st: 'poison', n: 2 }] },
      { id: 'dus_curse', icon: 'assets/skills/chr_bolt.webp', name: "Thorn Curse", cd: 3, anim: 'attack', target: 'two', mult: 1.0, vfx: 'proj', dispel: true, onHit: [{ st: 'curse', n: 2 }, { st: 'expose', n: 2, amt: 0.15 }] },
      { id: 'dus_blight', icon: 'assets/skills/lich_nova.webp', name: "Blight Cloud", ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.3, vfx: 'shards', onHit: [{ st: 'poison', n: 3 }, { st: 'curse', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/duskthorn_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [146, 162, 109, 235], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/duskthorn_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [52, 143, 252, 252], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/duskthorn_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [86, 170, 229, 227], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'frostleopard', name: 'Frostmane Swordsman', side: 'right', role: 'melee', rarity: 'rare', bench: true,
    hp: 15000, atk: 540, spd: 1.1, portrait: 'assets/card/frostleopard.webp', card: 'assets/card/frostleopard.webp',
    passive: { id: 'chill', icon: 'assets/skills/frostaura.webp', name: 'Permafrost', desc: '25% chance to slow on attack' },
    abilities: [
      { id: 'frl_slash', icon: 'assets/skills/frc_cleave.webp', name: "Frost Slash", cd: 2, anim: 'attack', target: 'one', mult: 1.5, vfx: 'melee', onHit: [{ st: 'slow', n: 2 }] },
      { id: 'frl_cut', icon: 'assets/skills/fro_arrow.webp', name: "Glacier Cut", cd: 3, anim: 'attack', target: 'one', mult: 1.2, vfx: 'shards', onHit: [{ st: 'frozen', n: 1 }] },
      { id: 'frl_bliz', icon: 'assets/skills/lich_nova.webp', name: "Blizzard Edge", ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.5, vfx: 'shards', onHit: [{ st: 'frozen', n: 1, chance: 0.5 }, { st: 'slow', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/frostleopard_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [100, 172, 196, 222], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/frostleopard_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [97, 155, 250, 242], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/frostleopard_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [80, 0, 244, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'stonehoof', name: 'Stonehoof Axeman', side: 'left', role: 'melee', rarity: 'rare', bench: true,
    hp: 17000, atk: 500, spd: 0.9, portrait: 'assets/card/stonehoof.webp', card: 'assets/card/stonehoof.webp',
    passive: { id: 'warcry', icon: 'assets/skills/gh_roar.webp', name: 'War Cry', desc: 'All allies deal +8% damage' },
    abilities: [
      { id: 'sto_cleave', icon: 'assets/skills/gh_cleave.webp', name: "Axe Cleave", cd: 2, anim: 'attack', target: 'two', mult: 1.3, vfx: 'melee', onHit: [{ st: 'bleed', n: 2 }] },
      { id: 'sto_pound', icon: 'assets/skills/ss_smash.webp', name: "Ground Pound", cd: 3, anim: 'attack', target: 'all', mult: 0.9, vfx: 'wave', onHit: [{ st: 'stun', n: 1, chance: 0.30 }] },
      { id: 'sto_seismic', icon: 'assets/skills/ss_quake.webp', name: "Seismic Rampage", ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.4, vfx: 'wave', onHit: [{ st: 'stun', n: 1, chance: 0.35 }, { st: 'bleed', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/stonehoof_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [91, 166, 219, 230], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/stonehoof_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [38, 117, 286, 279], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/stonehoof_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [45, 0, 277, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'dustcobra', name: 'Dust Cobra Priest', side: 'right', role: 'caster', rarity: 'rare', bench: true,
    hp: 13500, atk: 460, spd: 1.0, portrait: 'assets/card/dustcobra.webp', card: 'assets/card/dustcobra.webp',
    passive: { id: 'starblessing', icon: 'assets/skills/starblessing.webp', name: 'Desert Blessing', desc: 'Heals all allies for 2% max HP per round' },
    abilities: [
      { id: 'dco_spit', icon: 'assets/skills/pla_bolt.webp', name: "Venom Spit", cd: 2, anim: 'attack', target: 'one', mult: 1.3, vfx: 'proj', onHit: [{ st: 'wither', n: 3 }] },
      { id: 'dco_veil', icon: 'assets/skills/mal_ward.webp', name: "Sand Veil", cd: 3, anim: 'attack', target: 'allyAll', mult: 0, vfx: 'buff', shield: 0.1, onHit: [{ st: 'fortify', n: 2, amt: 0.15 }] },
      { id: 'dco_storm', icon: 'assets/skills/lich_nova.webp', name: "Sandstorm Hex", ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.3, vfx: 'wave', onHit: [{ st: 'slow', n: 2 }, { st: 'curse', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/dustcobra_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [104, 165, 164, 231], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/dustcobra_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [96, 150, 262, 246], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/dustcobra_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [99, 0, 238, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'briarback', name: 'Briarback Brute', side: 'left', role: 'melee', rarity: 'rare', bench: true,
    hp: 19000, atk: 420, spd: 0.85, portrait: 'assets/card/briarback.webp', card: 'assets/card/briarback.webp',
    passive: { id: 'thorns', icon: 'assets/skills/guardian.webp', name: 'Thorn Hide', desc: 'Reflects 18% of damage taken back to the attacker' },
    abilities: [
      { id: 'bri_smash', icon: 'assets/skills/mag_cleave.webp', name: "Bramble Smash", cd: 2, anim: 'attack', target: 'one', mult: 1.3, vfx: 'melee', onHit: [{ st: 'bleed', n: 2 }] },
      { id: 'bri_snare', icon: 'assets/skills/frc_cleave.webp', name: "Root Snare", cd: 3, anim: 'attack', target: 'two', mult: 1.0, vfx: 'wave', onHit: [{ st: 'slow', n: 2 }, { st: 'stun', n: 1, chance: 0.25 }] },
      { id: 'bri_fury', icon: 'assets/skills/gh_cleave.webp', name: "Wildgrowth Fury", ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.4, vfx: 'wave', onHit: [{ st: 'bleed', n: 3 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/briarback_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [142, 164, 116, 234], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/briarback_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [95, 138, 239, 259], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/briarback_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [55, 0, 279, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'stormstone', name: 'Stormstone Golem', side: 'right', role: 'melee', rarity: 'rare', bench: true,
    hp: 20000, atk: 400, spd: 0.8, portrait: 'assets/card/stormstone.webp', card: 'assets/card/stormstone.webp',
    passive: { id: 'ironshell', icon: 'assets/skills/guardian.webp', name: 'Stone Hide', desc: 'Takes 10% less damage' },
    abilities: [
      { id: 'stm_fist', icon: 'assets/skills/ss_smash.webp', name: "Stone Fist", cd: 2, anim: 'attack', target: 'one', mult: 1.15, vfx: 'melee', onHit: [{ st: 'stun', n: 1, chance: 0.35 }] },
      { id: 'stm_ward', icon: 'assets/skills/lh_aegis.webp', name: "Granite Ward", cd: 3, anim: 'attack', target: 'allyAll', mult: 0, vfx: 'buff', shield: 0.12, onHit: [{ st: 'taunt', n: 2, self: true }, { st: 'fortify', n: 2, amt: 0.15 }] },
      { id: 'stm_slam', icon: 'assets/skills/ss_quake.webp', name: "Stormstone Slam", ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.3, vfx: 'wave', onHit: [{ st: 'stun', n: 1, chance: 0.45 }, { st: 'slow', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/stormstone_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [139, 165, 118, 231], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/stormstone_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [111, 154, 226, 243], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/stormstone_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [74, 0, 256, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'dragonlord', name: 'Vaythrax the Everflame', side: 'right', role: 'melee', rarity: 'mythic', bench: true,
    hp: 24000, atk: 820, spd: 0.85, portrait: 'assets/card/dragonlord.webp', card: 'assets/card/dragonlord.webp',
    passive: { id: 'aegisward', icon: 'assets/skills/aegisward.webp', name: 'Everflame Aegis', desc: 'While alive — the whole team takes 10% less damage, wreathed in the dragon-emperor’s protective flame.' },
    abilities: [
      { id: 'dra_claw', icon: 'assets/skills/mag_cleave.webp', name: 'Dragon Rend', cd: 2, anim: 'attack', target: 'one', mult: 1.6, vfx: 'melee', onHit: [{ st: 'bleed', n: 2 }, { st: 'expose', n: 2, amt: 0.18 }] },
      { id: 'dra_breath', icon: 'assets/skills/inf_hellstorm.webp', name: 'Cinder Breath', cd: 3, anim: 'attack', target: 'all', mult: 1.2, vfx: 'wave', onHit: [{ st: 'burn', n: 3 }, { st: 'slow', n: 2 }] },
      { id: 'dra_cataclysm', icon: 'assets/skills/inf_hell.webp', name: 'Everflame Cataclysm', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.8, vfx: 'meteors', onHit: [{ st: 'burn', n: 3 }, { st: 'stun', n: 1, chance: 0.4 }, { st: 'fortify', n: 2, amt: 0.2, self: true }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/dragonlord_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [111, 175, 219, 222], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/dragonlord_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [87, 161, 298, 237], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/dragonlord_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [85, 156, 303, 244], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'tempestgod', name: 'Zephyros, the Tempest Crown', side: 'left', role: 'caster', rarity: 'mythic', bench: true,
    hp: 21000, atk: 860, spd: 1.05, portrait: 'assets/card/tempestgod.webp', card: 'assets/card/tempestgod.webp',
    passive: { id: 'warbanner', icon: 'assets/skills/warbanner.webp', name: 'Stormcrown Banner', desc: 'While alive — all allies deal more damage under the storm-king’s blessing.' },
    abilities: [
      { id: 'zep_bolt', icon: 'assets/skills/sto_jolt.webp', name: 'Thunderlance', cd: 2, anim: 'attack', target: 'lowest', mult: 1.7, vfx: 'proj', onHit: [{ st: 'stun', n: 1, chance: 0.5 }, { st: 'expose', n: 2, amt: 0.15 }] },
      { id: 'zep_chain', icon: 'assets/skills/tmp_chain.webp', name: 'Chain Tempest', cd: 3, anim: 'attack', target: 'all', mult: 1.15, vfx: 'wave', dispel: true, onHit: [{ st: 'slow', n: 2 }, { st: 'stun', n: 1, chance: 0.3 }] },
      { id: 'zep_judgment', icon: 'assets/skills/dawn_judgment.webp', name: 'Heaven’s Verdict', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.7, vfx: 'storm', onHit: [{ st: 'stun', n: 1, chance: 0.6 }, { st: 'expose', n: 3, amt: 0.22 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/tempestgod_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [123, 161, 160, 235], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/tempestgod_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [108, 154, 247, 244], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/tempestgod_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [102, 139, 269, 261], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'chaos', name: 'Xul’Marren, the Unmade', side: 'right', role: 'melee', rarity: 'mythic', bench: true,
    hp: 23000, atk: 840, spd: 0.95, portrait: 'assets/card/chaos.webp', card: 'assets/card/chaos.webp',
    passive: { id: 'berserk', icon: 'assets/skills/berserk.webp', name: 'Unmaking', desc: '+25% damage while below 50% HP; its touch unravels the living.' },
    abilities: [
      // Ближник: подходит и бьёт (vfx melee/wave → meleeStrike в engine.js). Раньше стоял и кидал proj/shards.
      { id: 'xul_rend', icon: 'assets/skills/vr_cleave.webp', name: 'Entropy Rend', cd: 2, anim: 'attack', target: 'one', mult: 1.6, vfx: 'melee', onHit: [{ st: 'curse', n: 2 }, { st: 'wither', n: 3 }] },
      { id: 'xul_collapse', icon: 'assets/skills/tw_collapse.webp', name: 'Reality Collapse', cd: 3, anim: 'attack', target: 'two', mult: 1.3, vfx: 'wave', dispel: true, onHit: [{ st: 'expose', n: 2, amt: 0.2 }, { st: 'slow', n: 2 }] },
      { id: 'xul_unmake', icon: 'assets/skills/vr_annihil.webp', name: 'The Unmaking', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.75, vfx: 'shards', onHit: [{ st: 'curse', n: 2 }, { st: 'wither', n: 3 }, { st: 'stun', n: 1, chance: 0.35 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/chaos_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [95, 164, 213, 230], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/chaos_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [53, 0, 262, 400], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/chaos_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [69, 0, 269, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'phoenix', name: 'Aurelia, the Undying Flame', side: 'left', role: 'caster', rarity: 'mythic', bench: true,
    hp: 20000, atk: 880, spd: 1.1, portrait: 'assets/card/phoenix.webp', card: 'assets/card/phoenix.webp',
    passive: { id: 'valor', icon: 'assets/skills/valor.webp', name: 'Undying Ember', desc: 'Each round heals the lowest-HP ally for 3% of max HP; her flame refuses to die.' },
    abilities: [
      { id: 'aur_flare', icon: 'assets/skills/inf_split.webp', name: 'Solar Flare', cd: 2, anim: 'attack', target: 'one', mult: 1.7, vfx: 'proj', onHit: [{ st: 'burn', n: 3 }, { st: 'expose', n: 2, amt: 0.15 }] },
      { id: 'aur_ember', icon: 'assets/skills/hel_bless.webp', name: 'Emberheart', cd: 3, anim: 'attack', target: 'allyAll', mult: 0, vfx: 'heal', heal: 0.12, onHit: [{ st: 'regen', n: 3 }, { st: 'rage', n: 2 }] },
      { id: 'aur_rebirth', icon: 'assets/skills/sou_gate.webp', name: 'Undying Rebirth', ult: true, cd: 4, anim: 'super', target: 'allyAll', mult: 0, vfx: 'heal', heal: 0.15, revive: 0.45, cleanse: true, onHit: [{ st: 'regen', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/phoenix_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [113, 171, 201, 225], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/phoenix_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [119, 167, 226, 230], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/phoenix_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [96, 174, 227, 224], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'gaia', name: 'Gaia, the Everbloom', side: 'right', role: 'caster', rarity: 'mythic', bench: true,
    hp: 22000, atk: 760, spd: 0.95, portrait: 'assets/card/gaia.webp', card: 'assets/card/gaia.webp',
    passive: { id: 'naturebond', icon: 'assets/skills/naturebond.webp', name: 'Everbloom Grace', desc: 'Each round heals all allies as the living World-Tree blooms.' },
    abilities: [
      { id: 'gaia_thorn', icon: 'assets/skills/bog_bloom.webp', name: 'Bramble Lash', cd: 2, anim: 'attack', target: 'two', mult: 1.3, vfx: 'proj', onHit: [{ st: 'poison', n: 3 }, { st: 'expose', n: 2, amt: 0.15 }] },
      { id: 'gaia_bloom', icon: 'assets/skills/tho_mend.webp', name: 'Lifebloom', cd: 3, anim: 'attack', target: 'allyAll', mult: 0, vfx: 'heal', heal: 0.14, shield: 0.1, onHit: [{ st: 'regen', n: 3 }] },
      { id: 'gaia_worldtree', icon: 'assets/skills/starblessing.webp', name: 'World-Tree Ascendant', ult: true, cd: 4, anim: 'super', target: 'allyAll', mult: 0, vfx: 'heal', heal: 0.16, shield: 0.12, cleanse: true, onHit: [{ st: 'regen', n: 3 }, { st: 'fortify', n: 2, amt: 0.2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/gaia_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [90, 156, 242, 242], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/gaia_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [103, 0, 259, 400], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/gaia_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [91, 173, 226, 226], frameW: 400, frameH: 400 },
    },
  },
  // ── МИРОВЫЕ БОССЫ (двуногие, крупный масштаб). bench+boss: не в обычном ростере,
  //    рисуются движком по id в бою мирового босса. Ульта = супер-анимация.
  {
    id: 'gravemaw_colossus_prime', name: 'Первородный Колосс', side: 'right', role: 'melee', rarity: 'mythic', bench: true, boss: true,
    hp: 60000, atk: 1300, spd: 0.7, portrait: 'assets/card/gravemaw_colossus_prime.webp', card: 'assets/card/gravemaw_colossus_prime.webp',
    passive: { id: 'stonehide', icon: 'assets/skills/tho_mend.webp', name: 'Каменная Твердь', desc: 'Колосс держит удар — команде вокруг него тяжелее пробить броню.' },
    abilities: [
      { id: 'grv_hammer', icon: 'assets/skills/mag_cleave.webp', name: 'Удар молота', cd: 2, anim: 'attack', target: 'one', mult: 1.6, vfx: 'melee', onHit: [{ st: 'expose', n: 2, amt: 0.2 }] },
      { id: 'grv_skin', icon: 'assets/skills/tho_mend.webp', name: 'Каменная кожа', cd: 3, anim: 'attack', target: 'self', mult: 0, vfx: 'buff', shield: 0.2, onHit: [{ st: 'fortify', n: 2, amt: 0.25, self: true }] },
      { id: 'grv_rift', icon: 'assets/skills/inf_hell.webp', name: 'Тектонический Раскол', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.8, vfx: 'quake', onHit: [{ st: 'expose', n: 3, amt: 0.22 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/gravemaw_colossus_prime_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [116, 0, 202, 400], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/gravemaw_colossus_prime_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [60, 126, 275, 271], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/gravemaw_colossus_prime_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [50, 0, 267, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'morvella_blood_eclipse', name: 'Морвелла, Кровавое Затмение', side: 'right', role: 'caster', rarity: 'mythic', bench: true, boss: true,
    hp: 52000, atk: 1200, spd: 0.95, portrait: 'assets/card/morvella_blood_eclipse.webp', card: 'assets/card/morvella_blood_eclipse.webp',
    passive: { id: 'plaguelord', icon: 'assets/skills/bog_bloom.webp', name: 'Владычица Чумы', desc: 'Чумная аура — раны отряда гноятся, лечение слабеет.' },
    abilities: [
      { id: 'mor_bolt', icon: 'assets/skills/bog_bloom.webp', name: 'Кровавый серп', cd: 2, anim: 'attack', target: 'one', mult: 1.55, vfx: 'proj', onHit: [{ st: 'wither', n: 3 }, { st: 'curse', n: 2 }] },
      { id: 'mor_eclipse', icon: 'assets/skills/tho_mend.webp', name: 'Затмение', cd: 3, anim: 'attack', target: 'all', mult: 0.6, vfx: 'wave', onHit: [{ st: 'expose', n: 2, amt: 0.18 }] },
      { id: 'mor_plague', icon: 'assets/skills/inf_hell.webp', name: 'Чумное Затмение', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.7, vfx: 'nuke', onHit: [{ st: 'wither', n: 3 }, { st: 'curse', n: 2 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/morvella_blood_eclipse_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [95, 164, 225, 230], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/morvella_blood_eclipse_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [115, 174, 238, 221], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/morvella_blood_eclipse_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [89, 0, 223, 400], frameW: 400, frameH: 400 },
    },
  },
  {
    id: 'tharos_abyssal_leviathan', name: 'Тарос, Титан Бездны', side: 'right', role: 'melee', rarity: 'mythic', bench: true, boss: true,
    hp: 58000, atk: 1250, spd: 0.8, portrait: 'assets/card/tharos_abyssal_leviathan.webp', card: 'assets/card/tharos_abyssal_leviathan.webp',
    passive: { id: 'frostlord', icon: 'assets/skills/tho_mend.webp', name: 'Владыка Стужи', desc: 'Ледяная аура сковывает — отряд вокруг него ходит реже.' },
    abilities: [
      { id: 'tha_ram', icon: 'assets/skills/mag_cleave.webp', name: 'Ледяной таран', cd: 2, anim: 'attack', target: 'one', mult: 1.6, vfx: 'melee', onHit: [{ st: 'slow', n: 2 }] },
      { id: 'tha_breath', icon: 'assets/skills/tho_mend.webp', name: 'Дыхание бездны', cd: 3, anim: 'attack', target: 'all', mult: 0.6, vfx: 'wave', onHit: [{ st: 'slow', n: 2 }] },
      { id: 'tha_storm', icon: 'assets/skills/inf_hell.webp', name: 'Ледниковый Катаклизм', ult: true, cd: 4, anim: 'super', target: 'all', mult: 1.8, vfx: 'meteors', onHit: [{ st: 'slow', n: 2 }, { st: 'frozen', n: 1, chance: 0.4 }] },
    ],
    sheets: {
      idle:   { src: 'assets/norm/tharos_abyssal_leviathan_idle.webp',   cols: 5, rows: 5, frames: 25, fps: 12, crop: [123, 175, 168, 222], frameW: 400, frameH: 400 },
      attack: { src: 'assets/norm/tharos_abyssal_leviathan_attack.webp', cols: 5, rows: 5, frames: 25, fps: 30, hit: 13, crop: [79, 134, 247, 263], frameW: 400, frameH: 400 },
      super:  { src: 'assets/norm/tharos_abyssal_leviathan_super.webp',  cols: 5, rows: 5, frames: 25, fps: 28, hit: 14, crop: [74, 150, 252, 250], frameW: 400, frameH: 400 },
    },
  },
];

// Hero class(es). Can be a single role (our current ones) or an array of 1-2 roles (new hybrids).
export const HERO_CLASS = {
  helena: ['healer', 'support'],       // клинок-лекарь: лечение + баф/клич команде
  ocean: ['aoe', 'dps'],               // корсар: AoE-волна + одиночный бурст
  frostmourne: ['control', 'aoe'],     // ледяная императрица: заморозка + AoE-казнь
  stormherald: ['control', 'dps'],     // вестник бури: станы + молниевый урон
  malachar: ['tank', 'support'],       // грав-король: танк + щиты/лечение команде
  infernal: ['dps', 'tank'],           // бог войны: топор-дпс + живучесть
  chronarch: ['aoe', 'control'],       // хронарх: метеор-AoE + пробитие/проклятия
  aeon: ['healer', 'aoe'],             // легендарный оракул времени: командное лечение + астральный AoE
  warlord: ['tank', 'dps'],            // рунический варлорд: танк + рубака
  reaper: ['assassin', 'dps'],         // жнец: ассасин по слабейшему + бурст
  sovereign: ['support', 'control'],   // кровавая госпожа: лечение-жертва + вихрь дебаффов
  soulbinder: ['healer', 'support'],   // first hybrid: healer + support (resurrection)
  crusher: ['tank', 'aoe'],            // hybrid: tank + AoE (reflect + stunning AoE)
  dawnguard: ['tank', 'healer'],       // hybrid: holy protector — tank + healer
  ember: ['dps', 'tank'],              // hybrid: sword-and-shield duelist — fighter + tank
  naga: ['control', 'aoe'],            // tidecaller naga: control (slows) + water AoE
  tempest: ['assassin', 'control'],    // storm reaper: lightning assassin + control (stuns)
  blade: ['assassin', 'dps'],          // dancing blade: elf assassin + damage
  glacia: ['control', 'tank'],         // frostspear sentinel: control (freeze) + tank
  lich: ['aoe', 'control'],            // lich sovereign: necro-AoE + control (curses)
  magma: ['dps', 'tank'],              // magma warbringer: scythe fighter + tank (fire/burns)
  plague: ['control', 'aoe'],          // plague doctor: control (poison/slows) + AoE plague
  // --- Epic heroes ---
  pharaoh: ['tank', 'control'],        // sandstorm pharaoh: desert tank + curse/slow control
  thornweaver: ['healer', 'support'],  // thornweaver druid: nature healer + shield support
  arachnid: ['assassin', 'control'],   // voidweaver: poison assassin + web control
  frostclaw: ['tank', 'dps'],          // frostclaw berserker: ice bear tank + melee dps
  inferno: ['tank', 'dps'],            // inferno ravager: demon tank + fire dps
  timewarden: ['control', 'support'],  // timewarden sage: time control + debuff support
  shadowpaw: ['assassin', 'dps'],      // shadowpaw predator: jungle assassin + burst dps
  ironwolf: ['tank', 'support'],       // ironwolf guardian: moon tank + team shield support
  lunara: ['support', 'control'],       // lunara enchantress: moon caster + control (slows/stuns)
  stoneshell: ['tank', 'support'],      // stoneshell warden: turtle tank + team fortify support
  duskblade: ['assassin', 'dps'],       // duskblade reaper: crescent scythe assassin + bleed dps
  lionheart: ['tank', 'healer'],        // lionheart crusader: paladin tank + team healer
  voidreaper: ['assassin', 'dps'],      // voidreaper knight: dark scythe assassin + execute dps
  starweaver: ['healer', 'support'],    // starweaver oracle: elf mage healer + barrier support
  grimhorn: ['dps', 'tank'],            // grimhorn titan: lion beast melee dps + tank
  celestial: ['support', 'aoe'],        // celestial arbiter: holy caster — team support + radiant AoE
  silverwind: 'assassin',
  reeftide: 'tank',
  cinderhorn: 'dps',
  dawnacolyte: 'healer',
  brassram: 'tank',
  duskthorn: 'control',
  frostleopard: 'dps',
  stonehoof: 'dps',
  dustcobra: 'support',
  briarback: 'tank',
  stormstone: 'tank',
  dragonlord: ['tank', 'dps'],
  tempestgod: ['aoe', 'control'],
  chaos: ['control', 'dps'],
  phoenix: ['dps', 'healer'],
  gaia: ['healer', 'support'],
};
export const CLASS_META = {
  dps:      { name: 'Fighter',  col: '#ff7a7a' },
  aoe:      { name: 'AoE',      col: '#ffb14a' },
  control:  { name: 'Control',  col: '#7ab8ff' },
  healer:   { name: 'Healer',   col: '#6fe08a' },
  tank:     { name: 'Tank',     col: '#ffd24a' },
  support:  { name: 'Support',  col: '#c77bff' },
  assassin: { name: 'Assassin', col: '#b060ff' },
};

export const BACKGROUNDS = {
  desert: 'assets/bg/desert.webp',
  forest: 'assets/bg/forest.webp',
  // вертикальные карты (телефон в книжной ориентации): поле уходит вглубь,
  // команды стоят в три ряда — см. SCENES.port в engine.js
  desert_v: 'assets/bg/desert_portrait.webp',
  forest_v: 'assets/bg/forest_portrait.webp',
};

// VFX sprites (Viktor Hahn, CC-BY 4.0 — see CREDITS.txt). 5x5 = 25 frames.
export const VFX = {
  fireball: { src: 'assets/vfx/fireball.webp', cols: 5, rows: 5, frames: 25 },
  ice:      { src: 'assets/vfx/ice.webp',      cols: 5, rows: 5, frames: 25 },
  heal:     { src: 'assets/vfx/heal_tree.webp', cols: 5, rows: 1, frames: 5, fps: 9 },
  shield:   { src: 'assets/vfx/shield_bubble.webp', cols: 1, rows: 1, frames: 1 },
  // craftpix animated effect sheets (packed from frame sequences into grids)
  fx_fire:      { src: 'assets/vfx/fx_fire.webp',      cols: 4, rows: 3, frames: 10 },
  fx_burst:     { src: 'assets/vfx/fx_burst.webp',     cols: 4, rows: 3, frames: 10 },
  fx_spark:     { src: 'assets/vfx/fx_spark.webp',     cols: 4, rows: 3, frames: 10 },
  fx_water:     { src: 'assets/vfx/fx_water.webp',     cols: 4, rows: 3, frames: 10 },
  fx_poison:    { src: 'assets/vfx/fx_poison.webp',    cols: 4, rows: 3, frames: 10 },
  fx_nature:    { src: 'assets/vfx/fx_nature.webp',    cols: 4, rows: 3, frames: 10 },
  fx_quake:     { src: 'assets/vfx/fx_quake.webp',     cols: 4, rows: 3, frames: 10 },
  fx_dust:      { src: 'assets/vfx/fx_dust.webp',      cols: 4, rows: 3, frames: 10 },
  fx_wind:      { src: 'assets/vfx/fx_wind.webp',      cols: 4, rows: 3, frames: 12 },
  fx_flame:     { src: 'assets/vfx/fx_flame.webp',     cols: 4, rows: 3, frames: 12 },
  fx_buffaura:  { src: 'assets/vfx/fx_buffaura.webp',  cols: 4, rows: 4, frames: 16 },
  fx_debuffaura:{ src: 'assets/vfx/fx_debuffaura.webp',cols: 4, rows: 4, frames: 16 },
  fx_revive:    { src: 'assets/vfx/fx_revive.webp',    cols: 4, rows: 4, frames: 16 },
  fx_heal:      { src: 'assets/vfx/fx_heal.webp',      cols: 4, rows: 3, frames: 12 },
  fx_mana:      { src: 'assets/vfx/fx_mana.webp',      cols: 4, rows: 3, frames: 12 },
  fx_strength:  { src: 'assets/vfx/fx_strength.webp',  cols: 4, rows: 3, frames: 12 },
  fx_slash:     { src: 'assets/vfx/fx_slash.webp',     cols: 4, rows: 3, frames: 11 },
  fx_slashx:    { src: 'assets/vfx/fx_slashx.webp',    cols: 4, rows: 3, frames: 12 },
  fx_nuke:      { src: 'assets/vfx/fx_nuke.webp',      cols: 4, rows: 3, frames: 10 },
};
