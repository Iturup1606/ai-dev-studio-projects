/**
 * Age of Blood — VFX engine (ES-module adaptation of aob-vfx-pack v2).
 * Lightweight imperative 2D-effect player for the battle scene. No deps.
 *
 * Strictly additive: playVfx() appends a self-removing <img> to an overlay layer
 * inside the battle arena; a bad key or missing overlay silently no-ops, so a VFX
 * error can never break the fight.
 *
 *   initVfx(arenaEl);                        // once per battle mount
 *   playVfx('slash', targetEl);              // effect on a unit element
 *   playVfx('fire_wave', { x: 72, y: 48 });  // effect at a point (% of overlay)
 *   playVfx('mark', el, { tint: 120, size: 180, flip: true, offsetY: -30 });
 *   playVfxOnEach('ice_nova', enemyEls, { size: 300 }, 110);
 */

const VFX_PATH = '/images/vfx/effects/';

/** Registry: file, size(px), duration(ms), css class, layer. */
export const VFX = {
  // ── base (starter heroes + shared events) ──
  slash: { file: 'fx_slash.webp', size: 200, dur: 450, cls: 'vfx-slash', layer: 'front' },
  arrow: { file: 'fx_arrow.webp', size: 160, dur: 350, cls: 'vfx-projectile', layer: 'front' },
  mark: { file: 'fx_mark.webp', size: 150, dur: 1400, cls: 'vfx-mark', layer: 'front' },
  shield: { file: 'fx_shield.webp', size: 210, dur: 1800, cls: 'vfx-shield', layer: 'front' },
  wind: { file: 'fx_wind.webp', size: 180, dur: 1200, cls: 'vfx-rising', layer: 'back' },
  heal: { file: 'fx_heal.webp', size: 190, dur: 1100, cls: 'vfx-heal', layer: 'front' },
  candlelight: { file: 'fx_candlelight.webp', size: 170, dur: 2200, cls: 'vfx-aura', layer: 'back' },
  fire_rain: { file: 'fx_fire_rain.webp', size: 240, dur: 900, cls: 'vfx-fall', layer: 'front' },
  holy_circle: { file: 'fx_holy_circle.webp', size: 260, dur: 1600, cls: 'vfx-circle', layer: 'ground' },
  hit: { file: 'fx_hit.webp', size: 170, dur: 350, cls: 'vfx-hit', layer: 'front' },
  crit: { file: 'fx_crit.webp', size: 230, dur: 500, cls: 'vfx-crit', layer: 'front' },
  blood: { file: 'fx_blood.webp', size: 190, dur: 700, cls: 'vfx-blood', layer: 'front' },
  fire_breath: { file: 'fx_fire_breath.webp', size: 230, dur: 800, cls: 'vfx-cone', layer: 'front' },
  burrow: { file: 'fx_burrow.webp', size: 260, dur: 700, cls: 'vfx-burst', layer: 'ground' },
  telegraph: { file: 'fx_telegraph.webp', size: 240, dur: 1200, cls: 'vfx-telegraph', layer: 'ground' },
  death: { file: 'fx_death.webp', size: 200, dur: 1300, cls: 'vfx-death', layer: 'front' },
  levelup: { file: 'fx_levelup.webp', size: 240, dur: 1600, cls: 'vfx-rising', layer: 'front' },
  // ── legendary: blades & arrows ──
  sword_arc: { file: 'fx_sword_arc.webp', size: 230, dur: 450, cls: 'vfx-slash', layer: 'front' },
  shadow_blades: { file: 'fx_shadow_blades.webp', size: 210, dur: 400, cls: 'vfx-slash', layer: 'front' },
  piercing_arrow: { file: 'fx_piercing_arrow.webp', size: 200, dur: 400, cls: 'vfx-projectile', layer: 'front' },
  // ── legendary: elemental magic ──
  fire_wave: { file: 'fx_fire_wave.webp', size: 250, dur: 800, cls: 'vfx-nova', layer: 'front' },
  magma_eruption: { file: 'fx_magma_eruption.webp', size: 240, dur: 800, cls: 'vfx-burst', layer: 'front' },
  ember_roar: { file: 'fx_ember_roar.webp', size: 240, dur: 1000, cls: 'vfx-rising', layer: 'back' },
  moon_beam: { file: 'fx_moon_beam.webp', size: 240, dur: 900, cls: 'vfx-beam', layer: 'front' },
  moon_shield: { file: 'fx_moon_shield.webp', size: 210, dur: 1800, cls: 'vfx-shield', layer: 'front' },
  moon_glow: { file: 'fx_moon_glow.webp', size: 180, dur: 2000, cls: 'vfx-aura', layer: 'back' },
  blood_rune: { file: 'fx_blood_rune.webp', size: 170, dur: 1500, cls: 'vfx-mark', layer: 'front' },
  drain_beam: { file: 'fx_drain_beam.webp', size: 200, dur: 900, cls: 'vfx-beam', layer: 'front' },
  dragon_shield: { file: 'fx_dragon_shield.webp', size: 220, dur: 1800, cls: 'vfx-shield', layer: 'front' },
  reflect_ring: { file: 'fx_reflect_ring.webp', size: 220, dur: 1200, cls: 'vfx-circle', layer: 'front' },
  taunt: { file: 'fx_taunt.webp', size: 130, dur: 1300, cls: 'vfx-status', layer: 'front' },
  bone_spears: { file: 'fx_bone_spears.webp', size: 260, dur: 700, cls: 'vfx-burst', layer: 'ground' },
  necro_mist: { file: 'fx_necro_mist.webp', size: 240, dur: 1600, cls: 'vfx-aura', layer: 'back' },
  skull_rise: { file: 'fx_skull_rise.webp', size: 260, dur: 1300, cls: 'vfx-rising', layer: 'front' },
  holy_blade: { file: 'fx_holy_blade.webp', size: 240, dur: 800, cls: 'vfx-descend', layer: 'front' },
  seraph_wings: { file: 'fx_seraph_wings.webp', size: 260, dur: 1600, cls: 'vfx-wings', layer: 'back' },
  speed_dash: { file: 'fx_speed_dash.webp', size: 220, dur: 500, cls: 'vfx-dash', layer: 'front' },
  quake: { file: 'fx_quake.webp', size: 240, dur: 800, cls: 'vfx-nova', layer: 'ground' },
  core_shield: { file: 'fx_core_shield.webp', size: 230, dur: 1800, cls: 'vfx-shield', layer: 'front' },
  ice_nova: { file: 'fx_ice_nova.webp', size: 240, dur: 850, cls: 'vfx-nova', layer: 'front' },
  ice_prison: { file: 'fx_ice_prison.webp', size: 220, dur: 2000, cls: 'vfx-web', layer: 'front' },
  snow_domain: { file: 'fx_snow_domain.webp', size: 250, dur: 2200, cls: 'vfx-snow', layer: 'back' },
  time_rift: { file: 'fx_time_rift.webp', size: 240, dur: 1300, cls: 'vfx-circle', layer: 'front' },
  mirror_shards: { file: 'fx_mirror_shards.webp', size: 220, dur: 1100, cls: 'vfx-hit', layer: 'front' },
  eye_focus: { file: 'fx_eye_focus.webp', size: 130, dur: 1300, cls: 'vfx-status', layer: 'front' },
  web: { file: 'fx_web.webp', size: 220, dur: 1800, cls: 'vfx-web', layer: 'front' },
  venom: { file: 'fx_venom.webp', size: 210, dur: 800, cls: 'vfx-blood', layer: 'front' },
  silence: { file: 'fx_silence.webp', size: 140, dur: 1500, cls: 'vfx-status', layer: 'front' },
  war_banner: { file: 'fx_war_banner.webp', size: 250, dur: 1400, cls: 'vfx-slam', layer: 'back' },
  rage_aura: { file: 'fx_rage_aura.webp', size: 220, dur: 1600, cls: 'vfx-aura', layer: 'back' },
  def_down: { file: 'fx_def_down.webp', size: 140, dur: 1300, cls: 'vfx-status', layer: 'front' },
  chains: { file: 'fx_chains.webp', size: 180, dur: 1500, cls: 'vfx-status', layer: 'front' },
  // ── v3: эпики/мифики + классовые обычные атаки ──
  fireball: { file: 'fx_fireball.webp', size: 170, dur: 400, cls: 'vfx-projectile', layer: 'front' },
  magic_bolt: { file: 'fx_magic_bolt.webp', size: 160, dur: 400, cls: 'vfx-projectile', layer: 'front' },
  heavy_strike: { file: 'fx_heavy_strike.webp', size: 220, dur: 500, cls: 'vfx-descend', layer: 'front' },
  lance: { file: 'fx_lance.webp', size: 200, dur: 350, cls: 'vfx-projectile', layer: 'front' },
  hook: { file: 'fx_hook.webp', size: 190, dur: 450, cls: 'vfx-projectile', layer: 'front' },
  lightning: { file: 'fx_lightning.webp', size: 240, dur: 450, cls: 'vfx-zap', layer: 'front' },
  blood_storm: { file: 'fx_blood_storm.webp', size: 260, dur: 1100, cls: 'vfx-nova', layer: 'front' },
  blade_orbit: { file: 'fx_blade_orbit.webp', size: 220, dur: 900, cls: 'vfx-circle', layer: 'front' },
  abyss_wave: { file: 'fx_abyss_wave.webp', size: 260, dur: 900, cls: 'vfx-nova', layer: 'front' },
  abyss_shield: { file: 'fx_abyss_shield.webp', size: 230, dur: 1800, cls: 'vfx-shield', layer: 'front' },
  void_rift: { file: 'fx_void_rift.webp', size: 240, dur: 1100, cls: 'vfx-circle', layer: 'front' },
  fire_chains: { file: 'fx_fire_chains.webp', size: 220, dur: 1500, cls: 'vfx-web', layer: 'front' },
  totem: { file: 'fx_totem.webp', size: 200, dur: 1600, cls: 'vfx-slam', layer: 'back' },
  smoke_screen: { file: 'fx_smoke_screen.webp', size: 240, dur: 1400, cls: 'vfx-aura', layer: 'front' },
  // ── v4: типовые эффекты low-rarity навыков (пак aob-vfx-pack v4) ──
  strike_phys: { file: 'fx_strike_phys.webp', size: 210, dur: 450, cls: 'vfx-slash', layer: 'front' },
  strike_fire: { file: 'fx_strike_fire.webp', size: 210, dur: 450, cls: 'vfx-slash', layer: 'front' },
  strike_ice: { file: 'fx_strike_ice.webp', size: 210, dur: 450, cls: 'vfx-slash', layer: 'front' },
  strike_lightning: { file: 'fx_strike_lightning.webp', size: 230, dur: 450, cls: 'vfx-zap', layer: 'front' },
  strike_shadow: { file: 'fx_strike_shadow.webp', size: 210, dur: 400, cls: 'vfx-slash', layer: 'front' },
  aoe_fire: { file: 'fx_aoe_fire.webp', size: 250, dur: 800, cls: 'vfx-nova', layer: 'front' },
  aoe_ice: { file: 'fx_aoe_ice.webp', size: 250, dur: 850, cls: 'vfx-nova', layer: 'front' },
  burn: { file: 'fx_burn.webp', size: 165, dur: 1100, cls: 'vfx-rising', layer: 'front' },
  poison: { file: 'fx_poison.webp', size: 165, dur: 1300, cls: 'vfx-aura', layer: 'front' },
  bleed: { file: 'fx_bleed.webp', size: 155, dur: 800, cls: 'vfx-blood', layer: 'front' },
  slow: { file: 'fx_slow.webp', size: 165, dur: 1500, cls: 'vfx-web', layer: 'front' },
  atk_aura: { file: 'fx_atk_aura.webp', size: 195, dur: 1300, cls: 'vfx-rising', layer: 'back' },
  crit_focus: { file: 'fx_crit_focus.webp', size: 140, dur: 1300, cls: 'vfx-status', layer: 'front' },
  evasion: { file: 'fx_evasion.webp', size: 165, dur: 1500, cls: 'vfx-aura', layer: 'front' },
  curse_def: { file: 'fx_curse_def.webp', size: 150, dur: 1400, cls: 'vfx-mark', layer: 'front' },
  // ── v4: наземные decal-следы (спрайты 1024×512, лежат у ног) ──
  decal_scorch: { file: 'decal_scorch.webp', size: 120, dur: 1500, cls: 'vfx-decal-img', layer: 'ground', blend: 'multiply', anchorY: 0.92 },
  decal_crater: { file: 'decal_crater.webp', size: 120, dur: 1500, cls: 'vfx-decal-img', layer: 'ground', blend: 'multiply', anchorY: 0.92 },
  decal_ice: { file: 'decal_ice.webp', size: 120, dur: 1500, cls: 'vfx-decal-img', layer: 'ground', anchorY: 0.92 },
  decal_blood: { file: 'decal_blood.webp', size: 120, dur: 1500, cls: 'vfx-decal-img', layer: 'ground', blend: 'multiply', anchorY: 0.92 },
  decal_frost_ring: { file: 'decal_frost_ring.webp', size: 110, dur: 1500, cls: 'vfx-decal-img', layer: 'ground', anchorY: 0.92 },
  // ── v4: реализм удара ──
  impact_dust: { file: 'fx_impact_dust.webp', size: 135, dur: 450, cls: 'vfx-hit', layer: 'front' },
  blood_spray: { file: 'fx_blood_spray.webp', size: 140, dur: 600, cls: 'vfx-blood', layer: 'front' },
  lunge_dust: { file: 'fx_lunge_dust.webp', size: 115, dur: 500, cls: 'vfx-dash', layer: 'ground', anchorY: 0.9 },
  death_soul: { file: 'fx_death_soul.webp', size: 220, dur: 1400, cls: 'vfx-death', layer: 'front' },
  spark_small: { file: 'fx_spark_small.webp', size: 70, dur: 300, cls: 'vfx-hit', layer: 'front' },
  block: { file: 'fx_block.webp', size: 130, dur: 400, cls: 'vfx-hit', layer: 'front' },
  dodge_blur: { file: 'fx_dodge_blur.webp', size: 135, dur: 450, cls: 'vfx-dash', layer: 'front' },
  // ── v4: хилки/бафы-применение ──
  heal_burst: { file: 'fx_heal_burst.webp', size: 190, dur: 1000, cls: 'vfx-heal', layer: 'front' },
  regen_aura: { file: 'fx_regen_aura.webp', size: 180, dur: 2000, cls: 'vfx-aura', layer: 'back' },
  cleanse: { file: 'fx_cleanse.webp', size: 170, dur: 900, cls: 'vfx-hit', layer: 'front' },
  revive: { file: 'fx_revive.webp', size: 240, dur: 1700, cls: 'vfx-rising', layer: 'front' },
  buff_up: { file: 'fx_buff_up.webp', size: 160, dur: 1000, cls: 'vfx-rising', layer: 'front' },
  debuff_down: { file: 'fx_debuff_down.webp', size: 160, dur: 1000, cls: 'vfx-fall', layer: 'front' },
};

