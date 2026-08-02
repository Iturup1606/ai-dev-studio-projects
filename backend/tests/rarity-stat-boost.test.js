// Подъём боевых характеристик по редкости (1.8.1, решение владельца):
// обычным +50%, легендарным +60%, мифическим +70%. ЗДОРОВЬЕ НЕ ТРОГАЕМ —
// за HP отвечает sta (heroMaxHp = sta*40 + 600), поэтому множитель идёт
// только на str/int/agi/acc.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

describe('множители редкости', () => {
  // 1.9.39: разрыв за редкость поднят (леги 1.6 → 1.95, мифики 1.7 → 2.26).
  // Прежние значения давали легендарке всего +6.7% над эпиком, и игроки
  // справедливо жаловались, что «легендарки слабее эпиков».
  it('заданы: леги 1.95, мифики 2.26, остальные 1.5', () => {
    assert.match(SRC, /RARITY_STAT_BOOST\s*=\s*\{\s*legendary:\s*1\.95,\s*mythic:\s*2\.26\s*\}/);
    assert.match(SRC, /RARITY_STAT_BOOST_DEFAULT\s*=\s*1\.5/);
  });

  it('sta НЕ умножается — HP остаётся прежним', () => {
    const idx = SRC.indexOf('function baseStatsAtLevel');
    const fn = SRC.slice(idx, idx + 900);
    assert.match(fn, /str:Math\.round\(b\.str\*mult\*boost\)/, 'атака поднята');
    assert.match(fn, /agi:Math\.round\(b\.agi\*mult\*boost\)/, 'скорость поднята');
    assert.match(fn, /acc:Math\.round\(b\.acc\*mult\*boost\)/, 'точность поднята');
    assert.match(fn, /sta:Math\.round\(b\.sta\*mult\)/, 'выносливость (HP) НЕ поднимается');
    assert.ok(!/sta:Math\.round\(b\.sta\*mult\*boost\)/.test(fn), 'sta не должна получать множитель');
  });

  it('разбор мощи использует тот же множитель — иначе он врёт игроку', () => {
    const idx = SRC.indexOf('function heroPowerParts');
    const fn = SRC.slice(idx, idx + 1800);
    assert.match(fn, /rarityStatBoost\(hero\)/, 'разбор берёт тот же множитель');
    assert.match(fn, /b\.str \* lvlM \* starM \* tierM \* rb/, 'атака в разборе с множителем');
    assert.match(fn, /b\.sta \* lvlM \* starM \* tierM\)/, 'sta в разборе без множителя');
  });
});
