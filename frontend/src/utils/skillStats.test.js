import { describe, it, expect } from 'vitest';
import {
  skillStatChips, skillCcChips, skillLevelScale, skillEffectBonusPct, skillNextLevelGainPct,
  skillNextLevelHint, skillCombatStats, effectiveSkillDamage,
  SKILL_MAX_LEVEL, SKILL_STEP_HERO, SKILL_DAMAGE_CAP_PCT, skillBuffChips,
} from './skillStats';

// Жалоба владельца: «улучшил навык до 3, а там нет процентов — ничего не
// поменялось». Речь про навыки контроля (Widow's Web: замедление, без урона):
// на карточке были только «1 ход» и «КД 3», и апгрейд не менял ни одного числа.
// С 1.9.60 у контроля — конкретные числа: сила эффекта или длительность в ходах.
const webSkill = (level) => ({
  slot: 1, name: "Widow's Web", desc: 'Binds an enemy with sticky web, reducing SPD for 1 turn.',
  durationTurns: 1, cooldown: 3, level,
});

const dmgSkill = (level) => ({
  slot: 3, name: 'Brood Bite', desc: 'Poison + SPD down on two foes.',
  damagePct: 1030, durationTurns: 2, cooldown: 3, level,
});

// Чистый бафф без контроля и без урона/хила — общий чип «Эффект +N%».
const buffSkill = (level) => ({
  slot: 2, name: 'Warm Light', desc: 'Blesses the party with warm light.',
  durationTurns: 2, cooldown: 3, level,
});

const stunSkill = (level) => ({
  slot: 2, name: 'Test Stun', desc: 'Hits one enemy.',
  damagePct: 150, durationTurns: 1, cooldown: 2, level, behavior: { stun: true },
});

const silenceSkill = (level) => ({
  slot: 3, name: 'Test Silence', desc: 'Utility.',
  durationTurns: 2, cooldown: 3, level, behavior: { silence: true },
});

const antiHealSkill = (level) => ({
  slot: 3, name: 'Test Hex', desc: 'Utility.',
  durationTurns: 2, cooldown: 3, level, behavior: { antiHeal: true },
});

const chipKeys = (skill) => skillStatChips(skill).map((c) => c.key);
const chip = (skill, key) => skillStatChips(skill).find((c) => c.key === key);

describe('карточка навыка: контроль с числами (1.9.60)', () => {
  it('у замедления виден процент, который растёт с уровнем', () => {
    expect(chipKeys(webSkill(0))).toContain('slow');
    expect(chip(webSkill(0), 'slow').value).toBe(18); // −18% скорости на 0 ур
    // b — 10-й уровень: 18 × 3.4 × 1.3 = 80. Навык без урона, у пустых перков
    // (7-й в полу перезарядки 3, «+цель» 5-го и 9-го) +10% силы каждый —
    // как в бою (deadPerkEffectMult, 13.09).
    expect(chip(webSkill(0), 'slow').labelParams).toEqual({ a: 18, b: 80 });
    expect(chip(webSkill(0), 'slow').labelKey).toBe('skillChip.slowPct');
    expect(chip(webSkill(5), 'slow').value).toBe(48); // 18 × 2.4 × 1.1 на 5 ур (пустая «+цель»)
    // Пятый больше не потолок — «Max»-подпись теперь у десятого.
    expect(chip(webSkill(10), 'slow').labelKey).toBe('skillChip.slowPctMax');
  });

  it('каждый уровень двигает число: нечётные 3/5/7/9 — на пол-ступени', () => {
    // 2026-09-12 (решение владельца: «навыки каждый уровень должен повышаться»):
    // все одиннадцать уровней (0–10) дают разное число, нечётный — ровно
    // посередине между соседними силовыми. Перки 3/5/7/9 остаются сверху.
    const seen = new Set();
    for (let lv = 0; lv <= SKILL_MAX_LEVEL; lv += 1) seen.add(chip(webSkill(lv), 'slow').value);
    expect(seen.size).toBe(SKILL_MAX_LEVEL + 1);
    for (const lv of [3, 5, 7, 9]) {
      const v = chip(webSkill(lv), 'slow').value;
      expect(v).toBeGreaterThan(chip(webSkill(lv - 1), 'slow').value);
      expect(v).toBeLessThan(chip(webSkill(lv + 1), 'slow').value);
    }
  });

  it('общий чип «Эффект» остаётся только навыкам без конкретных чисел', () => {
    expect(chipKeys(webSkill(0))).not.toContain('effect'); // есть чип slow
    expect(chipKeys(buffSkill(0))).toContain('effect');
    expect(chip(buffSkill(3), 'effect').value).toBeGreaterThan(0);
  });

  it('стан показывает длительность в ходах: 1 → 2 на 5 уровне', () => {
    const cur = chip(stunSkill(0), 'stun');
    expect(cur.labelParams).toEqual({ a: 1, b: 2 });
    expect(cur.labelKey).toBe('skillChip.stunTurns');
    const maxed = chip(stunSkill(5), 'stun');
    expect(maxed.labelParams).toEqual({ a: 2, b: 2 });
    expect(maxed.labelKey).toBe('skillChip.stunTurnsMax');
  });

  it('молчание растёт в длительности: 2 → 3 хода', () => {
    expect(chip(silenceSkill(0), 'silence').labelParams).toEqual({ a: 2, b: 3 });
  });

  // 13.09: у героя игрока плавный пол вместо жёстких −85% (combat/statuses.js
  // healCutOf) — на максимуме лечение режется сильнее, но не до нуля.
  it('анти-хил растёт в силе: −55% → −99% лечения', () => {
    // Сила 10-го уровня 3.4 × 1.3 (три пустых перка) → лечение ×0.013.
    expect(chip(antiHealSkill(0), 'antiHeal').labelParams).toEqual({ a: 55, b: 99 });
  });

  it('плашка mark/antiHeal не дублируется поверх числового чипа', () => {
    const keys = chipKeys(antiHealSkill(0));
    expect(keys.filter((k) => k === 'antiHeal')).toHaveLength(1);
  });
});

