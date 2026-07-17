/**
 * Battle VFX mapping — entry.skillName → visual effect sequence (aob-vfx-pack v2).
 * Faithful to SPEC-LEGENDARY.md §33–47 (15 legendaries × 4 skills) + basic attacks.
 *
 * Each handler receives a ctx built by BattleScene:
 *   ctx.fx(name, elOrPoint, opts)   — one effect (playVfx)
 *   ctx.each(name, els, opts, ms)   — one effect per unit (playVfxOnEach, cascade)
 *   ctx.delay(ms, fn)               — deferred step (self-cleaning)
 *   ctx.self, ctx.target            — caster / primary-target DOM elements
 *   ctx.enemies, ctx.allies         — living units on target / caster side (arrays)
 *   ctx.areaEnemy, ctx.areaAlly     — {x,y} % centers of target / caster side
 *   ctx.flip                        — true when caster is on the right side
 *
 * A missing skill just falls through to the basic-attack visual; a thrown handler
 * is caught in BattleScene so VFX can never break the fight.
 */

// ── Basic attacks (no skillName, or "Доп. удар") ──
export function basicAttackFx(ctx, { crit = false, melee = true } = {}) {
  if (melee) ctx.fx('slash', ctx.target, { flip: ctx.flip });
  if (crit) {
    ctx.fx('crit', ctx.target);
    ctx.delay(110, () => ctx.fx('blood', ctx.target));
  } else {
    ctx.fx('hit', ctx.target);
  }
}

