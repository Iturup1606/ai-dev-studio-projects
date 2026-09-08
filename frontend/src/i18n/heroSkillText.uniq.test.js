// Жалоба владельца: «игроки говорят, что все навыки как будто одинаковые» и
// затем прямо — «описания у каждого сделай свои».
//
// Тексты генерились по одному шаблону: «Наносит N% урона одному врагу»,
// «Наносит N% урона всем врагам». Отличалось только число, и 57 описаний
// совпадали дословно. Здесь сторожим, что каждое описание своё.
import { describe, it, expect } from 'vitest';
import ru from './locales/ru.js';
import cfg from '../../../shared/heroes-config.json';

const entries = [];
for (const hero of cfg.heroes) {
  const block = ru.heroSkill?.[hero.heroId];
  if (!block) continue;
  for (const s of hero.skills || []) {
    const row = block[s.slot];
    if (row) entries.push({ hero: hero.heroId, slot: s.slot, ...row });
  }
}

describe('описания навыков', () => {
  it('есть у каждого навыка каждого героя', () => {
    expect(entries.length).toBe(cfg.heroes.reduce((n, h) => n + (h.skills || []).length, 0));
    for (const e of entries) {
      expect(e.desc, `${e.hero}/${e.slot}`).toBeTruthy();
      expect(e.name, `${e.hero}/${e.slot}`).toBeTruthy();
    }
  });

  it('ни одно описание не повторяется', () => {
    const seen = new Map();
    for (const e of entries) {
      const prev = seen.get(e.desc);
      expect(prev, `${e.hero}/${e.slot} повторяет ${prev?.hero}/${prev?.slot}: «${e.desc}»`).toBeUndefined();
      seen.set(e.desc, e);
    }
  });

  it('в описаниях нет чисел — они живут в чипах и не устаревают', () => {
    // Проценты урона и лечения считает skillStatChips по конфигу. Вписанные в
    // текст числа разъезжались бы с балансом при первой же правке — ровно та
    // болезнь, от которой лечили HP-вес снаряжения и потолок навыков.
    for (const e of entries) {
      expect(/\d/.test(e.desc), `${e.hero}/${e.slot}: «${e.desc}»`).toBe(false);
    }
  });

  it('пассивка и её слот описаны одинаково — это одна и та же способность', () => {
    for (const hero of cfg.heroes) {
      const block = ru.heroSkill?.[hero.heroId];
      if (!block?.passive || !block[4]) continue;
      expect(block.passive.desc, hero.heroId).toBe(block[4].desc);
    }
  });
});
