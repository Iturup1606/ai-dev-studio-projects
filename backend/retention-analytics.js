/** Profile-backed retention funnel. Activity days survive process restarts. */

const { dayKey: utcDay } = require('./utils/date-key');

function touchPlayerActivity(user, now = Date.now()) {
  if (!user) return;
  const today = utcDay(now);
  const days = Array.isArray(user.activityDays) ? user.activityDays : [];
  if (!days.includes(today)) days.push(today);
  user.activityDays = days.slice(-45);
  user.lastActiveAt = now;
}

function activeOnOffset(user, offset) {
  const createdAt = Number(user.createdAt || 0);
  if (!createdAt) return false;
  const target = utcDay(createdAt + offset * 86400000);
  return (user.activityDays || []).includes(target);
}

function pct(value, total) {
  return total ? Number((value / total * 100).toFixed(1)) : 0;
}

function buildRetentionReport(users, now = Date.now()) {
  const rows = Object.values(users || {}).filter((user) => user?.id && user.createdAt);
  const eligible = (offset) => rows.filter((user) => now - user.createdAt >= offset * 86400000);
  const retained = (offset) => eligible(offset).filter((user) => activeOnOffset(user, offset)).length;
  const tutorialCompleted = rows.filter((user) => user.tutorialCompletedAt || user.tutorialStep >= 4).length;
  const tutorialSkipped = rows.filter((user) => user.tutorialSkippedAt).length;
  const firstBattle = rows.filter((user) => (user.wins || 0) + (user.losses || 0) > 0).length;
  const purchasers = rows.filter((user) =>
    (user.lifetimeCrystalsPurchased || 0) > 0 || (user.realShopPurchases || []).length > 0).length;
  const stages = [
    { id: 'created', count: rows.length },
    { id: 'tutorial', count: tutorialCompleted },
    { id: 'firstBattle', count: firstBattle },
    { id: 'purchase', count: purchasers },
  ];
  const dropoffs = stages.slice(1).map((stage, index) => {
    const previous = stages[index];
    return { from: previous.id, to: stage.id, lost: Math.max(0, previous.count - stage.count), lossPct: pct(Math.max(0, previous.count - stage.count), previous.count) };
  });
  const retention = {};
  for (const day of [1, 3, 7]) {
    const base = eligible(day).length;
    const value = retained(day);
    retention[`d${day}`] = { eligible: base, retained: value, pct: pct(value, base) };
  }
  return {
    generatedAt: now,
    players: rows.length,
    funnel: { tutorialCompleted, tutorialSkipped, firstBattle, purchasers, stages, dropoffs },
    retention,
  };
}

module.exports = { touchPlayerActivity, buildRetentionReport };
