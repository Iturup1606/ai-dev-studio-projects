const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  GAME_SEASON_EPOCH,
  GAME_SEASON_LENGTH_MS,
  currentGameSeason,
  buildSeasonResetPreview,
  resetUserForGameSeason,
  restoreSeasonArchive,
} = require('../game-season');
const { spendResource } = require('../resources');
const { recordEconomyDelta, publicEconomyTelemetry } = require('../economy-telemetry');
const { applyPvpSeasonOutcome } = require('../pvp-season');
const { CLAIM_ALL_COST } = require('../season-pass');
const { SEASON_PASS_LEVELS, TRACKS: PASS_TRACKS } = require('../season-pass-levels');
const { simulateSeasonEconomy } = require('../season-economy-simulator');
const { attackSeasonFinale, publicSeasonFinale } = require('../season-finale');
const { startReturningCampaign, returningQuestProgress, publicReturningCampaign, claimReturningQuest } = require('../returning-quests');
const { simulateFirstSession } = require('../first-session-simulator');

// Тесты этого файла проверяют МЕХАНИКУ сезонных сбросов — разрешаем эпоху
// явно (с 30.08 сброс откладывается, пока эпоха не разрешена чтением
// maintenance-блоба — гейт BUG-1/BUG-4; в проде флаг ставит loadDataFromDisk).
require('../game-season').__setEpochResolvedForTests(true);

