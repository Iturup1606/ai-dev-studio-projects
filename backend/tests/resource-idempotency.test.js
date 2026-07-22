const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { chargeResources } = require('../anti-cheat/resource-ledger');

describe('resource charge idempotency', () => {
  it('does not charge twice for the same requestId', () => {
    const user = {
      id: 'test-user',
      resources: { gold: 1000, wood: 1000, stone: 1000, iron: 1000, crystals: 1000, summonCards: 10 },
    };
    const requestId = 'req-12345';
    const ctx = { actionType: 'test_charge', requestId };

    const first = chargeResources(user, { gold: 100 }, ctx);
    assert.equal(first.ok, true);
    assert.equal(user.resources.gold, 900);

    const second = chargeResources(user, { gold: 100 }, ctx);
    assert.equal(second.ok, true);
    assert.equal(second.idempotentReplay, true);
    assert.equal(user.resources.gold, 900); // still 900, not 800
  });

  it('charges normally for a different requestId', () => {
    const user = {
      id: 'test-user',
      resources: { gold: 1000, wood: 1000, stone: 1000, iron: 1000, crystals: 1000, summonCards: 10 },
    };
    const ctx1 = { actionType: 'test_charge', requestId: 'req-1' };
    const ctx2 = { actionType: 'test_charge', requestId: 'req-2' };

    chargeResources(user, { gold: 100 }, ctx1);
    chargeResources(user, { gold: 100 }, ctx2);
    assert.equal(user.resources.gold, 800);
  });
});
