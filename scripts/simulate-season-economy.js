#!/usr/bin/env node
const { simulateSeasonEconomy } = require('../backend/season-economy-simulator');

const report = simulateSeasonEconomy({ seed: Number(process.argv[2]) || 113 });
console.log(`30-day economy simulation: ${report.population} synthetic players`);
for (const cohort of Object.values(report.cohorts)) {
  console.log(`${cohort.label}: hero ${cohort.medianLeadHeroLevel}, PvP ${cohort.medianPvpPoints}, epic day ${cohort.medianEpicCraftDay ?? '—'}, legendary day ${cohort.medianLegendaryCraftDay ?? '—'}, buildings ${cohort.medianBuildingUpgradesPct.toFixed(1)}% (100% day ${cohort.medianFullUpgradeDay ?? '—'})`);
}
console.log('Balance gates:');
for (const gate of report.gates) console.log(`${gate.pass ? 'PASS' : 'FAIL'} ${gate.label}: ${gate.value}`);
console.log(report.passed ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exitCode = report.passed ? 0 : 1;