describe('unified 30-day game season', () => {
  it('uses exact contiguous 30-day windows', () => {
    const first = currentGameSeason(GAME_SEASON_EPOCH + 1);
    const second = currentGameSeason(GAME_SEASON_EPOCH + GAME_SEASON_LENGTH_MS + 1);
    assert.equal(first.totalDays, 30);
    assert.equal(second.seasonIndex, first.seasonIndex + 1);
    assert.equal(first.endAt, second.startAt);
  });

  it('preserves only hero identity from hero progression', () => {
    const now = GAME_SEASON_EPOCH + GAME_SEASON_LENGTH_MS + 1000;
    const user = {
      gameSeasonId: 'gs0',
      purchasedCrystalsBalance: 125,
      resources: { gold: 999999, wood: 9, stone: 9, iron: 9, crystals: 300, summonCards: 4 },
      heroes: [{ uid: 'h1', templateId: 'knight', stars: 5, level: 42, hp: 12, expertise: { str: 9 }, statLevels: { attack: 8 }, skills: [{ slot: 1, level: 7 }] }],
      ownedCosmetics: ['arena_crown'],
      founderBadge: true,
      realShopPurchases: ['founder_pack'],
    };
    resetUserForGameSeason(user, now);
    assert.equal(user.heroes[0].uid, 'h1');
    assert.equal(user.heroes[0].templateId, 'knight');
    // 2.0.22: звёзды сбрасываются вместе с остальной прокачкой — сезон
    // начинается с героев без вложений (постановка владельца). Базовое
    // значение 1: от него считается звёздный множитель.
    assert.equal(user.heroes[0].stars, 1);
    assert.equal(user.heroes[0].level, 1);
    assert.equal(user.heroes[0].skills[0].level, 0);
    assert.equal(user.resources.crystals, 125);
    assert.equal(user.resources.summonCards, 0);
    assert.deepEqual(user.ownedCosmetics, ['arena_crown']);
    assert.equal(user.founderBadge, true);
    assert.equal(user.seasonArchives.length, 1);
    assert.equal(user.seasonArchives[0].seasonId, 'gs0');
  });

  it('previews without mutation and can restore the automatic backup', () => {
    const now = GAME_SEASON_EPOCH + GAME_SEASON_LENGTH_MS + 1000;
    const user = {
      gameSeasonId: 'gs0',
      purchasedCrystalsBalance: 20,
      resources: { gold: 777, wood: 10, stone: 10, iron: 10, crystals: 70, summonCards: 2 },
      heroes: [{ uid: 'h1', templateId: 'knight', stars: 3, level: 14, skills: [] }],
      equipmentInventory: ['iron_sword'],
      materials: { iron_ore: 12 },
    };
    const preview = buildSeasonResetPreview(user, now);
    // Раньше превью считало заработанные алмазы сгорающими — это было неверно:
    // ролловер сохраняет весь баланс crystals. Теперь превью показывает только
    // реально сбрасываемое: мягкие ресурсы, уровни зданий, очки и рейтинг PvP.
    assert.equal(preview.removedSummary.gold, 777);
    assert.equal(preview.removedSummary.pvpPoints, 0);
    assert.equal(preview.activeConstruction, false);
    assert.equal(preview.preserved.heroes[0].stars, 3);
    assert.equal(user.resources.gold, 777);
    const result = resetUserForGameSeason(user, now);
    assert.equal(user.resources.gold, 12000);
    assert.equal(restoreSeasonArchive(user, result.archiveId), true);
    assert.equal(user.resources.gold, 777);
    assert.equal(user.heroes[0].level, 14);
  });

  it('spends earned crystals before purchased crystals', () => {
    const user = { resources: { crystals: 200 }, purchasedCrystalsBalance: 80 };
    assert.equal(spendResource(user, 'crystals', 130), true);
    assert.equal(user.resources.crystals, 70);
    assert.equal(user.purchasedCrystalsBalance, 70);
  });

  it('gives only symbolic season progress for a PvP loss', () => {
    const season = currentGameSeason();
    const user = { gameSeasonId: season.seasonId, seasonId: season.seasonId, seasonPoints: 0, arenaRating: 1000, battlePass: {} };
    const result = applyPvpSeasonOutcome(user, { won: false, opponentRating: 1000 });
    assert.equal(result.seasonPointsDelta, 2);
  });

  it('пропуск не выдаёт алмазы дешевле магазина', () => {
    // Гейт считается по ЖИВОЙ таблице (1.9.30). Прежняя версия проверяла
    // мёртвую копию таблицы, которую сервер уже не отдавал, — и потому не
    // заметила бы никакой правки наград.
    const gate = simulateSeasonEconomy().gates.find((g) => g.id === 'pass_crystal_rate');
    assert.ok(gate, 'гейт курса алмазов должен существовать');
    assert.ok(gate.pass, `пропуск печатает алмазы: ${gate.value} 💎/$`);
  });

  it('сезонные итоги алмазов и рубинов — те, что задал владелец', () => {
    // Итог = сумма всех дорожек, которые игрок забирает: в ячейке лежит
    // 50 / 100 / 150, владелец Diamond берёт все три.
    const cumulative = (key, track) => {
      const upTo = PASS_TRACKS.slice(0, PASS_TRACKS.indexOf(track) + 1);
      return SEASON_PASS_LEVELS.reduce(
        (sum, row) => sum + upTo.reduce((s, tr) => s + (Number(row[tr]?.[key]) || 0), 0),
        0,
      );
    };
    assert.deepEqual(PASS_TRACKS.map((tr) => cumulative('crystals', tr)), [450, 1350, 2700]);
    assert.deepEqual(PASS_TRACKS.map((tr) => cumulative('bloodRubies', tr)), [250, 750, 1500]);
  });

  it('платные дорожки не проигрывают более дешёвым ни по одной валюте', () => {
    // Считаем НАКОПИТЕЛЬНО: владелец Gold забирает и free-, и gold-строку, а
    // владелец Diamond — все три. Сравнение «линия против линии» здесь ничего
    // не значит: в таблице лежат добавки, а не итоги дорожки.
    const totals = (track) => {
      const upTo = PASS_TRACKS.slice(0, PASS_TRACKS.indexOf(track) + 1);
      return SEASON_PASS_LEVELS.reduce((acc, day) => {
        for (const tr of upTo) {
          for (const [key, value] of Object.entries(day[tr] || {})) {
            if (typeof value === 'number') acc[key] = (acc[key] || 0) + value;
          }
        }
        return acc;
      }, {});
    };
    const free = totals('free');
    const gold = totals('gold');
    const diamond = totals('diamond');
    for (const key of new Set([...Object.keys(free), ...Object.keys(gold), ...Object.keys(diamond)])) {
      assert.ok((gold[key] || 0) >= (free[key] || 0), `gold проигрывает free по ${key}`);
      assert.ok((diamond[key] || 0) >= (gold[key] || 0), `diamond проигрывает gold по ${key}`);
    }
  });

  it('makes bulk claiming free and keeps the final reward after reset', () => {
    assert.equal(CLAIM_ALL_COST, 0);
    // Финал сезона — герои и алмазы: и то и другое переживает сезонный сброс.
    const day30 = SEASON_PASS_LEVELS.find((day) => day.level === 30);
    assert.equal(day30.free.heroChoice, 'rare');
    assert.equal(day30.gold.heroChoice, 'epic');
    assert.equal(day30.diamond.heroChoice, 'legendary');
  });

  it('снаряжение выдаётся ровно один раз — на 15-й день', () => {
    // Решение владельца: «на 15 день рар шмотка бесплатный, 10 и 30 пасс эпик».
    const gearDays = SEASON_PASS_LEVELS
      .filter((day) => PASS_TRACKS.some((tr) => day[tr]?.gear || day[tr]?.gearChoice))
      .map((day) => day.level);
    assert.deepEqual(gearDays, [15]);
    const day15 = SEASON_PASS_LEVELS.find((day) => day.level === 15);
    assert.equal(day15.free.gear, 'rare');
    assert.equal(day15.gold.gearChoice, 'epic');
    // 1.9.36: алмазный трек даёт легендарную вещь, золотой — эпическую.
    assert.equal(day15.diamond.gearChoice, 'legendary');
  });

  it('aggregates seasonal resource sources and sinks', () => {
    const user = { gameSeasonId: 'gs9' };
    recordEconomyDelta(user, { gold: 1000, crystals: 20 }, 'quest');
    recordEconomyDelta(user, { gold: -400, crystals: -5 }, 'upgrade');
    const telemetry = publicEconomyTelemetry(user);
    assert.equal(telemetry.sources.gold, 1000);
    assert.equal(telemetry.sinks.gold, 400);
    assert.equal(telemetry.net.crystals, 15);
    assert.equal(telemetry.eventCount, 2);
  });

  it('opens the finale on day 28 and grants one persistent hero star', () => {
    const now = GAME_SEASON_EPOCH + 27 * 86400000 + 1000;
    const user = { id: 'finalist', heroes: [{ uid: 'h1', name: 'Iron Vanguard', stars: 2, maxStars: 7 }], battleTeam: ['h1'] };
    assert.equal(publicSeasonFinale(user, 10000, now).available, true);
    let result;
    for (let i = 0; i < 3; i += 1) result = attackSeasonFinale(user, 10000, now);
    assert.equal(result.defeated, true);
    assert.equal(user.heroes[0].stars, 3);
    assert.equal(result.starReward.heroName, 'Iron Vanguard');
  });

  it('starts a seven-day return chain after a 2–7 day break', () => {
    const now = Date.parse('2026-06-10T12:00:00Z');
    const user = { gameSeasonId: 'gs1' };
    startReturningCampaign(user, { now, awayMs: 3 * 86400000 });
    returningQuestProgress(user, 'battles', 3, now);
    const campaign = publicReturningCampaign(user, now);
    assert.equal(campaign.awayDays, 3);
    assert.equal(campaign.quests.find((q) => q.id === 'return_battles').claimable, true);
    assert.equal(claimReturningQuest(user, 'return_battles', now).ok, true);
  });

  it('passes the automated first-60-minute release gate', () => {
    const report = simulateFirstSession();
    assert.equal(report.passed, true, JSON.stringify(report.gates));
    assert.ok(report.summary.medianFirstBattleMinute <= 10);
  });
});

