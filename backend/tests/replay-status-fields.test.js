const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');
const heroesConfig = require('../../shared/heroes-config.json');

// Аудит 2026-09-13 (владелец: «проверь в бою, накладывается ли щит, и чтоб навык,
// визуал и эффекты работали»). Бой накладывал всё верно, а реплей видел только
// statusApply: щит «всему отряду» — на одном герое из трёх, кровотечения и
// поджоги с ударов — никогда. Реплей теперь читает appliedStatuses и
// behaviorStatuses; эти тесты держат поля лога, из которых он рисует.
const byId = (id) => heroesConfig.heroes.find((h) => h.heroId === id);
const mk = (h, i) => ({
  name: h.name, templateId: h.heroId, role: h.combatRole, rarity: h.rarity, level: 40, formationSlot: i,
  stats: { str: 140, int: 140, sta: 90, agi: 70, acc: 120 }, maxHp: 40000,
  skills: h.skills.map((s) => ({ ...s, level: 5 })),
});

describe('поля лога для показа эффектов в реплее', () => {
  const A = ['ba_gaia', 'velvet_hellblade', 'ba_ocean'].map(byId).map(mk);
  const B = ['frostmourne_empress', 'grave_king_malachar', 'infernal_war_god'].map(byId).map(mk);
  const r = simulateBattle(A, B, null, { seed: 'replay-status-fields' });

  it('щит «Цветения жизни» записан на каждого живого союзника со своим targetId', () => {
    const casts = r.log.filter((e) => e.kind === 'buff' && e.attackerId && /gaia/.test(e.attackerId)
      && (e.appliedStatuses || []).some((s) => s.type === 'shield'));
    assert.ok(casts.length > 0, 'Гея ни разу не наложила щит');
    for (const e of casts) {
      const shields = e.appliedStatuses.filter((s) => s.type === 'shield');
      assert.ok(shields.length >= 2, `щит лёг на ${shields.length} союзника(ов) в раунде ${e.round}`);
      for (const s of shields) {
        assert.ok(s.targetId, 'у щита нет targetId — реплей не найдёт, кому его рисовать');
        assert.ok(s.duration > 0, 'у щита нет длительности');
      }
    }
  });

  it('дебаффы с ударов идут вместе с длительностями', () => {
    const hits = r.log.filter((e) => Array.isArray(e.behaviorStatuses) && e.behaviorStatuses.length);
    assert.ok(hits.length > 0, 'в бою не было дебаффов с ударов');
    for (const e of hits) {
      assert.ok(Array.isArray(e.behaviorDurations), 'нет behaviorDurations');
      assert.equal(e.behaviorDurations.length, e.behaviorStatuses.length);
      e.behaviorDurations.forEach((d) => assert.ok(d > 0, `длительность ${d}`));
    }
  });

  it('цена ульты в ярости есть у каждого героя (карточка HUD горит по ней)', () => {
    for (const u of [...r.teamAResult, ...r.teamBResult]) {
      assert.ok(u.rageCost >= 60 && u.rageCost <= 150, `${u.name}: rageCost ${u.rageCost}`);
    }
  });
});
