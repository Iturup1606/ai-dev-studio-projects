/**
 * Таблицы рейтингов НА МОМЕНТ ЗАКРЫТИЯ сезона.
 *
 * Живые доски после смены сезона показывают уже новый отсчёт, а награды
 * раздаются за прошлый — значит нужен отдельный источник истины. Собираем его
 * из двух мест, потому что сезонный сброс ЛЕНИВЫЙ (срабатывает при заходе
 * игрока):
 *   • зашедшие после закрытия — у них есть seasonArchives[0] со снимком «до»;
 *   • не заходившие — их профиль ДО СИХ ПОР хранит прошлосезонное состояние,
 *     он и есть снимок.
 * Первая версия панели читала только архивы, и лидеры застройки, не заглянувшие
 * в игру после сброса, пропадали из таблицы целиком.
 *
 * Один и тот же сборщик используют панель («Показать таблицы прошлого сезона»)
 * и раздача наград — иначе призы уехали бы не по тем местам, что видел владелец.
 */
const { calcProsperity } = require('./buildings-progression');
const { displayLordName } = require('./lord-name');
const { currentGameSeason } = require('./game-season');

function snapshotOf(user, nowSeasonId) {
  const archive = (user.seasonArchives || [])[0];
  if (archive?.progress) return { progress: archive.progress, archive, source: 'archive' };
  // Ролловер ещё не применялся — профиль и есть состояние прошлого сезона.
  if ((user.gameSeasonId || null) !== nowSeasonId) {
    return { progress: user, archive: null, source: 'profile' };
  }
  return null;
}

function buildPreviousSeasonBoards(list, { now = Date.now() } = {}) {
  const nowSeasonId = currentGameSeason(now).seasonId;
  const arena = [];
  const building = [];
  const seasonCounts = new Map();
  let withArchive = 0;
  let fromLiveProfile = 0;
  let scanned = 0;

  for (const u of list || []) {
    if (!u?.id) continue;
    scanned += 1;
    const snap = snapshotOf(u, nowSeasonId);
    if (!snap) continue;
    if (snap.source === 'archive') withArchive += 1; else fromLiveProfile += 1;

    const p = snap.progress;
    const seasonId = snap.archive?.seasonId || p.gameSeasonId || null;
    if (seasonId) seasonCounts.set(seasonId, (seasonCounts.get(seasonId) || 0) + 1);
    const row = {
      userId: u.id,
      lordName: displayLordName(u),
      seasonId,
      closedAt: snap.archive?.createdAt || null,
      source: snap.source,
      user: u, // нужен раздаче наград; наружу его срезает toPublicRow
    };

    const rating = Number(p.arenaRating) || 0;
    if (rating > 0) {
      arena.push({
        ...row,
        rating,
        points: Number(p.seasonPoints) || 0,
        wins: Number(p.seasonPvpWins) || 0,
        losses: Number(p.seasonPvpLosses) || 0,
      });
    }
    /**
     * «Стройка» считается ТОЙ ЖЕ формулой процветания, что и живой рейтинг
     * (2.0.21, требование владельца «приведи к формуле»): сумма уровней зданий
     * давала другой порядок мест, а награды раздаются по местам.
     */
    // castleLevel ОБЯЗАТЕЛЕН: levelOf('castle') читает его, а не buildings —
    // без него замок (40 145 очков из 184 000 максимума, самое дорогое здание)
    // выпадал из подсчёта, и таблица занижала всех разом.
    const prosperity = calcProsperity({ buildings: p.buildings || {}, castleLevel: p.castleLevel });
    if (prosperity > 0) {
      building.push({
        ...row,
        prosperity,
        castle: Number(p.castleLevel) || 1,
        lordLevel: Number(p.lordLevel) || 1,
      });
    }
  }

  arena.sort((a, b) => b.rating - a.rating || b.points - a.points);
  building.sort((a, b) => b.prosperity - a.prosperity || b.castle - a.castle);
  arena.forEach((r, i) => { r.place = i + 1; });
  building.forEach((r, i) => { r.place = i + 1; });

  // Сезон закрытия — самый частый среди снимков (единичные легаси-профили с
  // чужой отметкой не должны переименовывать весь отчёт).
  let previousSeasonId = null;
  let best = 0;
  for (const [id, count] of seasonCounts) {
    if (count > best) { best = count; previousSeasonId = id; }
  }

  return {
    arena,
    building,
    playersScanned: scanned,
    withArchive,
    fromLiveProfile,
    previousSeasonId,
    currentSeasonId: nowSeasonId,
  };
}

/** Строка без ссылки на профиль — то, что уходит в панель. */
function toPublicRow(row) {
  const { user, ...rest } = row || {};
  return rest;
}

/** Доска рейтинга → таблица закрытия ('prosperity' → застройка, 'pvp' → арена). */
function boardRows(boards, board) {
  if (board === 'prosperity') return boards.building;
  if (board === 'pvp') return boards.arena;
  return null;
}

module.exports = { buildPreviousSeasonBoards, toPublicRow, boardRows };
