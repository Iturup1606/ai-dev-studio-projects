// Unused imports in current App.jsx that were still used at git HEAD (= step-3 fallout to trim).
import fs from 'node:fs';
import { execSync } from 'node:child_process';

function unusedImports(src) {
  const imported = [];
  const re = /import\s+([\s\S]*?)\s+from\s+'([^']+)';/g;
  let m;
  while ((m = re.exec(src))) {
    let rest = m[1].trim();
    if (!rest.startsWith('{')) {
      const ci = rest.indexOf(',');
      const defName = (ci === -1 ? rest : rest.slice(0, ci)).trim();
      if (defName) imported.push(defName);
      rest = ci === -1 ? '' : rest.slice(ci + 1).trim();
    }
    const named = rest.match(/\{([\s\S]*)\}/);
    if (named) named[1].split(',').map((s) => s.trim()).filter(Boolean)
      .forEach((e) => imported.push(e.split(/\s+as\s+/).pop().trim()));
  }
  const body = src
    .replace(/import\s+[\s\S]*?\s+from\s+'[^']+';/g, '')
    .replace(/import\([^)]*\)/g, '');
  return imported.filter((name) => {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return !new RegExp(`(?<![.\\w$])${esc}\\b`).test(body);
  });
}

const now = fs.readFileSync('frontend/src/App.jsx', 'utf8');
const head = execSync('git show HEAD:./frontend/src/App.jsx').toString();
const unusedNow = new Set(unusedImports(now));
const unusedHead = new Set(unusedImports(head));
const fallout = [...unusedNow].filter((n) => !unusedHead.has(n) && n !== 'React');
console.log(fallout.join('\n') || 'none');
