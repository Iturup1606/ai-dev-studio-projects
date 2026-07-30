// CAS-конфликты при открытии игры (/api/init) — на живом проде это был
// единственный источник 503: 10 за 2 часа.
//
// Причины были две:
//  1) preloadUserMiddleware для /api/init выходит раньше своего
//     findUser(uid, { fresh: mutating }), а хендлер читал профиль БЕЗ fresh —
//     и работал с копией из памяти инстанса, отставшей на десятки версий
//     (в логах `expected v949, got v1004`);
//  2) init сохранял ещё и РЕФЕРЕРА (в init он не меняется), а saveGameData
//     пишет пачку одним Promise.all — конфликт чужого профиля отклонял ВСЁ
//     сохранение, и 503 доставался тому, кто просто зашёл в игру.
//
// Контракт этих тестов: init читает свежее, реферера при обычном входе не
// трогает, связь по ссылке сохраняется надёжно, а конфликт вторичного профиля
// не превышает лога.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SERVER_SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

/** Тело хендлера /api/init (до конца функции). */
function initHandlerSrc() {
  const start = SERVER_SRC.indexOf("app.post('/api/init'");
  assert.ok(start > 0, 'роут /api/init найден');
  const rest = SERVER_SRC.slice(start);
  const end = rest.indexOf('\napp.get(');
  return end > 0 ? rest.slice(0, end) : rest;
}

