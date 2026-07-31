/**
 * Мировой босс (1.9.2) — событие вместо «босса дня».
 *
 * Чем отличается от прежнего босса дня: там босс был ПЕРСОНАЛЬНЫЙ (у каждого
 * свой пул боёв и своя цель), здесь — ОБЩИЙ на весь сервер.
 *
 * Модель (спека владельца, world-boss-pack-v2):
 *  1. Три окна в сутки по часу: 06:00, 12:00 и 18:00 UTC (09/15/21 МСК).
 *     Вне окна атаковать нельзя, но экран показывает время до следующего.
 *  2. Один запас HP на все три окна суток. Урон всех игроков вычитается из
 *     общего запаса; добить босса можно в любое из окон.
 *  3. Личный урон копится ЗА СУТКИ (сумма по трём окнам), а не за окно.
 *  4. Пороги 10/25/50/75/100% считаются от ЛИЧНОЙ дневной нормы игрока
 *     (worldBossDailyNorm) — от мощи отряда, а не от абсолютного урона:
 *     иначе слабый игрок не увидел бы ни одного порога.
 *  5. Суточный рейтинг закрывается ОДИН раз — после конца третьего окна.
 *     Награды рейтинга не рассылаются пачкой, а забираются игроком при заходе
 *     (pull-модель): на serverless массовая доставка сотням офлайн-профилей
 *     ненадёжна, а журнал выдачи (ledger) гарантирует «ровно один раз».
 *  6. Награды события идут ОТДЕЛЬНЫМ каналом и не входят в дневные лимиты
 *     ресурсов/алмазов — за это отвечает вызывающий роут (не capRewardCrystals).
 *  7. Рамка чемпиона живёт у первого места до закрытия СЛЕДУЮЩЕГО рейтинга:
 *     при закрытии прошлый чемпион её теряет.
 *
 * Глобальное состояние едет внутри блоба гильдий (guilds._worldBoss) — тем же
 * маршрутом, что и мир альянсов: блоб уже под CAS-защитой и переживает
 * cold start, отдельного хранилища заводить не нужно.
 */

const WINDOW_HOURS_UTC = [6, 12, 18];
const WINDOW_MS = 60 * 60 * 1000;

/** Порядок ротации боссов по дню года (одинаков для всех игроков). */
const WORLD_BOSSES = [
  { id: 'varkhan_world_devourer', name: 'Вархан, Пожиратель Миров', role: 'tank', element: 'dark', weakTo: 'mage' },
  { id: 'morvella_blood_eclipse', name: 'Морвелла, Кровавое Затмение', role: 'mage', element: 'blood', weakTo: 'assassin' },
  { id: 'tharos_abyssal_leviathan', name: 'Тарос, Левиафан Бездны', role: 'cavalry', element: 'ice', weakTo: 'archer' },
  { id: 'gravemaw_colossus_prime', name: 'Первородный Колосс Могильной Пасти', role: 'tank', element: 'earth', weakTo: 'cavalry' },
];

/** Атак на окно; всего за сутки — ×3 окна. Три медальона на экране = три попытки. */
const ATTACKS_PER_WINDOW = 3;
/** Норма личного урона за сутки = мощь отряда × это число. */
const DAILY_NORM_PER_POWER = 26;
/** Общий запас HP босса на сутки — от числа активных игроков, но не ниже базы. */
const BASE_BOSS_HP = 40_000_000;
const HP_PER_ACTIVE_PLAYER = 900_000;

/** Пороги личного урона: доля нормы → награда. */
const MILESTONES = [
  { pct: 10, gold: 20_000, materials: { common: 8 } },
  { pct: 25, gold: 35_000, materials: { rare: 5 } },
  { pct: 50, gold: 50_000, crystals: 20, materials: { epic: 1 } },
  { pct: 75, gold: 75_000, crystals: 30, summonCards: 1 },
  { pct: 100, gold: 100_000, crystals: 50, materials: { epic: 2 }, summonCards: 1, shards: 10 },
];

