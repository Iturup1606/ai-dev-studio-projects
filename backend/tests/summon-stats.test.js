// Статистика призывов для админ-панели (1.9.39).
//
// Запрос владельца: «добавь в админ-панель статистику: число призванных за
// алмазы героев, число выпавших легендарных и число выпавших мификов».
//
// Считать по user.summonLog нельзя — он обрезан последними 50 призывами
// (SUMMON_LOG_MAX), и «сколько всего призвал игрок» по нему не восстановить.
// Поэтому счётчики монотонные и живут в профиле, а алтари считаются порознь:
// у алмазного и золотого разные таблицы шансов и разное пити, и общая средняя
// по ним не значила бы ничего.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const st = require('../summon-stats');

const player = (id = 'u1') => ({ id });

describe('счётчик призывов', () => {
  it('растёт по алтарям порознь', () => {
    const u = player();
    st.recordSummonStat(u, 'crystal', 'common');
    st.recordSummonStat(u, 'crystal', 'mythic');
    st.recordSummonStat(u, 'gold', 'epic');
    const s = st.summarizeUser(u);
    assert.equal(s.crystal.pulls, 2);
    assert.equal(s.crystal.byRarity.mythic, 1);
    assert.equal(s.gold.pulls, 1);
    assert.equal(s.gold.byRarity.epic, 1);
    assert.equal(s.gold.byRarity.mythic, 0, 'золотой алтарь не должен подхватывать чужие дропы');
  });

  it('неизвестный алтарь падает в алмазный, а не теряется', () => {
    const u = player();
    st.recordSummonStat(u, 'что-то', 'legendary');
    assert.equal(st.summarizeUser(u).crystal.pulls, 1);
  });

  it('неизвестная редкость считается призывом, но не попадает в разбор', () => {
    const u = player();
    st.recordSummonStat(u, 'crystal', 'ancient');
    const s = st.summarizeUser(u);
    assert.equal(s.crystal.pulls, 1, 'призыв всё равно был');
    assert.equal(Object.values(s.crystal.byRarity).reduce((a, b) => a + b, 0), 0);
  });

  it('битые старые счётчики чинятся, а не роняют подсчёт', () => {
    const u = { id: 'u1', summonStats: { crystal: { pulls: 'много', byRarity: null }, gold: 7 } };
    st.recordSummonStat(u, 'crystal', 'legendary');
    const s = st.summarizeUser(u);
    assert.equal(s.crystal.pulls, 1);
    assert.equal(s.crystal.byRarity.legendary, 1);
    assert.equal(s.gold.pulls, 0);
  });

  it('профиль без счётчиков читается нулями', () => {
    const s = st.summarizeUser({ id: 'u2' });
    assert.equal(s.crystal.pulls, 0);
    assert.equal(s.gold.byRarity.mythic, 0);
  });
});

describe('сводка по всем игрокам', () => {
  it('складывает призывы и считает фактический процент', () => {
    const a = player('a');
    const b = player('b');
    for (let i = 0; i < 1000; i += 1) st.recordSummonStat(a, 'crystal', i < 4 ? 'mythic' : 'common');
    for (let i = 0; i < 1000; i += 1) st.recordSummonStat(b, 'crystal', i < 26 ? 'legendary' : 'common');
    const s = st.buildSummonStats({ a, b });
    assert.equal(s.crystal.pulls, 2000);
    assert.equal(s.crystal.mythic, 4);
    assert.equal(s.crystal.legendary, 26);
    assert.equal(s.crystal.mythicPct, 0.2);
    assert.equal(s.crystal.legendaryPct, 1.3);
  });

  it('считает, сколько игроков вообще призывали', () => {
    const a = player('a');
    st.recordSummonStat(a, 'crystal', 'common');
    const s = st.buildSummonStats({ a, b: player('b'), c: player('c') });
    assert.equal(s.players, 3);
    assert.equal(s.summoners, 1);
  });

  it('пустая база не даёт NaN в процентах', () => {
    const s = st.buildSummonStats({});
    assert.equal(s.crystal.pulls, 0);
    assert.equal(s.crystal.mythicPct, 0);
    assert.equal(s.gold.legendaryPct, 0);
  });

  it('мусор в карте игроков пропускается', () => {
    const s = st.buildSummonStats({ a: null, b: {}, c: player('c') });
    assert.equal(s.players, 1);
  });

  it('сводка честно подписана периодом — счётчики начались с 1.9.39', () => {
    // Без этой подписи первые дни цифры читаются как провал активности, а не
    // как молодой счётчик.
    assert.match(st.buildSummonStats({}).since, /1\.9\.39/);
  });
});
