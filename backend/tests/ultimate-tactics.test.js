// Тактика ультимейта (1.9.40).
//
// В аудите предлагалось сделать ультимейт ручным — навык копится и ждёт
// нажатия. Буквально это невозможно: simulateBattle считает бой ЦЕЛИКОМ за
// один серверный вызов и отдаёт готовый лог, клиент лишь проигрывает его.
// Живая кнопка требует пораундового протокола, а он ломает детерминизм
// симуляции и защиту от читов (хеш боевого лога, реплей запросов).
//
// Поэтому игрок выбирает не момент нажатия, а ПРАВИЛО траты ярости — до боя.
// Тесты держат главное: у каждой тактики есть цена, и ни одна не может
// «съесть» ультимейт совсем.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const u = require('../ultimate-tactics');

const foe = (curHp, maxHp = 1000) => ({ curHp, maxHp });

describe('выбор тактики', () => {
  it('неизвестное значение приводится к безопасному по умолчанию', () => {
    for (const bad of ['', null, undefined, 'что-то', 42]) {
      assert.equal(u.normalizeTactic(bad), u.DEFAULT_TACTIC);
    }
  });

  it('известные тактики сохраняются', () => {
    for (const t of u.TACTICS) assert.equal(u.normalizeTactic(t), t);
  });
});

describe('asap — бьёт сразу', () => {
  it('срабатывает всегда, пока есть живой враг', () => {
    assert.equal(u.shouldUseUltimate('asap', [foe(1000)]), true);
    assert.equal(u.shouldUseUltimate('asap', [foe(1)]), true);
  });
});

describe('finisher — копит до добивания', () => {
  it('ждёт, пока враг цел', () => {
    assert.equal(u.shouldUseUltimate('finisher', [foe(900)]), false);
  });

  it('бьёт, когда у врага меньше половины здоровья', () => {
    assert.equal(u.shouldUseUltimate('finisher', [foe(400)]), true);
  });

  it('достаточно ОДНОГО подходящего врага', () => {
    assert.equal(u.shouldUseUltimate('finisher', [foe(950), foe(300)]), true);
  });
});

describe('crowd — копит до толпы', () => {
  it('против одиночки не тратит', () => {
    assert.equal(u.shouldUseUltimate('crowd', [foe(1000)]), false);
  });

  it('на двоих и больше — бьёт', () => {
    assert.equal(u.shouldUseUltimate('crowd', [foe(1000), foe(1000)]), true);
  });

  it('мёртвые в счёт не идут', () => {
    assert.equal(u.shouldUseUltimate('crowd', [foe(1000), foe(0)]), false);
  });
});

describe('предохранитель терпения', () => {
  it('после нескольких раундов ожидания бьёт при любой тактике', () => {
    // Без этого против одиночного босса тактика crowd означала бы «ультимейта
    // нет вообще» — ярость копилась бы весь бой впустую.
    assert.equal(u.shouldUseUltimate('crowd', [foe(1000)], u.HOLD_PATIENCE_ROUNDS), true);
    assert.equal(u.shouldUseUltimate('finisher', [foe(1000)], u.HOLD_PATIENCE_ROUNDS), true);
  });

  it('до порога терпения правило соблюдается', () => {
    assert.equal(u.shouldUseUltimate('crowd', [foe(1000)], u.HOLD_PATIENCE_ROUNDS - 1), false);
  });
});

describe('край', () => {
  it('без живых врагов ультимейт не тратится', () => {
    assert.equal(u.shouldUseUltimate('asap', []), false);
    assert.equal(u.shouldUseUltimate('asap', [foe(0)]), false);
    assert.equal(u.shouldUseUltimate('asap', null), false);
  });

  it('витрина для интерфейса отдаёт все тактики и текущую', () => {
    const v = u.publicTactics('crowd');
    assert.equal(v.current, 'crowd');
    assert.deepEqual(v.options.map((o) => o.id), u.TACTICS);
    assert.ok(v.finisherHpPct > 0 && v.finisherHpPct < 100);
  });
});

describe('движок боя знает про тактику', () => {
  const SRC = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'combat-engine.js'), 'utf8');

  it('chooseAction принимает тактику и список врагов', () => {
    assert.match(SRC, /ultimateTactic/, 'опция тактики не проброшена в chooseAction');
    assert.match(SRC, /shouldUseUltimate/, 'движок не спрашивает тактику');
  });

  it('тактика применяется ТОЛЬКО к отряду игрока', () => {
    // Врагам правило не задаётся: иначе PvE-боссы копили бы ярость и бой
    // растягивался бы без причины.
    assert.match(SRC, /side === 'A' \? \(options\.ultimateTactic \|\| null\) : null/);
  });
});