/** Награды суточного рейтинга по месту. */
const RANK_REWARDS = [
  { max: 1, crystals: 300, shards: 50, frame: 'world_boss_champion_frame' },
  { max: 2, crystals: 200, shards: 35 },
  { max: 3, crystals: 100, shards: 25 },
  { max: 10, shards: 15 },
  { max: 50, shards: 8 },
  { max: Infinity, shards: 3 },
];

const CHAMPION_FRAME = 'world_boss_champion_frame';

function utcDateKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function dayOfYear(now = Date.now()) {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - start) / 86400000);
}

function bossForDate(now = Date.now()) {
  return WORLD_BOSSES[dayOfYear(now) % WORLD_BOSSES.length];
}

/** Границы всех окон суток по UTC-дате now. */
function windowsForDay(now = Date.now()) {
  const d = new Date(now);
  return WINDOW_HOURS_UTC.map((hour, index) => {
    const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour);
    return { index, start, end: start + WINDOW_MS };
  });
}

/** Текущее окно (или null) и время до следующего. */
function windowState(now = Date.now()) {
  const windows = windowsForDay(now);
  const active = windows.find((w) => now >= w.start && now < w.end) || null;
  const next = windows.find((w) => w.start > now)
    // после третьего окна следующее — первое окно завтрашних суток
    || { index: 0, start: windowsForDay(now + 86400000)[0].start, end: 0 };
  return {
    active,
    activeIndex: active ? active.index : -1,
    msLeft: active ? active.end - now : 0,
    msUntilNext: active ? 0 : Math.max(0, next.start - now),
    windowsTotal: WINDOW_HOURS_UTC.length,
    lastWindowEnd: windows[windows.length - 1].end,
  };
}

function emptyState(now = Date.now(), activePlayers = 0) {
  const boss = bossForDate(now);
  const maxHp = BASE_BOSS_HP + Math.max(0, activePlayers) * HP_PER_ACTIVE_PLAYER;
  return {
    date: utcDateKey(now),
    bossId: boss.id,
    maxHp,
    hp: maxHp,
    damage: {},        // userId → суммарный урон за сутки
    best: {},          // userId → лучший удар
    attacks: {},       // userId → { [windowIndex]: сколько атак потрачено }
    claimed: {},       // userId → [пороги]
    closed: false,
    ranking: null,     // финальный список после закрытия
    rankClaimed: {},   // userId → true
    championId: null,
    updatedAt: now,
  };
}

/**
 * Состояние на «сейчас». Смена UTC-даты = новый босс и новый запас HP;
 * прошлые сутки перед сбросом закрываются (фиксируем рейтинг), чтобы игроки
 * успели забрать награды за вчера — они хранятся в previous.
 */
function ensureWorldBossState(world, now = Date.now(), { activePlayers = 0 } = {}) {
  const w = world && typeof world === 'object' ? world : {};
  const today = utcDateKey(now);
  if (!w.current || w.current.date !== today) {
    if (w.current) {
      closeRanking(w.current, now);
      w.previous = w.current;
    }
    w.current = emptyState(now, activePlayers);
    w.championId = w.previous?.ranking?.[0]?.userId || w.championId || null;
  }
  // Внутри суток рейтинг закрывается сразу после конца третьего окна.
  const { lastWindowEnd } = windowState(now);
  if (!w.current.closed && now >= lastWindowEnd) closeRanking(w.current, now);
  return w;
}

/** Фиксация суточного рейтинга — ровно один раз (идемпотентно по closed). */
function closeRanking(state, now = Date.now()) {
  if (!state || state.closed) return state;
  state.ranking = Object.entries(state.damage || {})
    .filter(([, dmg]) => Number(dmg) > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([userId, damage], i) => ({ userId, damage, rank: i + 1 }));
  state.closed = true;
  state.closedAt = now;
  state.championId = state.ranking[0]?.userId || null;
  return state;
}

