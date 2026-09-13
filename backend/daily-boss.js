/**
 * Ежедневный босс (1.8.1) — новая боевая механика (спека владельца).
 *
 * Модель:
 *  1. Каждый UTC-день — ДРУГОЙ босс из 5 башенных супербоссов
 *     (backend/pve-bosses.js, арт battle-stance уже есть). Ротация —
 *     dayOfYear % 5, одинакова для всех игроков.
 *  2. Пул боёв на игрока: user.dailyBoss = { date, bossId, battles, regenAt }.
 *     Максимум DAILY_BOSS_MAX_BATTLES боёв, восстановление +1 бой за
 *     DAILY_BOSS_REGEN_MS (12 минут) — подход battle-energy pool
 *     (makeEnergyPool), только состояние живёт внутри dailyBoss-объекта,
 *     а пул сбрасывается при смене UTC-даты (новый день = новый босс).
 *  3. Босс СИЛЬНЫЙ: команда босса — один юнит из шаблона pve-bosses,
 *     масштабированный от мощи отряда игрока × DAILY_BOSS_POWER_MULT (1.2).
 *     Формула масштаба (buildDailyBossTeam):
 *       statMult = (Σ всех статов отряда × 1.2) / Σ базовых статов шаблона
 *       stats[k] = template.base[k] × statMult   (архетип босса сохраняется:
 *                                                 у мага высокий int и т.д.)
 *       maxHp    = Σ maxHp отряда × 1.2
 *     Т.е. босс ОДИН несёт 120% суммарных статов и HP всего отряда — как
 *     единая цель он заметно сильнее отряда игрока. Матриарх — контроль-босс:
 *     её атакующие статы (str/int) занижены ×0.5, как в башне (offenseMult в
 *     buildSuperMonsterTeam), чтобы механики anti-heal/замедления давили без
 *     вайп-стены.
 *  4. Бой честный: детерминированный seed от requestId (воспроизводим при
 *     conflict-retry, аудируем по battleLogHash) — как гильд-босс/война.
 *  5. Награды (решение владельца):
 *     — за БОЙ (любой исход): золото по тиру этажа данжа игрока
 *       (dungeonGoldForFloor по pveTier, лестница 1.7.0) + пыль ×3;
 *     — за ПОБЕДУ: кристаллы ×3 (через capRewardCrystals — дневной кап 500),
 *       шанс 10% карта призыва (+1 summonCards), шанс 25% железный сундук.
 *     Броски дропа детерминированы тем же seed (rollDailyBossDrops) — replay
 *     и CAS-retry дают тот же дроп. Стрик/дневные квесты босс НЕ трогает
 *     (нет questProgress — осознанно, чтобы не размывать экономику квестов).
 */
const { SUPER_MONSTER_TEMPLATES } = require('./pve-bosses');
const { bossStanceImage } = require('./pve-monsters');
const { battleRounds } = require('./pvp-pace');

// Порядок ротации = ключи этажей SUPER_MONSTER_TEMPLATES по возрастанию:
// boss_gravemaw_colossus → boss_bloodroot_matriarch → boss_abyssal_chain_tyrant
// → boss_frosthorn_behemoth → boss_stormscale_devourer.
const DAILY_BOSS_FLOORS = [10, 20, 30, 40, 50];

const DAILY_BOSS_MAX_BATTLES = 5;
const DAILY_BOSS_REGEN_MS = 12 * 60 * 1000; // +1 бой каждые 12 минут
const DAILY_BOSS_POWER_MULT = 1.2; // масштаб от мощи отряда игрока

const DAILY_BOSS_DUST = 3; // пыль за бой (любой исход)
const DAILY_BOSS_WIN_CRYSTALS = 3; // алмазы за победу (через дневной кап)
const DAILY_BOSS_SUMMON_CARD_CHANCE = 0.10; // 10% карта призыва за победу
const DAILY_BOSS_CHEST_CHANCE = 0.25; // 25% железный сундук за победу
const DAILY_BOSS_CHEST_ID = 'iron';

// ── Ротация босса дня ──
function utcDateKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

