#!/usr/bin/env node
/**
 * Синхронизация боевого ростера арены (frontend/public/arena/heroes.js) с
 * серверным каталогом навыков (shared/heroes-config.json).
 *
 * Источник правды — сервер: бой считается там, арена только проигрывает лог.
 * Раньше ростер жил своей жизнью: у 38 из 54 героев второй навык на клиенте был
 * другим (Storm Herald: сервер «Storm Ward» — щит и провокация, арена «Chain
 * Lightning»), реплей не находил навык по имени и играл чужую анимацию, а
 * подсказки показывали свои проценты и статусы, которых сервер не накладывает.
 *
 * Скрипт переписывает ТОЛЬКО смысловые поля способностей и пассивки:
 *   name, cd, target, mult, onHit, heal, shield, cleanse, dispel, revive, execute
 * Слоты: серверный 1 → abilities[0], 2 → abilities[1], 3 → ульта (abilities[2]),
 * 4 (пассивка) → passive (id/name/desc; иконка остаётся).
 * Презентация (id способности, icon, anim, vfx) сохраняется, пока слот остаётся
 * того же вида (урон/поддержка). Если вид сменился — vfx берётся под новый вид
 * (heal/buff), иконка — серверная, если такой файл есть в arena/assets/skills.
 * Листы, crop, портреты, карточки — не трогаются (строки вне способностей
 * остаются байт-в-байт).
 *
 * Статусы — как их реально накладывает backend/combat-engine.js по ключам
 * behavior (при каталожном behavior текст описания и fx-маппинг имени статусов
 * НЕ добавляют — см. backend/skill-behavior.js resolveSkillBehavior/catalogFx).
 *
 *   node scripts/sync-arena-roster.mjs          — переписать heroes.js
 *   node scripts/sync-arena-roster.mjs --check  — только сверить (exit 1 при дрейфе)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CFG = path.join(root, 'shared/heroes-config.json');
const HEROES = path.join(root, 'frontend/public/arena/heroes.js');
const ID_MAP = path.join(root, 'frontend/src/data/arenaIdMap.json');
const SKILL_ICONS = path.join(root, 'frontend/public/arena/assets/skills');

// То же правило «баф на весь отряд», что в utilityTargets сервера
// (backend/combat/actions.js): у навыка каталога охват решают флаги
// teamHeal/teamBuff, слова в тексте — только у навыков без behavior.
const TEAM_ALLY_RE = /\ball(?:y|ies|ied)\b|союз|отряд|\bteam|\bparty\b|всех/i;
// Ключи, при которых ударный навык ещё и баффает (applyGuardBuffsIfNeeded).
const GUARD_KEYS = ['shield', 'buffDef', 'buffAtk', 'buffCrit', 'buffEvasion', 'haste', 'taunt', 'cleanse', 'reflect'];
const DEFAULT_SHIELD = 0.12;   // доля maxHP щита в локальном бою/подсказке (сервер считает щит силой статуса)
const DEFAULT_AMT = 0.15;      // сила fortify/expose для подсказки, если в ростере её не было

export function arenaIdOf(heroId, idMap) {
  return idMap[heroId] || String(heroId || '').replace(/^ba_/, '');
}

const num = (v) => Number(v) || 0;
const r2 = (v) => Math.round(v * 100) / 100;

/** Статусы по врагу с удара ударного навыка — как в applyHit сервера. */
function hitStatuses(b, d, old) {
  const oldAmt = (st) => ((old.onHit || []).find((e) => e.st === st && !e.self) || {}).amt;
  const out = [];
  const add = (st, n, extra) => {
    const prev = out.find((e) => e.st === st);
    if (prev) { prev.n = Math.max(prev.n, n); return; }
    out.push({ st, n, ...(extra || {}) });
  };
  const dot = Math.max(1, d || 2);
  if (b.stun) add('stun', Math.max(1, d || 1));
  if (b.freeze) add('frozen', 1);
  if (b.slow) add('slow', dot);
  if (b.silence) add('silence', Math.max(1, d || 2));
  if (b.blind) add('blind', Math.max(1, d || 1));
  if (b.burn) add('burn', dot);
  if (b.bleed) add('bleed', dot);
  if (b.curseOnHit) add('curse', dot);
  if (b.wither) add('wither', Math.max(2, d || 2));
  if (b.antiHeal) add('wither', 2);                         // anti_heal → wither (mapServerStatus)
  if (b.expose) add('expose', dot, { amt: oldAmt('expose') ?? DEFAULT_AMT });
  if (b.mark) add('expose', 3, { amt: oldAmt('expose') ?? DEFAULT_AMT });   // mark → expose
  return out;
}

