#!/usr/bin/env node
/**
 * Сборка НОВОГО shared/heroes-config.json из ростера battle-arena (54 героя:
 * 49 базовых + 5 мификов донора) + таблица замены OLD_TO_NEW (57 живых id →
 * 49 новых) + стартеры.
 *
 * Вход: outputs/battle-arena-import/heroes-draft.json (из import-battle-arena.mjs)
 *       + ~/Desktop/battle-arena/heroes.js (киты способностей).
 * Выход: shared/heroes-config.json (новый), shared/heroes-config.legacy.json (бэкап),
 *        backend/hero-replacement-map.js (OLD_TO_NEW_FULL),
 *        outputs/battle-arena-import/replacement-report.txt (отчёт + коллизии).
 *
 * Старое содержимое каталога ПОЛНОСТЬЮ заменяется (решение владельца 04.09):
 * старые герои уходят из игры, профили мигрируют по OLD_TO_NEW_FULL при загрузке.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve('.');
const DRAFT = JSON.parse(fs.readFileSync(path.join(ROOT, 'outputs/battle-arena-import/heroes-draft.json'), 'utf8'));
// Прежний каталог читаем из бэкапа: сам heroes-config.json уже ПЕРЕЗАПИСАН
// новым ростером (скрипт идемпотентен и перегенерирует его из draft'а).
const LEGACY_PATH = fs.existsSync(path.join(ROOT, 'shared/heroes-config.legacy.json'))
  ? 'shared/heroes-config.legacy.json'
  : 'shared/heroes-config.json';
const LEGACY_CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, LEGACY_PATH), 'utf8'));

// Киты из исходного проекта (способности/пассивки нужны в оригинальном виде).
const tmpMjs = path.join(ROOT, 'outputs/battle-arena-import/_heroes_src.mjs');
const { ROSTER } = await import(pathToFileURL(tmpMjs).href);
const BA_BY_ID = Object.fromEntries(ROSTER.map((h) => [h.id, h]));

// ── 1. Таблица замены: 57 живых id → 49 новых (тематика + роль). ──
// 5 совпадений по имени — естественная замена; остальные подобраны по теме.
const NAME_MATCH = {
  velvet_hellblade: 'helena',
  frostmourne_empress: 'frostmourne',
  grave_king_malachar: 'malachar',
  infernal_war_god: 'infernal',
  chronarch_of_the_void: 'chronarch',
};
const THEMATIC = {
  bloodline_militia_spearman: 'dawnguard',   // стартер-копейщик → паладин
  ash_village_archer: 'silverwind',          // стартер-лучник → разведчица ветра
  candle_acolyte: 'dawnacolyte',             // стартер-аколит → аколит зари
  graveyard_brawler: 'briarback',
  rust_guard_recruit: 'brassram',
  iron_chapel_guard: 'stoneshell',
  blackwood_crossbowman: 'blade',
  blood_candle_sister: 'lunara',
  grave_mist_adept: 'duskthorn',
  alley_bloodknife: 'duskblade',
  red_anvil_veteran: 'cinderhorn',
  frost_guard_knight: 'glacia',
  ember_battle_priest: 'ember',
  crimson_rune_seer: 'starweaver',
  silver_fang_ranger: 'shadowpaw',
  veilblade_duelist: 'tempest',
  dusk_lancer: 'voidreaper',
  bone_choir_necromancer: 'lich',
  cinder_axe_marauder: 'magma',
  pale_frost_shaman: 'frostleopard',
  plague_hex_witch: 'plague',
  thunder_oath_rider: 'stormherald',
  sanguine_bulwark: 'warlord',
  crimson_veil_assassin: 'ocean',
  bone_crown_herald: 'malachar',             // КОЛЛИЗИЯ (2-й источник на malachar)
  red_grail_saint: 'celestial',
  ashchain_pyromancer: 'inferno',
  bloodtide_corsair: 'naga',
  crimson_totem_shaman: 'thornweaver',
  velvet_blood_oracle: 'sovereign',
  mawborn_executioner: 'crusher',
  icebound_siren: 'aeon',
  frostmark_deadeye: 'frostclaw',
  rimehoof_vanguard: 'stormstone',
  moon_crown_valkyrie: 'starweaver',         // КОЛЛИЗИЯ
  crimson_throne_queen: 'soulbinder',
  dragonblood_warden: 'grimhorn',
  seraph_of_judgment: 'lionheart',
  blood_titan_arvok: 'stonehoof',
  lord_veyr_the_crimson: 'timewarden',
  bloodglass_chronomancer: 'timewarden',     // КОЛЛИЗИЯ
  ashen_dragon_hunter: 'ironwolf',
  widow_matriarch: 'arachnid',
  ironblood_marshal: 'warlord',              // КОЛЛИЗИЯ
  ravager_king_tharn: 'inferno',             // КОЛЛИЗИЯ
  stormwrath_dreadknight: 'voidreaper',      // КОЛЛИЗИЯ
  first_blood_matriarch: 'soulbinder',       // КОЛЛИЗИЯ
  abyssal_crown_leviathan: 'reeftide',
  frozen_aegis_archon: 'stoneshell',         // КОЛЛИЗИЯ
  hoarfrost_widowshot: 'frostleopard',       // КОЛЛИЗИЯ
  levinfang_stalker: 'shadowpaw',            // КОЛЛИЗИЯ
};
const REPLACEMENT = { ...NAME_MATCH, ...THEMATIC };

// heroId новых героев: совпавшие наследуют AoB-id (естественная 1:1), остальные ba_*.
const BA_TO_HERO_ID = {};
for (const d of DRAFT) BA_TO_HERO_ID[d.baId] = d.aobMatch || `ba_${d.baId}`;
const OLD_TO_NEW_FULL = Object.fromEntries(
  Object.entries(REPLACEMENT).map(([oldId, baId]) => [oldId, BA_TO_HERO_ID[baId]]),
);

// ── 2. Конверсия характеристик battle-arena → AoB. ──
// Стихии battle-arena → AoB (fire/ice/lightning): тематика по id, нейтральных
// добираем по кругу, чтобы у каждой стихии были роли и танки.
const THEME_ELEMENT = {
  infernal: 'fire', magma: 'fire', ember: 'fire', inferno: 'fire', cinderhorn: 'fire',
  frostmourne: 'ice', glacia: 'ice', frostclaw: 'ice', frostleopard: 'ice', crusher: 'ice', ironwolf: 'ice',
  tempest: 'lightning', stormherald: 'lightning', stormstone: 'lightning',
  starweaver: 'lightning', timewarden: 'lightning',
  // aeon — ледяная сирена (icebound_siren → aeon): у ice не было ни одного
  // саппорта, и одностихийный отряд льда был заведомо ущербным (инвариант
  // «у каждой стихии есть все ключевые роли» в elements.test.js).
  aeon: 'ice',
};
const ELEMENT_ROUND_ROBIN = ['fire', 'ice', 'lightning'];
// Мифики — пять героев донора с rarity 'mythic' (05.09). Стихии разведены так,
// чтобы у каждой из трёх стихий был свой мифик (инвариант elements.test.js):
// огонь — dragonlord (вечное пламя) и phoenix (бессмертный огонь), молния —
// tempestgod (грозовой властелин) и chaos (энтропийный разлом), лёд — gaia
// (у льда не было своего мифика; мировое древо зимней спячки — ближайший
// кандидат из пятёрки, иначе ледяной отряд остаётся без вершины редкости).
// Прежние «мифики» helena/frostmourne/chronarch понижены до legendary —
// их киты и статы донорские, мифическими их делал только этот генератор.
const MYTHIC_BY_ID = {
  dragonlord: 'fire', phoenix: 'fire',
  tempestgod: 'lightning', chaos: 'lightning',
  gaia: 'ice',
};
// Танки: hp-профиль и роль «стена»; у каждой стихии минимум один легендарный танк.
const TANK_IDS = new Set(['malachar', 'warlord', 'magma', 'dawnguard', 'crusher', 'glacia',
  'frostclaw', 'stoneshell', 'ironwolf', 'lionheart', 'brassram', 'reeftide', 'stormstone',
  'grimhorn', 'stonehoof', 'inferno', 'stormherald']);
// phoenix и gaia — саппорт-мифики (хилы донора: allyAll-лечение, revive,
// shield, cleanse). Их редкость ведёт через кит, а не через damagePct —
// инвариант hero-rarity-order роль-зависимый и проверяет их отдельно.
const SUPPORT_IDS = new Set(['thornweaver', 'dawnacolyte', 'aeon', 'soulbinder', 'lunara',
  'phoenix', 'gaia']);
const ARCHER_IDS = new Set(['silverwind']);
const ASSASSIN_IDS = new Set(['blade', 'reaper', 'shadowpaw', 'arachnid', 'ocean', 'duskblade', 'voidreaper']);
function combatRoleOf(h) {
  if (TANK_IDS.has(h.id)) return 'tank';
  if (SUPPORT_IDS.has(h.id)) return 'support';
  if (ARCHER_IDS.has(h.id)) return 'archer';
  if (ASSASSIN_IDS.has(h.id)) return 'assassin';
  if (h.role === 'caster') return 'mage';
  return 'cavalry';
}

const TIER_BY_RARITY = { common: 2, uncommon: 3, rare: 3, epic: 4, legendary: 5, mythic: 6 };
const STATS_MULT = {
  common: { str: 30, int: 20, sta: 25, agi: 18, acc: 14 },
  rare: { str: 40, int: 28, sta: 22, agi: 24, acc: 15 },
  epic: { str: 50, int: 38, sta: 19, agi: 34, acc: 16 },
  legendary: { str: 60, int: 48, sta: 15, agi: 44, acc: 17 },
  mythic: { str: 70, int: 56, sta: 17, agi: 50, acc: 19 },
};
function baseOf(ba, role) {
  const isCaster = role === 'mage' || role === 'support';
  const base = {
    str: isCaster ? Math.max(4, Math.round(ba.atk / 60)) : Math.round(ba.atk / 30),
    int: isCaster ? Math.round(ba.atk / 30) : Math.max(4, Math.round(ba.atk / 55)),
    sta: Math.max(6, Math.round(ba.hp / 500)),
    agi: Math.max(4, Math.round(ba.spd * 15)),
    acc: Math.max(5, Math.round(ba.atk / 35) + (role === 'assassin' ? 6 : 0)),
  };
  // Ручные доводки базы (инварианты hero-base-consistency): донорские hp/atk
  // местами ломают ролевой порядок внутри редкости.
  const ov = BASE_OVERRIDE[ba.id];
  if (ov) Object.assign(base, ov);
  return base;
}
const BASE_OVERRIDE = {
  // Легендарный танк обязан держать больше любого легендарного ассасина:
  // у донора stormherald (sta 46) и glacia (sta 48) проигрывают/равняются
  // ассасину ocean (sta 48).
  stormherald: { sta: 50 },
  glacia: { sta: 50 },
  // Лестница «та же роль растёт с редкостью»: эпические танки stoneshell и
  // lionheart (str 13 → профильная атака 1463) проигрывали редкому
  // stonehoof (str 17 → 1501).
  stoneshell: { str: 14 },
  lionheart: { str: 14 },
  // ba_duskthorn — единственный герой с винрейтом 0.0% (замер 05.09, 1v1
  // round-robin L40/L10): строго слабее второго коммона cinderhorn по всем
  // профильным статам, модами damageMult не лечится (пробы 1.7/2.2 → 0.2/1.8%).
  // Доводка базы до паритета с cinderhorn (int-маг: упор в int/sta).
  // Значения в ДОНОРСКОМ масштабе (до RARITY_BASE_MULT): целевые
  // config-числа int 11 / sta 18 (×0.59 от донорских).
  duskthorn: { int: 19, sta: 31, agi: 15, acc: 14 },
};
function statsOf(base, rarity) {
  const m = STATS_MULT[rarity] || STATS_MULT.rare;
  return Object.fromEntries(Object.entries(base).map(([k, v]) => [k, Math.round(v * (m[k] || 20))]));
}
function combatProfileOf(stats, role) {
  const magePrimary = role === 'mage' || role === 'support';
  return {
    hp: stats.sta * 40 + 1800,
    atk: Math.round(magePrimary ? stats.int * 1.8 + stats.str * 1.1 : stats.str * 1.8 + stats.int * 1.1),
    def: stats.sta,
    spd: stats.agi,
    crit: role === 'assassin' ? 20 : 10,
    int: stats.int,
    critDmg: 1.55,
  };
}

// ── 3. Конверсия способностей → AoB-навыки. ──
// Таргеты: one→{}, lowest→preferLowHp, two→splash, all→aoe,
// allyAll/allyTwo/allyLow/self → утилитарные ключи (teamHeal для allyAll).
const STATUS_ON_HIT = {
  burn: 'burn', slow: 'slow', frozen: 'freeze', stun: 'stun',
  curse: 'curseOnHit', bleed: 'bleed', wither: 'wither', expose: 'expose',
};
const STATUS_UTILITY = {
  shield: 'shield', regen: 'regen', fortify: 'fortify', immune: 'immune',
  vamp: 'vamp', taunt: 'taunt', buff: 'buffAtk', rage: 'buffAtk',
};
// Пассивки battle-arena → конвенция AoB: слот с `passive: true`, без КД,
// два статусных бонуса (passiveAtk/Def/Hp/Spd/Crit) — движок применяет их
// при сборке бойца (combat-engine: gain(bh.passive*)).
const PASSIVE_GAINS = {
  lifesteal: { passiveAtk: 0.10, passiveHp: 0.05 }, static: { passiveAtk: 0.10, passiveCrit: 0.05 },
  execute: { passiveAtk: 0.10, passiveCrit: 0.05 }, berserk: { passiveAtk: 0.10, passiveHp: 0.05 },
  assassin: { passiveCrit: 0.12, passiveSpd: 0.05 }, thorns: { passiveDef: 0.10, passiveHp: 0.05 },
  aegisward: { passiveDef: 0.10, passiveHp: 0.08 }, warbanner: { passiveAtk: 0.08, passiveDef: 0.08 },
  dawnward: { passiveDef: 0.08, passiveHp: 0.08 }, soulward: { passiveDef: 0.10, passiveHp: 0.05 },
  aegisgen: { passiveDef: 0.10, passiveHp: 0.05 }, ironshell: { passiveDef: 0.12, passiveHp: 0.05 },
  sandarmor: { passiveDef: 0.10, passiveHp: 0.05 }, frostguard: { passiveDef: 0.10, passiveHp: 0.05 },
  valor: { passiveAtk: 0.10, passiveDef: 0.05 }, chill: { passiveAtk: 0.08, passiveSpd: 0.05 },
  undertow: { passiveAtk: 0.10, passiveSpd: 0.05 }, frostaura: { passiveAtk: 0.10, passiveDef: 0.05 },
  lichlord: { passiveAtk: 0.10, passiveDef: 0.05 }, plaguemark: { passiveAtk: 0.10, passiveHp: 0.05 },
  miasma: { passiveAtk: 0.10, passiveHp: 0.05 }, venomfang: { passiveAtk: 0.10, passiveCrit: 0.05 },
  predator: { passiveCrit: 0.12, passiveAtk: 0.05 }, stormreap: { passiveCrit: 0.10, passiveAtk: 0.08 },
  soulreap: { passiveCrit: 0.10, passiveAtk: 0.05 }, deathmark: { passiveCrit: 0.10, passiveAtk: 0.05 },
  shadowstep: { passiveSpd: 0.12, passiveCrit: 0.05 }, moonborn: { passiveAtk: 0.08, passiveDef: 0.08 },
  luminance: { passiveAtk: 0.08, passiveHp: 0.08 }, starblessing: { passiveHp: 0.12, passiveDef: 0.05 },
  naturebond: { passiveHp: 0.12, passiveDef: 0.05 }, timeless: { passiveSpd: 0.12, passiveDef: 0.05 },
  temporal: { passiveSpd: 0.10, passiveAtk: 0.05 }, resonance: { passiveAtk: 0.10, passiveCrit: 0.05 },
  bloodpact: { passiveAtk: 0.10, passiveHp: 0.05 }, warcry: { passiveAtk: 0.10, passiveDef: 0.05 },
  demonwrath: { passiveAtk: 0.12, passiveHp: 0.05 },
};
function convertAbility(a, slot, heroId) {
  const behavior = {};
  if (a.target === 'lowest') behavior.preferLowHp = true;
  if (a.target === 'two') behavior.splash = true;
  if (a.target === 'all') behavior.aoe = true;
  // battle-arena meteors: метеоритный дождь — веер дважды (волна за волной),
  // без отдельного планировщика отложенных ударов.
  if (a.vfx === 'meteors') {
    behavior.aoe = true;
    behavior.extraAttack = { chance: 1 };
  }
  if (a.target === 'allyAll' || a.target === 'allyTwo' || a.target === 'allyLow') behavior.teamHeal = true;
  if (a.cleanse) behavior.cleanse = true;
  if (a.dispel) behavior.dispel = true;
  if (a.shield) behavior.shield = true;
  // Воскрешение павшего союзника (battle-arena: ульты Soul Gate / Undying
  // Rebirth). Доля maxHp, с которой союзник встаёт; движок — combat-engine.
  if (a.revive) behavior.revive = Number(a.revive);
  for (const e of a.onHit || []) {
    if (e.self) {
      const key = STATUS_UTILITY[e.st];
      if (key) behavior[key] = true;
    } else {
      const key = STATUS_ON_HIT[e.st] || STATUS_UTILITY[e.st];
      if (key) behavior[key] = true;
    }
  }
  const healPct = Math.round((Number(a.heal) || 0) * 100);
  const durationTurns = Math.max(0, ...(a.onHit || []).map((e) => Number(e.n) || 0), a.shield ? 2 : 0, a.heal ? 2 : 0);
  // Механически честное описание из цели и поведения (пустой desc запрещён
  // контрактом «описания не обещают того, чего нет» и тестом локалей).
  const descParts = [];
  const dmg = Math.round((Number(a.mult) || 0) * 100);
  if (dmg > 0) {
    descParts.push(
      a.target === 'all' || a.vfx === 'meteors' ? `Deal ${dmg}% damage to all enemies`
        : a.target === 'two' ? `Deal ${dmg}% damage to two enemies`
          : a.target === 'lowest' ? `Deal ${dmg}% damage to the weakest enemy`
            : `Deal ${dmg}% damage to an enemy`);
  }
  if (healPct > 0) {
    descParts.push(a.target && a.target.startsWith('ally') ? `Heal allies for ${healPct}%` : `Heal for ${healPct}%`);
  }
  if (a.shield) descParts.push(`Shield allies for ${Math.round((Number(a.shield) || 0) * 100)}% of max HP`);
  const STATUS_TEXT = {
    burn: 'burn', slow: 'slow', frozen: 'freeze', stun: 'stun', curse: 'curse',
    bleed: 'bleed', wither: 'wither', expose: 'expose', shield: 'shield',
    regen: 'regen', fortify: 'fortify', immune: 'control immunity', vamp: 'vampirism',
    taunt: 'taunt', buff: 'attack up', rage: 'rage', heal: null,
  };
  const statuses = [...new Set((a.onHit || []).map((e) => STATUS_TEXT[e.st]).filter(Boolean))];
  if (statuses.length) descParts.push(`applies ${statuses.join(', ')}`);
  if (a.cleanse) descParts.push('cleanses debuffs');
  if (a.dispel) descParts.push('dispels buffs');
  if (a.revive) descParts.push(`revives a fallen ally with ${Math.round(Number(a.revive) * 100)}% HP`);
  const desc = descParts.length
    ? descParts.join('; ') + '.'
    : (a.ult ? 'Ultimate ability.' : '');
  return {
    slot,
    icon: `/images/battle-arena/skills/${a.id}.webp`,
    name: a.name,
    desc,
    unlockLevel: slot >= 3 ? 5 : 1,
    damagePct: Math.round((Number(a.mult) || 0) * 100),
    healPct,
    durationTurns,
    cooldown: a.cd ?? 2,
    behavior,
    nameKey: `heroSkill.${heroId}.${slot}.name`,
    descKey: `heroSkill.${heroId}.${slot}.desc`,
  };
}
// Путь иконки донора → наш ассет. У способностей файл совпадает с id,
// у части пассивок — нет (shadowstep→blade_slash, berserk→frc_roar…),
// поэтому везде берём имя файла из донорского пути.
function baSkillIcon(iconPath, fallbackId) {
  const file = (iconPath || '').split('/').pop() || `${fallbackId}.webp`;
  return `/images/battle-arena/skills/${file}`;
}
function convertPassive(ba, heroId) {
  const gains = PASSIVE_GAINS[ba.passive?.id] || { passiveAtk: 0.08, passiveDef: 0.05 };
  return {
    slot: 4,
    passive: true,
    icon: baSkillIcon(ba.passive?.icon, ba.passive?.id),
    name: ba.passive?.name || 'Passive',
    desc: ba.passive?.desc || '',
    unlockLevel: 10,
    damagePct: 0,
    healPct: 0,
    durationTurns: 0,
    cooldown: 0,
    // passiveId — механика донора (execute/berserk/warbanner/…): движок
    // разводит её в combat-engine поверх статовых бонусов passiveAtk/Def/…
    behavior: { passive: true, passiveId: ba.passive?.id || null, ...gains },
    nameKey: `heroSkill.${heroId}.4.name`,
    descKey: `heroSkill.${heroId}.4.desc`,
  };
}
// ── 4. Сборка каталога. ──
// Урон навыков офенсив-мификов (инвариант 1.9.56: «мифик ведёт СВОЮ РОЛЬ по
// урону навыков», hero-rarity-order.test.js). У донора киты мификов слабее
// лучших легендарных той же роли: dragonlord 460% против 475% у лучшей
// легендарной кавалерии (tempest), tempestgod 455% и chaos 465% против 465%
// у лучшего легендарного мага (chronarch). Докидываем множители ДО
// convertAbility, чтобы desc и damagePct остались согласованы. Саппорт-мифики
// (phoenix, gaia) здесь не нуждаются в оверрайдах: их роль ведётся хилом и
// китом, что проверяется отдельной веткой того же инварианта.
const SKILL_DAMAGE_OVERRIDE = {
  dragonlord: { 1: 2.00, 3: 2.10 },   // 530% против 475% у лег. кавалерии
  tempestgod: { 1: 2.00, 3: 2.05 },   // 520% против 465% у лег. мага
  chaos: { 1: 1.80, 3: 2.05 },        // 515% — Reality Collapse остаётся веером
  // duskthorn — доводка с нуля винрейта (см. BASE_OVERRIDE): его кит
  // утилитарный (dispel/expose/curse), в 1v1 не конвертируется в урон.
  duskthorn: { 1: 1.60, 3: 1.60 },
};
// Паритет характеристик мифика с вершиной легендарок (инвариант 1.9.56:
// расхождение ≤5%, hero-rarity-order.test.js). Сервер даёт мифику boost 2.26
// и tier 6, поэтому при донорской базе мифик выходил на +6…+14% выше сильнейшей
// легендарки — и снова выигрывал арену живучестью при истечении раундов.
// Масштабируем базу так, чтобы мощь легла в коридор ±5% от вершины легендарок
// (замер на ростере 05.09: legMax ba_reaper/ba_blade ≈ 378).
const MYTHIC_BASE_SCALE = {
  dragonlord: 0.90,   // 431 → ~388 (+2.6% к вершине)
  tempestgod: 0.94,   // 409 → ~385
  chaos: 0.95,        // 402 → ~382
  phoenix: 0.92,      // 416 → ~383
  // gaia (372, −1.5%) уже в коридоре — не трогаем.
};
// Полосы мощи редкостей (инвариант 1.9.39 «редкость всегда сильнее
// предыдущей», hero-rarity-order.test.js). У донора разброс статов внутри
// редкости (20–35%) шире шага редкости, а common cinderhorn сильнее пяти
// редких героев — прямая инверсия. Старый ростер разводил полосы руками
// (common ~60, rare ~90, epic ~110, legendary ~140+ сырой мощи); здесь то же
// делаем множителем базы. Вниз, а не вверх: легендарки и мифики уже
// откалиброваны под контент с фиксированными статами (мировой босс), их
// база не трогается.
const RARITY_BASE_MULT = { common: 0.59, rare: 0.74, epic: 0.85 };
const heroes = DRAFT.map((d) => {
  const ba = BA_BY_ID[d.baId];
  const role = combatRoleOf(ba);
  const rarityMult = RARITY_BASE_MULT[d.rarity] || 1;
  const mythicScale = MYTHIC_BY_ID[d.baId] ? (MYTHIC_BASE_SCALE[d.baId] || 1) : 1;
  const base = Object.fromEntries(
    Object.entries(baseOf(ba, role)).map(([k, v]) => [k, Math.max(1, Math.round(v * rarityMult * mythicScale))]),
  );
  const stats = statsOf(base, d.rarity);
  const dmgOv = SKILL_DAMAGE_OVERRIDE[d.baId] || {};
  const applyDamageOverride = (a, slot) => (dmgOv[slot] ? { ...a, mult: dmgOv[slot] } : a);
  return {
    heroId: d.heroId,
    combatRole: role,
    name: d.name,
    portrait: `/images/battle-arena/heroes/${d.heroId}/portrait.webp`,
    battleSide: `/images/battle-arena/heroes/${d.heroId}/idle.webp`,
    animatedSheets: Object.fromEntries(Object.entries(d.sheets || {}).map(([k, v]) => [k, {
      src: `/images/battle-arena/heroes/${d.heroId}/${k}.webp`,
      cols: v.cols, rows: v.rows, frames: v.frames, fps: v.fps, hit: v.hit,
    }])),
    class: role === 'tank' ? 'танк' : role === 'support' ? 'саппорт' : role === 'mage' ? 'маг' : 'атакер',
    rarity: MYTHIC_BY_ID[d.baId] ? 'mythic' : d.rarity,
    base,
    stats,
    combatProfile: combatProfileOf(stats, role),
    element: (MYTHIC_BY_ID[d.baId] || THEME_ELEMENT[d.baId] || ELEMENT_ROUND_ROBIN[DRAFT.indexOf(d) % 3]) === 'ice' ? '❄️' : (MYTHIC_BY_ID[d.baId] || THEME_ELEMENT[d.baId] || ELEMENT_ROUND_ROBIN[DRAFT.indexOf(d) % 3]) === 'lightning' ? '⚡' : '🔥',
    elementLabel: (MYTHIC_BY_ID[d.baId] || THEME_ELEMENT[d.baId] || ELEMENT_ROUND_ROBIN[DRAFT.indexOf(d) % 3]) === 'ice' ? 'Ice' : (MYTHIC_BY_ID[d.baId] || THEME_ELEMENT[d.baId] || ELEMENT_ROUND_ROBIN[DRAFT.indexOf(d) % 3]) === 'lightning' ? 'Lightning' : 'Fire',
    backendElement: MYTHIC_BY_ID[d.baId] || THEME_ELEMENT[d.baId] || ELEMENT_ROUND_ROBIN[DRAFT.indexOf(d) % 3],
    // Дисплейная роль берётся из ПЕРЕСЧИТАННОЙ боевой роли (та же переменная,
    // что combatRole/class выше), а не из донорского d.combatRole: иначе у 22
    // героев role расходилась с class/combatRole (ба_stormherald — танк по
    // классу, но «Attacker» в role), а фронт показывает именно это поле.
    role: role === 'tank' ? 'Tank' : role === 'support' ? 'Support' : role === 'mage' ? 'Mage' : 'Attacker',
    skills: [
      ...(ba.abilities || []).slice(0, 2).map((a, i) => convertAbility(applyDamageOverride(a, i + 1), i + 1, d.heroId)),
      ...(ba.abilities || []).slice(2, 3).map((a) => convertAbility(applyDamageOverride(a, 3), 3, d.heroId)),
      convertPassive(ba, d.heroId),
    ],
    // Пассивная способность донора на уровне героя: id механики (execute,
    // berserk, warbanner…) + тексты/иконка. Дублирует слот-4 навык, чтобы
    // движок и UI брали её напрямую, без поиска по skills.
    passive: ba.passive ? {
      id: ba.passive.id,
      name: ba.passive.name,
      desc: ba.passive.desc || '',
      icon: baSkillIcon(ba.passive.icon, ba.passive.id),
    } : null,
    maxStars: 5,
    tier: TIER_BY_RARITY[MYTHIC_BY_ID[d.baId] ? 'mythic' : d.rarity] || 3,
    catalogId: d.heroId,
    dustPerCard: { common: 5, rare: 15, epic: 50, legendary: 150, mythic: 400 }[MYTHIC_BY_ID[d.baId] ? 'mythic' : d.rarity] || 15,
  };
});

// Стартеры нового ростера (полный комплект, понятные киты).
const STARTERS = ['ba_dawnguard', 'ba_silverwind', 'ba_dawnacolyte'];

// ── 5. Проверки перед записью. ──
const legacyIds = new Set(LEGACY_CONFIG.heroes.map((h) => h.heroId));
const unmappedLegacy = [...legacyIds].filter((id) => !OLD_TO_NEW_FULL[id]);
const targetCounts = {};
for (const t of Object.values(OLD_TO_NEW_FULL)) targetCounts[t] = (targetCounts[t] || 0) + 1;
const collisions = Object.entries(targetCounts).filter(([, n]) => n > 1);
const newIds = new Set(heroes.map((h) => h.heroId));
const badTargets = Object.values(OLD_TO_NEW_FULL).filter((t) => !newIds.has(t));
const missingAssets = [];
for (const h of heroes) {
  for (const p of [h.portrait, h.battleSide]) {
    if (!fs.existsSync(path.join(ROOT, 'frontend/public', p))) missingAssets.push(p);
  }
}

// ── 6. Запись. ──
fs.writeFileSync(
  path.join(ROOT, 'shared/heroes-config.legacy.json'),
  JSON.stringify(LEGACY_CONFIG, null, 2) + '\n',
);
fs.writeFileSync(
  path.join(ROOT, 'shared/heroes-config.json'),
  JSON.stringify({ ...LEGACY_CONFIG, heroes }, null, 2) + '\n',
);
fs.writeFileSync(
  path.join(ROOT, 'backend/hero-replacement-map.js'),
  `// Таблица замены ростера battle-arena (04.09): 57 живых id → 49 новых героев.\n` +
  `// Сгенерировано scripts/build-new-heroes-config.mjs — правится ТАМ, не здесь.\n` +
  `const OLD_TO_NEW_FULL = ${JSON.stringify(OLD_TO_NEW_FULL, null, 2)};\n\n` +
  `const STARTER_HERO_IDS = ${JSON.stringify(STARTERS)};\n\n` +
  `module.exports = { OLD_TO_NEW_FULL, STARTER_HERO_IDS };\n`,
);

const lines = [];
lines.push(`героев в новом каталоге: ${heroes.length}`);
lines.push(`редкости: ${JSON.stringify(heroes.reduce((m, h) => ({ ...m, [h.rarity]: (m[h.rarity] || 0) + 1 }), {}))}`);
lines.push(`стартеры: ${STARTERS.join(', ')}`);
lines.push(`живых id покрыто заменой: ${legacyIds.size - unmappedLegacy.length}/${legacyIds.size}`);
if (unmappedLegacy.length) lines.push(`⚠️ НЕ покрыто: ${unmappedLegacy.join(', ')}`);
if (badTargets.length) lines.push(`⚠️ цели вне каталога: ${badTargets.join(', ')}`);
if (missingAssets.length) lines.push(`⚠️ нет ассетов (${missingAssets.length}): ${missingAssets.slice(0, 10).join(', ')}`);
lines.push(`коллизии целей (${collisions.length}) — игроки с ОБЕИМИ парами получат слияние дедупом:`);
for (const [t, n] of collisions) {
  const sources = Object.entries(OLD_TO_NEW_FULL).filter(([, v]) => v === t).map(([k]) => k);
  lines.push(`  ${t} ×${n} ← ${sources.join(', ')}`);
}
fs.writeFileSync(path.join(ROOT, 'outputs/battle-arena-import/replacement-report.txt'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
if (unmappedLegacy.length || badTargets.length) process.exit(1);