/**
 * Слои эффектов. Значения СОЗНАТЕЛЬНО ниже 34 — на этой отметке начинается
 * информационный слой боя (полосы HP 34, статусы 35, цифры урона 36).
 *
 * Раньше было 10/20/30, а вспышка — 40, и оверлей висел СОСЕДОМ арены: любой
 * эффект оказывался выше всего её содержимого, включая здоровье и числа. Хуже
 * всего это било по криту и ульте — именно там вспышка на пол-секунды закрывала
 * самую крупную цифру, ради которой игрок и смотрит бой.
 */
const VFX_Z = { ground: 6, back: 12, front: 16 };

// The overlay lives inside the current battle arena. On a fresh battle mount the
// arena element changes, so we track the latest overlay module-side.
let activeOverlay = null;

// Глобальные множители длительности и размера — чтобы на медленном 1× эффекты
// жили дольше (успевали читаться) и были крупнее/заметнее. Ставит BattleScene.
let DUR_SCALE = 1;
let SIZE_SCALE = 1;
export function configureVfx({ durScale, sizeScale } = {}) {
  if (typeof durScale === 'number' && durScale > 0) DUR_SCALE = durScale;
  if (typeof sizeScale === 'number' && sizeScale > 0) SIZE_SCALE = sizeScale;
}

