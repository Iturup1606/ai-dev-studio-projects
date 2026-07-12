#!/usr/bin/env node
/**
 * Smoke-тест API после деплоя (этап 1).
 * Использование:
 *   npm run smoke:api
 *   API_URL=https://your-app.vercel.app npm run smoke:api
 */
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { CRITICAL_API_ROUTES } = require('../backend/api-routes-manifest.js');

const BASE = (process.env.API_URL || 'http://localhost:3001').replace(/\/$/, '');
const smokeUserId = `guest_smoke_${Date.now()}`;
const smokeDeviceId = `smoke-device-${Date.now()}`;
let sessionToken = null;
let guestSecret = null;

async function ensureSession() {
  if (sessionToken) return sessionToken;
  const body = { userId: smokeUserId, profile: { first_name: 'Smoke' }, deviceId: smokeDeviceId };
  if (guestSecret) body.guestSecret = guestSecret;
  const res = await fetch(`${BASE}/api/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok || !data.sessionToken) {
    throw new Error(`init failed: ${res.status} ${JSON.stringify(data).slice(0, 120)}`);
  }
  sessionToken = data.sessionToken;
  if (data.guestSecret) guestSecret = data.guestSecret;
  return sessionToken;
}

async function request(route) {
  if (route.path === '/api/init') {
    await ensureSession();
    return { status: 200, json: { ok: true }, text: '' };
  }
  const path = route.path.replace(/__SMOKE_USER__/g, smokeUserId);
  const url = `${BASE}${path}`;
  const headers = { 'Content-Type': 'application/json' };
  if (route.path !== '/api/init') {
    const token = await ensureSession();
    headers.Authorization = `Bearer ${token}`;
  }
  const opts = { method: route.method, headers };
  if (route.body) {
    opts.body = JSON.stringify(
      JSON.parse(JSON.stringify(route.body).replace(/__SMOKE_USER__/g, smokeUserId)),
    );
  }
  const res = await fetch(url, opts);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, json, text: text.slice(0, 200) };
}

async function main() {
  console.log(`\n🔍 Smoke API: ${BASE}\n`);

  const health = await fetch(`${BASE}/api/health`).then((r) => r.json());
  console.log('Health:', health.ok ? '✅' : '❌', JSON.stringify(health.storage || {}, null, 0));
  if (!health.ok && process.env.REQUIRE_HEALTH_OK === '1') {
    console.error('Health check failed — на Vercel подключите KV (см. DEPLOY.md)');
    process.exit(1);
  }

  let failed = 0;
  for (const route of CRITICAL_API_ROUTES) {
    if (route.path === '/api/health' || route.path === '/api/health/routes') continue;
    try {
      const { status } = await request(route);
      const expect = route.expectStatus || [200];
      // expectStatus is the source of truth: a route may legitimately return 404
      // when feature-flagged off (e.g. wheel). Routes without an explicit 404 in
      // expectStatus still fail on 404 because the default [200] excludes it.
      const pass = expect.includes(status);
      console.log(`${pass ? '✅' : '❌'} ${route.method} ${route.path} → ${status}`);
      if (!pass) failed += 1;
    } catch (e) {
      console.log(`❌ ${route.method} ${route.path} → ERROR: ${e.message}`);
      failed += 1;
    }
  }

  console.log(failed === 0 ? '\n✅ Все маршруты прошли smoke-тест\n' : `\n❌ Ошибок: ${failed}\n`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
