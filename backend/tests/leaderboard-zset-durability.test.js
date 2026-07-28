// Устойчивость ZSET-рейтингов к transient-сбоям KV.
//
// Баг 1: updateUserLeaderboards помечал ВСЕ борды синхронизированными
// (_lbScores = scores), хотя storage.zaddLeaderboard best-effort и при сбое
// Upstash возвращает {ok:false}, а не бросает. Упавший борт больше никогда
// не повторялся (prev[board] === s → пропуск) — игрок пропадал из рейтинга,
// пока его скор снова не изменится. Новые/малоактивные игроки (в т.ч.
// приглашённые) висели вне рейтинга бесконечно.
//
// Баг 2: ленивый backfill при пустом ZSET наполнялся из разреженной
// in-memory карты инстанса, если loadAllUsers в этот момент упал (роут
// подменял снапшот на users). Разовая ошибка KV навсегда оставляла в борте
// лишь горсть игроков — повторный backfill при count>0 не запускался.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const LB = require('../leaderboards');

const heroPower = (u) => u.power || 0;

function makeUser(id = 'guest_player00000001') {
  return {
    id,
    firstName: 'Игрок',
    heroes: [{ templateId: 'orc_warrior' }],
    power: 500,
    wins: 3,
    winsByMode: { pvp: 3 },
    pveTier: 2,
    towerFloor: 4,
    castleLevel: 3,
    gender: 'male',
  };
}

// Мок storage с управляемым сбоем конкретного борта.
function makeFlakyStorage({ failBoards = new Set() } = {}) {
  const data = new Map(); // `${board}|${member}` → score
  return {
    data,
    failBoards,
    async zaddLeaderboard(board, member, score) {
      if (this.failBoards.has(board)) return { ok: false, error: 'Upstash 429' };
      this.data.set(`${board}|${member}`, Number(score));
      return { ok: true };
    },
    async zremLeaderboard(board, member) {
      if (this.failBoards.has(board)) return { ok: false, error: 'Upstash 429' };
      this.data.delete(`${board}|${member}`);
      return { ok: true };
    },
  };
}

describe('updateUserLeaderboards — повтор после transient-сбоя KV', () => {
  it('упавший борт НЕ помечается синхронным и повторяется при следующем сейве', async () => {
    const storage = makeFlakyStorage({ failBoards: new Set(['power']) });
    const user = makeUser();

    // Первый сейв: power упал, остальные борды записались.
    await LB.updateUserLeaderboards(user, heroPower, storage);
    assert.equal(storage.data.get(`power|${user.id}`), undefined, 'power не записался (сбой)');
    assert.ok(storage.data.get(`wins|${user.id}`) != null, 'wins записался');
    assert.notEqual(user._lbScores?.power, 500, 'упавший борт не помечен синхронным');
    assert.equal(user._lbScores?.wins, LB.winsSortScore(user), 'успешный борт помечен');

    // Второй сейв БЕЗ изменения скора: power обязан повториться,
    // успешные борды — пропуститься (экономия KV).
    storage.failBoards.clear();
    let zaddCalls = 0;
    const origAdd = storage.zaddLeaderboard.bind(storage);
    storage.zaddLeaderboard = async (...a) => { zaddCalls += 1; return origAdd(...a); };

    await LB.updateUserLeaderboards(user, heroPower, storage);
    assert.equal(zaddCalls, 1, 'повторился только упавший борт');
    assert.equal(storage.data.get(`power|${user.id}`), 500, 'power наконец в рейтинге');
    assert.equal(user._lbScores.power, 500);
  });

  it('полный сбой всех бордов: _lbScores не трогаем — полный повтор позже', async () => {
    const storage = makeFlakyStorage({ failBoards: new Set(LB.LEADERBOARD_BOARDS) });
    const user = makeUser();

    await LB.updateUserLeaderboards(user, heroPower, storage);
    assert.equal(user._lbScores, undefined, 'ничего не записалось — маркер не выставлен');

    storage.failBoards.clear();
    await LB.updateUserLeaderboards(user, heroPower, storage);
    for (const board of LB.LEADERBOARD_BOARDS) {
      const s = LB.leaderboardScores(user, heroPower)[board];
      if (s == null) continue;
      assert.equal(storage.data.get(`${board}|${user.id}`), s, `борд ${board} записан после восстановления`);
    }
  });
});

describe('getZsetLeaderboard — backfill не отравляется сбоем снапшота', () => {
  it('loadAllUsers=null → null (legacy fallback), ZSET остаётся пустым для повтора', async () => {
    const storage = makeFlakyStorage();
    storage.zcardLeaderboard = async () => 0; // борт пуст — нужен backfill
    storage.ztopLeaderboard = async () => [];

    const sparseUsers = { u_local: makeUser('u_local') }; // разреженная память инстанса
    const top = await LB.getPowerLeaderboard({
      users: sparseUsers,
      loadAllUsers: async () => null, // KV-снапшот недоступен
      heroPowerFn: heroPower,
      storage,
      limit: 10,
    });

    assert.equal(top, null, 'читатель падает на legacy-путь');
    assert.equal(storage.data.size, 0, 'backfill из разреженной карты НЕ выполнялся');
  });

  it('снапшот доступен → backfill наполняет борт полностью', async () => {
    const storage = makeFlakyStorage();
    storage.zcardLeaderboard = async () => 0;
    const all = {
      u1: makeUser('u1'),
      u2: makeUser('u2'),
      u3: makeUser('u3'),
    };
    storage.ztopLeaderboard = async () => [];
    // после backfill zcard должен стать >0 — считаем по данным мока
    storage.zcardLeaderboard = async () => storage.data.size;
    storage.ztopLeaderboard = async (board, limit) =>
      [...storage.data.entries()]
        .filter(([k]) => k.startsWith(`${board}|`))
        .map(([k, score]) => ({ member: k.split('|')[1], score }))
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);

    const top = await LB.getPowerLeaderboard({
      users: {},
      loadAllUsers: async () => all,
      heroPowerFn: heroPower,
      storage,
      limit: 10,
    });

    assert.ok(Array.isArray(top));
    assert.equal(top.length, 3, 'все игроки снапшота попали в борт');
  });
});
