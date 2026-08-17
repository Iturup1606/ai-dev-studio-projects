// Материалы приходят игроку почтой (2.0.21).
//
// Заказ владельца: «отправленные материалы должны быть отправлены через почту».
// До этого админская выдача материалов падала в профиль молча: ресурсы игрок
// получал письмом с кнопкой «Забрать» и видел причину, а ядра заточки и камни
// просто появлялись в рюкзаке — без уведомления и без следа. Игрок не понимал,
// что выдача была, и писал в поддержку повторно.
//
// Материалы живут отдельным полем письма, а не внутри rewards: у наград свои
// ключи и лимиты в ресурсном леджере, а материалы начисляются через addMaterial.
// Смешать их в один объект — та самая ошибка, из-за которой крафт камня
// однажды списывал материалы и ничего не начислял.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  deliverRewardMail, claimMailReward, claimAllMailRewards, publicMailbox, publicMailSummary,
} = require('../mail-system');

const mkUser = () => ({ id: 'u1', mailbox: [], materials: {} });

describe('материалы в письме', () => {
  it('письмо с одними материалами доставляется', () => {
    const user = mkUser();
    const id = deliverRewardMail(user, {
      title: 'Материалы от администрации',
      body: 'компенсация',
      materials: { temper_core: 5 },
      source: 'admin',
    });
    assert.ok(id, 'письмо с одними материалами обязано доставляться');
    assert.equal(user.mailbox[0].materials.temper_core, 5);
  });

  it('пустое письмо по-прежнему не создаётся', () => {
    const user = mkUser();
    assert.equal(deliverRewardMail(user, { title: 'Пусто', materials: {} }), null);
    assert.equal(user.mailbox.length, 0);
  });

  it('неизвестный материал отвергается, а не уходит в пустоту', () => {
    const user = mkUser();
    assert.throws(
      () => deliverRewardMail(user, { title: 'Ошибка', materials: { not_a_material: 3 } }),
      /Неподдерживаемый материал/,
    );
  });

  it('игрок видит материалы в письме до получения', () => {
    const user = mkUser();
    deliverRewardMail(user, { title: 'Материалы', materials: { crimson_lot: 2 } });
    const [mail] = publicMailbox(user);
    assert.equal(mail.materials.crimson_lot, 2, 'вложение не видно игроку');
    assert.equal(mail.hasReward, true, 'письмо с материалами должно считаться наградным');
    assert.equal(publicMailSummary(user).claimableCount, 1, 'счётчик «есть что забрать» не увидел материалы');
  });

  it('«Забрать» отдаёт материалы отдельным списком', () => {
    const user = mkUser();
    deliverRewardMail(user, { title: 'Материалы', materials: { temper_core: 3 }, rewards: { gold: 100 } });
    const granted = { rewards: null, materials: null };
    const result = claimMailReward(user, user.mailbox[0].id, (rewards, mail, materials) => {
      granted.rewards = rewards;
      granted.materials = materials;
    });
    assert.deepEqual(granted.materials, { temper_core: 3 }, 'материалы не дошли до начисления');
    assert.deepEqual(granted.rewards, { gold: 100 }, 'ресурсы не должны страдать от материалов');
    assert.deepEqual(result.materials, { temper_core: 3 });
  });

  it('повторное получение невозможно', () => {
    const user = mkUser();
    deliverRewardMail(user, { title: 'Материалы', materials: { temper_core: 3 } });
    const mailId = user.mailbox[0].id;
    claimMailReward(user, mailId, () => {});
    assert.throws(() => claimMailReward(user, mailId, () => {}), /уже получена/);
  });

  it('«Забрать всё» суммирует материалы из разных писем', () => {
    const user = mkUser();
    deliverRewardMail(user, { title: 'Раз', materials: { temper_core: 2 } });
    deliverRewardMail(user, { title: 'Два', materials: { temper_core: 3, crimson_lot: 1 } });
    const result = claimAllMailRewards(user, () => {});
    assert.equal(result.claimedIds.length, 2, 'письма с одними материалами должны попадать в «Забрать всё»');
    assert.deepEqual(result.materials, { temper_core: 5, crimson_lot: 1 });
  });

  it('сбой начисления не съедает письмо', () => {
    // Иначе игрок теряет выдачу: письмо помечено полученным, а материалы не
    // начислены — ровно то, из-за чего когда-то пропадали награды.
    const user = mkUser();
    deliverRewardMail(user, { title: 'Материалы', materials: { temper_core: 3 } });
    const mailId = user.mailbox[0].id;
    assert.throws(() => claimMailReward(user, mailId, () => { throw new Error('сбой'); }), /сбой/);
    assert.equal(user.mailbox[0].claimedAt, null, 'письмо осталось помеченным как полученное');
  });
});
