/**
 * Idempotency keys — prevent double claim of rewards, battles, tokens.
 */

const crypto = require('crypto');
const { ensureSecurityProfile } = require('./security-profile');

const CLAIM_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days

function makeRequestId() {
  return crypto.randomBytes(12).toString('hex');
}

function claimKey(type, id) {
  return `${type}:${id}`;
}

/**
 * Типы меток, которые НЕ сбрасываются никогда: за ними стоят настоящие деньги.
 * Повторить покупку или выдачу токенов нельзя ни при каком сбросе профиля.
 */
const KEEP_CLAIM_TYPES = ['real_shop', 'token_claim'];

function pruneOldClaims(user) {
  const s = ensureSecurityProfile(user);
  const cutoff = Date.now() - CLAIM_TTL_MS;
  /**
   * МЕТКИ СТАРШЕ ПОСЛЕДНЕГО ВАЙПА НЕДЕЙСТВИТЕЛЬНЫ (2.0.26).
   *
   * Вайп обнуляет всё, что метки стерегут: dailyClaimedToday, dailyQuests,
   * claimedRankTiers, списки наград сезонного пропуска. Сами метки живут
   * 90 дней, и профиль оказывался в тупике: клиент видит «не забрано» и рисует
   * кнопку, сервер отвечает «Награда уже получена» — 400.
   *
   * В 2.0.25 чистку добавили в сам вайп, но это лечит только будущие сбросы:
   * у тех, кого вайпнули РАНЬШЕ, метка осталась висеть, и награды у них
   * по-прежнему не брались (в проде так и продолжали сыпаться отказы по
   * daily/claim и season-pass). Поэтому отсекаем по времени: метка, записанная
   * до gameSeasonResetAt, стерегла прогресс, которого больше нет.
   *
   * Чистка идёт в pruneOldClaims, а он вызывается из assertNotClaimed —
   * то есть ровно в момент проверки, без отдельной миграции и лишних обходов.
   */
  const resetAt = Number(user?.gameSeasonResetAt) || 0;
  for (const [k, v] of Object.entries(s.claims)) {
    if (v.at < cutoff) { delete s.claims[k]; continue; }
    if (!resetAt || v.at >= resetAt) continue;
    if (KEEP_CLAIM_TYPES.includes(String(k).split(':')[0])) continue;
    delete s.claims[k];
  }
}

/**
 * @returns {{ ok: true, requestId: string } | { ok: false, error: string }}
 */
function assertNotClaimed(user, type, id, meta = {}) {
  pruneOldClaims(user);
  const s = ensureSecurityProfile(user);
  const key = claimKey(type, id);
  if (s.claims[key]) {
    return { ok: false, error: 'Награда уже получена', code: 'ALREADY_CLAIMED', key };
  }
  return { ok: true, key };
}

function recordClaim(user, type, id, meta = {}) {
  const s = ensureSecurityProfile(user);
  const key = claimKey(type, id);
  const requestId = meta.requestId || makeRequestId();
  s.claims[key] = {
    type,
    id,
    at: Date.now(),
    requestId,
    transactionId: meta.transactionId || null,
    ...meta,
  };
  return requestId;
}

function wasClaimed(user, type, id) {
  pruneOldClaims(user);
  const s = ensureSecurityProfile(user);
  return !!s.claims[claimKey(type, id)];
}

module.exports = {
  KEEP_CLAIM_TYPES,
  makeRequestId,
  claimKey,
  assertNotClaimed,
  recordClaim,
  wasClaimed,
  CLAIM_TTL_MS,
};
