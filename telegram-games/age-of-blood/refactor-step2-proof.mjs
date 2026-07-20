// Proof: each extracted file's body (imports stripped, export default reverted)
// must equal the original App.jsx ranges byte-for-byte.
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const orig = execSync('git show HEAD:./frontend/src/App.jsx').toString().split(/\r?\n/);

const moves = [
  ['frontend/src/components/MailModal.jsx', [[225, 279]]],
  ['frontend/src/components/MailNewsPanel.jsx', [[281, 360]]],
  ['frontend/src/components/ChatStream.jsx', [[362, 386]]],
  ['frontend/src/components/ChatComposer.jsx', [[388, 413]]],
  ['frontend/src/components/WorldChatPanel.jsx', [[415, 450]]],
  ['frontend/src/components/DmPanel.jsx', [[452, 534]]],
  ['frontend/src/components/FriendsPanel.jsx', [[536, 616]]],
  ['frontend/src/components/PlayerSearchPanel.jsx', [[618, 686]]],
  ['frontend/src/tabs/ForgeTab.jsx', [[1095, 1525]]],
  ['frontend/src/tabs/BackpackTab.jsx', [[1526, 1831]]],
  ['frontend/src/tabs/ChestTab.jsx', [[190, 200], [998, 1086], [1833, 1835], [1837, 1905], [1907, 2022]]],
  ['frontend/src/tabs/TerritoryTab.jsx', [[2023, 2350]]],
];

let fail = 0;
for (const [file, ranges] of moves) {
  const expected = ranges.map(([a, b]) => orig.slice(a - 1, b).join('\n')).join('\n\n') + '\n';
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  let i = 0;
  while (i < lines.length && (lines[i].startsWith('import ') || lines[i] === '')) i += 1;
  const body = lines.slice(i).join('\n').replace(/export default function (\w+)\(/g, 'function $1(');
  if (body !== expected) {
    fail += 1;
    const eLines = expected.split('\n'); const bLines = body.split('\n');
    for (let k = 0; k < Math.max(eLines.length, bLines.length); k += 1) {
      if (eLines[k] !== bLines[k]) {
        console.log(`MISMATCH ${file} @line ${k + 1}:\n  exp: ${JSON.stringify(eLines[k])}\n  got: ${JSON.stringify(bLines[k])}`);
        break;
      }
    }
  } else {
    console.log(`OK ${file}`);
  }
}
process.exit(fail ? 1 : 0);
