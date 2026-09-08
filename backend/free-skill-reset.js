/**
 * Акция «Бесплатный сброс навыков и экспертизы» (постановка владельца).
 *
 * От платного сброса (hero-reset.js, возврат 75%) отличается тремя вещами:
 * возврат ПОЛНЫЙ (rate 1.0), сбрасывает обе лестницы одной операцией, а число
 * попыток ограничено — 3 НА ИГРОКА (не на героя). Окно акции — 7 дней; флаги
 * и дата крутятся из админ-панели (remote-config, группа «Акции») без выкладки.
 *
 * Счётчик живёт в профиле: user.promoFreeSkillReset = { promoId, left }.
 * Ленивая инициализация (§17): поля нет или promoId чужой (прошлая акция) —
 * выдаём свежий комплект попыток при первом касании. promoId и есть маркер
 * версии записи: новая акция выдаёт новые попытки, сгоревший остаток прошлой
 * не трогает (после endsAt попытки просто неактивны — сгорают сами).
 */
const { cfg } = require('./remote-config');
const heroReset = require('./hero-reset');
const { defaultStatLevels } = require('./hero-stats');

const PROMO_ID = 'free-skill-reset-2026-09';
const DEFAULT_ATTEMPTS = 3;
// Окно по умолчанию: старт 09.09 + 7 дней (решение владельца). Продлевается
// из админ-панели ключом promo.freeSkillResetEndsAt — без выкладки.
const DEFAULT_ENDS_AT = Date.parse('2026-09-16T00:00:00Z');

/** Окно акции: включена ли и до когда. */
function promoWindow(now = Date.now()) {
  const enabled = cfg('promo.freeSkillReset', true);
  const endsAt = Number(cfg('promo.freeSkillResetEndsAt', DEFAULT_ENDS_AT)) || DEFAULT_ENDS_AT;
  return { enabled: !!enabled, endsAt, active: !!enabled && now < endsAt };
}

/** Сколько попыток положено на игрока в этой акции. */
function attemptsTotal() {
  return Math.max(1, Number(cfg('promo.freeSkillResetAttempts', DEFAULT_ATTEMPTS)) || DEFAULT_ATTEMPTS);
}

/**
 * Счётчик игрока с ленивой инициализацией. МУТИРУЕТ профиль при первом
 * касании (запись уезжает с ближайшим сохранением — это и есть ленивая
 * запись §17; до неё состояние выводится заново при каждом чтении).
 */
function counterFor(user, now = Date.now()) {
  const win = promoWindow(now);
  const total = attemptsTotal();
  let rec = user.promoFreeSkillReset;
  if (!rec || rec.promoId !== PROMO_ID) {
    rec = user.promoFreeSkillReset = { promoId: PROMO_ID, left: total };
  }
  const left = Math.max(0, Math.min(total, Math.floor(Number(rec.left) || 0)));
  return { ...win, attempts: total, left };
}

/** Блок для publicState/кнопки: активна ли акция и сколько попыток осталось. */
function promoPublicState(user, now = Date.now()) {
  const c = counterFor(user, now);
  return { id: PROMO_ID, active: c.active, left: c.left, attempts: c.attempts, endsAt: c.endsAt };
}

/** Есть ли у героя что сбрасывать (навыки выше 0 или экспертиза выше базы). */
function hasAnythingToReset(hero) {
  if (!hero) return false;
  if ((hero.skills || []).some((s) => Number(s?.level) > 0)) return true;
  if (Math.floor(Number(hero.skillCrystalsSpent) || 0) > 0) return true;
  if (Object.values(hero.expertise || {}).some((v) => Number(v) > 0)) return true;
  const base = defaultStatLevels();
  const lv = hero.statLevels || {};
  return Object.keys(base).some((k) => (Number(lv[k]) || base[k]) > base[k]);
}

/**
 * Бесплатный сброс навыков И экспертизы героя с ПОЛНЫМ возвратом вложенного.
 *
 * Декремент попытки — до применения, внутри идемпотентного op роута: повтор
 * с тем же requestId не списывает дважды, гейт left>0 не пускает в минус
 * даже при дабл-клике. Мутации берём из платного сброса (они уже закрывают
 * легаси-заливку expertise), возврат считаем сами — rate 1.0.
 *
 * Возврат — ТОЛЬКО алмазы (обе лестницы стоят только их).
 */
function apply(user, hero, now = Date.now()) {
  const c = counterFor(user, now);
  if (!c.active) {
    return { ok: false, status: 403, body: { error: 'Акция бесплатного сброса завершена', code: 'PROMO_ENDED', endsAt: c.endsAt } };
  }
  if (c.left <= 0) {
    return { ok: false, status: 400, body: { error: 'Бесплатные сбросы закончились', code: 'FREE_RESETS_EXHAUSTED' } };
  }
  if (!hasAnythingToReset(hero)) {
    return { ok: false, status: 400, body: { error: 'У героя нечего сбрасывать', code: 'NOTHING_TO_RESET' } };
  }

  // Возврат по РЕАЛЬНО вложенному (skillsRefund — по skillCrystalsSpent, у
  // экспертизы цены фиксированные), полный — rate 1.0. Считаем ДО обнуления.
  const refundSkills = heroReset.skillsRefund(hero, user, 1.0);
  const refundStats = heroReset.statLevelsRefund(hero, 1.0);

  user.promoFreeSkillReset.left = c.left - 1;
  // Мутации — из платного сброса; его собственный возврат 0.75 не используем.
  heroReset.resetSkills(hero, user);
  heroReset.resetStatLevels(hero);

  const refund = { crystals: (refundSkills.crystals || 0) + (refundStats.crystals || 0) };
  return { ok: true, refund, left: user.promoFreeSkillReset.left };
}

module.exports = {
  PROMO_ID,
  DEFAULT_ATTEMPTS,
  DEFAULT_ENDS_AT,
  promoWindow,
  counterFor,
  promoPublicState,
  hasAnythingToReset,
  apply,
};
