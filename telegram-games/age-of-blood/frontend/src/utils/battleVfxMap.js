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

// Оттенок стихии для перекраски снаряда/клинка обычной атаки.
const ELEMENT_TINT = {
  fire: 0, ice: 190, water: 190, frost: 190, lightning: 45, thunder: 45,
  poison: 120, nature: 120, earth: 120, holy: 45, light: 45,
  dark: 260, shadow: 260, void: 260, blood: 330, neutral: 0,
};

// Пер-геройское оружие обычной атаки (когда отличается от класса по умолчанию):
// топор/дубина → тяжёлый удар, корсар → абордажный крюк.
function basicHeroFx(heroId) {
  const s = String(heroId || '').toLowerCase();
  if (s.includes('corsair')) return 'hook';           // ⚓ Bloodtide Corsair
  if (/executioner|arvok|titan|maul|axe|hammer/.test(s)) return 'heavy_strike'; // 🪓 топор/дубина
  return null;
}

// Эффект обычной атаки по КЛАССУ героя:
// лучник — стрела, маг — шар/болт (по стихии), кинжалы — двойной удар,
// кавалерия — выпад копья, прочие — замах мечом.
function basicClassFx(heroClass) {
  const s = String(heroClass || '').toLowerCase();
  if (s.includes('archer') || s.includes('лучник')) return 'arrow';
  if (s.includes('assassin') || s.includes('ассас')) return 'shadow_blades';
  if (s.includes('cavalry') || s.includes('конниц')) return 'lance';
  if (s.includes('mage') || s.includes('маг')) return 'mage';
  return 'sword_arc';
}

// ── Basic attacks (no skillName, or "Доп. удар") — для ВСЕХ героев ──
// Классовый замах/снаряд + попадание. Имитация реального удара, без комбо.
export function basicAttackFx(ctx, { crit = false, heroClass = '', element = '', heroId = '' } = {}) {
  const el = String(element || '').toLowerCase();
  const override = basicHeroFx(heroId);        // топор/крюк по конкретному герою
  const kind = override || basicClassFx(heroClass);
  let fx = kind;
  let tint;
  if (kind === 'mage') {
    if (el === 'fire') fx = 'fireball';
    else { fx = 'magic_bolt'; tint = ELEMENT_TINT[el] ?? 260; }
  } else if (el && ELEMENT_TINT[el]) {
    tint = ELEMENT_TINT[el]; // клинок/стрела/копьё в цвет стихии
  }
  // Обычный удар. Дальнобойные (маг-шар/болт, стрела, копьё, крюк) ЛЕТЯТ от
  // атакующего к цели (P1); ближний бой — хореография v4: пыль рывка у атакующего →
  // замах на цели → пыль попадания. Компактные размеры.
  const PROJECTILE = new Set(['arrow', 'fireball', 'magic_bolt', 'lance', 'hook']);
  const opts = { size: 95, ...(tint ? { tint } : {}) };
  if (PROJECTILE.has(fx) && ctx.travel) {
    ctx.travel(fx, opts); // снаряд сам разворачивается по направлению полёта
  } else {
    ctx.fx('lunge_dust', ctx.self, { flip: ctx.flip });
    ctx.fx(fx, ctx.target, { ...opts, flip: ctx.flip });
    ctx.delay(180, () => ctx.fx('impact_dust', ctx.target, { size: 110 }));
  }
  // Крит — вспышка-акцент + брызги крови в сторону удара (v4).
  if (crit) ctx.delay(220, () => {
    ctx.fx('crit', ctx.target, { size: 110 });
    ctx.fx('blood_spray', ctx.target, { flip: ctx.flip });
  });
}

