// 2.0.2: в журнал боёв арены пишутся составы обеих сторон — по ним экран
// истории рисует карточку отчёта. До этого запись знала только имя соперника и
// исход, и восстановить, кем бой выигран, было неоткуда.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { recordPvpAttack, TEAM_SNAPSHOT_SLOTS } = require('../pvp-history');

function hero(name, extra = {}) {
  return {
    name,
    templateId: `tpl_${name}`,
    rarity: 'epic',
    stars: 4,
    level: 30,
    power: 1000,
    ...extra,
  };
}

describe('история боёв арены — составы сторон', () => {
  it('обе стороны видят СВОЙ отряд как свой', () => {
    const attacker = { id: 'u_att', firstName: 'Атакующий' };
    const defender = { id: 'u_def', firstName: 'Защитник' };
    const attackerTeam = [hero('A1'), hero('A2')];
    const defenderTeam = [hero('D1'), hero('D2'), hero('D3')];

    recordPvpAttack(attacker, defender, {
      attackerWon: true,
      opponentName: 'Защитник',
      attackerTeam,
      defenderTeam,
    });

    const att = attacker.pvpLog[0];
    const def = defender.pvpLog[0];

    assert.deepEqual(att.myTeam.map((h) => h.name), ['A1', 'A2']);
    assert.deepEqual(att.foeTeam.map((h) => h.name), ['D1', 'D2', 'D3']);
    // У защитника стороны зеркальны: иначе экран показал бы чужой отряд как свой.
    assert.deepEqual(def.myTeam.map((h) => h.name), ['D1', 'D2', 'D3']);
    assert.deepEqual(def.foeTeam.map((h) => h.name), ['A1', 'A2']);
  });

  it('исход зеркален: победа атакующего — поражение защитника', () => {
    const attacker = { id: 'u_att' };
    const defender = { id: 'u_def', firstName: 'Защитник' };
    recordPvpAttack(attacker, defender, {
      attackerWon: true,
      attackerTeam: [hero('A1')],
      defenderTeam: [hero('D1')],
    });
    assert.equal(attacker.pvpLog[0].won, true);
    assert.equal(defender.pvpLog[0].won, false);
  });

  it('снимок хранит звёзды, редкость и силу — отчёт не меняется задним числом', () => {
    const attacker = { id: 'u_att' };
    const team = [hero('A1', { stars: 5, rarity: 'legendary', power: 4200 })];
    recordPvpAttack(attacker, null, { attackerWon: false, attackerTeam: team, defenderTeam: [hero('D1')] });

    const snap = attacker.pvpLog[0].myTeam[0];
    assert.equal(snap.stars, 5);
    assert.equal(snap.rarity, 'legendary');
    assert.equal(snap.power, 4200);

    // Герой прокачался после боя — запись в журнале обязана остаться прежней.
    team[0].stars = 6;
    team[0].power = 9999;
    assert.equal(attacker.pvpLog[0].myTeam[0].stars, 5);
    assert.equal(attacker.pvpLog[0].myTeam[0].power, 4200);
  });

  it('в снимок попадает не больше слотов, чем влезает в бой', () => {
    const attacker = { id: 'u_att' };
    const many = Array.from({ length: 6 }, (_, i) => hero(`A${i}`));
    recordPvpAttack(attacker, null, { attackerWon: true, attackerTeam: many, defenderTeam: [] });
    assert.equal(attacker.pvpLog[0].myTeam.length, TEAM_SNAPSHOT_SLOTS);
  });

  it('суммарная сила стороны считается по всему отряду', () => {
    const attacker = { id: 'u_att' };
    recordPvpAttack(attacker, null, {
      attackerWon: true,
      attackerTeam: [hero('A1', { power: 1500 }), hero('A2', { power: 2500 })],
      defenderTeam: [hero('D1', { power: 900 })],
    });
    assert.equal(attacker.pvpLog[0].myPower, 4000);
    assert.equal(attacker.pvpLog[0].foePower, 900);
  });

  it('бой с ботом не роняет запись — защитника просто нет', () => {
    const attacker = { id: 'u_att' };
    recordPvpAttack(attacker, null, {
      attackerWon: true,
      opponentName: 'Манекен',
      attackerTeam: [hero('A1')],
      defenderTeam: [hero('B1')],
    });
    assert.equal(attacker.pvpLog.length, 1);
    assert.equal(attacker.pvpLog[0].name, 'Манекен');
    assert.equal(attacker.pvpLog[0].foeTeam.length, 1);
  });
});

// Серия побед на экране итога боя. Считается по журналу, а не отдельным
// счётчиком — эти проверки стерегут именно то, что журнал остаётся источником.
describe('история боёв арены — серия побед', () => {
  const { pvpWinStreak } = require('../pvp-history');

  it('пустой журнал — серии нет', () => {
    assert.equal(pvpWinStreak({}), 0);
    assert.equal(pvpWinStreak(null), 0);
  });

  it('серия считает подряд идущие победы и обрывается на поражении', () => {
    const user = { pvpLog: [
      { won: true }, { won: true }, { won: false }, { won: true },
    ] };
    assert.equal(pvpWinStreak(user), 2, 'журнал новыми записями вперёд — считаем сверху');
  });

  it('удачная оборона входит в серию — для игрока это тоже победа на арене', () => {
    const user = { pvpLog: [{ dir: 'defense', won: true }, { dir: 'attack', won: true }] };
    assert.equal(pvpWinStreak(user), 2);
  });

  it('свежий бой попадает в серию сразу после записи в журнал', () => {
    const attacker = { id: 'u_att', pvpLog: [{ won: true }, { won: true }] };
    recordPvpAttack(attacker, null, {
      attackerWon: true,
      attackerTeam: [hero('A1')],
      defenderTeam: [hero('D1')],
    });
    assert.equal(pvpWinStreak(attacker), 3);
  });

  it('поражение обнуляет серию', () => {
    const attacker = { id: 'u_att', pvpLog: [{ won: true }, { won: true }] };
    recordPvpAttack(attacker, null, {
      attackerWon: false,
      attackerTeam: [hero('A1')],
      defenderTeam: [hero('D1')],
    });
    assert.equal(pvpWinStreak(attacker), 0);
  });
});
