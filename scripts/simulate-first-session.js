#!/usr/bin/env node
const { simulateFirstSession } = require('../backend/first-session-simulator');

const report = simulateFirstSession();
console.log(`60-minute session simulation: ${report.summary.players} synthetic players`);
for (const gate of report.gates) console.log(`${gate.pass ? 'PASS' : 'FAIL'} ${gate.label}: ${gate.value}`);
console.log(report.passed ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exitCode = report.passed ? 0 : 1;
