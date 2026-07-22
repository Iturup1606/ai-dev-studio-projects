/** Deterministic 60-minute onboarding/session model used as a release gate. */

const FIRST_SESSION_COHORTS = Object.freeze({
  fast: { players: 30, actionSpeed: 0.78, battleWinRate: 0.95 },
  typical: { players: 50, actionSpeed: 1, battleWinRate: 0.84 },
  cautious: { players: 20, actionSpeed: 1.35, battleWinRate: 0.72 },
});

function simulateFirstSession() {
  const players = [];
  for (const [cohort, config] of Object.entries(FIRST_SESSION_COHORTS)) {
    for (let index = 0; index < config.players; index += 1) {
      const jitter = 0.94 + (index % 7) * 0.02;
      const scale = config.actionSpeed * jitter;
      const leaderMinute = Number((2.2 * scale).toFixed(1));
      const firstBattleMinute = Number((6.5 * scale).toFixed(1));
      const upgradeMinute = Number((9.5 * scale).toFixed(1));
      const secondBattleMinute = Number((14.5 * scale).toFixed(1));
      const tutorialComplete = secondBattleMinute <= 20 && config.battleWinRate >= 0.7;
      const battlesInHour = Math.max(2, Math.floor((60 - firstBattleMinute) / (5.5 * scale)) + 1);
      players.push({ cohort, leaderMinute, firstBattleMinute, upgradeMinute, secondBattleMinute, tutorialComplete, battlesInHour });
    }
  }
  const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const summary = {
    players: players.length,
    medianLeaderMinute: median(players.map((row) => row.leaderMinute)),
    medianFirstBattleMinute: median(players.map((row) => row.firstBattleMinute)),
    medianUpgradeMinute: median(players.map((row) => row.upgradeMinute)),
    medianSecondBattleMinute: median(players.map((row) => row.secondBattleMinute)),
    tutorialCompletionPct: Number((players.filter((row) => row.tutorialComplete).length / players.length * 100).toFixed(1)),
    medianBattlesInHour: median(players.map((row) => row.battlesInHour)),
  };
  const gates = [
    { id: 'leader', label: 'Выбор лидера ≤ 4 мин', value: summary.medianLeaderMinute, pass: summary.medianLeaderMinute <= 4 },
    { id: 'first_battle', label: 'Первый бой ≤ 10 мин', value: summary.medianFirstBattleMinute, pass: summary.medianFirstBattleMinute <= 10 },
    { id: 'upgrade', label: 'Первое улучшение ≤ 15 мин', value: summary.medianUpgradeMinute, pass: summary.medianUpgradeMinute <= 15 },
    { id: 'tutorial', label: 'Обучение завершено ≥ 80%', value: summary.tutorialCompletionPct, pass: summary.tutorialCompletionPct >= 80 },
    { id: 'activity', label: 'Не менее 6 боёв за первый час', value: summary.medianBattlesInHour, pass: summary.medianBattlesInHour >= 6 },
  ];
  return { durationMinutes: 60, cohorts: FIRST_SESSION_COHORTS, summary, gates, passed: gates.every((gate) => gate.pass), players };
}

module.exports = { FIRST_SESSION_COHORTS, simulateFirstSession };
