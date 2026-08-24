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

/**
 * Ручные места владельца. Закреплённые игроки встают в начало таблицы в том
 * порядке, в каком записаны, остальные идут следом по своим очкам.
 *
 * Нужно там, где данных недостаточно: спорный бой, компенсация, договорённость
 * вне игры. Порядок мест — то, по чему раздаются призы, поэтому закрепление
 * работает и в панели, и в выдаче наград: они читают одну и ту же таблицу.
 */
/**
 * Нормализовать пины к списку { userId, place }. Принимаем и старый формат
 * (массив id — тогда место по порядку от 1), и новый ({ userId, place }).
 */
function normalizePins(pins) {
  return (pins || []).map((p, i) => {
    if (typeof p === 'string') return { userId: p.trim(), place: i + 1 };
    return { userId: String(p?.userId || '').trim(), place: Math.max(1, Number(p?.place) || (i + 1)) };
  }).filter((p) => p.userId);
}

/**
 * Поставить закреплённых игроков на ЗАДАННЫЕ места (2.0.22, требование
 * владельца «пересаживать не только первое место»). Остальные заполняют
 * свободные строки в своём порядке; закреплённые вставляются по возрастанию
 * места, поэтому два пина на одно место не толкаются, а идут друг за другом.
 */
function applyPins(rows, pins) {
  const list = normalizePins(pins);
  if (!list.length) return rows;
  const pinnedIds = new Set(list.map((p) => p.userId));
  const byId = new Map(rows.map((r) => [r.userId, r]));
  const result = rows.filter((r) => !pinnedIds.has(r.userId));
  for (const { userId, place } of [...list].sort((a, b) => a.place - b.place)) {
    const row = byId.get(userId);
    if (!row) continue;
    const idx = Math.max(0, Math.min(result.length, place - 1));
    result.splice(idx, 0, row);
  }
  return result;
}

/**
 * Закрепить места и пронумеровать таблицу заново. Отдельно от applyPins, потому
 * что номера нужно проставлять и замороженному снимку: закрепление может
 * появиться уже после заморозки.
 */
function repin(rows, pins) {
  const ordered = applyPins(rows || [], pins);
  const pinnedIds = new Set(normalizePins(pins).map((p) => p.userId));
  return ordered.map((r, i) => ({ ...r, place: i + 1, pinned: pinnedIds.has(r.userId) }));
}

function buildPreviousSeasonBoards(list, { now = Date.now(), pins = null } = {}) {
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
  const finalArena = repin(arena, pins?.pvp);
  const finalBuilding = repin(building, pins?.prosperity);

  // Сезон закрытия — самый частый среди снимков (единичные легаси-профили с
  // чужой отметкой не должны переименовывать весь отчёт).
  let previousSeasonId = null;
  let best = 0;
  for (const [id, count] of seasonCounts) {
    if (count > best) { best = count; previousSeasonId = id; }
  }

  return {
    arena: finalArena,
    building: finalBuilding,
    playersScanned: scanned,
    withArchive,
    fromLiveProfile,
    previousSeasonId,
    currentSeasonId: nowSeasonId,
  };
}

/**
 * Заморозить таблицы: снимок без ссылок на профили, пригодный для KV.
 *
 * Хранится только порядок и цифры мест. Профили при раздаче наград берутся из
 * базы по userId — иначе снимок весил бы мегабайты и устаревал бы вместе с
 * почтой игрока.
 */
function freezeBoards(boards, { frozenAt = null, reason = '' } = {}) {
  return {
    frozenAt,
    reason,
    previousSeasonId: boards?.previousSeasonId || null,
    playersScanned: boards?.playersScanned || 0,
    withArchive: boards?.withArchive || 0,
    fromLiveProfile: boards?.fromLiveProfile || 0,
    arena: (boards?.arena || []).map(toPublicRow),
    building: (boards?.building || []).map(toPublicRow),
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

module.exports = { buildPreviousSeasonBoards, toPublicRow, boardRows, applyPins, repin, normalizePins, freezeBoards };