function rankRewardFor(rank) {
  return RANK_REWARDS.find((r) => rank <= r.max) || RANK_REWARDS[RANK_REWARDS.length - 1];
}

/** Личная дневная норма урона — от мощи боевого отряда игрока. */
function worldBossDailyNorm(teamPower) {
  return Math.max(1, Math.round((Number(teamPower) || 0) * DAILY_NORM_PER_POWER));
}

/** Сколько атак осталось игроку в ТЕКУЩЕМ окне. */
function attacksLeft(state, userId, now = Date.now()) {
  const { activeIndex } = windowState(now);
  if (activeIndex < 0) return 0;
  const spent = state?.attacks?.[userId]?.[activeIndex] || 0;
  return Math.max(0, ATTACKS_PER_WINDOW - spent);
}

function spendAttack(state, userId, now = Date.now()) {
  const { activeIndex } = windowState(now);
  if (activeIndex < 0) return false;
  state.attacks = state.attacks || {};
  state.attacks[userId] = state.attacks[userId] || {};
  const spent = state.attacks[userId][activeIndex] || 0;
  if (spent >= ATTACKS_PER_WINDOW) return false;
  state.attacks[userId][activeIndex] = spent + 1;
  return true;
}

/** Записать урон игрока в общий запас. Возвращает фактически снятый урон. */
function applyDamage(state, userId, rawDamage, now = Date.now()) {
  const dealt = Math.max(0, Math.min(Math.round(Number(rawDamage) || 0), state.hp));
  state.hp = Math.max(0, state.hp - dealt);
  state.damage[userId] = (state.damage[userId] || 0) + dealt;
  state.best[userId] = Math.max(state.best[userId] || 0, dealt);
  state.updatedAt = now;
  return dealt;
}

/** Пороги, доступные к получению: пройдены по урону и ещё не забраны. */
function pendingMilestones(state, userId, norm) {
  const damage = state?.damage?.[userId] || 0;
  const claimed = new Set(state?.claimed?.[userId] || []);
  const pct = norm > 0 ? (damage / norm) * 100 : 0;
  return MILESTONES.filter((m) => pct >= m.pct && !claimed.has(m.pct));
}

function markMilestoneClaimed(state, userId, pct) {
  state.claimed = state.claimed || {};
  const list = state.claimed[userId] || [];
  if (list.includes(pct)) return false;
  list.push(pct);
  state.claimed[userId] = list;
  return true;
}

function rankOf(state, userId) {
  if (state?.ranking) {
    const row = state.ranking.find((r) => r.userId === userId);
    return row ? row.rank : null;
  }
  const damage = state?.damage?.[userId] || 0;
  if (damage <= 0) return null;
  return Object.values(state.damage || {}).filter((d) => d > damage).length + 1;
}

/** Публичное состояние для клиента. */
/**
 * @param {(userId: string) => string|null} [nameOf] резолвер имени лорда для
 *   таблицы рейтинга. Без него строки останутся без имён — маршрут передаёт
 *   резолвер по карточкам игроков (см. routes/world-boss.js).
 */
