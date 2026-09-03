/**
 * Идемпотентное доначисление реферальных наград Jimushan (backfill) — разовое.
 *
 * Механика — та же, что в боевом settleReferral (фикс реф-гонки, PR #21):
 * для каждого недоданного referralId вызывается settleReferral из
 * createReferralQualifier, который применяет идемпотентный applyReferralReward
 * (дедуп по журналу rewardedReferralIds) и сохраняет через
 * saveSecondaryUser(referrerId, reapply).
 *
 * Режимы (двойной гейт боевой записи):
 *   - по умолчанию DRY-RUN: saveSecondaryUser НЕ пишет, reapply накладывается
 *     на локальную копию, печатается «каким стало бы» состояние. Записей: 0.
 *   - боевой: ТОЛЬКО при ОБОИХ флагах `DRY_RUN=0 CONFIRM=jimushan-3`.
 *     Любой другой случай (нет CONFIRM / CONFIRM≠jimushan-3 / DRY_RUN≠0) →
 *     отказ без единой записи.
 * Получатели захардкожены (реферер guest_10000530; referralId — ровно
 * guest_10000592, guest_10000671, guest_10000669): id извне не принимаются,
 * чтобы случайно начислить кому-то ещё было нельзя.
 *
 * bumpContestReferral подменяется заглушкой-рекордером в ОБОИХ режимах:
 * месячный конкурс «Кровавый Призыв» доначислением НЕ бумпается (решение
 * владельца); в сводке печатается счётчик заглушек (все no-op).
 *
 * Запуск:
 *   DRY:   ADMIN_API_URL=... ADMIN_KEY=... node scripts/backfill-referral-reward.cjs
 *   LIVE:  DRY_RUN=0 CONFIRM=jimushan-3 ADMIN_API_URL=... ADMIN_KEY=... \
 *          node scripts/backfill-referral-reward.cjs   (нужны KV-креды в backend/.env)
 */
const { createReferralQualifier } = require('../backend/referral-qualify');
const { deliverRewardMail } = require('../backend/mail-system');

const REFERRER_ID = 'guest_10000530';
const REFERRAL_IDS = ['guest_10000592', 'guest_10000671', 'guest_10000669'];
const CONFIRM_TOKEN = 'jimushan-3';

const REFERRAL_REWARD_CRYSTALS = 150; // server.js:463 (1.9.44)
const REFERRAL_REWARD_GOLD = 300;     // server.js:464 (×ECON_SCALE)
const ECON_SCALE = 10;                // economy.js:12

/** Режим запуска: двойной гейт боевой записи. */
function resolveMode(env = process.env) {
  if (env.DRY_RUN === '0') {
    return env.CONFIRM === CONFIRM_TOKEN ? 'live' : 'refuse';
  }
  return 'dry';
}

