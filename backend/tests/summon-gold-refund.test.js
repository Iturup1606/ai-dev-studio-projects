// 2.0.21 (аудит): /api/summon/gold списывал золото ДО ролла, и если ролл
// падал — деньги уходили без выдачи героев. Теперь ролл обёрнут в try/catch:
// при падении стоимость невыданных призывов возвращается через леджер
// (actionType 'summon_gold_refund'), а метка идемпотентности списания
// снимается — ретрай тем же requestId проходит как новый призыв.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { applyResourceChange, chargeResources } = require('../anti-cheat/resource-ledger');
const { ensureSecurityProfile } = require('../anti-cheat/security-profile');

describe('контракт server.js: summon/gold откатывает списание при падении ролла', () => {
  const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');
  const start = src.indexOf("app.post('/api/summon/gold'");
  const end = src.indexOf('app.post(', start + 10);
  const chunk = src.slice(start, end > start ? end : start + 6000);

  it('ролл обёрнут в try/catch с рефандом через леджер', () => {
    assert.ok(start >= 0, 'роут /api/summon/gold не найден');
    assert.ok(chunk.includes("actionType: 'summon_gold_refund'"), 'нет рефанда summon_gold_refund');
    assert.ok(/catch \(rollErr\)/.test(chunk), 'ролл не обёрнут в try/catch');
  });

  it('рефанд идёт после charge, а гард idempotentReplay сохранён', () => {
    const chargeAt = chunk.indexOf('ac.chargeResources(user, { gold: cost }');
    const replayAt = chunk.indexOf('charge.idempotentReplay');
    const refundAt = chunk.indexOf("actionType: 'summon_gold_refund'");
    assert.ok(chargeAt >= 0 && replayAt > chargeAt, 'гард idempotentReplay должен стоять после charge');
    assert.ok(refundAt > replayAt, 'рефанд должен стоять после гарда idempotentReplay');
  });

  it('метка идемпотентности списания снимается при рефанде', () => {
    assert.ok(
      chunk.includes('delete sec.claims?.[`resource_charge:summon_gold_pay:${charge.requestId}`]'),
      'без снятия метки ретрай вернёт idempotentReplay с пустыми pulls',
    );
  });
});

// ── Поведенческий харнес: op повторяет форму /api/summon/gold из server.js ──

function makeUser(gold) {
  return {
    id: 'summon-user',
    resources: { gold, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 },
  };
}

// Ядро роута: charge → ролл (может упасть) → при падении рефанд + снятие метки.
function summonGoldOp(user, { n, cost, requestId, roll }) {
  const charge = chargeResources(user, { gold: cost }, {
    actionType: 'summon_gold_pay',
    requestId,
    meta: { count: n },
  });
  if (!charge.ok) return { status: 400, body: { error: charge.error } };
  if (charge.idempotentReplay) {
    return { status: 200, body: { pulls: [], idempotentReplay: true } };
  }
  const pulls = [];
  try {
    for (let i = 0; i < n; i += 1) {
      pulls.push(roll());
    }
  } catch (rollErr) {
    const remaining = n - pulls.length;
    if (remaining > 0) {
      const refund = Math.round((cost * remaining) / n);
      applyResourceChange(user, { gold: refund }, {
        actionType: 'summon_gold_refund',
        requestId: charge.requestId,
        meta: { count: n, granted: pulls.length, reason: String(rollErr?.message || rollErr) },
      });
    }
    const sec = ensureSecurityProfile(user);
    delete sec.claims?.[`resource_charge:summon_gold_pay:${charge.requestId}`];
    throw rollErr;
  }
  return { status: 200, body: { pulls } };
}

describe('summon/gold — падение ролла после списания', () => {
  it('исключение в ролле → полный рефанд, баланс не изменился', () => {
    const user = makeUser(500000);
    assert.throws(
      () => summonGoldOp(user, {
        n: 1, cost: 200000, requestId: 'sum-req-1',
        roll: () => { throw new Error('roll exploded'); },
      }),
      /roll exploded/,
    );
    assert.equal(user.resources.gold, 500000, 'золото возвращено целиком');
    const log = user.security.resourcesLog.map((e) => e.actionType);
    assert.deepEqual(log.sort(), ['summon_gold_pay', 'summon_gold_refund'], 'в журнале и списание, и рефанд');
  });

  it('после рефанда ретрай тем же requestId — новый призыв, а не idempotentReplay', () => {
    const user = makeUser(500000);
    assert.throws(
      () => summonGoldOp(user, {
        n: 1, cost: 200000, requestId: 'sum-req-2',
        roll: () => { throw new Error('roll exploded'); },
      }),
      /roll exploded/,
    );
    assert.equal(user.resources.gold, 500000);

    const retry = summonGoldOp(user, {
      n: 1, cost: 200000, requestId: 'sum-req-2',
      roll: () => ({ uid: 'h1' }),
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.body.idempotentReplay, undefined, 'ретрай не должен глотаться replay-гардом');
    assert.equal(retry.body.pulls.length, 1, 'герой выдан при ретрае');
    assert.equal(user.resources.gold, 300000, 'списание ровно один раз');
  });

  it('×10: падение на 4-м призыве — рефанд за оставшиеся 7, выданные остаются', () => {
    const user = makeUser(3000000);
    let calls = 0;
    assert.throws(
      () => summonGoldOp(user, {
        n: 10, cost: 2000000, requestId: 'sum-req-3',
        roll: () => {
          calls += 1;
          if (calls === 4) throw new Error('roll exploded');
          return { uid: `h${calls}` };
        },
      }),
      /roll exploded/,
    );
    // 3 выдано (по 200k каждый), 7 возвращено: 3000000 − 2000000 + 1400000.
    assert.equal(user.resources.gold, 2400000);
  });

  it('успешный призыв: метка стоит, повтор requestId — idempotentReplay без двойного списания', () => {
    const user = makeUser(500000);
    const first = summonGoldOp(user, {
      n: 1, cost: 200000, requestId: 'sum-req-4',
      roll: () => ({ uid: 'h1' }),
    });
    assert.equal(first.status, 200);
    assert.equal(user.resources.gold, 300000);

    const second = summonGoldOp(user, {
      n: 1, cost: 200000, requestId: 'sum-req-4',
      roll: () => ({ uid: 'h2' }),
    });
    assert.equal(second.body.idempotentReplay, true);
    assert.deepEqual(second.body.pulls, [], 'герои повторно не выдаются');
    assert.equal(user.resources.gold, 300000, 'золото не списано повторно');
  });
});