/** Create (once per container) the effect overlay layer inside the battle arena. */
export function initVfx(arenaEl) {
  if (!arenaEl) return null;
  // Reuse an overlay already attached to THIS arena; otherwise make a fresh one.
  let overlay = arenaEl.querySelector(':scope > #vfx-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'vfx-overlay';
    arenaEl.appendChild(overlay);
  }
  activeOverlay = overlay;
  return overlay;
}

/** Tear down the overlay (optional; React usually removes the arena for us). */
export function disposeVfx() {
  if (activeOverlay && activeOverlay.parentNode) activeOverlay.remove();
  activeOverlay = null;
}

/**
 * Play one effect.
 * @param {string} name key from VFX
 * @param {HTMLElement|{x:number,y:number}} target unit element, or point in % of overlay
 * @param {{size?:number,duration?:number,flip?:boolean,tint?:number,offsetY?:number,onDone?:Function}} [opts]
 */
export function playVfx(name, target, opts = {}) {
  const def = VFX[name];
  const overlay = activeOverlay;
  if (!def || !overlay || !overlay.isConnected || !target) return null;

  // Эффект = <img> (анимируется через keyframes, центрируется translate(-50%,-50%))
  // внутри якоря-обёртки нулевого размера. Позицию/слой/зеркалирование держит якорь,
  // поэтому flip (scaleX(-1)) НЕ конфликтует с transform из keyframes спрайта.
  const img = document.createElement('img');
  img.src = VFX_PATH + def.file;
  img.className = `vfx-sprite ${def.cls}`;
  img.alt = '';
  img.decoding = 'async';
  img.style.width = `${Math.round((opts.size || def.size) * SIZE_SCALE)}px`;
  // Прибиваем к началу якоря — центрирование делает translate(-50%,-50%) из CSS.
  // Без явных left/top у inline-<img> появляется сдвиг по базовой линии (эффект
  // «сползал вниз»).
  img.style.left = '0';
  img.style.top = '0';
  const dur = Math.round((opts.duration || def.dur) * DUR_SCALE);
  img.style.animationDuration = `${dur}ms`;
  if (opts.tint) img.style.filter = `hue-rotate(${opts.tint}deg)`;
  if (opts.offsetY) img.style.marginTop = `${opts.offsetY}px`;
  // v4: у decal-спрайтов свой режим смешения (тёмные следы — multiply, лёд — screen).
  const blend = opts.blend || def.blend;
  if (blend) img.style.mixBlendMode = blend;

  const anchor = document.createElement('div');
  anchor.className = 'vfx-anchor';
  anchor.style.zIndex = VFX_Z[def.layer] || VFX_Z.front;
  if (opts.flip) anchor.style.transform = 'scaleX(-1)';

  if (target instanceof HTMLElement) {
    const box = overlay.getBoundingClientRect();
    const t = target.getBoundingClientRect();
    if (!t.width && !t.height) return null; // element not laid out / hidden
    // getBoundingClientRect — координаты ПОСЛЕ CSS-масштаба (игра растягивает свой
    // фикс-дизайн под окно). А left/top на дочернем узле задаются в ЛОКАЛЬНЫХ
    // (до-масштабных) единицах — поэтому вьюпорт-дельту делим на масштаб оверлея,
    // иначе эффект «улетает» пропорционально масштабу.
    const scale = (overlay.offsetWidth && box.width / overlay.offsetWidth) || 1;
    // Целимся чуть НИЖЕ центра спрайта — на корпус существа, а не над головой.
    // anchorY 0.9+ (decal/пыль рывка) — у ног цели.
    const anchorY = opts.anchorY || def.anchorY || 0.62;
    anchor.style.left = `${(t.left - box.left + t.width / 2) / scale}px`;
    anchor.style.top = `${(t.top - box.top + t.height * anchorY) / scale}px`;
  } else if (target && typeof target.x === 'number') {
    anchor.style.left = `${target.x}%`;
    anchor.style.top = `${target.y}%`;
  } else {
    return null;
  }

  anchor.appendChild(img);
  overlay.appendChild(anchor);
  window.setTimeout(() => {
    anchor.remove();
    if (opts.onDone) opts.onDone();
  }, dur + 60);
  return img;
}