describe('карточка навыка: урон без потолка (2.0.19)', () => {
  it('крупный процент показывается целиком, без пометки «макс»', () => {
    // Brood Bite 1030%: раньше бой зажимал его до 450%, и карточка показывала
    // урезанное число. Потолок снят — обещанное и нанесённое совпали.
    const c = chip(dmgSkill(0), 'dmg');
    expect(c.value).toBe(1030);
    expect(c.labelKey).toBe('skillChip.dmgPct');
    expect(chip(dmgSkill(5), 'dmg').value).toBe(2472); // 1030% × 2.4 (5-й — пол-ступени, 2026-09-12)
    expect(SKILL_DAMAGE_CAP_PCT).toBe(Infinity);
  });

  it('урон навыка растёт от уровня и после клампа', () => {
    const base = chip(dmgSkill(0), 'dmg').value;
    const maxed = chip(dmgSkill(5), 'dmg').value;
    expect(maxed).toBeGreaterThan(base * 1.3);
  });

  it('незажатый урон — без пометки', () => {
    const plain = { ...dmgSkill(0), damagePct: 200 };
    expect(chip(plain, 'dmg').labelKey).toBe('skillChip.dmgPct');
    expect(chip(plain, 'dmg').value).toBe(200);
  });

  it('эффективный урон: процент навыка × шкала уровня, как в бою', () => {
    // Атака 1000: 1030% идёт целиком, на 5 ур ×10.3 × 2.4 = ×24.72.
    expect(effectiveSkillDamage(dmgSkill(0), 1000)).toBe(10300);
    expect(effectiveSkillDamage(dmgSkill(5), 1000)).toBe(24720);
  });

  it('зажатых навыков больше нет — пометка «макс» не ставится никому', () => {
    expect(skillCombatStats(dmgSkill(0)).damageCapped).toBe(false);
    expect(skillCombatStats({ damagePct: 300, level: 0 }).damageCapped).toBe(false);
  });

  it('длительность и КД остаются на месте', () => {
    expect(chipKeys(webSkill(2))).toEqual(expect.arrayContaining(['dur', 'cd']));
  });
});

describe('прирост за уровень', () => {
  it('максимальный уровень даёт +240% (2.1.x): урон растёт и за пятым', () => {
    // Силовых ступеней шесть (уровни 1, 2, 4, 6, 8, 10). Раньше их было три, и
    // с 4-го уровня процент замирал — уровни 6–10 покупались впустую.
    expect(skillLevelScale({ level: SKILL_MAX_LEVEL })).toBeCloseTo(1 + SKILL_STEP_HERO * 6, 5);
    expect(skillEffectBonusPct({ level: SKILL_MAX_LEVEL })).toBe(240);
  });

  it('кнопка улучшения показывает прирост следующего уровня', () => {
    expect(skillNextLevelGainPct({ level: 0 })).toBe(40);
    // 2026-09-12: пятый уровень даёт пол-ступени (+20%) сверх второй цели и пробития.
    expect(skillNextLevelGainPct({ level: 4 })).toBe(20);
    expect(skillNextLevelGainPct({ level: SKILL_MAX_LEVEL })).toBe(0);
  });

  it('для навыков с числами подсказка — процент силы', () => {
    expect(skillNextLevelHint(dmgSkill(0))).toEqual({ kind: 'pct', n: 40 });
    expect(skillNextLevelHint(webSkill(0))).toEqual({ kind: 'pct', n: 40 });
  });

  it('для чистого контроля длительности подсказка — ходы, и только когда они растут', () => {
    // Молчание 2 хода: ур.1 → round(2×1.1)=2 (без прироста), ур.3 → 3 хода.
    expect(skillNextLevelHint(silenceSkill(0))).toBeNull();
    expect(skillNextLevelHint(silenceSkill(2))).toEqual({ kind: 'turns', n: 1 });
    expect(skillNextLevelHint(silenceSkill(SKILL_MAX_LEVEL))).toBeNull();
  });
});

