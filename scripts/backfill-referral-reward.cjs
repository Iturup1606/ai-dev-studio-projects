/**
 * Идемпотентное доначисление реферальных наград (backfill) — DRY-RUN по умолчанию.
 *
 * Механика — та же, что в боевом settleReferral (фикс реф-гонки, PR #21):
 * для каждого недоданного referralId вызывается settleReferral из
 * createReferralQualifier, который применяет идемпотентный applyReferralReward
 * (дедуп по журналу rewardedReferralIds) и сохраняет через
 * saveSecondaryUser(referrerId, reapply).
 *
 * DRY-RUN (по умолчанию): saveSecondaryUser НЕ пишет — reapply накладывается
 * на локальную копию профиля, печатается каждый шаг и финальное «каким стало
 * бы» состояние. В KV не пишется НИЧЕГО (чтение — admin API).
 *
 * bumpContestReferral подменяется заглушкой-рекордером: месячный конкурс
 * «Кровавый Призыв» доначислением НЕ бумпается (решение владельца); в выводе
 * печатается счётчик реальных бумпов (должен быть 0 эффектов).
 *
 * Запуск:
 *   ADMIN_API_URL=https://<preview>.vercel.app ADMIN_KEY=<key> \
 *   REFERRER_ID=guest_10000530 REFERRAL_IDS=guest_10000592,guest_10000671,guest_10000669 \
 *   node scripts/backfill-referral-reward.cjs
 * Боевой режим (НЕ реализован нарочно): только после явного решения владельца.
 */
const { createReferralQualifier } = require('../backend/referral-qualify');
const { deliverRewardMail } = require('../backend/mail-system');

const BASE = process.env.ADMIN_API_URL || '';
const KEY = process.env.ADMIN_KEY || '';
const REFERRER_ID = process.env.REFERRER_ID || 'guest_10000530';
const REFERRAL_IDS = (process.env.REFERRAL_IDS || 'guest_10000592,guest_10000671,guest_10000669').split(',').map((s) => s.trim()).filter(Boolean);
const DRY_RUN = process.env.DRY_RUN !== '0';

const REFERRAL_REWARD_CRYSTALS = 150; // server.js:463 (1.9.44)
const REFERRAL_REWARD_GOLD = 300;     // server.js:464 (×ECON_SCALE)
const ECON_SCALE = 10;                // economy.js:12

if (!BASE || !KEY) {
  console.error('Нужны ADMIN_API_URL и ADMIN_KEY (read-only admin API превью).');
  process.exit(1);
}
if (!DRY_RUN) {
  console.error('Боевой режим в этом скрипте нарочно не реализован. Только DRY-RUN.');
  process.exit(1);
}

async function adminGet(p) {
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
}

const line = (...a) => console.log(' ', ...a);

