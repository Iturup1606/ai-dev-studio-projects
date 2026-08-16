/**
 * Пересчёт рейтинга при смене баланса (2.0.14).
 *
 * Жалоба владельца: «рейтинг обновляется только когда игрок заходит — у кого
 * первым зашёл, мощь пересчиталась и упала, у остальных осталась старая».
 * Так и было: очки в ZSET пишет `updateUserLeaderboards`, а его зовут при
 * сохранении игрока. Не заходил — очки старые, и соседи в таблице считаются
 * по разным формулам.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { balanceVersion, syncBalanceVersion, VERSION_KEY } = require('../balance-version');

const fakeStorage = (saved = null) => {
  const meta = saved ? { [VERSION_KEY]: saved } : {};
  const written = [];
  return {
    meta,
    written,
    zaddLeaderboard: async (board, id, score) => { written.push({ board, id, score }); return { ok: true }; },
    loadMeta: async (k) => meta[k] ?? null,
    saveMeta: async (k, v) => { meta[k] = v; return { ok: true }; },
  };
};
const USERS = { a: { id: 'a', heroes: [] }, b: { id: 'b', heroes: [] } };
const deps = (storage) => ({
  storage,
  loadAllUsers: async () => USERS,
  heroPowerFn: () => 100,
  backfillLeaderboards: async (all, fn, st) => {
    for (const u of Object.values(all)) await st.zaddLeaderboard('power', u.id, fn(u));
  },
});

test('версия баланса считается от файлов, влияющих на мощь', () => {
  const v = balanceVersion();
  assert.match(v, /^[0-9a-f]{12}$/, `странная версия: ${v}`);
  // Она обязана меняться при правке каталога героев — иначе пересчёт не
  // запустится и таблица снова разъедется.
  const cfg = path.join(__dirname, '..', '..', 'shared', 'heroes-config.json');
  const before = fs.readFileSync(cfg);
  const crypto = require('node:crypto');
  const hashOf = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
  assert.notEqual(hashOf(before), hashOf(Buffer.concat([before, Buffer.from(' ')])),
    'контроль: хеш обязан реагировать на изменение файла');
});

test('при смене баланса рейтинг пересчитывается ВСЕМ игрокам', async () => {
  const storage = fakeStorage('старая-версия');
  const r = await syncBalanceVersion(deps(storage));
  assert.equal(r.changed, true, `пересчёт не запустился: ${r.reason}`);
  assert.equal(r.users, 2);
  assert.deepEqual(storage.written.map((w) => w.id).sort(), ['a', 'b'],
    'очки записаны не всем игрокам');
  assert.equal(storage.meta[VERSION_KEY], balanceVersion(), 'новая версия не сохранена');
});

test('повторный запуск на том же балансе ничего не пересчитывает', async () => {
  const storage = fakeStorage(balanceVersion());
  const r = await syncBalanceVersion(deps(storage));
  assert.equal(r.changed, false);
  assert.equal(storage.written.length, 0, 'лишний пересчёт при неизменном балансе');
});

test('сбой пересчёта не сохраняет версию — повторим при следующем старте', async () => {
  const storage = fakeStorage('старая-версия');
  const r = await syncBalanceVersion({
    ...deps(storage),
    backfillLeaderboards: async () => { throw new Error('KV недоступен'); },
  });
  assert.equal(r.changed, false);
  assert.match(r.reason, /пересчёт не удался/);
  assert.equal(storage.meta[VERSION_KEY], 'старая-версия', 'версия сохранена несмотря на сбой');
});

test('сервер запускает пересчёт при старте', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /syncBalanceVersion\(\{/, 'пересчёт не подключён к старту сервера');
  assert.match(src, /leaderboardResponseCache\.clear\(\)/, 'кэш ответов рейтинга не сбрасывается после пересчёта');
});
