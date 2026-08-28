// Добор «сирот» рейтинга мирового босса (28.08): игроки с state.rankClaimed=true
// БЕЗ профильной отметки и БЕЗ письма — старый payout пропускал их навсегда.
//
// Фикс: решающая проверка — профиль (worldBossRankClaims), state-флаг — для
// экрана. «Сирота» (нет ни отметки, ни леджера ручного клейма) доплачивается
// один раз; «оплачен вручную» (запись в леджере) второй награды не получает.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const wb = require('../world-boss');
const {
  payoutClosedRankings, payoutPending, alreadyPaid, markPaid, manuallyClaimed, claimKey,
} = require('../world-boss-payout');
const { deliverRewardMail } = require('../mail-system');
const { applyResourceChange } = require('../anti-cheat/resource-ledger');

const D = (iso) => Date.parse(iso);
const DAY = '2026-08-26';

function worldWithClosedDay(damage = { u1: 9000, u2: 5000 }) {
  const world = {};
  wb.ensureWorldBossState(world, D(`${DAY}T10:00:00Z`));
  world.current.damage = { ...damage };
  wb.ensureWorldBossState(world, D('2026-08-27T00:00:01Z')); // сутки перевернулись
  return world;
}

function makeDeps(profiles, mailFn = deliverRewardMail) {
  const saved = [];
  return {
    saved,
    loadUser: async (id) => profiles[id] || null,
    saveUser: async (id) => { saved.push(id); },
    deliverRewardMail: mailFn,
    now: D('2026-08-27T00:00:02Z'),
  };
}

describe('различение «сирота» vs «оплачен вручную»', () => {
  it('сирота (rankClaimed=true, профиль чист) доплачивается РОВНО один раз', async () => {
    const world = worldWithClosedDay();
    world.previous.rankClaimed = { u1: true }; // сирота бага: флаг есть, доставки не было
    const profiles = { u1: { id: 'u1' }, u2: { id: 'u2' } };

    assert.equal(payoutPending(world), true, 'sweep обязан увидеть сироту сквозь state-флаг');
    const out = await payoutClosedRankings(world, makeDeps(profiles));

    assert.equal(out.orphanRepaid.length, 1, 'сирота не опознана');
    assert.equal(out.orphanRepaid[0].userId, 'u1');
    assert.equal(out.paid.length, 2, 'обычные игроки тоже должны получить свои награды');
    assert.equal((profiles.u1.mailbox || []).length, 1, 'письмо сироте не доставлено');
    assert.ok(alreadyPaid(profiles.u1, DAY), 'профильная отметка не проставлена');
    assert.equal(world.previous.orphanSweepDone, true, 'sweep не отмечен пройденным');

    // Повторный settle: ни сироте, ни кому-либо второй раз не платим.
    const again = await payoutClosedRankings(world, makeDeps(profiles));
    assert.equal(again.paid.length, 0, 'повторная выплата сироте!');
    assert.equal(again.orphanRepaid.length, 0);
    assert.equal((profiles.u1.mailbox || []).length, 1, 'писем стало больше одного');
    assert.equal(payoutPending(world), false, 'после sweep гейта быть не должно');
  });

  it('оплаченный вручную (запись в леджере) второй награды НЕ получает', async () => {
    const world = worldWithClosedDay();
    world.previous.rankClaimed = { u1: true };
    const profiles = {
      u1: {
        id: 'u1',
        security: {
          resourcesLog: [
            { actionType: 'world_boss_rank', deltas: { crystals: 300 }, createdAt: Date.now(), meta: { date: DAY, rank: 1 } },
          ],
        },
      },
      u2: { id: 'u2' },
    };
    assert.equal(manuallyClaimed(profiles.u1, DAY), true, 'ручной клейм не распознан по леджеру');

    const out = await payoutClosedRankings(world, makeDeps(profiles));
    assert.equal(out.paid.filter((p) => p.userId === 'u1').length, 0, 'ручному клейму выдали второй раз');
    assert.equal(out.orphanRepaid.length, 0, 'ручной клейм ошибочно посчитан сиротой');
    assert.ok(out.skipped.some((s) => s.userId === 'u1' && s.reason === 'manual_claim'));
    assert.equal((profiles.u1.mailbox || []).length, 0, 'письмо-дубль ручному клейму');
  });

  it('alreadyPaid по профилю пропускается даже при сброшенном state-флаге', async () => {
    const world = worldWithClosedDay();
    const profiles = { u1: { id: 'u1', worldBossRankClaims: [claimKey(DAY)] }, u2: { id: 'u2' } };
    delete world.previous.rankClaimed?.u1;

    const out = await payoutClosedRankings(world, makeDeps(profiles));
    assert.equal(out.paid.filter((p) => p.userId === 'u1').length, 0, 'оплаченному выдали повторно');
    assert.ok(out.skipped.some((s) => s.userId === 'u1' && s.reason === 'already_paid'));
    assert.equal(world.previous.rankClaimed.u1, true, 'state-флаг не восстановлен из профиля');
  });

  it('empty_reward больше НЕ сиротит: state-флаг не ставится, строка пересматривается', async () => {
    const world = worldWithClosedDay();
    const profiles = { u1: { id: 'u1' }, u2: { id: 'u2' } };
    const emptyMail = () => null;

    const first = await payoutClosedRankings(world, makeDeps(profiles, emptyMail));
    assert.equal(first.paid.length, 0);
    assert.equal(world.previous.rankClaimed.u1, undefined, 'empty_reward снова пометил без доставки');

    // Починили доставку — тот же проход обязан выдать: строка не была сиротой.
    const second = await payoutClosedRankings(world, makeDeps(profiles));
    assert.equal(second.paid.length, 2, 'после empty_reward строка потерялась');
  });
});

