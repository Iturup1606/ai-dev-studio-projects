// 1.4.9: прунинг tokenEvents выкидывает сначала потреблённые (used) события.
// Раньше сортировка была только по времени — свежие непотреблённые события
// (ещё не забранные награды) могли быть вытеснены старыми.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { recordTokenEvent, consumeTokenEvent, getTokenEvent } = require('../token-events');

describe('token-events — прунинг до 150 событий', () => {
  it('непотреблённые события переживают обрезку, потреблённые уходят первыми', () => {
    const user = {};
    // 160 потреблённых событий (старые).
    for (let i = 0; i < 160; i += 1) {
      recordTokenEvent(user, 'pvp_win', `old_${i}`);
      consumeTokenEvent(user, 'pvp_win', `old_${i}`);
    }
    // 45 свежих непотреблённых — суммарно 205 > 200, прунинг обязан сработать.
    for (let i = 0; i < 45; i += 1) {
      recordTokenEvent(user, 'pvp_win', `fresh_${i}`);
    }

    const events = Object.values(user.solana.tokenEvents);
    assert.ok(events.length < 200, `прунинг не сработал: ${events.length} событий`);
    // Все непотреблённые события на месте — их нельзя терять.
    for (let i = 0; i < 45; i += 1) {
      assert.equal(getTokenEvent(user, 'pvp_win', `fresh_${i}`).ok, true, `fresh_${i} потерян при прунинге`);
    }
    // Потреблённые выкинуты первыми: часть старых уже удалена.
    const usedLeft = events.filter((ev) => ev.used).length;
    assert.ok(usedLeft < 160, 'потреблённые события должны уходить первыми');
  });

  it('непотреблённые события не выкидываются, пока хватает места за счёт used', () => {
    const user = {};
    // 199 used + 2 unused = 201 → прунинг оставит оба unused.
    for (let i = 0; i < 199; i += 1) {
      recordTokenEvent(user, 'guild_boss', `boss_${i}`);
      consumeTokenEvent(user, 'guild_boss', `boss_${i}`);
    }
    recordTokenEvent(user, 'pve_boss_win', 'keep_me_1');
    recordTokenEvent(user, 'pve_boss_win', 'keep_me_2');

    assert.equal(getTokenEvent(user, 'pve_boss_win', 'keep_me_1').ok, true);
    assert.equal(getTokenEvent(user, 'pve_boss_win', 'keep_me_2').ok, true);
  });
});
