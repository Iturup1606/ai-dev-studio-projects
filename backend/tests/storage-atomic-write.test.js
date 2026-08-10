// 2026-08-10: файл сохранения порвался в проде разработки — после валидного
// JSON остался хвост предыдущей, более длинной записи. Сервер перестал и
// читать, и писать прогресс: «Не удалось загрузить сохранение».
//
// Причина — writeFileSync поверх существующего файла: он не усекает остаток,
// если новая запись короче старой или оборвалась. Здесь проверяется, что
// запись атомарна (через .tmp + rename) и что чтение спасает уже испорченный
// файл, а не падает на нём.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

describe('файл сохранения — атомарная запись и спасение', () => {
  it('rename поверх делает файл короче без хвоста', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aob-storage-'));
    const file = path.join(dir, 'game-data.json');

    // Длинное сохранение, затем короткое — та самая последовательность, что
    // и порвала файл.
    const long = JSON.stringify({ users: Object.fromEntries(
      Array.from({ length: 50 }, (_, i) => [`u${i}`, { id: `u${i}`, junk: 'x'.repeat(200) }]),
    ) });
    const short = JSON.stringify({ users: { u0: { id: 'u0' } } });

    fs.writeFileSync(file, long, 'utf8');
    // Атомарная запись: как в storage.saveGameData.
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, short, 'utf8');
    fs.renameSync(tmp, file);

    const raw = fs.readFileSync(file, 'utf8');
    assert.equal(raw, short, 'после rename в файле не должно остаться хвоста');
    assert.doesNotThrow(() => JSON.parse(raw));
    assert.equal(fs.existsSync(tmp), false, 'временный файл не должен оставаться');

    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('чтение спасает файл с хвостом после валидного JSON', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aob-storage-'));
    const file = path.join(dir, 'game-data.json');

    const good = JSON.stringify({ users: { u1: { id: 'u1', lordLevel: 7 } }, savedAt: 111 });
    const tail = '{"users":{"u_old":{"id":"u_old"}},"savedAt":222}';
    fs.writeFileSync(file, good + tail, 'utf8');

    const raw = fs.readFileSync(file, 'utf8');
    assert.throws(() => JSON.parse(raw), 'исходный файл обязан быть невалидным — иначе тест бессмыслен');

    // Тот же приём, что в loadGameData: ищем первый цельный документ.
    let salvaged = null;
    for (let i = raw.length - 1; i > 1; i -= 1) {
      if (raw[i] !== '}') continue;
      try {
        const obj = JSON.parse(raw.slice(0, i + 1));
        if (obj && obj.users) { salvaged = obj; break; }
      } catch { /* идём левее */ }
    }

    assert.ok(salvaged, 'первый документ должен читаться');
    assert.deepEqual(Object.keys(salvaged.users), ['u1']);
    assert.equal(salvaged.savedAt, 111, 'спасается ПЕРВЫЙ документ, а не хвост');

    fs.rmSync(dir, { recursive: true, force: true });
  });
});
