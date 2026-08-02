// 1.6.0: heroPower «флапал», пока боевой отряд копал шахту — снапшот мощи
// строился через requireServerBattleTeam (проверка requireSquadNotMining) и
// при копании падал в фолбэк на старую формулу (другое число на главной/арене).
// Мощь ≠ доступность: buildBattleTeamSnapshot обязан считать ПЕРВЫЙ (боевой)
// отряд со всеми бонусами независимо от шахты и без резерва.
// server.js не экспортирует эти функции — контракт по исходнику (как
// chest-rewards.test.js).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');
const start = src.indexOf('function buildBattleTeamSnapshot');
const end = src.indexOf('function rollChestRewards');
const chunk = src.slice(start, end);

describe('контракт server.js: buildBattleTeamSnapshot — мощь ≠ доступность', () => {
  it('функция найдена', () => {
    assert.ok(start >= 0, 'buildBattleTeamSnapshot не найден');
    assert.ok(end > start, 'границы среза корректны');
  });

  it('НЕ зависит от requireSquadNotMining (шахта не влияет на мощь)', () => {
    assert.ok(!chunk.includes('requireSquadNotMining('), 'снапшот снова зависит от шахты');
  });

  it('НЕ строится через requireServerBattleTeam (там проверка шахты)', () => {
    assert.ok(!chunk.includes('requireServerBattleTeam('), 'снапшот снова идёт через боевой гейт');
  });

  it('отряд — ПЕРВЫЙ боевой (resolveBattleTeamUids), резерв не входит', () => {
    assert.ok(chunk.includes('resolveBattleTeamUids(user)'), 'отряд берётся из resolveBattleTeamUids');
    // 1.9.40: фильтр по коллекции заменён на orderByFormation — герои идут В
    // ПОРЯДКЕ СЛОТОВ игрока, а не в порядке коллекции. Прежний filter терял
    // расстановку по дороге в бой, из-за чего строй был декорацией. Отбор по
    // uid боевого отряда при этом сохраняется: orderByFormation берёт ровно
    // heroUids и ничего сверх них.
    assert.ok(chunk.includes('orderByFormation(user.heroes, heroUids)'), 'снапшот не уважает строй игрока');
  });

  it('бонусы применяются: здания/исследования, экипировка, витрина, крафт, синергия', () => {
    for (const fn of ['applyBuildingCombatBonus', 'applyEquipmentToTeam', 'applyDisplayBonus', 'applyCraftedBuffsToTeam', 'applySquadSynergy']) {
      assert.ok(chunk.includes(fn), `в снапшоте нет ${fn}`);
    }
  });

  it('ошибка «отряд не собран» сохранена (BATTLE_TEAM_EMPTY)', () => {
    assert.ok(chunk.includes('BATTLE_TEAM_EMPTY'), 'контракт ошибки пустого отряда сломан');
  });

  it('heroPower использует снапшот как основной источник (фолбэк только на ошибку)', () => {
    const hpStart = src.indexOf('function heroPower(user)');
    const hpChunk = src.slice(hpStart, hpStart + 900);
    assert.ok(hpChunk.includes('buildBattleTeamSnapshot(user'), 'heroPower не использует снапшот');
    assert.ok(hpChunk.includes('snap.power.final'), 'heroPower не берёт final-мощь отряда');
  });
});
