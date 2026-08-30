#!/usr/bin/env node
// Инспектор профиля игрока в KV — для разбора жалоб «предмет/навыки пропали».
// Показывает: снаряжение (инвентарь, роллы, рюкзак), навыки героев (ростер +
// снимок), ключевые ресурсы и версии профиля — всё, что нужно, чтобы отличить
// «предмет не сохранился» от «предмет есть, но не отображается» и от «профиль
// откатили поверх».
//
// Запуск:  node scripts/inspect-player.js <userId>
// Нужны KV_REST_API_URL / KV_REST_API_TOKEN в backend/.env
// (Vercel → Settings → Environment Variables → KV/Upstash).
const path = require('node:path');
process.chdir(path.join(__dirname, '..', 'backend'));
require(path.join(__dirname, '..', 'backend', 'load-env')).loadLocalEnv();

const userId = process.argv[2];
if (!userId) {
  console.error('Укажи userId: node scripts/inspect-player.js guest_10000xxx');
  process.exit(1);
}
if (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN) {
  console.error('Нет KV_REST_API_URL/KV_REST_API_TOKEN в backend/.env');
  process.exit(1);
}

const { Redis } = require(path.join(__dirname, '..', 'backend', 'node_modules', '@upstash/redis'));
const { RECIPE_BY_ID } = require(path.join(__dirname, '..', 'backend', 'equipment-data'));
const redis = new Redis({ url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN });

const skillSummary = (h) => (h.skills || []).map((s) => `slot${s.slot}=${s.level || 0}`).join(' ') || '—';

(async () => {
  const [raw, ver] = await Promise.all([
    redis.get(`aob:user:${userId}`),
    redis.get(`aob:user:${userId}:ver`),
  ]);
  if (!raw) { console.error(`Профиль ${userId} не найден`); process.exit(1); }
  const user = typeof raw === 'string' ? JSON.parse(raw) : raw;

  console.log(`Игрок: ${userId} (${user.firstName || '?'})`);
  console.log(`Версия KV: ${ver}, _storageVersion в профиле: ${user._storageVersion ?? '—'}, _savedAt: ${user._savedAt ? new Date(user._savedAt).toISOString() : '—'}`);
  const r = user.resources || {};
  console.log(`Ресурсы: gold ${Math.floor(r.gold || 0)}, wood ${Math.floor(r.wood || 0)}, stone ${Math.floor(r.stone || 0)}, iron ${Math.floor(r.iron || 0)}, 💎 ${Math.floor(r.crystals || 0)}, рубины ${Math.floor(user.bloodRubies || 0)}`);

  // ── Снаряжение ──
  const inv = Array.isArray(user.equipmentInventory) ? user.equipmentInventory : [];
  const rolls = user.equipmentRolls || {};
  console.log(`\n— Снаряжение: ${inv.length} экземпляров, роллов ${Object.keys(rolls).length}, backpackSlots ${user.backpackSlots || 40}`);
  for (const uid of inv) {
    const roll = rolls[uid];
    const recipe = RECIPE_BY_ID[roll?.recipeId || uid];
    const inBackpack = (user.backpackItems || {})[`equip:${uid}`] ? '🎒' : '❌нет-в-рюкзаке';
    console.log(`  ${uid} → ${recipe ? `${recipe.name} (${recipe.rarity}, ${recipe.slot})` : `РЕЦЕПТ НЕ НАЙДЕН (${roll?.recipeId || uid})`} ${inBackpack}`);
  }
  // Рассинхроны, из-за которых предмет «есть, но не виден»:
  const orphaned = inv.filter((uid) => !rolls[uid]);
  const rollsOnly = Object.keys(rolls).filter((k) => !inv.includes(k));
  if (orphaned.length) console.log(`  ⚠️  в инвентаре без ролла: ${orphaned.join(', ')}`);
  if (rollsOnly.length) console.log(`  ⚠️  роллы без предмета: ${rollsOnly.join(', ')}`);
  const equipKeys = Object.keys(user.backpackItems || {}).filter((k) => k.startsWith('equip:'));
  const notInInv = equipKeys.filter((k) => !inv.includes(k.slice(6)));
  if (notInInv.length) console.log(`  ⚠️  в рюкзаке, но нет в инвентаре: ${notInInv.join(', ')}`);

  // ── Навыки героев ──
  const heroes = Array.isArray(user.heroes) ? user.heroes : [];
  const snapshot = Array.isArray(user._heroesSnapshot) ? user._heroesSnapshot : [];
  console.log(`\n— Герои: ростер ${heroes.length}, пик ${user._heroesPeakCount || 0}, снимок ${snapshot.length}`);
  for (const h of heroes) {
    console.log(`  ${h.templateId} ★${h.stars} lvl${h.level} навыки: ${skillSummary(h)}`);
  }
  const zeroed = heroes.filter((h) => (h.skills || []).every((s) => !(s.level > 0)));
  if (zeroed.length && heroes.length) console.log(`  ⚠️  без единого прокачанного навыка: ${zeroed.map((h) => h.templateId).join(', ')}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
