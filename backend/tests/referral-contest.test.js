// Конкурс «Кровавый Призыв» и дневной кап наград (1.9.40).
//
// Жалоба игроков: «приглашённый не добавляется в конкурс». Причина была в
// порядке проверок внутри settleReferral: дневной кап в 10 НАГРАД стоял ВЫШЕ
// вызова bumpContestReferral и одним `return` выбрасывал друга сразу отовсюду —
// и из личного счётчика, и из конкурса. Повтор ничего не спасал:
// referralPending гасится первой же строкой settleReferral, поэтому
// одиннадцатый за день друг терялся НАВСЕГДА.
//
// Кап — защита от фарма НАГРАДАМИ, а не ограничение соревнования.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createReferralQualifier } = require('../referral-qualify');

const CAP = 10;

function makeQualifier() {
  const mails = [];
  const contest = [];
  const q = createReferralQualifier({
    users: {},
    findUser: async () => null,
    useKv: () => false,
    saveDataToDisk: async () => {},
    deliverRewardMail: (user, mail) => mails.push({ user: user.id, mail }),
    bumpContestReferral: (ref) => {
      contest.push(ref.id);
      ref.contestRefs = (ref.contestRefs || 0) + 1;
    },
    REFERRAL_DAILY_QUALIFIED_CAP: CAP,
    REFERRAL_REWARD_CRYSTALS: 50,
    REFERRAL_REWARD_GOLD: 1000,
    ECON_SCALE: 10,
    todayStr: () => '2026-08-03',
  });
  return { ...q, mails, contest };
}

const inviter = () => ({ id: 'ref', guestDeviceId: 'dev-ref', mail: { items: [] } });
const friend = (n) => ({ id: `f${n}`, referredBy: 'ref', referralPending: true, guestDeviceId: `dev-${n}` });

describe('потолка засчитанных друзей нет (1.9.44)', () => {
  it('одиннадцатый друг за день ПОПАДАЕТ в конкурс', () => {
    const { settleReferral, contest } = makeQualifier();
    const ref = inviter();
    for (let i = 1; i <= CAP + 5; i += 1) settleReferral(friend(i), ref);
    assert.equal(contest.length, CAP + 5, 'в конкурс должны попасть ВСЕ настоящие рефералы');
    assert.equal(ref.contestRefs, CAP + 5);
  });

  it('награда приходит за КАЖДОГО друга — потолок снят', () => {
    // Решение владельца: сколько друзей прошли барьер, за столько и платим.
    // Защитой от накрутки теперь работает сам порог квалификации (15 уровень
    // Лорда) и проверка устройства — они ниже в этом же файле.
    const { settleReferral, mails } = makeQualifier();
    const ref = inviter();
    for (let i = 1; i <= CAP + 5; i += 1) settleReferral(friend(i), ref);
    assert.equal(mails.length, CAP + 5, 'писем с наградой столько же, сколько друзей');
    assert.equal(ref.referralRewardCount, CAP + 5);
  });

  it('личный счётчик приглашённых тоже растёт сверх капа', () => {
    const { settleReferral } = makeQualifier();
    const ref = inviter();
    for (let i = 1; i <= CAP + 3; i += 1) settleReferral(friend(i), ref);
    assert.equal(ref.referralCount, CAP + 3, 'игрок должен видеть всех, кого привёл');
  });
});

describe('защита от накрутки не сломана', () => {
  it('друг с устройства самого реферера не считается нигде', () => {
    const { settleReferral, contest, mails } = makeQualifier();
    const ref = inviter();
    settleReferral({ id: 'self', referredBy: 'ref', referralPending: true, guestDeviceId: 'dev-ref' }, ref);
    assert.equal(contest.length, 0);
    assert.equal(mails.length, 0);
    assert.equal(ref.referralCount || 0, 0);
  });

  it('второй друг с ТОГО ЖЕ устройства не считается', () => {
    const { settleReferral, contest } = makeQualifier();
    const ref = inviter();
    settleReferral({ id: 'a', referredBy: 'ref', referralPending: true, guestDeviceId: 'same' }, ref);
    settleReferral({ id: 'b', referredBy: 'ref', referralPending: true, guestDeviceId: 'same' }, ref);
    assert.equal(contest.length, 1, 'одно устройство — один реферал');
  });

  it('сам себя пригласить нельзя', () => {
    const { settleReferral, contest } = makeQualifier();
    const ref = inviter();
    settleReferral({ id: 'ref', referredBy: 'ref', referralPending: true }, ref);
    assert.equal(contest.length, 0);
  });
});

describe('связь гасится ровно один раз', () => {
  it('referralPending снимается при любом исходе', () => {
    const { settleReferral } = makeQualifier();
    const ref = inviter();
    const f = friend(1);
    settleReferral(f, ref);
    assert.equal(f.referralPending, false);
  });

  it('нет реферера — связь тоже гасится, а не висит вечно', () => {
    const { settleReferral } = makeQualifier();
    const f = friend(1);
    settleReferral(f, null);
    assert.equal(f.referralPending, false);
  });
});