/** Same effect on every target with a cascade (stagger, ms). */
export function playVfxOnEach(name, targets, opts = {}, stagger = 90) {
  (targets || []).forEach((t, i) => {
    window.setTimeout(() => playVfx(name, t, opts), i * stagger);
  });
}

function overlayScale(overlay, box) {
  return (overlay.offsetWidth && box.width / overlay.offsetWidth) || 1;
}

/**
 * #2: локальный «свет» от удара — радиальное свечение у цели (цвет стихии).
 * Читается как «вспышка эффекта осветила героя и землю».
 */
export function playVfxGlow(target, opts = {}) {
  const overlay = activeOverlay;
  if (!overlay || !overlay.isConnected || !(target instanceof HTMLElement)) return null;
  const box = overlay.getBoundingClientRect();
  const scale = overlayScale(overlay, box);
  const t = target.getBoundingClientRect();
  if (!t.width) return null;
  const cx = (t.left - box.left + t.width / 2) / scale;
  const cy = (t.top - box.top + t.height * 0.55) / scale;
  const size = Math.round((opts.size || 180) * SIZE_SCALE);
  const el = document.createElement('div');
  el.className = 'vfx-glow';
  el.style.left = `${cx}px`;
  el.style.top = `${cy}px`;
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.style.zIndex = VFX_Z.back;
  if (opts.color) el.style.background = `radial-gradient(circle at center, ${opts.color}, transparent 68%)`;
  const dur = Math.round((opts.duration || 420) * DUR_SCALE);
  el.style.animationDuration = `${dur}ms`;
  overlay.appendChild(el);
  window.setTimeout(() => { if (el.parentNode) el.remove(); }, dur + 60);
  return el;
}

