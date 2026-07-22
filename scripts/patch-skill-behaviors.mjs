/**
 * Audit follow-up: stamp explicit skill.behavior on utility skills
 * and add slot-4 ultimates for early heroes missing them.
 *
 * Run: node scripts/patch-skill-behaviors.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'shared', 'heroes-config.json');

const TEAM_HEAL_RE = /аур|команд|всех|союзник|ally|allies|team|party|отряд/i;
const MARK_RE = /метк|печат|mark|охот|слабост/i;
const LIFESTEAL_RE = /вампир|похищ|lifesteal|кровопий|высасыв/i;
const TAUNT_RE = /провок|taunt|агро|threat|agro|draw.*aggro|защит.*команд|прикрыт|draws?\s+(slight\s+)?threat/i;
const ANTI_HEAL_RE = /anti.?heal|запрет.*леч|проклят.*исцел|heal less/i;
const BUFF_ATK_RE = /atk|attack|damage|урон|сил|power|ярост|empower|bonus damage/i;
const BUFF_DEF_RE = /def|defense|armor|brace|guard|hold the line|защит|брон|стойк|щит/i;
const BUFF_CRIT_RE = /crit|foresight|aim|метк.*крит|крит/i;
const BUFF_EVASION_RE = /evas|dodge|camouflage|veil|mirage|уклон|скрыт|камуфл|мираж|spd/i;
const CLEANSE_RE = /clear|cleanse|purif|dispell|очищ|снят.*дебафф|снимает|clears one/i;
const SHIELD_RE = /shield|ward|aegis|щит|покров|барьер/i;
const SLOW_RE = /slow|freeze|chill|bind|delay|снижает.*spd|lowers?.*spd|freezes/i;
const SILENCE_RE = /silence|mute|тишин/i;

function inferBehavior(skill) {
  const text = `${skill.name || ''} ${skill.desc || ''}`;
  const hasHeal = Number(skill.healPct || 0) > 0;
  const hasDamage = Number(skill.damagePct || 0) > 0;
  const b = {
    teamHeal: TEAM_HEAL_RE.test(text),
    mark: MARK_RE.test(text),
    lifesteal: LIFESTEAL_RE.test(text),
    taunt: TAUNT_RE.test(text),
    antiHeal: ANTI_HEAL_RE.test(text),
    buffAtk: BUFF_ATK_RE.test(text),
    buffDef: BUFF_DEF_RE.test(text) || SHIELD_RE.test(text),
    buffCrit: BUFF_CRIT_RE.test(text),
    buffEvasion: BUFF_EVASION_RE.test(text),
    shield: SHIELD_RE.test(text),
    cleanse: CLEANSE_RE.test(text),
    slow: SLOW_RE.test(text),
    silence: SILENCE_RE.test(text),
  };
  const out = {};
  for (const [k, v] of Object.entries(b)) {
    if (v) out[k] = true;
  }
  if (!hasDamage && !hasHeal && Object.keys(out).length === 0) {
    out.buffAtk = true;
  }
  return out;
}

const EARLY_ULTIMATES = {
  bloodline_militia_spearman: {
    slot: 4, icon: '🛡️', name: 'Militia Stand',
    desc: 'Raises ally DEF and taunts enemies for 2 turns.',
    unlockLevel: 40, damagePct: 0, healPct: 0, durationTurns: 2, cooldown: 4,
    behavior: { buffDef: true, shield: true, taunt: true, teamHeal: true },
  },
  ash_village_archer: {
    slot: 4, icon: '🏹', name: 'Rain of Embers',
    desc: 'Unleashes a volley that hits all enemies.',
    unlockLevel: 40, damagePct: 210, healPct: 0, durationTurns: 0, cooldown: 4,
  },
  candle_acolyte: {
    slot: 4, icon: '✨', name: 'Candle Benediction',
    desc: 'Heals all allies and clears weak debuffs.',
    unlockLevel: 40, damagePct: 0, healPct: 35, durationTurns: 1, cooldown: 4,
    behavior: { teamHeal: true, cleanse: true },
  },
  graveyard_brawler: {
    slot: 4, icon: '💀', name: 'Graveyard Smash',
    desc: 'Devastating strike against a single foe.',
    unlockLevel: 40, damagePct: 260, healPct: 0, durationTurns: 0, cooldown: 4,
  },
  rust_guard_recruit: {
    slot: 4, icon: '⚔️', name: 'Recruit Charge',
    desc: 'Powerful charge that deals heavy damage.',
    unlockLevel: 40, damagePct: 240, healPct: 0, durationTurns: 0, cooldown: 4,
  },
  iron_chapel_guard: {
    slot: 4, icon: '🛡️', name: 'Chapel Bastion',
    desc: 'Taunts foes and raises own DEF for 2 turns.',
    unlockLevel: 40, damagePct: 0, healPct: 0, durationTurns: 2, cooldown: 4,
    behavior: { taunt: true, buffDef: true, shield: true },
  },
  blackwood_crossbowman: {
    slot: 4, icon: '🎯', name: 'Blackwood Barrage',
    desc: 'Piercing shot with high CRIT potential.',
    unlockLevel: 40, damagePct: 250, healPct: 0, durationTurns: 0, cooldown: 4,
  },
  blood_candle_sister: {
    slot: 4, icon: '🩸', name: 'Blood Litany',
    desc: 'Heals allies and marks enemies.',
    unlockLevel: 40, damagePct: 90, healPct: 28, durationTurns: 2, cooldown: 4,
    behavior: { teamHeal: true, mark: true },
  },
  grave_mist_adept: {
    slot: 4, icon: '🌫️', name: 'Mist Apocalypse',
    desc: 'AoE mist that damages all enemies.',
    unlockLevel: 40, damagePct: 200, healPct: 0, durationTurns: 0, cooldown: 4,
  },
  alley_bloodknife: {
    slot: 4, icon: '🗡️', name: 'Alley Execution',
    desc: 'Assassinates the weakest foe with a lethal strike.',
    unlockLevel: 40, damagePct: 280, healPct: 0, durationTurns: 0, cooldown: 4,
  },
  red_anvil_veteran: {
    slot: 4, icon: '🔨', name: 'Anvil Judgment',
    desc: 'Crushing blow that also raises ally DEF.',
    unlockLevel: 40, damagePct: 230, healPct: 0, durationTurns: 1, cooldown: 4,
    behavior: { buffDef: true, teamHeal: true },
  },
};

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
let behaviorStamped = 0;
let ultimatesAdded = 0;

for (const hero of config.heroes) {
  hero.skills = hero.skills || [];
  for (const skill of hero.skills) {
    const dmg = Number(skill.damagePct || 0);
    const heal = Number(skill.healPct || 0);
    const isUtility = dmg <= 0 && heal <= 0
      && (Object.prototype.hasOwnProperty.call(skill, 'damagePct')
        || Object.prototype.hasOwnProperty.call(skill, 'healPct'));
    if (isUtility) {
      skill.behavior = inferBehavior(skill);
      behaviorStamped += 1;
    } else if (MARK_RE.test(`${skill.name} ${skill.desc}`) || TAUNT_RE.test(`${skill.name} ${skill.desc}`)
      || ANTI_HEAL_RE.test(`${skill.name} ${skill.desc}`) || LIFESTEAL_RE.test(`${skill.name} ${skill.desc}`)) {
      const extra = inferBehavior(skill);
      const keep = {};
      for (const key of ['mark', 'taunt', 'antiHeal', 'lifesteal', 'teamHeal', 'cleanse']) {
        if (extra[key]) keep[key] = true;
      }
      if (Object.keys(keep).length) {
        skill.behavior = { ...(skill.behavior || {}), ...keep };
        behaviorStamped += 1;
      }
    }
  }

  const hasUlt = hero.skills.some((s) => s.slot === 4);
  if (!hasUlt && EARLY_ULTIMATES[hero.heroId]) {
    hero.skills.push(EARLY_ULTIMATES[hero.heroId]);
    ultimatesAdded += 1;
  }
}

config.version = (config.version || 0) + 1;
fs.writeFileSync(CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`);
console.log(`[patch-skill-behaviors] stamped=${behaviorStamped} ultimatesAdded=${ultimatesAdded} version=${config.version}`);
