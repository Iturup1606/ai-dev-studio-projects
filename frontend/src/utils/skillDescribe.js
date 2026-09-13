/**
 * Текст навыка, собранный из его МЕХАНИКИ (2026-09-12, заказ владельца по
 * референсу: «навыки должны быть примерно такие — текст точь-в-точь, у нас
 * надписи непонятные и слишком много написано»).
 *
 * Формат референса: одна-две фразы о том, что навык делает, с числами
 * «сейчас → после улучшения» прямо в тексте: «Наносит урон всем врагам
 * (коэффициент урона 186% → 199%) и поджигает (1.2% → 1.4% здоровья за ход)
 * на 2 хода».
 *
 * Художественное описание из каталога тут не участвует: оно писалось руками и
 * расходилось с боем (аудит 2026-09-12). Все числа — из тех же функций, что
 * считают чипы карточки (skillStats.js, зеркала боевых формул), а кому
 * достаются баффы — из поля scope, которое присылает сервер (правило боя
 * utilityTargetScope). Своих формул здесь нет.
 */
import passivesTable from '../../../shared/passives.json';
import {
  inferSkillBehavior,
  skillCombatStats,
  skillCcChips,
  skillBuffChips,
  skillCooldownAtLevel,
  ultRageCost,
  SKILL_LIFESTEAL_PCT,
  skillLevelScale,
  skillDeadPerkCount,
  SKILL_MAX_LEVEL,
  SKILL_STEP_HERO,
  PASSIVE_LEVEL_STEP,
  SKILL_COOLDOWN_LEVEL,
  SKILL_COOLDOWN2_LEVEL,
  SKILL_SPLASH_LEVEL,
  SKILL_SPLASH2_LEVEL,
  DEAD_PERK_DAMAGE_BONUS,
} from './skillStats';

// Командиром бывает только атакующий герой — зеркало backend/commander.js
// (isCommanderRole); тот же список держит app/gameUiShared.js.
const COMMANDER_ROLES = new Set(['mage', 'cavalry', 'assassin', 'archer']);
// Танк и саппорт — зеркало isSupportRole (backend/commander.js).
const SUPPORT_ROLES = new Set(['tank', 'support']);
const LEADERSHIP = passivesTable.leadership;
const PASSIVE_STATS = ['passiveAtk', 'passiveDef', 'passiveHp', 'passiveCrit', 'passiveSpd'];

const fmtPct = (v) => `${Number((Number(v) || 0).toFixed(1))}%`;
// Знак эффекта: «−» — эффект отнимает (скорость, лечение, входящий урон),
// «+» — прибавляет (получаемый урон, атака, крит, уклонение).
const SIGN = {
  // Щит без знака (13.09): теперь это запас здоровья — «щит на 14% здоровья».
  slow: '−', wither: '−', antiHeal: '−', fortify: '−', curse: '−',
  expose: '+', mark: '+', blind: '+',
  buffAtk: '+', buffCrit: '+', buffEvasion: '+', haste: '+',
};

/** «a» или «a → b» — число сейчас и после следующего уровня. */
function grow(a, b, fmt = fmtPct) {
  if (b == null || b === a) return fmt(a);
  return `${fmt(a)} → ${fmt(b)}`;
}

function pluralKey(n, locale) {
  if (locale === 'ru') {
    const m10 = n % 10;
    const m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return 'one';
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'few';
    return 'many';
  }
  return n === 1 ? 'one' : 'many';
}

function turns(t, locale, n) {
  return t(`skillText.turns_${pluralKey(n, locale)}`, { n });
}

/** «1 ход» или «1 → 2 хода». */
function turnsGrow(t, locale, a, b) {
  if (b == null || b === a) return turns(t, locale, a);
  return `${a} → ${turns(t, locale, b)}`;
}

function joinList(items, t) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')}${t('skillText.and')}${items[items.length - 1]}`;
}

const byKey = (chips) => Object.fromEntries(chips.map((c) => [c.key, c]));

/** Кому достаются баффы — поле scope от сервера, иначе самое безопасное «себе». */
function buffScope(skill, role, b) {
  if (b.teamHeal || b.teamBuff) return 'team';
  const s = skill?.scope;
  if (s === 'team' || s === 'selfCommander' || s === 'allyTwo' || s === 'selfOrTeam') return s;
  return COMMANDER_ROLES.has(String(role || '').toLowerCase()) ? 'selfOrTeam' : 'self';
}

