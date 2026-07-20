// One-off step 3: extract IntroScreen + global modals from App.jsx to components/.
import fs from 'node:fs';

const APP = 'frontend/src/App.jsx';
const lines = fs.readFileSync(APP, 'utf8').split(/\r?\n/);

const universe = new Map();
const importRe = /import\s+([\s\S]*?)\s+from\s+'([^']+)';/g;
let m;
const appSrc = lines.join('\n');
while ((m = importRe.exec(appSrc))) {
  const [, clause, source] = m;
  if (source === 'react') continue; // react handled separately
  let rest = clause.trim();
  if (!rest.startsWith('{')) {
    const commaIdx = rest.indexOf(',');
    const defName = (commaIdx === -1 ? rest : rest.slice(0, commaIdx)).trim();
    if (defName) universe.set(defName, { source, isDefault: true });
    rest = commaIdx === -1 ? '' : rest.slice(commaIdx + 1).trim();
  }
  const named = rest.match(/\{([\s\S]*)\}/);
  if (named) {
    named[1].split(',').map((s) => s.trim()).filter(Boolean).forEach((entry) => {
      universe.set(entry.split(/\s+as\s+/).pop().trim(), { source, isDefault: false });
    });
  }
}
[
  'Embers', 'ResourceFloatLayer', 'TabTransition', 'TabBackBar', 'SoonModal',
  'ModalSheet', 'PlayerAvatar', 'TopPanel', 'BottomNav', 'LordStrip', 'TabTitleRow',
  'MailModal', 'MailNewsPanel', 'ChatStream', 'ChatComposer', 'WorldChatPanel',
  'DmPanel', 'FriendsPanel', 'PlayerSearchPanel',
].forEach((n) => universe.set(n, { source: `./components/${n}`, isDefault: true }));
['ForgeTab', 'BackpackTab', 'ChestTab', 'TerritoryTab']
  .forEach((n) => universe.set(n, { source: `./tabs/${n}`, isDefault: true }));
[
  'TERRITORY_TYPES_UI', 'TERRITORY_MAX_SLOTS_UI', 'TERRITORY_CAP_HOURS_UI', 'TERRITORY_MANUAL_BONUS_UI',
  'TERRITORY_GUARDS', 'ECON_SCALE_UI', 'territoryExpandCostDisplay', 'territoryGuardHp',
  'territoryPendingAmount', 'territoryFillPct', 'territoryBonusMultClient',
].forEach((n) => universe.set(n, { source: './utils/territory', isDefault: false }));
['APP_VERSION', 'IS_DEV', 'SCENE_META', 'DAILY_REWARDS_UI', 'canShowDailyLogin', 'TELEGRAM_BOT_USERNAME']
  .forEach((n) => universe.set(n, { source: './app/appConstants', isDefault: false }));
['loadSquadFromStorage', 'saveSquadToStorage', 'squadStorageKey']
  .forEach((n) => universe.set(n, { source: './utils/squadStorage', isDefault: false }));
['preloadImage', 'extractBackgroundUrls']
  .forEach((n) => universe.set(n, { source: './utils/imagePreload', isDefault: false }));

const APP_LEVEL_STAYS = new Set([
  'ADMIN_PAGE', 'LOAD_RETRY_MAX', 'LOAD_RETRY_DELAYS', 'makeErrorId', 'TabLoadingFallback',
]);

const moves = [
  { dest: 'frontend/src/components/IntroScreen.jsx', ranges: [[186, 344]], main: 'IntroScreen' },
  { dest: 'frontend/src/components/DailyLoginModal.jsx', ranges: [[346, 396]], main: 'DailyLoginModal' },
  { dest: 'frontend/src/components/OfflineIncomeModal.jsx', ranges: [[398, 424]], main: 'OfflineIncomeModal' },
  { dest: 'frontend/src/components/WelcomeTicketsModal.jsx', ranges: [[427, 491]], main: 'WelcomeTicketsModal' },
];

const HOOKS = ['useState', 'useEffect', 'useCallback', 'useMemo', 'useRef'];

const report = [];
for (const move of moves) {
  const bodyParts = move.ranges.map(([a, b]) => lines.slice(a - 1, b).join('\n'));
  let body = bodyParts.join('\n\n');
  body = body.replace(`function ${move.main}(`, `export default function ${move.main}(`);

  const declared = new Set([move.main]);
  [/^(?:async\s+)?function\s+(\w+)/gm, /^const\s+(\w+)\s*=/gm].forEach((re) => {
    let mm;
    while ((mm = re.exec(body))) declared.add(mm[1]);
  });

  const used = new Set();
  const idRe = /(?<![.\w$])[A-Za-z_$][A-Za-z0-9_$]*/g;
  let im;
  while ((im = idRe.exec(body))) used.add(im[0]);

  const needed = new Map();
  const staysHits = [];
  for (const name of used) {
    if (declared.has(name)) continue;
    if (APP_LEVEL_STAYS.has(name)) { staysHits.push(name); continue; }
    const info = universe.get(name);
    if (!info) continue;
    const src2 = info.source.startsWith('./components/')
      ? `./${info.source.slice('./components/'.length)}`
      : `../${info.source.slice(2)}`;
    if (!needed.has(src2)) needed.set(src2, { def: [], named: [] });
    const bucket = needed.get(src2);
    if (info.isDefault) { if (!bucket.def.includes(name)) bucket.def.push(name); }
    else if (!bucket.named.includes(name)) bucket.named.push(name);
  }

  const hooks = HOOKS.filter((h) => used.has(h));
  const importLines = [`import React${hooks.length ? `, { ${hooks.join(', ')} }` : ''} from 'react';`];
  for (const [src2, bucket] of needed) {
    const parts = [];
    if (bucket.def.length) parts.push(bucket.def.join(', '));
    if (bucket.named.length) parts.push(`{ ${bucket.named.join(', ')} }`);
    importLines.push(`import ${parts.join(', ')} from '${src2}';`);
  }

  fs.writeFileSync(move.dest, `${importLines.join('\n')}\n\n${body}\n`);
  report.push(`== ${move.dest}\n${importLines.map((l) => '   ' + l).join('\n')}${staysHits.length ? `\n   !! STAYS-IN-APP: ${staysHits.join(', ')}` : ''}`);
}

// delete ranges bottom-up
const deletions = moves.flatMap((mv) => mv.ranges).sort((a, b) => b[0] - a[0]);
for (const [a, b] of deletions) lines.splice(a - 1, b - a + 1);

const appImports = [
  "import IntroScreen from './components/IntroScreen';",
  "import DailyLoginModal from './components/DailyLoginModal';",
  "import OfflineIncomeModal from './components/OfflineIncomeModal';",
  "import WelcomeTicketsModal from './components/WelcomeTicketsModal';",
];
const anchorIdx = lines.findIndex((l) => l === "import TerritoryTab from './tabs/TerritoryTab';");
if (anchorIdx === -1) throw new Error('anchor not found');
lines.splice(anchorIdx + 1, 0, ...appImports);

fs.writeFileSync(APP, lines.join('\n'));
console.log(report.join('\n'));
console.log('DONE. New App.jsx lines:', lines.length);