function publicWorldBoss(world, userId, now = Date.now(), { teamPower = 0, nameOf = () => null } = {}) {
  const state = world?.current || emptyState(now);
  const boss = WORLD_BOSSES.find((b) => b.id === state.bossId) || WORLD_BOSSES[0];
  const win = windowState(now);
  const norm = worldBossDailyNorm(teamPower);
  const damage = state.damage?.[userId] || 0;
  const claimed = state.claimed?.[userId] || [];
  return {
    boss: {
      id: boss.id,
      name: boss.name,
      nameKey: `worldBoss.name.${boss.id}`,
      role: boss.role,
      element: boss.element,
      weakTo: boss.weakTo,
      art: `/images/monsters/world-boss/${boss.id}.webp`,
      stance: `/images/monsters/battle-stance/${boss.id}.webp`,
    },
    hp: state.hp,
    maxHp: state.maxHp,
    hpPct: state.maxHp > 0 ? Math.round((state.hp / state.maxHp) * 1000) / 10 : 0,
    // Экран показывает НАНЕСЁННЫЙ урон всего сервера и прогресс по нему —
    // так игрок видит вклад толпы, а не «сколько ещё осталось».
    totalDamage: Math.max(0, state.maxHp - state.hp),
    progressPct: state.maxHp > 0 ? Math.round(((state.maxHp - state.hp) / state.maxHp) * 1000) / 10 : 0,
    window: {
      active: !!win.active,
      index: win.activeIndex,
      total: win.windowsTotal,
      msLeft: win.msLeft,
      msUntilNext: win.msUntilNext,
      attacksLeft: attacksLeft(state, userId, now),
      attacksPerWindow: ATTACKS_PER_WINDOW,
    },
    personal: {
      damage,
      best: state.best?.[userId] || 0,
      norm,
      pct: norm > 0 ? Math.round((damage / norm) * 1000) / 10 : 0,
      rank: rankOf(state, userId),
      participants: Object.keys(state.damage || {}).length,
    },
    milestones: MILESTONES.map((m) => ({
      pct: m.pct,
      gold: m.gold || 0,
      crystals: m.crystals || 0,
      summonCards: m.summonCards || 0,
      shards: m.shards || 0,
      materials: m.materials || null,
      reached: norm > 0 && damage >= (norm * m.pct) / 100,
      claimed: claimed.includes(m.pct),
    })),
    ranking: {
      closed: !!state.closed,
      // Наружу отдаём ИМЯ, а не id: внутренний идентификатор аккаунта — не то,
      // что должны видеть другие игроки. Своя строка помечается флагом, чтобы
      // клиенту не требовался чужой id для подсветки «Вы».
      top: (state.ranking || rankingPreview(state)).slice(0, 20).map((row) => ({
        rank: row.rank,
        damage: row.damage,
        name: nameOf(row.userId) || null,
        isMe: row.userId === userId,
      })),
      rewardClaimed: !!state.rankClaimed?.[userId],
      champion: world?.championId || state.championId || null,
      // Таблица наград за место — иначе экран рейтинга не отвечает на главный
      // вопрос «за что бороться». Infinity в JSON не переживает, поэтому хвост
      // отдаём как null.
      rewards: RANK_REWARDS.map((r, i) => ({
        from: i === 0 ? 1 : RANK_REWARDS[i - 1].max + 1,
        to: Number.isFinite(r.max) ? r.max : null,
        crystals: r.crystals || 0,
        shards: r.shards || 0,
        frame: r.frame || null,
      })),
    },
  };
}

/** Предпросмотр рейтинга до закрытия суток (не сохраняется в состоянии). */
function rankingPreview(state) {
  return Object.entries(state?.damage || {})
    .sort((a, b) => b[1] - a[1])
    .map(([userId, damage], i) => ({ userId, damage, rank: i + 1 }));
}

module.exports = {
  WORLD_BOSSES,
  WINDOW_HOURS_UTC,
  WINDOW_MS,
  ATTACKS_PER_WINDOW,
  DAILY_NORM_PER_POWER,
  MILESTONES,
  RANK_REWARDS,
  CHAMPION_FRAME,
  utcDateKey,
  bossForDate,
  windowsForDay,
  windowState,
  ensureWorldBossState,
  closeRanking,
  rankRewardFor,
  worldBossDailyNorm,
  attacksLeft,
  spendAttack,
  applyDamage,
  pendingMilestones,
  markMilestoneClaimed,
  rankOf,
  publicWorldBoss,
  rankingPreview,
  emptyState,
};
