import React, { useState, useEffect } from 'react';
import { adminGet, adminSend, AdminAuthError } from '../utils/adminApi';
import { fmt } from '../app/gameUiShared';
import { CRAFT_MATERIALS } from '../utils/backpackItems';
import { HEROES_CATALOG } from '../data/heroesCatalog';
import './AdminEconomyPanel.css';

const RESOURCE_LABELS = {
  gold: 'Золото', wood: 'Дерево', stone: 'Камень', iron: 'Железо',
  crystals: 'Алмазы', summonCards: 'Карты призыва', heroDust: 'Пыль героев',
};

/** Auth is the HttpOnly admin cookie — see utils/adminApi.js. No key passes here. */
const adminRequest = (path, body, method) => adminSend(path, body, method || (body ? 'POST' : 'GET'));

const GRANT_FIELDS = ['gold', 'wood', 'stone', 'iron', 'crystals', 'bloodRubies', 'summonCards', 'heroDust'];
const PLAYER_RESOURCE_LABELS = { ...RESOURCE_LABELS, bloodRubies: 'Кровавые рубины' };
const SOFT_LOCK_AREAS = ['battle', 'shop', 'claim', 'pvp', 'summon'];
const emptyGrant = () => Object.fromEntries(GRANT_FIELDS.map((key) => [key, 0]));

/**
 * Коды сорвавшейся выдачи — человеческим языком (2.0.21, аудит).
 *
 * Код пишется в заказ при сбое, но в панели раньше не показывался: владелец
 * видел количество проблемных заказов и ничего больше.
 */
// Ключи прокачки характеристик героя — как их зовёт игрок в интерфейсе.
const STAT_LABELS = {
  attack: 'Атака',
  health: 'Здоровье',
  defense: 'Защита',
  attackSpeed: 'Скорость',
  critChance: 'Крит.шанс',
  critDamage: 'Крит.урон',
  resourceBoost: 'Добыча',
  intellect: 'Интеллект',
};

// Экспертиза ГЕРОЯ — вложения в базовые статы.
const HERO_EXP_LABELS = { str: 'Сила', int: 'Интеллект', sta: 'Стойкость', agi: 'Ловкость', acc: 'Точность' };

// Экспертиза АККАУНТА — проценты на весь отряд.
const ACC_EXP_LABELS = {
  power: 'Мощь', vitality: 'Живучесть', defense: 'Защита', agility: 'Ловкость',
  critChance: 'Крит.шанс', critDamage: 'Крит.урон', resourceGain: 'Добыча', luck: 'Удача',
};

// Слагаемые мощи — те же названия, что видит игрок в разборе героя.
const POWER_PART_LABELS = {
  base: 'база', level: 'уровень', stars: 'звёзды', rarity: 'редкость',
  expertise: 'экспертиза', accountTalents: 'таланты аккаунта', statLevels: 'характеристики',
};

/**
 * Сколько уровней характеристик реально куплено. Базовый уровень каждой — 1,
 * поэтому вложения = сумма минус количество характеристик: у нетронутого героя
 * получается 0, а не «8».
 */
function statPointsSpent(hero) {
  const levels = Object.values(hero?.statLevels || {});
  const sum = levels.reduce((acc, v) => acc + (Number(v) || 0), 0);
  return Math.max(0, sum - levels.length);
}

/** «Атака 12 · Здоровье 8» — только то, что реально прокачано выше базы. */
function describeLevels(map, labels, base = 0) {
  const parts = Object.entries(map || {})
    .filter(([, v]) => Number(v) > base)
    .map(([k, v]) => `${labels[k] || k} ${v}`);
  return parts.length ? parts.join(' · ') : '—';
}

const FULFILL_ERRORS = {
  BACKPACK_FULL: 'Рюкзак полон — выдача пройдёт сама, когда игрок освободит слоты',
  STARS_USER_NOT_FOUND: 'Профиль игрока не найден',
  STARS_PRODUCT_GONE: 'Товар удалён из каталога',
  STARS_AMOUNT_MISMATCH: 'Сумма платежа не совпала с заказом',
  STARS_GRANT_FAILED: 'Выдача сорвалась — нужен ручной разбор',
  ORDER_CONFIRM_SAVE_FAILED: 'Подтверждение оплаты не сохранилось',
};

/**
 * События телеметрии человеческим языком (2.0.21).
 *
 * В таблице стоял технический ключ (`battle_pvp_win`) и сырой JSON рядом —
 * владелец справедливо сказал, что понять из этого ничего нельзя. Ключи, для
 * которых перевода нет, показываем как есть: лучше непонятная строка, чем
 * пропавшее событие.
 */
const EVENT_TITLES = {
  battle_pvp_win: 'победил на арене',
  battle_pve_win: 'прошёл этаж подземелья',
  battle_tower_win: 'прошёл этаж башни',
  daily_boss_win: 'одолел босса дня',
  world_boss_attack: 'атаковал мирового босса',
  world_boss_milestone: 'забрал порог урона по боссу',
  world_boss_rank: 'получил награду за место в рейтинге',
  quest_claim: 'забрал награду за задание',
  daily_claim: 'забрал ежедневный вход',
  season_pass_claim: 'забрал награду пропуска',
  craft_stone: 'скрафтил камень заточки',
  sell_materials: 'продал материалы',
  dust_exchange: 'обменял пыль героев',
  admin_grant: 'получил выдачу от администрации',
  real_shop_fulfill: 'получил покупку',
  mail_gift: 'забрал письмо с подарком',
  mail_compensation: 'забрал компенсацию',
};

const eventKey = (ev) => String(ev?.event || ev?.name || ev?.type || '');

function eventTitle(ev) {
  const key = eventKey(ev);
  return EVENT_TITLES[key] || key || 'неизвестное событие';
}

function eventWhen(ev) {
  const raw = ev?.time || ev?.timestamp || ev?.createdAt || ev?.at;
  if (!raw) return '—';
  const ts = typeof raw === 'number' ? raw : Date.parse(raw);
  return Number.isFinite(ts) ? new Date(ts).toLocaleString('ru-RU') : String(raw);
}

/** Meta в читаемом виде: «этаж 12 · золото 4 500» вместо JSON-строки. */
const META_LABELS = {
  floor: 'этаж', rank: 'место', gold: 'золото', crystals: 'алмазы', wood: 'дерево',
  stone: 'камень', iron: 'железо', summonCards: 'карты', heroDust: 'пыль',
  productId: 'товар', reason: 'причина', questId: 'задание', bossId: 'босс',
  damage: 'урон', date: 'дата', isNewFloor: 'первое прохождение',
};

function eventDetails(ev) {
  const meta = ev?.meta;
  if (meta == null) return '';
  if (typeof meta !== 'object') return String(meta);
  const parts = [];
  for (const [k, v] of Object.entries(meta)) {
    if (v == null || v === '' || v === false) continue;
    const label = META_LABELS[k] || k;
    parts.push(`${label}: ${typeof v === 'object' ? JSON.stringify(v) : v}`);
  }
  return parts.join(' · ');
}

/**
 * Экранирование ячейки CSV (2.0.23, аудит 2-7).
 *
 * Формульная инъекция: ячейка, начинающаяся с = + - @ или табуляции, при
 * открытии файла в Excel выполняется как формула — ник игрока вида "=HYPERLINK(...)"
 * становится кодом на машине админа. Поэтому таким значениям ставим префикс '
 * (Excel показывает ячейку как текст, апостроф не отображает). Остальное — как
 * раньше: значения с кавычкой, разделителем или переводом строки оборачиваются
 * в кавычки с удвоением внутренних.
 */
