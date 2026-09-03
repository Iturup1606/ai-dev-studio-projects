// Двойной гейт боевого режима backfill-скрипта доначисления реф-наград
// (scripts/backfill-referral-reward.cjs). Все прогоны — на fake-KV, прод не
// трогается. Run: node --test tests/backfill-referral-script.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveMode,
  runBackfill,
  REFERRER_ID,
  REFERRAL_IDS,
  CONFIRM_TOKEN,
} = require('../../scripts/backfill-referral-reward.cjs');

// ── fake-KV с CAS-семантикой saveUser (конфликт при записи со старой версии) ──
function makeFakeKv(seed = {}) {
  const data = new Map(Object.entries(seed));
  const ver = new Map();
  return {
    data,
    ver,
    saves: 0,
    async loadUser(id) {
      const raw = data.get(id);
      if (!raw) return null;
      const u = JSON.parse(JSON.stringify(raw));
      u._v = ver.get(id) || 0;
      return u;
    },
    async saveUser(id, u) {
      if ((ver.get(id) || 0) !== (u._v || 0)) {
        throw Object.assign(new Error('STORAGE_CONFLICT'), { code: 'STORAGE_CONFLICT' });
      }
      ver.set(id, (u._v || 0) + 1);
      const copy = JSON.parse(JSON.stringify(u));
      delete copy._v;
      data.set(id, copy);
      this.saves += 1;
    },
  };
}

const DEVICES = { guest_10000592: 'dev-new-1', guest_10000671: 'dev-new-2', guest_10000669: 'dev-new-3' };

function seedReferrer() {
  return {
    id: REFERRER_ID,
    resources: { crystals: 10 },
    mailbox: [],
    referralCount: 2,
    referralDevices: ['dev-paid-1', 'dev-paid-2'],
    rewardedReferralIds: [],
    contestRefs: 0,
  };
}

function makeAdminGet(referrerReport) {
  return async (p) => {
    const id = p.split('/').pop().split('?')[0];
    if (id === REFERRER_ID) return referrerReport;
    if (DEVICES[id]) return { id, lordName: `Inv-${id.slice(-2)}`, guestDeviceId: DEVICES[id] };
    throw new Error(`unexpected adminGet ${p}`);
  };
}

function referrerReport() {
  return {
    id: REFERRER_ID,
    lordName: 'Jimushan',
    resources: { crystals: 10 },
    referralCount: 2,
    referralDevices: ['dev-paid-1', 'dev-paid-2'],
    rewardedReferralIds: [],
    contestRefs: 0,
  };
}

const silent = () => {};

test('1. дефолт без флагов → dry-run, записей 0 (начисления только на локальной копии)', async () => {
  assert.equal(resolveMode({}), 'dry');
  const kv = makeFakeKv();
  const r = await runBackfill({ mode: 'dry', adminGet: makeAdminGet(referrerReport()), storage: kv, log: silent });
  assert.equal(r.storageWrites, 0, 'в хранилище ничего не записано');
  assert.equal(kv.saves, 0);
  assert.equal(r.referrer.referralCount, 5, 'на локальной копии count 2→5');
  assert.equal(r.referrer.rewardedReferralIds.length, 3);
});

test('2. DRY_RUN=0 без CONFIRM → refuse (выход без записи)', async () => {
  assert.equal(resolveMode({ DRY_RUN: '0' }), 'refuse');
  assert.equal(resolveMode({ DRY_RUN: '0', CONFIRM: 'wrong' }), 'refuse');
  assert.equal(resolveMode({ DRY_RUN: '0', CONFIRM: CONFIRM_TOKEN }), 'live', 'только оба флага вместе дают live');
});

test('3. боевой: DRY_RUN=0 + CONFIRM=jimushan-3 → ровно 3 записи, состояние корректное', async () => {
  assert.equal(resolveMode({ DRY_RUN: '0', CONFIRM: CONFIRM_TOKEN }), 'live');
  const kv = makeFakeKv({ [REFERRER_ID]: seedReferrer() });
  const r = await runBackfill({ mode: 'live', adminGet: makeAdminGet(referrerReport()), storage: kv, log: silent });
  assert.equal(r.storageWrites, 3, 'три боевые записи реферера');
  const saved = kv.data.get(REFERRER_ID);
  assert.equal(saved.referralCount, 5, '2 → 5');
  assert.deepEqual([...saved.rewardedReferralIds].sort(), [...REFERRAL_IDS].sort(), 'журнал пополнен ровно тремя id');
  assert.equal((saved.mailbox || []).length, 3, 'три письма-награды');
  assert.equal(saved.referralCrystalDay?.amount, 450, '3 × 150💎');
  assert.deepEqual(saved.referralMilestonesClaimed, [3], 'milestone порога 3 сработал один раз');
});

test('4. повторный боевой прогон на том же KV → 0 новых начислений (журнал страхует)', async () => {
  const kv = makeFakeKv({ [REFERRER_ID]: seedReferrer() });
  await runBackfill({ mode: 'live', adminGet: makeAdminGet(referrerReport()), storage: kv, log: silent });
  const r2 = await runBackfill({ mode: 'live', adminGet: makeAdminGet(referrerReport()), storage: kv, log: silent });
  const saved = kv.data.get(REFERRER_ID);
  assert.equal(r2.referrer.referralCount, 5, 'count не вырос повторно');
  assert.equal(saved.referralCount, 5);
  assert.equal(saved.rewardedReferralIds.length, 3, 'журнал без дублей');
  assert.equal((saved.mailbox || []).length, 3, 'письма не задвоились');
  assert.equal(saved.referralCrystalDay?.amount, 450, 'кристаллы не задвоились');
});

test('5. bumpContestReferral не вызван ни в одном режиме (конкурс не двигается)', async () => {
  const dry = await runBackfill({ mode: 'dry', adminGet: makeAdminGet(referrerReport()), storage: makeFakeKv(), log: silent });
  assert.equal(dry.referrer.contestRefs, 0);
  assert.ok(dry.contestBumps > 0 && dry.contestBumps <= REFERRAL_IDS.length + 2, 'контест вызывался только как no-op заглушка');
  const kv = makeFakeKv({ [REFERRER_ID]: seedReferrer() });
  const live = await runBackfill({ mode: 'live', adminGet: makeAdminGet(referrerReport()), storage: kv, log: silent });
  assert.equal(kv.data.get(REFERRER_ID).contestRefs, 0, 'contestRefs в KV не изменился');
  assert.equal(live.referrer.contestRefs, 0);
});
