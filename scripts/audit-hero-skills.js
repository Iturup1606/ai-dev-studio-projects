#!/usr/bin/env node
// Инспекция навыков героев игрока в KV (аудит жалобы «прокачанные навыки
// исчезли», BUG-3). Показывает, откуда можно восстановить прокачку:
//   • текущий ростер (user.heroes) — что игрок видит сейчас;
//   • _heroesSnapshot — снимок recovery: если в нём копии С навыками, а в
//     ростере нули — возможно автолечение/разовый heal;
//   • _heroesPeakCount vs размер ростера — сработает ли recovery вообще.
//
// Запуск:  node scripts/audit-hero-skills.js <userId>
// Нужны KV_REST_API_URL / KV_REST_API_TOKEN в backend/.env (локально их нет —
// взять в Vercel → Settings → Environment Variables → KV (Upstash)).
const path = require('node:path');
process.chdir(path.join(__dirname, '..', 'backend'));
require(path.join(__dirname, '..', 'backend', 'load-env')).loadLocalEnv();

const userId = process.argv[2];
if (!userId) {
  console.error('Укажи userId: node scripts/audit-hero-skills.js guest_10000xxx');
  process.exit(1);
}
if (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN) {
  console.error('Нет KV_REST_API_URL/KV_REST_API_TOKEN в backend/.env');
  process.exit(1);
}

const { Redis } = require(path.join(__dirname, '..', 'backend', 'node_modules', '@upstash/redis'));
const redis = new Redis({ url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN });

const skillSummary = (h) => (h.skills || []).map((s) => `slot${s.slot}=${s.level || 0}`).join(' ') || '—';
const skillScore = (h) => (h.skills || []).reduce((sum, s) => sum + (Number(s?.level) || 0), 0);

(async () => {
  const raw = await redis.get(`aob:user:${userId}`);
  if (!raw) { console.error(`Профиль ${userId} не найден`); process.exit(1); }
  const user = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const heroes = Array.isArray(user.heroes) ? user.heroes : [];
  const snapshot = Array.isArray(user._heroesSnapshot) ? user._heroesSnapshot : [];

  console.log(`Игрок: ${userId} (${user.firstName || '?'})`);
  console.log(`Ростер: ${heroes.length}, пик: ${user._heroesPeakCount || 0}, снимок: ${snapshot.length}, снимок от: ${user._heroesSnapshotAt ? new Date(user._heroesSnapshotAt).toISOString() : '—'}`);
  const peak = user._heroesPeakCount || snapshot.length;
  console.log(`Recovery сработает при загрузке: ${peak >= 4 && heroes.length < peak * 0.75 ? 'ДА' : 'НЕТ'}`);

  console.log('\n— Ростер (что видит игрок):');
  for (const h of heroes) {
    console.log(`  ${h.uid} ${h.templateId} ★${h.stars} lvl${h.level} навыки: ${skillSummary(h)}`);
  }
  console.log('\n— Снимок (_heroesSnapshot):');
  for (const h of snapshot) {
    console.log(`  ${h.uid} ${h.templateId} ★${h.stars} lvl${h.level} навыки: ${skillSummary(h)}`);
  }

  // Автодиагноз: есть ли в снимке копии с БОЛЬШЕЙ прокачкой, чем в ростере.
  const byKey = new Map(heroes.map((h) => [h.uid || `${h.templateId}:${h.name}`, h]));
  const healable = snapshot.filter((h) => {
    const cur = byKey.get(h.uid || `${h.templateId}:${h.name}`);
    return !cur || skillScore(h) > skillScore(cur);
  });
  console.log('\n— Диагноз:');
  if (!healable.length) {
    console.log('  В снимке прокачки БОЛЬШЕ, чем в ростере, НЕТ — восстановить из снимка нечего.');
    console.log('  Нули сохранились и в ростере, и в снимке → только компенсация/ручное восстановление.');
  } else {
    console.log('  В снимке есть копии с прокачкой выше ростерной — восстановление возможно:');
    for (const h of healable) {
      console.log(`    ${h.uid} ${h.templateId}: снимок ${skillSummary(h)} vs ростер ${skillSummary(byKey.get(h.uid || `${h.templateId}:${h.name}`) || { skills: [] })}`);
    }
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