export function csvEscape(v) {
  let s = v == null ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v));
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export default function AdminEconomyPanel({ onLogout, onSessionLost }) {
  const [report, setReport] = useState(null);
  const [stats, setStats] = useState(null);
  const [drill, setDrill] = useState(null);
  const [sampleSize, setSampleSize] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mailDraft, setMailDraft] = useState({
    type: 'news', title: '', body: '', expiresDays: 14,
    audience: { type: 'all', userIds: '' },
    rewards: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0, heroDust: 0 },
  });
  const [mailPreview, setMailPreview] = useState(null);
  const [mailResult, setMailResult] = useState(null);

  // Section 1 — moderation
  const [securityEvents, setSecurityEvents] = useState(null);
  const [modUserId, setModUserId] = useState('');
  const [modProfile, setModProfile] = useState(null);
  const [softLock, setSoftLock] = useState({ area: 'battle', enabled: true, reason: '' });

  // Section 2 — analytics
  const [analytics, setAnalytics] = useState(null);

  // Режим обслуживания — общий рубильник входа в игру
  const [maint, setMaint] = useState(null);
  const [maintDraft, setMaintDraft] = useState({ message: '', etaMinutes: '', allowUserIds: '' });

  // Section 3 — player management
  const [playerId, setPlayerId] = useState('');
  const [player, setPlayer] = useState(null);
  const [grant, setGrant] = useState({ resources: emptyGrant(), materials: {}, reason: '' });
  // Выдача героев (2.0.20): поимённый выбор, дубли и число экземпляров. Раньше
  // кнопка выдавала ВСЮ редкость разом и молча пропускала уже имеющихся —
  // проверить конкретного героя или прокачку звёзд было нечем.
  const [heroGrant, setHeroGrant] = useState({ ids: [], copies: 1, duplicates: false, query: '' });
  // Восстановление заточки (2.0.20): уровень ковки живёт по uid ЭКЗЕМПЛЯРА,
  // поэтому нужен точный идентификатор предмета из инвентаря игрока.
  const [forgeFix, setForgeFix] = useState({ itemId: '', level: 0, refund: true, rarity: 'legendary', reason: '' });
  const [grantResult, setGrantResult] = useState(null);
  const [playerQuery, setPlayerQuery] = useState('');
  const [playerList, setPlayerList] = useState(null);
  const [deposits, setDeposits] = useState(null);
  // Навигация по разделам (сайдбар) + роль сессии + журнал действий.
  const [nav, setNav] = useState('dashboard');
  const [role, setRole] = useState(null);
  const [audit, setAudit] = useState(null);
  const [liveops, setLiveops] = useState(null);
  const [config, setConfig] = useState(null);
  const [configDraft, setConfigDraft] = useState({});
  const [configResult, setConfigResult] = useState(null);
  const [alliances, setAlliances] = useState(null);
  const [segments, setSegments] = useState(null);
  const [revenue, setRevenue] = useState(null);
  const [telegram, setTelegram] = useState(null);
  const [summonStats, setSummonStats] = useState(null);
  const [starCap, setStarCap] = useState(null);
  const [starCapBusy, setStarCapBusy] = useState(false);
  const [starBug, setStarBug] = useState(null);
  const [starBugBusy, setStarBugBusy] = useState(false);
  const [tickets, setTickets] = useState(null);
  const [auditFilter, setAuditFilter] = useState('');
  const [banForm, setBanForm] = useState({ hours: '', reason: '' });
  // Season reset (dangerous, phrase-guarded)
  const [seasonConfirm, setSeasonConfirm] = useState('');
  const [seasonResult, setSeasonResult] = useState(null);
  // Награды сезонных рейтингов (1.9.79): сначала расчёт, потом выдача.
  const [ratingBoard, setRatingBoard] = useState('prosperity');
  // Откуда брать победителей: 'previous' — таблица на момент закрытия сезона
  // (её же показывает блок «Итоги прошлого сезона»), 'live' — текущий рейтинг.
  const [ratingSource, setRatingSource] = useState('previous');
  const [contestDedupe, setContestDedupe] = useState(null);
  const [ratingPayout, setRatingPayout] = useState(null);

  /** An expired cookie must bounce back to the login form, not surface as a dead error. */
  const fail = (e) => {
    if (e instanceof AdminAuthError) { onSessionLost?.(); return; }
    setError(e.message);
  };

  async function loadSecurityEvents() {
    setBusy(true); setError('');
    try {
      const data = await adminGet('/api/admin/security/events?limit=100');
      setSecurityEvents(data);
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function lookupModUser() {
    if (!modUserId.trim()) return;
    setBusy(true); setError('');
    try {
      const data = await adminGet(`/api/admin/security/user/${encodeURIComponent(modUserId.trim())}`);
      setModProfile(data);
    } catch (e) { fail(e); setModProfile(null); }
    setBusy(false);
  }

  async function markSuspicious(patch) {
    if (!modProfile) return;
    setBusy(true); setError('');
    try {
      await adminRequest('/api/admin/security/mark-suspicious', { userId: modProfile.userId, ...patch });
      await lookupModUser();
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function applySoftLock() {
    if (!modProfile) return;
    setBusy(true); setError('');
    try {
      await adminRequest('/api/admin/security/soft-lock', {
        userId: modProfile.userId, area: softLock.area, enabled: softLock.enabled, reason: softLock.reason,
      });
      await lookupModUser();
    } catch (e) { fail(e); }
    setBusy(false);
  }

  useEffect(() => { loadMaintenance(); loadStats(); loadRole(); loadLiveops(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  async function loadStats() {
    try {
      const data = await adminGet('/api/admin/stats/overview');
      setStats(data.stats);
    } catch (e) { fail(e); }
  }

  async function loadMaintenance() {
    try {
      const state = await adminRequest('/api/admin/maintenance');
      setMaint(state);
      // Список допущенных подставляем в форму: иначе «Сохранить» затрёт его пустым.
      setMaintDraft((d) => ({ ...d, allowUserIds: (state?.allowUserIds || []).join(', ') }));
    } catch (e) { fail(e); }
  }

  async function toggleMaintenance(active) {
    setBusy(true); setError('');
    try {
      const next = await adminRequest('/api/admin/maintenance', {
        active,
        message: maintDraft.message,
        etaMinutes: maintDraft.etaMinutes === '' ? null : Number(maintDraft.etaMinutes),
        allowUserIds: maintDraft.allowUserIds,
      });
      setMaint(next);
    } catch (e) { fail(e); } finally { setBusy(false); }
  }

  async function startBetaTest() {
    if (!window.confirm(
      'Начать 30-дневный БЕТА-ТЕСТ сейчас?\n\n'
      + 'Сезон стартует заново (День 1/30). У ВСЕХ игроков сбрасывается ПОЛНОСТЬЮ:\n'
      + '• рейтинг арены, сезонные очки, победы и поражения\n'
      + '• здания и замок, исследования, территории\n'
      + '• этажи башни, тир данжа, прогресс карты\n'
      + '• уровни героев, ЗВЁЗДЫ, навыки и экспертиза\n'
      + '• экспертиза аккаунта, снаряжение, ковка, материалы, рюкзак\n'
      + '• уровень лорда, рубины, мягкие ресурсы\n\n'
      + 'Остаются: герои до легендарной (МИФИЧЕСКИЕ ИСЧЕЗАЮТ), альянс и его состав, '
      + 'кристаллы, купленные за реальные деньги.\n\n'
      + 'Профили архивируются перед сбросом, но действие необратимо.',
    )) return;
    setBusy(true); setError('');
    try {
      const r = await adminRequest('/api/admin/beta/start', { confirm: 'START BETA TEST' });
      window.alert(`Бета запущена. Старт: ${new Date(r.betaStartAt).toLocaleString('ru-RU')}. Сброшено профилей: ${r.reset}.`);
    } catch (e) { fail(e); } finally { setBusy(false); }
  }

  async function loadAnalytics() {
    setBusy(true); setError('');
    try {
      const data = await adminGet('/api/admin/analytics/recent?limit=100');
      setAnalytics(data);
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function loadPlayer(id) {
    const wanted = (typeof id === 'string' ? id : playerId).trim();
    if (!wanted) return;
    if (wanted !== playerId) setPlayerId(wanted);
    setBusy(true); setError(''); setGrantResult(null);
    try {
      const data = await adminGet(`/api/admin/players/${encodeURIComponent(wanted)}`);
      setPlayer(data);
    } catch (e) { fail(e); setPlayer(null); }
    setBusy(false);
  }

  async function searchPlayers() {
    setBusy(true); setError('');
    try {
      const q = playerQuery.trim();
      const data = await adminGet(`/api/admin/players?limit=50${q ? `&q=${encodeURIComponent(q)}` : ''}`);
      setPlayerList(data);
    } catch (e) { fail(e); setPlayerList(null); }
    setBusy(false);
  }

  // Кто сколько вложил реальных денег (сводка по никам).
  async function loadRole() {
    try { const d = await adminGet('/api/admin/session'); setRole(d?.role || null); } catch { /* не критично */ }
  }

  async function loadRevenue() {
    setBusy(true); setError('');
    try { setRevenue(await adminGet('/api/admin/revenue?days=30')); } catch (e) { fail(e); }
    // Состояние бота грузим тем же нажатием: без него касса по Stars читается
    // неверно — ноль продаж выглядит одинаково и при «никто не купил», и при
    // «токен не задан, счёт не создаётся ни у кого».
    try { setTelegram(await adminGet('/api/admin/telegram')); } catch { setTelegram(null); }
    setBusy(false);
  }

  async function loadSummonStats() {
    setBusy(true); setError('');
    try { setSummonStats(await adminGet('/api/admin/summon-stats')); } catch (e) { fail(e); }
    setBusy(false);
  }

  // Правка перелива у всех игроков: epic/legendary → 1 звезда + карты-дубли по 1.
  async function runStarCap(dryRun) {
    if (!dryRun && !window.confirm(
      'Поставить ВСЕМ эпическим и легендарным героям ровно 1 звезду и оставить по 1 карте-дублю (лишние убрать) — у ВСЕХ игроков?\n\n'
      + 'Причина: баг пустого uncommon-пула надул легендарки и карты.\n'
      + 'Действие НЕОБРАТИМО (исходные звёзды и лишние карты не вернуть).\n\n'
      + 'Совет: сначала нажми «Проверить (dry-run)» — увидишь, скольких игроков затронет.'
    )) return;
    setStarCapBusy(true); setError('');
    try { setStarCap(await adminRequest('/api/admin/star-cap-legendaries', { dryRun: !!dryRun })); }
    catch (e) { fail(e); }
    setStarCapBusy(false);
  }

  async function runStarBug(dryRun) {
    if (!dryRun && !window.confirm(
      'Снять у ВСЕХ игроков звёзды, поднятые 13.09 после 12:50 МСК на баге «звезда только за пыль, без карт», и вернуть пыль за них?\n\n'
      + 'Совет: сначала нажми «Проверить (dry-run)» — увидишь, кого и сколько затронет.'
    )) return;
    setStarBugBusy(true); setError('');
    try { setStarBug(await adminRequest('/api/admin/star-up-bug-rollback', { dryRun: !!dryRun })); }
    catch (e) { fail(e); }
    setStarBugBusy(false);
  }

  async function loadTickets() {
    setBusy(true); setError('');
    try { setTickets(await adminGet('/api/admin/tickets')); } catch (e) { fail(e); }
    setBusy(false);
  }

  async function answerTicket(t) {
    const reply = window.prompt(`Ответ игроку ${t.userName}:\n\n«${t.body}»`);
    if (reply === null) return;
    setBusy(true); setError('');
    try {
      await adminRequest(`/api/admin/tickets/${encodeURIComponent(t.userId)}/answer`, { ticketId: t.id, reply: reply.trim() });
      await loadTickets();
    } catch (e) { fail(e); }
    setBusy(false);
  }

  /** Выгрузка любой таблицы в CSV — открывается в Excel/Numbers. */
  function exportCsv(filename, rows) {
    if (!rows || !rows.length) return;
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const csv = [cols.join(';'), ...rows.map((r) => cols.map((c) => csvEscape(r[c])).join(';'))].join('\n');
    // BOM — иначе Excel ломает кириллицу.
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function loadAlliances() {
    setBusy(true); setError('');
    try { setAlliances(await adminGet('/api/admin/alliances')); } catch (e) { fail(e); }
    setBusy(false);
  }

  async function disbandAlliance(id, name) {
    if (!window.confirm(`Распустить альянс «${name}» (${id})? Участники останутся без клана. Действие необратимо.`)) return;
    setBusy(true); setError('');
    try { await adminRequest(`/api/admin/alliances/${encodeURIComponent(id)}/disband`, {}); await loadAlliances(); }
    catch (e) { fail(e); }
    setBusy(false);
  }

  async function transferAlliance(id) {
    const userId = window.prompt('ID нового магистра (должен состоять в альянсе):');
    if (!userId) return;
    setBusy(true); setError('');
    try { await adminRequest(`/api/admin/alliances/${encodeURIComponent(id)}/transfer`, { userId: userId.trim() }); await loadAlliances(); }
    catch (e) { fail(e); }
    setBusy(false);
  }

  async function loadSegments() {
    setBusy(true); setError('');
    try { setSegments(await adminGet('/api/admin/segments')); } catch (e) { fail(e); }
    setBusy(false);
  }

  /** Подставляет сегмент в форму рассылки: аудитория = список ID. */
  function mailToSegment(seg) {
    changeMailDraft({ audience: { type: 'user_ids', userIds: (seg.userIds || []).join(', ') } });
    setNav('content');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function loadConfig() {
    setBusy(true); setError('');
    try {
      const d = await adminGet('/api/admin/config');
      setConfig(d);
      setConfigDraft(Object.fromEntries(Object.entries(d.schema || {}).map(([k]) => [k, d.overrides?.[k] ?? ''])));
      setConfigResult(null);
    } catch (e) { fail(e); setConfig(null); }
    setBusy(false);
  }

  async function saveConfig() {
    setBusy(true); setError('');
    try {
      // Пустое поле = сброс к значению из кода (бэкенд трактует '' как null).
      const r = await adminRequest('/api/admin/config', { values: configDraft });
      setConfigResult(r);
      setConfig((prev) => (prev ? { ...prev, overrides: r.overrides } : prev));
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function loadLiveops() {
    setBusy(true); setError('');
    try { setLiveops(await adminGet('/api/admin/liveops')); } catch (e) { fail(e); }
    setBusy(false);
  }

  async function loadAudit() {
    setBusy(true); setError('');
    try {
      const q = auditFilter.trim();
      setAudit(await adminGet(`/api/admin/audit?limit=200${q ? `&action=${encodeURIComponent(q)}` : ''}`));
    } catch (e) { fail(e); setAudit(null); }
    setBusy(false);
  }

  async function loadDeposits() {
    setBusy(true); setError('');
    try {
      setDeposits(await adminGet('/api/admin/deposits?limit=200'));
    } catch (e) { fail(e); setDeposits(null); }
    setBusy(false);
  }

  async function deletePlayer() {
    if (!player) return;
    if (!window.confirm(`Удалить игрока ${player.lordName || player.id} (${player.id})? Действие необратимо.`)) return;
    setBusy(true); setError('');
    try {
      await adminRequest(`/api/admin/players/${encodeURIComponent(player.id)}`, undefined, 'DELETE');
      setPlayerList((prev) => (prev ? { ...prev, players: (prev.players || []).filter((p) => p.id !== player.id) } : prev));
      setPlayer(null); setGrantResult(null); setPlayerId('');
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function banPlayer(banned) {
    if (!player) return;
    const hours = banForm.hours.trim() ? Math.max(0, Number(banForm.hours) || 0) : null;
    const reason = banForm.reason.trim();
    if (banned && !reason) { setError('Укажите причину блокировки'); return; }
    const span = banned ? (hours ? `на ${hours} ч` : 'НАВСЕГДА') : '';
    if (banned && !window.confirm(`Заблокировать игрока?\n\nID: ${player.id}\nИмя: ${player.lordName || '—'}\nСрок: ${span}\nПричина: ${reason}\n\nИгрок не сможет играть.`)) return;
    setBusy(true); setError('');
    try {
      await adminRequest(`/api/admin/players/${encodeURIComponent(player.id)}/ban`, { banned, hours, reason });
      setBanForm({ hours: '', reason: '' });
      await loadPlayer();
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function grantHeroes(rarity = 'legendary') {
    if (!player) return;
    const label = rarity === 'legendary' ? 'все легендарки' : `всех ${rarity}`;
    if (!window.confirm(`Выдать ${label} игроку ${player.lordName || player.id} (${player.id})?`)) return;
    setBusy(true); setError('');
    try {
      const d = await adminRequest(`/api/admin/players/${encodeURIComponent(player.id)}/grant-heroes`, { rarity });
      window.alert(`Выдано новых: ${d.grantedCount}. Уже было: ${d.skipped?.length || 0}. Всего героев: ${d.heroesTotal}.`);
      await loadPlayer();
    } catch (e) { fail(e); }
    setBusy(false);
  }

  /** Выдать ВЫБРАННЫХ героев — по одному или несколькими экземплярами (2.0.20). */
  /** Вернуть игроку уровень заточки (и, если нужно, потраченные ядра). */
  async function restoreForge() {
    if (!player || !forgeFix.itemId || !forgeFix.reason.trim()) return;
    if (!window.confirm(
      `Восстановить заточку?\n\nИгрок: ${player.lordName || player.id}\nПредмет: ${forgeFix.itemId}\n`
      + `Уровень: +${forgeFix.level}${forgeFix.refund ? '\nВернуть ядра: да' : ''}`,
    )) return;
    setBusy(true); setError('');
    try {
      const d = await adminRequest(`/api/admin/players/${encodeURIComponent(player.id)}/forge-level`, {
        itemId: forgeFix.itemId,
        level: forgeFix.level,
        refundCores: forgeFix.refund,
        rarity: forgeFix.rarity,
        reason: forgeFix.reason.trim(),
      });
      window.alert(`Заточка: +${d.before} → +${d.level}. Возвращено ядер: ${d.coresGranted}.`);
      setForgeFix((c) => ({ ...c, itemId: '', reason: '' }));
      await loadPlayer();
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function grantPickedHeroes() {
    if (!player || !heroGrant.ids.length) return;
    const names = heroGrant.ids
      .map((id) => (HEROES_CATALOG.find((h) => h.templateId === id) || {}).name || id);
    const copiesText = heroGrant.copies > 1 ? ` ×${heroGrant.copies}` : '';
    const dupText = heroGrant.duplicates ? '\nДубли: разрешены (второй экземпляр идёт в звёзды)' : '';
    if (!window.confirm(
      `Выдать героев игроку ${player.lordName || player.id}?\n\n${names.join(', ')}${copiesText}${dupText}`,
    )) return;
    setBusy(true); setError('');
    try {
      const d = await adminRequest(`/api/admin/players/${encodeURIComponent(player.id)}/grant-heroes`, {
        heroIds: heroGrant.ids,
        copies: heroGrant.copies,
        allowDuplicates: heroGrant.duplicates,
      });
      window.alert(`Выдано: ${d.grantedCount}. Пропущено (уже есть): ${d.skipped?.length || 0}. Всего героев: ${d.heroesTotal}.`);
      setHeroGrant((c) => ({ ...c, ids: [] }));
      await loadPlayer();
    } catch (e) { fail(e); }
    setBusy(false);
  }

  /**
   * Повторить раздачу призов конкурса «Кровавый Призыв» (2.0.21).
   *
   * Нужна, когда раздача уже отмечена выполненной, а призы игрокам не дошли.
   * Кнопка, а не команда в консоли: владелец не должен открывать терминал,
   * чтобы починить выдачу игрокам.
   */
  const [contestResult, setContestResult] = useState(null);

  async function redistributeContest() {
    if (!window.confirm(
      'Повторить раздачу призов «Кровавого Призыва»?\n\n'
      + 'Отметка «роздано» будет снята, и призы разойдутся заново при следующем запуске сервера.\n'
      + 'Кто уже получил приз — пропускается, второй раз никому не придёт.',
    )) return;
    setBusy(true); setError(''); setContestResult(null);
    try {
      const data = await adminRequest('/api/admin/contest/redistribute', {});
      setContestResult(data);
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function resetSeason() {
    if (!window.confirm(
      'ПОЛНЫЙ ВАЙП ВСЕХ ИГРОКОВ.\n\n'
      + 'Это НЕ обычный сезонный ролловер: у каждого игрока герои откатываются на 1 уровень и теряют ЗВЁЗДЫ, '
      + 'мифические герои исчезают, экипировка, материалы и рюкзак стираются, '
      + 'здания, ресурсы и арена сбрасываются к стартовым.\n\n'
      + 'Действие необратимо (у каждого игрока останется только архив для ручного восстановления).\n\n'
      + 'Продолжить?',
    )) return;
    setBusy(true); setError(''); setSeasonResult(null);
    try {
      const data = await adminRequest('/api/admin/season/reset', { confirm: seasonConfirm });
      setSeasonResult(data);
      setSeasonConfirm('');
    } catch (e) { fail(e); }
    setBusy(false);
  }

  /**
   * Награды рейтинга: сухой прогон показывает, кому и сколько уйдёт, боевой —
   * отправляет письма. Таблица призов живёт на сервере, панель её не считает.
   */
  /**
   * Ручное место в таблице закрытия сезона: закреплённый игрок встаёт первым,
   * остальные съезжают на строку вниз. По этой же таблице уходят призы.
   */
  async function pinSeasonPlace(board, userId, remove, place = 1) {
    setBusy(true); setError('');
    try {
      await adminRequest('/api/admin/season/previous/pin', { board, userId, remove, place });
      setPrevSeason(await adminRequest('/api/admin/season/previous?limit=30'));
    } catch (e) { fail(e); }
    setBusy(false);
  }

  /** Спросить номер места и закрепить игрока за ним (2.0.22: любое место). */
  function askAndPin(board, userId, currentPlace) {
    const raw = window.prompt('На какое место поставить игрока?', String(currentPlace || 1));
    if (raw == null) return;
    const place = Math.max(1, Math.floor(Number(raw) || 0));
    if (!place) return;
    pinSeasonPlace(board, userId, false, place);
  }

  /** Заморозить таблицы закрытия, чтобы их не переписал следующий сброс. */
  async function freezeSeasonBoards(release) {
    if (!release && !window.confirm(
      'Заморозить таблицы прошлого сезона?\n\n'
      + 'Панель и раздача наград будут показывать этот снимок, пока заморозку не снимут. '
      + 'Так рейтинги переживут старт бета-теста и любой массовый сброс.',
    )) return;
    setBusy(true); setError('');
    try {
      await adminRequest('/api/admin/season/previous/freeze', { release });
      setPrevSeason(await adminRequest('/api/admin/season/previous?limit=30'));
    } catch (e) { fail(e); }
    setBusy(false);
  }

  /** Снять дубли призов конкурса: сначала расчёт, потом удаление. */
  async function dedupeContest(dryRun) {
    if (!dryRun && !window.confirm(
      'Удалить лишние письма с призами конкурса?\n\n'
      + 'У каждого победителя останется одно, самое раннее. Уже забранные письма '
      + 'не трогаются — по ним кристаллы начислены, их видно в отчёте.',
    )) return;
    setBusy(true); setError('');
    try {
      setContestDedupe(await adminRequest('/api/admin/contest/dedupe', { dryRun }));
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function grantRatingRewards(dryRun) {
    const label = ratingBoard === 'prosperity' ? 'застройки' : 'арены';
    const whence = ratingSource === 'previous' ? 'по таблице на момент закрытия сезона' : 'по текущему рейтингу';
    if (!dryRun && !window.confirm(
      `Разослать награды рейтинга ${label} ${whence}?\n\n`
      + 'Призы уйдут письмами в игру победителям с 1 по 50 место. '
      + 'Повторное нажатие ничего не удвоит — уже награждённые пропускаются, '
      + 'но отменить отправку нельзя.',
    )) return;
    setBusy(true); setError('');
    try {
      const data = await adminRequest('/api/admin/rating/grant-rewards', { board: ratingBoard, dryRun, source: ratingSource });
      setRatingPayout(data);
    } catch (e) { fail(e); setRatingPayout(null); }
    setBusy(false);
  }

  function changeGrant(key, value) {
    setGrant((current) => ({ ...current, resources: { ...current.resources, [key]: Math.trunc(Number(value) || 0) } }));
    setGrantResult(null);
  }

  function changeGrantMaterial(key, value) {
    const n = Math.trunc(Number(value) || 0);
    setGrant((current) => {
      const next = { ...current.materials };
      if (n === 0) delete next[key]; else next[key] = n;
      return { ...current, materials: next };
    });
    setGrantResult(null);
  }

  async function submitGrant() {
    if (!player || !grant.reason.trim()) return;
    const resources = Object.fromEntries(Object.entries(grant.resources).filter(([, amount]) => amount !== 0));
    const materials = Object.fromEntries(Object.entries(grant.materials || {}).filter(([, amount]) => amount !== 0));
    if (Object.keys(resources).length === 0 && Object.keys(materials).length === 0) return;
    // Confirm before any change — show WHO (id + name) and WHAT (signed deltas).
    const deltas = [...Object.entries(resources), ...Object.entries(materials)]
      .map(([k, v]) => `${v > 0 ? '+' : ''}${v} ${k}`).join(', ');
    // 2.0.21: положительная выдача уходит письмом с кнопкой «Забрать» — и
    // ресурсы, и материалы. Админ должен понимать, что в профиле игрока цифры
    // не изменятся, пока тот не откроет почту.
    const positive = [...Object.values(resources), ...Object.values(materials)].some((v) => v > 0);
    const mailNote = positive ? '\n\nПоложительная выдача придёт игроку письмом в почту.' : '';
    if (!window.confirm(`Изменить ресурсы игрока?\n\nID: ${player.id}\nИмя: ${player.lordName || '—'}\n\nИзменение: ${deltas}\nПричина: ${grant.reason.trim()}${mailNote}`)) return;
    setBusy(true); setError('');
    try {
      const data = await adminRequest(`/api/admin/players/${encodeURIComponent(player.id)}/grant`, {
        resources, materials, reason: grant.reason.trim(),
      });
      setGrantResult(data.resources || data.result?.resources || data);
      setGrant({ resources: emptyGrant(), materials: {}, reason: '' });
      await loadPlayer();
    } catch (e) { fail(e); }
    setBusy(false);
  }

  const [worldBoss, setWorldBoss] = useState(null);

  /** Сколько заходов игрок уже потратил за сутки — сумма по окнам. */
  function worldBossAttacksUsed(data) {
    const byWindow = data?.player?.attacksByWindow || {};
    return Object.values(byWindow).reduce((sum, n) => sum + (Number(n) || 0), 0);
  }

  async function loadWorldBoss() {
    if (!player) return;
    setBusy(true); setError('');
    try {
      // Без тела adminRequest сам уходит в GET — как и ждёт роут диагностики.
      setWorldBoss(await adminRequest(`/api/admin/players/${encodeURIComponent(player.id)}/world-boss`));
    } catch (e) { fail(e); }
    setBusy(false);
  }

  /**
   * Таблицы закрывшегося сезона (2.0.21). После сброса живые рейтинги
   * показывают уже новый сезон, и понять, кто победил, стало неоткуда —
   * а награды раздаются именно по прошлому.
   */
  const [prevSeason, setPrevSeason] = useState(null);

  async function loadPrevSeason() {
    setBusy(true); setError('');
    try {
      setPrevSeason(await adminRequest('/api/admin/season/previous?limit=30'));
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function loadReport() {
    setBusy(true); setError('');
    try {
      const data = await adminRequest('/api/admin/economy/report');
      setReport(data.report);
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function runDrill() {
    setBusy(true); setError(''); setDrill(null);
    try {
      const data = await adminRequest('/api/admin/economy/season-drill', { sampleSize });
      setDrill(data.result);
    } catch (e) { fail(e); }
    setBusy(false);
  }

  function changeMailDraft(patch) {
    setMailDraft((current) => ({ ...current, ...patch }));
    setMailPreview(null); setMailResult(null);
  }

  function changeReward(key, value) {
    setMailDraft((current) => ({ ...current, rewards: { ...current.rewards, [key]: Math.max(0, Number(value) || 0) } }));
    setMailPreview(null); setMailResult(null);
  }

  async function previewMail() {
    setBusy(true); setError(''); setMailResult(null);
    try {
      const data = await adminRequest('/api/admin/mail/preview', mailDraft);
      setMailPreview(data);
    } catch (e) { fail(e); }
    setBusy(false);
  }

  async function sendMail() {
    if (!mailPreview) return;
    // Сверх лимита получателей backend требует явного подтверждения массовой
    // рассылки (защита от случайной отправки на сотни игроков).
    const overLimit = !!mailPreview.preview?.overLimit;
    if (overLimit && !window.confirm(
      `МАССОВАЯ РАССЫЛКА: получателей ${mailPreview.preview.recipientCount} — больше лимита ${mailPreview.preview.maxRecipients}.\n\nТочно отправить всем?`,
    )) return;
    setBusy(true); setError('');
    try {
      const data = await adminRequest('/api/admin/mail/send', {
        draft: mailPreview.draft,
        previewToken: mailPreview.previewToken,
        confirmLargeCampaign: overLimit || undefined,
      });
      setMailResult(data.result); setMailPreview(null);
    } catch (e) { fail(e); }
    setBusy(false);
  }

  const resources = report ? Object.keys(report.economy.balances) : [];
  const NAV_GROUPS = [
    { id: 'dashboard', label: 'Дашборд', items: 'Обзор · регистрации · аналитика' },
    { id: 'players', label: 'Игроки', items: 'Поиск · модерация · выдача' },
    { id: 'content', label: 'Рассылки', items: 'Почта игрокам' },
    { id: 'economy', label: 'Экономика', items: 'Ресурсы · воронка · гейты' },
    { id: 'system', label: 'Система', items: 'Журнал · обслуживание · сезон' },
  ];
  const ROLE_LABEL = { owner: 'Владелец', support: 'Саппорт', analyst: 'Аналитик' };

  return (
    <main className="admin-economy admin-shell" data-nav={nav}>
      <header className="admin-economy__head">
        <div><span className="admin-economy__eyebrow">AGE OF BLOOD · ADMIN</span><h1>Панель управления</h1></div>
        <div className="admin-shell__status">
          {role && <span className={`admin-shell__role is-${role}`}>{ROLE_LABEL[role] || role}</span>}
          <span className={`admin-economy__status ${report?.syntheticGate?.passed ? 'is-ok' : ''}`}>
            {report ? (report.syntheticGate.passed ? 'Баланс-гейт: PASS' : 'Баланс-гейт: FAIL') : 'Ожидание отчёта'}
          </span>
        </div>
      </header>

      <nav className="admin-shell__nav" aria-label="Разделы панели">
        {NAV_GROUPS.map((g) => (
          <button
            key={g.id}
            type="button"
            className={`admin-shell__navbtn${nav === g.id ? ' is-active' : ''}`}
            onClick={() => setNav(g.id)}
          >
            <b>{g.label}</b>
            <small>{g.items}</small>
          </button>
        ))}
      </nav>

      <section className="admin-economy__auth">
        <span className="admin-economy__session">Сессия активна · ключ в браузере не хранится</span>
        <button type="button" disabled={busy} onClick={loadReport}>Обновить отчёт</button>
        <button type="button" className="admin-economy__logout" onClick={onLogout}>Выйти из админки</button>
      </section>
      {error && <p className="admin-economy__error">{error}</p>}

      <section className="admin-economy__panel admin-liveops" data-group="dashboard">
        <div className="admin-mail__heading">
          <div>
            <h2>Что происходит сейчас</h2>
            <p>Онлайн и алерты — по всей базе. Запросы и ошибки — по текущему инстансу (на serverless их несколько).</p>
          </div>
          <button type="button" disabled={busy} onClick={loadLiveops}>Обновить</button>
        </div>
        {liveops ? (
          <>
            <div className="admin-economy__cards admin-retention__cards">
              <article><span>Онлайн (5 мин)</span><strong>{fmt(liveops.online5m)}</strong></article>
              <article><span>Онлайн (30 мин)</span><strong>{fmt(liveops.online30m)}</strong></article>
              <article><span>Активны за сутки</span><strong>{fmt(liveops.activeDay)}</strong></article>
              <article><span>Всего игроков</span><strong>{fmt(liveops.totalPlayers)}</strong></article>
            </div>
            <div className="admin-economy__cards admin-retention__cards">
              <article><span>Запросов / мин</span><strong>{fmt(liveops.instance?.requests1m || 0)}</strong></article>
              <article><span>Ошибок за 5 мин</span><strong className={liveops.instance?.errors5m ? 'is-negative' : ''}>{fmt(liveops.instance?.errors5m || 0)}</strong></article>
              <article><span>KV</span><strong className={liveops.kv?.ok ? 'is-positive' : 'is-negative'}>{liveops.kv?.ok ? `${liveops.kv.latencyMs} мс` : 'сбой'}</strong></article>
              <article><span>Аптайм инстанса</span><strong>{Math.round((liveops.instance?.uptimeSec || 0) / 60)} мин</strong></article>
            </div>
            <div className="admin-liveops__alerts">
              {(liveops.alerts || []).length === 0 && <p className="admin-mod__empty">Проблем не обнаружено.</p>}
              {(liveops.alerts || []).map((a) => (
                <div key={a.code} className={`admin-liveops__alert is-${a.level}`}>
                  <div className="admin-liveops__alert-head">
                    <b>{a.title}</b><span>{fmt(a.count)}</span>
                  </div>
                  <p>{a.hint}</p>
                  {!!(a.items || []).length && (
                    <ul>
                      {a.items.slice(0, 5).map((it, i) => (
                        <li key={i}>
                          <code>{it.userId}</code>
                          {it.orderId ? ` · заказ ${it.orderId}` : ''}
                          {it.usd ? ` · $${it.usd}` : ''}
                          {it.reason ? ` · ${it.reason}` : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </>
        ) : <p className="admin-mod__empty">Нажми «Обновить», чтобы увидеть текущее состояние.</p>}
      </section>

      <section className="admin-economy__panel admin-revenue" data-group="dashboard">
        <div className="admin-mail__heading">
          <div>
            <h2>Деньги: динамика и метрики</h2>
            <p>За 30 дней. ARPU — на всех игроков, ARPPU — только на платящих. Считается по реально выданным покупкам.</p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" disabled={busy} onClick={loadRevenue}>Загрузить</button>
            {revenue && <button type="button" onClick={() => exportCsv('revenue-daily.csv', revenue.daily)}>CSV</button>}
          </div>
        </div>
        {revenue && (
          <>
            <div className="admin-economy__cards admin-retention__cards">
              <article><span>Выручка всего</span><strong>${revenue.totalUsd}</strong></article>
              <article><span>Платящих</span><strong>{fmt(revenue.payers)} / {fmt(revenue.players)}</strong></article>
              <article><span>Конверсия</span><strong>{revenue.conversionPct}%</strong></article>
              <article><span>Повторные</span><strong>{revenue.repeatSharePct}%</strong></article>
            </div>
            <div className="admin-economy__cards admin-retention__cards">
              <article><span>ARPU</span><strong>${revenue.arpu}</strong></article>
              <article><span>ARPPU</span><strong>${revenue.arppu}</strong></article>
            </div>

            {/* 2.0.20: состояние интеграции ПЕРЕД цифрами кассы. Пустая касса по
                Stars ничего не значит сама по себе — сначала надо знать, жив ли
                бот: без токена счёт не создаётся ни у одного игрока. */}
            {telegram && (
              <div className="admin-tg">
                <h3>Telegram и Stars</h3>
                <div className="admin-economy__cards admin-retention__cards">
                  <article>
                    <span>Бот</span>
                    <strong className={telegram.bot.alive ? 'admin-tg--ok' : 'admin-tg--bad'}>
                      {telegram.bot.alive
                        ? `@${telegram.bot.info?.username || '—'}`
                        : (telegram.bot.configured ? 'не отвечает' : 'токен не задан')}
                    </strong>
                  </article>
                  <article>
                    <span>Приём Stars</span>
                    <strong className={telegram.stars.enabled ? 'admin-tg--ok' : 'admin-tg--bad'}>
                      {telegram.stars.enabled ? 'работает' : 'не работает'}
                    </strong>
                  </article>
                  <article>
                    <span>Токен</span>
                    <strong>{telegram.bot.configured ? `…${telegram.bot.tokenTail}` : '—'}</strong>
                  </article>
                  <article>
                    <span>Гостевой вход</span>
                    <strong>{telegram.miniApp.allowGuest ? 'разрешён' : 'выключен'}</strong>
                  </article>
                </div>
                {(telegram.stars.note || telegram.bot.error) && (
                  <p className="admin-tg__warn">⚠️ {telegram.stars.note || telegram.bot.error}</p>
                )}
              </div>
            )}

            {/* 2.0.8: чем именно платят. Раньше обе кассы — Telegram Stars и
                ончейн — складывались в одну сумму в долларах, и понять, что
                приносит мини-приложение, было нельзя. Звёзды показываем
                отдельным числом: в долларах они не видны вовсе. */}
            {revenue.byMethod && (
              <div className="admin-economy__cards admin-retention__cards">
                <article>
                  <span>⭐ Stars — списано</span>
                  <strong>{fmt(revenue.byMethod.stars.stars)} ⭐</strong>
                </article>
                <article>
                  <span>⭐ Stars — покупок</span>
                  <strong>{fmt(revenue.byMethod.stars.count)} · ${revenue.byMethod.stars.usd}</strong>
                </article>
                <article>
                  <span>⭐ Платящих через Stars</span>
                  <strong>{fmt(revenue.byMethod.stars.payers)}</strong>
                </article>
                <article>
                  <span>◎ Крипта — покупок</span>
                  <strong>{fmt(revenue.byMethod.crypto.count)} · ${revenue.byMethod.crypto.usd}</strong>
                </article>
              </div>
            )}

            {/* 2.0.20: оплаченные, но НЕ ВЫДАННЫЕ покупки за звёзды. Касса
                считает только выданное, поэтому живые платежи выглядели нулём —
                и «никто не покупал» было не отличить от «выдача упала».
                Здесь именно те игроки, у кого звёзды списаны, а товара нет. */}
            {!!(revenue.starsPending || []).length && (
              <div className="admin-stars-pending">
                <h3>⭐ Оплачено звёздами, но не выдано — {revenue.starsPending.length}</h3>
                <p className="admin-player__hint">
                  Звёзды у игроков списаны, товар не доехал. В кассу такие покупки не идут:
                  она считает только выданное.
                </p>
                <table className="admin-table">
                  <thead>
                    <tr><th>Игрок</th><th>Товар</th><th>⭐</th><th>Статус</th><th>Почему не выдано</th><th>Когда</th></tr>
                  </thead>
                  <tbody>
                    {revenue.starsPending.map((r) => (
                      <tr key={r.orderId}>
                        <td>{r.userId || '—'}</td>
                        <td>{r.productId || '—'}</td>
                        <td>{fmt(r.stars)}</td>
                        <td>{r.status}</td>
                        {/* 2.0.21 (аудит): без причины список был тупиком —
                            «пять заказов требуют разбора», а что с ними делать,
                            неизвестно. Чаще всего это полный рюкзак у игрока:
                            выдача ждёт свободных слотов и пройдёт сама. */}
                        <td>{FULFILL_ERRORS[r.errorCode] || r.errorCode || '—'}</td>
                        <td>{r.at ? new Date(r.at).toLocaleString('ru-RU') : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* 1.9.39: оплачено, но не выдано. Запись в историю покупок
                создаётся только вместе с выдачей, поэтому сорвавшийся заказ
                раньше не отражался в деньгах вообще — владелец узнавал о
                потерянном платеже только от игрока. */}
            {revenue.undelivered && revenue.undelivered.count > 0 && (
              <div className="admin-revenue__undelivered">
                <p className="admin-revenue__undelivered-head">
                  ⚠️ Требуют разбора: <b>{revenue.undelivered.count}</b> заказ(ов) ·
                  оплачено, но не выдано: <b>{revenue.undelivered.paidCount}</b> на <b>${revenue.undelivered.usd}</b> ·
                  спорных: <b>{revenue.undelivered.disputedCount}</b>
                  {revenue.paidTotalUsd != null && (
                    <span> · всего денег пришло ${revenue.paidTotalUsd}</span>
                  )}
                </p>
                <table className="admin-table admin-revenue__undelivered-table">
                  <thead>
                    <tr><th>Тип</th><th>Игрок</th><th>Товар</th><th>$</th><th>Статус</th><th>Когда</th></tr>
                  </thead>
                  <tbody>
                    {revenue.undelivered.orders.map((o) => (
                      <tr key={o.orderId} className={o.kind === 'paid' ? 'is-paid' : 'is-disputed'}>
                        <td>{o.kind === 'paid'
                          ? '💸 деньги в казне'
                          : `❓ платёж не найден (попыток: ${o.attempts})`}</td>
                        <td><code>{o.userId}</code></td>
                        <td>{o.productId}</td>
                        <td>{o.usd || '—'}</td>
                        <td>{o.status}</td>
                        <td>{o.at ? new Date(o.at).toLocaleString() : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="admin-revenue__undelivered-hint">
                  «Деньги в казне» — платёж подтверждён, товар не доехал: добивается
                  восстановлением заказа. «Платёж не найден» — сервер искал транзакцию
                  on-chain и не нашёл: нужен хеш перевода от самого игрока.
                </p>
              </div>
            )}
            <div className="admin-revenue__chart" aria-label="Выручка по дням">
              {(revenue.daily || []).map((d) => {
                const max = Math.max(...revenue.daily.map((x) => x.usd), 1);
                return <span key={d.date} title={`${d.date}: $${d.usd}`} style={{ height: `${Math.round((d.usd / max) * 100)}%` }} />;
              })}
            </div>
            {!!(revenue.topProducts || []).length && (
              <div className="admin-economy__table-wrap">
                <table>
                  <thead><tr><th>Товар</th><th>Выручка</th><th>Покупок</th></tr></thead>
                  <tbody>
                    {revenue.topProducts.map((p) => (
                      <tr key={p.productId}><td><code>{p.productId}</code></td><td>${p.usd}</td><td>{p.count}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Последние покупки за звёзды: кто, что и почём. Без этого списка
                Stars-касса видна только суммой, и разобрать обращение
                конкретного игрока по ней нельзя. */}
            {!!(revenue.starsRecent || []).length && (
              <div className="admin-economy__table-wrap">
                <div className="admin-mail__heading">
                  <h3>⭐ Последние покупки за Telegram Stars</h3>
                  <button type="button" onClick={() => exportCsv('stars-purchases.csv', revenue.starsRecent)}>CSV</button>
                </div>
                <table>
                  <thead><tr><th>Когда</th><th>Игрок</th><th>Товар</th><th>⭐</th><th>$</th></tr></thead>
                  <tbody>
                    {revenue.starsRecent.map((p) => (
                      <tr key={`${p.userId}-${p.at}-${p.productId}`}>
                        <td>{p.at ? new Date(p.at).toLocaleString() : '—'}</td>
                        <td>{p.userName} <code>{p.userId}</code></td>
                        <td>{p.productName || p.productId}</td>
                        <td>{fmt(p.stars)}</td>
                        <td>${p.usd}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      {/*
        ИГРОКИ ИЗ TELEGRAM (2.0.8).

        Метку ставит /api/init при валидной initData, поэтому здесь ровно те,
        кто открывал игру внутри мини-приложения. Старые профили метки не имеют
        и получат её при следующем входе — поэтому рядом с числом всегда стоит
        общая база, чтобы доля читалась честно.
      */}
      {revenue?.telegramAudience && (
        <section className="admin-economy__panel admin-tg" data-group="players">
          <div className="admin-mail__heading">
            <div>
              <h2>Игроки из Telegram</h2>
              <p>
                Считаются по входу через мини-приложение. Профили, не заходившие после
                обновления, появятся здесь при следующем входе.
              </p>
            </div>
            {!!revenue.telegramAudience.recent.length && (
              <button type="button" onClick={() => exportCsv('telegram-players.csv', revenue.telegramAudience.recent)}>CSV</button>
            )}
          </div>
          <div className="admin-economy__cards admin-retention__cards">
            <article>
              <span>Через Telegram</span>
              <strong>{fmt(revenue.telegramAudience.telegram)} / {fmt(revenue.telegramAudience.players)}</strong>
            </article>
            <article><span>Доля базы</span><strong>{revenue.telegramAudience.sharePct}%</strong></article>
            <article><span>Новых за период</span><strong>{fmt(revenue.telegramAudience.newInWindow)}</strong></article>
            <article><span>Заходили за 7 дней</span><strong>{fmt(revenue.telegramAudience.activeWeek)}</strong></article>
          </div>
          <div className="admin-economy__cards admin-retention__cards">
            <article><span>Платящих</span><strong>{fmt(revenue.telegramAudience.payers)}</strong></article>
            <article><span>Конверсия</span><strong>{revenue.telegramAudience.conversionPct}%</strong></article>
            <article><span>Принесли</span><strong>${revenue.telegramAudience.usd}</strong></article>
            <article><span>Звёздами</span><strong>{fmt(revenue.telegramAudience.stars)} ⭐</strong></article>
          </div>
          {revenue.telegramAudience.recent.length ? (
            <div className="admin-economy__table-wrap">
              <table>
                <thead>
                  <tr><th>Последний вход</th><th>Игрок</th><th>Telegram</th><th>Ур.</th><th>Первый вход</th><th>Покупки</th></tr>
                </thead>
                <tbody>
                  {revenue.telegramAudience.recent.map((p) => (
                    <tr key={p.userId}>
                      <td>{p.lastAt ? new Date(p.lastAt).toLocaleString() : '—'}</td>
                      <td>{p.userName} <code>{p.userId}</code></td>
                      <td>{p.tgUsername ? `@${p.tgUsername}` : '—'}{p.lang ? ` · ${p.lang}` : ''}</td>
                      <td>{p.lordLevel}</td>
                      <td>{p.firstAt ? new Date(p.firstAt).toLocaleDateString() : '—'}</td>
                      <td>{p.purchases ? `${p.purchases} · $${p.usd}${p.stars ? ` · ${fmt(p.stars)} ⭐` : ''}` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="admin-player__hint">
              Пока никто не заходил через Telegram после обновления — либо мини-приложение
              ещё не открывали, либо сервер запущен без TELEGRAM_BOT_TOKEN.
            </p>
          )}
        </section>
      )}

      {/* Призывы (1.9.39): сколько призвано и что выпало. Рядом с фактическим
          процентом — заявленный, чтобы расхождение было видно сразу. */}
      <section className="admin-economy__section">
        <div className="admin-economy__section-head">
          <div>
            <h2>Призывы: что выпадает</h2>
            <p>Отдельно алмазный/картовый алтарь и золотой. Процент — фактический по реальным призывам.</p>
          </div>
          <button type="button" disabled={busy} onClick={loadSummonStats}>Загрузить</button>
        </div>
        {summonStats && (
          <>
            <p className="admin-summon__since">{summonStats.since}</p>
            {['crystal', 'gold'].map((altar) => {
              const a = summonStats[altar];
              if (!a) return null;
              const declared = altar === 'crystal'
                ? Object.fromEntries((summonStats.declared || []).map((o) => [o.rarity, o.chance]))
                : null;
              return (
                <div key={altar} className="admin-summon__altar">
                  <h3>{altar === 'crystal' ? 'Алтарь за алмазы / карты' : 'Золотой алтарь'}</h3>
                  <div className="admin-economy__cards admin-retention__cards">
                    <article><span>Призвано героев</span><strong>{fmt(a.pulls)}</strong></article>
                    <article>
                      <span>Легендарных</span>
                      <strong>{fmt(a.legendary)} <small>({a.legendaryPct}%)</small></strong>
                    </article>
                    <article>
                      <span>Мифических</span>
                      <strong>{fmt(a.mythic)} <small>({a.mythicPct}%)</small></strong>
                    </article>
                    <article><span>Эпических</span><strong>{fmt(a.epic)} <small>({a.epicPct}%)</small></strong></article>
                  </div>
                  {declared && (
                    <p className="admin-summon__declared">
                      Заявлено в таблице шансов: мифик {declared.mythic}% · легендарка {declared.legendary}% · эпик {declared.epic}%
                    </p>
                  )}
                </div>
              );
            })}
            <p className="admin-summon__meta">
              Игроков всего: {fmt(summonStats.players)} · призывали хотя бы раз: {fmt(summonStats.summoners)}
            </p>
          </>
        )}

        {/* Правка бага перелива: epic/legendary → 1 звезда + карты-дубли по 1, у ВСЕХ. */}
        <div className="admin-summon__starcap" style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid rgba(255,255,255,0.12)' }}>
          <h3>1 звезда у epic/legendary + чистка карт (баг перелива)</h3>
          <p>
            Пока не было uncommon-героев, ~27% призывов выдавали легендарку вместо них — игроки набили лишние карты и звёзды.
            Кнопка ставит эпическим и легендарным героям ровно <b>1 звезду</b> и оставляет по <b>1 карте-дублю</b> (лишние убирает) у ВСЕХ игроков.
            Rare/common/mythic не трогаются. Необратимо.
          </p>
          <div className="admin-economy__row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" disabled={starCapBusy} onClick={() => runStarCap(true)}>Проверить (dry-run)</button>
            <button type="button" disabled={starCapBusy} onClick={() => runStarCap(false)} style={{ background: '#7a1f16', color: '#fff' }}>
              Применить у всех
            </button>
          </div>
          {starCap && (
            <p className="admin-summon__meta">
              {starCap.dryRun ? 'Предпросмотр (без записи)' : 'Готово'}: просканировано игроков {fmt(starCap.totalPlayers)}
              {' · '}затронуто {fmt(starCap.playersAffected)}
              {' · '}героев {fmt(starCap.heroesCapped)}
              {' · '}карт убрано {fmt(starCap.cardsRemoved)}
              {starCap.alreadyDone ? ` · уже обработано ранее ${fmt(starCap.alreadyDone)}` : ''}
              {starCap.saveFailed ? ` · ⚠ ошибок записи ${fmt(starCap.saveFailed)}` : ''}
            </p>
          )}
        </div>

        {/* 2026-09-13: откат звёзд, поднятых на баге «только пыль, без карт». */}
        <div className="admin-summon__starcap" style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid rgba(255,255,255,0.12)' }}>
          <h3>Откат звёзд с бага «только пыль» (13.09)</h3>
          <p>
            13.09 с 12:53 МСК звезду можно было поднять за одну пыль, без карт, а с 14:41 — без карт других героев
            той же редкости. Кнопка снимает у всех игроков именно эти звёзды (по журналу списаний, не ниже 1★) и
            <b> возвращает всё, что за них взято</b> — пыль и карты героя. Звёзды по правильной цене и до бага не
            трогаются. Вошедшим в игру откат делается сам; кнопка нужна для тех, кто не заходит.
          </p>
          <div className="admin-economy__row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" disabled={starBugBusy} onClick={() => runStarBug(true)}>Проверить (dry-run)</button>
            <button type="button" disabled={starBugBusy} onClick={() => runStarBug(false)} style={{ background: '#7a1f16', color: '#fff' }}>
              Откатить у всех
            </button>
          </div>
          {starBug && (
            <>
              <p className="admin-summon__meta">
                {starBug.dryRun ? 'Предпросмотр (без записи)' : 'Готово'}: просканировано игроков {fmt(starBug.totalPlayers)}
                {' · '}затронуто {fmt(starBug.playersAffected)}
                {' · '}звёзд снято {fmt(starBug.starsRemoved)}
                {' · '}пыли возвращено {fmt(starBug.dustRefunded)}
                {starBug.alreadyDone ? ` · уже обработано ранее ${fmt(starBug.alreadyDone)}` : ''}
                {starBug.saveFailed ? ` · ⚠ ошибок записи ${fmt(starBug.saveFailed)}` : ''}
              </p>
              {(starBug.affected || []).length > 0 && (
                <ul className="admin-summon__meta" style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                  {starBug.affected.map((a) => (
                    <li key={a.id}>
                      {a.name || a.id}: {a.heroes.map((h) => `${h.templateId} ${h.from}★→${h.to}★ (+${fmt(h.dust)} пыли${h.cards ? `, +${fmt(h.cards)} карт` : ''})`).join(', ')}
                    </li>
                  ))}
                </ul>
              )}
              {(starBug.checkManually || []).length > 0 && (
                <p className="admin-summon__meta">
                  ⚠ Журнал мог обрезаться (200 записей) — проверить вручную: {starBug.checkManually.join(', ')}
                </p>
              )}
            </>
          )}
        </div>
      </section>

      <section className="admin-economy__panel admin-tickets" data-group="players">
        <div className="admin-mail__heading">
          <div>
            <h2>Обращения игроков</h2>
            <p>Ответ уходит игроку обычным письмом в игру, обращение помечается отвеченным.</p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" disabled={busy} onClick={loadTickets}>Загрузить</button>
            {tickets && <button type="button" onClick={() => exportCsv('tickets.csv', tickets.tickets)}>CSV</button>}
          </div>
        </div>
        {tickets && (
          <div className="admin-economy__table-wrap">
            <p className="admin-player__hint">Всего {tickets.total}, открытых {tickets.open}</p>
            <table>
              <thead><tr><th>Когда</th><th>Игрок</th><th>Тема</th><th>Текст</th><th>Статус</th><th></th></tr></thead>
              <tbody>
                {(tickets.tickets || []).map((t) => (
                  <tr key={t.id}>
                    <td>{new Date(t.at).toLocaleString('ru-RU')}</td>
                    <td><button type="button" className="btn-tiny" onClick={() => loadPlayer(t.userId)}>{t.userName}</button></td>
                    <td>{t.subject}</td>
                    <td style={{ maxWidth: 280, fontSize: 12 }}>{t.body}</td>
                    <td>{t.status === 'answered' ? '✓ отвечено' : 'открыто'}</td>
                    <td>{t.status !== 'answered' && <button type="button" className="btn-tiny" disabled={busy || role === 'analyst'} onClick={() => answerTicket(t)}>Ответить</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!(tickets.tickets || []).length && <p className="admin-mod__empty">Обращений нет.</p>}
          </div>
        )}
      </section>

      <section className="admin-economy__panel admin-alliances" data-group="players">
        <div className="admin-mail__heading">
          <div>
            <h2>Альянсы</h2>
            <p>Состав, казна, босс и активные войны. «Загружено» меньше «в списке» — часть профилей не найдена (десинк).</p>
          </div>
          <button type="button" disabled={busy} onClick={loadAlliances}>Загрузить</button>
        </div>
        {alliances && (
          <div className="admin-economy__table-wrap">
            <p className="admin-player__hint">Альянсов: {alliances.total}</p>
            <table>
              <thead><tr><th>Название</th><th>Ур.</th><th>Состав</th><th>Магистр</th><th>Босс</th><th>Война</th><th>Действия</th></tr></thead>
              <tbody>
                {(alliances.alliances || []).map((a) => (
                  <tr key={a.id}>
                    <td>{a.tag ? `[${a.tag}] ` : ''}{a.name}</td>
                    <td>{a.level}</td>
                    <td>{a.membersLoaded}/{a.memberCount}</td>
                    <td>{a.ownerName || a.ownerId}</td>
                    <td>{a.boss ? `ур.${a.boss.level} · ${Math.round((a.boss.hp / (a.boss.maxHp || 1)) * 100)}%` : '—'}</td>
                    <td>{a.war ? `с ${a.war.opponentId}` : '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button type="button" className="btn-tiny" disabled={busy || role !== 'owner'} onClick={() => transferAlliance(a.id)}>Магистр</button>
                      {' '}
                      <button type="button" className="btn-tiny" disabled={busy || role !== 'owner'} onClick={() => disbandAlliance(a.id, a.name)}>Распустить</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!(alliances.alliances || []).length && <p className="admin-mod__empty">Альянсов пока нет.</p>}
          </div>
        )}
      </section>

      <section className="admin-economy__panel admin-segments" data-group="content">
        <div className="admin-mail__heading">
          <div>
            <h2>Сегменты игроков</h2>
            <p>Готовые выборки для адресной рассылки — вместо письма всей базе. «Написать» подставит список ID в форму почты.</p>
          </div>
          <button type="button" disabled={busy} onClick={loadSegments}>Загрузить</button>
        </div>
        {segments && (
          <div className="admin-economy__table-wrap">
            <p className="admin-player__hint">Всего игроков: {segments.totalPlayers}</p>
            <table>
              <thead><tr><th>Сегмент</th><th>Игроков</th><th>Примеры</th><th></th></tr></thead>
              <tbody>
                {(segments.segments || []).map((seg) => (
                  <tr key={seg.id}>
                    <td>{seg.label}<br /><small style={{ opacity: 0.6 }}>{seg.hint}</small></td>
                    <td><b>{fmt(seg.count)}</b></td>
                    <td style={{ fontSize: 11, opacity: 0.75 }}>{(seg.sample || []).map((p) => p.name).join(', ') || '—'}</td>
                    <td><button type="button" className="btn-tiny" disabled={!seg.count} onClick={() => mailToSegment(seg)}>Написать</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="admin-economy__panel admin-config" data-group="system">
        <div className="admin-mail__heading">
          <div>
            <h2>Баланс без деплоя</h2>
            <p>Значения применяются на всех инстансах в течение 30 секунд. Пустое поле — вернуть значение из кода. Менять может только владелец.</p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" disabled={busy} onClick={loadConfig}>Загрузить</button>
            {config && <button type="button" disabled={busy || role !== 'owner'} onClick={saveConfig}>Применить</button>}
          </div>
        </div>
        {config ? (
          <>
            {Object.entries(
              Object.entries(config.schema || {}).reduce((acc, [key, meta]) => {
                (acc[meta.group] = acc[meta.group] || []).push([key, meta]);
                return acc;
              }, {}),
            ).map(([group, items]) => (
              <div key={group} className="admin-config__group">
                <h3>{group}</h3>
                {items.map(([key, meta]) => (
                  <label key={key} className="admin-config__row">
                    <span className="admin-config__label">
                      {meta.label}
                      <small>{meta.hint}</small>
                    </span>
                    {meta.type === 'boolean' ? (
                      <select
                        value={String(configDraft[key] ?? '')}
                        onChange={(e) => setConfigDraft((d) => ({ ...d, [key]: e.target.value }))}
                      >
                        <option value="">из кода</option>
                        <option value="true">да</option>
                        <option value="false">нет</option>
                      </select>
                    ) : (
                      <input
                        type="number"
                        step="any"
                        min={meta.min}
                        max={meta.max}
                        placeholder={`из кода (${meta.min}…${meta.max})`}
                        value={configDraft[key] ?? ''}
                        onChange={(e) => setConfigDraft((d) => ({ ...d, [key]: e.target.value }))}
                      />
                    )}
                  </label>
                ))}
              </div>
            ))}
            {configResult && (
              <p className={Object.keys(configResult.rejected || {}).length ? 'admin-economy__error' : 'admin-player__hint'}>
                Применено: {Object.keys(configResult.applied || {}).length}
                {Object.keys(configResult.rejected || {}).length
                  ? ` · отклонено: ${Object.entries(configResult.rejected).map(([k, v]) => `${k} (${v})`).join(', ')}`
                  : ''}
              </p>
            )}
          </>
        ) : <p className="admin-mod__empty">Нажми «Загрузить», чтобы увидеть текущие настройки.</p>}
      </section>

      <section className="admin-economy__panel admin-audit" data-group="system">
        <div className="admin-mail__heading">
          <div>
            <h2>Журнал действий администраторов</h2>
            <p>Кто, когда и что сделал: выдачи, баны, рассылки, сброс сезона, вайп. Секреты не пишутся.</p>
          </div>
          <button type="button" disabled={busy} onClick={loadAudit}>Загрузить</button>
          {audit && <button type="button" onClick={() => exportCsv('admin-audit.csv', audit.entries)}>CSV</button>}
        </div>
        <div className="admin-mod__lookup">
          <label>Фильтр по действию<input value={auditFilter} placeholder="ban, grant, mail…" onChange={(e) => setAuditFilter(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && loadAudit()} /></label>
        </div>
        {audit && (
          <div className="admin-economy__table-wrap">
            <p className="admin-player__hint">Записей: {audit.total}</p>
            <table>
              <thead><tr><th>Когда</th><th>Роль</th><th>Действие</th><th>Кому</th><th>Детали</th></tr></thead>
              <tbody>
                {(audit.entries || []).map((e, i) => (
                  <tr key={`${e.at}-${i}`}>
                    <td>{new Date(e.at).toLocaleString('ru-RU')}</td>
                    <td>{ROLE_LABEL[e.role] || e.role}</td>
                    <td><code>{e.action}</code></td>
                    <td>{e.target ? <code>{e.target}</code> : '—'}</td>
                    <td className="admin-audit__meta">{Object.keys(e.meta || {}).length ? JSON.stringify(e.meta) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!(audit.entries || []).length && <p className="admin-mod__empty">Записей пока нет.</p>}
          </div>
        )}
      </section>

      <section data-group="dashboard" className="admin-economy__panel">
        <div className="admin-mail__heading">
          <div><h2>Обзор: регистрации и деньги</h2><p>Вся база из KV. «Месяц» — скользящие 30 дней. Кэш 60 секунд.</p></div>
          <button type="button" disabled={busy} onClick={loadStats}>Обновить</button>
        </div>
        {stats ? (
          <>
            <div className="admin-economy__cards admin-retention__cards">
              <article><span>Регистрации за день</span><strong>{fmt(stats.registeredDay)}</strong></article>
              <article><span>За неделю</span><strong>{fmt(stats.registeredWeek)}</strong></article>
              <article><span>За 30 дней</span><strong>{fmt(stats.registeredMonth)}</strong></article>
              <article><span>Всего игроков</span><strong>{fmt(stats.totalUsers)}</strong></article>
            </div>
            <div className="admin-economy__cards admin-retention__cards" style={{ marginTop: 8 }}>
              <article><span>💵 Выручка всего</span><strong>${(stats.revenueUsdTotal ?? 0).toFixed(2)}</strong></article>
              <article><span>💵 Выручка за 30 дней</span><strong>${(stats.revenueUsdMonth ?? 0).toFixed(2)}</strong></article>
              <article><span>Оплаченных заказов</span><strong>{fmt(stats.ordersPaidCount)}</strong></article>
            </div>
          </>
        ) : (
          <p className="admin-mod__empty">Загрузка статистики…</p>
        )}
      </section>

      {report?.registrations && (
        <section data-group="dashboard" className="admin-economy__panel">
          <h2>Регистрации игроков</h2>
          <div className="admin-economy__cards admin-retention__cards">
            <article><span>Всего за всё время</span><strong>{fmt(report.registrations.total)}</strong></article>
            <article><span>За неделю</span><strong>{fmt(report.registrations.week)}</strong></article>
            <article><span>За день</span><strong>{fmt(report.registrations.day)}</strong></article>
          </div>
        </section>
      )}

      <section data-group="system" className={`admin-economy__panel admin-maint ${maint?.active ? 'is-live' : ''}`}>
        <div className="admin-mail__heading">
          <div>
            <h2>Режим обслуживания</h2>
            <p>Пока включён — игроки видят экран «Идёт обновление» и не могут войти. Админка продолжает работать.</p>
          </div>
          <span className={`admin-economy__status ${maint?.active ? 'is-negative' : 'is-ok'}`}>
            {maint === null ? 'Загрузка…' : maint.active ? 'ВКЛЮЧЁН — игра закрыта' : 'Выключен — игра открыта'}
          </span>
        </div>
        <label>Сообщение игрокам
          <input
            type="text"
            maxLength={300}
            placeholder="Идёт обновление игры. Скоро вернёмся — прогресс сохранён."
            value={maintDraft.message}
            onChange={(e) => setMaintDraft((d) => ({ ...d, message: e.target.value }))}
          />
        </label>
        <label>Кому играть можно (ID через запятую)
          <input
            type="text"
            placeholder="например 123456789 — свой тестовый аккаунт"
            value={maintDraft.allowUserIds}
            onChange={(e) => setMaintDraft((d) => ({ ...d, allowUserIds: e.target.value }))}
          />
        </label>
        <p className="admin-player__hint">
          Эти аккаунты играют, пока игра закрыта для всех остальных. Пусто — закрыто для всех.
          ID берётся из карточки игрока (поле «ID»). До 10 штук.
        </p>
        <label>Ожидание, мин
          <input
            type="number"
            min="0"
            max="600"
            placeholder="—"
            value={maintDraft.etaMinutes}
            onChange={(e) => setMaintDraft((d) => ({ ...d, etaMinutes: e.target.value }))}
          />
        </label>
        <div className="admin-maint__actions">
          {maint?.active ? (
            <>
              <button type="button" className="is-ok" disabled={busy} onClick={() => toggleMaintenance(false)}>
                Открыть игру
              </button>
              {/* Режим уже включён: сохраняем текст и список допущенных, не выключая. */}
              <button type="button" disabled={busy} onClick={() => toggleMaintenance(true)}>
                Сохранить настройки
              </button>
            </>
          ) : (
            <button type="button" className="is-danger" disabled={busy} onClick={() => toggleMaintenance(true)}>
              Закрыть игру на обновление
            </button>
          )}
          <button type="button" disabled={busy} onClick={loadMaintenance}>Обновить статус</button>
        </div>
        {maint?.active && maint.since && (
          <p className="admin-maint__since">Включён {new Date(maint.since).toLocaleString('ru-RU')}</p>
        )}
        {maint?.active && (
          <p className={`admin-economy__status ${maint.allowUserIds?.length ? 'is-ok' : 'is-negative'}`}>
            {maint.allowUserIds?.length
              ? `Играть могут: ${maint.allowUserIds.join(', ')}`
              : 'Играть не может никто.'}
          </p>
        )}
        <div className="admin-maint__actions" style={{ marginTop: 12, borderTop: '1px solid rgba(246,205,95,0.25)', paddingTop: 12 }}>
          <button type="button" className="is-danger" disabled={busy} onClick={startBetaTest}>
            🧪 Начать бета-тест (30 дней, ПОЛНЫЙ сброс прогресса)
          </button>
        </div>
      </section>

      {report && (
        <>
          <section data-group="economy" className="admin-economy__cards">
            <article><span>Игроков</span><strong>{report.players}</strong></article>
            <article><span>Медианный герой</span><strong>{report.progression.medianLeadHeroLevel}</strong></article>
            <article><span>Телеметрия</span><strong>{report.economy.telemetryPlayers}/{report.players}</strong></article>
            <article className={report.anomalies.total ? 'is-danger' : 'is-ok'}><span>Аномалии</span><strong>{report.anomalies.total}</strong></article>
          </section>

          <section data-group="economy" className="admin-economy__panel">
            <h2>Потоки ресурсов</h2>
            <div className="admin-economy__table-wrap"><table><thead><tr><th>Ресурс</th><th>Баланс</th><th>Источники</th><th>Расходы</th><th>Net</th></tr></thead>
              <tbody>{resources.map((key) => <tr key={key}><td>{RESOURCE_LABELS[key] || key}</td><td>{fmt(report.economy.balances[key])}</td><td className="is-positive">+{fmt(report.economy.sources[key])}</td><td className="is-negative">−{fmt(report.economy.sinks[key])}</td><td>{fmt(report.economy.net[key])}</td></tr>)}</tbody>
            </table></div>
          </section>

          <section data-group="economy" className="admin-economy__split">
            <article className="admin-economy__panel"><h2>PvP-лиги</h2>{Object.entries(report.progression.pvpTiers).map(([tier, count]) => <div className="admin-economy__metric" key={tier}><span>{tier}</span><b>{count}</b></div>)}</article>
            <article className="admin-economy__panel"><h2>Синтетический контроль</h2>{report.syntheticGate.gates.map((gate) => <div className="admin-economy__metric" key={gate.id}><span>{gate.label}</span><b className={gate.pass ? 'is-positive' : 'is-negative'}>{gate.value} · {gate.pass ? 'PASS' : 'FAIL'}</b></div>)}</article>
          </section>

          <section data-group="economy" className="admin-economy__panel"><h2>Первые 60 минут</h2>{report.firstSessionGate.gates.map((gate) => <div className="admin-economy__metric" key={gate.id}><span>{gate.label}</span><b className={gate.pass ? 'is-positive' : 'is-negative'}>{gate.value} · {gate.pass ? 'PASS' : 'FAIL'}</b></div>)}</section>

          <section data-group="economy" className="admin-economy__panel admin-retention">
            <div className="admin-mail__heading"><div><h2>Удержание и воронка</h2><p>Профильная аналитика: переживает перезапуск сервера и не показывается игрокам.</p></div><span className="admin-economy__status">{report.retention.players} профилей</span></div>
            <div className="admin-economy__cards admin-retention__cards">
              <article><span>Обучение завершили</span><strong>{report.retention.funnel.tutorialCompleted}</strong></article>
              <article><span>Первый бой</span><strong>{report.retention.funnel.firstBattle}</strong></article>
              <article><span>Покупатели</span><strong>{report.retention.funnel.purchasers}</strong></article>
              <article><span>Пропустили обучение</span><strong>{report.retention.funnel.tutorialSkipped}</strong></article>
            </div>
            <div className="admin-economy__split">
              <article><h3>Возврат игроков</h3>{Object.entries(report.retention.retention).map(([day, value]) => <div className="admin-economy__metric" key={day}><span>{day.toUpperCase()} · {value.retained}/{value.eligible}</span><b>{value.pct}%</b></div>)}</article>
              <article><h3>Критические потери</h3>{report.retention.funnel.dropoffs.map((row) => <div className="admin-economy__metric" key={`${row.from}-${row.to}`}><span>{row.from} → {row.to}</span><b className={row.lossPct > 50 ? 'is-negative' : ''}>−{row.lost} · {row.lossPct}%</b></div>)}</article>
            </div>
          </section>
        </>
      )}

      <section data-group="system" className="admin-economy__panel admin-economy__drill">
        <div><h2>Репетиция сезонного сброса</h2><p>Только копии профилей. Живые данные и хранилище не изменяются.</p></div>
        <label>Профилей<input type="number" min="1" max="50" value={sampleSize} onChange={(e) => setSampleSize(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} /></label>
        <button type="button" disabled={busy} onClick={runDrill}>Запустить copy-only drill</button>
        {drill && <div className={`admin-economy__drill-result ${drill.passed ? 'is-ok' : 'is-danger'}`}><strong>{drill.passed ? 'PASS' : 'FAIL'}</strong><span>Проверено {drill.tested}/{drill.requested}</span><span>Live mutation: {String(drill.liveDataMutated)}</span><span>{drill.fromSeasonId} → {drill.toSeasonId}</span></div>}
      </section>

      <section data-group="content" className="admin-economy__panel admin-mail">
        <div className="admin-mail__heading">
          <div><h2>Рассылки в игровую почту</h2><p>Сначала рассчитайте получателей и общий объём наград. После любого изменения нужен новый расчёт.</p></div>
          <span className="admin-economy__status">Двухэтапная отправка</span>
        </div>

        <div className="admin-mail__form">
          <label>Тип письма
            <select value={mailDraft.type} onChange={(e) => {
              const type = e.target.value;
              changeMailDraft({ type, rewards: type === 'news' ? Object.fromEntries(Object.keys(mailDraft.rewards).map((key) => [key, 0])) : mailDraft.rewards });
            }}>
              <option value="news">Новости</option><option value="gift">Подарок</option>
              <option value="compensation">Компенсация</option><option value="system">Системное</option>
            </select>
          </label>
          <label>Получатели
            <select value={mailDraft.audience.type} onChange={(e) => changeMailDraft({ audience: { ...mailDraft.audience, type: e.target.value } })}>
              <option value="all">Все игроки</option><option value="active_30d">Активные за 30 дней</option><option value="user_ids">По ID игроков</option>
            </select>
          </label>
          <label>Срок, дней<input type="number" min="1" max="30" value={mailDraft.expiresDays} onChange={(e) => changeMailDraft({ expiresDays: e.target.value })} /></label>
        </div>
        {mailDraft.audience.type === 'user_ids' && (
          <label>ID игроков через запятую<textarea rows="2" value={mailDraft.audience.userIds} onChange={(e) => changeMailDraft({ audience: { ...mailDraft.audience, userIds: e.target.value } })} /></label>
        )}
        <label>Заголовок<input maxLength="80" value={mailDraft.title} onChange={(e) => changeMailDraft({ title: e.target.value })} /></label>
        <label>Текст письма<textarea rows="4" maxLength="2000" value={mailDraft.body} onChange={(e) => changeMailDraft({ body: e.target.value })} /></label>

        <div className="admin-mail__rewards">
          <h3>Награда одному игроку</h3>
          {Object.keys(mailDraft.rewards).map((key) => (
            <label key={key}>{RESOURCE_LABELS[key] || key}<input type="number" min="0" disabled={mailDraft.type === 'news'} value={mailDraft.rewards[key]} onChange={(e) => changeReward(key, e.target.value)} /></label>
          ))}
        </div>

        <button type="button" disabled={busy || !mailDraft.title || !mailDraft.body} onClick={previewMail}>Рассчитать рассылку</button>

        {mailPreview && (
          <div className="admin-mail__preview">
            <strong>Получателей: {mailPreview.preview.recipientCount}</strong>
            {mailPreview.preview.overLimit && (
              <small className="is-negative">
                ⚠ Больше лимита {mailPreview.preview.maxRecipients} — отправка потребует отдельного подтверждения.
              </small>
            )}
            <div>{Object.entries(mailPreview.preview.rewardTotals || {}).length
              ? Object.entries(mailPreview.preview.rewardTotals).map(([key, amount]) => <span key={key}>{RESOURCE_LABELS[key] || key}: {fmt(amount)}</span>)
              : <span>Без награды</span>}</div>
            <small>Подтверждение действует 10 минут. Рассылка сразу появится в ящиках игроков.</small>
            <button type="button" className="admin-mail__send" disabled={busy} onClick={sendMail}>Подтвердить и отправить</button>
          </div>
        )}
        {mailResult && <div className="admin-mail__success"><strong>Рассылка отправлена</strong><span>Доставлено: {mailResult.delivered}</span>{mailResult.alreadyDelivered > 0 && <span>Уже было доставлено: {mailResult.alreadyDelivered}</span>}<span>ID: {mailResult.campaignId}</span></div>}
      </section>

      <section data-group="players" className="admin-economy__panel admin-mod">
        <div className="admin-mail__heading">
          <div><h2>Модерация игроков</h2><p>Подозрительные события, профиль безопасности и защитные действия.</p></div>
          <button type="button" disabled={busy} onClick={loadSecurityEvents}>Загрузить события</button>
        </div>

        {securityEvents && (
          <div className="admin-economy__table-wrap">
            <div className="admin-mod__count">Всего событий: {securityEvents.total ?? securityEvents.events?.length ?? 0}</div>
            <table>
              <thead><tr><th>userId</th><th>Действие</th><th>Причина</th><th>Уровень</th><th>Meta</th></tr></thead>
              <tbody>
                {(securityEvents.events || []).map((ev, i) => (
                  <tr key={ev.id || `${ev.userId}-${i}`}>
                    <td>{ev.userId}</td><td>{ev.action}</td><td>{ev.reason}</td>
                    <td className={ev.severity === 'high' || ev.severity === 'critical' ? 'is-negative' : ''}>{ev.severity}</td>
                    <td className="admin-mod__meta">{ev.meta != null ? JSON.stringify(ev.meta) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!(securityEvents.events || []).length && <p className="admin-mod__empty">Событий не найдено.</p>}
          </div>
        )}

        <div className="admin-mod__lookup">
          <label>ID игрока<input value={modUserId} onChange={(e) => setModUserId(e.target.value)} placeholder="userId" /></label>
          <button type="button" disabled={busy || !modUserId.trim()} onClick={lookupModUser}>Найти профиль</button>
        </div>

        {modProfile && (
          <div className="admin-mod__profile">
            <div className="admin-mail__heading">
              <div><h3>Профиль безопасности · {modProfile.userId}</h3></div>
              <div className="admin-mod__flags">
                <span className={modProfile.security?.suspicious ? 'is-negative' : 'is-positive'}>Подозрительный: {String(!!modProfile.security?.suspicious)}</span>
                <span className={modProfile.security?.walletBanned ? 'is-negative' : 'is-positive'}>Кошелёк-бан: {String(!!modProfile.security?.walletBanned)}</span>
              </div>
            </div>
            <div className="admin-economy__cards admin-retention__cards">
              <article><span>Suspicious score</span><strong>{modProfile.security?.suspiciousScore ?? 0}</strong></article>
              <article><span>Claims</span><strong>{modProfile.security?.claimsCount ?? 0}</strong></article>
              <article><span>Soft-locks</span><strong>{Object.keys(modProfile.security?.softLocks || {}).length}</strong></article>
              <article><span>Логи (res/pvp/battle)</span><strong>{(modProfile.security?.resourcesLog?.length || 0)}/{(modProfile.security?.pvpLog?.length || 0)}/{(modProfile.security?.battleLog?.length || 0)}</strong></article>
            </div>

            {modProfile.security?.softLocks && Object.keys(modProfile.security.softLocks).length > 0 && (
              <div className="admin-mod__softlocks">
                {Object.entries(modProfile.security.softLocks).map(([area, val]) => (
                  <div className="admin-economy__metric" key={area}><span>{area}</span><b className="is-negative">{typeof val === 'object' ? JSON.stringify(val) : String(val)}</b></div>
                ))}
              </div>
            )}

            <div className="admin-mod__actions">
              <button type="button" disabled={busy} onClick={() => markSuspicious({ suspicious: !modProfile.security?.suspicious })}>
                {modProfile.security?.suspicious ? 'Снять пометку' : 'Пометить подозрительным'}
              </button>
              <button type="button" disabled={busy} onClick={() => markSuspicious({ walletBanned: !modProfile.security?.walletBanned })}>
                {modProfile.security?.walletBanned ? 'Снять бан кошелька' : 'Забанить кошелёк'}
              </button>
            </div>

            <div className="admin-mod__softlock-form">
              <h4>Soft-lock области</h4>
              <label>Область
                <select value={softLock.area} onChange={(e) => setSoftLock({ ...softLock, area: e.target.value })}>
                  {SOFT_LOCK_AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              </label>
              <label>Состояние
                <select value={softLock.enabled ? 'on' : 'off'} onChange={(e) => setSoftLock({ ...softLock, enabled: e.target.value === 'on' })}>
                  <option value="on">Включить блокировку</option><option value="off">Снять блокировку</option>
                </select>
              </label>
              <label>Причина<input value={softLock.reason} onChange={(e) => setSoftLock({ ...softLock, reason: e.target.value })} /></label>
              <button type="button" disabled={busy} onClick={applySoftLock}>Применить soft-lock</button>
            </div>
          </div>
        )}
      </section>

      <section data-group="dashboard" className="admin-economy__panel admin-analytics">
        <div className="admin-mail__heading">
          <div><h2>Аналитика / мониторинг</h2><p>Последние события телеметрии, новые сверху.</p></div>
          <button type="button" disabled={busy} onClick={loadAnalytics}>Загрузить события</button>
        </div>
        {analytics && (
          <div className="admin-economy__table-wrap">
            <table>
              <thead><tr><th>Когда</th><th>Игрок</th><th>Что произошло</th><th>Подробности</th></tr></thead>
              <tbody>
                {(analytics.events || []).map((ev, i) => (
                  <tr key={ev.id || `${ev.event}-${i}`}>
                    <td>{eventWhen(ev)}</td>
                    <td>{ev.userId || '—'}</td>
                    {/* 2.0.21 (замечание владельца: «должно писать, такой-то
                        сделал это, а там вообще непонятно»). Раньше в колонке
                        стоял технический ключ события вида battle_pvp_win, а
                        рядом — сырой JSON. Теперь строка читается по-русски. */}
                    <td>{eventTitle(ev)}</td>
                    <td className="admin-mod__meta">{eventDetails(ev)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!(analytics.events || []).length && <p className="admin-mod__empty">Событий не найдено.</p>}
          </div>
        )}
      </section>

      <section data-group="players" className="admin-economy__panel admin-player">
        <div className="admin-mail__heading">
          <div><h2>Управление игроком</h2><p>Просмотр профиля и начисление ресурсов (дельты, могут быть отрицательными).</p></div>
        </div>
        <div className="admin-mod__lookup">
          <label>Поиск игрока<input value={playerQuery} onChange={(e) => setPlayerQuery(e.target.value)} placeholder="ник, email или ID (пусто = все)" onKeyDown={(e) => e.key === 'Enter' && searchPlayers()} /></label>
          <button type="button" disabled={busy} onClick={searchPlayers}>Найти</button>
        </div>

        {playerList && (
          <div className="admin-economy__table-wrap" style={{ marginBottom: 12 }}>
            <p className="admin-player__hint">
              Найдено {playerList.total}, показано {playerList.shown}
              {playerList.totalPlayers != null && ` · всего в базе ${playerList.totalPlayers}`}
              {playerList.source === 'memory' && ' ⚠️ только память инстанса'}. Клик — открыть.
            </p>
            <table>
              <thead><tr><th>Ник</th><th>TG</th><th>ID</th><th>Ур.</th><th>💎</th><th>Вложил $</th><th>Email</th></tr></thead>
              <tbody>
                {(playerList.players || []).map((p) => (
                  <tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => loadPlayer(p.id)}>
                    <td>{p.lordName || '—'}</td>
                    <td>{p.username ? `@${p.username}` : '—'}</td>
                    <td><code>{p.id}</code></td>
                    <td>{p.lordLevel ?? '—'}</td>
                    <td>{fmt(p.crystals || 0)}</td>
                    <td>{p.realMoneyUsd ? `$${p.realMoneyUsd}` : '—'}</td>
                    <td>{p.email || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!(playerList.players || []).length && <p className="admin-mod__empty">Игроки не найдены.</p>}
          </div>
        )}

        {/* Кто сколько вложил реальных денег — сводка по никам. */}
        <div className="admin-mod__lookup">
          <button type="button" disabled={busy} onClick={loadDeposits}>💰 Кто сколько вложил</button>
          {deposits && <button type="button" onClick={() => exportCsv('deposits.csv', deposits.payers)}>CSV</button>}
        </div>
        {deposits && (
          <div className="admin-economy__table-wrap" style={{ marginBottom: 12 }}>
            <p className="admin-player__hint">
              Плательщиков {deposits.payersCount} из {deposits.totalPlayers} · всего ${deposits.totalUsd}
              {deposits.source === 'memory' && ' ⚠️ только память инстанса'}
            </p>
            <table>
              <thead><tr><th>#</th><th>Ник</th><th>TG</th><th>Вложил $</th><th>Покупок</th><th>💎 куплено</th><th>Последняя</th></tr></thead>
              <tbody>
                {(deposits.payers || []).map((p, i) => (
                  <tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => loadPlayer(p.id)}>
                    <td>{i + 1}</td>
                    <td>{p.lordName || '—'}</td>
                    <td>{p.username ? `@${p.username}` : '—'}</td>
                    <td><b>${p.usd}</b></td>
                    <td>{p.purchases}</td>
                    <td>{fmt(p.lifetimeDiamonds || 0)}</td>
                    <td>{p.lastPurchaseAt ? new Date(p.lastPurchaseAt).toLocaleDateString('ru-RU') : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!(deposits.payers || []).length && <p className="admin-mod__empty">Платежей пока нет.</p>}
          </div>
        )}

        <div className="admin-mod__lookup">
          <label>ID игрока<input value={playerId} onChange={(e) => setPlayerId(e.target.value)} placeholder="userId" /></label>
          <button type="button" disabled={busy || !playerId.trim()} onClick={() => loadPlayer()}>Загрузить игрока</button>
        </div>

        {player && (
          <div className="admin-player__view">
            <p className="admin-player__identity">
              <strong>{player.lordName || '—'}</strong>
              <code>{String(player.id || '').replace(/^guest_(\d+)$/, '#$1')}</code>
              {player.isTestAccount && <span className="admin-player__testflag">ТЕСТ</span>}
              <button type="button" className="admin-danger-btn" disabled={busy} onClick={deletePlayer} style={{ marginLeft: 'auto' }}>🗑 Удалить игрока</button>
            </p>
            <div className="admin-economy__cards admin-retention__cards">
              <article><span>Lord level</span><strong>{player.lordLevel}</strong></article>
              <article><span>Куплено алмазов</span><strong>{fmt(player.purchasedDiamonds || 0)}</strong></article>
              <article><span>Героев</span><strong>{player.heroesCount ?? player.heroes?.length ?? 0}</strong></article>
              <article><span>Активность</span><strong className="admin-player__ts">{player.lastActive || '—'}</strong></article>
            </div>

            <h3>Ресурсы</h3>
            <div className="admin-mail__rewards admin-player__resources">
              {Object.entries(player.resources || {}).map(([key, value]) => (
                <div className="admin-economy__metric" key={key}><span>{PLAYER_RESOURCE_LABELS[key] || key}</span><b>{fmt(value)}</b></div>
              ))}
            </div>

            {player.progress && (
              <>
                <h3>Прогресс и победы по режимам</h3>
                <div className="admin-economy__cards admin-retention__cards">
                  <article><span>🕳 Данж (глубина)</span><strong>{player.progress.dungeonFloor}</strong></article>
                  <article><span>🗼 Башня (этаж)</span><strong>{player.progress.towerFloor}</strong></article>
                  <article><span>🗺 Карта (этапов)</span><strong>{player.progress.mapStagesCleared}</strong></article>
                  <article><span>🏅 Рейтинг арены</span><strong>{fmt(player.progress.arenaRating)}</strong></article>
                </div>
                <div className="admin-mail__rewards admin-player__resources">
                  <div className="admin-economy__metric"><span>Всего побед</span><b>{fmt(player.progress.totalWins)}</b></div>
                  <div className="admin-economy__metric"><span>Поражений</span><b>{fmt(player.progress.totalLosses)}</b></div>
                  <div className="admin-economy__metric"><span>🕳 Побед в данже</span><b>{fmt(player.progress.winsByMode.dungeon)}</b></div>
                  <div className="admin-economy__metric"><span>🗼 Побед в башне</span><b>{fmt(player.progress.winsByMode.tower)}</b></div>
                  <div className="admin-economy__metric"><span>🗺 Побед на карте</span><b>{fmt(player.progress.winsByMode.map)}</b></div>
                  <div className="admin-economy__metric"><span>🌊 Побед в волнах</span><b>{fmt(player.progress.winsByMode.waves)}</b></div>
                  <div className="admin-economy__metric"><span>⚔ Побед в PvP</span><b>{fmt(player.progress.winsByMode.pvp)}</b></div>
                </div>

                {/* Мировой босс: сколько нанёс и сколько заходов сделал
                    (2.0.21, замечание владельца «нет, кто сколько нанёс и
                    сколько боёв сделал»). Данные лежали в состоянии события, и
                    роут для них был, но панель их не показывала — приходилось
                    верить игроку на слово. */}
                <div className="admin-mail__heading" style={{ marginTop: 12 }}>
                  <div><h3 style={{ margin: 0 }}>🐲 Мировой босс — сегодня</h3></div>
                  <button type="button" disabled={busy} onClick={loadWorldBoss}>Показать урон и заходы</button>
                </div>
                {worldBoss && (
                  <div className="admin-mail__rewards admin-player__resources">
                    <div className="admin-economy__metric"><span>Нанесено урона</span><b>{fmt(worldBoss.player?.damage || 0)}</b></div>
                    <div className="admin-economy__metric"><span>Лучший заход</span><b>{fmt(worldBoss.player?.best || 0)}</b></div>
                    <div className="admin-economy__metric"><span>Место в рейтинге</span><b>{worldBoss.player?.rank ? `#${worldBoss.player.rank}` : '—'}</b></div>
                    <div className="admin-economy__metric"><span>Заходов сделано</span><b>{worldBossAttacksUsed(worldBoss)}</b></div>
                    <div className="admin-economy__metric"><span>Атак осталось</span><b>{worldBoss.attacksLeft ?? '—'}</b></div>
                    <div className="admin-economy__metric"><span>Награда забрана</span><b>{worldBoss.player?.rankClaimed ? 'да' : 'нет'}</b></div>
                  </div>
                )}
              </>
            )}

            <h3>Кошелёк и реальные деньги</h3>
            <div className="admin-economy__cards admin-retention__cards">
              <article><span>💵 Занёс реальных денег</span><strong>${(player.realMoneyUsd ?? 0).toFixed(2)}</strong></article>
              <article><span>💎 Алмазы (баланс)</span><strong>{fmt(player.wallet?.crystals || 0)}</strong></article>
              <article><span>💎 Куплено (не потрачено)</span><strong>{fmt(player.wallet?.purchasedCrystals || 0)}</strong></article>
              <article><span>🩸 Кровавые рубины</span><strong>{fmt(player.wallet?.bloodRubies || 0)}</strong></article>
            </div>
            <div className="admin-mail__rewards admin-player__resources">
              <div className="admin-economy__metric" style={{ flexBasis: '100%' }}>
                <span>Кошелёк (Solana)</span>
                <b>{player.wallet?.address ? <code>{player.wallet.address}</code> : '— не привязан'}</b>
              </div>
              {player.wallet?.tokenBalance != null && (
                <div className="admin-economy__metric"><span>Токен BLOOD</span><b>{player.wallet.tokenBalance}</b></div>
              )}
            </div>
            {player.purchases?.recent?.length > 0 && (
              <div className="admin-economy__table-wrap" style={{ marginTop: 8 }}>
                <table>
                  <thead><tr><th>Товар</th><th>Сумма</th><th>Валюта</th><th>Статус</th><th>Когда</th></tr></thead>
                  <tbody>
                    {player.purchases.recent.map((p, i) => (
                      <tr key={i}><td>{p.productId || '—'}</td><td>{p.amount ?? '—'}</td><td>{p.currency || '—'}</td><td>{p.status || '—'}</td><td className="admin-player__ts">{p.at || '—'}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Просмотр глазами игрока: игра открывается с его состоянием, но
                любое действие заблокировано — ни ресурсы, ни прогресс не
                изменятся, и в журнале игрока не появится чужих следов. */}
            <div className="admin-mod__lookup" style={{ marginBottom: 8 }}>
              <a
                className="admin-shell__navbtn"
                href={`/admin/view/${encodeURIComponent(player.id)}`}
                target="_blank"
                rel="noreferrer"
                style={{ textDecoration: 'none' }}
              >
                👁 Открыть глазами игрока (только чтение)
              </a>
            </div>

            <h3>Герои</h3>
            <div className="admin-mod__lookup" style={{ marginBottom: 8 }}>
              <button type="button" disabled={busy} onClick={() => grantHeroes('legendary')}>👑 Выдать все легендарки</button>
              <button type="button" disabled={busy} onClick={() => grantHeroes('mythic')}>✦ Выдать всех мификов</button>
            </div>
            <div className="admin-economy__table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Имя</th><th>Редкость</th><th>Ур.</th><th>★</th><th>Мощь</th>
                    <th>Характеристики</th><th>Навыки</th><th>Экспертиза героя</th><th>Надето</th>
                  </tr>
                </thead>
                <tbody>
                  {(player.heroes || []).map((h) => (
                    <tr key={h.id}>
                      <td>{h.name}</td>
                      <td>{h.rarity}</td>
                      {/* Уровень выше потолка подсвечиваем: это след ручной
                          правки или старого бага, а не обычной прокачки. */}
                      <td className={h.level > 50 ? 'is-negative' : undefined}>{h.level}</td>
                      <td>{h.stars}</td>
                      {/* Разбор мощи: по нему видно, ЧЕМ набрана цифра —
                          уровнями, звёздами, характеристиками или снаряжением. */}
                      <td title={h.powerParts
                        ? Object.entries(POWER_PART_LABELS)
                          .map(([k, label]) => `${label}: ${fmt(h.powerParts[k] || 0)}`).join('\n')
                        : 'разбор недоступен'}>
                        {h.powerParts ? fmt(h.powerParts.total) : '—'}
                        {h.powerParts && (
                          <small style={{ display: 'block', color: '#8997ae' }}>
                            {Object.entries(POWER_PART_LABELS)
                              .filter(([k]) => Number(h.powerParts[k]) > 0)
                              .map(([k, label]) => `${label} ${fmt(h.powerParts[k])}`)
                              .join(' · ')}
                          </small>
                        )}
                      </td>
                      {/* Характеристики: базовый уровень — 1, поэтому «выше 1»
                          и значит «вложено». Полный список — в подсказке. */}
                      {/* Везде сначала ЧИСЛО вложенных уровней, потом расшифровка.
                          Прочерк читался как «панель не показывает», хотя
                          означал «не прокачано» — теперь видно 0 и из скольких. */}
                      <td title={Object.entries(h.statLevels || {})
                        .map(([k, v]) => `${STAT_LABELS[k] || k}: ${v}`).join('\n')}>
                        <b>{statPointsSpent(h)}</b> ур.
                        <small style={{ display: 'block', color: '#8997ae' }}>
                          {describeLevels(h.statLevels, STAT_LABELS, 1)}
                        </small>
                      </td>
                      <td title={(h.skills || []).map((sk) => `${sk.name}: ${sk.level}`).join('\n')}>
                        <b>{(h.skills || []).reduce((sum, sk) => sum + Number(sk.level || 0), 0)}</b> ур.
                        <small style={{ display: 'block', color: '#8997ae' }}>
                          {(h.skills || []).filter((sk) => sk.level > 0).length} из {(h.skills || []).length} навыков
                          {(h.skills || []).some((sk) => sk.level > 0)
                            ? `: ${(h.skills || []).filter((sk) => sk.level > 0).map((sk) => `${sk.name} ${sk.level}`).join(' · ')}`
                            : ''}
                        </small>
                      </td>
                      <td title={Object.entries(h.expertise || {})
                        .map(([k, v]) => `${HERO_EXP_LABELS[k] || k}: ${v}`).join('\n')}>
                        <b>{Object.values(h.expertise || {}).reduce((sum, v) => sum + Number(v || 0), 0)}</b> очк.
                        <small style={{ display: 'block', color: '#8997ae' }}>
                          {describeLevels(h.expertise, HERO_EXP_LABELS, 0)}
                        </small>
                      </td>
                      <td>
                        {(h.equipped || []).length
                          ? (h.equipped || []).map((it) => `${it.slot}: заточка ${it.sharpenLevel}/ковка ${it.forgeLevel}`).join(' · ')
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!(player.heroes || []).length && <p className="admin-mod__empty">Героев нет.</p>}
            </div>

            <h3>Экспертиза аккаунта</h3>
            <p className="admin-player__hint">
              Складывается с экспертизой каждого героя — при разборе аномальной мощи смотреть надо обе.
            </p>
            <p className="admin-economy__status">
              {describeLevels(player.expertise, ACC_EXP_LABELS, 0) === '—'
                ? 'Ничего не прокачано.'
                : describeLevels(player.expertise, ACC_EXP_LABELS, 0)}
            </p>

            <h3>Город</h3>
            <p className="admin-economy__status">
              Замок {player.buildings?.castleLevel ?? 1} · процветание {fmt(player.buildings?.prosperity || 0)}
              {player.buildings?.queue ? ' · идёт стройка' : ''}
            </p>
            <div className="admin-economy__table-wrap">
              <table className="admin-table">
                <thead><tr><th>Здание</th><th>Уровень</th></tr></thead>
                <tbody>
                  {Object.entries(player.buildings?.levels || {}).map(([id, lv]) => (
                    <tr key={id}><td>{id}</td><td>{lv}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3>Снаряжение</h3>
            <p className="admin-economy__status">
              В рюкзаке: {player.equipment?.inventoryCount ?? 0}
              {player.equipment?.items?.length < (player.equipment?.inventoryCount ?? 0)
                ? ` · показаны первые ${player.equipment.items.length}` : ''}
            </p>
            <div className="admin-economy__table-wrap">
              <table className="admin-table">
                <thead><tr><th>Предмет</th><th>Заточка</th><th>Ковка</th><th>Свойства</th></tr></thead>
                <tbody>
                  {(player.equipment?.items || []).map((it) => (
                    <tr key={it.itemUid}>
                      <td>{it.itemUid}</td>
                      <td>{it.sharpenLevel}{it.sharpenStat ? ` (${it.sharpenStat} +${fmt(it.sharpenValue)})` : ''}</td>
                      <td>{it.forgeLevel}</td>
                      <td>{(it.props || []).join(' · ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!(player.equipment?.items || []).length && <p className="admin-mod__empty">Снаряжения нет.</p>}
            </div>

            <div className="admin-player__grant">
              <h3>Начисление ресурсов (дельты)</h3>
              <p className="admin-player__hint">Указывайте изменение к текущему балансу. Отрицательные значения списывают ресурсы.</p>
              <div className="admin-mail__rewards">
                {GRANT_FIELDS.map((key) => (
                  <label key={key}>{PLAYER_RESOURCE_LABELS[key] || key}<input type="number" value={grant.resources[key]} onChange={(e) => changeGrant(key, e.target.value)} /></label>
                ))}
              </div>
              {/* 2.0.20 (заказ владельца «в отправке игрокам добавь и материалы»).
                  Материалы живут отдельно от ресурсов — и в профиле игрока, и в
                  выдаче: у них свой список ключей и своё начисление. */}
              <h3 style={{ marginTop: 14 }}>Материалы</h3>
              <p className="admin-player__hint">
                Начисляются напрямую, без письма: формат письма-награды материалы не поддерживает.
              </p>
              <div className="admin-mail__rewards admin-grant__materials">
                {Object.entries(CRAFT_MATERIALS).map(([key, meta]) => (
                  <label key={key} title={meta.description || key}>
                    {meta.icon} {meta.name}
                    <input
                      type="number"
                      value={grant.materials?.[key] ?? 0}
                      onChange={(e) => changeGrantMaterial(key, e.target.value)}
                    />
                  </label>
                ))}
              </div>
              <label>Причина<input value={grant.reason} onChange={(e) => { setGrant((c) => ({ ...c, reason: e.target.value })); setGrantResult(null); }} placeholder="Обязательно" /></label>
              <button type="button" disabled={busy || !grant.reason.trim()} onClick={submitGrant}>Начислить</button>
              {grantResult && (
                <div className="admin-mail__success">
                  <strong>Ресурсы обновлены</strong>
                  <div className="admin-player__grant-result">{Object.entries(grantResult).map(([key, value]) => <span key={key}>{PLAYER_RESOURCE_LABELS[key] || key}: {fmt(value)}</span>)}</div>
                </div>
              )}
            </div>

            <div className="admin-player__grant">
              {/* 2.0.20: возврат заточки. Уровень ковки живёт по uid экземпляра
                  и руками в профиль не вписывается — а терять его игрок мог
                  (баг с устаревшим профилем, починен в этой же версии). */}
              <h3>Восстановить заточку</h3>
              <p className="admin-player__hint">
                Идентификатор предмета — из инвентаря игрока (eq_…). Возврат ядер считается
                по той же таблице цен, что берёт сама заточка.
              </p>
              <label>
                Предмет (uid)
                <input
                  value={forgeFix.itemId}
                  onChange={(e) => setForgeFix((c) => ({ ...c, itemId: e.target.value.trim() }))}
                  placeholder="eq_1785657417662_40rk0mml"
                />
              </label>
              <div className="admin-grant__row">
                <label>
                  Уровень
                  <input
                    type="number"
                    min="0"
                    max="10"
                    value={forgeFix.level}
                    onChange={(e) => setForgeFix((c) => ({
                      ...c, level: Math.max(0, Math.min(10, Math.trunc(Number(e.target.value) || 0))),
                    }))}
                  />
                </label>
                <label>
                  Редкость вещи
                  <select
                    value={forgeFix.rarity}
                    onChange={(e) => setForgeFix((c) => ({ ...c, rarity: e.target.value }))}
                  >
                    {['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'].map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </label>
                <label className="admin-grant__check">
                  <input
                    type="checkbox"
                    checked={forgeFix.refund}
                    onChange={(e) => setForgeFix((c) => ({ ...c, refund: e.target.checked }))}
                  />
                  Вернуть ядра
                </label>
              </div>
              <label>
                Причина
                <input
                  value={forgeFix.reason}
                  onChange={(e) => setForgeFix((c) => ({ ...c, reason: e.target.value }))}
                  placeholder="Обязательно"
                />
              </label>
              <button
                type="button"
                disabled={busy || !forgeFix.itemId || !forgeFix.reason.trim()}
                onClick={restoreForge}
              >
                Восстановить
              </button>
            </div>

            <div className="admin-player__grant">
              {/* 2.0.20: выдача КОНКРЕТНЫХ героев вместо «всей редкости разом».
                  Дубли разрешаются отдельным флажком: второй экземпляр героя
                  идёт в прокачку звёзд, и без него эту ветку не проверить. */}
              <h3>Выдать героев поимённо</h3>
              <input
                value={heroGrant.query}
                onChange={(e) => setHeroGrant((c) => ({ ...c, query: e.target.value }))}
                placeholder="Поиск по имени героя"
              />
              <div className="admin-grant__heroes">
                {HEROES_CATALOG
                  .filter((h) => !heroGrant.query.trim()
                    || (h.name || '').toLowerCase().includes(heroGrant.query.trim().toLowerCase()))
                  .slice(0, 60)
                  .map((h) => {
                    const picked = heroGrant.ids.includes(h.templateId);
                    return (
                      <button
                        type="button"
                        key={h.templateId}
                        className={`admin-grant__hero rarity-${h.rarity}${picked ? ' is-picked' : ''}`}
                        onClick={() => setHeroGrant((c) => ({
                          ...c,
                          ids: picked
                            ? c.ids.filter((x) => x !== h.templateId)
                            : [...c.ids, h.templateId],
                        }))}
                      >
                        {h.name}
                      </button>
                    );
                  })}
              </div>
              <div className="admin-grant__row">
                <label>
                  Экземпляров
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={heroGrant.copies}
                    onChange={(e) => setHeroGrant((c) => ({
                      ...c, copies: Math.max(1, Math.min(10, Math.trunc(Number(e.target.value) || 1))),
                    }))}
                  />
                </label>
                <label className="admin-grant__check">
                  <input
                    type="checkbox"
                    checked={heroGrant.duplicates}
                    onChange={(e) => setHeroGrant((c) => ({ ...c, duplicates: e.target.checked }))}
                  />
                  Разрешить дубли
                </label>
              </div>
              <p className="admin-player__hint">
                Без флажка уже имеющиеся герои пропускаются. С флажком второй и следующие
                экземпляры приходят игроку картами в рюкзак — как из призыва: он сам решает,
                слить их в звезду или разобрать на пыль.
              </p>
              <button type="button" disabled={busy || !heroGrant.ids.length} onClick={grantPickedHeroes}>
                Выдать выбранных ({heroGrant.ids.length})
              </button>
            </div>

            <div className="admin-player__grant">
              <h3>Блокировка аккаунта</h3>
              {player.ban?.active ? (
                <div className="admin-mail__success" style={{ borderColor: '#b72c3b' }}>
                  <strong>🚫 Заблокирован{player.ban.permanent ? ' навсегда' : player.ban.until ? ` до ${new Date(player.ban.until).toLocaleString('ru-RU')}` : ''}</strong>
                  {player.ban.reason && <div className="admin-player__hint">Причина: {player.ban.reason}</div>}
                  <button type="button" className="admin-danger-btn" disabled={busy} style={{ marginTop: 8 }} onClick={() => banPlayer(false)}>✓ Разблокировать</button>
                </div>
              ) : (
                <>
                  <p className="admin-player__hint">Полная блокировка рубит все действия игрока. Часы пусто/0 = навсегда («до выяснения обстоятельств»).</p>
                  <div className="admin-mod__lookup">
                    <label>Часов (пусто = навсегда)<input type="number" min="0" value={banForm.hours} onChange={(e) => setBanForm((c) => ({ ...c, hours: e.target.value }))} placeholder="напр. 72" /></label>
                    <label>Причина<input value={banForm.reason} onChange={(e) => setBanForm((c) => ({ ...c, reason: e.target.value }))} placeholder="Обязательно" /></label>
                  </div>
                  <button type="button" className="admin-danger-btn" disabled={busy || !banForm.reason.trim()} onClick={() => banPlayer(true)}>🚫 Заблокировать</button>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      <section data-group="system" className="admin-economy__panel admin-rating-rewards">
        <div className="admin-mail__heading">
          <div>
            <h2>🏆 Награды сезонных рейтингов</h2>
            <p>
              Призы за 1–50 место уходят письмами в игру. Таблица наград задана на сервере — панель
              её не считает и не дублирует. Награды есть только у застройки и арены; альянс, башня и
              остальные доски их не получают. Жать после закрытия сезона.
            </p>
          </div>
        </div>
        <div className="admin-mod__lookup">
          <label>Рейтинг
            <select value={ratingBoard} onChange={(e) => { setRatingBoard(e.target.value); setRatingPayout(null); }}>
              <option value="prosperity">🏗 Застройка</option>
              <option value="pvp">⚔ Арена</option>
            </select>
          </label>
          <label>Источник
            <select value={ratingSource} onChange={(e) => { setRatingSource(e.target.value); setRatingPayout(null); }}>
              <option value="previous">🏁 Таблица закрытия сезона</option>
              <option value="live">📈 Текущий рейтинг</option>
            </select>
          </label>
          {/* Обе кнопки за ролью владельца: ручка одна и она ownerOnly, так что
              саппорту и аналитику расчёт вернул бы 403, а не пустой список. */}
          <button type="button" disabled={busy || role !== 'owner'} onClick={() => grantRatingRewards(true)}>
            Рассчитать (без выдачи)
          </button>
          <button
            type="button"
            className="admin-danger-btn"
            disabled={busy || role !== 'owner'}
            onClick={() => grantRatingRewards(false)}
          >
            🏆 Разослать награды
          </button>
        </div>
        {ratingPayout && (
          <div className="admin-economy__table-wrap">
            <p className="admin-player__hint">
              Сезон <code>{ratingPayout.seasonId}</code> ·{' '}
              {ratingPayout.source === 'previous' ? 'по таблице закрытия · ' : 'по текущему рейтингу · '}
              {ratingPayout.dryRun
                ? `расчёт: призовых мест ${ratingPayout.granted.length} (ничего не начислено)`
                : `разослано: ${ratingPayout.paid} · пропущено (уже награждены или профиль не найден): ${ratingPayout.granted.length - ratingPayout.paid}`}
            </p>
            <table>
              <thead><tr><th>Место</th><th>Игрок</th><th>💎 Алмазы</th><th>🎴 Карта</th><th>Статус</th></tr></thead>
              <tbody>
                {ratingPayout.granted.map((row) => (
                  <tr key={row.place}>
                    <td>{row.place}</td>
                    <td>{row.userId ? <code>{row.userId}</code> : '—'}</td>
                    <td>{row.crystals != null ? fmt(row.crystals) : '—'}</td>
                    <td>{Object.entries(row.cards || {}).map(([r, n]) => `${r} ×${n}`).join(', ') || '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {row.skipped === 'already_granted' && 'уже награждён'}
                      {row.skipped === 'no_profile' && '⚠️ профиль не найден'}
                      {!row.skipped && (ratingPayout.dryRun ? 'к выдаче' : '✓ отправлено')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!ratingPayout.granted.length && <p className="admin-mod__empty">В призовой зоне никого нет.</p>}
          </div>
        )}
      </section>

      <section data-group="system" className="admin-economy__panel admin-danger">
        <div className="admin-mail__heading">
          <div><h2>☠️ ПОЛНЫЙ ВАЙП (все игроки)</h2><p>Это <strong>НЕ</strong> обычный сезонный ролловер. Стирает прогресс <strong>ВСЕХ</strong> игроков до старта сезона: герои откатываются на 1 уровень и <strong>теряют звёзды</strong>, навыки и улучшения характеристик обнуляются, <strong>мифические герои исчезают</strong>, экипировка, материалы и рюкзак удаляются, здания и ресурсы сбрасываются к стартовым, рейтинг и история арены обнуляются. Сохраняются покупки и косметика. У каждого игрока создаётся архив для ручного восстановления. <strong>Необратимо.</strong> Для подтверждения введите <code>RESET SEASON FULL WIPE</code> и подтвердите диалог.</p></div>
        </div>
        <div className="admin-mod__lookup">
          <label>Подтверждение<input value={seasonConfirm} onChange={(e) => setSeasonConfirm(e.target.value)} placeholder="RESET SEASON FULL WIPE" /></label>
          <button type="button" className="admin-danger-btn" disabled={busy || seasonConfirm !== 'RESET SEASON FULL WIPE'} onClick={resetSeason}>☠️ ПОЛНЫЙ ВАЙП (все игроки)</button>
          {/* Восстановление призов конкурса: безопасная операция, поэтому без
              подтверждающей фразы — только обычный вопрос «точно?». */}
          {/* Итоги прошлого сезона: обе доски на момент закрытия, собранные
              из архивов игроков. По ним и раздаются награды. */}
          <div className="admin-contest-fix" style={{ marginBottom: 12 }}>
            <button type="button" disabled={busy} onClick={loadPrevSeason}>
              🏁 Показать таблицы прошлого сезона
            </button>
            {prevSeason && (prevSeason.frozen ? (
              <button type="button" disabled={busy || role !== 'owner'} onClick={() => freezeSeasonBoards(true)}>
                🔓 Снять заморозку
              </button>
            ) : (
              <button type="button" disabled={busy || role !== 'owner'} onClick={() => freezeSeasonBoards(false)}>
                🧊 Заморозить таблицы
              </button>
            ))}
            <p className="admin-player__hint">
              Рейтинги на момент закрытия — из архивов игроков. Живые таблицы уже показывают новый сезон.
            </p>
            {prevSeason && (
              <>
                {prevSeason.frozen && (
                  <p className="admin-economy__status is-ok">
                    🧊 Снимок заморожен{prevSeason.frozenAt ? ` ${new Date(prevSeason.frozenAt).toLocaleString('ru-RU')}` : ''}
                    {prevSeason.frozenReason === 'beta.start' ? ' (автоматически перед стартом беты)' : ''} —
                    сброс прогресса эти таблицы больше не затронет.
                  </p>
                )}
                <p className="admin-economy__status">
                  Игроков просмотрено: {prevSeason.playersScanned} · с архивом сезона: {prevSeason.withArchive}
                  {prevSeason.fromLiveProfile ? ` · из профиля (ещё не заходили после сброса): ${prevSeason.fromLiveProfile}` : ''}
                  {prevSeason.previousSeasonId ? ` · сезон ${prevSeason.previousSeasonId}` : ''}
                </p>
                <p className="admin-player__hint">
                  Кнопка «⇅ место» ставит игрока на любое выбранное место вручную — по этому
                  же порядку уйдут призы, если раздавать с источником «Таблица закрытия сезона».
                </p>
                {['arena', 'building'].map((key) => (
                  <div key={key} className="admin-economy__table-wrap" style={{ marginTop: 8 }}>
                    <h4 style={{ margin: '0 0 6px' }}>
                      {key === 'arena' ? '⚔ Арена — по рейтингу' : '🏰 Стройка — по процветанию'}
                    </h4>
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>#</th><th>Игрок</th>
                          {key === 'arena'
                            ? <><th>Рейтинг</th><th>Очки</th><th>П/П</th></>
                            : <><th>Процветание</th><th>Замок</th><th>Лорд</th></>}
                          <th>Место</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(prevSeason[key] || []).map((r) => (
                          <tr key={r.userId}>
                            <td>{r.place}</td>
                            <td>{r.lordName || r.userId}</td>
                            {key === 'arena'
                              ? <><td>{fmt(r.rating)}</td><td>{fmt(r.points)}</td><td>{r.wins}/{r.losses}</td></>
                              : <><td>{fmt(r.prosperity)}</td><td>{r.castle}</td><td>{r.lordLevel}</td></>}
                            <td>
                              {r.pinned ? (
                                <span className="admin-pin-cell">
                                  <button
                                    type="button"
                                    disabled={busy || role !== 'owner'}
                                    title="Переставить на другое место"
                                    onClick={() => askAndPin(key === 'arena' ? 'pvp' : 'prosperity', r.userId, r.place)}
                                  >
                                    📌 {r.place} · сменить
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy || role !== 'owner'}
                                    title="Снять закрепление — место вернётся к расчётному"
                                    onClick={() => pinSeasonPlace(key === 'arena' ? 'pvp' : 'prosperity', r.userId, true)}
                                  >
                                    ✕
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy || role !== 'owner'}
                                  title="Поставить игрока на выбранное место — призы уйдут по этому порядку"
                                  onClick={() => askAndPin(key === 'arena' ? 'pvp' : 'prosperity', r.userId, r.place)}
                                >
                                  ⇅ место
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!(prevSeason[key] || []).length && <p className="admin-mod__empty">Пусто — архивов с данными нет.</p>}
                  </div>
                ))}
              </>
            )}
          </div>

          <div className="admin-contest-fix">
            <button type="button" disabled={busy || role !== 'owner'} onClick={() => dedupeContest(true)}>
              🔍 Посчитать дубли призов конкурса
            </button>
            <button
              type="button"
              className="admin-danger-btn"
              disabled={busy || role !== 'owner' || !contestDedupe?.players}
              onClick={() => dedupeContest(false)}
            >
              🧹 Удалить дубли
            </button>
            <p className="admin-player__hint">
              Из-за ошибки в защите от повторной выдачи победители получали по письму на каждый
              перезапуск сервера. Остаётся самое раннее письмо; забранные не трогаются.
            </p>
            {contestDedupe && (
              <>
                <p className={`admin-economy__status ${contestDedupe.players ? 'is-negative' : 'is-ok'}`}>
                  {contestDedupe.players
                    ? `Игроков с дублями: ${contestDedupe.players} · ${contestDedupe.dryRun ? 'к удалению' : 'удалено'} писем: ${contestDedupe.dryRun ? contestDedupe.details.reduce((s, d) => s + d.removing, 0) : contestDedupe.removed}`
                    : 'Дублей нет.'}
                </p>
                {contestDedupe.claimedExtra > 0 && (
                  <p className="admin-economy__status is-negative">
                    Уже забрано лишних писем: {contestDedupe.claimedExtra} на {fmt(contestDedupe.claimedCrystals)} алмазов —
                    эти начисления удалением не отменяются.
                  </p>
                )}
                {!!contestDedupe.details?.length && (
                  <div className="admin-economy__table-wrap">
                    <table className="admin-table">
                      <thead><tr><th>Игрок</th><th>Писем</th><th>Лишних</th><th>Забрано</th><th>Алмазов забрано</th></tr></thead>
                      <tbody>
                        {contestDedupe.details.map((d) => (
                          <tr key={d.userId}>
                            <td>{d.lordName || d.userId}</td>
                            <td>{d.prizes}</td>
                            <td>{d.removing}</td>
                            <td>{d.alreadyClaimed}</td>
                            <td>{fmt(d.claimedCrystals)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="admin-contest-fix">
            <button type="button" disabled={busy} onClick={redistributeContest}>
              🏆 Повторить раздачу призов «Кровавый Призыв»
            </button>
            <p className="admin-player__hint">
              Если игроки говорят, что награды за конкурс не пришли. Отметка снимается,
              призы уходят при следующем запуске сервера. Повторно никому не придёт.
            </p>
            {contestResult && (
              <p className="admin-economy__status is-ok">
                {contestResult.clearedCycle == null
                  ? 'Отметки о раздаче не было — причина в другом, сообщите разработчику.'
                  : `Готово: снята отметка цикла №${contestResult.clearedCycle}. Призы уйдут при следующем запуске сервера.`}
              </p>
            )}
          </div>
        </div>
        {seasonResult && (
          /* Раньше здесь стояло бодрое «Вайп выполнен» с одним числом — и оно
             показывалось, даже когда запись профилей отбивалась конфликтом
             версии и половина игроков оставалась нетронутой. Теперь видно и
             неудачи, и неполноту снимка. */
          <div className={`admin-mail__success${seasonResult.failed ? ' is-danger' : ''}`}>
            <strong>{seasonResult.failed ? 'Вайп прошёл ЧАСТИЧНО' : 'Вайп выполнен'}</strong>
            <span>Сброшено: {seasonResult.reset} из {seasonResult.loaded ?? seasonResult.reset}</span>
            {!!seasonResult.failed && <span>Не удалось: {seasonResult.failed}</span>}
            {seasonResult.snapshotComplete === false && (
              <span>⚠️ Снимок базы неполный — часть игроков не попала в операцию.</span>
            )}
            {!!seasonResult.failures?.length && (
              <span className="admin-player__hint">
                {seasonResult.failures.map((f) => `${f.id}: ${f.reason}`).join('; ')}
              </span>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