// День года в UTC (1..366) — единый для всех игроков/инстансов.
function dayOfYear(now = Date.now()) {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  return Math.floor((d.getTime() - start) / 86400000);
}

function dailyBossTemplateId(now = Date.now()) {
  const floor = DAILY_BOSS_FLOORS[dayOfYear(now) % DAILY_BOSS_FLOORS.length];
  return SUPER_MONSTER_TEMPLATES[floor].templateId;
}

// Публичная карточка босса дня (имя — русский фолбэк, как у башни).
function dailyBossInfo(now = Date.now()) {
  const templateId = dailyBossTemplateId(now);
  const def = Object.values(SUPER_MONSTER_TEMPLATES).find((t) => t.templateId === templateId);
  return {
    date: utcDateKey(now),
    bossId: templateId,
    name: def.name,
    // nameKey — ключ i18n (monster.name.*); name — русский фолбэк.
    nameKey: def.nameKey || null,
    element: def.element,
    role: def.role,
    image: bossStanceImage(templateId),
  };
}

// ── Пул боёв (5 макс + реген 1/12 мин, сброс в новый UTC-день) ──
function ensureDailyBossState(user, now = Date.now()) {
  const date = utcDateKey(now);
  const bossId = dailyBossTemplateId(now);
  const st = user.dailyBoss;
  if (!st || st.date !== date) {
    // Новый день: новый босс, пул полный. Купленного/переносного запаса нет.
    user.dailyBoss = { date, bossId, battles: DAILY_BOSS_MAX_BATTLES, regenAt: now };
    return user.dailyBoss;
  }
  if (typeof st.battles !== 'number') st.battles = DAILY_BOSS_MAX_BATTLES;
  // Запас не бывает выше капа (покупки боёв нет) — реген стоит на капе,
  // якорь regenAt при этом не двигаем (как makeEnergyPool).
  if (st.battles < DAILY_BOSS_MAX_BATTLES) {
    const regen = Math.floor((now - (st.regenAt || now)) / DAILY_BOSS_REGEN_MS);
    if (regen > 0) {
      st.battles = Math.min(DAILY_BOSS_MAX_BATTLES, st.battles + regen);
      st.regenAt = (st.regenAt || now) + regen * DAILY_BOSS_REGEN_MS;
    }
  }
  return st;
}

function msUntilNextRegen(user, now = Date.now()) {
  const st = ensureDailyBossState(user, now);
  if (st.battles >= DAILY_BOSS_MAX_BATTLES) return 0;
  return Math.max(0, DAILY_BOSS_REGEN_MS - (now - (st.regenAt || now)));
}

function spendDailyBossBattle(user, now = Date.now()) {
  const st = ensureDailyBossState(user, now);
  if (st.battles <= 0) return false;
  // Трата с полного пула запускает отсчёт регенa заново (как energy pool).
  if (st.battles >= DAILY_BOSS_MAX_BATTLES) st.regenAt = now;
  st.battles -= 1;
  return true;
}

function dailyBossPublicState(user, now = Date.now()) {
  const st = ensureDailyBossState(user, now);
  return {
    battles: st.battles,
    max: DAILY_BOSS_MAX_BATTLES,
    regenMs: DAILY_BOSS_REGEN_MS,
    msUntilNext: msUntilNextRegen(user, now),
  };
}

// ── Команда босса: шаблон × мощь отряда игрока × 1.2 ──
// playerTeam — собранный боевой отряд (buildPlayerBattleTeam, со всеми
// бонусами): босс масштабируется от РЕАЛЬНОЙ силы, с которой игрок зашёл в бой.
const STAT_KEYS = ['str', 'int', 'sta', 'agi', 'acc'];
const SKILL_DAMAGE_PCT = { 1: 150, 2: 85, 3: 180, 4: 255 };
const SKILL_COOLDOWN = { 1: 3, 2: 4, 3: 5, 4: 0 };

