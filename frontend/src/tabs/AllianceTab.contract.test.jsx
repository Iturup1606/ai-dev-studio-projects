/**
 * Альянс: контракт разделов (2.0.20).
 *
 * Раздел был единственным крупным без единого теста, при этом именно из него
 * чаще всего приходили жалобы (пропавшие экраны, «Раздел временно недоступен»).
 * Тест не рисует интерфейс — он сторожит то, что ломалось на практике: набор
 * разделов и защищённое чтение состояния гильдии, которого может не быть.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const src = fs.readFileSync(path.join(__dirname, 'AllianceTab.jsx'), 'utf8');

describe('Альянс: разделы', () => {
  it('все пять разделов на месте', () => {
    // Пропажа любого — это исчезнувший экран у игрока, а не косметика.
    expect(src).toMatch(/const SECTIONS = \['overview', 'development', 'battles', 'members', 'settings'\]/);
  });

  it('состояние босса читается защищённо — у альянса его может не быть', () => {
    // guild.boss появляется только после спавна; прямое обращение к полям
    // отсутствующего босса роняло экран целиком.
    const risky = (src.match(/guild\.boss\.[a-zA-Z]/g) || []).length;
    expect(risky).toBe(0);
    expect(src).toMatch(/guild\.boss\?\./);
  });

  it('вкладка боссов знает про время следующего спавна', () => {
    expect(src).toMatch(/alliance\.boss\./);
  });
});
