// Сжатие хвоста подземелья (V1): константа-дефолт 0.040 и РАБОЧИЙ оверрайд
// dungeon.tailSlope из админки (remote-config). До добавления ключа в SCHEMA
// оверрайд был мёртв (coerce возвращал null для не-схемного ключа).
const test = require('node:test');
const assert = require('node:assert/strict');

const remoteConfig = require('../remote-config');
const { dungeonEffectiveDifficulty } = require('../pve-monsters');

const EXPECTED_DEFAULT_SLOPE = 0.040; // DUNGEON_TAIL_SLOPE в pve-monsters.js (не экспортируется)

// Фейковое KV-хранилище для remote-config: читает заданный конфиг-объект.
function fakeStorage(config) {
  return {
    useKv: true,
    getRedis: () => ({
      get: async (key) => (key === remoteConfig.CONFIG_KEY ? config : null),
      set: async () => {},
    }),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test.afterEach(() => {
  remoteConfig.init(null);
  remoteConfig.invalidate();
});

test('дефолт хвоста — 0.040 (константа), низ кривой не тронут', () => {
  remoteConfig.init(null);
  remoteConfig.invalidate();
  const dd500 = dungeonEffectiveDifficulty(500);
  const dd1000 = dungeonEffectiveDifficulty(1000);
  // Хвост: dd(1000) = dd(500) + 500×0.040
  assert.ok(Math.abs(dd1000 - (dd500 + 500 * EXPECTED_DEFAULT_SLOPE)) < 1e-9, `dd(1000)=${dd1000}, хвост не по 0.040`);
});

test('оверрайд из админки реально применяется к кривой', async () => {
  remoteConfig.init(fakeStorage({ 'dungeon.tailSlope': 0.02 }));
  remoteConfig.invalidate();
  remoteConfig.cfg('dungeon.tailSlope', null); // прогрев: триггерит refresh кэша
  await sleep(20); // refresh() уходит в фоновый Promise — ждём наполнения кэша
  const dd500 = dungeonEffectiveDifficulty(500);
  const dd1000 = dungeonEffectiveDifficulty(1000);
  assert.ok(Math.abs(dd1000 - (dd500 + 500 * 0.02)) < 1e-9, `dd(1000)=${dd1000}, оверрайд 0.02 не применился`);
});

test('оверрайд вне границ схемы (>0.045) отбрасывается к дефолту', async () => {
  remoteConfig.init(fakeStorage({ 'dungeon.tailSlope': 0.0455 }));
  remoteConfig.invalidate();
  remoteConfig.cfg('dungeon.tailSlope', null); // прогрев кэша
  await sleep(20);
  const dd500 = dungeonEffectiveDifficulty(500);
  const dd1000 = dungeonEffectiveDifficulty(1000);
  assert.ok(Math.abs(dd1000 - (dd500 + 500 * EXPECTED_DEFAULT_SLOPE)) < 1e-9, `dd(1000)=${dd1000}, валиден дефолт 0.040`);
});
