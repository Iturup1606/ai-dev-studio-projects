// 1.4.9: /api/season-pass/claim-all обёрнут в withConflictRetry и дедупит
// каждый день через assertNotClaimed/recordClaim, как одиночный claim.
// Поведение проверяем харнесом, повторяющим форму op из server.js (как в
// spend-endpoints-retry.test.js), привязку к коду — контрактным тестом по
// исходнику.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const {
  ensureSeasonPassUser,
  pendingSeasonPassClaims,
  markSeasonPassClaimed,
  seasonPassInfo,
} = require('../season-pass');
const { assertNotClaimed, recordClaim } = require('../anti-cheat/idempotency');
const { currentGameSeason } = require('../game-season');

// Пинним «сейчас» на день 21 текущего сезона — тест не зависит от эпохи/живого
// дня (иначе при старте сезона на дне 1 забирать было бы нечего).
const NOW = currentGameSeason(Date.now()).startAt + 20 * 86400000;

const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');

describe('контракт: claim-all защищён как одиночный claim', () => {
  const start = src.indexOf("app.post('/api/season-pass/claim-all'");
  const chunk = src.slice(start, start + 4000);

  it('роут обёрнут в withConflictRetry с await saveDataToDisk', () => {
    assert.ok(start >= 0, 'роут не найден');
    assert.ok(/await withConflictRetry\(/.test(chunk), 'нет withConflictRetry');
    assert.ok(/await saveDataToDisk\(user\.id\)/.test(chunk), 'сохранение должно await-иться');
  });

  it('каждый день дедупится per-day claimId (assertNotClaimed + recordClaim)', () => {
    assert.ok(chunk.includes("ac.assertNotClaimed(user, 'season_pass', claimId)"), 'нет per-day assertNotClaimed');
    assert.ok(chunk.includes("ac.recordClaim(user, 'season_pass', claimId"), 'нет per-day recordClaim');
    assert.ok(chunk.includes('seasonpass_${info.seasonPassId}_${p.track}_${p.day}'), 'claimId не per-day формата');
  });
});

describe('контракт: одиночный claim защищён как claim-all (1.5.2)', () => {
  const start = src.indexOf("app.post('/api/season-pass/claim'");
  const chunk = src.slice(start, start + 3000);

  it('роут обёрнут в withConflictRetry с await saveDataToDisk', () => {
    assert.ok(start >= 0, 'роут не найден');
    assert.ok(/await withConflictRetry\(/.test(chunk), 'нет withConflictRetry');
    assert.ok(/await saveDataToDisk\(user\.id\)/.test(chunk), 'сохранение должно await-иться');
  });
});

// ── Поведенческий харнес: повторяет форму op из /api/season-pass/claim-all ──

function makeUser() {
  const user = {
    id: 'u_pass',
    resources: { gold: 0 },
    // 1.9.28: строки пропуска открываются УРОВНЕМ (XP), а не календарём.
    // 4000 XP = 10 уровней — есть что забирать, как раньше давал «текущий день».
    seasonPass: {
      seasonId: seasonPassInfo(NOW).seasonPassId,
      tier: 'free',
      xp: 4000,
      xpLog: [],
      claimed: { free: [], gold: [], diamond: [] },
    },
  };
  return user;
}

// Точная копия цикла из роута: per-day дедуп + упрощённый grant (только
// золото — для проверки двойной выдачи этого достаточно).
function claimAll(user, requestId, stalePending = null) {
  ensureSeasonPassUser(user, NOW);
  const pending = stalePending || pendingSeasonPassClaims(user, NOW);
  if (!pending.length) return { status: 400, granted: [] };
  const info = seasonPassInfo(NOW);
  const grantedList = [];
  for (const p of pending) {
    const claimId = `seasonpass_${info.seasonPassId}_${p.track}_${p.day}`;
    const dup = assertNotClaimed(user, 'season_pass', claimId);
    if (!dup.ok) continue;
    if (p.reward.gold) user.resources.gold += p.reward.gold;
    markSeasonPassClaimed(user, p.day, p.track);
    recordClaim(user, 'season_pass', claimId, { requestId, day: p.day, track: p.track, bulk: true });
    grantedList.push(p);
  }
  if (!grantedList.length) return { status: 400, granted: [] };
  return { status: 200, granted: grantedList };
}

describe('claim-all — идемпотентность', () => {
  it('повторный claim-all не выдаёт награды дважды', () => {
    const user = makeUser();
    const first = claimAll(user, 'req-1');
    assert.equal(first.status, 200);
    assert.ok(first.granted.length > 0, 'есть что забрать');
    const goldAfterFirst = user.resources.gold;
    assert.ok(goldAfterFirst > 0);

    const second = claimAll(user, 'req-2');
    assert.equal(second.status, 400);
    assert.equal(user.resources.gold, goldAfterFirst, 'золото не удвоилось');
  });

  it('параллельный claim-all со «стейлым» списком pending пропускает уже выданные дни', () => {
    const user = makeUser();
    // Два параллельных запроса вычислили один и тот же pending ДО выдачи.
    const stalePending = pendingSeasonPassClaims(user, NOW);
    const first = claimAll(user, 'req-1');
    assert.equal(first.status, 200);
    const goldAfterFirst = user.resources.gold;

    // Второй запрос пришёл со стейлым списком (гонка): markSeasonPassClaimed
    // в его копии профиля мог не успеть — спасает per-day assertNotClaimed.
    const parallel = claimAll(user, 'req-2', stalePending);
    assert.equal(parallel.status, 400, 'все дни уже зафиксированы — выдавать нечего');
    assert.equal(parallel.granted.length, 0);
    assert.equal(user.resources.gold, goldAfterFirst, 'гонка не удвоила награды');
  });

  it('одиночный claim дня + claim-all со стейлым списком: день не выдаётся повторно', () => {
    const user = makeUser();
    const stalePending = pendingSeasonPassClaims(user, NOW);
    const dayOne = stalePending.find((p) => p.reward.gold);
    assert.ok(dayOne, 'в пропуске есть день с золотом');

    // Одиночный claim (форма из /api/season-pass/claim): тот же claimId.
    const info = seasonPassInfo(NOW);
    const claimId = `seasonpass_${info.seasonPassId}_${dayOne.track}_${dayOne.day}`;
    assert.equal(assertNotClaimed(user, 'season_pass', claimId).ok, true);
    user.resources.gold += dayOne.reward.gold;
    markSeasonPassClaimed(user, dayOne.day, dayOne.track);
    recordClaim(user, 'season_pass', claimId, { requestId: 'req-single', day: dayOne.day, track: dayOne.track });
    const goldAfterSingle = user.resources.gold;

    // claim-all со стейлым списком пропускает этот день (assertNotClaimed),
    // остальные выдаёт один раз.
    const bulk = claimAll(user, 'req-bulk', stalePending);
    assert.equal(bulk.status, 200);
    assert.equal(bulk.granted.some((p) => p.day === dayOne.day && p.track === dayOne.track), false, 'день не выдан дважды');
    const expected = goldAfterSingle + stalePending
      .filter((p) => !(p.day === dayOne.day && p.track === dayOne.track))
      .reduce((sum, p) => sum + (p.reward.gold || 0), 0);
    assert.equal(user.resources.gold, expected);
  });
});