function describeActive(skill, { t, locale, role }) {
  const b = inferSkillBehavior(skill);
  const lv = Math.max(0, Number(skill?.level) || 0);
  const next = lv < SKILL_MAX_LEVEL ? lv + 1 : null;
  const at = (l) => ({ ...skill, level: l });
  const st = skillCombatStats(at(lv));
  const stN = next ? skillCombatStats(at(next)) : null;
  const cc = byKey(skillCcChips(at(lv)));
  const ccN = next ? byKey(skillCcChips(at(next))) : {};
  const bf = byKey(skillBuffChips(at(lv)));
  const bfN = next ? byKey(skillBuffChips(at(next))) : {};
  const dur = Math.max(1, Math.round(Number(skill?.durationTurns) || 2));
  const durText = turns(t, locale, dur);
  // Знак — у каждого числа («+14% → +18%»), а не только в начале шаблона.
  const val = (map, mapN, key) => {
    const sign = SIGN[key] || '';
    return grow(map[key].value, mapN[key]?.value, (x) => `${sign}${fmtPct(x)}`);
  };

  // Эффекты на врагов — в том же порядке, в каком их перечисляет карточка.
  const enemy = [];
  const ccTurns = (key) => turnsGrow(t, locale, cc[key].value, ccN[key]?.value);
  if (cc.stun) enemy.push(t('skillText.stun', { turns: ccTurns('stun') }));
  if (cc.freeze) enemy.push(t('skillText.freeze', { turns: ccTurns('freeze') }));
  if (cc.silence) enemy.push(t('skillText.silence', { turns: ccTurns('silence') }));
  if (cc.sleep) enemy.push(t('skillText.sleep', { turns: ccTurns('sleep') }));
  // Метка ударного навыка висит 3 хода (combat-engine pushHit: mark на 3),
  // служебного — не меньше 2 (combat/actions.js) — аудит 13.09: текст писал 1–2.
  const markText = turns(t, locale, Number(skill?.damagePct) > 0 ? 3 : Math.max(2, dur));
  for (const key of ['slow', 'bleed', 'burn', 'poison', 'wither', 'expose', 'curse', 'mark', 'blind', 'antiHeal']) {
    if (cc[key]) enemy.push(t(`skillText.${key}`, { v: val(cc, ccN, key), turns: key === 'mark' ? markText : durText }));
  }
  // Снятие баффов с цели и вампиризм (эффекты «Атаки» по роли, 2026-09-13).
  if (b.dispel) enemy.push(t('skillText.dispel'));
  if (b.lifesteal) enemy.push(t('skillText.lifesteal', { v: fmtPct(SKILL_LIFESTEAL_PCT) }));

  const lines = [];
  if (st.damagePct > 0) {
    // Сколько врагов задевает не-AoE удар (аудит 2026-09-13: 58 навыков писали
    // «одному врагу», а с 5-го уровня бьют второго, с 9-го — третьего). Зеркало
    // applyCleaveSplash: рикошет — от behavior.splash или перка SKILL_SPLASH_LEVEL.
    const hits = b.aoe ? 0 : ((b.splash || lv >= SKILL_SPLASH_LEVEL) ? (lv >= SKILL_SPLASH2_LEVEL ? 3 : 2) : 1);
    const key = b.aoe ? (b.extraAttack ? 'dmgAllTwice' : 'dmgAll')
      : hits === 3 ? 'dmgThree'
        : hits === 2 ? 'dmgSplash'
          : b.preferLowHp ? 'dmgLow' : 'dmgOne';
    let s = t(`skillText.${key}`, { v: grow(st.damagePct, stN?.damagePct) });
    if (enemy.length) s += `${t('skillText.and')}${joinList(enemy, t)}`;
    lines.push(`${s}.`);
  } else if (enemy.length) {
    lines.push(`${t('skillText.applies', { list: joinList(enemy, t) })}.`);
  }
  if (b.revive) {
    lines.push(`${t('skillText.revive', { n: Math.round(Math.min(0.9, Number(b.revive) || 0) * 100) })}.`);
  }
  if (st.healPct > 0) {
    lines.push(`${t(b.teamHeal ? 'skillText.healAll' : 'skillText.healLow', { v: grow(st.healPct, stN?.healPct) })}.`);
  }

  // Баффы союзникам. Крепость: −10% урона × сила статуса, потолок 30%
  // (combat-engine: fortifyMit = min(0.30, 0.10 × pow)).
  const who = buffScope(skill, role, b);
  const ally = [];
  if (bf.shield) ally.push(t('skillText.shield', { v: val(bf, bfN, 'shield') }));
  if (bf.buffAtk) ally.push(t('skillText.buffAtk', { v: val(bf, bfN, 'buffAtk') }));
  if (bf.buffCrit) ally.push(t('skillText.buffCrit', { v: val(bf, bfN, 'buffCrit') }));
  if (bf.buffEvasion) ally.push(t('skillText.buffEvasion', { v: val(bf, bfN, 'buffEvasion') }));
  if (bf.regen) ally.push(t('skillText.regen', { v: val(bf, bfN, 'regen') }));
  if (bf.haste) ally.push(t('skillText.haste', { v: val(bf, bfN, 'haste') }));
  if (b.fortify) {
    const f = (l) => Math.min(30, Math.round(10 * skillLevelScale({ level: l }, SKILL_STEP_HERO)));
    ally.push(t('skillText.fortify', { v: grow(f(lv), next ? f(next) : null, (x) => `−${fmtPct(x)}`) }));
  }
  if (b.immune) ally.push(t('skillText.immune'));
  if (ally.length) lines.push(`${t(`skillText.give.${who}`, { list: joinList(ally, t), turns: durText })}.`);
  if (b.cleanse) lines.push(`${t(`skillText.cleanse.${who}`)}.`);
  if (b.taunt) lines.push(`${t('skillText.taunt', { turns: durText })}.`);
  return lines;
}