// 2.0.4 (просьба игрока): «хотелось бы видеть всё в процентах — сколько
// скорости даёт навык». У баффов на карточке не было НИ ОДНОГО числа, кроме
// урона и КД: «Huge SPD spike for 1 turn» не отвечает, что делает навык и
// стоит ли его качать. Проценты ниже — зеркало combat-engine.js; если формулы
// боя поменяются, эти тесты обязаны покраснеть.
describe('чипы баффов — числа как в бою', () => {
  const chip = (skill, key) => skillBuffChips(skill).find((c) => c.key === key);

  it('атака: +18% на 0 уровне, растёт со шкалой навыка', () => {
    // 2026-09-13: бафф атаки поднят до жанра (+18%×сила, было +8%).
    const c0 = chip({ name: 'Blood Frenzy', level: 0 }, 'buffAtk');
    expect(c0.value).toBe(18);           // 18 × pow(1.0)
    // Навыки ниже — без урона и без перезарядки: перки 3/7 («−1 ход») и 5/9
    // («+цель») пустые и платят +10% силы каждый (deadPerkEffectMult, 13.09).
    const c5 = chip({ name: 'Blood Frenzy', level: 5 }, 'buffAtk');
    expect(c5.value).toBe(52);           // 18 × 2.4 × 1.2 = 51.8 → 52
    expect(c0.valueMax).toBe(86);        // 10-й уровень: 18 × 3.4 × 1.4 = 85.7 → 86
  });

  it('крит: +10% → +29%', () => {
    expect(chip({ name: 'Ash Brand', level: 0 }, 'buffCrit').value).toBe(10);
    expect(chip({ name: 'Ash Brand', level: 5 }, 'buffCrit').value).toBe(29);
  });

  it('уклонение: +8% → +23%', () => {
    expect(chip({ name: 'Veil Riposte', level: 0 }, 'buffEvasion').value).toBe(8);
    expect(chip({ name: 'Veil Riposte', level: 5 }, 'buffEvasion').value).toBe(23);
  });

  it('навык с реальной перезарядкой 3: на 5-м пуст только «+цель»', () => {
    const c = chip({ name: 'Blood Frenzy', level: 5, cooldown: 3 }, 'buffAtk');
    expect(c.value).toBe(48);            // 18 × 2.4 × 1.1 = 47.5 → 48
  });

  // 2026-09-13 («вложения без стен»): щит героя игрока — запас HP носителя,
  // 10% за единицу силы (backend/combat/statuses.js SHIELD_POOL_PER_POWER),
  // а не процент в бюджете защиты: растёт с уровнем полностью.
  it('щит — запас HP, растёт с уровнем без потолка', () => {
    const c = chip({ name: 'Iron Vein', level: 5 }, 'shield');
    expect(c.value).toBe(29);            // 10 × 2.4 × 1.2 = 28.8% HP (два пустых перка)
    expect(c.valueMax).toBe(48);         // 10 × 3.4 × 1.4 = 47.6% HP (четыре)
  });

  it('щит и «защита» дают ОДИН чип — в бою это один статус shield', () => {
    const chips = skillBuffChips({ name: 'Bone Crush', desc: 'Raises DEF and shields the ally', level: 0 });
    expect(chips.filter((c) => c.key === 'shield').length).toBe(1);
  });

  it('каталожный навык без описания опознаётся по имени (LEGACY)', () => {
    // «Seduction Feint» из жалобы игрока: описание про DEF/ACC врага, а бой
    // вешает щит на себя — определять по тексту нельзя.
    expect(chip({ name: 'Seduction Feint', level: 0 }, 'shield')).toBeTruthy();
  });

  it('у навыка без баффов чипов нет', () => {
    expect(skillBuffChips({ name: 'Просто удар', desc: 'Бьёт врага', damagePct: 200 })).toEqual([]);
  });

  it('чипы баффов попадают на карточку навыка', () => {
    const keys = skillStatChips({ name: 'Veil Riposte', desc: 'Counter stance that raises evasion.', damagePct: 180, cooldown: 3, level: 0 })
      .map((c) => c.key);
    expect(keys).toContain('buffEvasion');
    expect(keys).toContain('dmg');
    expect(keys).toContain('cd');
  });

  // 2.0.5: раньше этот навык не давал в бою НИЧЕГО, кроме урона — статуса
  // скорости в движке не было, и карточка честно молчала. Теперь ускорение
  // существует (combat-engine: очередь хода считается от agi), и процент на
  // карточке — тот самый, что применяет бой.
  it('обещанный в описании SPD стал настоящим процентом', () => {
    const chips = skillStatChips({ name: 'Hellblade Rush', desc: 'Huge SPD spike for 1 turn', damagePct: 316, cooldown: 4, level: 0 });
    const haste = chips.find((c) => c.key === 'haste');
    expect(haste.value).toBe(18);       // +18% к скорости — столько же, сколько отнимает slow
    expect(haste.valueMax).toBe(61);    // на 10 уровне навыка: 18 × 3.4
    expect(chips.map((c) => c.key)).toEqual(['dmg', 'haste', 'cd']);
  });

  it('«average speed» в описании билда процентом не становится', () => {
    const keys = skillStatChips({
      name: 'Hellsplitter',
      desc: 'Deals heavy damage to all enemies and applies burn. Massive area damage and burn pressure; expensive ultimate, average speed.',
      damagePct: 400, cooldown: 5, level: 0,
    }).map((c) => c.key);
    expect(keys).not.toContain('haste');
  });

  it('«lowers enemy SPD» опознаётся как замедление', () => {
    const chips = skillStatChips({ name: 'Icebrand Strike', desc: 'Cold damage that lowers enemy SPD.', damagePct: 200, cooldown: 3, level: 0 });
    expect(chips.find((c) => c.key === 'slow').value).toBe(18);
  });

  it('чипы баффов вытесняют бессодержательный «Эффект +N%»', () => {
    const keys = skillStatChips({ name: 'Hunter Focus', damagePct: 0, healPct: 0, level: 3 }).map((c) => c.key);
    expect(keys).toContain('buffAtk');
    expect(keys).not.toContain('effect');
  });
});

