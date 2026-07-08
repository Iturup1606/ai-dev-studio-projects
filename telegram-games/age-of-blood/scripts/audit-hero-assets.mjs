#!/usr/bin/env node
/**
 * Audit hero catalog and on-disk assets.
 * Run: npm run assets:audit
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'shared/heroes-config.json');
const PUBLIC = path.join(ROOT, 'frontend/public');
const LEGACY_HERO_IDS = new Set([
  'bronislav', 'zhdan', 'istoma', 'ogneslav', 'mlada', 'zvenislava', 'vseslav', 'svetozar', 'yaroslav',
  'miroslava', 'bog_yarosti', 'gromovaya_pech', 'brynhilda', 'boginia_voiny', 'kuklovod', 'zhelezny_shon',
  'mudry_mag', 'devyatihvostaya', 'rytsar_zari', 'povelitel_haosa', 'vedma_char', 'svet_slavy',
  'koroleva_morgana', 'prizrachny_klinok', 'hranitel_bezdny', 'povelitel_drakonov', 'bozhestvenny_strazh',
  'pavshaya_princessa', 'krovavyy_berserk', 'korol_mertvyh', 'vladyka_shtormov', 'kuznechny_grom',
  'ledyanaya_strazha', 'sokoliny_glaz', 'burevoy_veter', 'tihaya_smert', 'strannik_pustoshei',
  'klinok_rassveta', 'ognenny_strazh', 'boginya_boya',
]);

const errors = [];
const warnings = [];

function publicPath(urlPath) {
  if (!urlPath || typeof urlPath !== 'string') return null;
  const clean = urlPath.split('?')[0].replace(/^\//, '');
  return path.join(PUBLIC, clean);
}

function fileExists(urlPath) {
  const full = publicPath(urlPath);
  return full && fs.existsSync(full);
}

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
const heroes = config.heroes || [];
const ids = new Set();

for (const hero of heroes) {
  const id = hero.heroId;
  if (!id) errors.push('Hero record missing heroId');
  if (ids.has(id)) errors.push(`Duplicate heroId: ${id}`);
  ids.add(id);

  if (LEGACY_HERO_IDS.has(id)) {
    errors.push(`Legacy hero still in catalog: ${id}`);
  }

  for (const field of ['portrait', 'battleSide']) {
    const value = hero[field];
    if (!value) {
      errors.push(`${id}: missing ${field}`);
      continue;
    }
    if (!fileExists(value)) {
      errors.push(`${id}: ${field} file not found: ${value}`);
    }
    if (/\/(battle-stance|thumbs)\//.test(value)) {
      warnings.push(`${id}: ${field} uses legacy subfolder path: ${value}`);
    }
    if (/\.webp$/i.test(value)) {
      warnings.push(`${id}: ${field} still references .webp (expected .png for 2D catalog): ${value}`);
    }
  }
}

const scanDirs = [
  path.join(PUBLIC, 'images/heroes'),
  path.join(ROOT, 'frontend/src'),
  path.join(ROOT, 'backend'),
  path.join(ROOT, 'shared'),
];

const legacyPatterns = [
  /bronislav|zhdan|istoma|battle-stance\/|thumbs\//,
];

for (const dir of scanDirs) {
  if (!fs.existsSync(dir)) continue;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    for (const name of fs.readdirSync(current)) {
      if (name.startsWith('.') || name === 'node_modules') continue;
      const full = path.join(current, name);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) {
        if (name === 'node_modules' || name === 'dist') continue;
        stack.push(full);
        continue;
      }
      if (!/\.(js|jsx|json|mjs|ts|tsx)$/i.test(name)) continue;
      const rel = path.relative(ROOT, full);
      if (rel === 'scripts/audit-hero-assets.mjs' || rel === 'backend/hero-migration.js') continue;
      const text = fs.readFileSync(full, 'utf8');
      for (const legacyId of LEGACY_HERO_IDS) {
        if (text.includes(`"${legacyId}"`) || text.includes(`'${legacyId}'`)) {
          if (rel === 'backend/game-data.json') continue;
          if (rel.startsWith('backend/tests/')) continue;
          errors.push(`Legacy hero id referenced in ${rel}: ${legacyId}`);
        }
      }
      for (const pattern of legacyPatterns) {
        if (pattern.test(text) && !rel.includes('hero-migration') && !rel.includes('audit-hero-assets')) {
          // only warn for battle-stance/thumbs paths in non-migration files
          if (/\/battle-stance\/|\/thumbs\//.test(text)) {
            warnings.push(`Legacy asset path pattern in ${rel}`);
          }
        }
      }
    }
  }
}

const gameDataPath = path.join(ROOT, 'backend/game-data.json');
if (fs.existsSync(gameDataPath)) {
  try {
    const save = JSON.parse(fs.readFileSync(gameDataPath, 'utf8'));
    for (const [userId, user] of Object.entries(save.users || {})) {
      for (const hero of user.heroes || []) {
        if (LEGACY_HERO_IDS.has(hero.templateId)) {
          warnings.push(`game-data.json user ${userId}: legacy templateId ${hero.templateId} (migrates on server load)`);
        }
      }
      if (user.lordAvatarTemplateId && LEGACY_HERO_IDS.has(user.lordAvatarTemplateId)) {
        warnings.push(`game-data.json user ${userId}: legacy lordAvatarTemplateId ${user.lordAvatarTemplateId} (migrates on server load)`);
      }
    }
  } catch (e) {
    warnings.push(`Could not parse backend/game-data.json: ${e.message}`);
  }
}
if (warnings.length) {
  console.warn(`[assets:audit] warnings (${warnings.length}):`);
  warnings.forEach((w) => console.warn(`  - ${w}`));
}
if (errors.length) {
  console.error(`[assets:audit] FAILED (${errors.length} error(s)):`);
  errors.forEach((e) => console.error(`  - ${e}`));
  process.exit(1);
}
console.log('[assets:audit] OK');
