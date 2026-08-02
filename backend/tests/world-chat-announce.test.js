// Объявления о редких дропах в общем чате (1.9.39).
//
// Решение владельца: «при выбивании легендарных или мифических героев писало
// там, игрок какой-то выбил мифическую, красным текстом».
//
// Что здесь важно удержать: порог редкости (эпики падают часто и утопили бы
// живой разговор), структурность сообщения (чат читают на трёх языках, поэтому
// в ленту идут поля, а не готовая русская фраза) и то, что упавшая лента НЕ
// роняет призыв — он уже оплачен.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const a = require('../world-chat-announce');

const hero = (rarity, name = 'Test Hero', templateId = 'test_hero') => ({ rarity, name, templateId });

describe('порог редкости', () => {
  it('объявляем только легендарок и мификов', () => {
    assert.equal(a.isAnnounceable('legendary'), true);
    assert.equal(a.isAnnounceable('mythic'), true);
    for (const r of ['common', 'uncommon', 'rare', 'epic']) {
      assert.equal(a.isAnnounceable(r), false, `${r} не должен попадать в чат`);
    }
  });

  it('редкость не зависит от регистра и мусора', () => {
    assert.equal(a.isAnnounceable('LEGENDARY'), true);
    assert.equal(a.isAnnounceable(''), false);
    assert.equal(a.isAnnounceable(null), false);
    assert.equal(a.isAnnounceable(undefined), false);
  });
});

describe('форма сообщения', () => {
  it('несёт структуру, а не только готовую строку — чат многоязычный', () => {
    const m = a.buildHeroDropMessage({
      userId: 'u1', userName: 'Азамат', heroName: 'Ashen Dragon Hunter',
      templateId: 'ashen_dragon_hunter', rarity: 'mythic', at: 1700000000000,
    });
    assert.equal(m.event, 'hero_drop');
    assert.equal(m.system, true);
    assert.equal(m.rarity, 'mythic');
    assert.equal(m.heroName, 'Ashen Dragon Hunter');
    assert.equal(m.templateId, 'ashen_dragon_hunter');
    assert.equal(m.userName, 'Азамат');
    assert.ok(m.text.includes('Азамат'), 'запасной текст должен называть игрока');
    assert.ok(m.id, 'без id лента не сможет ключевать сообщения');
  });

  it('на нередкого героя сообщение не строится вовсе', () => {
    assert.equal(a.buildHeroDropMessage({ userId: 'u1', rarity: 'epic' }), null);
  });

  it('в пачке ×10 идентификаторы не совпадают', () => {
    const ids = [0, 1, 2].map((seq) => a.buildHeroDropMessage({
      userId: 'u1', rarity: 'legendary', at: 1700000000000, seq,
    }).id);
    assert.equal(new Set(ids).size, 3, 'одинаковые id схлопнут строки в ленте');
  });
});

describe('отправка в ленту', () => {
  function fakeStorage() {
    const sent = [];
    return { sent, pushWorldChatMessage: async (m) => { sent.push(m); return { ok: true }; } };
  }

  it('из пачки уходят только редкие', async () => {
    const st = fakeStorage();
    const res = await a.announceHeroDrops(st, {
      userId: 'u1',
      userName: 'Лорд',
      pulls: [hero('common'), hero('legendary', 'Leg'), hero('epic'), hero('mythic', 'Myth')],
    });
    assert.equal(res.sent, 2);
    assert.deepEqual(st.sent.map((m) => m.rarity), ['legendary', 'mythic']);
  });

  it('пачка без редких не трогает ленту', async () => {
    const st = fakeStorage();
    const res = await a.announceHeroDrops(st, { userId: 'u1', pulls: [hero('rare'), hero('epic')] });
    assert.equal(res.sent, 0);
    assert.equal(st.sent.length, 0);
  });

  it('пустой и битый вход не роняют призыв', async () => {
    const st = fakeStorage();
    for (const pulls of [undefined, null, []]) {
      const res = await a.announceHeroDrops(st, { userId: 'u1', pulls });
      assert.equal(res.sent, 0);
    }
  });

  it('упавшая лента НЕ роняет призыв — он уже оплачен', async () => {
    const broken = { pushWorldChatMessage: async () => { throw new Error('KV down'); } };
    const res = await a.announceHeroDrops(broken, { userId: 'u1', pulls: [hero('mythic')] });
    assert.equal(res.sent, 0, 'ничего не отправлено');
  });
});