function buildDailyBossTeam(templateId, playerTeam, { mult = DAILY_BOSS_POWER_MULT } = {}) {
  const def = Object.values(SUPER_MONSTER_TEMPLATES).find((t) => t.templateId === templateId)
    || SUPER_MONSTER_TEMPLATES[DAILY_BOSS_FLOORS[0]];
  const team = (playerTeam || []).filter(Boolean);
  const playerStats = { str: 0, int: 0, sta: 0, agi: 0, acc: 0 };
  let playerHp = 0;
  let levelSum = 0;
  for (const h of team) {
    for (const k of STAT_KEYS) playerStats[k] += Number(h.stats?.[k]) || 0;
    playerHp += Number(h.maxHp) || 0;
    levelSum += Number(h.level) || 1;
  }
  const playerStatTotal = STAT_KEYS.reduce((s, k) => s + playerStats[k], 0);
  const baseTotal = STAT_KEYS.reduce((s, k) => s + def.base[k], 0);
  // Матриарх — контроль-босс: сырой урон занижен (как offenseMult в башне).
  const offenseMult = def.templateId === 'boss_bloodroot_matriarch' ? 0.5 : 1;
  const statMult = baseTotal > 0 ? (playerStatTotal * mult) / baseTotal : mult;
  const stats = {
    str: Math.max(1, Math.round(def.base.str * statMult * offenseMult)),
    int: Math.max(1, Math.round(def.base.int * statMult * offenseMult)),
    sta: Math.max(1, Math.round(def.base.sta * statMult)),
    agi: Math.max(1, Math.round(def.base.agi * statMult)),
    acc: Math.max(1, Math.round(def.base.acc * statMult)),
  };
  const level = Math.max(1, Math.round(levelSum / Math.max(1, team.length)));
  const skillLvl = Math.min(40, Math.max(1, Math.floor(level / 2)));
  return [{
    templateId: def.templateId,
    monsterId: def.templateId,
    unitType: 'monster',
    name: def.name,
    nameKey: def.nameKey || null,
    element: def.element,
    level,
    stats,
    maxHp: Math.max(1, Math.round(playerHp * mult)),
    role: def.role,
    isBoss: true,
    image: bossStanceImage(def.templateId),
    skills: def.skills.map((s) => ({
      ...s,
      damagePct: s.damagePct ?? SKILL_DAMAGE_PCT[s.slot] ?? 140,
      healPct: s.healPct ?? 0,
      cooldown: s.cooldown ?? SKILL_COOLDOWN[s.slot] ?? 3,
      level: s.unlockLevel <= skillLvl ? skillLvl : 0,
    })),
  }];
}

/**
 * Сила и запас HP босса — по ПРОБНОМУ БОЮ этого отряда (решение владельца
 * 13.09 после аудита).
 *
 * buildDailyBossTeam берёт сумму сырых статов отряда и не видит вещей, крита,
 * урона, защиты и навыков: замер — средний и тяжёлый тир побеждали в 96–100%
 * боёв за 2–3 раунда, свежий в 72–99%. Здесь, как у темпа арены, босс меряется
 * боем: пробный бой (probeRounds) даёт урон отряда по боссу за раунд и потерю
 * HP отряда за раунд (за вычетом лечения). Запас HP босса ставится так, чтобы
 * отряд снимал его за killRounds, атака (str/int) — так, чтобы отряд жил в
 * surviveRatio раз дольше. surviveRatio откалиброван замером на 70–80% побед.
 * Архетип босса (соотношение статов, навыки) сохраняется. Проба детерминирована
 * сидом боя.
 */
const DAILY_BOSS_PACE = {
  probeRounds: 6,
  killRounds: 12,
  // Замер 13.09 (24 отряда × 5 боссов × 3 сида на тир): 1.3 → 46–76% побед,
  // 1.6 → 61–79%, 2.0 → 67–85% (среднее ~76%), бой 10–12 раундов у всех тиров.
  surviveRatio: 2.0,
  hpMult: [0.3, 80],
  offense: [0.25, 10],
};

/** Урон и лечение, пришедшие стороне side за бой (по логу). */
function sideFlow(log, side) {
  let dmg = 0;
  let heal = 0;
  for (const e of log || []) {
    if (e.targetSide !== side) continue;
    const d = Number(e.damage) || 0;
    if (d > 0) dmg += d; else heal -= d;
  }
  return { dmg, heal };
}