// Пассивные навыки (2.0.10). Карточка обязана показывать то, что применяет бой,
// а общий разбор ориентируется на ТЕКСТ: «Widow's Vigil» с описанием про защиту
// получал чип «Щит −15% урона», хотя щита нет — есть постоянные +10% защиты.
describe('пассивные навыки', () => {
  const vigil = {
    slot: 4, name: "Widow's Vigil", passive: true, level: 5,
    desc: 'ПАССИВНО: холод вдовы бережёт хозяйку — +12% к атаке и +10% к защите на весь бой.',
    damagePct: 0, cooldown: 0,
    behavior: { passive: true, passiveAtk: 0.12, passiveDef: 0.1 },
  };

  it('показывает проценты из behavior, а не выдуманные по описанию', () => {
    const keys = skillStatChips(vigil).map((c) => c.key);
    expect(keys).toEqual(['passiveAtk', 'passiveDef', 'passive']);
    // Уровень навыка усиливает пассивку шагом 15% за уровень: на 5-м база 12%
    // читается как 21%, база 10% — как 18%. Шаг крупнее, чем у активных
    // умений: проценты пассивки малы, и +8% за уровень были незаметны.
    // Раньше здесь стояли голые числа из behavior, и прокачка за алмазы
    // выглядела так, будто ничего не меняет.
    const chips = skillStatChips(vigil);
    expect(chips[0].labelParams.n).toBe(21);
    expect(chips[1].labelParams.n).toBe(18);
  });

  it('на первом уровне показывает базовые проценты и запас роста', () => {
    const fresh = skillStatChips({ ...vigil, level: 0 });
    expect(fresh[0].labelParams.n).toBe(12);
    // Потолок навыков 10 (WIP 04.09): пассивка скейлится мягкой веткой до
    // 10-го уровня — запас роста 12% × (1 + 0.15×10) = 30% (было 21% при 5).
    expect(fresh[0].valueMax).toBe(30);
    expect(fresh[0].label).toContain('→');
  });

  it('не показывает КД: пассивка не тратит ход', () => {
    expect(skillStatChips(vigil).some((c) => c.key === 'cd')).toBe(false);
  });

  it('не приписывает щит из-за слова «защита» в описании', () => {
    expect(skillStatChips(vigil).some((c) => c.key === 'shield')).toBe(false);
  });

  it('обычные навыки идут прежним путём', () => {
    const keys = skillStatChips(dmgSkill(3)).map((c) => c.key);
    expect(keys).toContain('dmg');
    expect(keys).toContain('cd');
  });
});
