/** Compact per-season economy aggregates. No raw personal events leave the profile. */

const RESOURCE_KEYS = ['gold', 'wood', 'stone', 'iron', 'crystals', 'summonCards', 'heroDust'];

function emptyTotals() {
  return Object.fromEntries(RESOURCE_KEYS.map((key) => [key, 0]));
}

function ensureEconomyTelemetry(user, now = Date.now()) {
  const seasonId = user?.gameSeasonId || user?.seasonId || 'legacy';
  if (!user.economyTelemetry || user.economyTelemetry.seasonId !== seasonId) {
    user.economyTelemetry = {
      seasonId,
      startedAt: now,
      updatedAt: now,
      sources: emptyTotals(),
      sinks: emptyTotals(),
      actions: {},
      eventCount: 0,
    };
  }
  return user.economyTelemetry;
}

function recordEconomyDelta(user, deltas, actionType = 'unknown', now = Date.now()) {
  if (!user || !deltas) return null;
  const telemetry = ensureEconomyTelemetry(user, now);
  const action = telemetry.actions[actionType] || { sources: emptyTotals(), sinks: emptyTotals(), events: 0 };
  let recorded = false;
  for (const key of RESOURCE_KEYS) {
    const amount = Number(deltas[key]) || 0;
    if (!amount) continue;
    const bucket = amount > 0 ? 'sources' : 'sinks';
    const absolute = Math.abs(amount);
    telemetry[bucket][key] += absolute;
    action[bucket][key] += absolute;
    recorded = true;
  }
  if (recorded) {
    action.events += 1;
    telemetry.eventCount += 1;
    telemetry.updatedAt = now;
    telemetry.actions[actionType] = action;
  }
  return telemetry;
}

function publicEconomyTelemetry(user) {
  const telemetry = ensureEconomyTelemetry(user);
  const net = {};
  for (const key of RESOURCE_KEYS) net[key] = telemetry.sources[key] - telemetry.sinks[key];
  const topActions = Object.entries(telemetry.actions)
    .map(([actionType, value]) => ({ actionType, events: value.events, sources: value.sources, sinks: value.sinks }))
    .sort((a, b) => b.events - a.events)
    .slice(0, 20);
  return {
    seasonId: telemetry.seasonId,
    startedAt: telemetry.startedAt,
    updatedAt: telemetry.updatedAt,
    eventCount: telemetry.eventCount,
    sources: { ...telemetry.sources },
    sinks: { ...telemetry.sinks },
    net,
    topActions,
  };
}

module.exports = {
  RESOURCE_KEYS,
  ensureEconomyTelemetry,
  recordEconomyDelta,
  publicEconomyTelemetry,
};