export const SKILL_FX = {
  // ═══ 33. Infernal War God 🔥 (Attacker) ═══
  'Hellsplitter': (c) => {
    c.each('fire_wave', c.enemies, { size: 240 }, 90); // огонь на КАЖДОМ враге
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
    c.each('necro_mist', c.enemies, { size: 200 }, 100);
    c.each('rage_aura', c.allies, { tint: 260 }, 90);
  },
  "King's Miasma": (c) => { c.each('necro_mist', c.enemies, { size: 240 }, 100); },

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
    c.each('quake', c.enemies, { size: 240 }, 90);
    c.delay(300, () => c.each('chains', c.enemies, {}, 90));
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
  'Imperial Frost': (c) => { c.each('ice_nova', c.enemies, { size: 260 }, 100); },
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

  // ═══════════ МИФИКИ (v3) ═══════════
  // ═══ 48. Chronarch of the Void ⏳ (Mythic, Mage) ═══
  'Time Collapse': (c) => {
    c.each('time_rift', c.enemies, {}, 100);
    c.delay(300, () => c.each('wind', c.allies, { tint: 45 }, 90));
  },
  'Hourglass Bind': (c) => {
    c.fx('time_rift', c.target);
    c.delay(300, () => c.fx('chains', c.target, { tint: 45 }));
  },
  'Void Distortion': (c) => {
    c.fx('void_rift', c.areaEnemy, { size: 360 });
    c.delay(250, () => c.each('hit', c.enemies, {}, 90));
  },
  'Eternal Moment': (c) => {
    c.fx('mirror_shards', c.areaAlly);
    c.delay(200, () => c.each('wind', c.allies, { tint: 45 }, 90));
    c.fx('shield', c.self);
  },

  // ═══ 49. First Blood Matriarch 🩸 (Mythic, Mage) ═══
  'Primordial Bloodstorm': (c) => {
    c.fx('blood_storm', c.areaEnemy, { size: 380 });
    c.delay(300, () => c.each('blood_rune', c.enemies, {}, 90));
    c.delay(400, () => c.each('heal', c.allies, {}, 90));
  },
  'Blade Orbit': (c) => {
    c.fx('blade_orbit', c.target);
    c.delay(450, () => c.fx('blade_orbit', c.target, { flip: true }));
    c.delay(700, () => c.fx('crit', c.target));
  },
  'Vein Sever': (c) => { c.each('blood_rune', c.enemies, {}, 90); },
  "Matriarch's Claim": (c) => {
    c.fx('rage_aura', c.self, { tint: 330 });
    c.delay(200, () => c.fx('drain_beam', c.self, { size: 140 }));
  },

  // ═══ 50. Abyssal Crown Leviathan 🌊 (Mythic, Tank) ═══
  'Crown of the Deep Void': (c) => { c.fx('abyss_shield', c.self); },
  'Rift Maw': (c) => {
    c.fx('void_rift', c.self, { size: 220 });
    c.delay(200, () => c.fx('taunt', c.self, { offsetY: -30 }));
  },
  'Leviathan Tide': (c) => {
    c.fx('abyss_wave', c.areaEnemy, { size: 400 });
    c.delay(200, () => c.each('hit', c.enemies, {}, 90));
  },
  'Depth Armor': (c) => {
    c.fx('abyss_shield', c.self, { size: 280 });
    c.delay(200, () => c.each('shield', c.allies, { tint: 190 }, 90));
  },

  // ═══════════ ЭПИКИ (v3) ═══════════
  // ═══ 21. Plague Hex Witch ☠️ ═══
  'Rotten Hex': (c) => {
    c.each('necro_mist', c.enemies, { size: 180 }, 100);
    c.delay(200, () => c.each('venom', c.enemies, { size: 150 }, 90));
  },
  'Rot Cloud': (c) => { c.each('necro_mist', c.enemies, { size: 220 }, 100); },
  'Hex Nest': (c) => { c.fx('mark', c.target, { tint: 120 }); },
  'Dark Cantrip': (c) => {
    c.fx('magic_bolt', c.target, { tint: 260, flip: c.flip });
    c.delay(350, () => c.fx('crit', c.target));
  },

  // ═══ 22. Thunder Oath Rider ⚡ (Cavalry) ═══
  'Storm Charge': (c) => {
    c.each('lightning', c.enemies, {}, 90);
    c.delay(200, () => c.each('hit', c.enemies, {}, 90));
  },
  'Thunder Charge': (c) => {
    c.fx('lightning', c.target);
    c.delay(200, () => c.fx('hit', c.target));
  },
  'Oath Gallop': (c) => { c.each('wind', c.allies, { tint: 45 }, 90); },
  'Storm Lancer': (c) => {
    c.fx('lightning', c.target);
    c.delay(150, () => c.each('lightning', c.enemies, {}, 80));
    c.delay(250, () => c.fx('fire_wave', c.target, { tint: 190, size: 200 }));
  },

  // ═══ 23. Sanguine Bulwark 🛡 (Tank) ═══
  'Blood Barrier': (c) => {
    c.each('shield', c.allies, { tint: 330 }, 90);
    c.delay(200, () => c.fx('taunt', c.self, { offsetY: -30 }));
  },
  'Blood Wall': (c) => { c.fx('shield', c.self, { tint: 330, size: 260 }); },
  'Crimson Bastion': (c) => {
    c.fx('taunt', c.self, { offsetY: -30 });
    c.delay(200, () => c.each('shield', c.allies, { tint: 330 }, 90));
  },
  'Iron Vein': (c) => {
    c.fx('reflect_ring', c.self, { tint: 330 });
    c.delay(250, () => c.fx('sword_arc', c.target, { tint: 330, flip: c.flip }));
  },

  // ═══ 24. Crimson Veil Assassin 🗡 ═══
  'Veil Execution': (c) => {
    c.fx('shadow_blades', c.target, { flip: c.flip });
    c.delay(200, () => c.fx('crit', c.target));
  },
  'Veil Strike': (c) => {
    c.fx('shadow_blades', c.target, { flip: !c.flip });
    c.delay(200, () => c.fx('crit', c.target));
  },
  'Crimson Smoke': (c) => { c.fx('smoke_screen', c.self); },
  'Bleed Kiss': (c) => {
    c.fx('shadow_blades', c.target, { flip: c.flip });
    c.delay(200, () => c.fx('blood', c.target));
  },

  // ═══ 25. Bone Crown Herald 💀 ═══
  'Crown of the Fallen': (c) => {
    c.fx('skull_rise', c.areaEnemy);
    c.delay(300, () => c.each('rage_aura', c.allies, { tint: 260, size: 150 }, 90));
  },
  'Bone Decree': (c) => { c.fx('war_banner', c.areaAlly, { tint: 260 }); },
  'War Rattle': (c) => { c.each('wind', c.allies, { tint: 260 }, 90); },
  "Herald's Curse": (c) => {
    c.fx('mark', c.target, { tint: 260 });
    c.delay(200, () => c.fx('necro_mist', c.target, { size: 160 }));
  },

  // ═══ 26. Red Grail Saint 🍷 (Support) ═══
  'Grail Offering': (c) => {
    c.each('heal', c.allies, {}, 90);
    c.delay(200, () => c.each('candlelight', c.allies, { tint: 330 }, 90));
    c.fx('hit', c.self, { size: 120 });
  },
  'Grail Blessing': (c) => {
    c.fx('heal', c.target, { size: 240 });
    c.delay(200, () => c.fx('candlelight', c.target));
  },
  "Saint's Light": (c) => {
    c.fx('holy_circle', c.areaAlly);
    c.delay(200, () => c.each('shield', c.allies, { size: 160 }, 90));
  },
  "Martyr's Blade": (c) => {
    c.fx('sword_arc', c.target, { tint: 330, flip: c.flip });
    c.delay(300, () => c.fx('heal', c.self));
  },

  // ═══ 27. Ashchain Pyromancer 🔥 ═══
  'Burning Chains': (c) => {
    c.each('fire_chains', c.enemies, {}, 110);
    c.delay(250, () => c.each('hit', c.enemies, {}, 90));
  },
  'Ash Chains': (c) => {
    c.each('fire_chains', c.enemies, {}, 110);
    c.delay(300, () => c.each('chains', c.enemies, {}, 90));
  },
  'Pyre Surge': (c) => { c.each('fire_wave', c.enemies, { size: 220 }, 90); },
  'Infernal Pact': (c) => {
    c.fx('rage_aura', c.self);
    c.delay(200, () => c.fx('def_down', c.self, { offsetY: -30 }));
  },

  // ═══ 28. Bloodtide Corsair ⚓ (Attacker) ═══
  'Crimson Tide': (c) => {
    c.fx('sword_arc', c.target, { tint: 330, flip: c.flip });
    c.delay(250, () => c.fx('heal', c.self));
  },
  'Tide Slash': (c) => {
    c.fx('sword_arc', c.target, { tint: 190, flip: c.flip });
    c.delay(180, () => c.fx('sword_arc', c.enemies[1] || c.target, { tint: 190, flip: !c.flip }));
  },
  'Boarding Hook': (c) => {
    c.fx('hook', c.target, { flip: c.flip });
    c.delay(400, () => c.fx('mark', c.target));
  },
  'Salt Spray': (c) => { c.fx('venom', c.target, { tint: 190, size: 160 }); },

  // ═══ 29. Crimson Totem Shaman 🗿 (Support) ═══
  'Totem of Hunger': (c) => {
    c.fx('totem', c.areaAlly);
    c.delay(300, () => c.each('rage_aura', c.allies, { size: 150 }, 90));
  },
  'Blood Totem': (c) => {
    c.fx('totem', c.areaAlly);
    c.delay(300, () => c.each('candlelight', c.allies, { tint: 330, size: 150 }, 90));
  },
  'Spirit Link': (c) => {
    c.fx('drain_beam', c.target, { tint: 260 });
    c.delay(300, () => c.fx('hit', c.target));
  },
  'Crimson Pulse': (c) => {
    c.fx('blood_rune', c.areaEnemy, { size: 240 });
    c.delay(200, () => c.fx('fire_wave', c.areaEnemy, { tint: 330, size: 260 }));
  },

  // ═══ 30. Velvet Blood Oracle 🔮 (Mage) ═══
  'Blood Mirror': (c) => {
    c.fx('mirror_shards', c.target);
    c.delay(200, () => c.fx('blood_rune', c.target));
  },
  'Blood Prophecy': (c) => {
    c.fx('blood_rune', c.target);
    c.delay(200, () => c.fx('eye_focus', c.self, { offsetY: -30 }));
  },
  'Velvet Hex': (c) => { c.each('drain_beam', c.enemies, { size: 160 }, 90); },
  'Oracle Sight': (c) => { c.each('eye_focus', c.allies, { offsetY: -30 }, 90); },

  // ═══ 31. Mawborn Executioner 🪓 (Attacker) ═══
  'Chain Cleaver': (c) => {
    c.fx('sword_arc', c.target, { flip: c.flip });
    c.delay(150, () => c.fx('chains', c.target));
  },
  'Chain Drag': (c) => {
    c.fx('hook', c.target, { flip: c.flip });
    c.delay(400, () => c.fx('chains', c.target));
  },
  "Executioner's Glee": (c) => {
    c.fx('heavy_strike', c.target);
    c.delay(250, () => c.fx('crit', c.target));
  },
  'Ash Brand': (c) => {
    c.fx('sword_arc', c.target, { flip: c.flip });
    c.delay(200, () => c.fx('candlelight', c.target, { size: 120 }));
  },

  // ═══ 32. Icebound Siren 🎵 (Mage) ═══
  'Frozen Lure': (c) => { c.fx('ice_nova', c.areaEnemy, { size: 320 }); },
  'Frozen Aria': (c) => {
    c.fx('snow_domain', c.areaEnemy);
    c.delay(300, () => c.fx('ice_prison', c.target));
  },
  'Siren Chill': (c) => { c.fx('snow_domain', c.areaEnemy, { size: 240 }); },
  'Shatter Note': (c) => {
    c.fx('ice_prison', c.target, { size: 180 });
    c.delay(350, () => c.fx('ice_nova', c.target, { size: 200 }));
    c.delay(450, () => c.fx('crit', c.target));
  },
};


