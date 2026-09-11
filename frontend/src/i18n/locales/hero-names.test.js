/**
 * Имена героев (heroName.<heroId>) — для КАЖДОГО героя каталога во всех трёх
 * словарях. Без ключа интерфейс падает на английское name из конфига, и
 * русский/китайский игрок видит английские имена.
 */
import { describe, it, expect } from 'vitest';
import ru from './ru';
import en from './en';
import zh from './zh';
import heroesConfig from '../../../../shared/heroes-config.json';
import { heroDisplayName } from '../../utils/heroName';

const CYRILLIC = /[А-Яа-яЁё]/;
const HEROES = heroesConfig.heroes;

describe('heroName: имена всех героев каталога в ru/en/zh', () => {
  it('каталог не пуст', () => {
    expect(HEROES.length).toBeGreaterThanOrEqual(54);
  });

  for (const [lang, dict] of [['ru', ru], ['en', en], ['zh', zh]]) {
    it(`${lang}: у каждого героя есть непустое имя`, () => {
      const missing = HEROES.filter((h) => typeof dict.heroName?.[h.heroId] !== 'string' || !dict.heroName[h.heroId].trim());
      expect(missing.map((h) => h.heroId)).toEqual([]);
    });
    it(`${lang}: в словаре нет имён героев, которых нет в каталоге`, () => {
      const ids = new Set(HEROES.map((h) => h.heroId));
      expect(Object.keys(dict.heroName || {}).filter((id) => !ids.has(id))).toEqual([]);
    });
  }

  it('en совпадает с каноническим name из конфига', () => {
    for (const h of HEROES) expect(en.heroName[h.heroId], h.heroId).toBe(h.name);
  });

  it('ru — кириллица, zh — без кириллицы и не английский', () => {
    for (const h of HEROES) {
      expect(ru.heroName[h.heroId], h.heroId).toMatch(CYRILLIC);
      expect(zh.heroName[h.heroId], h.heroId).not.toMatch(CYRILLIC);
      expect(zh.heroName[h.heroId], h.heroId).not.toMatch(/[A-Za-z]/);
    }
  });
});

describe('heroDisplayName', () => {
  const tOf = (dict) => (key) => key.split('.').reduce((a, p) => (a == null ? undefined : a[p]), dict) ?? key;

  it('переводит героя по templateId и heroId, фолбэк — name', () => {
    expect(heroDisplayName(tOf(ru), { templateId: 'ba_stormherald', name: 'Storm Herald' })).toBe('Вестник Бури');
    expect(heroDisplayName(tOf(zh), 'ba_stormherald')).toBe('风暴使者');
    expect(heroDisplayName(tOf(ru), { templateId: 'unknown_hero', name: 'Nameless' })).toBe('Nameless');
    expect(heroDisplayName(tOf(ru), null, 'X')).toBe('X');
  });

  it('явный nameKey юнита (монстр/босс) важнее heroName', () => {
    const t = tOf(ru);
    expect(heroDisplayName(t, { templateId: 'goblin', nameKey: 'monster.name.goblin', name: 'Goblin' })).toBe('Гоблин');
  });
});
