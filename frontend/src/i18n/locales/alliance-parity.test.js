import { describe, it, expect } from 'vitest';
import ru from './ru';
import en from './en';
import zh from './zh';

/**
 * Паритет ключей alliance.* в трёх локалях (рестайл экранов альянса).
 *
 * Общий строгий паритет всего дерева уже сторожит locales-parity.test.js —
 * этот тест сужает фокус до поддерева alliance, чтобы правка экранов
 * (новые подписи сразу в трёх языках) падала с понятным списком ключей,
 * а не с общим diff'ом на весь словарь.
 */
function flattenKeys(obj, prefix = '', out = []) {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) flattenKeys(value, path, out);
    else out.push(path);
  }
  return out;
}

describe('locales · паритет alliance.* (ru = en = zh)', () => {
  const sets = {
    ru: new Set(flattenKeys(ru.alliance, 'alliance')),
    en: new Set(flattenKeys(en.alliance, 'alliance')),
    zh: new Set(flattenKeys(zh.alliance, 'alliance')),
  };

  for (const name of ['en', 'zh']) {
    it(`${name} содержит ровно те же ключи alliance.*, что ru`, () => {
      const missing = [...sets.ru].filter((k) => !sets[name].has(k));
      const extra = [...sets[name]].filter((k) => !sets.ru.has(k));
      expect({ missing, extra }).toEqual({ missing: [], extra: [] });
    });
  }

  it('новые ключи рестайла заполнены непустыми строками во всех локалях', () => {
    const fresh = ['frame.members', 'frame.development', 'frame.settings', 'dev.toLevel', 'settings.applications'];
    for (const [name, messages] of [['ru', ru], ['en', en], ['zh', zh]]) {
      for (const key of fresh) {
        const value = key.split('.').reduce((acc, part) => acc?.[part], messages.alliance);
        expect(typeof value, `${name}:alliance.${key}`).toBe('string');
        expect(value.length, `${name}:alliance.${key}`).toBeGreaterThan(0);
      }
    }
  });
});
