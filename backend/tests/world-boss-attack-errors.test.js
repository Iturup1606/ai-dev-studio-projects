// Маппинг ошибок атомарного Lua-пути мирового босса (прод, 28.08).
// Upstash дописывает к error_reply эхо команды с ПОЛНЫМ текстом скрипта,
// где встречаются строки WB_NO_STATE и т.д. Матч кода по всему сообщению
// классифицировал честный WB_NO_ATTACKS как 'state' → игроки уходили в
// CAS-фолбэк, теряющий урон под параллелью. Код читаем только из начала.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWorldBossStore } = require('../storage');

const KEY = 'aob:world_boss:test';
const VER = 'aob:world_boss:test:ver';

function redisThrowing(message) {
  return {
    async get() { return null; },
    async set() { return 'OK'; },
    async eval() { throw new Error(message); },
  };
}

const SCRIPT_ECHO = 'local dataKey = KEYS[1]\\nif not raw then return redis.error_reply(\'WB_NO_STATE\') end\\nif spent >= limit then return redis.error_reply(\'WB_NO_ATTACKS\') end';

test('WB_NO_ATTACKS с эхом команды → no_attacks, а не state', async () => {
  const store = createWorldBossStore(redisThrowing(`WB_NO_ATTACKS, command was: ["eval","${SCRIPT_ECHO}"]`));
  const r = await store.applyAttack({ userId: 'u', damage: 100, date: '2026-08-28', windowIndex: 0, attacksPerWindow: 3 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no_attacks', `эхо команды не должно маскировать код, получили ${r.reason}`);
});

test('WB_DATE_MISMATCH с эхом команды → state (честный код тоже читается)', async () => {
  const store = createWorldBossStore(redisThrowing(`WB_DATE_MISMATCH, command was: ["eval","${SCRIPT_ECHO}"]`));
  const r = await store.applyAttack({ userId: 'u', damage: 100, date: '2026-08-28', windowIndex: 0, attacksPerWindow: 3 });
  assert.equal(r.reason, 'state');
});

test('простой WB_NO_STATE без эха → state', async () => {
  const store = createWorldBossStore(redisThrowing('WB_NO_STATE'));
  const r = await store.applyAttack({ userId: 'u', damage: 100, date: '2026-08-28', windowIndex: 0, attacksPerWindow: 3 });
  assert.equal(r.reason, 'state');
});

test('незнакомая ошибка → unsupported и защёлка luaUnsupported', async () => {
  const store = createWorldBossStore(redisThrowing('ERR unknown command EVAL'));
  const first = await store.applyAttack({ userId: 'u', damage: 100, date: '2026-08-28', windowIndex: 0, attacksPerWindow: 3 });
  assert.equal(first.reason, 'unsupported');
  const second = await store.applyAttack({ userId: 'u', damage: 100, date: '2026-08-28', windowIndex: 0, attacksPerWindow: 3 });
  assert.equal(second.reason, 'unsupported', 'повтор уже не зовёт скрипт');
});
