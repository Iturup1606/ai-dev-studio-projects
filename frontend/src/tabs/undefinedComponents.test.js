// Ни один используемый компонент не должен быть «потерян» (1.9.40).
//
// РЕАЛЬНАЯ АВАРИЯ, из-за которой тест появился. При удалении тактики
// ультимейта из BattleTab кусок вырезался по диапазону «от комментария к
// следующей функции», и вместе с ней исчез DefenseSquadPicker — он стоял
// между ними. Разметка продолжала на него ссылаться.
//
// Почему это не поймали: сборка проходит (JSX со ссылкой на несуществующий
// идентификатор — ошибка ВРЕМЕНИ ВЫПОЛНЕНИЯ), тесты PvP-вкладку не рендерили,
// и поломка уехала на прод. Игроки увидели «Раздел временно недоступен».
//
// Проверка дешёвая и ловит весь класс: каждый <Компонент/> в исходнике должен
// быть либо объявлен в этом же файле, либо импортирован.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(DIR, '..');

/** Все .jsx исходники интерфейса. */
function jsxFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) jsxFiles(full, out);
    else if (entry.name.endsWith('.jsx') && !entry.name.includes('.test.')) out.push(full);
  }
  return out;
}

/** Имена, доступные в файле: объявления любого вида + импорты. */
function knownNames(src) {
  const names = new Set(['React', 'Suspense', 'Fragment']);
  const decl = String.raw`^\s*(?:export\s+)?(?:default\s+)?`;
  for (const m of src.matchAll(new RegExp(`${decl}function\\s+([A-Z]\\w*)`, 'gm'))) names.add(m[1]);
  // X = ..., включая lazy(), forwardRef(), memo(), стрелки и локальные `const Tag = as`
  for (const m of src.matchAll(new RegExp(`${decl}(?:const|let|var)\\s+([A-Z]\\w*)\\s*=`, 'gm'))) names.add(m[1]);
  for (const m of src.matchAll(new RegExp(`${decl}class\\s+([A-Z]\\w*)`, 'gm'))) names.add(m[1]);
  // Локальные привязки из деструктуризации, в т.ч. `.then(({ default: Stand }) => …)`.
  for (const m of src.matchAll(/(?::|\.\.\.)\s*([A-Z]\w*)\s*[},]/g)) names.add(m[1]);
  for (const m of src.matchAll(/import\s+(?:([\w*]+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from/g)) {
    if (m[1]) names.add(m[1].replace('*', '').trim());
    if (m[2]) for (const part of m[2].split(',')) names.add(part.trim().split(/\s+as\s+/).pop());
  }
  return names;
}

/** Компоненты, использованные в разметке (с большой буквы, без точки). */
function usedComponents(src) {
  const used = new Set();
  for (const m of src.matchAll(/<([A-Z]\w*)[\s/>]/g)) used.add(m[1]);
  return used;
}

describe('в разметке нет ссылок на несуществующие компоненты', () => {
  const files = jsxFiles(SRC);

  it('файлов интерфейса найдено достаточно — проверка не пустая', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  for (const file of files) {
    const rel = path.relative(SRC, file);
    it(`${rel}`, () => {
      const src = fs.readFileSync(file, 'utf8');
      const known = knownNames(src);
      const missing = [...usedComponents(src)].filter((name) => !known.has(name));
      expect(missing, `${rel}: компонент(ы) используются, но нигде не объявлены и не импортированы`).toEqual([]);
    });
  }
});