describe('контракт /api/init: свежее чтение и без записи реферера', () => {
  const body = initHandlerSrc();

  it('профиль читается с fresh: true (иначе CAS падает на устаревшей копии)', () => {
    assert.match(
      body,
      /findUser\(userId,\s*\{\s*fresh:\s*true\s*\}\)/,
      'init должен перечитывать профиль свежим',
    );
  });

  it('реферер НЕ попадает в общий saveDataToDisk', () => {
    assert.doesNotMatch(
      body,
      /saveDataToDisk\(user\.id,\s*user\.referredBy/,
      'реферер не должен писаться общим сейвом на каждом входе',
    );
    // Сохраняется только тот, кто зашёл — через обёртку с одним повтором при
    // CAS-конфликте (см. init-retry.test.js).
    assert.match(body, /saveRequestUserWithRetry\(user\.id/, 'сохраняется тот, кто зашёл');
  });

  it('связь по ссылке пишется отдельно и только при создании гостя', () => {
    assert.match(
      body,
      /isNewUser\s*&&\s*user\.referredBy[\s\S]{0,200}saveSecondaryUser\(\s*user\.referredBy/,
      'зеркальный счётчик реферера пишется один раз, при создании связи',
    );
    // И применяется идемпотентная функция, пригодная для повтора при конфликте.
    assert.match(body, /linkReferralJoin\(inviter,\s*user\.id\)/);
  });

  it('реферер догружается СВЕЖИМ — иначе его запись сразу уйдёт в конфликт', () => {
    assert.match(
      body,
      /if \(ref && ref !== userId\)[\s\S]{0,120}findUser\(ref,\s*\{\s*fresh:\s*true\s*\}\)/,
      'перед записью зеркального счётчика реферер читается из KV свежим',
    );
  });
});

describe('linkReferralJoin — идемпотентная связь (пригодна для повтора)', () => {
  // Функция объявлена в server.js; ради теста берём её через require самого
  // модуля нельзя (он поднимает сервер), поэтому проверяем по исходнику +
  // воспроизводим контракт на копии логики.
  it('в server.js объявлена и используется в ensureUser', () => {
    assert.match(SERVER_SRC, /function linkReferralJoin\(inviter, newUserId\)/);
    assert.match(SERVER_SRC, /linkReferralJoin\(users\[refBy\], userId\)/);
  });

  it('повторный вызов ничего не меняет (по исходнику: выход при includes)', () => {
    const start = SERVER_SRC.indexOf('function linkReferralJoin');
    const src = SERVER_SRC.slice(start, start + 700);
    assert.match(src, /includes\(newUserId\)\)\s*return false/, 'дубликат не добавляется');
    assert.match(src, /referralJoinedCount = inviter\.referralJoinedIds\.length/);
  });
});

describe('saveSecondaryUser — конфликт вторичного профиля не роняет ответ', () => {
  // Тело именно этой функции: до строки с enqueueSave(promise) включительно.
  const start = SERVER_SRC.indexOf('function saveSecondaryUser');
  const endMark = SERVER_SRC.indexOf('enqueueSave(promise);', start);
  assert.ok(start > 0 && endMark > start, 'функция saveSecondaryUser найдена');
  const src = SERVER_SRC.slice(start, endMark + 40);

  it('при конфликте перечитывает свежее, накладывает мутацию заново и пишет', () => {
    assert.match(src, /STORAGE_CONFLICT/);
    assert.match(src, /storage\.loadUser\(id\)/, 'перечитывает свежую копию');
    assert.match(src, /reapply\(users\[id\]\)/, 'накладывает идемпотентную мутацию');
    assert.match(src, /await storage\.saveUser\(id, users\[id\]\)/);
  });

  it('никогда не бросает и логируется отдельными тегами', () => {
    assert.match(src, /\[save\]\[secondary-conflict\]/);
    assert.match(src, /\[save\]\[secondary-failed\]/);
    assert.match(src, /\[save\]\[secondary-retry-ok\]/);
    assert.doesNotMatch(src, /throw /, 'вторичное сохранение не бросает наружу');
  });

  it('промис кладётся в очередь запроса (иначе запись не доживёт на serverless)', () => {
    assert.match(src, /enqueueSave\(promise\)/);
  });
});

// ── Поведенческая часть: воспроизводим механику saveSecondaryUser на двойнике
// хранилища, чтобы проверить именно ПОВЕДЕНИЕ, а не только форму кода. ──
describe('механика: вторичный профиль и реферальная связь', () => {
  /** Копия логики linkReferralJoin из server.js (проверяется контрактом выше). */
  function linkReferralJoin(inviter, newUserId) {
    if (!inviter || !newUserId) return false;
    if (!Array.isArray(inviter.referralJoinedIds)) inviter.referralJoinedIds = [];
    if (inviter.referralJoinedIds.includes(newUserId)) return false;
    inviter.referralJoinedIds.push(newUserId);
    inviter.referralJoinedCount = inviter.referralJoinedIds.length;
    return true;
  }

  // conflictOnceFor — id, ПЕРВАЯ запись которого падает конфликтом (эмуляция
  // устаревшей копии этого профиля в памяти инстанса).
  function fakeStorage({ conflictOnceFor = null } = {}) {
    const kv = new Map();
    const log = { saves: 0, loads: 0, conflicts: 0 };
    let pending = conflictOnceFor;
    return {
      kv,
      log,
      useKv: true,
      async saveUser(id, u) {
        log.saves += 1;
        if (pending && pending === id) {
          pending = null;
          log.conflicts += 1;
          const err = new Error(`Storage conflict for ${id}: expected v1, got v9`);
          err.code = 'STORAGE_CONFLICT';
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

  /** Механика saveSecondaryUser (см. одноимённую функцию в server.js). */
  async function saveSecondary(storage, users, id, reapply) {
    try {
      await storage.saveUser(id, users[id]);
      return { ok: true };
    } catch (e) {
      if (e?.code !== 'STORAGE_CONFLICT') return { ok: false };
      const fresh = await storage.loadUser(id);
      if (!fresh) return { ok: false };
      users[id] = fresh;
      if (reapply) reapply(users[id]);
      await storage.saveUser(id, users[id]);
      return { ok: true, retried: true };
    }
  }

  it('новый гость по реферальной ссылке: связь записана, ОБА профиля сохранены', async () => {
    const storage = fakeStorage();
    const inviter = { id: 'guest_10000001', referralJoinedIds: [], referralJoinedCount: 0 };
    await storage.saveUser(inviter.id, inviter); // реферер уже есть в KV
    const users = { [inviter.id]: inviter };

    // Создание гостя по ссылке: авторитетная связь — на профиле новичка.
    const rookie = { id: 'guest_10000002', referredBy: inviter.id, referralPending: true };
    users[rookie.id] = rookie;
    linkReferralJoin(users[inviter.id], rookie.id);

    // Первичное сохранение — новичок; вторичное — реферер.
    await storage.saveUser(rookie.id, rookie);
    const res = await saveSecondary(storage, users, inviter.id, (inv) => linkReferralJoin(inv, rookie.id));

    assert.equal(res.ok, true);
    assert.equal(storage.kv.get('guest_10000002').referredBy, inviter.id, 'связь на профиле новичка в KV');
    assert.deepEqual(storage.kv.get(inviter.id).referralJoinedIds, [rookie.id], 'счётчик реферера в KV');
    assert.equal(storage.kv.get(inviter.id).referralJoinedCount, 1);
  });

  it('конфликт у реферера: связь новичка НЕ теряется, счётчик доезжает повтором', async () => {
    const inviterId = 'guest_10000001';
    const storage = fakeStorage({ conflictOnceFor: inviterId });
    // В KV лежит СВЕЖАЯ копия реферера, у которой уже есть другой приглашённый —
    // именно она и вызывает конфликт с нашей устаревшей.
    await storage.kv.set(inviterId, { id: inviterId, referralJoinedIds: ['guest_10000009'], referralJoinedCount: 1 });
    const users = { [inviterId]: { id: inviterId, referralJoinedIds: [], referralJoinedCount: 0 } };

    const rookie = { id: 'guest_10000002', referredBy: inviterId, referralPending: true };
    users[rookie.id] = rookie;
    await storage.saveUser(rookie.id, rookie); // новичок пишется первым и успешно

    const res = await saveSecondary(storage, users, inviterId, (inv) => linkReferralJoin(inv, rookie.id));

    assert.equal(res.retried, true, 'повтор после конфликта состоялся');
    assert.equal(storage.log.conflicts, 1);
    assert.equal(storage.kv.get(rookie.id).referredBy, inviterId, 'связь новичка на месте');
    // Важное: повтор НЕ затёр чужого приглашённого, добавил своего.
    assert.deepEqual(
      storage.kv.get(inviterId).referralJoinedIds.sort(),
      ['guest_10000002', 'guest_10000009'],
      'оба приглашённых сохранены — идемпотентная мутация наложена на свежую копию',
    );
    assert.equal(storage.kv.get(inviterId).referralJoinedCount, 2);
  });

  it('повторный вход того же новичка не плодит дубликат у реферера', async () => {
    const storage = fakeStorage();
    const inviterId = 'guest_10000001';
    const users = { [inviterId]: { id: inviterId, referralJoinedIds: ['guest_10000002'], referralJoinedCount: 1 } };
    const changed = linkReferralJoin(users[inviterId], 'guest_10000002');
    assert.equal(changed, false, 'дубликат не добавлен');
    assert.equal(users[inviterId].referralJoinedCount, 1);
  });
});