describe('сезонный ролловер: город обнуляется, коллекция остаётся', () => {
  it('сезонный ролловер сохраняет коллекцию, но обнуляет город', () => {
  const { rolloverUserSeason } = require('../game-season');
  const user = {
    id: 'u1',
    gameSeasonId: 'gs0',
    resources: { gold: 500000, crystals: 900, summonCards: 12 },
    buildings: { kazarma: { level: 14 } },
    castleLevel: 9,
    research: { excavation: 3 },
    materials: { iron_ingot: 240 },
    equipmentInventory: ['sword_epic'],
    heroDust: 5000,
    lordLevel: 22,
    towerFloor: 40,
    heroes: [{ uid: 'h1', level: 60, stars: 4, skills: [{ id: 's', level: 5 }] }],
  };
  rolloverUserSeason(user, Date.now());

  // 1.4.1: сезон стал гонкой застройки — здания и мягкие ресурсы обнуляются.
  assert.equal(user.resources.gold, 12000, 'мягкие ресурсы обнулены');
  assert.equal(user.buildings.kazarma.level, 1, 'здания обнулены');
  assert.equal(user.castleLevel, 1);
  assert.equal(user.research.excavation, 3, 'исследования остаются');
  assert.equal(user.materials.iron_ingot, 240, 'материалы остаются');
  assert.deepEqual(user.equipmentInventory, ['sword_epic'], 'экипировка остаётся');
  assert.equal(user.heroDust, 5000);
  assert.equal(user.lordLevel, 22, 'уровень лорда остаётся');
  assert.equal(user.towerFloor, 40);
  assert.equal(user.heroes[0].level, 60, 'уровни героев остаются');
  assert.equal(user.heroes[0].skills[0].level, 5, 'навыки остаются');
});

  it('сезонный ролловер обнуляет пассы и зачёт арены', () => {
  const { rolloverUserSeason } = require('../game-season');
  const user = {
    gameSeasonId: 'gs0',
    seasonPass: { tier: 'elite' },
    seasonRewardsClaimed: [1, 2, 3],
    seasonPremiumRewardsClaimed: [1],
    seasonEliteRewardsClaimed: [1],
    seasonPoints: 2400,
    seasonPvpWins: 40,
    seasonPvpLosses: 9,
    arenaRating: 1600,
  };
  const result = rolloverUserSeason(user, Date.now());

  assert.equal(result.rollover, true);
  assert.equal(user.seasonPass, null, 'пропуск сгорает');
  assert.deepEqual(user.seasonRewardsClaimed, []);
  assert.deepEqual(user.seasonPremiumRewardsClaimed, []);
  assert.deepEqual(user.seasonEliteRewardsClaimed, []);
  assert.equal(user.seasonPoints, 0);
  assert.equal(user.seasonPvpWins, 0);
  assert.equal(user.seasonPvpLosses, 0);
  // 2.0.21 (решение владельца «с начала сезона сбрасываются все рейтинги, вся
  // арена»): сброс полный, а не мягкий. Прежние 1600 → 1300 давали игроку
  // фору в 300 очков над теми, кто начинает с базы, — гонка за место
  // заканчивалась, не начавшись.
  assert.equal(user.arenaRating, 1000);
});

  it('сезонный ролловер НЕ обнуляет claimedRankTiers — награды за ранг одноразовые', () => {
  const { rolloverUserSeason } = require('../game-season');
  const user = {
    gameSeasonId: 'gs0',
    claimedRankTiers: ['t1', 't2', 't3'],
  };
  rolloverUserSeason(user, Date.now());

  // Решение владельца: сундуки за ранг мощи — одноразовые. Анти-чит ключ
  // `rank:tN` несезонный (90 дней): обнуление списка показывало сундуки
  // доступными в UI, а через 90 дней позволяло забрать 465💎 повторно.
  assert.deepEqual(user.claimedRankTiers, ['t1', 't2', 't3'], 'список клеймов переживает ролловер');
});

  it('сезонный ролловер чистит researchQueue, но сохраняет завершённые тиры', () => {
  const { rolloverUserSeason, buildSeasonResetPreview } = require('../game-season');
  const user = {
    gameSeasonId: 'gs0',
    research: { production: 3, metallurgy: 1 },
    researchQueue: { nodeId: 'production', targetTier: 4, finishAt: Date.now() + 3600e3 },
  };
  const preview = buildSeasonResetPreview(user, Date.now());
  assert.equal(preview.activeResearch, true, 'превью предупреждает о сгоревшем исследовании');

  rolloverUserSeason(user, Date.now());

  // Институт откатывается к 1 уровню вместе с городом — незавершённое
  // исследование сгорает, как и стройка. Завершённые тиры НЕ сбрасываются.
  assert.equal(user.researchQueue, null, 'активная очередь исследований сгорает');
  assert.deepEqual(user.research, { production: 3, metallurgy: 1 }, 'завершённые тиры остаются');
});

  it('ensureUserGameSeason при новом сезоне делает ролловер, а не полный вайп', () => {
  const { ensureUserGameSeason, currentGameSeason } = require('../game-season');
  const now = Date.now();
  const user = {
    gameSeasonId: 'gs-старый',
    resources: { gold: 777 },
    lordLevel: 15,
    heroes: [{ uid: 'h', level: 33, skills: [] }],
  };
  const result = ensureUserGameSeason(user, now);

  assert.equal(result.reset, true);
  assert.equal(result.rollover, true);
  assert.equal(user.gameSeasonId, currentGameSeason(now).seasonId);
  assert.equal(user.resources.gold, 12000, 'мягкие ресурсы стартовые');
  assert.equal(user.lordLevel, 15);
  assert.equal(user.heroes[0].level, 33);
});

  it('сезонный ролловер сохраняет заработанные алмазы', () => {
  const { rolloverUserSeason } = require('../game-season');
  const user = {
    gameSeasonId: 'gs0',
    purchasedCrystalsBalance: 100,
    resources: { gold: 500000, wood: 9000, stone: 8000, iron: 4000, crystals: 900, summonCards: 12 },
  };
  rolloverUserSeason(user, Date.now());

  // Решение владельца: алмазы не сгорают вообще — ни заработанные, ни купленные.
  assert.equal(user.resources.crystals, 900, 'весь баланс алмазов переживает сезон');
  assert.equal(user.resources.summonCards, 12, 'карты призыва остаются');
  assert.equal(user.resources.gold, 12000, 'мягкие ресурсы сброшены к стартовым');
  assert.equal(user.resources.iron, 0);
});

  it('лидерборд до входа игрока не даёт двойной мягкий сброс рейтинга', () => {
  const { buildPvpLeaderboard } = require('../pvp-season');
  const { ensureUserGameSeason } = require('../game-season');
  const now = Date.now();
  const staleSeasonId = 'gs-старый';
  const user = {
    id: 'late-joiner',
    gameSeasonId: staleSeasonId,
    seasonId: staleSeasonId,
    arenaRating: 1600,
    seasonPoints: 2400,
    heroes: [{ uid: 'h1', level: 30, skills: [] }],
  };

  // Лидерборд строится ДО входа игрока: чужой устаревший профиль не мутируем.
  buildPvpLeaderboard({ [user.id]: user }, () => 1000, 50);
  assert.equal(user.arenaRating, 1600, 'лидерборд не трогает рейтинг до ролловера');
  assert.equal(user.seasonId, staleSeasonId, 'лидерборд не проставляет seasonId');

  // 2.0.21: сброс арены полный, но по-прежнему ОДНОРАЗОВЫЙ — повторный вход в
  // том же сезоне рейтинг не трогает (проверка по seasonId).
  ensureUserGameSeason(user, now);
  assert.equal(user.arenaRating, 1000);
  user.arenaRating = 1450;
  ensureUserGameSeason(user, now);
  assert.equal(user.arenaRating, 1450, 'второй вход не должен сбрасывать заново');
});

  it('авторолловер создаёт лёгкий архив с returningCampaign и seasonFinale (1.4.9)', () => {
  const { rolloverUserSeason, restoreSeasonArchive } = require('../game-season');
  const user = {
    gameSeasonId: 'gs0',
    resources: { gold: 500000, crystals: 100 },
    buildings: { kazarma: { level: 10 } },
    returningCampaign: { startedAt: 123, quests: [{ id: 'return_battles', progress: 3 }] },
    seasonFinale: { bossHp: 5000, attempts: 2 },
  };
  const result = rolloverUserSeason(user, Date.now());

  assert.ok(result.archiveId, 'ролловер вернул archiveId');
  assert.equal(user.seasonArchives.length, 1, 'архив создан при авторолловере');
  const archive = user.seasonArchives[0];
  assert.equal(archive.seasonId, 'gs0');
  // 1.4.9: кампания возвращения и финал сезона попадают в бэкап — раньше
  // SEASONAL_BACKUP_FIELDS их не включал, и откат терял оба состояния.
  assert.deepEqual(archive.progress.returningCampaign, { startedAt: 123, quests: [{ id: 'return_battles', progress: 3 }] });
  assert.deepEqual(archive.progress.seasonFinale, { bossHp: 5000, attempts: 2 });
  assert.equal(archive.progress.castleLevel, undefined, 'castleLevel не был задан — клонируется как есть');
  assert.equal(archive.progress.buildings.kazarma.level, 10, 'город сохранён до обнуления');

  // Откат возвращает обнулённый ролловером финал.
  assert.equal(user.seasonFinale, null, 'финал обнулён ролловером');
  assert.equal(restoreSeasonArchive(user, result.archiveId), true);
  assert.deepEqual(user.seasonFinale, { bossHp: 5000, attempts: 2 }, 'архив восстанавливает финал');
});

  it('повторный ролловер того же сезона не дублирует архив', () => {
  const { rolloverUserSeason } = require('../game-season');
  const user = {
    gameSeasonId: 'gs0',
    seasonArchives: [{ archiveId: 'season_gs0_1', seasonId: 'gs0', progress: {} }],
    resources: { gold: 500000 },
  };
  const result = rolloverUserSeason(user, Date.now());

  assert.equal(result.archiveId, null, 'архив того же сезона уже есть — не дублируем');
  assert.equal(user.seasonArchives.length, 1, 'дубля архива нет');
  assert.equal(user.seasonArchives[0].archiveId, 'season_gs0_1', 'существующий архив не перезаписан');
});

  it('откат архива привязывается к текущему сезону и не провоцирует повторный ролловер (1.5.2)', () => {
  const { rolloverUserSeason, restoreSeasonArchive, ensureUserGameSeason, currentGameSeason } = require('../game-season');
  const now = Date.now();
  const season = currentGameSeason(now);
  const user = {
    gameSeasonId: 'gs0',
    seasonId: 'gs0',
    resources: { gold: 500000, crystals: 100 },
    lordLevel: 20,
  };

  const rolled = rolloverUserSeason(user, now);
  assert.equal(user.resources.gold, 12000, 'ролловер обнулил город');
  assert.ok(rolled.archiveId, 'архив создан');

  assert.equal(restoreSeasonArchive(user, rolled.archiveId, now), true);
  assert.equal(user.resources.gold, 500000, 'контент архива восстановлен');
  assert.equal(user.gameSeasonId, season.seasonId, 'restore штампует текущий gameSeasonId');
  assert.equal(user.seasonId, season.seasonId, 'restore штампует текущий seasonId');

  // Раньше следующий запрос видел «устаревший» gameSeasonId из бэкапа и делал
  // повторный ролловер, затирая восстановленное (дедуп архива мешал спастись).
  const ensured = ensureUserGameSeason(user, now);
  assert.equal(ensured.reset, false, 'повторного ролловера после отката нет');
  assert.equal(user.resources.gold, 500000, 'восстановленное не затирается');
  assert.equal(user.seasonArchives.length, 1, 'архив не дублируется');
});

  it('сезонный ролловер удаляет наградные письма, новости остаются (1.5.2)', () => {
  const { rolloverUserSeason } = require('../game-season');
  const user = {
    gameSeasonId: 'gs0',
    resources: { gold: 500000 },
    mailbox: [
      { id: 'reward', title: 'Награда', rewards: { gold: 100000, crystals: 50 } },
      { id: 'news', title: 'Новости', rewards: {} },
      { id: 'negative', title: 'Штраф', rewards: { gold: -100 } },
      { id: 'bare', title: 'Без поля rewards' },
    ],
  };
  rolloverUserSeason(user, Date.now());

  // Тот же фильтр, что у hardReset: письма с положительными наградами не
  // переживают смену сезона — иначе неклеймленные награды обходят сброс ресурсов.
  assert.deepEqual(user.mailbox.map((mail) => mail.id), ['news', 'negative', 'bare']);
});
});
