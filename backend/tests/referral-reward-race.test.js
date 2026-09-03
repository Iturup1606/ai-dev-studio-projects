// Гонка реферальной награды и идемпотентность журнала rewardedReferralIds.
//
// До фикса (2026-09-03) тест был КРАСНЫМ: 3 реферала одного реферера
// квалифицировались на разных инстансах, plain-сейв реферера (CAS без retry)
// записывал первую квалификацию, остальные конфликтовали и глотались — 1 из 3.
// После фикса settleReferral сохраняет реферера через saveSecondaryUser
// (CAS-retry + идемпотентный reapply с журналом) — 3 из 3.
// Run: node --test tests/referral-reward-race.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { createReferralQualifier } = require('../referral-qualify');

function makeKv(seed = {}) {
  return { data: new Map(Object.entries(seed)), ver: new Map() };
}

function kvGet(kv, id) {
  const raw = kv.data.get(id);
  return raw ? JSON.parse(JSON.stringify(raw)) : null;
}

/**
 * Инстанс serverless: своя in-memory карта users + CAS-писатель в общий KV.
 * saveSecondaryUser повторяет контракт server.js: первая попытка — in-memory
 * копия; конфликт → свежее чтение + reapply на свежей копии + повторная запись.
 */
function makeInstance(kv, name) {
  const users = {};
  const baseVer = new Map();
  const saveLog = [];
  async function findUser(id) {
    if (users[id]) return users[id];
    const u = kvGet(kv, id);
    if (u) { users[id] = u; baseVer.set(id, kv.ver.get(id) || 0); }
    return u;
  }
  async function casSave(id) {
    const u = users[id];
    const base = baseVer.get(id) || 0;
    if ((kv.ver.get(id) || 0) !== base) {
      saveLog.push({ id, ok: false });
      throw Object.assign(new Error('STORAGE_CONFLICT'), { code: 'STORAGE_CONFLICT' });
    }
    kv.ver.set(id, base + 1);
    kv.data.set(id, JSON.parse(JSON.stringify(u)));
    baseVer.set(id, base + 1);
    saveLog.push({ id, ok: true });
  }
  async function saveDataToDisk(...ids) {
    for (const id of ids) if (users[id]) await casSave(id);
    return { ok: true };
  }
  async function saveSecondaryUser(id, reapply) {
    if (!id || !users[id]) return null;
    try {
      await casSave(id);
      return { ok: true };
    } catch (e) {
      if (e?.code !== 'STORAGE_CONFLICT') return { ok: false };
      const fresh = kvGet(kv, id);
      if (!fresh) return { ok: false };
      users[id] = fresh;
      baseVer.set(id, kv.ver.get(id) || 0);
      if (typeof reapply === 'function') reapply(users[id]);
      try {
        await casSave(id);
        return { ok: true, retried: true };
      } catch {
        return { ok: false };
      }
    }
  }
  const qualifier = createReferralQualifier({
    users,
    findUser,
    useKv: () => true,
    saveDataToDisk,
    saveSecondaryUser,
    deliverRewardMail: (u, mail) => {
      u.mailbox = u.mailbox || [];
      u.mailbox.push(mail);
    },
    bumpContestReferral: () => {},
    REFERRAL_REWARD_CRYSTALS: 50,
    REFERRAL_REWARD_GOLD: 1000,
    ECON_SCALE: 1,
    todayStr: () => '2026-09-03',
  });
  return { name, users, findUser, saveDataToDisk, saveLog, ...qualifier };
}

function makeReferral(id, device) {
  return {
    id,
    referredBy: 'referrer1',
    referralPending: true,
    guestDeviceId: device,
    lordLevel: 15,
    wins: 6,
    resources: {},
  };
}

function seedKv() {
  const kv = makeKv({
    referrer1: {
      id: 'referrer1',
      referralCount: 0,
      referralDevices: [],
      mailbox: [],
      resources: { crystals: 0 },
    },
  });
  kv.ver.set('referrer1', 1);
  return kv;
}

test('ГОНКА: 3 реферала квалифицируются на разных инстансах → реферер получает 3 награды', async () => {
  const kv = seedKv();
  const A = makeInstance(kv, 'A');
  const B = makeInstance(kv, 'B');
  const C = makeInstance(kv, 'C');

  // Окно гонки: все три инстанса читают реферера по версии v1 ДО любой записи.
  await A.findUser('referrer1');
  await B.findUser('referrer1');
  await C.findUser('referrer1');

  // qualifyReferral внутри fire-and-forget; для детерминизма вызываем тот же
  // settleReferral напрямую (как это делает sync-путь qualifyReferral).
  await A.settleReferral(makeReferral('ref_a', 'dev_a'), A.users.referrer1);
  await B.settleReferral(makeReferral('ref_b', 'dev_b'), B.users.referrer1);
  await C.settleReferral(makeReferral('ref_c', 'dev_c'), C.users.referrer1);

  const final = kvGet(kv, 'referrer1');
  const retried = [A, B, C].flatMap((i) => i.saveLog.filter((s) => !s.ok)).length;
  console.log(`  [гонка] первых попыток с конфликтом: ${retried}, ` +
    `referralCount=${final.referralCount}, писем=${final.mailbox.length}, выплат=${final.referralRewardCount || 0}`);

  assert.equal(final.referralCount, 3, 'все три реферала засчитаны');
  assert.equal(final.mailbox.length, 3, 'три письма с наградой');
  assert.equal(final.referralRewardCount, 3, 'три выплаты за день');
});

test('Идемпотентность: тот же referralId квалифицируется дважды → ровно 1 награда', async () => {
  const kv = seedKv();
  const A = makeInstance(kv, 'A');
  await A.findUser('referrer1');

  const referral = makeReferral('ref_dup', 'dev_dup');
  await A.settleReferral(referral, A.users.referrer1);
  // Повтор (CAS-replay / гонка pending): тот же друг снова на settle.
  const again = makeReferral('ref_dup', 'dev_dup');
  await A.settleReferral(again, A.users.referrer1);

  const final = kvGet(kv, 'referrer1');
  assert.equal(final.referralCount, 1, 'друг засчитан один раз');
  assert.equal(final.mailbox.length, 1, 'письмо одно');
  assert.equal(final.referralRewardCount, 1, 'выплата одна');
  assert.deepEqual(final.rewardedReferralIds, ['ref_dup'], 'журнал держит referralId');
});
