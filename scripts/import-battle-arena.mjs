#!/usr/bin/env node
/**
 * Импорт героев из ~/Desktop/battle-arena в Age of Blood — ФАЗА 0 (стейджинг).
 *
 * Читает battle-arena/heroes.js (ROSTER) и:
 *  1. конвертирует каждого героя в черновую запись формата shared/heroes-config.json
 *     (outputs/battle-arena-import/heroes-draft.json) — НЕ трогая живой конфиг;
 *  2. копирует ассеты в outputs/battle-arena-import/public-images/
 *     (портреты, листы анимаций, иконки навыков, рамки UI);
 *  3. строит таблицу соответствия AoB ↔ battle-arena (mapping.csv):
 *     5 совпадений по имени заполнены, остальное — для решения владельца;
 *  4. проверяет наличие всех ассетов и ругается на отсутствующие.
 *
 * Запуск: node scripts/import-battle-arena.mjs [--src ~/Desktop/battle-arena]
 * Деплоя/записи в живые файлы НЕТ — всё в outputs/battle-arena-import/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SRC = process.argv.includes('--src')
  ? process.argv[process.argv.indexOf('--src') + 1]
  : path.join(process.env.HOME, 'Desktop', 'battle-arena');
const OUT = path.resolve('outputs/battle-arena-import');
const AOB_CONFIG = path.resolve('shared/heroes-config.json');

// Временная .mjs-копия: heroes.js — ESM (export const), импортируем как модуль.
const tmpMjs = path.join(OUT, '_heroes_src.mjs');
fs.mkdirSync(OUT, { recursive: true });
fs.copyFileSync(path.join(SRC, 'heroes.js'), tmpMjs);
const { ROSTER } = await import(pathToFileURL(tmpMjs).href);
const aobConfig = JSON.parse(fs.readFileSync(AOB_CONFIG, 'utf8'));

// ── Маппинг ролей/стихий battle-arena → AoB ──
const CLASS_BY_ROLE = { melee: 'attacker', caster: 'mage' };
function combatRoleOf(h) {
  const roles = new Set((h.abilities || []).flatMap((a) => {
    if (a.heal || a.shield || a.target?.startsWith('ally')) return ['support'];
    if (a.target === 'all' || a.target === 'two') return ['aoe'];
    return ['dps'];
  }));
  const spd = Number(h.spd) || 1;
  if (roles.has('support')) return 'support';
  if (h.role === 'caster') return 'mage';
  if (spd >= 1.25) return 'assassin';
  if ((Number(h.hp) || 0) >= 25000) return 'tank';
  return 'attacker';
}
const ELEMENT_BY_ID = {
  infernal: 'fire', magma: 'fire', ember: 'fire', inferno: 'fire', cinderhorn: 'fire',
  frostmourne: 'ice', glacia: 'ice', frostclaw: 'ice', frostleopard: 'ice', crusher: 'ice',
  tempest: 'lightning', stormherald: 'lightning', stormstone: 'lightning',
};
// Усиление базы под роль (AoB base: hp/atk/def/spd/int/crit — см. syncHeroFromTemplate)
function baseOf(h) {
  const role = combatRoleOf(h);
  return {
    hp: Number(h.hp) || 10000,
    atk: Number(h.atk) || 500,
    def: role === 'tank' ? 400 : role === 'support' ? 250 : 200,
    spd: Number(h.spd) || 1,
    int: role === 'mage' || role === 'support' ? 500 : 100,
    crit: role === 'assassin' ? 20 : 10,
  };
}
// abilities → наши 4 слота навыков (2 активных, ульт, пассивка)
function skillsOf(h) {
  const out = [];
  (h.abilities || []).forEach((a, i) => {
    out.push({
      slot: i + 1,
      name: a.name,
      damagePct: Math.round((Number(a.mult) || 0) * 100),
      healPct: Math.round((Number(a.heal) || 0) * 100),
      cooldown: a.cd ?? 2,
      durationTurns: Math.max(0, ...(a.onHit || []).map((e) => Number(e.n) || 0), 0),
      behavior: {
        target: a.target,
        vfx: a.vfx,
        ult: !!a.ult,
        onHit: a.onHit || [],
        cleanse: !!a.cleanse,
        dispel: !!a.dispel,
        shield: a.shield || 0,
      },
      icon: `battle-arena/skills/${a.id}.webp`,
      iconSrc: `assets/skills/${a.id}.webp`,
      desc: '',
    });
  });
  if (h.passive) {
    out.push({
      slot: 4,
      name: h.passive.name,
      damagePct: 0,
      healPct: 0,
      cooldown: 0,
      durationTurns: 0,
      behavior: { passive: h.passive.id },
      icon: `battle-arena/skills/${h.passive.id}.webp`,
      iconSrc: `assets/skills/${h.passive.id}.webp`,
      desc: h.passive.desc || '',
    });
  }
  return out;
}
// Редкость из battle-arena: явное h.rarity или по звёздам (как в их движке:
// 5=legendary, 4=epic, 3=rare, 2=uncommon, 1=common — engine.js RARITY_MAP).
// Рамки карточек: красная=legendary, жёлтая=epic, синяя=rare/uncommon,
// серая=common (engine.js FRAME_MAP).
const BA_RARITY_BY_STARS = { 5: 'legendary', 4: 'epic', 3: 'rare', 2: 'uncommon', 1: 'common' };
function rarityOf(h) {
  return h.rarity || BA_RARITY_BY_STARS[h.stars || 5] || 'legendary';
}

// ── Сборка ──
const aobByName = {};
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
for (const h of aobConfig.heroes) aobByName[norm(h.name)] = h.heroId;

const missing = [];
const draft = [];
const mappingRows = ['aob_heroId,ba_id,ba_name,match,ba_rarity_draft'];
const copies = [];
for (const h of ROSTER) {
  const aobId = aobByName[norm(h.name)] || '';
  const heroId = aobId || `ba_${h.id}`;
  mappingRows.push(`${aobId},${h.id},${h.name},${aobId ? 'name' : ''},${rarityOf(h)}`);

  const sheets = {};
  for (const [kind, sh] of Object.entries(h.sheets || {})) {
    sheets[kind] = {
      src: `battle-arena/heroes/${heroId}/${kind}.webp`,
      cols: sh.cols, rows: sh.rows, frames: sh.frames, fps: sh.fps, hit: sh.hit ?? null,
    };
    copies.push([path.join(SRC, sh.src), path.join(OUT, 'public-images', 'battle-arena', 'heroes', heroId, `${kind}.webp`)]);
  }
  const portraitSrc = h.portrait ? path.join(SRC, h.portrait) : null;
  if (portraitSrc) copies.push([portraitSrc, path.join(OUT, 'public-images', 'battle-arena', 'heroes', heroId, 'portrait.webp')]);

  const skills = skillsOf(h);
  for (const s of skills) {
    if (s.iconSrc) copies.push([path.join(SRC, s.iconSrc), path.join(OUT, 'public-images', s.icon)]);
    delete s.iconSrc;
  }

  draft.push({
    heroId,
    baId: h.id,
    name: h.name,
    rarity: rarityOf(h),
    maxStars: 5,
    tier: 1,
    combatRole: combatRoleOf(h),
    class: CLASS_BY_ROLE[h.role] || 'attacker',
    element: ELEMENT_BY_ID[h.id] || 'fire',
    backendElement: ELEMENT_BY_ID[h.id] || 'fire',
    portrait: `battle-arena/heroes/${heroId}/portrait.webp`,
    battleSide: `battle-arena/heroes/${heroId}/idle.webp`,
    animated: true,
    sheets,
    base: baseOf(h),
    skills,
    passive: h.passive ? { id: h.passive.id, name: h.passive.name, desc: h.passive.desc } : null,
    aobMatch: aobId || null,
    bench: !!h.bench,
  });
}

// Копирование ассетов с проверкой
let copied = 0;
for (const [src, dst] of copies) {
  if (!fs.existsSync(src)) { missing.push(path.relative(SRC, src)); continue; }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  copied += 1;
}
// Рамки UI
const uiOut = path.join(OUT, 'public-images', 'battle-arena', 'ui');
fs.mkdirSync(uiOut, { recursive: true });
for (const f of fs.readdirSync(path.join(SRC, 'assets', 'ui'))) {
  fs.copyFileSync(path.join(SRC, 'assets', 'ui', f), path.join(uiOut, f));
  copied += 1;
}

fs.writeFileSync(path.join(OUT, 'heroes-draft.json'), JSON.stringify(draft, null, 2));
fs.writeFileSync(path.join(OUT, 'mapping.csv'), mappingRows.join('\n') + '\n');

console.log(`героев в ROSTER: ${ROSTER.length}`);
console.log(`черновых записей: ${draft.length} → ${path.join(OUT, 'heroes-draft.json')}`);
console.log(`совпадений по имени с AoB: ${draft.filter((d) => d.aobMatch).length}`);
console.log(`ассетов скопировано: ${copied} → ${path.join(OUT, 'public-images')}`);
console.log(`таблица соответствия: ${path.join(OUT, 'mapping.csv')}`);
if (missing.length) {
  console.log(`\n⚠️  ОТСУТСТВУЮТ ассеты (${missing.length}):`);
  missing.slice(0, 20).forEach((m) => console.log('  ' + m));
}