/** Союзные статусы (applyUtilityBuffEffects). self — навешиваются на кастера. */
function allyStatuses(b, d, old, self) {
  const oldAmt = (st) => ((old.onHit || []).find((e) => e.st === st) || {}).amt;
  const n = Math.max(1, d || 2);
  const out = [];
  const add = (st, extra) => { if (!out.some((e) => e.st === st)) out.push({ st, n, ...(extra || {}), ...(self ? { self: true } : {}) }); };
  if (b.buffAtk || b.buffCrit) add('buff');
  if (b.buffEvasion) add('evasion');
  if (b.haste) add('haste');
  if (b.regen) add('regen');
  if (b.fortify) add('fortify', { amt: oldAmt('fortify') ?? DEFAULT_AMT });
  if (b.immune) add('immune');
  if (b.vamp) add('vamp');
  if (b.reflect) add('thorns');
  return out;
}

/**
 * Серверный навык → смысловые поля способности арены. old — прежняя
 * способность того же слота (из неё берутся id/icon/anim/vfx).
 */
export function deriveAbility(skill, old, ctx = {}) {
  const b = skill.behavior || {};
  const d = num(skill.durationTurns);
  const dmg = num(skill.damagePct) > 0;
  const healPct = num(skill.healPct);
  const text = `${skill.name || ''} ${skill.desc || ''}`;
  const teamWide = !!b.teamHeal || !!b.teamBuff || (!skill.behavior && TEAM_ALLY_RE.test(text));
  const oldIsDmg = num(old.mult) > 0;

  const a = { id: old.id, icon: old.icon, name: skill.name };
  if (old.ult) a.ult = true;
  a.cd = num(skill.cooldown);
  a.anim = old.anim;

  let onHit = [];
  if (dmg) {
    a.target = b.aoe ? 'all' : (b.splash ? 'two' : (b.preferLowHp ? 'lowest' : 'one'));
    a.mult = r2(num(skill.damagePct) / 100);
    onHit = hitStatuses(b, d, old);
    if (GUARD_KEYS.some((k) => b[k])) {
      onHit.push(...allyStatuses(b, d, old, true));
      if (b.shield || b.buffDef) onHit.push({ st: 'shield', n: Math.max(1, d || 2), self: true });
      if (b.taunt) onHit.push({ st: 'taunt', n: Math.max(1, d || 2), self: true });
    }
  } else {
    if (b.allyTwo) a.target = 'allyTwo';
    else if (healPct > 0 || b.revive) a.target = b.teamHeal ? 'allyAll' : 'allyLow';
    else a.target = teamWide ? 'allyAll' : 'self';
    a.mult = 0;
    onHit = allyStatuses(b, d, old, false);
    if (b.taunt) onHit.push({ st: 'taunt', n: Math.max(1, d || 2), self: true });
  }

  // вид слота сменился — эффект и иконка под новый вид
  if (dmg === oldIsDmg) {
    a.vfx = old.vfx;
  } else {
    a.vfx = dmg ? (ctx.attackVfx || 'melee') : ((healPct > 0 || b.revive) ? 'heal' : 'buff');
    const srvIcon = String(skill.icon || '').split('/').pop();
    if (srvIcon && fs.existsSync(path.join(SKILL_ICONS, srvIcon))) a.icon = `assets/skills/${srvIcon}`;
    else if (!dmg) a.icon = `assets/skills/${(healPct > 0 || b.revive) ? 'hel_bless.webp' : (b.shield || b.taunt) ? 'mal_ward.webp' : 'hel_rally.webp'}`;
  }

  if (!dmg) {
    if (b.cleanse) a.cleanse = true;
    if (healPct > 0) a.heal = r2(healPct / 100);
    if (b.shield || b.buffDef) a.shield = old.shield || DEFAULT_SHIELD;
    if (b.revive) a.revive = num(b.revive);
  }
  if (dmg && b.dispel) a.dispel = true;
  if (onHit.length) a.onHit = onHit;
  return a;
}

// ── сериализация в стиле heroes.js (одна способность — одна строка) ──
function q(s) {
  s = String(s);
  if (!s.includes("'")) return `'${s}'`;
  if (!s.includes('"')) return `"${s}"`;
  return `'${s.replace(/'/g, "\\'")}'`;
}
function val(v) {
  if (typeof v === 'string') return q(v);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `[${v.map(val).join(', ')}]`;
  return `{ ${Object.entries(v).map(([k, x]) => `${k}: ${val(x)}`).join(', ')} }`;
}
const ORDER = ['id', 'icon', 'name', 'ult', 'cd', 'anim', 'target', 'mult', 'vfx', 'dispel', 'cleanse', 'heal', 'shield', 'revive', 'onHit'];
export function serializeAbility(a) {
  const keys = [...ORDER.filter((k) => k in a), ...Object.keys(a).filter((k) => !ORDER.includes(k))];
  return `{ ${keys.map((k) => `${k}: ${val(a[k])}`).join(', ')} }`;
}

export async function loadSources() {
  const cfg = JSON.parse(fs.readFileSync(CFG, 'utf8'));
  const idMap = JSON.parse(fs.readFileSync(ID_MAP, 'utf8'));
  // cache-bust: при --check после записи нужен свежий модуль
  const { ROSTER } = await import(`${pathToFileURL(HEROES).href}?t=${Date.now()}`);
  return { cfg, idMap, ROSTER };
}

