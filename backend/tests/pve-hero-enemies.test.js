// Рядовые PvE-враги — герои battle-arena (2.1.x, решение владельца: «удали
// всех монстров, вместо монстров будут другие герои»). Монстрами остаются
// только боссы: супер-боссы этажей подземелья (boss_*) и четыре мировых босса.
//
// Тест держит контракт на трёх уровнях:
//   1. рядовой этаж подземелья и Карты собирается из героев новых пулов —
//      unitType 'hero', родные наборы навыков с behavior, слабость, спрайт
//      battle-arena;
//   2. боссовый этаж Карты по-прежнему отдаёт мирового босса-МОНСТРА со своим
//      артом и monster.*-ключами;
//   3. масштабные опоры (poolStatMean / mapArtScale / якоря) считаются от
//      новых пулов, а не от удалённого бестиария.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const m = require('../pve-monsters');
const HEROES_CFG = require('../../shared/heroes-config.json');

const HERO_BY_ID = new Map(HEROES_CFG.heroes.map((h) => [h.heroId, h]));
const EMPTY_USER = { heroes: [], battleTeam: [], buildings: {} };

const WORLD_BOSS_IDS = ['varkhan_world_devourer', 'morvella_blood_eclipse', 'tharos_abyssal_leviathan', 'gravemaw_colossus_prime'];

describe('пулы рядовых врагов — герои battle-arena', () => {
  it('пулы состоят из heroId каталога, старого бестиария в них нет', () => {
    const OLD_IDS = [
      'infernal_rift_demon', 'shadow_wolf', 'bloodwing_spider', 'blood_beast',
      'mire_hydra', 'bone_scorpion', 'void_jelly', 'cavern_maw',
      'skeleton-vanguard', 'graveyard-archer', 'crypt-reaper', 'bone-berserker',
      'ossuary-spearman', 'fallen-templar', 'bone-hexer', 'crypt-duelist', 'tomb-guardian',
    ];
    const pools = [...m.PVE_MONSTER_STANCES, ...m.UNDEAD_MONSTER_IDS];
    // Ростер подземелья 8 → 6 (2.1.x): ba_celestial/ba_magma убраны — их
    // AoE-наборы давали единственное непроходимое трио пула (см. комментарий
    // у PVE_MONSTER_STANCES в pve-monsters.js).
    assert.equal(m.PVE_MONSTER_STANCES.length, 6, 'пул подземелья — 6 героев');
    assert.equal(m.UNDEAD_MONSTER_IDS.length, 9, 'пул первой Карты — 9 героев');
    for (const id of pools) {
      assert.ok(HERO_BY_ID.has(id), `${id} не найден в heroes-config`);
      assert.ok(!OLD_IDS.includes(id), `${id} — удалённый монстр`);
    }
    for (const old of OLD_IDS) {
      assert.equal(m.MONSTER_BASE_STATS[old], undefined, `у удалённого ${old} осталась база`);
      assert.equal(m.MONSTER_DEFS[old], undefined, `у удалённого ${old} остался def`);
    }
  });

  it('базы пулов генерируются из hero.base: стихия/роль/редкость из шаблона', () => {
    for (const id of [...m.PVE_MONSTER_STANCES, ...m.UNDEAD_MONSTER_IDS]) {
      const tpl = HERO_BY_ID.get(id);
      const base = m.MONSTER_BASE_STATS[id];
      assert.ok(base, `${id}: нет базы`);
      assert.equal(base.element, tpl.backendElement, `${id}: стихия не из шаблона`);
      assert.equal(base.role, tpl.combatRole, `${id}: роль не из шаблона`);
      assert.equal(base.rarity, tpl.rarity, `${id}: редкость не из шаблона`);
      for (const k of ['str', 'int', 'sta', 'agi', 'acc']) {
        assert.ok(base[k] >= 1, `${id}.${k} должен быть ≥1`);
      }
    }
  });
});

