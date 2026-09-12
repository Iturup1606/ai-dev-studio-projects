/**
 * Версия боевого баланса и пересчёт рейтинга под неё (2.0.14).
 *
 * ЧТО БЫЛО. Очки в рейтинге пишутся только когда игрока СОХРАНЯЮТ — то есть
 * когда он зашёл и что-то сделал (`updateUserLeaderboards`). После правки
 * баланса это дало расколотую таблицу: у зашедших мощь пересчиталась по новым
 * формулам, у остальных осталась старая. Соседи по списку считались по разным
 * правилам, и место в рейтинге зависело от того, кто раньше открыл игру.
 *
 * ЧТО СТАЛО. Версия баланса — хеш от файла героев и боевых формул. Он меняется
 * сам при любой правке: не нужно помнить про ручной счётчик, который однажды
 * забудут поднять. При старте сервера версия сверяется с сохранённой, и при
 * расхождении рейтинг пересчитывается для ВСЕХ игроков разом, независимо от
 * того, заходили они или нет.
 *
 * Пересчёт идёт в фоне и best-effort: игра не должна ждать миграцию, а сбой
 * KV не должен ронять старт. Не удалось — попробуем при следующем запуске,
 * версия сохраняется только после успеха.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const VERSION_KEY = 'balance:version';

/** Файлы, от которых зависит мощь героя: правка любого меняет версию. */
const SOURCES = [
  path.join(__dirname, '..', 'shared', 'heroes-config.json'),
  path.join(__dirname, 'hero-power.js'),
  path.join(__dirname, 'hero-stats.js'),
  // Сама формула мощи (estimateBattlerPower) живёт здесь: без этого файла
  // правка мощи (2.1.x: живучесть в мощи) не пересчитывала рейтинг.
  path.join(__dirname, 'combat-engine.js'),
  // Разбиение движка (аудит боя): формула мощи переехала в combat/power.js, а
  // множитель урона навыка по редкости, от которого она зависит, — в
  // combat/skill-levels.js. Без них правка мощи снова не пересчитала бы рейтинг.
  path.join(__dirname, 'combat', 'power.js'),
  path.join(__dirname, 'combat', 'skill-levels.js'),
];

let cached = null;

/** Хеш текущего баланса — короткий, чтобы удобно светить в логах. */
function balanceVersion() {
  if (cached) return cached;
  const h = crypto.createHash('sha1');
  for (const file of SOURCES) {
    try {
      h.update(fs.readFileSync(file));
    } catch {
      // Файла нет (урезанная сборка) — версия просто не учитывает его.
      h.update(file);
    }
  }
  cached = h.digest('hex').slice(0, 12);
  return cached;
}

/**
 * Сверить версию и, если баланс поменялся, пересчитать рейтинг всем.
 *
 * @param {object} deps { storage, loadAllUsers, heroPowerFn, backfillLeaderboards, onDone }
 * @returns {Promise<{ changed: boolean, version: string, users?: number, reason?: string }>}
 */
async function syncBalanceVersion({ storage, loadAllUsers, heroPowerFn, backfillLeaderboards, onDone }) {
  const version = balanceVersion();
  if (!storage || typeof storage.zaddLeaderboard !== 'function') {
    return { changed: false, version, reason: 'нет хранилища с рейтингом' };
  }
  let saved = null;
  try {
    saved = typeof storage.loadMeta === 'function' ? await storage.loadMeta(VERSION_KEY) : null;
  } catch {
    saved = null;
  }
  if (saved === version) return { changed: false, version, reason: 'баланс не менялся' };

  let all = null;
  try {
    all = await loadAllUsers();
  } catch (e) {
    return { changed: false, version, reason: `не удалось загрузить игроков: ${e.message}` };
  }
  if (!all || !Object.keys(all).length) {
    return { changed: false, version, reason: 'список игроков пуст' };
  }

  try {
    await backfillLeaderboards(all, heroPowerFn, storage);
  } catch (e) {
    // Версию НЕ сохраняем: при следующем старте попробуем снова.
    return { changed: false, version, reason: `пересчёт не удался: ${e.message}` };
  }

  try {
    if (typeof storage.saveMeta === 'function') await storage.saveMeta(VERSION_KEY, version);
  } catch { /* best-effort: повторим при следующем старте */ }

  if (typeof onDone === 'function') onDone();
  return { changed: true, version, users: Object.keys(all).length };
}

module.exports = { VERSION_KEY, balanceVersion, syncBalanceVersion };