function makeAdminGet(BASE, KEY) {
  return async function adminGet(p) {
    // Защищённые превью (Deployment Protection): транспорт через vercel curl
    // (ADMIN_FETCH_MODE=vercel-curl). По умолчанию — обычный fetch (прод/локаль).
    if (process.env.ADMIN_FETCH_MODE === 'vercel-curl') {
      const { execFileSync } = require('child_process');
      const host = BASE.replace(/^https?:\/\//, '').replace(/\/$/, '');
      const VERCEL_JS = process.env.VERCEL_JS_PATH || 'C:/Users/User/AppData/Roaming/npm/node_modules/vercel/dist/vc.js';
      const out = execFileSync(process.execPath, [VERCEL_JS, 'curl', `${p}${p.includes('?') ? '&' : '?'}nc=${Date.now()}`, '--deployment', host, '--', '-sS', '-H', `x-admin-key: ${KEY}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024, timeout: 90000 });
      return JSON.parse(out);
    }
    const r = await fetch(`${BASE}${p}${p.includes('?') ? '&' : '?'}nc=${Date.now()}`, { headers: { 'x-admin-key': KEY } });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${p} → ${r.status}: ${JSON.stringify(body).slice(0, 200)}`);
    return body;
  };
}

/** DRY: reapply накладывается на локальную копию, записей нет. */
function makeDrySecondary(users, saveCalls) {
  return async (id, reapply) => {
    saveCalls.push({ id, dry: true });
    if (typeof reapply === 'function') reapply(users[id]);
    return { ok: true, dry: true };
  };
}

/**
 * LIVE: боевой saveSecondaryUser по контракту server.js:1599 — первая попытка
 * in-memory копией; при STORAGE_CONFLICT — свежее чтение + reapply + повтор.
 * reapply идемпотентен (журнал rewardedReferralIds), задвоения нет.
 */
function makeLiveSecondary(storage, users, saveCalls) {
  return async (id, reapply) => {
    try {
      await storage.saveUser(id, users[id]);
      saveCalls.push({ id, dry: false });
      return { ok: true };
    } catch (e) {
      if (e?.code !== 'STORAGE_CONFLICT') return { ok: false, error: e?.message || String(e) };
      const fresh = await storage.loadUser(id);
      if (!fresh) return { ok: false, error: 'referrer_not_found_on_retry' };
      users[id] = fresh;
      if (typeof reapply === 'function') reapply(fresh);
      await storage.saveUser(id, users[id]);
      saveCalls.push({ id, dry: false, retried: true });
      return { ok: true, retried: true };
    }
  };
}

/**
 * Ядро backfill (общее для dry/live). adminGet — read-only admin API (данные
 * приглашённых и печать); storage обязателен только в live-режиме.
 * @returns сводка { mode, saveCalls, storageWrites, contestBumps, referrer }
 */
async function runBackfill({ mode, adminGet, storage = null, todayStr = () => new Date().toISOString().slice(0, 10), log = console.log }) {
  const line = (...a) => log(' ', ...a);
  log(`== ${mode === 'live' ? 'БОЕВОЕ доначисление' : 'DRY-RUN доначисления'} реф-наград ==`);
  log(`реферер: ${REFERRER_ID}`);
  log(`недоданные referralId: ${REFERRAL_IDS.join(', ')}`);

  // Профиль реферера: live — из хранилища (для CAS), dry — из admin-выдачи.
  let referrer;
  if (mode === 'live') {
    referrer = await storage.loadUser(REFERRER_ID);
    if (!referrer) throw new Error(`реферер ${REFERRER_ID} не найден в хранилище`);
  } else {
    const rep = await adminGet(`/api/admin/players/${REFERRER_ID}`);
    referrer = {
      id: rep.id,
      resources: { ...(rep.resources || {}) },
      mailbox: [],
      referralCount: rep.referralCount || 0,
      referralDevices: [...(rep.referralDevices || [])],
      rewardedReferralIds: [...(rep.rewardedReferralIds || [])],
      referralRewardDay: null,
      referralRewardCount: 0,
      referralCrystalDay: null,
      referralMilestonesClaimed: [],
      contestMonth: rep.contestMonth ?? null,
      contestRefs: rep.contestRefs ?? 0,
    };
  }
  const users = { [referrer.id]: referrer };
  log(`\nсостояние ДО: referralCount=${referrer.referralCount}, ` +
    `rewardedReferralIds=[${(referrer.rewardedReferralIds || []).join(', ')}], ` +
    `referralDevices=${(referrer.referralDevices || []).length} шт., ` +
    `contestRefs=${referrer.contestRefs || 0} (конкурс НЕ трогаем)`);

  // Рекордер бумпов конкурса: эффектов быть не должно в любом режиме.
  let contestBumps = 0;
  const noopContest = () => { contestBumps += 1; /* заглушка: конкурс не трогаем */ };

  const saveCalls = [];
  const { settleReferral } = createReferralQualifier({
    users,
    findUser: async () => referrer,
    useKv: () => true,
    saveDataToDisk: async () => {}, // синтетический newUser не персистим никогда
    saveSecondaryUser: mode === 'live' ? makeLiveSecondary(storage, users, saveCalls) : makeDrySecondary(users, saveCalls),
    deliverRewardMail,
    bumpContestReferral: noopContest,
    REFERRAL_REWARD_CRYSTALS,
    REFERRAL_REWARD_GOLD,
    ECON_SCALE,
    todayStr,
  });

  const before = {
    count: referrer.referralCount,
    mails: (referrer.mailbox || []).length,
  };

  log('\n— проход по недоданным —');
  let n = 0;
  for (const rid of REFERRAL_IDS) {
    n += 1;
    const invitee = await adminGet(`/api/admin/players/${rid}`);
    const countBefore = referrer.referralCount;
    const milesBefore = (referrer.referralMilestonesClaimed || []).length;
    const crystalBefore = (referrer.referralCrystalDay || { amount: 0 }).amount;

    const synthetic = { id: rid, referredBy: REFERRER_ID, referralPending: true, guestDeviceId: invitee.guestDeviceId || null };
    await settleReferral(synthetic, referrer);

    const newMiles = (referrer.referralMilestonesClaimed || []).slice(milesBefore);
    const mail = (referrer.mailbox || [])[0]; // deliverRewardMail кладёт unshift — новое сверху
    const crystalsDelta = ((referrer.referralCrystalDay || { amount: 0 }).amount) - crystalBefore;
    line(`#${n} ${rid} (${invitee.lordName})`);
    line(`   кристаллов: +${crystalsDelta} (150 за друга${newMiles.length ? ' + milestone' : ''})`);
    line(`   письмо: source=${mail?.source}, тема="${mail?.title}", rewards=${JSON.stringify(mail?.rewards)}`);
    line(`   referralCount: ${countBefore} → ${referrer.referralCount}`);
    line(`   milestone: ${newMiles.length ? `СРАБОТАЛ порог ${newMiles.join(', ')}` : 'нет'}`);
    line(mode === 'live' ? `   ЗАПИСЬ в KV: saveSecondaryUser(${rid} → ${REFERRER_ID})` : `   saveSecondaryUser: dry (записей в KV: 0)`);
  }

  log('\n— финальное состояние —');
  line(`referralCount: ${before.count} → ${referrer.referralCount}`);
  line(`rewardedReferralIds: [${(referrer.rewardedReferralIds || []).join(', ')}]`);
  line(`referralCrystalDay: ${JSON.stringify(referrer.referralCrystalDay)}`);
  line(`писем-наград: ${(referrer.mailbox || []).length - before.mails} шт. (source=referral)`);
  line(`milestones claimed: [${(referrer.referralMilestonesClaimed || []).join(', ') || '—'}]`);
  line(`contestRefs: ${referrer.contestRefs || 0} (без изменений)`);
  if (mode === 'live') {
    const proof = await storage.loadUser(REFERRER_ID);
    line(`read-back из KV: referralCount=${proof?.referralCount}, журнал=[${(proof?.rewardedReferralIds || []).join(', ')}]`);
  }
  log(`\nПОДТВЕРЖДЕНИЕ: реальных бумпов конкурса (изменений contestMonth/contestRefs): 0 ` +
    `(заглушек вызвано: ${contestBumps}, все no-op).`);
  const storageWrites = saveCalls.filter((c) => !c.dry).length;
  log(`ПОДТВЕРЖДЕНИЕ: saveSecondaryUser: ${saveCalls.length} вызовов, записей в KV: ${storageWrites}.`);

  return { mode, saveCalls, storageWrites, contestBumps, referrer };
}

async function main() {
  const mode = resolveMode();
  if (mode === 'refuse') {
    console.error('Отказ: боевой режим требует ОБОИХ флагов DRY_RUN=0 и CONFIRM=jimushan-3. Записей: 0.');
    process.exit(1);
  }
  const BASE = process.env.ADMIN_API_URL || '';
  const KEY = process.env.ADMIN_KEY || '';
  if (!BASE || !KEY) {
    console.error('Нужны ADMIN_API_URL и ADMIN_KEY (read-only admin API).');
    process.exit(1);
  }
  let storage = null;
  if (mode === 'live') {
    require('../backend/load-env'); // KV-креды из backend/.env (как у сервера)
    storage = require('../backend/storage');
  }
  await runBackfill({ mode, adminGet: makeAdminGet(BASE, KEY), storage });
}

if (require.main === module) {
  main().catch((e) => { console.error('FATAL', e.message); process.exit(1); });
}

module.exports = {
  resolveMode,
  runBackfill,
  makeLiveSecondary,
  makeDrySecondary,
  REFERRER_ID,
  REFERRAL_IDS,
  CONFIRM_TOKEN,
};