// Доказательство надёжности дискриминатора: claim-rank пишет в леджер
// (user.security.resourcesLog) запись actionType:'world_boss_rank' с meta.date
// равной дате закрытых суток — по ней payout отличает ручной клейм от сироты.
describe('claim-rank: леджер и профильная отметка', () => {
  it('claim-rank пишет meta.date в леджер и markPaid в профиль одной записью', async () => {
    // Сутки — от РЕАЛЬНОГО now: claim-rank сам зовёт ensureWorldBossState на
    // текущей дате, фиксированные даты он перевернут бы ещё раз.
    const world = {};
    wb.ensureWorldBossState(world, Date.now() - 86400000);
    const closedDate = world.current.date;
    world.current.damage = { u1: 9000 };
    wb.ensureWorldBossState(world, Date.now()); // вчера закрыто, рейтинг собран
    assert.equal(wb.rankOf(world.previous, 'u1'), 1, 'закрытый рейтинг не собран');
    const user = { id: 'u1', resources: {}, materials: {} };
    const { registerWorldBossRoutes } = require('../routes/world-boss');
    const app = express();
    app.use(express.json());
    registerWorldBossRoutes(app, {
      users: { u1: user },
      ac: { applyResourceChange },
      publicState: (u) => ({ id: u.id }),
      saveDataToDisk: async () => {},
      respondPersistError: (res, e) => res.status(503).json({ error: String(e?.message || e) }),
      withIdempotentResult: (id, rid, op) => op(null, () => {}),
      requireServerBattleTeam: () => ({ ok: true }),
      buildPlayerBattleTeam: () => ({ ok: true, team: [] }),
      simulateBattle: () => ({}),
      applyBattleDmg: () => {},
      consumeCraftBuffBattle: () => {},
      applyPassiveIncome: () => {},
      addMaterial: (u, k, n) => { u.materials = u.materials || {}; u.materials[k] = (u.materials[k] || 0) + n; },
      teamPowerSum: () => 0,
      buildCombatReport: () => ({}),
      buildBattleTeamSnapshot: () => ({}),
      getWorldBoss: () => world,
      refreshWorldBoss: async () => {},
      persistWorldBoss: async () => ({ ok: true, state: world }),
      applyWorldBossAttack: async () => ({ ok: false, reason: 'unsupported' }),
      adoptWorldBoss: () => {},
      findUser: async (id) => (id === 'u1' ? user : null),
      storage: null,
    });
    const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/world-boss/claim-rank`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 'u1' }),
      });
      assert.equal(res.status, 200, `claim-rank не прошёл: ${await res.text()}`);

      const log = user.security?.resourcesLog || [];
      const entry = log.find((e) => e.actionType === 'world_boss_rank');
      assert.ok(entry, 'записи world_boss_rank в леджере нет');
      assert.equal(entry.meta?.date, closedDate, 'meta.date в леджере не равна дате суток');
      assert.equal(entry.meta?.rank, 1, 'meta.rank не тот');
      assert.ok(alreadyPaid(user, closedDate), 'markPaid не проставлен — claim-rank производил бы сироту');
      assert.equal(world.previous.rankClaimed.u1, true);
    } finally {
      server.close();
    }
  });
});
