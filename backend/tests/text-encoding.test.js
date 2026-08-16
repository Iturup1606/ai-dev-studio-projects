/**
 * Кодировка текстов, которые видит игрок (2.0.12).
 *
 * В routes/social.js — модуле мирового чата, личных сообщений и друзей — 17
 * строк были испорчены двойной перекодировкой (UTF-8 прочитан как CP1251):
 * «Слишком часто» превратилось в «РЎР»РёС€РєРѕРј С‡Р°СЃС‚Рѕ». Пять таких строк
 * уходили игроку как тексты ошибок, а одна была именем-заглушкой: игрок,
 * которого не удалось найти, отображался как «Р›РѕСЂРґ» вместо «Лорд».
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Признак порчи — цепочка из трёх и более пар «Р?»/«С?», где вторая буква НЕ
// обычная заглавная А-Я. Так капс («ТРИ РЕСУРСА СТРОЙКИ») остаётся нормой, а
// «РЎР»РёС€РєРѕРј» ловится. Проверено на всём каталоге проекта.
const MOJIBAKE = /(?:[РС][Ѐ-Џа-ӿ‘-„†-™ -¿]){3,}/;
const ROOT = path.join(__dirname, '..', '..');

function collect(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'dist') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) collect(p, acc);
    else if (/\.(js|jsx)$/.test(e.name)) acc.push(p);
  }
  return acc;
}

test('в исходниках нет текста с битой кодировкой', () => {
  const bad = [];
  for (const file of [...collect(path.join(ROOT, 'backend')), ...collect(path.join(ROOT, 'frontend', 'src'))]) {
    if (file.endsWith('text-encoding.test.js')) continue;
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (MOJIBAKE.test(line)) bad.push(`${file.replace(`${ROOT}/`, '')}:${i + 1}  ${line.trim().slice(0, 70)}`);
    });
  }
  assert.deepEqual(bad, [], `испорчена кодировка:\n${bad.join('\n')}`);
});

test('сообщения чата и друзей читаются по-русски', () => {
  const src = fs.readFileSync(path.join(ROOT, 'backend', 'routes', 'social.js'), 'utf8');
  // Ровно те строки, которые видит игрок при частой отправке, пустом
  // сообщении и обращении к несуществующему игроку.
  assert.match(src, /Слишком часто — подождите пару секунд/);
  assert.match(src, /Пустое сообщение/);
  assert.match(src, /Игрок не найден/);
  // Имя-заглушка для ненайденного игрока.
  assert.match(src, /firstName: 'Лорд'/);
});
