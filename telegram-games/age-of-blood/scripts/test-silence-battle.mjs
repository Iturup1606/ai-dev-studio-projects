/**
 * Verify silenced/stunned fighters don't use named skills in subsequent turns.
 */
const userId = 'guest_gp5zoue';
const res = await fetch(`http://localhost:3001/api/user/${userId}`);
const { user } = await res.json();
const heroUids = user.heroes.slice(0, 3).map((h) => h.uid);

const CC_BLOCK = new Set(['silence', 'blind', 'curse']);
const CC_SKIP = new Set(['stun', 'freeze']);

let bugs = [];

for (let i = 0; i < 40; i++) {
  const battleRes = await fetch('http://localhost:3001/api/battle/pve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, heroUids }),
  });
  const data = await battleRes.json();
  if (!data.result?.log) continue;

  const debuffUntil = new Map();

  for (const entry of data.result.log) {
    const r = entry.round;
    if (entry.statusApply && (CC_BLOCK.has(entry.statusApply) || CC_SKIP.has(entry.statusApply))) {
      debuffUntil.set(entry.target, {
        type: entry.statusApply,
        until: r + (entry.statusDuration || 2),
      });
    }

    const debuff = debuffUntil.get(entry.attacker);
    if (!debuff || r >= debuff.until) continue;

    if (CC_SKIP.has(debuff.type)) {
      bugs.push({ type: 'stun-action', who: entry.attacker, round: r, skill: entry.skillName });
    } else if (CC_BLOCK.has(debuff.type) && entry.skillName) {
      bugs.push({ type: 'silence-skill', who: entry.attacker, round: r, skill: entry.skillName, debuff: debuff.type });
    }
  }
}

console.log(JSON.stringify({ bugCount: bugs.length, sample: bugs.slice(0, 5) }, null, 2));
process.exit(bugs.length ? 1 : 0);
