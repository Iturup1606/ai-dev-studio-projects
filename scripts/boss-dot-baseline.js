/**
 * Базовая линия урона по мировому боссу — снимок ДО выката капа DoT
 * (fix/boss-dot-cap, аудит §10). ТОЛЬКО ЧТЕНИЕ: ничего не пишет ни в KV,
 * ни в файлы. Результат — JSON в stdout; снимок по AGENTS.md §7 сохраняется
 * отдельным осознанным действием (см. docs/BOSS-DOT-CAP-RELEASE.md).
 *
 * Источники:
 *   состояние босса — KV-ключ aob:world_boss (current/previous сутки)
 *     или локальный JSON-дамп состояния (--state=path);
 *   профили — storage.loadAllUsers() (KV) или дамп (--users=path,
 *     формат backend/game-data.json).
 *
 * Запуск:
 *   node scripts/boss-dot-baseline.js                      # KV, вчерашние сутки
 *   node scripts/boss-dot-baseline.js --day=current        # KV, текущие сутки
 *   node scripts/boss-dot-baseline.js --state=wb.json --users=backend/game-data.json
 *
 * Что считает:
 *   - урон участников за сутки: mean/median/децили/max/total;
 *   - долю участников с DoT-носителем в боевом отряде (burn/poison/dot-навык
 *     разблокирован по уровню) — это те, чей урон изменит кап;
 *   - оценку доли DoT в суммарном уроне (для пересчёта HP_PER_PARTICIPANT).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'backend/load-env')).loadLocalEnv();

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));

const { resolveSkillFx } = require(path.join(ROOT, 'backend/battle-effects'));
const heroesConfig = require(path.join(ROOT, 'shared/heroes-config.json'));

// DoT-носители каталога: навык → статус burn/poison/dot (та же функция, что в бою).
const DOT_SLOTS_BY_HERO = new Map(); // heroId -> [{slot, unlockLevel, status}]
for (const h of heroesConfig.heroes) {
  const slots = [];
  for (const s of h.skills || []) {
    const fx = resolveSkillFx(s.name, 'power', 'skill', s);
    if (fx && ['burn', 'poison', 'dot'].includes(fx.statusApply)) {
      slots.push({ slot: s.slot, unlockLevel: s.unlockLevel ?? 1, status: fx.statusApply });
    }
  }
  if (slots.length) DOT_SLOTS_BY_HERO.set(h.heroId, slots);
}

function squadOf(user) {
  const bt = (user.battleTeam || []).filter(Boolean);
  const as = (user.activeSquad || []).filter(Boolean);
  const heroes = user.heroes || [];
  const uids = bt.length ? bt : as;
  if (uids.length) {
    const set = new Set(uids);
    const picked = heroes.filter((h) => set.has(h.uid));
    if (picked.length) return picked;
  }
  return heroes.slice(0, 3);
}

/** У героя есть РАЗБЛОКИРОВАННЫЙ DoT-навык? */
function heroHasDot(hero) {
  const slots = DOT_SLOTS_BY_HERO.get(hero.templateId);
  if (!slots) return null;
  const unlocked = slots.filter((s) => (hero.level || 1) >= s.unlockLevel);
  return unlocked.length ? unlocked : null;
}

async function readWorldBossState() {
  if (args.state) {
    return JSON.parse(fs.readFileSync(String(args.state), 'utf8'));
  }
  const { Redis } = require(path.join(ROOT, 'backend/node_modules/@upstash/redis'));
  const redis = new Redis({
    url: process.env.KV_REST_API_URL,
    token: process.env.KV_REST_API_TOKEN,
  });
  const raw = await redis.get('aob:world_boss');
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

async function readUsers() {
  if (args.users) {
    const d = JSON.parse(fs.readFileSync(String(args.users), 'utf8'));
    return Object.values(d.users || {});
  }
  const storage = require(path.join(ROOT, 'backend/storage'));
  const all = await storage.loadAllUsers();
  return all ? Object.values(all) : [];
}

const pct = (arr, p) => {
  if (!arr.length) return 0;
  const v = [...arr].sort((a, b) => a - b);
  return v[Math.min(v.length - 1, Math.floor(v.length * p))];
};

(async () => {
  const world = await readWorldBossState();
  if (!world || (!world.current && !world.previous)) {
    console.error('Состояние мирового босса не найдено (ни KV, ни --state).');
    process.exit(1);
  }
  const day = args.day === 'current' ? 'current' : 'previous';
  const state = world[day] || world.current || world.previous;
  const damage = Object.entries(state.damage || {})
    .map(([userId, dmg]) => ({ userId, dmg: Number(dmg) || 0 }))
    .filter((r) => r.dmg > 0)
    .sort((a, b) => b.dmg - a.dmg);

  const users = await readUsers();
  const byId = new Map(users.map((u) => [u.id, u]));

  let carriers = 0;
  const carrierRows = [];
  for (const row of damage) {
    const u = byId.get(row.userId);
    if (!u) continue;
    const squad = squadOf(u);
    const dots = [];
    for (const h of squad) {
      const has = heroHasDot(h);
      if (has) dots.push(`${h.templateId}(${has.map((s) => `${s.status}#${s.slot}`).join('/')})`);
    }
    if (dots.length) {
      carriers += 1;
      carrierRows.push({ userId: row.userId, dmg: row.dmg, dots });
    }
  }

  const vals = damage.map((r) => r.dmg);
  const total = vals.reduce((a, b) => a + b, 0);
  const carrierDmg = carrierRows.reduce((a, r) => a + r.dmg, 0);
  const report = {
    day: state.date || day,
    bossMaxHp: state.maxHp ?? null,
    hpLeft: state.hp ?? null,
    defeated: (state.hp ?? 1) === 0,
    participants: damage.length,
    damagePerParticipant: {
      mean: Math.round(total / Math.max(1, damage.length)),
      median: pct(vals, 0.5),
      p10: pct(vals, 0.1), p25: pct(vals, 0.25), p75: pct(vals, 0.75), p90: pct(vals, 0.9),
      max: vals[0] || 0,
      total,
    },
    dotCarriers: {
      count: carriers,
      shareOfParticipants: damage.length ? Number((carriers / damage.length).toFixed(3)) : 0,
      shareOfTotalDamage: total ? Number((carrierDmg / total).toFixed(3)) : 0,
      topCarriers: carrierRows.slice(0, 10),
    },
    catalog: {
      dotCarrierHeroes: DOT_SLOTS_BY_HERO.size,
      heroIds: [...DOT_SLOTS_BY_HERO.keys()],
    },
    constantsNow: { HP_PER_PARTICIPANT: 4_307_168, DAILY_NORM_PER_POWER: 15 },
    note: 'Только чтение. Снимок в KV по §7 — отдельное действие, см. docs/BOSS-DOT-CAP-RELEASE.md',
  };
  console.log(JSON.stringify(report, null, 2));
})().catch((e) => { console.error('Ошибка:', e.message); process.exit(1); });