function describePassive(skill, { t, locale, role }) {
  const b = inferSkillBehavior(skill);
  const lv = Math.max(0, Number(skill?.level) || 0);
  const next = lv < SKILL_MAX_LEVEL ? lv + 1 : null;
  const pow = (l) => skillLevelScale({ level: l }, PASSIVE_LEVEL_STEP);
  // Две способности (решение владельца): своя прибавка и бонус через
  // командира. Танк и саппорт дают свою прибавку всему отряду, а вторую
  // характеристику — себе и командиру; атакер и маг — себе, а отряду только
  // когда герой командир. Зеркало applyPassives/applyCommanderAura в бою.
  const lines = [];
  const own = PASSIVE_STATS.find((k) => Number(b[k]) > 0);
  if (!own) return lines;
  const r = String(role || '').toLowerCase();
  const base = Number(b[own]) * 100;
  const pct = (share) => grow(base * share * pow(lv), next ? base * share * pow(next) : null);
  const ownKey = SUPPORT_ROLES.has(r) ? 'skillText.passiveTeam' : 'skillText.passiveSelf';
  lines.push(`${t(ownKey, { stat: t(`skillText.stat.${own}`), v: pct(1) })}.`);
  if (b.leaderStat) {
    const stat = t(`skillText.stat.${b.leaderStat}`);
    lines.push(COMMANDER_ROLES.has(r)
      ? `${t('skillText.leaderCommander', { stat, v: pct(LEADERSHIP.commanderShare) })}.`
      : `${t('skillText.leaderSupport', { stat, v: pct(LEADERSHIP.followerShare) })}.`);
  }
  return lines;
}

/**
 * Строки описания навыка на текущем уровне (с приростом до следующего).
 * @returns {string[]}
 */
export function describeSkill(skill, { t, locale = 'ru', role } = {}) {
  if (!skill || typeof t !== 'function') return [];
  const b = inferSkillBehavior(skill);
  return b.passive ? describePassive(skill, { t, locale, role }) : describeActive(skill, { t, locale, role });
}

/** Перезарядка для шапки окна: «КД: 4 хода». Пассивка — null. */
export function describeCooldown(skill, { t, locale = 'ru' } = {}) {
  if (!skill || skill.passive) return null;
  // Ульта (слот 3) заряжается яростью — вместо КД её цена в ярости.
  if (Number(skill.slot) === 3) return t('skillModal.rage', { n: ultRageCost(skill) });
  return t('skillModal.cd', { turns: turns(t, locale, skillCooldownAtLevel(skill)) });
}

/**
 * Что добавит следующий уровень, кроме чисел в тексте: перк уровня (КД −1,
 * вторая/третья цель) или надбавка к урону, если перку негде сработать.
 */
export function describeNextPerk(skill, { t } = {}) {
  if (!skill || skill.passive || typeof t !== 'function') return null;
  const lv = Math.max(0, Number(skill.level) || 0);
  if (lv >= SKILL_MAX_LEVEL) return null;
  const next = lv + 1;
  const at = (l) => ({ ...skill, level: l });
  if (skillDeadPerkCount(at(next)) > skillDeadPerkCount(at(lv))) {
    return t('heroes.skillPerkDmgBonus', { n: Math.round(DEAD_PERK_DAMAGE_BONUS * 100) });
  }
  if ((next === SKILL_COOLDOWN_LEVEL || next === SKILL_COOLDOWN2_LEVEL) && Number(skill.slot) === 3) {
    const from = ultRageCost(at(lv));
    const to = ultRageCost(at(next));
    return to < from ? t('heroes.skillPerkRage', { from, to }) : null;
  }
  if (next === SKILL_COOLDOWN_LEVEL || next === SKILL_COOLDOWN2_LEVEL) {
    const from = skillCooldownAtLevel(at(lv));
    const to = skillCooldownAtLevel(at(next));
    return to < from ? t('heroes.skillPerkCooldown', { from, to }) : null;
  }
  const b = inferSkillBehavior(skill);
  const singleHit = Number(skill.damagePct || 0) > 0 && !b.aoe;
  // У навыка, который и так бьёт двоих (splash), «+вторая цель» пуста — этот
  // уровень мёртвый и уже ушёл в надбавку урона выше.
  if (singleHit && !b.splash && next === SKILL_SPLASH_LEVEL) return t('heroes.skillPerkSplash');
  if (singleHit && next === SKILL_SPLASH2_LEVEL) return t('heroes.skillPerkThirdTarget');
  return null;
}
