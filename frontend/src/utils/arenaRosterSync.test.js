// Ростер арены (public/arena/heroes.js) обязан повторять серверный каталог
// навыков (shared/heroes-config.json): бой считает сервер, арена лишь
// проигрывает лог и ищет способность по skillName. Раньше у 38 из 54 героев
// второй навык на арене был чужим — реплей играл не ту анимацию, подсказки
// показывали несуществующие проценты и статусы. Чинится генератором:
//   node scripts/sync-arena-roster.mjs
import fs from 'fs';
import path from 'path';
import { describe, it, expect } from 'vitest';
import { ROSTER } from '../../public/arena/heroes.js';
import idMap from '../data/arenaIdMap.json';

const cfg = JSON.parse(fs.readFileSync(path.join(process.cwd(), '..', 'shared', 'heroes-config.json'), 'utf8'));
const byId = new Map(ROSTER.map((h) => [h.id, h]));
const arenaIdOf = (heroId) => idMap[heroId] || String(heroId || '').replace(/^ba_/, '');
const activesOf = (hero) => [...(hero.skills || [])]
  .sort((a, b) => a.slot - b.slot)
  .filter((s) => !(s.behavior && s.behavior.passive));

// Статусы по врагу с ударного навыка — имена движка арены (mapServerStatus).
function expectedHitStatuses(b) {
  const s = new Set();
  if (b.stun) s.add('stun');
  if (b.freeze) s.add('frozen');
  if (b.slow) s.add('slow');
  if (b.silence) s.add('silence');
  if (b.blind) s.add('blind');
  if (b.burn) s.add('burn');
  if (b.bleed) s.add('bleed');
  if (b.curseOnHit) s.add('curse');
  if (b.wither || b.antiHeal) s.add('wither');
  if (b.expose || b.mark) s.add('expose');
  return s;
}
function expectedAllyStatuses(b) {
  const s = new Set();
  if (b.buffAtk || b.buffCrit) s.add('buff');
  if (b.buffEvasion) s.add('evasion');
  if (b.haste) s.add('haste');
  if (b.regen) s.add('regen');
  if (b.fortify) s.add('fortify');
  if (b.immune) s.add('immune');
  if (b.vamp) s.add('vamp');
  if (b.reflect) s.add('thorns');
  return s;
}
const sorted = (set) => [...set].sort();

describe('ростер арены = серверный каталог навыков', () => {
  it('у каждого героя каталога есть боец арены с 3 способностями, ульта — третья', () => {
    expect(cfg.heroes.length).toBeGreaterThanOrEqual(54);
    for (const hero of cfg.heroes) {
      const h = byId.get(arenaIdOf(hero.heroId));
      expect(h, hero.heroId).toBeTruthy();
      expect(h.abilities, hero.heroId).toHaveLength(3);
      expect(h.abilities[2].ult, `${hero.heroId}: ульта`).toBe(true);
      expect(activesOf(hero), hero.heroId).toHaveLength(3);
    }
  });

  it('имена в порядке слотов, КД и пассивка совпадают', () => {
    for (const hero of cfg.heroes) {
      const h = byId.get(arenaIdOf(hero.heroId));
      const actives = activesOf(hero);
      expect(h.abilities.map((a) => a.name), hero.heroId).toEqual(actives.map((s) => s.name));
      expect(h.abilities.map((a) => a.cd), `${hero.heroId}: КД`).toEqual(actives.map((s) => Number(s.cooldown)));
      if (hero.passive && hero.passive.name) expect(h.passive.name, `${hero.heroId}: пассивка`).toBe(hero.passive.name);
    }
  });

  it('урон, форма цели и статусы — как у сервера', () => {
    for (const hero of cfg.heroes) {
      const h = byId.get(arenaIdOf(hero.heroId));
      activesOf(hero).forEach((s, i) => {
        const a = h.abilities[i];
        const b = s.behavior || {};
        const tag = `${hero.heroId} «${s.name}»`;
        const onHit = a.onHit || [];
        // сервер накладывает статусы навыка без броска шанса
        expect(onHit.filter((e) => e.chance != null), `${tag}: шанс статуса`).toEqual([]);
        if (Number(s.damagePct) > 0) {
          expect(a.mult, `${tag}: множитель`).toBeCloseTo(Number(s.damagePct) / 100, 2);
          const shape = b.aoe ? 'all' : (b.splash ? 'two' : (b.preferLowHp ? 'lowest' : 'one'));
          expect(a.target, `${tag}: цель`).toBe(shape);
          expect(sorted(new Set(onHit.filter((e) => !e.self).map((e) => e.st))), `${tag}: статусы`)
            .toEqual(sorted(expectedHitStatuses(b)));
          expect(a.execute, `${tag}: казнь`).toBeUndefined();
        } else {
          expect(a.mult, `${tag}: без урона`).toBe(0);
          expect(['self', 'allyLow', 'allyTwo', 'allyAll'], `${tag}: цель`).toContain(a.target);
          if (b.teamHeal) expect(a.target, `${tag}: командный`).toBe('allyAll');
          expect(sorted(new Set(onHit.filter((e) => !e.self).map((e) => e.st))), `${tag}: статусы`)
            .toEqual(sorted(expectedAllyStatuses(b)));
          expect(!!a.cleanse, `${tag}: очищение`).toBe(!!b.cleanse);
          expect(!!a.shield, `${tag}: щит`).toBe(!!(b.shield || b.buffDef));
          expect(onHit.some((e) => e.st === 'taunt' && e.self), `${tag}: провокация`).toBe(!!b.taunt);
          if (Number(s.healPct) > 0) expect(a.heal, `${tag}: лечение`).toBeCloseTo(Number(s.healPct) / 100, 2);
          else expect(a.heal, `${tag}: лечение`).toBeUndefined();
          expect(a.revive || 0, `${tag}: воскрешение`).toBe(Number(b.revive) || 0);
        }
      });
    }
  });
});
