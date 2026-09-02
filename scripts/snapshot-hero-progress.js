#!/usr/bin/env node
// Снимок прогресса героев всех игроков ПЕРЕД заменой ростера (§7 AGENTS.md,
// план: docs/hero-replacement-progress-plan.md).
//
// Ремап templateId необратим: старое значение перезаписывается в KV. Поэтому
// до выката нового ростера снимаем:
//   • АГРЕГАТ по templateId (сколько владельцев, распределение уровней/звёзд/
//     уровней навыков: min/p10/median/p90/max) — в KV-ключ aob:backup:hero-roster:<date>;
//   • опционально ПОЛНЫЙ экспорт ростеров (--full) — локальный JSON в
//     backups/hero-roster-<date>.json (per-player откат).
//
// Запуск:  node scripts/snapshot-hero-progress.js [--full]
// Нужны KV_REST_API_URL / KV_REST_API_TOKEN в backend/.env.
const path = require('node:path');
const fs = require('node:fs');
process.chdir(path.join(__dirname, '..', 'backend'));
require(path.join(__dirname, '..', 'backend', 'load-env')).loadLocalEnv();

const FULL = process.argv.includes('--full');
if (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN) {
  console.error('Нет KV_REST_API_URL/KV_REST_API_TOKEN в backend/.env');
  process.exit(1);
}
const { Redis } = require(path.join(__dirname, '..', 'backend', 'node_modules', '@upstash/redis'));
const redis = new Redis({ url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN });

const quantiles = (values) => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, min: s[0], p10: q(0.1), median: q(0.5), p90: q(0.9), max: s[s.length - 1] };
};

(async () => {
  const indexKey = 'aob:user:index';
  const ids = await redis.smembers(indexKey);
  console.log(`игроков в индексе: ${ids.length}`);

  const byTemplate = new Map(); // templateId → { owners, levels[], stars[], skillLevels[] }
  const fullRoster = [];
  const CHUNK = 50;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const users = await Promise.all(chunk.map((id) => redis.get(`aob:user:${id}`)));
    for (let j = 0; j < chunk.length; j += 1) {
      const raw = users[j];
      if (!raw) continue;
      const user = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const heroes = Array.isArray(user.heroes) ? user.heroes : [];
      if (FULL) {
        fullRoster.push({
          userId: chunk[j],
          heroes: heroes.map((h) => ({
            uid: h.uid, templateId: h.templateId, level: h.level, stars: h.stars,
            skills: (h.skills || []).map((s) => ({ slot: s.slot, level: s.level || 0 })),
            statLevels: h.statLevels || null, skillCrystalsSpent: h.skillCrystalsSpent || 0,
          })),
        });
      }
      for (const h of heroes) {
        if (!h?.templateId) continue;
        let agg = byTemplate.get(h.templateId);
        if (!agg) { agg = { owners: 0, levels: [], stars: [], skillLevels: [] }; byTemplate.set(h.templateId, agg); }
        agg.owners += 1;
        agg.levels.push(Number(h.level) || 1);
        agg.stars.push(Number(h.stars) || 1);
        for (const s of h.skills || []) agg.skillLevels.push(Number(s?.level) || 0);
      }
    }
    process.stdout.write(`\rобработано ${Math.min(i + CHUNK, ids.length)}/${ids.length}`);
  }
  console.log();

  const date = new Date().toISOString().slice(0, 10);
  const aggregate = {
    createdAt: Date.now(),
    date,
    players: ids.length,
    templates: Object.fromEntries([...byTemplate.entries()].map(([id, agg]) => [id, {
      owners: agg.owners,
      level: quantiles(agg.levels),
      stars: quantiles(agg.stars),
      skillLevel: quantiles(agg.skillLevels),
    }])),
  };
  const backupKey = `aob:backup:hero-roster:${date}`;
  await redis.set(backupKey, JSON.stringify(aggregate));
  console.log(`агрегат записан в KV: ${backupKey} (шаблонов: ${byTemplate.size})`);

  const outDir = path.join(__dirname, '..', 'backups');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `hero-roster-aggregate-${date}.json`), JSON.stringify(aggregate, null, 2));
  console.log(`копия агрегата: backups/hero-roster-aggregate-${date}.json`);
  if (FULL) {
    fs.writeFileSync(path.join(outDir, `hero-roster-${date}.json`), JSON.stringify({ createdAt: Date.now(), players: fullRoster }, null, 2));
    console.log(`полный экспорт: backups/hero-roster-${date}.json (${fullRoster.length} игроков)`);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