describe('рядовой этаж подземелья строит врагов-героев', () => {
  const team = m.buildEnemyHeroTeam(EMPTY_USER, { type: 'pve', floor: 5, difficulty: 5 });

  it('трое, unitType hero, templateId из пула подземелья', () => {
    assert.equal(team.length, 3);
    for (const u of team) {
      assert.equal(u.unitType, 'hero', `${u.templateId}: не герой`);
      assert.ok(m.PVE_MONSTER_STANCES.includes(u.templateId), `${u.templateId} не из пула подземелья`);
      assert.equal(u.monsterId, undefined, 'у героя не должно быть monsterId');
    }
  });

  it('имя и спрайт — из шаблона героя (battle-arena)', () => {
    for (const u of team) {
      const tpl = HERO_BY_ID.get(u.templateId);
      assert.equal(u.name, tpl.name);
      assert.equal(u.image, tpl.battleSide || tpl.portrait);
      assert.match(u.image, /^\/images\/battle-arena\/heroes\//);
    }
  });

  it('навыки — родной набор героя с behavior', () => {
    for (const u of team) {
      const tpl = HERO_BY_ID.get(u.templateId);
      assert.equal(u.skills.length, tpl.skills.length, `${u.templateId}: набор навыков не из шаблона`);
      const withBehavior = u.skills.filter((s) => s.behavior && typeof s.behavior === 'object');
      assert.ok(withBehavior.length > 0, `${u.templateId}: ни один навык не несёт behavior`);
      for (const s of u.skills) {
        assert.ok(s.nameKey, `${u.templateId} skill ${s.slot}: нет nameKey`);
        assert.ok(s.level >= 0, `${u.templateId} skill ${s.slot}: уровень проставлен`);
      }
    }
  });

  it('у каждого врага есть слабость — явная из MONSTER_WEAKNESS', () => {
    for (const u of team) {
      assert.ok(u.weakTo, `${u.templateId}: нет слабости`);
      assert.equal(u.weakTo, m.MONSTER_WEAKNESS[u.templateId], `${u.templateId}: слабость не из явной таблицы`);
    }
    // Все 17 pool-героев покрыты явными слабостями (разнообразие см. в pve-monsters).
    for (const id of [...m.PVE_MONSTER_STANCES, ...m.UNDEAD_MONSTER_IDS]) {
      assert.ok(m.MONSTER_WEAKNESS[id], `${id}: нет явной слабости`);
    }
  });
});

describe('рядовой этаж Карты строит врагов-героев', () => {
  it('мир 1 — свой пул, миры 2–3 — пул подземелья, все unitType hero', () => {
    for (const [worldIdx, pool] of [[0, m.UNDEAD_MONSTER_IDS], [1, m.PVE_MONSTER_STANCES], [2, m.PVE_MONSTER_STANCES]]) {
      const team = m.buildEnemyHeroTeam(EMPTY_USER, {
        type: 'map', worldIdx, stageIdx: 3, difficulty: worldIdx * 10 + 4, enemyArt: m.mapWorldArt(worldIdx),
      });
      assert.equal(team.length, 3);
      for (const u of team) {
        assert.equal(u.unitType, 'hero', `мир ${worldIdx + 1}: ${u.templateId} не герой`);
        assert.ok(pool.includes(u.templateId), `мир ${worldIdx + 1}: ${u.templateId} не из своего пула`);
        assert.ok(u.weakTo, `${u.templateId}: нет слабости`);
      }
    }
  });
});

describe('боссовый этаж Карты — мировой босс-монстр', () => {
  it('10-й этаж отдаёт монстра со своим артом и monster.*-ключами', () => {
    for (const w of [0, 1, 2]) {
      const team = m.buildEnemyHeroTeam(EMPTY_USER, {
        type: 'map', worldIdx: w, stageIdx: 9, difficulty: w * 10 + 10,
        isBoss: true, enemyArt: m.mapWorldArt(w), forceMonsterId: m.mapWorldBossId(w),
      });
      const boss = team[0];
      assert.equal(boss.templateId, m.mapWorldBossId(w));
      assert.ok(WORLD_BOSS_IDS.includes(boss.templateId));
      assert.equal(boss.unitType, 'monster', 'мировой босс должен остаться монстром');
      assert.equal(boss.monsterId, m.mapWorldBossId(w));
      assert.match(boss.image, /^\/images\/monsters\/battle-stance\//, 'арт мирового босса не трогаем');
      assert.ok(boss.nameKey?.startsWith('monster.name.'), 'у босса monster.*-ключ имени');
      assert.ok(boss.skills.every((s) => s.nameKey?.startsWith('monster.skill.')), 'у босса monster.*-ключи навыков');
      assert.ok(boss.isBoss);
      // Миньоны рядом с боссом — герои своего пула.
      for (const minion of team.slice(1)) {
        assert.equal(minion.unitType, 'hero', 'миньон мирового босса — герой battle-arena');
      }
    }
  });

  it('все четыре мировых босса сохранили базу, def, слабость и type mods', () => {
    for (const id of WORLD_BOSS_IDS) {
      assert.ok(m.MONSTER_BASE_STATS[id], `${id}: потеряна база`);
      assert.ok(m.MONSTER_DEFS[id]?.name, `${id}: потерян def`);
      assert.ok(m.MONSTER_WEAKNESS[id], `${id}: потеряна слабость`);
      assert.ok(m.getMonsterTypeMods(id).damageMult > 1 || m.getMonsterTypeMods(id).hpMult > 1, `${id}: потеряны type mods`);
    }
  });
});

describe('масштабные опоры считаются от новых пулов', () => {
  it('poolStatMean / якоря / mapArtScale', () => {
    // Якорь Карты — средний стат приведённого пула первой Карты (~10.6).
    assert.ok(Math.abs(m.poolStatMean(m.UNDEAD_MONSTER_IDS) - m.MAP_HERO_POOL_ANCHOR_MEAN) < 0.2);
    assert.ok(Math.abs(m.MAP_STAT_ANCHOR - m.poolStatMean(m.UNDEAD_MONSTER_IDS)) < 1e-9);
    // Пул подземелья приведён к своему якорю (~15.8) — базы героев battle-arena
    // сырьём ломали коридор входа (см. dungeon-lowfloor).
    assert.ok(Math.abs(m.poolStatMean(m.PVE_MONSTER_STANCES) - m.DUNGEON_HERO_POOL_ANCHOR_MEAN) < 0.2);
    assert.ok(m.DUNGEON_HERO_POOL_BASE_SCALE < 1, 'сырая база героев крупнее якоря — шкала ужимает');
    // mapArtScale: пул Карты как есть, герой подземелья — к среднему стату Карты,
    // мировой босс — как есть.
    assert.equal(m.mapArtScale(m.UNDEAD_MONSTER_IDS[0]), 1);
    assert.ok(m.mapArtScale(m.PVE_MONSTER_STANCES[0]) < 1);
    for (const id of WORLD_BOSS_IDS) assert.equal(m.mapArtScale(id), 1);
  });
});