/** P5: короткая вспышка всей арены (крит/ульта) — динамический «свет». */
export function playVfxFlash(opts = {}) {
  const overlay = activeOverlay;
  if (!overlay || !overlay.isConnected) return null;
  const el = document.createElement('div');
  el.className = 'vfx-flash';
  if (opts.color) el.style.background = `radial-gradient(ellipse at center, ${opts.color}, transparent 70%)`;
  el.style.zIndex = 18;   // ниже HP (34) и цифр урона (36)
  const dur = Math.round((opts.duration || 260) * DUR_SCALE);
  el.style.animationDuration = `${dur}ms`;
  overlay.appendChild(el);
  window.setTimeout(() => { if (el.parentNode) el.remove(); }, dur + 60);
  return el;
}

/**
 * P1: снаряд ЛЕТИТ от атакующего к цели (а не «появляется» у цели).
 * Спавнится в точке fromEl, анимированно едет к toEl, разворачиваясь по ходу.
 */
export function playVfxTravel(name, fromEl, toEl, opts = {}) {
  const def = VFX[name];
  const overlay = activeOverlay;
  if (!def || !overlay || !overlay.isConnected) return null;
  if (!(fromEl instanceof HTMLElement) || !(toEl instanceof HTMLElement)) return null;
  const box = overlay.getBoundingClientRect();
  const scale = overlayScale(overlay, box);
  const fr = fromEl.getBoundingClientRect();
  const tr = toEl.getBoundingClientRect();
  if (!fr.width || !tr.width) return null;
  const fx = (fr.left - box.left + fr.width / 2) / scale;
  const fy = (fr.top - box.top + fr.height * 0.5) / scale;
  const tx = (tr.left - box.left + tr.width / 2) / scale;
  const ty = (tr.top - box.top + tr.height * 0.6) / scale;
  const goingLeft = tx < fx;

  const img = document.createElement('img');
  img.src = VFX_PATH + def.file;
  img.className = 'vfx-sprite vfx-proj-travel';
  img.alt = '';
  img.decoding = 'async';
  img.style.width = `${Math.round((opts.size || def.size) * SIZE_SCALE)}px`;
  img.style.left = '0';
  img.style.top = '0';
  // Без keyframe: держим центрирование + разворот носом по направлению полёта.
  img.style.transform = `translate(-50%,-50%) scaleX(${goingLeft ? -1 : 1})`;
  if (opts.tint) img.style.filter = `hue-rotate(${opts.tint}deg)`;

  const anchor = document.createElement('div');
  anchor.className = 'vfx-anchor';
  anchor.style.left = '0';
  anchor.style.top = '0';
  anchor.style.zIndex = VFX_Z[def.layer] || VFX_Z.front;
  anchor.appendChild(img);
  overlay.appendChild(anchor);

  const dur = Math.max(240, Math.round((opts.duration || def.dur) * DUR_SCALE) * 1.6);
  const cleanup = () => { if (anchor.parentNode) anchor.remove(); };
  try {
    const anim = anchor.animate([
      { transform: `translate(${fx}px, ${fy}px)`, opacity: 0 },
      { transform: `translate(${fx + (tx - fx) * 0.18}px, ${fy + (ty - fy) * 0.18}px)`, opacity: 1, offset: 0.18 },
      { transform: `translate(${tx}px, ${ty}px)`, opacity: 1 },
    ], { duration: dur, easing: 'cubic-bezier(.35,.1,.7,1)', fill: 'forwards' });
    anim.onfinish = cleanup;
  } catch { /* Web Animations нет — просто поставим в точку цели */
    anchor.style.transform = `translate(${tx}px, ${ty}px)`;
  }
  window.setTimeout(cleanup, dur + 200);
  return img;
}

/**
 * P3: наземный след после удара — мир «запоминает» бой. С пака v4 это СПРАЙТЫ
 * (decal_*.webp 1024×512), лежат у ног цели ~1.5с и тают.
 */
const DECAL_SPRITE = {
  scorch: 'decal_scorch',
  crater: 'decal_crater',
  ice: 'decal_ice',
  blood: 'decal_blood',
  frost_ring: 'decal_frost_ring',
};
export function playVfxDecal(target, opts = {}) {
  const name = DECAL_SPRITE[opts.kind || 'scorch'] || 'decal_scorch';
  return playVfx(name, target, { size: opts.size, duration: opts.duration });
}
