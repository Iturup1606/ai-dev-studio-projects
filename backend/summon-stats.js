/**
 * Счётчики призывов для админ-панели (1.9.39).
 *
 * Запрос владельца: «добавь в админ-панель статистику: число призванных за
 * алмазы героев, число выпавших легендарных и число выпавших мификов».
 *
 * Почему отдельные счётчики, а не подсчёт по user.summonLog: журнал обрезан
 * последними 50 призывами (SUMMON_LOG_MAX) — по нему нельзя узнать, сколько
 * игрок сделал призывов за всё время. Счётчики монотонные и живут в профиле.
 *
 * Алтари считаем ПОРОЗНЬ: алмазный/картовый и золотой — разные экономики с
 * разными таблицами шансов и разным пити. Смешивать их в одно число значит
 * получить бессмысленную среднюю.
 *
 * ВАЖНО про историю: счётчик начинается с нуля у всех, кто призывал до
 * выкладки этой версии. Панель обязана это подписывать, иначе первые дни
 * цифры будут выглядеть провалом посещаемости, а не молодым счётчиком.
 */

const ALTARS = ['crystal', 'gold'];
const TRACKED_RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];

function emptyAltar() {
  const byRarity = {};
  for (const r of TRACKED_RARITIES) byRarity[r] = 0;
  return { pulls: 0, byRarity };
}

/** Гарантирует форму счётчиков у профиля (и чинит битую/старую). */
function ensureSummonStats(user) {
  if (!user.summonStats || typeof user.summonStats !== 'object') user.summonStats = {};
  for (const altar of ALTARS) {
    const cur = user.summonStats[altar];
    if (!cur || typeof cur !== 'object') { user.summonStats[altar] = emptyAltar(); continue; }
    if (typeof cur.pulls !== 'number' || !Number.isFinite(cur.pulls)) cur.pulls = 0;
    if (!cur.byRarity || typeof cur.byRarity !== 'object') cur.byRarity = emptyAltar().byRarity;
    for (const r of TRACKED_RARITIES) {
      if (typeof cur.byRarity[r] !== 'number' || !Number.isFinite(cur.byRarity[r])) cur.byRarity[r] = 0;
    }
  }
  return user.summonStats;
}

/**
 * Учитывает один выпавший результат.
 * @param {'crystal'|'gold'} altar какой алтарь
 */
function recordSummonStat(user, altar, rarity) {
  if (!user) return null;
  const key = ALTARS.includes(altar) ? altar : 'crystal';
  const stats = ensureSummonStats(user);
  const bucket = stats[key];
  bucket.pulls += 1;
  const r = String(rarity || '').toLowerCase();
  if (TRACKED_RARITIES.includes(r)) bucket.byRarity[r] += 1;
  return stats;
}

/** Сводка по одному игроку — форма та же, что у общей, чтобы их можно было складывать. */
function summarizeUser(user) {
  const stats = (user && user.summonStats) || {};
  const out = {};
  for (const altar of ALTARS) {
    const src = stats[altar] || {};
    const byRarity = {};
    for (const r of TRACKED_RARITIES) byRarity[r] = Number(src.byRarity?.[r]) || 0;
    out[altar] = { pulls: Number(src.pulls) || 0, byRarity };
  }
  return out;
}

/** Доля в процентах с двумя знаками — 0 при пустой выборке (а не NaN). */
function pct(part, total) {
  if (!total) return 0;
  return Math.round((part / total) * 10000) / 100;
}

/**
 * Общая статистика призывов по всем игрокам.
 * @param {object} usersMap карта профилей (полный скан KV на проде)
 */
function buildSummonStats(usersMap) {
  const total = {};
  for (const altar of ALTARS) total[altar] = emptyAltar();
  let players = 0;
  let summoners = 0;

  for (const user of Object.values(usersMap || {})) {
    if (!user || !user.id) continue;
    players += 1;
    const s = summarizeUser(user);
    let touched = false;
    for (const altar of ALTARS) {
      total[altar].pulls += s[altar].pulls;
      if (s[altar].pulls > 0) touched = true;
      for (const r of TRACKED_RARITIES) total[altar].byRarity[r] += s[altar].byRarity[r];
    }
    if (touched) summoners += 1;
  }

  const shape = (altar) => ({
    pulls: total[altar].pulls,
    legendary: total[altar].byRarity.legendary,
    mythic: total[altar].byRarity.mythic,
    epic: total[altar].byRarity.epic,
    byRarity: total[altar].byRarity,
    // Фактический процент выпадения — по нему сразу видно, совпадает ли
    // реальность с заявленной таблицей шансов.
    legendaryPct: pct(total[altar].byRarity.legendary, total[altar].pulls),
    mythicPct: pct(total[altar].byRarity.mythic, total[altar].pulls),
    epicPct: pct(total[altar].byRarity.epic, total[altar].pulls),
  });

  return {
    players,
    summoners,
    crystal: shape('crystal'),
    gold: shape('gold'),
    // Счётчики монотонные и начались с нуля на выкладке 1.9.39 — панель обязана
    // сказать это вслух, иначе цифры прочитаются как падение активности.
    since: 'Счётчики ведутся с версии 1.9.39; призывы до неё в них не входят.',
  };
}

module.exports = {
  ALTARS,
  TRACKED_RARITIES,
  ensureSummonStats,
  recordSummonStat,
  summarizeUser,
  buildSummonStats,
};
