const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RESEARCH_NODES } = require('../research');
const { researchCost } = require('../economy');

test('every research node has 6 tiers (index 0..5)', () => {
  assert.equal(RESEARCH_NODES.length, 11);
  for (const n of RESEARCH_NODES) {
    assert.equal(n.maxTier, 6, `${n.id} should have 6 tiers`);
  }
});

test('tier cost = 75000 × 3^tier (1.5.8: +50%); 6th tier costs 18 225 000', () => {
  const node = RESEARCH_NODES[0];
  assert.equal(researchCost(node, 0), 75000);
  assert.equal(researchCost(node, 1), 225000);
  assert.equal(researchCost(node, 5), 18225000);
});

test('effect per tier stays linear through the 6th tier', () => {
  for (const n of RESEARCH_NODES) {
    assert.ok(n.effectPerTier >= 0.04 && n.effectPerTier <= 0.08, `${n.id} effect step`);
  }
});
