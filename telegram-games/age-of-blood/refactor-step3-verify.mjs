// Step-3 verification: (a) missing imports check, (b) byte-exact body proof vs git HEAD.
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const origSrc = execSync('git show HEAD:./frontend/src/App.jsx').toString();
const orig = origSrc.split(/\r?\n/);

// universe from ORIGINAL (pre-step-3) App.jsx: imports + top-level decls
const universe = new Map();
const importRe = /import\s+([\s\S]*?)\s+from\s+'([^']+)';/g;
let m;
while ((m = importRe.exec(origSrc))) {
  let rest = m[1].trim();
  const source = m[2];
  if (!rest.startsWith('{')) {
    const ci = rest.indexOf(',');
    const defName = (ci === -1 ? rest : rest.slice(0, ci)).trim();
    if (defName) universe.set(defName, `import ${source}`);
    rest = ci === -1 ? '' : rest.slice(ci + 1).trim();
  }
  const named = rest.match(/\{([\s\S]*)\}/);
  if (named) named[1].split(',').map((s) => s.trim()).filter(Boolean)
    .forEach((e) => universe.set(e.split(/\s+as\s+/).pop().trim(), `import ${source}`));
}
[/^(?:async\s+)?function\s+(\w+)/gm, /^const\s+(\w+)\s*=/gm].forEach((re) => {
  let mm;
  while ((mm = re.exec(origSrc))) if (!universe.has(mm[1])) universe.set(mm[1], 'app-level');
});

const GLOBALS = new Set([
  'React', 'require', 'module', 'exports', 'process', 'console', 'window', 'document',
  'localStorage', 'sessionStorage', 'JSON', 'Object', 'Array', 'Math', 'Number', 'String',
  'Boolean', 'Date', 'Promise', 'Error', 'TypeError', 'RegExp', 'Map', 'Set',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'fetch', 'Image',
  'URLSearchParams', 'URL', 'navigator', 'location', 'history', 'alert', 'confirm',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'Infinity', 'NaN', 'undefined',
  'encodeURIComponent', 'decodeURIComponent', 'btoa', 'atob', 'requestAnimationFrame',
  'getComputedStyle', 'CustomEvent', 'Event', 'Intl', 'Symbol', 'BigInt',
]);

const moves = [
  ['frontend/src/components/IntroScreen.jsx', [[186, 344]]],
  ['frontend/src/components/DailyLoginModal.jsx', [[346, 396]]],
  ['frontend/src/components/OfflineIncomeModal.jsx', [[398, 424]]],
  ['frontend/src/components/WelcomeTicketsModal.jsx', [[427, 491]]],
];

let fail = 0;
for (const [file, ranges] of moves) {
  const src = fs.readFileSync(file, 'utf8');
  // (a) missing imports
  const imported = new Set();
  const imRe = /import\s+([\s\S]*?)\s+from\s+'[^']+';/g;
  let mm;
  while ((mm = imRe.exec(src))) {
    let rest = mm[1].trim();
    if (!rest.startsWith('{')) {
      const ci = rest.indexOf(',');
      const defName = (ci === -1 ? rest : rest.slice(0, ci)).trim();
      if (defName) imported.add(defName);
      rest = ci === -1 ? '' : rest.slice(ci + 1).trim();
    }
    const named = rest.match(/\{([\s\S]*)\}/);
    if (named) named[1].split(',').map((s) => s.trim()).filter(Boolean)
      .forEach((e) => imported.add(e.split(/\s+as\s+/).pop().trim()));
  }
  const declared = new Set();
  [/^(?:export\s+default\s+)?(?:async\s+)?function\s+(\w+)/gm, /^const\s+(\w+)\s*=/gm, /^let\s+(\w+)\s*=/gm]
    .forEach((re) => { let x; while ((x = re.exec(src))) declared.add(x[1]); });
  const srcNoImports = src.replace(imRe, '');
  const used = new Set();
  const idRe = /(?<![.\w$'"/])[A-Za-z_$][A-Za-z0-9_$]*/g;
  let im;
  while ((im = idRe.exec(srcNoImports))) used.add(im[0]);
  const missing = [];
  for (const name of used) {
    if (GLOBALS.has(name) || imported.has(name) || declared.has(name)) continue;
    if (universe.has(name)) missing.push(`${name} (${universe.get(name)})`);
  }

  // (b) byte-exact proof
  const expected = ranges.map(([a, b]) => orig.slice(a - 1, b).join('\n')).join('\n\n') + '\n';
  const lines = src.split(/\r?\n/);
  let i = 0;
  while (i < lines.length && (lines[i].startsWith('import ') || lines[i] === '')) i += 1;
  const body = lines.slice(i).join('\n').replace(/export default function (\w+)\(/g, 'function $1(');
  const proof = body === expected;
  if (missing.length || !proof) {
    fail += 1;
    console.log(`FAIL ${file}${missing.length ? ` MISSING: ${missing.join(', ')}` : ''}${!proof ? ' BODY-DIFF' : ''}`);
  } else {
    console.log(`OK ${file}`);
  }
}
process.exit(fail ? 1 : 0);