/** План правок: для каждого героя — новые способности и пассивка. */
export function buildPlan({ cfg, idMap, ROSTER }) {
  const byId = new Map(ROSTER.map((h) => [h.id, h]));
  const plan = []; const problems = [];
  for (const hero of cfg.heroes || []) {
    const cid = arenaIdOf(hero.heroId, idMap);
    const h = byId.get(cid);
    if (!h) { problems.push(`${hero.heroId}: нет героя «${cid}» в ростере арены`); continue; }
    const skills = [...(hero.skills || [])].sort((x, y) => x.slot - y.slot);
    const actives = skills.filter((s) => !(s.behavior && s.behavior.passive));
    const abs = h.abilities || [];
    if (actives.length !== 3 || abs.length !== 3 || !abs[2].ult) {
      problems.push(`${hero.heroId}: ожидалось 3 активных навыка и ульта третьей (сервер ${actives.length}, арена ${abs.length})`);
      continue;
    }
    const firstDmg = abs.find((a) => a.mult > 0);
    const ctx = { attackVfx: firstDmg ? firstDmg.vfx : (h.role === 'melee' ? 'melee' : 'proj') };
    const next = actives.map((s, i) => deriveAbility(s, abs[i], ctx));
    const sp = hero.passive || {};
    const passive = { ...h.passive };
    if (sp.id) passive.id = sp.id;
    if (sp.name) passive.name = sp.name;
    if (sp.desc) passive.desc = sp.desc;
    plan.push({ heroId: hero.heroId, cid, old: abs, next, oldPassive: h.passive, passive });
  }
  return { plan, problems };
}

function rewrite(src, plan) {
  const lines = src.split('\n');
  let changedAbilities = 0, changedPassives = 0;
  for (const p of plan) {
    const start = lines.findIndex((l) => l.startsWith(`    id: '${p.cid}', name:`));
    if (start < 0) throw new Error(`не найден блок героя ${p.cid}`);
    let end = start + 1;
    while (end < lines.length && !/^\s{4}sheets: \{/.test(lines[end])) end++;
    for (let i = 0; i < 3; i++) {
      const oldId = p.old[i].id;
      const li = lines.findIndex((l, ix) => ix > start && ix < end && l.trimStart().startsWith(`{ id: '${oldId}',`));
      if (li < 0) throw new Error(`${p.cid}: не найдена строка способности ${oldId}`);
      const indent = lines[li].match(/^\s*/)[0];
      const tail = lines[li].slice(lines[li].lastIndexOf('}') + 1);   // «,» и хвостовой комментарий
      const nl = indent + serializeAbility(p.next[i]) + tail;
      if (nl !== lines[li]) { lines[li] = nl; changedAbilities++; }
    }
    const pi = lines.findIndex((l, ix) => ix > start && ix < end && /^\s+passive: \{ id: /.test(l));
    if (pi < 0) throw new Error(`${p.cid}: не найдена строка passive`);
    const indent = lines[pi].match(/^\s*/)[0];
    const pl = `${indent}passive: ${val(p.passive)},`;
    if (pl !== lines[pi]) { lines[pi] = pl; changedPassives++; }
  }
  return { out: lines.join('\n'), changedAbilities, changedPassives };
}

async function main() {
  const check = process.argv.includes('--check');
  const src = fs.readFileSync(HEROES, 'utf8');
  const { plan, problems } = buildPlan(await loadSources());
  if (problems.length) {
    for (const p of problems) console.error('✗', p);
    process.exit(1);
  }
  const { out, changedAbilities, changedPassives } = rewrite(src, plan);
  if (check) {
    if (out !== src) {
      console.error(`✗ ростер арены разошёлся с сервером: ${changedAbilities} способност(ей), ${changedPassives} пассив(ок). Запусти node scripts/sync-arena-roster.mjs`);
      process.exit(1);
    }
    console.log(`✓ ростер арены совпадает с сервером (${plan.length} героев)`);
    return;
  }
  // сводка: у кого поменялся ВИД слота (урон ↔ поддержка) и имена
  let renamed = 0, kindFlips = 0;
  for (const p of plan) {
    p.next.forEach((a, i) => {
      const o = p.old[i];
      if (o.name !== a.name) renamed++;
      if ((o.mult > 0) !== (a.mult > 0)) { kindFlips++; console.log(`  ${p.cid} слот ${i + 1}: «${o.name}» (${o.mult > 0 ? 'урон' : 'поддержка'}) → «${a.name}» (${a.mult > 0 ? 'урон' : 'поддержка'}), vfx ${o.vfx}→${a.vfx}, icon ${a.icon}`); }
    });
  }
  fs.writeFileSync(HEROES, out);
  console.log(`✓ героев ${plan.length}: строк способностей изменено ${changedAbilities}, пассивок ${changedPassives}; переименовано ${renamed}, смена вида слота ${kindFlips}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
