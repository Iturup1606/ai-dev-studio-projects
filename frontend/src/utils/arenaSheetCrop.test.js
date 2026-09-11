// Обрезанные боевые листы героев (scripts/crop-battle-sheets.py): описание crop
// в arena/heroes.js обязано совпадать с реальным размером картинки, иначе
// движок нарежет кадры со сдвигом. Ловит и переимпорт полного листа без
// сброса crop.
import fs from 'fs';
import path from 'path';
import { describe, it, expect } from 'vitest';
import { ROSTER } from '../../public/arena/heroes.js';
import { sheetGeom, frameDrawRect } from '../../public/arena/sheet-geom.js';

const ARENA = path.join(process.cwd(), 'public', 'arena');

function webpSize(file) {
  const b = fs.readFileSync(file);
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (kind === 'VP8L') {
    const bits = b.readUInt32LE(21);
    return { w: 1 + (bits & 0x3fff), h: 1 + ((bits >> 14) & 0x3fff) };
  }
  if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  throw new Error(`${file}: не WebP`);
}

const sheets = ROSTER.flatMap((h) => Object.entries(h.sheets || {}).map(([kind, s]) => ({ id: h.id, kind, s })));

describe('обрезанные листы arena/assets/norm', () => {
  it('у каждого листа героя есть crop и исходный размер кадра', () => {
    expect(sheets.length).toBeGreaterThan(100);
    for (const { id, kind, s } of sheets) {
      expect(s.crop, `${id}.${kind}`).toHaveLength(4);
      const [ox, oy, cw, ch] = s.crop;
      expect(ox >= 0 && oy >= 0 && cw > 0 && ch > 0, `${id}.${kind}`).toBe(true);
      expect(ox + cw <= s.frameW && oy + ch <= s.frameH, `${id}.${kind}`).toBe(true);
    }
  });

  it('размер картинки = cols×rows ячеек обрезки', () => {
    for (const { id, kind, s } of sheets) {
      const { w, h } = webpSize(path.join(ARENA, s.src));
      expect([w, h], `${id}.${kind} ${s.src}`).toEqual([s.cols * s.crop[2], s.rows * s.crop[3]]);
    }
  });

  it('без crop — ровно прежний вызов drawImage (эффекты, перекрашенные канвасы)', () => {
    const sheet = { cols: 5, rows: 5, frames: 25 };
    const img = { width: 2000, height: 2000 };
    expect(sheetGeom(sheet, img)).toEqual({ fw: 400, fh: 400, ox: 0, oy: 0, cw: 400, ch: 400 });
    const f = 7, cx = (f % 5) * 400, cy = Math.floor(f / 5) * 400;
    expect(frameDrawRect(sheet, img, f, 0.5, -10, -20, 300, 300)).toEqual([cx + 0.5, cy + 0.5, 399, 399, -10, -20, 300, 300]);
    expect(frameDrawRect(sheet, img, f, 1, -50, -50, 100, 100)).toEqual([cx + 1, cy + 1, 398, 398, -50, -50, 100, 100]);
  });

  it('точка кадра попадает в тот же пиксель экрана, что и у полного листа', () => {
    const s = { cols: 5, rows: 5, frames: 25, crop: [61, 12, 250, 380], frameW: 400, frameH: 400 };
    const img = { width: 1250, height: 1900 };
    const [dx, dy, dw, dh] = [-150.5, -310.25, 301, 301];
    const f = 13;
    const r = frameDrawRect(s, img, f, 0.5, dx, dy, dw, dh);
    // полный кадр: точка u кадра → dx + (u - 0.5) * dw / 399
    const screenX = (u) => dx + (u - 0.5) * dw / 399;
    const screenY = (v) => dy + (v - 0.5) * dh / 399;
    // ячейка: левый край источника = точка кадра ox + 0.5, правый = ox + cw - 0.5
    expect(r[0]).toBe((f % 5) * 250 + 0.5);
    expect(r[1]).toBe(Math.floor(f / 5) * 380 + 0.5);
    expect(r[4]).toBeCloseTo(screenX(61 + 0.5), 9);
    expect(r[5]).toBeCloseTo(screenY(12 + 0.5), 9);
    expect(r[4] + r[6]).toBeCloseTo(screenX(61 + 250 - 0.5), 9);
    expect(r[5] + r[7]).toBeCloseTo(screenY(12 + 380 - 0.5), 9);
  });
});
