// Шаг 4: один повтор записи при CAS-конфликте на /api/init.
//
// Свежее чтение профиля (init-cas.test.js) убрало большую часть конфликтов —
// замер на проде 5/час → 1/час. Остаток: пока хендлер считает вход, тот же игрок
// успевает записаться другим запросом (второй таб, недоигранный запрос прошлой
// сессии), и CAS отклоняет запись — человек видит 503 на открытии игры.
//
// Повтор накладывает состояние входа ЗАНОВО на свежую копию и отвечает успехом.
// Ключевое условие корректности: applyInitRefresh идемпотентна — иначе повтор
// начислил бы офлайн-доход или стартовых героев второй раз.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SERVER_SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function sliceOf(name, endMark) {
  const start = SERVER_SRC.indexOf(`function ${name}`);
  assert.ok(start > 0, `${name} найдена`);
  const end = SERVER_SRC.indexOf(endMark, start);
  assert.ok(end > start, `конец ${name} найден`);
  return SERVER_SRC.slice(start, end + endMark.length);
}

describe('контракт: повтор подключён к сохранению init', () => {
  const initIdx = SERVER_SRC.indexOf("app.post('/api/init'");
  const body = SERVER_SRC.slice(initIdx, SERVER_SRC.indexOf('\napp.get(', initIdx));

  it('init сохраняет через saveRequestUserWithRetry, а не напрямую', () => {
    assert.match(body, /await saveRequestUserWithRetry\(user\.id/);
    assert.doesNotMatch(body, /\n\s*saveDataToDisk\(user\.id\);/, 'прямого сейва без повтора не осталось');
  });

  it('повтор накладывает ТУ ЖЕ функцию состояния входа', () => {
    assert.match(body, /applyInitRefresh\(fresh, req/, 'на свежую копию');
    assert.match(body, /applyInitRefresh\(user, req/, 'и на первом проходе');
  });

  it('после повтора ответ строится по свежей копии', () => {
    assert.match(body, /if \(initSave\?\.retried\)[\s\S]{0,300}user = users\[user\.id\]/);
    assert.match(body, /offlineGain, showOfflinePopup, starterPulls, elapsedMs \} = initState/);
    assert.match(body, /sessionToken = signSession\(user\.id, sessionVersionOf\(user\)\)/);
  });

  it('в очередь запроса кладётся ИТОГ повтора, а не промежуточный отказ', () => {
    const src = sliceOf('saveRequestUserWithRetry', 'enqueueSave(promise);');
    // Оба вызова сохранения — без enqueue; в очередь идёт только внешний промис.
    assert.match(src, /runSaveDataToDisk\(\[userId\], \{ enqueue: false \}\)/);
    assert.doesNotMatch(src, /enqueue: true/);
    assert.match(src, /enqueueSave\(promise\)/);
    assert.match(src, /\[save\]\[init-retry-ok\]/);
  });

  it('повтор ровно один: второй конфликт уходит наверх честным 503', () => {
    const src = sliceOf('saveRequestUserWithRetry', 'enqueueSave(promise);');
    // Внутри catch нет второго catch/цикла — попытка одна.
    assert.doesNotMatch(src, /for \(|while \(/, 'никаких циклов повторов');
    assert.equal((src.match(/runSaveDataToDisk/g) || []).length, 2, 'ровно две попытки записи');
  });

  it('не-конфликтные ошибки не превращаются в повтор', () => {
    const src = sliceOf('saveRequestUserWithRetry', 'enqueueSave(promise);');
    assert.match(src, /if \(e\?\.code !== 'STORAGE_CONFLICT' \|\| !storage\.useKv\) throw e/);
  });
});

describe('applyInitRefresh идемпотентна (иначе повтор начислит второй раз)', () => {
  const src = sliceOf('applyInitRefresh', 'return { offlineGain, showOfflinePopup, starterPulls, elapsedMs };');

  it('ник ставится только поверх заглушки, устройство — только если не привязано', () => {
    assert.match(src, /force: isPlaceholderLordName\(target\.firstName\)/);
    assert.match(src, /if \(req\.body\.deviceId && !target\.guestDeviceId\)/);
  });

  it('доход считается от lastUpdate самого профиля, а не от внешней метки', () => {
    // На свежей копии lastUpdate уже сдвинут чужой записью → повтор начислит
    // только остаток, а не полную сумму заново.
    assert.match(src, /const elapsedMs = initNow - target\.lastUpdate/);
    assert.match(src, /applyPassiveIncome\(target\)/);
  });

  it('работает с ЛЮБЫМ профилем, а не только с users[userId]', () => {
    // Вся функция обязана обращаться к target: иначе повтор мутировал бы
    // устаревший объект, а в KV уехала бы свежая копия без изменений входа.
    assert.doesNotMatch(src, /\buser\./, 'внутри нет обращений к внешнему user');
    assert.doesNotMatch(src, /users\[/, 'и к общей карте users');
  });
});

// ── Поведенческая часть: механика повтора на двойнике хранилища. ──
describe('механика повтора', () => {
  /** Хранилище с CAS: версия растёт при каждой записи. */
  function fakeStorage({ conflictOnceFor = null } = {}) {
    const kv = new Map();
    const log = { saves: 0, loads: 0, conflicts: 0 };
    let pending = conflictOnceFor;
    return {
      kv, log, useKv: true,
      async saveUser(id, u) {
        log.saves += 1;
        if (pending === id) {
          pending = null;
          log.conflicts += 1;
          const err = new Error(`Storage conflict for ${id}: expected v1, got v7`);
          err.code = 'STORAGE_CONFLICT';
          err.userId = id;
          throw err;
        }
        kv.set(id, JSON.parse(JSON.stringify(u)));
        return { ok: true };
      },
      async loadUser(id) {
        log.loads += 1;
        return kv.has(id) ? JSON.parse(JSON.stringify(kv.get(id))) : null;
      },
    };
  }

  /** Механика saveRequestUserWithRetry (см. одноимённую функцию в server.js). */
  async function saveWithRetry(storage, users, id, reapply) {
    const save = async () => {
      try {
        await storage.saveUser(id, users[id]);
      } catch (e) {
        if (e?.code === 'STORAGE_CONFLICT' && e.userId && storage.useKv) {
          const fresh = await storage.loadUser(e.userId);
          if (fresh) users[e.userId] = fresh; // как делает saveDataToDisk
        }
        throw e;
      }
    };
    try {
      await save();
      return { ok: true };
    } catch (e) {
      if (e?.code !== 'STORAGE_CONFLICT' || !storage.useKv) throw e;
      if (!users[id]) throw e;
      await reapply(users[id]);
      await save();
      return { ok: true, retried: true };
    }
  }

  /** Уменьшенная копия applyInitRefresh: те же свойства идемпотентности. */
  const refresh = (target, now) => {
    const elapsed = now - target.lastUpdate;
    const gain = Math.floor(elapsed / 1000) * 10; // 10 золота в секунду
    target.resources.gold += gain;
    target.lastUpdate = now;
    if (!target.heroes.length) target.heroes.push({ id: 'starter' }); // выдаётся один раз
    return gain;
  };

  it('конфликт на входе: игрок получает успех, а не 503', async () => {
    const id = 'guest_10000001';
    const storage = fakeStorage({ conflictOnceFor: id });
    const now = 1785420000000;
    // В KV лежит СВЕЖАЯ копия: другой запрос этого же игрока уже записался.
    storage.kv.set(id, {
      id, lastUpdate: now - 5000, resources: { gold: 500 }, heroes: [{ id: 'starter' }],
    });
    // В памяти инстанса — копия, с которой работал хендлер.
    const users = { [id]: { id, lastUpdate: now - 60000, resources: { gold: 100 }, heroes: [] } };
    refresh(users[id], now); // первый проход хендлера

    const res = await saveWithRetry(storage, users, id, (fresh) => { refresh(fresh, now); });

    assert.equal(res.retried, true, 'повтор состоялся');
    assert.equal(storage.log.conflicts, 1);
    const stored = storage.kv.get(id);
    // Доход начислен от lastUpdate СВЕЖЕЙ копии (5 секунд), а не от устаревшей
    // (60 секунд): 500 + 50, без второго начисления поверх чужой записи.
    assert.equal(stored.resources.gold, 550, 'офлайн-доход не удвоился');
    assert.equal(stored.heroes.length, 1, 'стартовый герой не выдан повторно');
    assert.equal(stored.lastUpdate, now);
  });

  it('без конфликта повтора нет и лишних чтений тоже', async () => {
    const id = 'guest_10000002';
    const storage = fakeStorage();
    const users = { [id]: { id, lastUpdate: 1, resources: { gold: 0 }, heroes: [] } };
    const res = await saveWithRetry(storage, users, id, () => {
      throw new Error('reapply не должен вызываться без конфликта');
    });
    assert.equal(res.retried, undefined);
    assert.equal(storage.log.saves, 1);
    assert.equal(storage.log.loads, 0);
  });

  it('второй конфликт подряд — ошибка наверх (честный 503, а не молчание)', async () => {
    const id = 'guest_10000003';
    const storage = fakeStorage({ conflictOnceFor: id });
    // Хранилище конфликтует всегда: подменяем saveUser после первого раза.
    const origSave = storage.saveUser.bind(storage);
    storage.saveUser = async (uid, u) => {
      try { return await origSave(uid, u); } catch (e) { throw e; } finally {
        const err = new Error(`Storage conflict for ${uid}: expected v2, got v9`);
        err.code = 'STORAGE_CONFLICT'; err.userId = uid;
        storage.saveUser = async () => { throw err; };
      }
    };
    storage.kv.set(id, { id, lastUpdate: 1, resources: { gold: 0 }, heroes: [] });
    const users = { [id]: { id, lastUpdate: 1, resources: { gold: 0 }, heroes: [] } };

    await assert.rejects(
      () => saveWithRetry(storage, users, id, (fresh) => { refresh(fresh, 2); }),
      (e) => e.code === 'STORAGE_CONFLICT',
      'второй конфликт не глотается',
    );
  });
});
