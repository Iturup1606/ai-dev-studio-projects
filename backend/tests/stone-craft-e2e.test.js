// Крафт камня заточки — контракт на ЖИВОМ сервере (2.0.19).
//
// Жалоба игрока: «скрафтил Багровый жребий, а он не учитывается — количество
// показывает 0, и в ковке камней нет». Причина: камень начислялся через
// applyResourceChange, который пишет в user.resources и только по TRACKED_KEYS.
// Ключа crimson_lot там нет, поэтому цикл молча пропускал его: материалы за
// крафт списывались, а камень не появлялся нигде.
//
// Юнит-тест на materials.js такое не ловит — там addMaterial работает сам по
// себе. Ловится только сквозной проверкой: скрафтить и убедиться, что камень
// доехал до профиля игрока и виден в ответе.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { STONE_RECIPES } = require('../stone-recipes');

const PORT = 5900 + (process.pid % 300);
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = 'stone-craft-test-secret-0123456789abcdef';

function spawnServer(tmpFile) {
  return spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(PORT),
      AOB_LOCAL_DATA_FILE: tmpFile,
      KV_REST_API_URL: '',
      KV_REST_API_TOKEN: '',
      UPSTASH_REDIS_REST_URL: '',
      UPSTASH_REDIS_REST_TOKEN: '',
      VERCEL: '',
      AUTH_ALLOW_GUEST: '1',
      SESSION_SECRET: SECRET,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function waitForServer(child, attempts = 120) {
  for (let i = 0; i < attempts; i += 1) {
    if (child.exitCode != null) throw new Error(`сервер завершился раньше времени (code ${child.exitCode})`);
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch { /* ещё не поднялся */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('сервер не поднялся за 60 секунд');
}

async function waitSavedUser(tmpFile, userId, attempts = 40) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const data = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
      if (data.users?.[userId]) return data;
    } catch { /* файл ещё не записан */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('профиль не сохранился на диск');
}

const auth = (token) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${token}` });

test('крафт камня: материалы списываются, камень доезжает до игрока', { timeout: 180000 }, async (t) => {
  const tmpFile = path.join(os.tmpdir(), `aob-stone-craft-${process.pid}.json`);
  let child = spawnServer(tmpFile);

  t.after(() => {
    try { child.kill('SIGTERM'); } catch { /* уже умер */ }
    try { fs.rmSync(tmpFile, { force: true }); } catch { /* нет файла */ }
  });

  await waitForServer(child);
  const initRes = await fetch(`${BASE}/api/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'guest_stonecraft1', createGuest: true }),
  });
  assert.equal(initRes.status, 200, `init: ${initRes.status}`);
  const init = await initRes.json();
  const userId = init.user.id;
  const token = init.sessionToken;

  const recipe = STONE_RECIPES[0];

  // Без материалов роут обязан отказать — иначе проверка ниже ничего не значит.
  const denied = await fetch(`${BASE}/api/craft/stone`, {
    method: 'POST', headers: auth(token), body: JSON.stringify({ userId, stoneId: recipe.id }),
  });
  assert.equal(denied.status, 400, 'крафт без материалов должен отказывать');

  // Выдаём ровно столько материалов, сколько стоит рецепт: сервер держит
  // профиль в памяти, поэтому останавливаем его, правим файл и поднимаем снова.
  await waitSavedUser(tmpFile, userId);
  child.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 600));
  const data = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
  const stored = data.users[userId];
  stored.materials = stored.materials || {};
  for (const [mat, need] of Object.entries(recipe.cost)) stored.materials[mat] = need;
  stored.materials[recipe.output] = 0;
  fs.writeFileSync(tmpFile, JSON.stringify(data));

  child = spawnServer(tmpFile);
  await waitForServer(child);

  const res = await fetch(`${BASE}/api/craft/stone`, {
    method: 'POST', headers: auth(token), body: JSON.stringify({ userId, stoneId: recipe.id }),
  });
  const body = await res.json();
  assert.equal(res.status, 200, `крафт камня: ${res.status} ${JSON.stringify(body)}`);

  // Главное: камень в ответе сервера, а не только в списании.
  assert.equal(
    body.user?.materials?.[recipe.output], recipe.count,
    `${recipe.output}: в профиле ${body.user?.materials?.[recipe.output]} камней вместо ${recipe.count}`,
  );
  for (const mat of Object.keys(recipe.cost)) {
    assert.equal(body.user.materials[mat], 0, `${mat}: материалы за крафт не списались`);
  }

  // И он же переживает перезагрузку профиля — то есть попал в сохранение.
  const after = await fetch(`${BASE}/api/user/${userId}`, { headers: auth(token) });
  const user = (await after.json()).user;
  assert.equal(user.materials[recipe.output], recipe.count, 'камень пропал при чтении профиля');
});
