// One-off step 3: trim fallout imports in App.jsx + collapse deletion seam blanks.
import fs from 'node:fs';
const APP = 'frontend/src/App.jsx';
let src = fs.readFileSync(APP, 'utf8');

const pairs = [
  ["import { APP_VERSION, SCENE_META, DAILY_REWARDS_UI, canShowDailyLogin } from './app/appConstants';",
   "import { APP_VERSION, SCENE_META, canShowDailyLogin } from './app/appConstants';"],
  ["import ResourceIcon from './components/ResourceIcon';\n", ''],
  ["import ResourceRewardLine from './components/ResourceRewardLine';\n", ''],
  ["import GameButton, { useBodyScrollLock } from './components/GameButton';\n", ''],
  ['  fmt,\n', ''],
  ['  rarityOf,\n', ''],
  ['  sortedResourceEntries,\n', ''],
];

for (const [oldS, newS] of pairs) {
  const count = src.split(oldS).length - 1;
  if (count !== 1) throw new Error(`match count ${count} for: ${oldS.slice(0, 70)}`);
  src = src.replace(oldS, newS);
}
// collapse 3+ blank lines left by deletions (only the seam before the АЛЬЯНС banner)
src = src.replace(/\n{4,}(?=\/\/ ={10,}\n\/\/  АЛЬЯНС)/, '\n\n\n');
fs.writeFileSync(APP, src);
console.log('trim3 ok');