export const SKILL_FX = {
  // ═══ 33. Infernal War God 🔥 (Attacker) ═══
  'Hellsplitter': (c) => {
    c.fx('fire_wave', c.areaEnemy, { size: 380 });
    c.delay(150, () => c.each('hit', c.enemies, {}, 90));
    c.delay(150, () => c.each('candlelight', c.enemies, { tint: 0, size: 120 }, 90));
  },
  'Molten Awakening': (c) => {
    c.fx('magma_eruption', c.self);
    c.delay(200, () => c.fx('rage_aura', c.self));
  },
  'Hell Cleaver': (c) => {
    c.fx('sword_arc', c.target, { flip: c.flip });
    c.delay(150, () => c.fx('fire_wave', c.target, { size: 200 }));
  },
  'Cataclysm Roar': (c) => {
    c.fx('ember_roar', c.self);
    c.delay(200, () => c.each('rage_aura', c.allies, { size: 160 }, 90));
    c.fx('taunt', c.self, { tint: 25, offsetY: -30 });
  },

  // ═══ 34. Moon Crown Valkyrie 🌙 (Support) ═══
  'Lunar Judgment': (c) => {
    c.fx('moon_beam', c.target);
    c.delay(200, () => c.each('heal', c.allies, {}, 90));
  },
  'Lunar Ward': (c) => { c.each('moon_shield', c.allies, {}, 90); },
  'Moonblade Arc': (c) => {
    c.fx('moon_beam', c.target);
    c.delay(300, () => c.fx('crit', c.target));
  },
  'Celestial Chorus': (c) => { c.each('moon_glow', c.allies, {}, 90); },

  // ═══ 35. Crimson Throne Queen 🔴 (Mage) ═══
  'Royal Bloodbind': (c) => { c.each('blood_rune', c.enemies, {}, 100); },
  'Blood Mark Brand': (c) => {
    c.fx('hit', c.target);
    c.delay(150, () => c.fx('blood_rune', c.target));
  },
  'Throne Siphon': (c) => {
    c.fx('drain_beam', c.target);
    c.delay(500, () => c.fx('heal', c.self));
  },
  'Royal Decree': (c) => {
    c.fx('blood_rune', c.target, { size: 220 });
    c.delay(250, () => c.fx('crit', c.target));
  },

  // ═══ 36. Dragonblood Warden 🐉 (Tank) ═══
  'Dragon Wing Guard': (c) => {
    c.each('dragon_shield', c.allies, {}, 90);
    c.delay(300, () => c.fx('reflect_ring', c.self));
  },
  'Scale Plate': (c) => { c.fx('dragon_shield', c.self, { size: 260 }); },
  'Wingfire Reflect': (c) => {
    c.fx('reflect_ring', c.self);
    c.delay(300, () => c.fx('fire_breath', c.target, { size: 180, flip: !c.flip }));
  },
  "Keeper's Roar": (c) => {
    c.fx('taunt', c.self, { offsetY: -30 });
    c.delay(200, () => c.each('shield', c.allies, { tint: 120 }, 90));
  },

  // ═══ 37. Grave King Malachar 💀 (Mage) ═══
  'Legion of the Crypt': (c) => {
    c.fx('skull_rise', c.areaEnemy);
    c.delay(400, () => c.each('bone_spears', c.enemies, {}, 120));
    c.delay(700, () => c.each('rage_aura', c.allies, { tint: 260 }, 90));
  },
  'Bone Levy': (c) => { c.each('bone_spears', c.enemies, {}, 120); },
  'Crypt Aura': (c) => {
    c.fx('necro_mist', c.areaEnemy);
    c.each('rage_aura', c.allies, { tint: 260 }, 90);
  },
  "King's Miasma": (c) => { c.fx('necro_mist', c.areaEnemy, { size: 340 }); },

  // ═══ 38. Seraph of Judgment ✨ (Attacker) ═══
  'Final Verdict': (c) => {
    c.fx('holy_blade', c.target, { size: 320 });
    c.delay(350, () => c.fx('crit', c.target));
    c.delay(350, () => c.fx('levelup', c.target, { size: 160 }));
  },
  'Holy Mark': (c) => {
    c.fx('holy_circle', c.target, { size: 180 });
    c.delay(200, () => c.fx('mark', c.target, { tint: 45 }));
  },
  'Blade of Verdict': (c) => {
    c.fx('holy_blade', c.target, { size: 220 });
    c.delay(250, () => c.fx('hit', c.target));
  },
  'Seraph Wings': (c) => { c.fx('seraph_wings', c.self); },

  // ═══ 39. Velvet Hellblade 🔥 (Assassin) ═══
  'Infernal Kiss': (c) => {
    c.fx('shadow_blades', c.target, { flip: c.flip });
    c.delay(250, () => c.fx('drain_beam', c.target, { tint: 280 }));
  },
  'Seduction Feint': (c) => {
    c.fx('shadow_blades', c.target, { size: 160, flip: c.flip });
    c.delay(200, () => c.fx('def_down', c.target, { offsetY: -30 }));
  },
  'Velvet Flurry': (c) => {
    c.fx('shadow_blades', c.target, { flip: c.flip });
    c.delay(250, () => c.fx('shadow_blades', c.target, { flip: !c.flip }));
    c.delay(500, () => c.fx('hit', c.target));
  },
  'Hellblade Rush': (c) => {
    c.fx('speed_dash', c.self, { flip: c.flip });
    c.delay(200, () => c.fx('speed_dash', c.self, { flip: !c.flip }));
  },

  // ═══ 40. Blood Titan Arvok 🔴 (Tank) ═══
  'Titan Rupture': (c) => {
    c.fx('quake', c.target);
    c.delay(250, () => c.fx('def_down', c.target, { offsetY: -30 }));
  },
  'Crushing Quake': (c) => {
    c.fx('quake', c.areaEnemy);
    c.delay(250, () => c.each('chains', c.enemies, {}, 90));
  },
  'Titan Blood': (c) => {
    c.fx('blood', c.self);
    c.delay(200, () => c.fx('rage_aura', c.self));
  },
  'Unbreakable Core': (c) => { c.fx('core_shield', c.self); },

  // ═══ 41. Lord Veyr the Crimson 🔴 (Assassin) ═══
  'Noble Drain': (c) => {
    c.fx('sword_arc', c.target, { tint: 330, flip: c.flip });
    c.delay(200, () => c.fx('drain_beam', c.target));
    c.delay(500, () => c.fx('heal', c.self));
  },
  'Crimson Duel': (c) => {
    c.fx('sword_arc', c.target, { tint: 330, flip: c.flip });
    c.delay(250, () => c.fx('drain_beam', c.target, { size: 140 }));
  },
  'Sanguine Tempo': (c) => { c.fx('speed_dash', c.self, { flip: c.flip }); },
  'Noble Poise': (c) => {
    c.fx('rage_aura', c.self, { tint: 330 });
    c.delay(200, () => c.fx('eye_focus', c.self, { offsetY: -30 }));
  },

  // ═══ 42. Frostmourne Empress ❄️ (Mage) ═══
  'Imperial Frost': (c) => { c.fx('ice_nova', c.areaEnemy, { size: 360 }); },
  'Empress Hail': (c) => {
    c.each('ice_nova', c.enemies, {}, 110);
    c.delay(300, () => c.fx('snow_domain', c.areaEnemy));
  },
  'Throne of Ice': (c) => { c.fx('ice_prison', c.target); },
  'Winter Domain': (c) => {
    c.fx('snow_domain', c.areaEnemy);
    c.delay(300, () => c.each('chains', c.enemies, { tint: 190 }, 90));
  },

  // ═══ 43. Bloodglass Chronomancer ⏳ (Mage) ═══
  'Bloodglass Reversal': (c) => {
    c.each('time_rift', c.enemies, {}, 100);
    c.delay(300, () => c.each('wind', c.allies, { tint: 45 }, 90));
  },
  'Time Fracture': (c) => {
    c.fx('time_rift', c.target);
    c.delay(300, () => c.fx('chains', c.target, { tint: 45 }));
  },
  'Glass Mirror': (c) => {
    c.fx('mirror_shards', c.target);
    c.delay(400, () => c.each('wind', c.allies, { tint: 45 }, 90));
  },
  'Chrono Gift': (c) => {
    c.fx('time_rift', c.areaAlly, { size: 200 });
    c.delay(200, () => c.each('wind', c.allies, { tint: 45 }, 90));
  },

  // ═══ 44. Ashen Dragon Hunter 🐉 (Archer) ═══
  'Dragonpiercer': (c) => {
    c.fx('piercing_arrow', c.target, { flip: c.flip });
    c.delay(350, () => c.fx('crit', c.target));
  },
  'Seeking Bolt': (c) => {
    c.fx('piercing_arrow', c.target, { size: 170, flip: c.flip });
    c.delay(300, () => c.fx('hit', c.target));
  },
  'Ash Trail': (c) => {
    c.fx('mark', c.target, { tint: 30 });
    c.delay(200, () => c.fx('eye_focus', c.self, { offsetY: -30 }));
  },
  "Hunter's Breath": (c) => {
    c.fx('eye_focus', c.self, { offsetY: -30 });
    c.delay(200, () => c.fx('wind', c.self, { tint: 30 }));
  },

  // ═══ 45. Widow Matriarch 🌑 (Assassin) ═══
  "Widow's Web": (c) => { c.each('web', c.enemies.slice(0, 2), {}, 120); },
  'Silk Snare': (c) => { c.fx('web', c.target); },
  'Brood Bite': (c) => {
    c.each('venom', c.enemies.slice(0, 2), {}, 90);
    c.delay(250, () => c.each('hit', c.enemies.slice(0, 2), {}, 90));
  },
  "Widow's Lull": (c) => { c.fx('silence', c.target, { offsetY: -30 }); },

  // ═══ 46. Ironblood Marshal 🩸 (Bruiser) ═══
  'War Banner of Blood': (c) => {
    c.fx('war_banner', c.areaAlly);
    c.delay(300, () => c.each('rage_aura', c.allies, { size: 150 }, 90));
  },
  'Iron Signal': (c) => { c.fx('war_banner', c.areaAlly, { size: 190 }); },
  'Lockstep March': (c) => { c.each('shield', c.allies, { tint: 210 }, 90); },
  "Marshal's Blade": (c) => {
    c.fx('sword_arc', c.target, { tint: 210, flip: c.flip });
    c.delay(200, () => c.fx('hit', c.target));
  },

  // ═══ 47. Ravager King Tharn 🐺 (Attacker) ═══
  "Beast King's Fury": (c) => {
    c.fx('sword_arc', c.target, { flip: c.flip });
    c.delay(150, () => c.fx('rage_aura', c.self));
  },
  'Beast Roar': (c) => {
    c.fx('taunt', c.self, { offsetY: -30 });
    c.delay(200, () => c.fx('rage_aura', c.self));
  },
  'Ravager Cleaver': (c) => {
    c.fx('sword_arc', c.target, { flip: c.flip });
    c.delay(180, () => c.fx('sword_arc', c.enemies[1] || c.target, { flip: !c.flip }));
  },
  'Throne of Rage': (c) => {
    c.fx('rage_aura', c.self, { size: 260 });
    c.delay(300, () => c.fx('speed_dash', c.self, { flip: c.flip }));
  },
};

/** Resolve the handler for a log entry's skill (exact name match). */
export function skillFxFor(skillName) {
  if (!skillName) return null;
  return SKILL_FX[skillName] || null;
}
