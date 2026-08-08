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

describe('QA-аккаунты не влияют на запас HP босса', () => {
  const wb = require('../world-boss');

  it('технические аккаунты не считаются участниками вчерашних суток', () => {
    const m = withIds('guest_qa_probe');
    // Участников берём выше нижнего предохранителя (10M), иначе он бы сгладил
    // разницу и тест перестал бы проверять именно фильтр QA.
    const real = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];
    const yesterday = {
      date: '2026-08-01',
      damage: Object.fromEntries([...real.map((id) => [id, 1000]), ['guest_qa_probe', 5]]),
      ranking: [...real, 'guest_qa_probe'].map((userId, i) => ({ userId, damage: 1000, rank: i + 1 })),
    };
    assert.equal(wb.participantsOf(yesterday, m.isQaUser), 6, 'QA-профиль из участников исключён');
    assert.equal(wb.plannedMaxHp(yesterday, m.isQaUser),
      Math.max(wb.HP_MIN, 6 * wb.HP_PER_PARTICIPANT));
    // Без фильтра потолок был бы выше ровно на одного «игрока».
    assert.equal(wb.plannedMaxHp(yesterday),
      Math.max(wb.HP_MIN, 7 * wb.HP_PER_PARTICIPANT));
    m.__restore();
  });

  it('без списка QA считаются все, кто бил (поведение как раньше)', () => {
    const m = withIds('');
    const yesterday = { damage: { p1: 1, p2: 1, p3: 1 }, ranking: null };
    assert.equal(wb.participantsOf(yesterday, m.isQaUser), 3);
    m.__restore();
  });

  it('контракт: роуты босса прокидывают фильтр QA в расчёт потолка', () => {
    const fs = require('node:fs');
    const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'world-boss.js'), 'utf8');
    assert.match(src, /ensureWorldBossState\(w, now, \{ isQa: isQaUser \}\)/);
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
