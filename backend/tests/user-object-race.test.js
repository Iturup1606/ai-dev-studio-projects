// Откат прогресса при параллельных запросах (прод, 1.9.69): счётчик pity
// золотого алтаря откатился 32→22 после того, как посреди запроса призыва
// /api/init (и PvP-атака на того же игрока) сделал findUser(fresh) и
// БЕЗУСЛОВНО подменил users[id] свежей копией из KV.
//
// Механика потери: обработчик мутирует объект A (= users[id] на старте),
// уходит в await (announceHeroDrops) ДО сохранения; runSaveDataToDisk
// сериализует users[id] НА МОМЕНТ ВЫЗОВА (server.js), а там уже подменённая
// копия B. CAS не срабатывает — у B актуальная версия. Мутации A теряются
// молча.
//
// Фикс: findUser не подменяет in-memory копию, если её _storageVersion не
// ниже KV-версии (версия бампится saveUserCas на самом объекте после каждой
// успешной записи, поэтому равенство = «в KV нет ничего новее нашей копии»).
// Устаревшая копия (KV новее) подменяется по-прежнему — см. init-cas.test.js.
//
// Контракт тестов: поведенческая часть воспроизводит механику findUser и
// saveDataToDisk на двойнике хранилища (server.js нельзя require — он
// поднимает сервер), а source-контракт ниже страхует от расхождения копии
// с оригиналом.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SERVER_SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function findUserSrc() {
  const start = SERVER_SRC.indexOf('async function findUser(');
  assert.ok(start > 0, 'findUser найден');
  const end = SERVER_SRC.indexOf('async function getOrCreateUser(', start);
  assert.ok(end > start, 'конец findUser найден');
  return SERVER_SRC.slice(start, end);
}

describe('source-контракт: findUser не подменяет актуальную in-memory копию', () => {
  const src = findUserSrc();

  it('есть версионный гейт: версия KV РАВНА in-memory → возвращаем in-memory объект', () => {
    assert.match(src, /current\._storageVersion != null/);
    assert.match(src, /loaded\._storageVersion === current\._storageVersion/);
    assert.match(src, /return current;/, 'при равной версии отдаём объект, который мутирует идущий запрос');
  });

  it('устаревшая копия по-прежнему подменяется (KV строго новее)', () => {
    assert.match(src, /users\[userId\] = loaded;/, 'подмена осталась для устаревших копий');
  });

  it('регрессия версии (KV СТАРШЕ in-memory: wipe/recreate) подменяет и логируется', () => {
    assert.match(src, /loaded\._storageVersion < current\._storageVersion/);
    assert.match(src, /\[findUser\]\[version-regression\]/, 'регрессия версии оставляет след в логах');
  });
});

// ── Поведенческая часть: двойник хранилища с CAS-семантикой saveUserCas ──

/** KV с версиями: saveUser — CAS (ожидаемая версия = версия объекта), при
 *  успехе бампит _storageVersion на самом объекте, как storage.js:491. */
function fakeKvStorage() {
  const kv = new Map(); // id -> { user, version }
  return {
    useKv: true,
    seed(id, user, version) {
      kv.set(id, { user: JSON.parse(JSON.stringify(user)), version });
    },
    async loadUser(id) {
      const e = kv.get(id);
      if (!e) return null;
      const u = JSON.parse(JSON.stringify(e.user));
      u._storageVersion = e.version;
      return u;
    },
    async saveUser(id, u) {
      const e = kv.get(id);
      const current = e ? e.version : 0;
      const expected = u._storageVersion ?? 0;
      if (expected !== current) {
        const err = new Error(`Storage conflict for ${id}: expected v${expected}, got v${current}`);
        err.code = 'STORAGE_CONFLICT';
        err.userId = id;
        throw err;
      }
      const next = current + 1;
      const stored = JSON.parse(JSON.stringify(u));
      delete stored._storageVersion;
      kv.set(id, { user: stored, version: next });
      u._storageVersion = next; // как saveUserCas: бамп на самом объекте
      return { ok: true, version: next };
    },
    peek(id) {
      const e = kv.get(id);
      if (!e) return null;
      return { ...JSON.parse(JSON.stringify(e.user)), _storageVersion: e.version };
    },
  };
}

/** Механика findUser (KV-ветка) из server.js ПОСЛЕ фикса. */
function makeFindUserFixed(users, storage) {
  return async function findUser(userId, { fresh = false } = {}) {
    if (!userId) return null;
    if (users[userId] && !(fresh && storage.useKv)) return users[userId];
    const loaded = await storage.loadUser(userId);
    if (loaded) {
      const current = users[userId];
      if (current && current._storageVersion != null &&
          loaded._storageVersion != null &&
          loaded._storageVersion === current._storageVersion) {
        return current;
      }
      users[userId] = loaded;
      return users[userId];
    }
    return null;
  };
}

/** Механика findUser ДО фикса (безусловная подмена) — для контр-примера. */
function makeFindUserLegacy(users, storage) {
  return async function findUser(userId, { fresh = false } = {}) {
    if (!userId) return null;
    if (users[userId] && !(fresh && storage.useKv)) return users[userId];
    const loaded = await storage.loadUser(userId);
    if (loaded) {
      users[userId] = loaded;
      return users[userId];
    }
    return null;
  };
}