const clampTo = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));

function calibrateDailyBossTeam(playerTeam, bossTeam, { seed = 'daily-boss', simulate } = {}) {
  const boss = bossTeam?.[0];
  const team = (playerTeam || []).filter(Boolean);
  if (typeof simulate !== 'function' || !boss || !team.length || !(boss.maxHp > 0)) return bossTeam;
  const P = DAILY_BOSS_PACE;
  const teamHp = team.reduce((s, h) => s + (Number(h.maxHp) || 0), 0);
  const probeOf = (hpMult, tag) => {
    const probe = simulate(team, [{ ...boss, maxHp: Math.max(1, Math.round(boss.maxHp * hpMult)) }], null,
      { seed: `${seed}-probe${tag}`, maxRounds: P.probeRounds });
    const rounds = Math.max(1, battleRounds(probe));
    const toBoss = sideFlow(probe.log, 'B');
    const toTeam = sideFlow(probe.log, 'A');
    return {
      killed: toBoss.dmg >= boss.maxHp * hpMult * 0.99,
      dps: Math.max(1, (toBoss.dmg - toBoss.heal) / rounds),
      loss: Math.max(teamHp * 0.002, (toTeam.dmg - toTeam.heal) / rounds),
    };
  };
  let m = probeOf(1, '');
  let hpMult = clampTo((m.dps * P.killRounds) / boss.maxHp, P.hpMult);
  // Босс пал в пробе — урон отряда занижен (перебор последнего удара, пустые
  // раунды): следующая проба на уже поднятом запасе меряет честнее (замер:
  // тяжёлый отряд после одной пробы снимал босса за 8–9 раундов вместо 12).
  for (let pass = 2; m.killed && pass <= 3; pass += 1) {
    m = probeOf(hpMult, String(pass));
    hpMult = clampTo((m.dps * P.killRounds) / boss.maxHp, P.hpMult);
  }
  const offense = clampTo((teamHp / m.loss) / (P.killRounds * P.surviveRatio), P.offense);
  const stats = { ...boss.stats };
  for (const k of ['str', 'int']) stats[k] = Math.max(1, Math.round((Number(stats[k]) || 0) * offense));
  return [{
    ...boss,
    stats,
    maxHp: Math.max(1, Math.round(boss.maxHp * hpMult)),
    pace: { hpMult: Math.round(hpMult * 100) / 100, offense: Math.round(offense * 100) / 100 },
  }, ...bossTeam.slice(1)];
}

// ── Детерминированные броски дропа (по seed = requestId боя) ──
// FNV-хэш как у pickTwoMapResources: replay/CAS-retry даёт тот же дроп.
function rollDailyBossDrops(seedStr) {
  let h = 2166136261;
  const s = String(seedStr || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const cardRoll = Math.abs(h) % 10000 / 10000;
  const chestRoll = Math.abs(Math.imul(h ^ 0x9e3779b9, 2654435761)) % 10000 / 10000;
  return {
    summonCard: cardRoll < DAILY_BOSS_SUMMON_CARD_CHANCE,
    chest: chestRoll < DAILY_BOSS_CHEST_CHANCE,
    cardRoll,
    chestRoll,
  };
}

module.exports = {
  DAILY_BOSS_PACE,
  calibrateDailyBossTeam,
  DAILY_BOSS_FLOORS,
  DAILY_BOSS_MAX_BATTLES,
  DAILY_BOSS_REGEN_MS,
  DAILY_BOSS_POWER_MULT,
  DAILY_BOSS_DUST,
  DAILY_BOSS_WIN_CRYSTALS,
  DAILY_BOSS_SUMMON_CARD_CHANCE,
  DAILY_BOSS_CHEST_CHANCE,
  DAILY_BOSS_CHEST_ID,
  utcDateKey,
  dayOfYear,
  dailyBossTemplateId,
  dailyBossInfo,
  ensureDailyBossState,
  msUntilNextRegen,
  spendDailyBossBattle,
  dailyBossPublicState,
  buildDailyBossTeam,
  rollDailyBossDrops,
};