(async () => {
  console.log(`== DRY-RUN доначисления реф-наград ==`);
  console.log(`реферер: ${REFERRER_ID}`);
  console.log(`недоданные referralId: ${REFERRAL_IDS.join(', ')}`);

  // Профиль реферера (read-only admin API) → ЛОКАЛЬНАЯ копия.
  const rep = await adminGet(`/api/admin/players/${REFERRER_ID}`);
  const referrer = {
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
  console.log(`\nсостояние ДО: referralCount=${referrer.referralCount}, ` +
    `rewardedReferralIds=[${referrer.rewardedReferralIds.join(', ')}], ` +
    `referralDevices=${referrer.referralDevices.length} шт., ` +
    `contestRefs=${referrer.contestRefs} (конкурс НЕ трогаем)`);

  // Рекордер бумпов конкурса: эффектов быть не должно.
  let contestBumps = 0;
  const noopContest = () => { contestBumps += 1; /* заглушка: конкурс не трогаем */ };

  const saveCalls = [];
  const { settleReferral } = createReferralQualifier({
    users: { [referrer.id]: referrer },
    findUser: async () => referrer,
    useKv: () => true,
    saveDataToDisk: async () => {}, // синтетический newUser не персистим никогда
    saveSecondaryUser: async (id, reapply) => {
      // DRY-RUN: запись НЕ выполняется — reapply накладывается на локальную
      // копию (ровно то, что saveSecondaryUser сделал бы при CAS-retry).
      saveCalls.push(id);
      if (typeof reapply === 'function') reapply(referrer);
      return { ok: true, dry: true };
    },
    deliverRewardMail,
    bumpContestReferral: noopContest,
    REFERRAL_REWARD_CRYSTALS,
    REFERRAL_REWARD_GOLD,
    ECON_SCALE,
    todayStr: () => new Date().toISOString().slice(0, 10),
  });

  // Приглашённые (для guestDeviceId — device-дедуп внутри applyReferralReward).
  const before = {
    count: referrer.referralCount,
    crystalsDay: (referrer.referralCrystalDay || {}).amount || 0,
    milestones: [...(referrer.referralMilestonesClaimed || [])],
    mails: referrer.mailbox.length,
  };

  console.log('\n— проход по недоданным —');
  let n = 0;
  for (const rid of REFERRAL_IDS) {
    n += 1;
    const invitee = await adminGet(`/api/admin/players/${rid}`);
    const countBefore = referrer.referralCount;
    const mailBefore = referrer.mailbox.length;
    const milesBefore = (referrer.referralMilestonesClaimed || []).length;
    const crystalBefore = (referrer.referralCrystalDay || { amount: 0 }).amount;

    const synthetic = { id: rid, referralPending: true, guestDeviceId: invitee.guestDeviceId || null };
    await settleReferral(synthetic, referrer);

    const newMiles = (referrer.referralMilestonesClaimed || []).slice(milesBefore);
    const newMails = referrer.mailbox.slice(0, referrer.mailbox.length - mailBefore ? 0 : 0);
    const mail = referrer.mailbox[0]; // deliverRewardMail кладёт unshift — новое сверху
    const crystalsDelta = ((referrer.referralCrystalDay || { amount: 0 }).amount) - crystalBefore;
    line(`#${n} ${rid} (${invitee.lordName})`);
    line(`   кристаллов: +${crystalsDelta} (150 за друга${newMiles.length ? ' + milestone' : ''})`);
    line(`   письмо: source=${mail?.source}, тема="${mail?.title}", rewards=${JSON.stringify(mail?.rewards)}`);
    line(`   referralCount: ${countBefore} → ${referrer.referralCount}`);
    line(`   milestone: ${newMiles.length ? `СРАБОТАЛ порог ${newMiles.join(', ')}` : 'нет'}`);
    line(`   saveSecondaryUser: dry (записей в KV: 0)`);
  }

  console.log('\n— финальное состояние, каким оно СТАЛО БЫ (НЕ записано) —');
  line(`referralCount: ${before.count} → ${referrer.referralCount}`);
  line(`rewardedReferralIds: [${referrer.rewardedReferralIds.join(', ')}]`);
  line(`referralCrystalDay: ${JSON.stringify(referrer.referralCrystalDay)}`);
  line(`письмо-награда: ${referrer.mailbox.length - before.mails} шт. (source=referral)`);
  line(`milestones claimed: [${(referrer.referralMilestonesClaimed || []).join(', ') || '—'}]`);
  line(`contestRefs: ${referrer.contestRefs} (без изменений)`);
  console.log(`\nПОДТВЕРЖДЕНИЕ: реальных бумпов конкурса (изменений contestMonth/contestRefs): 0 ` +
    `(заглушек вызвано: ${contestBumps}, все no-op).`);
  console.log(`ПОДТВЕРЖДЕНИЕ: saveSecondaryUser отработал в dry-режиме ${saveCalls.length} раз, записей в KV: 0.`);

  console.log('\n— тест идемпотентности —');
  // (1) уже оплаченный девайсом реферал (BREILLA — её девайс в referralDevices)
  const paidDev = await adminGet('/api/admin/players/guest_10000535');
  const countSnap = referrer.referralCount;
  const journalSnap = referrer.rewardedReferralIds.length;
  await settleReferral({ id: 'guest_10000535', referralPending: true, guestDeviceId: paidDev.guestDeviceId }, referrer);
  line(`(1) guest_10000535 (девайс уже в referralDevices): ` +
    `начислений=${referrer.referralCount - countSnap}, ` +
    `новых записей журнала=${referrer.rewardedReferralIds.length - journalSnap} (ожидание: 0)`);
  // (2) повтор по только что «доначисленному» id — журнал защищает
  const dupId = REFERRAL_IDS[0];
  await settleReferral({ id: dupId, referralPending: true, guestDeviceId: 'any' }, referrer);
  line(`(2) повтор ${dupId} (уже в rewardedReferralIds): ` +
    `начислений=${referrer.referralCount - countSnap}, ` +
    `новых записей журнала=${referrer.rewardedReferralIds.length - journalSnap} (ожидание: 0)`);
})().catch((e) => { console.error('FATAL', e.message); process.exit(1); });
