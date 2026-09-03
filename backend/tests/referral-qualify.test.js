// Реферальная квалификация на serverless (KV): реферер обычно НЕ в памяти
// инстанса. Старый qualifyReferral гасил referralPending первой строкой и
// молча выходил на users[referredBy] === undefined — награда терялась
// навсегда. Модуль referral-qualify.js догружает реферера и не гасит
// pending до разрешения. Плюс контрактный тест: /api/init догружает
// реферера ДО ensureUser, иначе связь referredBy не создавалась на KV.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const { createReferralQualifier } = require('../referral-qualify');

const TODAY = '2026-07-28';

function makeReferrer() {
  return {
    id: 'guest_ref000001',
    resources: { gold: 0, crystals: 0, summonCards: 0 },
    referralCount: 0,
    mailbox: [],
    guestDeviceId: 'dev-referrer',
  };
}

function makeNewbie() {
  return {
    id: 'guest_new000001',
    referredBy: 'guest_ref000001',
    referralPending: true,
    guestDeviceId: 'dev-newbie',
    lordLevel: 6,
    wins: 5,
  };
}

function makeDeps({ users, findUser, useKv = true, saves = [], secondarySaves = [] }) {
  return {
    users,
    findUser,
    useKv: () => useKv,
    saveDataToDisk: async (...ids) => { saves.push(ids); },
    // 2026-09-03: чужой профиль (реферер) сохраняется ТОЛЬКО через
    // saveSecondaryUser с идемпотентным reapply (CAS-retry), а не plain-сейвом.
    saveSecondaryUser: async (id, reapply) => { secondarySaves.push([id, reapply]); return { ok: true }; },
    deliverRewardMail: (user, mail) => { user.mailbox.push(mail); },
    bumpContestReferral: () => {},
    REFERRAL_DAILY_QUALIFIED_CAP: 10,
    REFERRAL_REWARD_CRYSTALS: 50,
    REFERRAL_REWARD_GOLD: 300,
    ECON_SCALE: 1,
    todayStr: () => TODAY,
  };
}

describe('qualifyReferral — реферер в памяти инстанса', () => {
  it('выдаёт награду письмом, гасит pending и персистит реферера через saveSecondaryUser', async () => {
    const referrer = makeReferrer();
    const newbie = makeNewbie();
    const saves = [];
    const secondarySaves = [];
    const { qualifyReferral } = createReferralQualifier(makeDeps({
      users: { [referrer.id]: referrer },
      findUser: async () => null,
      saves,
      secondarySaves,
    }));

    qualifyReferral(newbie);
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));

    assert.equal(newbie.referralPending, false);
    assert.equal(referrer.referralCount, 1);
    assert.equal(referrer.mailbox.length, 1);
    assert.equal(referrer.mailbox[0].source, 'referral');
    assert.ok(referrer.mailbox[0].rewards.gold > 0);
    assert.ok(referrer.rewardedReferralIds.includes(newbie.id), 'журнал идемпотентности пополнен');
    // Реферер — не автор запроса: его профиль персистится через
    // saveSecondaryUser (CAS-retry + reapply), acting user — как раньше.
    assert.deepEqual(saves, [[newbie.id]], 'acting user сохранён общим сейвом');
    assert.equal(secondarySaves.length, 1, 'реферер сохранён через saveSecondaryUser');
    assert.equal(secondarySaves[0][0], referrer.id);
    // reapply идемпотентен: повторное наложение на свежую копию не задваивает.
    const fresh = makeReferrer();
    secondarySaves[0][1](fresh);
    assert.equal(fresh.referralCount, 1);
    secondarySaves[0][1](fresh);
    assert.equal(fresh.referralCount, 1, 'reapply не задваивает награду');
    assert.equal(fresh.mailbox.length, 1);
  });

  it('дедуп по устройству сохранён: свой девайс — без награды', () => {
    const referrer = makeReferrer();
    const newbie = makeNewbie();
    newbie.guestDeviceId = 'dev-referrer'; // тот же девайс
    const { qualifyReferral } = createReferralQualifier(makeDeps({
      users: { [referrer.id]: referrer },
      findUser: async () => null,
    }));

    qualifyReferral(newbie);

    assert.equal(newbie.referralPending, false);
    assert.equal(referrer.referralCount, 0);
    assert.equal(referrer.mailbox.length, 0);
  });
});

