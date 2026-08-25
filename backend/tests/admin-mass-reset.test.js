/**
 * Массовый сброс профилей: запись должна ДОХОДИТЬ до хранилища (2.0.24).
 *
 * Жалоба владельца: «нажал сбросить сезон — опять не сбрасываются». Сам вайп
 * (game-season.js) отрабатывал верно, ломалось сохранение:
 *
 *  • профили писались CAS-ом по `_storageVersion` из снимка админки;
 *  • снимок брался из кэша loadAllUsers (TTL 25 с) — версии успевали устареть;
 *  • пачка шла через Promise.all: ПЕРВЫЙ конфликт ронял всю операцию;
 *  • ответ всё равно был бодрым `ok`.
 *
 * Владелец жмёт вайп из своей же игровой сессии: его профиль — самый свежий
 * в базе, конфликт версии у него гарантирован. Он всегда и оставался целым.
 *
 * Тесты стерегут три вещи: снимок берётся СВЕЖИЙ, конфликт приводит к повтору
 * поверх перечитанного профиля, а неудачи попадают в ответ, а не в тишину.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { massResetProfiles, MASS_RESET_ATTEMPTS } = require('../admin-mass-reset');

class Conflict extends Error {
  constructor(id) { super(`version conflict ${id}`); this.name = 'StorageConflictError'; }
}

/** Профиль «как в игре»: уровень героя и версия записи. */
const mkUser = (id, level, version) => ({
  id, heroes: [{ uid: 'h1', level, rarity: 'legendary' }], _storageVersion: version,
});

/** Сброс, который мы проверяем: приводит к фиксированному состоянию. */
const applyReset = (u) => { u.heroes.forEach((h) => { h.level = 1; }); u.wiped = true; };

function makeStorage({ map, conflictsFor = {}, freshVersion = 99 }) {
  const calls = { loadAllUsers: [], saved: [], loadUser: [] };
  return {
    calls,
    useKv: true,
    async loadAllUsers(opts) { calls.loadAllUsers.push(opts); return JSON.parse(JSON.stringify(map)); },
    getAllUsersMeta: () => ({ complete: true }),
    async loadUser(id) {
      calls.loadUser.push(id);
      // Свежий профиль из KV: прогресс новее снимка, версия актуальная.
      return { ...JSON.parse(JSON.stringify(map[id])), _storageVersion: freshVersion, playedMore: true };
    },
    async saveUser(id, data) {
      const left = conflictsFor[id] || 0;
      if (left > 0) { conflictsFor[id] = left - 1; throw new Conflict(id); }
      calls.saved.push({ id, level: data.heroes[0].level, wiped: !!data.wiped, version: data._storageVersion });
      return { ok: true };
    },
    invalidateAllUsersCache() { calls.invalidated = true; },
  };
}

describe('массовый сброс: запись доходит до хранилища', () => {
  it('снимок берётся мимо кэша — иначе версии заведомо протухшие', async () => {
    const map = { a: mkUser('a', 40, 5) };
    const storage = makeStorage({ map });
    await massResetProfiles(storage, {}, applyReset, 'test');
    assert.deepEqual(storage.calls.loadAllUsers[0], { fresh: true });
  });

  it('конфликт версии → перечитать профиль и наложить сброс заново', async () => {
    // Ровно случай владельца: играет и жмёт вайп, его версия ушла вперёд.
    const map = { owner: mkUser('owner', 55, 5) };
    const storage = makeStorage({ map, conflictsFor: { owner: 1 }, freshVersion: 77 });
    const users = {};
    const r = await massResetProfiles(storage, users, applyReset, 'test');

    assert.deepEqual(r.done, ['owner'], 'владелец обязан оказаться сброшенным');
    assert.equal(r.failed.length, 0);
    assert.deepEqual(storage.calls.loadUser, ['owner'], 'профиль перечитан из KV');
    const saved = storage.calls.saved[0];
    assert.equal(saved.level, 1, 'сброс наложен на СВЕЖИЙ профиль');
    assert.equal(saved.wiped, true);
    assert.equal(saved.version, 77, 'записан с актуальной версией, а не со снимочной');
    assert.equal(users.owner.playedMore, true, 'в памяти лежит перечитанный профиль');
  });

  it('один конфликтующий не отменяет сброс остальных', async () => {
    // Раньше Promise.all внутри saveGameData ронял операцию целиком.
    const map = { a: mkUser('a', 10, 1), b: mkUser('b', 20, 1), c: mkUser('c', 30, 1) };
    const storage = makeStorage({ map, conflictsFor: { b: 1 } });
    const r = await massResetProfiles(storage, {}, applyReset, 'test');
    assert.deepEqual(r.done.sort(), ['a', 'b', 'c']);
    assert.equal(r.failed.length, 0);
    assert.equal(storage.calls.saved.length, 3);
  });

  it('безнадёжный профиль попадает в отчёт, а не в тишину', async () => {
    const map = { a: mkUser('a', 10, 1), stuck: mkUser('stuck', 20, 1) };
    const storage = makeStorage({ map, conflictsFor: { stuck: 999 } });
    const r = await massResetProfiles(storage, {}, applyReset, 'test');
    assert.deepEqual(r.done, ['a']);
    assert.equal(r.failed.length, 1);
    assert.equal(r.failed[0].id, 'stuck');
    assert.match(r.failed[0].reason, /conflict/);
  });

  it('повторы конечны — вечного цикла на упорном конфликте нет', async () => {
    const map = { stuck: mkUser('stuck', 20, 1) };
    const storage = makeStorage({ map, conflictsFor: { stuck: 999 } });
    await massResetProfiles(storage, {}, applyReset, 'test');
    assert.equal(storage.calls.loadUser.length, MASS_RESET_ATTEMPTS - 1);
  });

  it('битый профиль не роняет остальных и не уходит в повтор', async () => {
    const map = { bad: { id: 'bad', _storageVersion: 1 }, good: mkUser('good', 9, 1) };
    const storage = makeStorage({ map });
    const boom = (u) => { u.heroes.forEach((h) => { h.level = 1; }); }; // упадёт на bad
    const r = await massResetProfiles(storage, {}, boom, 'test');
    assert.deepEqual(r.done, ['good']);
    assert.equal(r.failed[0].id, 'bad');
    assert.equal(storage.calls.loadUser.length, 0, 'битый профиль повтором не чинят');
  });

  it('кэш снимка сбрасывается — следующая выборка не покажет досбросовые данные', async () => {
    const storage = makeStorage({ map: { a: mkUser('a', 3, 1) } });
    await massResetProfiles(storage, {}, applyReset, 'test');
    assert.equal(storage.calls.invalidated, true);
  });

  it('без KV профили только помечаются — пишет общий saveDataToDisk', async () => {
    // Локальный режим: источником служит сама карта users в памяти
    // (loadAdminUsers так и задумана), поштучной записи в KV нет.
    const storage = makeStorage({ map: {} });
    storage.useKv = false;
    const users = { a: mkUser('a', 3, 1) };
    const r = await massResetProfiles(storage, users, applyReset, 'test');
    assert.deepEqual(r.done, ['a']);
    assert.equal(users.a.heroes[0].level, 1, 'сброс применён в памяти');
    assert.equal(storage.calls.saved.length, 0, 'поштучной записи в KV быть не должно');
  });
});
