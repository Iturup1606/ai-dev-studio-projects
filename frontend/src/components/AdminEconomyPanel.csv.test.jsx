import { describe, it, expect } from 'vitest';

/**
 * Аудит 2-7: CSV formula injection. Выгрузки админки (CSV-кнопки) попадают в
 * Excel на машине владельца. Ник или текст игрока, начинающийся с = + - @ или
 * табуляции, Excel выполняет как формулу — это выполнение чужого кода у админа.
 * Защита: префикс ' перед таким значением. Остальное экранирование (кавычки,
 * разделитель ';', переводы строк) обязано остаться как было.
 */
import { csvEscape } from './AdminEconomyPanel';

describe('csvEscape — защита от формульной инъекции (аудит 2-7)', () => {
  it('экранирует опасные префиксы = + - @ и табуляцию', () => {
    expect(csvEscape('=1+1')).toBe("'=1+1");
    expect(csvEscape('=HYPERLINK("http://evil","x")')).toBe('"\'=HYPERLINK(""http://evil"",""x"")"');
    expect(csvEscape('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(csvEscape('-10')).toBe("'-10");
    expect(csvEscape('@cmd /c calc')).toBe("'@cmd /c calc");
    expect(csvEscape('\tcmd')).toBe("'\tcmd");
  });

  it('не трогает обычные значения', () => {
    expect(csvEscape('Иван')).toBe('Иван');
    expect(csvEscape(123)).toBe('123');
    expect(csvEscape(0)).toBe('0');
    expect(csvEscape('abc-def')).toBe('abc-def'); // дефис не в начале — не формула
    expect(csvEscape('a = b')).toBe('a = b'); // '=' не в начале
  });

  it('null/undefined — пустая строка, объекты — JSON (как раньше)', () => {
    expect(csvEscape(null)).toBe('');
    expect(csvEscape(undefined)).toBe('');
    expect(csvEscape({ a: 1 })).toBe('"{""a"":1}"'); // JSON содержит кавычки → оборачивается
  });

  it('кавычки, разделитель и перевод строки — оборачивание с удвоением (как раньше)', () => {
    expect(csvEscape('a;b')).toBe('"a;b"');
    expect(csvEscape('сказал "привет"')).toBe('"сказал ""привет"""');
    expect(csvEscape('первая\nвторая')).toBe('"первая\nвторая"');
  });

  it('опасный префикс + разделитель: сначала префикс, потом оборачивание', () => {
    expect(csvEscape('=a;b')).toBe('"\'=a;b"');
  });
});
