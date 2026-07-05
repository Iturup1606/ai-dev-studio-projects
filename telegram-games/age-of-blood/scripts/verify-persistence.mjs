#!/usr/bin/env node
/**
 * Проверка персистентности прогресса (этап 1).
 * 1. Создаёт тестового игрока
 * 2. Начисляет золото (debug, только локально) или через lord xp
 * 3. Повторный /api/init — данные должны совпасть
 *
 *   npm run test:persistence
 *   API_URL=https://your-app.vercel.app npm run test:persistence
 */
const BASE = (process.env.API_URL || 'http://localhost:3001').replace(/\/$/, '');
const userId = `persist_${Date.now()}`;

async function api(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

async function main() {
  console.log(`\n💾 Persistence test: ${BASE}`);
  console.log(`   userId: ${userId}\n`);

  const health = await api('/api/health');
  console.log('Storage:', health.storage?.mode, health.storage?.ping?.ok ? '✅' : '⚠️');

  const init1 = await api('/api/init', { userId, profile: { first_name: 'Persist' } });
  const goldBefore = init1.user.resources.gold;
  const heroesBefore = init1.user.heroes.length;
  console.log(`Init: gold=${goldBefore}, heroes=${heroesBefore}, lord Lv${init1.user.lord?.level}`);

  // Начисление XP лорда (работает везде, без debug)
  const xpRes = await api('/api/lord/add-xp', { userId, amount: 50 });
  const lordXp = xpRes.lord.xp;
  console.log(`Lord XP after battle sim: ${lordXp}`);

  // Повторный init — как после перезагрузки страницы
  const init2 = await api('/api/init', { userId, profile: { first_name: 'Persist' } });
  const goldAfter = init2.user.resources.gold;
  const lordAfter = init2.user.lord;

  let ok = true;
  if (goldAfter !== goldBefore) {
    console.error(`❌ Gold changed unexpectedly: ${goldBefore} → ${goldAfter}`);
    ok = false;
  }
  if (lordAfter.xp !== lordXp) {
    console.error(`❌ Lord XP not persisted: expected ${lordXp}, got ${lordAfter.xp}`);
    ok = false;
  }
  if (init2.user.heroes.length < heroesBefore) {
    console.error(`❌ Heroes lost: ${heroesBefore} → ${init2.user.heroes.length}`);
    ok = false;
  }

  if (ok) {
    console.log('\n✅ Прогресс сохранился после повторного init (reload simulation)\n');
    console.log('   gold:', goldAfter, '| lord:', `Lv${lordAfter.level} XP${lordAfter.xp}`, '| heroes:', init2.user.heroes.length);
  } else {
    console.error('\n❌ Persistence test FAILED\n');
    if (health.storage?.mode === 'memory-only') {
      console.error('   → На Vercel подключите KV: DEPLOY.md');
    }
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('❌', e.message);
  process.exit(1);
});
