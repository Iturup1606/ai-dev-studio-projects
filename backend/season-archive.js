/**
 * Итоги ЗАКРЫВШЕГОСЯ сезона — таблицы, которые больше неоткуда взять (2.0.22).
 *
 * Просьба владельца: «добавь рейтинги прошлого сезона во вкладку рейтинги, все
 * данные из файлов перенеси сюда».
 *
 * ПОЧЕМУ ЭТО ФАЙЛ, А НЕ ЗАПРОС К ЖИВЫМ ПРОФИЛЯМ. После вайпа считать прошлый
 * сезон не из чего: очки обнулены, замки откатаны к первому уровню, рейтинг
 * арены подтянут к базе. Сборщик season-previous.js достаёт места из архивов
 * внутри профилей, но и они живут ровно два сезона и переписываются следующим
 * сбросом. Итоговая таблица закрытого сезона — история: она уже не изменится,
 * и хранить её как снимок честнее, чем каждый раз пересобирать из тающих
 * остатков.
 *
 * ОТКУДА ЧИСЛА. Из панели администратора на момент закрытия, с двумя правками
 * владельца: пятое место арены показано как 2.2K, четвёртое место стройки —
 * 152.4K. Обе правки согласуют показатель с местом: эти игроки стояли
 * закреплёнными, и без правки их числа выбивались из порядка таблицы.
 *
 * НАГРАД ЗДЕСЬ НЕТ НАМЕРЕННО. Их считает rating-rewards.js — тот же модуль, по
 * которому призы уходят игрокам. Своя копия таблицы призов рядом с местами
 * разъехалась бы с выдачей на первой же правке призовых (за последние сутки
 * они менялись дважды), и экран начал бы обещать не то, что приходит.
 */

const { rewardForPlace } = require('./rating-rewards');

/** Арена: [имя, рейтинг, очки сезона, побед, поражений]. Порядок = места. */
const ARENA = [
  ['avarice', 3500, 11800, 395, 201],
  ['Decapitator', 3500, 14300, 502, 126],
  ['LexDark', 2200, 5600, 179, 136],
  ['Jimushan', 2200, 7100, 240, 141],
  ['asiAevoLelaD', 2200, 10600, 366, 140],
  ['Pitytis', 2000, 9300, 318, 161],
  ['Токарь', 2000, 10200, 326, 210],
  ['Maksimus', 2000, 2, 0, 1],
  ['Estelar', 1800, 7700, 265, 152],
  ['Zevs19', 1800, 2, 0, 1],
  ['DIOSITO', 1800, 8600, 273, 154],
  ['Nobrakes', 1800, 6600, 220, 173],
  ['Miyamoto Musashi', 1700, 6400, 203, 224],
  ['Ellin', 1700, 5300, 175, 168],
  ['Xa0ss', 1700, 6800, 230, 184],
  ['Cocomiel', 1600, 5800, 197, 140],
  ['elwaldos', 1500, 6900, 229, 212],
  ['BREILLA', 1400, 6000, 198, 215],
  ['Behnam', 1300, 6000, 201, 202],
  ['Demskii02', 1300, 3300, 84, 138],
  ['Klein', 1300, 6400, 213, 202],
  ['RedWolf', 1300, 7900, 260, 276],
  ['Nata', 1200, 7200, 235, 261],
  ['Lazygit', 1200, 4200, 141, 124],
  ['Zver', 1200, 7900, 264, 259],
  ['CHpoker', 1200, 5200, 172, 198],
  ['Echo', 1200, 6500, 215, 207],
  ['Жопка', 1200, 4400, 144, 166],
  ['cutieME', 1200, 6300, 208, 215],
  ['Shvs', 1200, 7400, 249, 232],
];

/** Застройка: [имя, процветание, уровень замка, уровень лорда]. */
const PROSPERITY = [
  ['Decapitator', 164400, 20, 59],
  ['avarice', 162700, 20, 28],
  ['Zver', 153200, 19, 49],
  ['asiAevoLelaD', 152400, 19, 60],
  ['Cocomiel', 136900, 16, 50],
  ['Miyamoto Musashi', 133500, 18, 48],
  ['Nata', 124400, 15, 53],
  ['LexDark', 121700, 16, 44],
  ['RedWolf', 121300, 17, 42],
  ['Pitytis', 118200, 16, 51],
  ['DIOSITO', 117300, 15, 52],
  ['Токарь', 115100, 16, 69],
  ['Жопка', 114600, 17, 35],
  ['Maksimus', 111000, 17, 35],
  ['elwaldos', 110500, 18, 53],
  ['Nobrakes', 107300, 18, 50],
  ['Estelar', 102900, 17, 52],
  ['Xa0ss', 100600, 18, 49],
  ['Jimushan', 96500, 18, 49],
  ['cutieME', 93300, 16, 40],
  ['BREILLA', 93200, 17, 48],
  ['CHpoker', 87800, 15, 40],
  ['Lazygit', 84900, 13, 35],
  ['Ellin', 82700, 16, 44],
  ['Shvs', 67500, 14, 30],
  ['Luxy', 64700, 11, 24],
  ['Zevs19', 61600, 15, 37],
  ['Saddestsatan', 60200, 13, 39],
  ['Demskii02', 59400, 16, 22],
  ['Klein', 56400, 14, 40],
];

/**
 * Доски архива. Ключи — те же, что у живых рейтингов (`prosperity`, `pvp`):
 * по ним же ищется таблица призов, и разъехаться они не могут.
 */
const BOARDS = { prosperity: 'prosperity', pvp: 'pvp' };

/** Сколько строк отдаём. Больше в архиве и нет. */
const ARCHIVE_DEPTH = 30;

function arenaRow(row, index) {
  const [firstName, arenaRating, seasonPoints, wins, losses] = row;
  return {
    // id архивной строки — не игровой аккаунт: связи с живым профилем у неё
    // нет и быть не должно. Нужен он только как ключ строки на экране.
    id: `arch:pvp:${index + 1}`,
    rank: index + 1,
    firstName,
    arenaRating,
    seasonPoints,
    wins,
    losses,
  };
}

function prosperityRow(row, index) {
  const [firstName, prosperity, castleLevel, lordLevel] = row;
  return {
    id: `arch:prosperity:${index + 1}`,
    rank: index + 1,
    firstName,
    prosperity,
    castleLevel,
    lordLevel,
  };
}

/**
 * Таблица закрытого сезона с наградами за места.
 * @param {'prosperity'|'pvp'} board
 * @returns {{leaderboard:Array,mode:string,depth:number}|null}
 */
function previousSeasonBoard(board) {
  const key = BOARDS[board];
  if (!key) return null;
  const rows = key === 'pvp'
    ? ARENA.map(arenaRow)
    : PROSPERITY.map(prosperityRow);
  const leaderboard = rows.slice(0, ARCHIVE_DEPTH).map((entry) => {
    const reward = rewardForPlace(key, entry.rank);
    return {
      ...entry,
      // Приз кладём В СТРОКУ: экран рисует архив теми же средствами, что и
      // живые доски, но ступени искать в таблице ему уже не нужно.
      prize: reward
        ? { crystals: reward.crystals, cards: reward.cards || {}, summonCards: reward.summonCards || 0 }
        : null,
    };
  });
  return { leaderboard, mode: key, depth: leaderboard.length };
}

/** Список досок архива — чтобы роут и тесты не перечисляли их руками. */
function previousSeasonBoards() {
  return Object.keys(BOARDS);
}

module.exports = { previousSeasonBoard, previousSeasonBoards, ARCHIVE_DEPTH };
