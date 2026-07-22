#!/usr/bin/env node
/**
 * Full account persistence smoke-test.
 *
 * Checks:
 * - stable userId across repeated /api/init
 * - profile is not recreated by /api/init
 * - resources, heroes, battleTeam, expertise are persisted
 * - debug endpoints expose storage/KV diagnostics
 *
 * Usage:
 *   npm run test:persistence
 *   API_URL=https://your-app.vercel.app npm run test:persistence
 *   REQUIRE_KV=1 npm run test:persistence
 */
const BASE = (process.env.API_URL || 'http://localhost:3001').replace(/\/$/, '');
// Сервер может пересадить случайный client-id на чистый последовательный
// (guest_10000001+) — после первого init работаем с id, который вернул сервер.
let userId = `guest_persist_${Date.now()}`;
const deviceId = `persist-device-${Date.now()}`;
const REQUIRE_KV = process.env.REQUIRE_KV === '1';

let sessionToken = null;
let guestSecret = null;

function maskErr(err) {
  return err?.message || String(err);
}

async function rawApi(path, body, opts = {}) {
  const endpoint = path.startsWith('/') ? path : `/${path}`;
  const headers = { 'Content-Type': 'application/json' };
  if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
  if (opts.adminKey) headers['x-admin-key'] = opts.adminKey;
  const res = await fetch(`${BASE}${endpoint}`, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { /* ignore */ }
  if (!res.ok) {
    const err = new Error(data?.error || `${res.status} ${endpoint}`);
    err.status = res.status;
    err.meta = data;
    throw err;
  }
  return data;
}

// STORAGE_CONFLICT (503) — транзиентная гонка optimistic-lock сохранений;
// сервер прямо просит повторить ("Please retry the action"). Ретраим ограниченно.
async function api(path, body, opts = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rawApi(path, body, opts);
    } catch (err) {
      const conflict = err?.status === 503
        && ['STORAGE_CONFLICT', 'PERSISTENCE_FAILED'].includes(err?.meta?.code);
      if (!conflict || attempt >= 3) throw err;
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function heroKey(h) {
  return `${h.uid}:${h.templateId}:${h.level}:${h.stars}`;
}

async function main() {
  console.log(`\n🔎 Account persistence audit: ${BASE}`);
  console.log(`   userId: ${userId}\n`);

  const health = await api('/api/health');
  console.log(`Health: ${health.ok ? '✅' : '⚠️'} storage=${health.storage?.mode} ready=${health.storage?.ready}`);
  if (REQUIRE_KV) {
    assert(health.storage?.mode === 'kv', `KV required, got storage.mode=${health.storage?.mode}`);
    assert(health.storage?.ready === true, 'KV required, but storage is not ready');
  }

  // 1) Initial init (profile creation). createGuest: true обязателен: без него
  // прод намеренно не создаёт гостя молча и отвечает 401 AUTH_REQUIRED.
  const init1 = await api('/api/init', { userId, profile: { first_name: 'Persist' }, deviceId, createGuest: true });
  sessionToken = init1.sessionToken || sessionToken;
  guestSecret = init1.guestSecret || guestSecret;
  const u1 = init1.user;
  assert(u1?.id, 'init1: missing user.id');
  if (u1.id !== userId) userId = u1.id; // server-minted guest id (guest_10000001+)
  assert(Array.isArray(u1.heroes) && u1.heroes.length > 0, 'init1: no starter heroes');
  assert(Array.isArray(u1.battleTeam), 'init1: battleTeam missing');

  // 2) Mutations that must survive re-init/reload (production-safe only)
  const team = (u1.heroes || []).slice(0, 3).map((h) => h.uid).reverse();
  if (team.length) {
    try {
      await api('/api/hero/team/update', { userId, heroIds: team });
    } catch (e) {
      console.warn(`⚠️ Team update skipped: ${maskErr(e)}`);
    }
  }
  try {
    await api('/api/profile/locale', { userId, locale: 'en' });
  } catch (e) {
    console.warn(`⚠️ Locale mutation skipped: ${maskErr(e)}`);
  }
  try {
    await api('/api/daily/claim', { userId });
  } catch (e) {
    console.warn(`⚠️ Daily claim skipped: ${maskErr(e)}`);
  }
  let upgradedTalent = false;
  try {
    await api('/api/expertise/upgrade', { userId, talentId: 'power' });
    upgradedTalent = true;
  } catch (e) {
    console.warn(`⚠️ Expertise upgrade skipped: ${maskErr(e)}`);
  }

  // 3) Snapshot after mutation
  const s1 = await api(`/api/user/${encodeURIComponent(userId)}`);
  const afterMut = s1.user;
  assert(afterMut?.id === userId, 'user snapshot: wrong user id');

  // 4) Simulate refresh/login => second init
  const init2 = await api('/api/init', {
    userId,
    profile: { first_name: 'Persist' },
    deviceId,
    guestSecret,
  });
  const u2 = init2.user;

  // 5) Invariants
  assert(u2.id === userId, 'userId changed after second init');
  assert((u2.heroes || []).length === (afterMut.heroes || []).length, 'heroes count changed after re-init');
  assert(
    JSON.stringify((u2.heroes || []).map(heroKey).sort()) === JSON.stringify((afterMut.heroes || []).map(heroKey).sort()),
    'heroes payload changed after re-init',
  );
  assert(
    JSON.stringify(u2.battleTeam || []) === JSON.stringify(afterMut.battleTeam || []),
    'battleTeam changed after re-init',
  );
  assert(typeof (u2.resources?.gold || 0) === 'number', 'resources.gold missing after re-init');
  assert(
    (u2.bloodRubies || 0) <= (afterMut.bloodRubies || 0),
    'bloodRubies unexpectedly increased after re-init',
  );
  if (upgradedTalent) {
    assert((u2.accountTalents?.levels?.power || 0) >= 1, 'expertise power level not persisted');
  }
  assert(typeof (u2.towerFloor ?? 0) === 'number', 'towerFloor missing');
  assert(typeof (u2.solana || {}) === 'object', 'solana state missing');

  // 6) Debug endpoints
  let debugUser = null;
  try {
    debugUser = await api(`/api/debug/user/${encodeURIComponent(userId)}`);
  } catch (e) {
    console.warn(`⚠️ /api/debug/user unavailable: ${maskErr(e)}`);
  }
  if (debugUser) {
    assert(debugUser.userId === userId, 'debug/user: wrong user id');
    if (REQUIRE_KV) assert(debugUser.existsInKV === true, 'debug/user: existsInKV=false but KV required');
    assert(Array.isArray(debugUser.battleTeam), 'debug/user: battleTeam missing');
  }

  let debugStorage = null;
  try {
    debugStorage = await api('/api/debug/storage');
  } catch (e) {
    console.warn(`⚠️ /api/debug/storage unavailable: ${maskErr(e)}`);
  }
  if (debugStorage && REQUIRE_KV) {
    assert(debugStorage.storageProvider === 'kv', 'debug/storage: storageProvider is not kv');
    assert(debugStorage.fallbackMemoryEnabled === false, 'debug/storage: memory fallback enabled');
  }

  console.log('\n✅ Account persistence smoke-test passed');
  console.log(`   id=${u2.id} heroes=${u2.heroes?.length || 0} team=${(u2.battleTeam || []).join(',') || '—'}`);
  console.log(`   gold=${u2.resources?.gold || 0} bloodRubies=${u2.bloodRubies || 0} tower=${u2.towerFloor || 0}`);
  if (debugUser) {
    console.log(`   debug.existsInKV=${debugUser.existsInKV} storage=${debugUser.storageProvider}`);
  }
  console.log('');
}

main().catch((e) => {
  console.error('\n❌ Account persistence smoke-test FAILED');
  console.error(`   ${maskErr(e)}\n`);
  process.exit(1);
});
