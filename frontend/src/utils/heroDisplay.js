// Зеркало backend/combat-scale.js — во сколько раз стойкость превращается в HP.
// Текущее значение 80 (2.1.x: удвоено по решению владельца; промежуточные
// 260/400/350 отменены в 2.0.20 — длительность боя даёт боевой множитель
// BATTLE_HP_MULT, а не карточный запас). Разойдётся с бэком — карточка соврёт.
export const HP_PER_STA = 80;
// Зеркало HERO_STAT_SCALE из backend/combat-scale.js — плоское слагаемое HP
// масштабируется вместе со статами (server.js heroMaxHp: sta×40 + 600×3).
export const HERO_STAT_SCALE = 3;

/** Отображаемое максимальное HP героя (с сервера, combatProfile или оценка по выносливости). */
export function heroMaxHpDisplay(hero) {
  if (!hero) return 0;
  const fromServer = Number(hero.maxHp);
  if (Number.isFinite(fromServer) && fromServer > 0) return Math.round(fromServer);
  const fromProfile = Number(hero.combatProfile?.hp);
  if (Number.isFinite(fromProfile) && fromProfile > 0) return Math.round(fromProfile);
  const sta = Number(hero.stats?.sta ?? hero.base?.sta ?? 10);
  // Запасной расчёт, когда сервер не прислал HP. Формула — зеркало
  // backend/combat-scale.js + server.js heroMaxHp (без бонуса казармы, он на
  // сервере): разойдётся — карточка соврёт про бой.
  return Math.round(sta * HP_PER_STA + 600 * HERO_STAT_SCALE);
}

export function formatHeroHp(value) {
  const n = Math.max(0, Math.round(Number(value) || 0));
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}K`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return String(n);
}

/** Display combat stats: HP / ATK / DEF / SPD / CRIT / INT */
// Крит показывается силой удара, а не шансом (2.0.11): шанс упирается в
// потолок уже к 20 уровню и всю игру стоит на месте, а сила крита растёт
// от точности, прокачки и снаряжения — по ней видно, что вложения работают.
export const COMBAT_STAT_ORDER = ['hp', 'atk', 'def', 'spd', 'critDmg', 'int'];

// Иконки — готовые арты (mastery / material), а не эмодзи. Пути начинаются с '/'
// → StatGlyph рендерит <img>, иначе — текст.
// Иконки — прозрачные vfx-глифы (mastery/res webp имеют чёрный фон → квадраты).
export const COMBAT_STAT_META = {
  hp:   { label: 'HP',   icon: '/images/vfx/effects/ic_heal.webp',      color: '#3dcf7a', max: 16000 },
  atk:  { label: 'ATK',  icon: '/images/vfx/effects/ic_atk_up.webp',    color: '#e88855', max: 550 },
  def:  { label: 'DEF',  icon: '/images/vfx/effects/ic_def_up.webp',    color: '#6aa8e0', max: 300 },
  spd:  { label: 'SPD',  icon: '/images/vfx/effects/ic_spd_up.webp',    color: '#e0b040', max: 160 },
  crit: { label: 'CRIT', icon: '/images/vfx/effects/ic_crit_up.webp',   color: '#c86bff', max: 30 },
  critDmg: { label: 'CRIT DMG', icon: '/images/vfx/effects/ic_crit_up.webp', color: '#c86bff', max: 4 },
  int:  { label: 'INT',  icon: '/images/materials/magic_essence.webp',  color: '#7ec8ff', max: 750 },
  // 2.1.x (просьба игроков): скорость атаки — шанс доп. удара после обычной
  // атаки; точность — крит, пробитие защиты и промахи врага по тебе; уклонение —
  // шанс увернуться от среднего героя той же редкости и уровня.
  atkSpd: { label: 'ATK SPD', icon: '⚡', color: '#e0b040', max: 60 },
  acc:    { label: 'ACC',     icon: '🎯', color: '#40c0e0', max: 750 },
  dodge:  { label: 'DODGE',   icon: '💨', color: '#9ad0ff', max: 45 },
};

/**
 * Resolve HP/ATK/DEF/SPD/CRIT/INT for UI.
 * Prefer combatProfile from catalog; fall back from legacy str/int/sta/agi/acc.
 */
export function resolveCombatProfile(hero) {
  if (!hero) {
    return { hp: 0, atk: 0, def: 0, spd: 0, crit: 0, critDmg: 0, int: 0 };
  }
  const cp = hero.combatProfile || {};
  const stats = hero.stats || hero.base || {};
  const str = Number(stats.str) || 0;
  const intFromStats = Number(stats.int) || 0;
  const sta = Number(stats.sta) || 0;
  const agi = Number(stats.agi) || 0;
  const acc = Number(stats.acc) || 0;
  const hasCp = cp.hp != null || cp.atk != null || cp.def != null || cp.spd != null;

  if (hasCp) {
    return {
      hp: Math.round(Number(hero.maxHp ?? cp.hp) || 0),
      atk: Math.round(Number(cp.atk) || 0),
      def: Math.round(Number(cp.def) || 0),
      // Реальное снижение урона (%) от вложений в защиту — приходит с сервера.
      mitigationPct: Math.round(Number(cp.mitigationPct) || 0),
      spd: Math.round(Number(cp.spd) || 0),
      crit: Math.round(Number(cp.crit) || 0),
      // Сила крита (множитель урона) — с 2.0.11 именно она стоит в карточке
      // вместо шанса: шанс упирается в потолок уже к 20 уровню, а множитель
      // продолжает расти от точности. Старые профили без поля — базовые ×1.8.
      critDmg: Number(cp.critDmg) || 1.8,
      // INT всегда из профиля или базовых статов — даже если старый combatProfile без int.
      int: Math.round(Number(cp.int != null ? cp.int : intFromStats) || 0),
      // Скорость атаки / точность / уклонение — готовыми с сервера (со снаряжением).
      // Нет поля — null: карточка не рисует ряд с выдуманными числами.
      atkSpd: cp.attackSpeedPct != null ? Number(cp.attackSpeedPct) || 0 : null,
      acc: cp.acc != null ? Math.round(Number(cp.acc) || 0) : null,
      dodge: cp.dodgePct != null ? Number(cp.dodgePct) || 0 : null,
    };
  }

  const magePrimary = intFromStats > str * 1.05;
  return {
    hp: heroMaxHpDisplay(hero),
    atk: Math.round(magePrimary ? intFromStats * 1.8 + str * 1.1 : str * 1.8 + intFromStats * 1.1),
    // Зеркало backend/combat-engine.js statDefenseValue: защита = стойкость ×
    // STAT_DEF_WEIGHT_STA (точность из защиты убрана в 2.0.21, вес 0).
    def: Math.round(sta * 1.65),
    spd: Math.round(agi),
    crit: Math.max(4, Math.round(acc / 4)),
    critDmg: 1.8,
    int: Math.round(intFromStats),
  };
}

export function formatCombatStat(key, value) {
  if (key === 'hp') return formatHeroHp(value);
  if (key === 'crit') return `${Math.round(Number(value) || 0)}%`;
  // Крит-урон — в процентах (решение владельца): «230%» читается как «удар
  // бьёт на 230% обычного». Множитель ×2.30 приходит с сервера готовым.
  if (key === 'critDmg') return `${Math.round((Number(value) || 0) * 100)}%`;
  if (key === 'atkSpd' || key === 'dodge') {
    if (value == null) return '—';
    return `${Math.round((Number(value) || 0) * 10) / 10}%`;
  }
  if (key === 'acc' && value == null) return '—';
  return String(Math.round(Number(value) || 0));
}
