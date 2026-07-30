// Цветные комплекты и качество ролла на клиенте (1.9.0).
//
// Фронт только показывает, но таблицы обязаны совпадать с backend/gear-sets.js:
// если проценты разъедутся, игрок увидит одно, а в бою получит другое.
import { describe, it, expect } from 'vitest';
import { activeGearSets, gearSetProgress, setBonusPct, SET_BONUS_PCT, COLOR_META } from './gearSets';
import { rollQuality, resolveEquipRoll } from './equipRollDisplay';
import CATALOG from '../data/equipment.json';

const item = (id) => CATALOG.find((r) => r.id === id);

describe('комплекты по цвету', () => {
  it('в каталоге у каждого предмета есть цвет из трёх', () => {
    for (const r of CATALOG) expect(COLOR_META[r.color], `${r.id}: ${r.color}`).toBeTruthy();
  });

  it('одна вещь бонуса не даёт, две золотые легендарки — +3% к HP/DEF', () => {
    expect(activeGearSets([item('godslayer')])).toEqual([]);
    const sets = activeGearSets([item('godslayer'), item('titan_plate')]);
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({ color: 'gold', pieces: 2, pct: 3 });
    expect(sets[0].stats).toEqual(['hp', 'def']);
  });

  it('эпик и легенда никогда не дают одинаковый процент', () => {
    for (let n = 2; n <= 5; n += 1) {
      expect(setBonusPct('epic', n)).not.toBe(setBonusPct('legendary', n));
    }
  });

  it('таблица процентов совпадает с серверной (значения зашиты в обоих файлах)', () => {
    expect(SET_BONUS_PCT.legendary).toEqual([3, 5, 8, 12]);
    expect(SET_BONUS_PCT.epic).toEqual([2, 4, 6, 9]);
    expect(SET_BONUS_PCT.rare).toEqual([2, 3, 5, 7]);
    expect(SET_BONUS_PCT.common).toEqual([1, 2, 3, 4]);
  });

  it('прогресс показывает, что даст следующий предмет цвета', () => {
    const rows = gearSetProgress([item('godslayer')]);
    expect(rows[0]).toMatchObject({ color: 'gold', pieces: 1, pct: 0, nextPct: 3 });
  });

  it('разные цвета и разные редкости не смешиваются', () => {
    expect(activeGearSets([item('godslayer'), item('phoenix_mail')])).toEqual([]);
    expect(activeGearSets([item('godslayer'), item('dragon_fang')])).toEqual([]);
  });
});

describe('качество выпавших характеристик', () => {
  it('низ диапазона — жёлтый, середина — зелёный, верх — красный', () => {
    expect(rollQuality(105, 100, 150)).toBe('low');
    expect(rollQuality(125, 100, 150)).toBe('mid');
    expect(rollQuality(145, 100, 150)).toBe('high');
  });

  it('свойства ролла получают quality для раскраски', () => {
    const roll = {
      props: [
        { key: 'atk', label: 'Атака', value: 148, min: 100, max: 150 },
        { key: 'hp', label: 'Здоровье', value: 102, min: 100, max: 150 },
      ],
    };
    const r = resolveEquipRoll(roll, { rarity: 'epic' });
    expect(r.props.map((p) => p.quality)).toEqual(['high', 'low']);
  });

  it('старые предметы без диапазона не ломают карточку', () => {
    const r = resolveEquipRoll({ props: [{ key: 'atk', label: 'Атака', value: 50 }] }, {});
    expect(r.props[0].quality).toBeNull();
  });
});

// Кэш арта снаряжения: раздача отдаёт картинки с `immutable, max-age=1y`,
// поэтому при замене арта ОБЯЗАН меняться ?v — иначе игроки, заходившие
// раньше, продолжают видеть старые иконки (именно так и случилось на 1.9.0).
describe('версия арта снаряжения', () => {
  it('все ссылки на снаряжение несут версию арта, а не общую', async () => {
    const { equipAsset, EQUIP_IMG_VER, ASSET_VER } = await import('./imageAssets');
    const { equipImageSrc } = await import('./backpackItems');
    expect(EQUIP_IMG_VER).not.toBe(ASSET_VER);
    for (const src of [
      equipAsset('doom_blade'),
      equipAsset({ id: 'doom_blade', image: '/images/equipment/doom_blade.webp' }),
      equipAsset(null),
      equipImageSrc({ id: 'titan_plate', image: '/images/equipment/titan_plate.webp' }),
    ]) {
      expect(src).toContain(`?v=${EQUIP_IMG_VER}`);
    }
  });
});
