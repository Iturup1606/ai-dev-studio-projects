/**
 * Модерация чата «Вестника» (1.9.3): жалоба на сообщение и личный чёрный список.
 *
 * Два разных механизма, их легко перепутать:
 *   • ЖАЛОБА — сигнал администрации. Хранится на профиле НАРУШИТЕЛЯ, чтобы
 *     админ-панель видела счётчик по игроку, а не искала по всем ящикам.
 *   • СКРЫТЬ (mute) — личное дело жалующегося: список id на ЕГО профиле,
 *     сообщения этих игроков не отдаются ему в лентах. На чужой профиль это
 *     не влияет, поэтому «скрыть» не требует загрузки цели.
 *
 * Почему не «просто счётчик»: без дедупликации один игрок мог бы накрутить сотню
 * жалоб на одно сообщение и утопить чужой аккаунт, поэтому пара
 * (жалующийся, сообщение) записывается один раз, а список жалоб ограничен.
 */

const MAX_REPORTS_PER_USER = 200;
const MAX_MUTED = 200;
const REPORT_COOLDOWN_MS = 20_000;
const REASONS = new Set(['spam', 'abuse', 'scam', 'other']);
const CHANNELS = new Set(['world', 'alliance', 'dm']);

const lastReportAt = new Map(); // userId -> ts (защита от спама жалобами)

function ensureModeration(user) {
  if (!user.moderation || typeof user.moderation !== 'object') user.moderation = {};
  const m = user.moderation;
  if (!Array.isArray(m.reports)) m.reports = [];
  if (!Array.isArray(m.muted)) m.muted = [];
  return m;
}

function normalizeReason(value) {
  const reason = String(value || '').trim().toLowerCase();
  return REASONS.has(reason) ? reason : 'other';
}

function normalizeChannel(value) {
  const channel = String(value || '').trim().toLowerCase();
  return CHANNELS.has(channel) ? channel : 'world';
}

/**
 * Собрать запись жалобы: проверки автора, цели и антиспам-кулдаун.
 * Отделено от записи, потому что при CAS-конфликте профиль нарушителя
 * перечитывается свежим и ту же запись надо наложить ещё раз — но уже БЕЗ
 * кулдауна, иначе повтор молча ничего не сделает и жалоба потеряется (§18.3).
 * @returns {{ ok: boolean, error?: string, entry?: object }}
 */
function buildReport(reporter, target, { messageId, channel, reason, text } = {}, now = Date.now()) {
  if (!reporter?.id || !target?.id) return { ok: false, error: 'not found' };
  if (reporter.id === target.id) return { ok: false, error: 'Нельзя пожаловаться на себя' };
  const prev = lastReportAt.get(reporter.id) || 0;
  if (now - prev < REPORT_COOLDOWN_MS) return { ok: false, error: 'Слишком часто — подождите' };
  lastReportAt.set(reporter.id, now);
  return {
    ok: true,
    entry: {
      by: reporter.id,
      messageId: String(messageId || '').slice(0, 64) || null,
      channel: normalizeChannel(channel),
      reason: normalizeReason(reason),
      // Текст сохраняем обрезанным — админу нужен контекст, а не вся простыня.
      text: String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200),
      at: now,
    },
  };
}

/**
 * Положить готовую запись в профиль нарушителя. ИДЕМПОТЕНТНА: дедуп по паре
 * (жалующийся, сообщение), поэтому повторный вызов — в том числе как reapply
 * после CAS-конфликта — счётчик не накручивает.
 */
function applyReport(target, entry) {
  if (!target?.id || !entry?.by) return { ok: false, error: 'not found' };
  const m = ensureModeration(target);
  if (entry.messageId && m.reports.some((r) => r.by === entry.by && r.messageId === entry.messageId)) {
    return { ok: true, duplicate: true, count: m.reports.length };
  }
  m.reports.push({ ...entry });
  if (m.reports.length > MAX_REPORTS_PER_USER) m.reports = m.reports.slice(-MAX_REPORTS_PER_USER);
  return { ok: true, count: m.reports.length };
}

/** Проверить и записать жалобу одним вызовом. */
function reportMessage(reporter, target, payload = {}, now = Date.now()) {
  const built = buildReport(reporter, target, payload, now);
  if (!built.ok) return built;
  return { ...applyReport(target, built.entry), entry: built.entry };
}

/** Скрыть/показать игрока в лентах — только для самого жалующегося. */
function setMuted(user, targetId, muted) {
  if (!user?.id || !targetId || user.id === targetId) return { ok: false, error: 'not found' };
  const m = ensureModeration(user);
  const has = m.muted.includes(targetId);
  if (muted && !has) m.muted = [...m.muted, targetId].slice(-MAX_MUTED);
  if (!muted && has) m.muted = m.muted.filter((id) => id !== targetId);
  return { ok: true, muted: [...m.muted] };
}

function mutedIds(user) {
  return ensureModeration(user).muted;
}

/** Убрать из ленты сообщения скрытых игроков. Своё сообщение не прячем никогда. */
function filterMuted(user, messages) {
  const hidden = new Set(mutedIds(user));
  if (!hidden.size) return messages;
  return (messages || []).filter((m) => {
    const author = m.userId || m.from;
    return author === user.id || !hidden.has(author);
  });
}

module.exports = {
  MAX_REPORTS_PER_USER,
  MAX_MUTED,
  REPORT_COOLDOWN_MS,
  ensureModeration,
  buildReport,
  applyReport,
  reportMessage,
  setMuted,
  mutedIds,
  filterMuted,
  __resetReportCooldowns: () => lastReportAt.clear(),
};
