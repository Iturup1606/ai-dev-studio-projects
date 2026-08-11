// 2.0.4 (просьба игроков): «хотелось бы видеть инфо о боссе до того, как он
// появится, — уязвим ли он к магам или лучникам, какие у него навыки».
//
// Главный риск такого экрана — расхождение с боем: досье обещает одно, а
// движок считает другое. Поэтому проценты здесь сверяются с боевыми
// константами combat-engine, а не с числами, вбитыми в вёрстку.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const wb = require('../world-boss');

describe('досье мирового босса', () => {
  it('у каждого босса ротации есть слабость, класс и стихия', () => {
    for (const boss of wb.WORLD_BOSSES) {
      const d = wb.bossDossier(boss);
      assert.ok(d.weakTo, `${boss.id}: не задана слабость`);
      assert.ok(d.role, `${boss.id}: не задан класс`);
      assert.ok(d.element, `${boss.id}: не задана стихия`);
    }
  });

  it('проценты слабости и кольца контр совпадают с боевыми константами', () => {
    const engine = fs.readFileSync(path.join(__dirname, '..', 'combat-engine.js'), 'utf8');
    const weakness = Number(/MONSTER_WEAKNESS_BONUS = ([\d.]+)/.exec(engine)[1]);
    const counter = Number(/ROLE_COUNTER_BONUS = ([\d.]+)/.exec(engine)[1]);
    const d = wb.bossDossier(wb.WORLD_BOSSES[0]);
    assert.equal(d.weakToBonusPct, Math.round((weakness - 1) * 100), 'слабость на экране ≠ слабость в бою');
    assert.equal(d.counterBonusPct, Math.round((counter - 1) * 100), 'кольцо контр на экране ≠ в бою');
  });

  it('кто контрит босса — считается по тому же кольцу, что и в бою', () => {
    const engine = fs.readFileSync(path.join(__dirname, '..', 'combat-engine.js'), 'utf8');
    const ring = eval(`(${/const ROLE_COUNTER = (\{[^}]*\})/.exec(engine)[1]})`);
    for (const boss of wb.WORLD_BOSSES) {
      const d = wb.bossDossier(boss);
      // Кого босс бьёт больнее сам.
      assert.equal(d.strongAgainst, ring[boss.role], `${boss.id}: неверная сильная сторона`);
      // Кто контрит босса (если это не совпадает со слабостью).
      const expected = Object.keys(ring).find((r) => ring[r] === boss.role);
      if (expected && expected !== boss.weakTo) {
        assert.equal(d.counteredBy, expected, `${boss.id}: неверный контрящий класс`);
      }
    }
  });

  it('досье описывает боевую копию: убить нельзя', () => {
    const d = wb.bossDossier(wb.WORLD_BOSSES[0]);
    assert.ok(d.traits.includes('unkillable'));
  });

  it('расписание вперёд повторяет ротацию по дню года', () => {
    const now = Date.UTC(2026, 7, 11, 12);
    const next = wb.upcomingBosses(now, 3);
    assert.equal(next.length, 3);
    next.forEach((row, i) => {
      const at = now + (i + 1) * 86400000;
      assert.equal(row.id, wb.bossForDate(at).id, 'кто выйдет завтра — тот же, кого выберет сам движок');
      assert.equal(row.date, new Date(at).toISOString().slice(0, 10));
    });
  });

  it('досье едет в публичном ответе — экран не ходит за ним отдельно', () => {
    const state = { current: { bossId: wb.WORLD_BOSSES[0].id, hp: 10, maxHp: 100, damage: {}, best: {}, claimed: {} } };
    const pub = wb.publicWorldBoss(state, 'u1', Date.now(), { teamPower: 1000 });
    assert.ok(pub.boss.dossier, 'досье должно быть в ответе state');
    assert.equal(pub.boss.dossier.weakTo, wb.WORLD_BOSSES[0].weakTo);
    assert.equal(pub.upcoming.length, 3);
  });
});

// 2.0.5: боссам выданы навыки. Набор сознательно ограничен — правила описаны
// у BOSS_SKILLS в world-boss.js, и эти проверки не дают их тихо нарушить.
describe('навыки мировых боссов', () => {
  it('у каждого босса есть свой набор', () => {
    for (const boss of wb.WORLD_BOSSES) {
      assert.ok((boss.skills || []).length >= 2, `${boss.id}: навыков нет`);
    }
  });

  it('ни у одного босса нет станов, заморозок и молчания', () => {
    // Пропуск хода — лотерея выживания: владелец убрал её из удара босса
    // намеренно (BOSS_ATTACK_SCALE, 1.9.81). Через навыки она возвращаться
    // не должна.
    for (const boss of wb.WORLD_BOSSES) {
      for (const sk of boss.skills || []) {
        const b = sk.behavior || {};
        assert.ok(!b.stun && !b.freeze && !b.silence,
          `${boss.id} · ${sk.name}: контроль с пропуском хода запрещён`);
      }
    }
  });

  it('нет навыка в слоте ярости — она уходит в прежний «Прорыв ярости»', () => {
    // Замер показал: любая ульта на месте слота 4 двигает урон игроков на
    // десятки процентов, причём по-разному у слабых и развитых отрядов.
    for (const boss of wb.WORLD_BOSSES) {
      assert.ok(!(boss.skills || []).some((s) => s.slot === 4),
        `${boss.id}: слот 4 меняет профиль урона босса`);
    }
  });

  it('урон навыков не превышает обычную атаку', () => {
    for (const boss of wb.WORLD_BOSSES) {
      for (const sk of boss.skills || []) {
        assert.ok((sk.damagePct || 0) <= 100,
          `${boss.id} · ${sk.name}: ${sk.damagePct}% — навык сильнее обычного удара`);
      }
    }
  });

  it('навыки едут в досье — игрок видит их до боя', () => {
    const d = wb.bossDossier(wb.WORLD_BOSSES[0]);
    assert.ok(d.skills.length >= 2);
    assert.ok(d.skills[0].name && d.skills[0].desc);
    assert.ok(Array.isArray(d.skills[0].tags));
  });
});