/** Суть runSaveDataToDisk: сериализует users[id] НА МОМЕНТ ВЫЗОВА. */
async function saveDataToDisk(storage, users, id) {
  await storage.saveUser(id, users[id]);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const UID = 'guest_10000042';
const baseProfile = () => ({ id: UID, goldSummonPity: 22, heroes: [], pvpLosses: 0, lastActive: 0 });

/**
 * Сценарий гонки: op призыва мутирует объект A и засыпает на await
 * (announceHeroDrops) ДО сохранения; параллельный запрос делает
 * findUser(fresh), мутирует и сохраняется; затем сохраняется op.
 * Возвращает финальное состояние профиля в KV.
 */
async function runRace(makeFindUser, { interloper }) {
  const storage = fakeKvStorage();
  storage.seed(UID, baseProfile(), 10);
  const users = {};
  const findUser = makeFindUser(users, storage);

  // Op призыва: читает профиль в начале запроса (как preload), мутирует,
  // уходит в await ДО saveDataToDisk — окно гонки.
  const summonObj = await findUser(UID, { fresh: true });
  summonObj.goldSummonPity = 32;      // pity 22 → 32 за призыв ×10
  summonObj.heroes.push('hero_epic'); // выпавший герой
  const summonOp = (async () => {
    await sleep(20); // announceHeroDrops — сохранение ещё НЕ началось
    await saveDataToDisk(storage, users, UID);
  })();

  // Параллельный запрос (init или PvP-атака) — посреди окна гонки.
  await sleep(5);
  await interloper({ findUser, storage, users });

  await summonOp;
  return storage.peek(UID);
}

const initInterloper = async ({ findUser, storage, users }) => {
  const u = await findUser(UID, { fresh: true }); // /api/init: server.js findUser(userId, { fresh: true })
  u.lastActive = 1700000000000;                   // мутации init: активность, офлайн-доход
  await saveDataToDisk(storage, users, UID);      // saveRequestUserWithRetry → runSaveDataToDisk
};

const pvpInterloper = async ({ findUser, storage }) => {
  const u = await findUser(UID, { fresh: true }); // battle.js: findUser(opponentId, { fresh: true })
  u.pvpLosses += 1;                               // исход защиты для защитника
  await storage.saveUser(UID, u);                 // savePvpDefenderBestEffort: storage.saveUser напрямую
};

describe('гонка подмены объекта: контр-пример на старой механике', () => {
  it('БЕЗ фикса init-гонка теряет призыв (воспроизведение бага)', async () => {
    const final = await runRace(makeFindUserLegacy, { interloper: initInterloper });
    assert.equal(final.goldSummonPity, 22, 'pity откатился — жалоба с прода');
    assert.deepEqual(final.heroes, [], 'выпавший герой потерян');
  });

  it('БЕЗ фикса PvP-гонка теряет призыв', async () => {
    const final = await runRace(makeFindUserLegacy, { interloper: pvpInterloper });
    assert.equal(final.goldSummonPity, 22);
    assert.deepEqual(final.heroes, []);
  });
});

describe('гонка подмены объекта: с фиксом мутации не теряются', () => {
  it('призыв ×10 + параллельный /api/init: pity, герой и мутации init сохранены', async () => {
    const final = await runRace(makeFindUserFixed, { interloper: initInterloper });
    assert.equal(final.goldSummonPity, 32, 'pity призыва НЕ откатился');
    assert.deepEqual(final.heroes, ['hero_epic'], 'выпавший герой на месте');
    assert.equal(final.lastActive, 1700000000000, 'мутации init тоже сохранены');
  });

  it('призыв ×10 + PvP-атака на защитника: pity и исход защиты сохранены', async () => {
    const final = await runRace(makeFindUserFixed, { interloper: pvpInterloper });
    assert.equal(final.goldSummonPity, 32, 'pity призыва НЕ откатился');
    assert.deepEqual(final.heroes, ['hero_epic']);
    assert.equal(final.pvpLosses, 1, 'исход защиты для защитника на месте');
  });

  it('устаревшая in-memory копия (KV новее от другого инстанса) по-прежнему подменяется', async () => {
    const storage = fakeKvStorage();
    storage.seed(UID, baseProfile(), 10);
    const users = {};
    const findUser = makeFindUserFixed(users, storage);

    // Этот инстанс держит копию v10, а другой инстанс уже записал v11.
    users[UID] = await storage.loadUser(UID);
    const other = await storage.loadUser(UID);
    other.crystalsGranted = true;
    await storage.saveUser(UID, other); // v11

    const got = await findUser(UID, { fresh: true });
    assert.equal(got.crystalsGranted, true, 'свежая копия подменила устаревшую');
    assert.equal(got._storageVersion, 11);
    assert.equal(users[UID], got, 'users[id] указывает на свежую копию');
  });

  it('игрока нет в памяти — грузится из KV и кэшируется (как раньше)', async () => {
    const storage = fakeKvStorage();
    storage.seed(UID, baseProfile(), 7);
    const users = {};
    const findUser = makeFindUserFixed(users, storage);

    const got = await findUser(UID, { fresh: true });
    assert.equal(got.goldSummonPity, 22);
    assert.equal(users[UID], got);
  });

  it('регрессия версии (wipe + пересоздание профиля): призрак в памяти подменяется свежим', async () => {
    const storage = fakeKvStorage();
    // Тёплый инстанс держит профиль v950, а базу вайпнули и игрок начал заново —
    // его новый профиль в KV только v3.
    storage.seed(UID, { id: UID, goldSummonPity: 1, heroes: [], freshStart: true }, 3);
    const users = { [UID]: { id: UID, goldSummonPity: 950, heroes: ['ghost'], _storageVersion: 950 } };
    const findUser = makeFindUserFixed(users, storage);

    const got = await findUser(UID, { fresh: true });
    assert.equal(got.freshStart, true, 'после вайпа отдаём новый профиль, а не призрак до вайпа');
    assert.equal(got.goldSummonPity, 1);
    assert.equal(users[UID], got, 'users[id] указывает на свежую копию');
  });
});
