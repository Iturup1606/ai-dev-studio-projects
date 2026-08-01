// QA-аккаунты не должны влиять на игру.
//
// Проверки прода (check:deploy, пробы босса, браузерные замеры) заводили нового
// гостя на КАЖДЫЙ запуск — за два дня больше десятка пустых профилей. Это не
// только мусор в списках: число активных игроков входит в расчёт запаса HP
// мирового босса (BASE_BOSS_HP + HP_PER_ACTIVE_PLAYER × активных), то есть
// технические аккаунты делали событие тяжелее для живых людей.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const QA_PATH = require.resolve('../qa-accounts');

/** Перезагрузить модуль с нужным QA_USER_IDS (список читается при загрузке). */
function withIds(ids) {
  const prev = process.env.QA_USER_IDS;
  if (ids === null) delete process.env.QA_USER_IDS;
  else process.env.QA_USER_IDS = ids;
  delete require.cache[QA_PATH];
  const mod = require(QA_PATH);
  mod.__restore = () => {
    if (prev === undefined) delete process.env.QA_USER_IDS;
    else process.env.QA_USER_IDS = prev;
    delete require.cache[QA_PATH];
  };
  return mod;
}

describe('qa-accounts: разбор списка', () => {
  it('пустая переменная — технических аккаунтов нет', () => {
    const m = withIds('');
    assert.deepEqual(m.qaUserIds(), []);
    assert.equal(m.isQaUser('guest_10000479'), false);
    m.__restore();
  });

  it('переменная не задана вовсе — тоже пусто (не падаем)', () => {
    const m = withIds(null);
    assert.deepEqual(m.qaUserIds(), []);
    assert.equal(m.isQaUser('guest_1'), false);
    m.__restore();
  });

  it('список через запятую, пробелы и хвостовые запятые не мешают', () => {
    const m = withIds(' guest_qa_1 , guest_qa_2 ,, ');
    assert.deepEqual(m.qaUserIds().sort(), ['guest_qa_1', 'guest_qa_2']);
    assert.equal(m.isQaUser('guest_qa_1'), true);
    assert.equal(m.isQaUser('guest_qa_2'), true);
    assert.equal(m.isQaUser('guest_10000001'), false);
    m.__restore();
  });

  it('пустой id или null техническим не считается', () => {
    const m = withIds('guest_qa_1');
    assert.equal(m.isQaUser(''), false);
    assert.equal(m.isQaUser(null), false);
    assert.equal(m.isQaUser(undefined), false);
    m.__restore();
  });
});

describe('qa-accounts: подсчёт живых игроков', () => {
  it('QA-аккаунты из счёта исключены', () => {
    const m = withIds('guest_qa_1,guest_qa_2');
    const users = {
      guest_10000001: { id: 'guest_10000001' },
      guest_10000002: { id: 'guest_10000002' },
      guest_qa_1: { id: 'guest_qa_1' },
      guest_qa_2: { id: 'guest_qa_2' },
    };
    assert.equal(Object.keys(users).length, 4);
    assert.equal(m.countRealPlayers(users), 2, 'два живых игрока из четырёх профилей');
    m.__restore();
  });

  it('без QA-списка считаются все (поведение как раньше)', () => {
    const m = withIds('');
    const users = { a: {}, b: {}, c: {} };
    assert.equal(m.countRealPlayers(users), 3);
    m.__restore();
  });

  it('пустая карта и мусор на входе не роняют счёт', () => {
    const m = withIds('guest_qa_1');
    assert.equal(m.countRealPlayers({}), 0);
    assert.equal(m.countRealPlayers(null), 0);
    assert.equal(m.countRealPlayers(undefined), 0);
    m.__restore();
  });
});

describe('HP мирового босса не растёт от технических аккаунтов', () => {
  const wb = require('../world-boss');

  it('десять QA-гостей не добавляют боссу 9 миллионов HP', () => {
    const m = withIds(Array.from({ length: 10 }, (_, i) => `guest_qa_${i}`).join(','));
    const users = {};
    for (let i = 0; i < 10; i += 1) users[`guest_qa_${i}`] = { id: `guest_qa_${i}` };
    for (let i = 0; i < 5; i += 1) users[`guest_1000000${i}`] = { id: `guest_1000000${i}` };

    const real = m.countRealPlayers(users);
    assert.equal(real, 5, 'живых игроков пять');

    const withQa = wb.ensureWorldBossState({ current: null }, Date.now(), { activePlayers: Object.keys(users).length });
    const withoutQa = wb.ensureWorldBossState({ current: null }, Date.now(), { activePlayers: real });
    const diff = withQa.current.maxHp - withoutQa.current.maxHp;

    assert.equal(diff, 10 * 900_000, `разница ${diff} — ровно десять QA-аккаунтов по 900K`);
    m.__restore();
  });

  it('контракт: роуты босса считают активных через countRealPlayers', () => {
    const fs = require('node:fs');
    const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'world-boss.js'), 'utf8');
    assert.match(src, /countRealPlayers\(users\)/, 'подсчёт идёт через фильтр QA');
    assert.doesNotMatch(
      src,
      /activePlayers:\s*Object\.keys\(users\)\.length/,
      'прямой подсчёт всех профилей из памяти инстанса не должен вернуться',
    );
  });
});

describe('скрипт проверки прода использует постоянный аккаунт', () => {
  const fs = require('node:fs');
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'verify-persistence.mjs'), 'utf8');

  it('берёт QA_USER_ID / QA_SESSION_TOKEN из окружения', () => {
    assert.match(src, /process\.env\.QA_USER_ID/);
    assert.match(src, /process\.env\.QA_SESSION_TOKEN/);
  });

  it('без них громко предупреждает, что создаёт нового гостя', () => {
    assert.match(src, /QA_USER_ID \/ QA_SESSION_TOKEN не заданы/);
    assert.match(src, /\+900K/, 'в предупреждении названа цена — HP мирового босса');
  });

  it('для постоянного аккаунта не просит createGuest', () => {
    assert.match(src, /createGuest:\s*!USING_QA/);
  });
});