describe('qualifyReferral — реферер НЕ в памяти (KV/serverless)', () => {
  it('догружает реферера из KV и выдаёт награду асинхронно', async () => {
    const referrer = makeReferrer();
    const newbie = makeNewbie();
    const saves = [];
    const secondarySaves = [];
    let loadCalls = 0;
    const { qualifyReferral } = createReferralQualifier(makeDeps({
      users: {}, // холодный инстанс — память пуста
      findUser: async (id) => { loadCalls += 1; return id === referrer.id ? referrer : null; },
      saves,
      secondarySaves,
    }));

    qualifyReferral(newbie);
    // pending НЕ гасится синхронно — ждём разрешения догрузки
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));

    assert.equal(loadCalls, 1);
    assert.equal(newbie.referralPending, false);
    assert.equal(referrer.referralCount, 1);
    assert.equal(referrer.mailbox.length, 1, 'награда дошла письмом');
    assert.deepEqual(saves, [[newbie.id]], 'acting user сохранён общим сейвом');
    assert.equal(secondarySaves.length, 1, 'реферер сохранён через saveSecondaryUser');
    assert.equal(secondarySaves[0][0], referrer.id);
  });

  it('сбой загрузки: pending остаётся — квалификация повторится позже', async () => {
    const newbie = makeNewbie();
    const { qualifyReferral } = createReferralQualifier(makeDeps({
      users: {},
      findUser: async () => { throw new Error('KV down'); },
    }));

    qualifyReferral(newbie);
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));

    assert.equal(newbie.referralPending, true, 'pending не потерян при сбое KV');
  });

  it('реферер удалён из хранилища: связь гасится без награды', async () => {
    const newbie = makeNewbie();
    const { qualifyReferral } = createReferralQualifier(makeDeps({
      users: {},
      findUser: async () => null,
    }));

    qualifyReferral(newbie);
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));

    assert.equal(newbie.referralPending, false);
  });

  it('file-mode (useKv=false): вся карта в памяти — реферера нет, связь гасится', () => {
    const newbie = makeNewbie();
    const { qualifyReferral } = createReferralQualifier(makeDeps({
      users: {},
      useKv: false,
      findUser: async () => { throw new Error('не должен вызываться'); },
    }));

    qualifyReferral(newbie);
    assert.equal(newbie.referralPending, false);
  });
});

describe('контракт: /api/init догружает реферера до ensureUser', () => {
  const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');

  it('findUser(ref) вызывается перед ensureUser(userId, profile, ref)', () => {
    const initIdx = src.indexOf("app.post('/api/init'");
    assert.ok(initIdx >= 0, 'роут /api/init не найден');
    const ensureIdx = src.indexOf('ensureUser(userId, profile, ref)', initIdx);
    assert.ok(ensureIdx >= 0, 'вызов ensureUser с ref не найден');
    // Читаем свежим: реферера мы затем записываем (зеркальный счётчик), и
    // устаревшая копия ушла бы в CAS-конфликт — см. init-cas.test.js.
    const preloadIdx = src.indexOf('await findUser(ref, { fresh: true })', initIdx);
    assert.ok(preloadIdx >= 0, 'догрузка реферера await findUser(ref, { fresh: true }) не найдена');
    assert.ok(
      preloadIdx < ensureIdx,
      'реферер должен догружаться ДО ensureUser — иначе users[refBy] undefined на KV и связь молча не создаётся',
    );
  });
});