// ── v4: фабрики для типовых эффектов low-rarity навыков (пак v4) ──
const v4 = {
  strike: (kind) => (c) => {
    c.fx(kind, c.target, { flip: c.flip });
    c.delay(150, () => c.fx('hit', c.target, { size: 90 }));
  },
  strikeEach: (kind) => (c) => {
    c.each(kind, c.enemies, { flip: c.flip }, 100);
    c.delay(260, () => c.each('hit', c.enemies, { size: 80 }, 100));
  },
  healAllies: () => (c) => c.each('heal_burst', c.allies, {}, 90),
  allies: (name, size) => (c) => c.each(name, c.allies, size ? { size } : {}, 90),
  enemies: (name, size) => (c) => c.each(name, c.enemies, size ? { size } : {}, 100),
  target: (name, size) => (c) => c.fx(name, c.target, size ? { size } : {}),
  self: (name, size) => (c) => c.fx(name, c.self, size ? { size } : {}),
  banner: () => (c) => {
    c.fx('war_banner', c.areaAlly, { size: 240 });
    c.fx('taunt', c.self, { offsetY: -30 });
  },
};

// 80 навыков common/uncommon/rare — сгенерировано из SPEC-LOWRARITY.md (пак v4).
const SKILL_FX_V4 = {
  'Village Guard': v4.healAllies(),
  'Spear Thrust': v4.strike('strike_phys'),
  'Hold the Line': v4.banner(),
  'Militia Stand': v4.banner(),
  'Marked Shot': v4.target('mark'),
  'Wind Arrow': v4.strike('strike_lightning'),
  'Hunter Focus': v4.strike('strike_lightning'),
  'Rain of Embers': v4.strikeEach('strike_lightning'),
  'Candle Blessing': v4.healAllies(),
  'Warm Light': v4.healAllies(),
  'Purifying Glow': v4.strike('strike_ice'),
  'Candle Benediction': v4.healAllies(),
  'Heavy Swing': v4.target('curse_def'),
  'Bone Crush': v4.allies('shield', 180),
  'Blood Frenzy': v4.strike('strike_fire'),
  'Graveyard Smash': v4.strike('strike_fire'),
  'Buckler Block': v4.strike('strike_phys'),
  'Recruit Stance': v4.allies('shield', 180),
  'Rusty Counter': v4.allies('atk_aura'),
  'Recruit Charge': v4.strike('strike_phys'),
  'Chapel Wall': v4.strike('strike_phys'),
  'Chapel Oath': v4.banner(),
  'Sanctified Blow': v4.strike('strike_phys'),
  'Chapel Bastion': v4.banner(),
  'Piercing Bolt': v4.strike('strike_lightning'),
  'Piercing Pin': v4.allies('shield', 180),
  'Woodland Aim': v4.allies('atk_aura'),
  'Blackwood Barrage': v4.strike('strike_lightning'),
  'Crimson Prayer': v4.healAllies(),
  'Blood Prayer': v4.healAllies(),
  "Sister's Ward": v4.healAllies(),
  'Blood Litany': v4.healAllies(),
  'Grave Mist': v4.strikeEach('strike_lightning'),
  'Mist Veil': v4.self('evasion'),
  'Grave Whisper': v4.enemies('poison'),
  'Mist Apocalypse': v4.strikeEach('strike_phys'),
  'Deep Cut': v4.target('bleed'),
  'Silent Slash': v4.strike('strike_fire'),
  'Night Veil': v4.self('evasion'),
  'Alley Execution': v4.strike('strike_fire'),
  'Hammer Break': v4.target('curse_def'),
  'Anvil Strike': v4.target('burn'),
  'Forge Brace': v4.allies('shield', 180),
  'Anvil Judgment': v4.strike('strike_fire'),
  'Icebound Guard': v4.healAllies(),
  'Frost Guard': v4.strike('strike_ice'),
  'Glacial Bind': v4.target('slow'),
  'Icebrand Strike': v4.strike('strike_ice'),
  'Ember Blessing': v4.healAllies(),
  'Ember Mending': v4.healAllies(),
  'Battle Liturgy': v4.strike('strike_fire'),
  'Consecrated Smash': v4.strike('strike_fire'),
  'Binding Rune': v4.target('silence'),
  'Rune Flare': v4.strike('strike_fire'),
  'Blood Rune': v4.strike('strike_fire'),
  'Foresight': v4.self('crit_focus'),
  'Moonfang Arrow': v4.target('mark'),
  'Wolf Track': v4.target('mark'),
  'Moonlit Volley': v4.self('crit_focus'),
  'Forest Camouflage': v4.self('evasion'),
  'Veil Thrust': v4.target('mark'),
  'Veil Riposte': v4.strike('strike_fire'),
  'Silk Mirage': v4.allies('shield', 180),
  "Duelist's Edge": v4.self('crit_focus'),
  'Dusk Charge': v4.strike('strike_phys'),
  'Dusk Lunge': v4.strike('strike_phys'),
  'Twilight Guard': v4.healAllies(),
  'Lancer Rush': v4.self('evasion'),
  'Bone Servant': v4.target('mark'),
  'Bone Chant': v4.target('curse_def'),
  'Rattle Hex': v4.allies('shield', 180),
  'Choir of the Dead': v4.strikeEach('strike_shadow'),
  'Cinder Chop': v4.target('burn'),
  'Cinder Cleaver': v4.target('burn'),
  'Scorch Trail': v4.target('burn'),
  'Raid Fury': v4.strike('strike_fire'),
  'Frost Chant': v4.strikeEach('strike_ice'),
  'Pale Storm': v4.strikeEach('strike_ice'),
  'Spirit Chill': v4.target('slow'),
  'Tundra Totem': v4.healAllies(),
};
Object.assign(SKILL_FX, SKILL_FX_V4);

/** Resolve the handler for a log entry's skill (exact name match). */
export function skillFxFor(skillName) {
  if (!skillName) return null;
  return SKILL_FX[skillName] || null;
}
