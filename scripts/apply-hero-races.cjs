/**
 * Разовая миграция (релиз 1.7.0): проставляет поле race каждому герою
 * в shared/heroes-config.json — вставкой строки после "rarity", без
 * переформатирования файла. Идемпотентно: существующие race не трогает.
 * Проверка: node scripts/check-hero-races.mjs
 */
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', 'shared', 'heroes-config.json');

// Круг: humans > beasts > mages > humans.
// Правила: нежить/демоны/звери/монстры → beasts; маги/жрецы/духи → mages;
// рыцари/воины/люди → humans; спорные — int-доминирует → mages.
const RACE_BY_HERO = {
  // ── Люди: воины, рыцари, стража, наёмники, аристократы ──
  bloodline_militia_spearman: 'humans',
  ash_village_archer: 'humans',
  graveyard_brawler: 'humans',
  rust_guard_recruit: 'humans',
  iron_chapel_guard: 'humans',
  blackwood_crossbowman: 'humans',
  alley_bloodknife: 'humans',
  red_anvil_veteran: 'humans',
  frost_guard_knight: 'humans',
  silver_fang_ranger: 'humans',
  veilblade_duelist: 'humans',
  dusk_lancer: 'humans',
  cinder_axe_marauder: 'humans',
  thunder_oath_rider: 'humans',
  sanguine_bulwark: 'humans',
  crimson_veil_assassin: 'humans',
  bloodtide_corsair: 'humans',
  frostmark_deadeye: 'humans',
  dragonblood_warden: 'humans',       // человек с кровью дракона
  lord_veyr_the_crimson: 'humans',
  ashen_dragon_hunter: 'humans',
  ironblood_marshal: 'humans',
  stormwrath_dreadknight: 'humans',   // тёмный рыцарь — воин
  // ── Маги: чародеи, жрецы, шаманы, духи, нежить-кастеры ──
  candle_acolyte: 'mages',            // послушник-жрец
  blood_candle_sister: 'mages',       // жрица
  grave_mist_adept: 'mages',
  ember_battle_priest: 'mages',       // боевой жрец
  crimson_rune_seer: 'mages',
  bone_choir_necromancer: 'mages',
  pale_frost_shaman: 'mages',
  plague_hex_witch: 'mages',
  bone_crown_herald: 'mages',         // int-доминирует, кастер смерти
  red_grail_saint: 'mages',           // святая-жрица
  ashchain_pyromancer: 'mages',
  crimson_totem_shaman: 'mages',
  velvet_blood_oracle: 'mages',
  icebound_siren: 'mages',            // волшебное существо-чаровница
  moon_crown_valkyrie: 'mages',       // дух-воительница
  crimson_throne_queen: 'mages',      // int 463, кровавая чародейка
  grave_king_malachar: 'mages',       // лич-король: int-доминирует
  seraph_of_judgment: 'mages',        // ангел — божественный дух
  frostmourne_empress: 'mages',
  bloodglass_chronomancer: 'mages',
  chronarch_of_the_void: 'mages',
  first_blood_matriarch: 'mages',     // первородная чародейка, int 719
  // ── Чудовища: демоны, титаны, звери, монстры ──
  mawborn_executioner: 'beasts',      // порождённый пастью
  rimehoof_vanguard: 'beasts',        // копытное существо
  infernal_war_god: 'beasts',         // инфернальный демон
  velvet_hellblade: 'beasts',         // демон преисподней
  blood_titan_arvok: 'beasts',        // титан
  widow_matriarch: 'beasts',          // паучиха (web/silk/brood)
  ravager_king_tharn: 'beasts',       // Beast King, element Beast
  abyssal_crown_leviathan: 'beasts',  // левиафан
};

const src = fs.readFileSync(FILE, 'utf8');
const lines = src.split('\n');
let currentId = null;
let inserted = 0;
const out = [];
for (const line of lines) {
  out.push(line);
  const idMatch = line.match(/"heroId":\s*"([^"]+)"/);
  if (idMatch) currentId = idMatch[1];
  if (currentId && /^\s*"rarity":/.test(line)) {
    const race = RACE_BY_HERO[currentId];
    if (!race) throw new Error(`Нет расы для героя ${currentId}`);
    const indent = line.match(/^\s*/)[0];
    out.push(`${indent}"race": "${race}",`);
    inserted += 1;
    currentId = null;
  }
}
if (inserted !== 53) throw new Error(`Ожидалось 53 вставки, сделано ${inserted}`);
fs.writeFileSync(FILE, out.join('\n'));

// Проверка: JSON валиден, у всех 53 героев race из круга
const cfg = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const VALID = new Set(['humans', 'beasts', 'mages']);
const bad = cfg.heroes.filter((h) => !VALID.has(h.race));
if (bad.length) throw new Error(`Герои без валидной race: ${bad.map((h) => h.heroId)}`);
console.log(`OK: race проставлена ${inserted} героям, JSON валиден`);
