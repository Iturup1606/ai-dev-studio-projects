/**
 * Мировой босс (1.9.2) — API. Логика события в backend/world-boss.js.
 *
 *   GET  /api/world-boss/state/:userId — босс, окно, общий HP, личный прогресс
 *   POST /api/world-boss/attack        — бой (battleResult + battleMeta)
 *   POST /api/world-boss/claim         — забрать порог личного урона
 *   POST /api/world-boss/claim-rank    — забрать награду суточного рейтинга
 *
 * Что здесь важно и почему:
 *  • Состояние ОБЩЕЕ для всех игроков (запас HP, чужой урон, рейтинг), поэтому
 *    мутации идут через тот же блоб, что и мир альянсов, и сохраняются вместе
 *    с ним — отдельного хранилища событию не нужно.
 *  • Награды события НЕ проходят через capRewardCrystals: по спеке они вне
 *    дневных лимитов. Чтобы это не стало дырой, каждая выдача одноразовая и
 *    защищена журналом (claimed / rankClaimed) внутри состояния события.
 *  • Повтор запроса (обновление страницы, ретрай сети, CAS-конфликт) не должен
 *    выдавать награду дважды: атака идёт через withIdempotentResult, выдачи —
 *    через журнал, который проверяется и помечается в одной операции.
 */
const { hashBattleLog } = require('../battle-log');
const wb = require('../world-boss');
const wbShop = require('../world-boss-shop');

/**
 * Во сколько раз усилены атакующие статы боевой копии мирового босса (1.9.64).
 * Обоснование и замеры — у места применения, в buildWorldBossTeam.
 */
/**
 * Мировой босс ОДИН И ТОТ ЖЕ для всех (1.9.64, решение владельца).
 *
 * Как было и почему меняем. Боевая копия подгонялась под игрока: статы считались
 * от мощи его отряда, HP — от здоровья отряда. Из-за этого сильный игрок дрался
 * с пропорционально более злым боссом и мог нанести МЕНЬШЕ слабого — ровно та
 * жалоба, с которой всё началось: игрок с 13.8К мощи обошёл игрока с 54.1К.
 *
 * Новая модель. Смысл события — не победить босса, а нанести как можно больше
 * урона. Поэтому босс общий и заведомо сильнее любого отряда: новичок наносит
 * мало и гибнет, развитый отряд живёт дольше и наносит в разы больше. Прокачка
 * героев напрямую и предсказуемо превращается в место в рейтинге.
 *
 * Замер на боевом расчёте (30 раундов, 20 боёв на состав):
 *   новичок (эпики 15 ур.)      8,7К урона, гибнет к 10-му раунду
 *   середняк (леги 30 ур., 2★)  920К урона, гибнет к 15-му
 *   развитый (леги 45 ур., 5★)  2,26М урона, доживает до 27-го
 * HP копии заведомо больше, чем снимет любой отряд: добить её нельзя, это
 * счётчик вклада, а не цель.
 */
const BOSS_STAT_BASE = 8000;
const BOSS_COPY_HP = 30_000_000;
const { MATERIALS_BY_RARITY } = require('../craft-config');
const { loadPlayerCards } = require('../player-cards');
const { displayLordName } = require('../lord-name');
const { isQaUser } = require('../qa-accounts');
// У босса раунды — бюджет урона: бой обязан держать прежний предел (см.
// combat-engine: явный maxRounds = бюджетный режим, поведение не менялось).
const { BOSS_BATTLE_ROUNDS } = require('../combat-engine');

function registerWorldBossRoutes(app, deps) {
  const {
    users,
    ac,
    publicState,
    saveDataToDisk,
    respondPersistError,
    withIdempotentResult,
    requireServerBattleTeam,
    buildPlayerBattleTeam,
    simulateBattle,
    applyBattleDmg,
    applyPassiveIncome,
    addMaterial,
    getWorldBoss,
    // Сквозное чтение состояния из KV (1.9.17). Без него инстанс отвечает по
    // своей копии, загруженной при холодном старте, и один игрок видит разный
    // общий урон и разный рейтинг с телефона и с ПК. Вызывать ОБЯЗАТЕЛЬНО в
    // начале каждого обработчика — до чтения состояния и до его мутаций.
    refreshWorldBoss = null,
    // Запись состояния события в его собственный ключ KV. Раньше событие ехало
    // в блобе гильдий, который переписывается на каждое действие любого игрока:
    // под нагрузкой CAS-повторы кончались и урон терялся молча.
    persistWorldBoss = null,
    // Атомарное применение урона (Lua в Redis) и принятие результата в живую
    // копию инстанса.
    applyWorldBossAttack = null,
    adoptWorldBoss = null,
    teamPowerSum,
    findUser,
    storage = null,
  } = deps;

  const world = () => getWorldBoss();
  const syncWorld = async () => (refreshWorldBoss ? refreshWorldBoss() : world());
  const saveWorld = async () => (persistWorldBoss ? persistWorldBoss() : null);
  /**
   * Атомарная атака в KV. Успех сразу принимаем в живую копию инстанса —
   * иначе он продолжит считать от своей, уже устаревшей версии.
   */
  const applyAttack = async (params) => {
    if (!applyWorldBossAttack) return { ok: false, reason: 'unsupported' };
    const res = await applyWorldBossAttack(params);
    if (res?.ok && res.state && adoptWorldBoss) adoptWorldBoss(res.state);
    return res || { ok: false, reason: 'unsupported' };
  };

  /**
   * Имена лордов для рейтинга. Берём карточки игроков (тот же лёгкий индекс,
   * что у лидербордов: ~350 Б против ~85 КБ профиля), свежие профили из памяти
   * накрываем сверху. Нужен именно резолвер, а не id на клиенте: чужой
   * идентификатор аккаунта наружу не отдаём.
   */
  async function nameResolver() {
    let cards = null;
    try {
      cards = await loadPlayerCards(storage);
    } catch { /* индекса нет — обойдёмся профилями из памяти */ }
    return (id) => {
      const live = users[id];
      if (live) return displayLordName(live);
      const card = cards?.[id];
      return card?.name || null;
    };
  }

  async function loadUser(userId) {
    return users[userId] || (findUser ? await findUser(userId) : null);
  }

  /**
   * Состояние суток. Потолок HP считает сам world-boss.js по ВЧЕРАШНИМ
   * участникам (см. plannedMaxHp); здесь только прокидываем фильтр
   * QA-аккаунтов и логируем факт создания/поднятия потолка.
   */
  function stateFor(now) {
    const w = world();
    const before = { maxHp: w?.current?.maxHp || 0, date: w?.current?.date || null };
    const state = wb.ensureWorldBossState(w, now, { isQa: isQaUser }).current;
    if (state.date !== before.date) {
      console.log('[world-boss][day-opened]', JSON.stringify({
        date: state.date,
        participantsYesterday: wb.participantsOf(w.previous, isQaUser) ?? null,
        maxHp: state.maxHp,
      }));
    } else if (state.maxHp > before.maxHp) {
      console.log('[world-boss][cap-raised]', JSON.stringify({
        date: state.date, from: before.maxHp, to: state.maxHp, hp: state.hp,
      }));
    }
    return state;
  }

  /** Мощь боевого отряда — база личной нормы урона. */
  function teamPowerOf(user) {
    const built = buildPlayerBattleTeam(user, { isPvp: false });
    return built.ok ? teamPowerSum(built.team) : 0;
  }

  /** Детерминированный выбор материалов порога (сид — игрок + порог + дата). */
  function pickMaterials(spec, seed) {
    const out = [];
    let h = 0;
    for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    for (const [rarity, count] of Object.entries(spec || {})) {
      const pool = MATERIALS_BY_RARITY[rarity] || [];
      for (let i = 0; i < count; i += 1) {
        h = (h * 1103515245 + 12345) >>> 0;
        out.push(pool[h % pool.length]);
      }
    }
    return out;
  }

  // ── GET /api/world-boss/state/:userId ──
  app.get('/api/world-boss/state/:userId', async (req, res) => {
    try {
      await syncWorld();
      const user = await loadUser(req.params.userId);
      if (!user) return res.status(404).json({ error: 'not found' });
      const now = Date.now();
      stateFor(now);
      res.json({
        ...wb.publicWorldBoss(world(), user.id, now, {
          teamPower: teamPowerOf(user),
          nameOf: await nameResolver(),
        }),
        // Обменник едет вместе с состоянием события: отдельный запрос ради
        // витрины из одиннадцати строк не нужен, а экран не должен считать ни
        // цены, ни остатки недельных лимитов сам.
        shop: wbShop.publicWorldBossShop(user, now),
      });
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── POST /api/world-boss/shop/buy (обменник осколков, 1.9.65) ──
  //
  // Покупка идёт через withIdempotentResult — тем же путём, что и атака по
  // боссу. Ключ повтора берётся из securityContext.requestId, который клиент
  // шлёт заголовком: двойное нажатие, ретрай по сети или дубль от холодного
  // старта не спишут осколки второй раз, а вернут ТОТ ЖЕ ответ. Без этого
  // игрок при плохой связи платил бы дважды за один товар.
  app.post('/api/world-boss/shop/buy', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(
        req.body?.userId,
        req.securityContext?.requestId,
        async (user, markResult) => {
          if (!user) return { status: 404, body: { error: 'not found' } };
          const now = Date.now();
          const out = wbShop.buyWorldBossLot(user, req.body?.lotId, req.body?.qty ?? 1, now);
          if (!out.ok) {
            // Отказ НЕ помечаем как обработанный: игрок докопит осколки и
            // повторит тем же запросом — он должен пройти.
            return {
              status: 400,
              body: { error: out.error, code: out.error, need: out.need, have: out.have },
            };
          }
          const result = {
            status: 200,
            body: { ...out, shop: wbShop.publicWorldBossShop(user, now), user: publicState(user) },
          };
          markResult(result);
          // Сохранение обязательно: без него обмен жил только в памяти инстанса,
          // и запрос, попавший на другой (холодный) инстанс, читал KV без
          // покупки и записывал откат — «осколки вернулись, товар пропал».
          await saveDataToDisk(user.id);
          return result;
        },
      );
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── POST /api/world-boss/attack ──
  async function attackOp(req, user, markResult) {
    if (!user) return { status: 404, body: { error: 'not found' } };
    await syncWorld();
    const now = Date.now();
    const requestId = req.securityContext?.requestId;
    const state = stateFor(now);
    const win = wb.windowState(now);

    if (!win.active) {
      return {
        status: 409,
        body: { error: 'Мировой босс появится позже', code: 'WORLD_BOSS_CLOSED', msUntilNext: win.msUntilNext },
      };
    }
    // Босс с нулевым запасом НЕ закрывает событие: убийство — коллективное
    // достижение (баннер по полю `defeated`), а не конец суток. Раньше здесь
    // стоял 409 WORLD_BOSS_DEAD, и все, кто не успел до упора в ноль, теряли
    // оставшиеся атаки, место в рейтинге и прогресс к личным порогам — притом
    // что награды за добивание в игре нет вообще.
    if (wb.attacksLeft(state, user.id, now) <= 0) {
      return {
        status: 429,
        body: { error: 'Атаки в этом окне закончились', code: 'WORLD_BOSS_NO_ATTACKS', msUntilNext: win.msLeft },
      };
    }

    const teamCheck = requireServerBattleTeam(user);
    if (!teamCheck.ok) return { status: teamCheck.status, body: { error: teamCheck.error, code: teamCheck.code } };

    applyPassiveIncome(user);
    const built = buildPlayerBattleTeam(user, { isPvp: false });
    if (!built.ok) return { status: built.status || 400, body: { error: built.error, code: built.code } };

    // Босс — «мешок HP» на общий запас: цель боя не убить его за раз, а снять
    // как можно больше. Поэтому у боевой копии огромный HP, а урон по игроку
    // умеренный (иначе отряд гибнет на первой же атаке и урон не копится).
    const bossTeam = buildWorldBossTeam(state, built.team);
    ac.runAntiAbuseChecks(user, 'battle', req, { route: 'world_boss', bossId: state.bossId });

    const seed = `world_boss_${state.date}_${user.id}_${requestId || now}`;
    const result = simulateBattle(built.team, bossTeam, null, { seed, maxRounds: BOSS_BATTLE_ROUNDS });
    const battleLogHash = hashBattleLog(result);
    applyBattleDmg(user, built.heroUids, 0.5, { won: result.winner === 'A' });

    // Урон по боссу = сколько сняли с его боевой копии.
    const bossUnit = (result.teamBResult || [])[0] || {};
    const rawDamage = Math.max(0, (bossUnit.maxHp || 0) - (bossUnit.hpLeft || 0));

    // Списание попытки и запись урона — ОДНОЙ атомарной операцией в KV.
    // Read-modify-write здесь не годится: в окне атаки по состоянию пишут все
    // одновременно, и при двенадцати параллельных ударах CAS-путь терял
    // половину — игрок видел урон в ответе, а в общем запасе его не было.
    // Заодно атомарно копятся счётчики капа DoT (наблюдаемость фикса §10).
    const applied = await applyAttack({
      userId: user.id,
      damage: rawDamage,
      date: state.date,
      windowIndex: win.activeIndex,
      attacksPerWindow: wb.ATTACKS_PER_WINDOW,
      dotTicksCapped: result.dotTicksCapped || 0,
      dotTicksTotal: result.dotTicksTotal || 0,
    });
    let dealt;
    if (applied.ok) {
      dealt = applied.dealt;
    } else if (applied.reason === 'no_attacks') {
      return {
        status: 429,
        body: { error: 'Атаки в этом окне закончились', code: 'WORLD_BOSS_NO_ATTACKS', msUntilNext: win.msLeft },
      };
    } else {
      // Откат на прежний путь: файловый режим, отсутствующее состояние в KV
      // (первая атака после переезда ключа) или недоступный скрипт.
      wb.spendAttack(state, user.id, now);
      dealt = wb.applyDamage(state, user.id, rawDamage, now);
      wb.addDotTickCounters(state, {
        capped: result.dotTicksCapped || 0,
        total: result.dotTicksTotal || 0,
      });
      // Запись ДО ответа: не прошла — честный 503 и повтор, а не урон,
      // которого нет в общем запасе.
      await saveWorld();
    }

    // Имена для рейтинга резолвим один раз на ответ: карточки игроков читаются
    // из KV, дёргать их на каждую строку было бы дорого.
    const names = await nameResolver();
    const response = {
      status: 200,
      body: {
        result,
        battleLogHash,
        damage: dealt,
        battleMeta: {
          mode: 'world_boss',
          backgroundTheme: 'siege-throne',
          enemies: [{
            name: bossTeam[0].name,
            nameKey: bossTeam[0].nameKey || null,
            image: bossTeam[0].image,
            templateId: bossTeam[0].templateId,
            monsterId: bossTeam[0].monsterId,
            role: bossTeam[0].role,
            weakTo: bossTeam[0].weakTo,
            level: bossTeam[0].level,
            isBoss: true,
          }],
        },
        worldBoss: wb.publicWorldBoss(world(), user.id, now, { teamPower: teamPowerSum(built.team), nameOf: names }),
        user: publicState(user),
      },
    };
    markResult(response);
    await saveDataToDisk(user.id);
    return response;
  }

  app.post('/api/world-boss/attack', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(
        req.body?.userId,
        req.securityContext?.requestId,
        (user, markResult) => attackOp(req, user, markResult),
      );
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── POST /api/world-boss/claim (порог личного урона) ──
  app.post('/api/world-boss/claim', async (req, res) => {
    try {
      await syncWorld();
      const user = await loadUser(req.body?.userId);
      if (!user) return res.status(404).json({ error: 'not found' });
      const now = Date.now();
      const state = stateFor(now);
      const norm = wb.worldBossDailyNorm(teamPowerOf(user));
      const pending = wb.pendingMilestones(state, user.id, norm);
      if (!pending.length) {
        return res.status(400).json({ error: 'Нечего забирать', code: 'WORLD_BOSS_NOTHING_TO_CLAIM' });
      }

      const granted = { gold: 0, crystals: 0, summonCards: 0, shards: 0, materials: [] };
      const taken = pending.filter((m) => wb.markMilestoneClaimed(state, user.id, m.pct));
      if (!taken.length) {
        return res.status(400).json({ error: 'Нечего забирать', code: 'WORLD_BOSS_NOTHING_TO_CLAIM' });
      }
      // Журнал уезжает в KV ДО выдачи: если запись не прошла — 503 и ничего не
      // выдано; если прошла — повтор запроса уже не пройдёт проверку журнала.
      await saveWorld();
      for (const m of taken) {
        granted.gold += m.gold || 0;
        granted.crystals += m.crystals || 0;
        granted.summonCards += m.summonCards || 0;
        granted.shards += m.shards || 0;
        for (const id of pickMaterials(m.materials, `${state.date}_${user.id}_${m.pct}`)) {
          addMaterial(user, id, 1);
          granted.materials.push(id);
        }
      }

      // Награды события идут МИМО дневного капа алмазов — так в спеке.
      user.resources = user.resources || {};
      if (granted.gold) {
        ac.applyResourceChange(user, { gold: granted.gold }, {
          actionType: 'world_boss_milestone',
          requestId: req.securityContext?.requestId,
          meta: { date: state.date },
        });
      }
      if (granted.crystals) user.resources.crystals = (user.resources.crystals || 0) + granted.crystals;
      if (granted.summonCards) user.resources.summonCards = (user.resources.summonCards || 0) + granted.summonCards;
      if (granted.shards) addMaterial(user, 'world_boss_shard', granted.shards);
      // Трофеи охоты — валюта обменника события (1.9.57).

      await saveDataToDisk(user.id);
      res.json({
        granted,
        worldBoss: wb.publicWorldBoss(world(), user.id, now, { teamPower: teamPowerOf(user), nameOf: await nameResolver() }),
        user: publicState(user),
      });
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── POST /api/world-boss/claim-rank (награда суточного рейтинга) ──
  app.post('/api/world-boss/claim-rank', async (req, res) => {
    try {
      await syncWorld();
      const user = await loadUser(req.body?.userId);
      if (!user) return res.status(404).json({ error: 'not found' });
      const now = Date.now();
      const w = wb.ensureWorldBossState(world(), now, { isQa: isQaUser });
      // Награда за ЗАКРЫТЫЕ сутки: текущие ещё идут, брать нечего.
      const state = [w.previous, w.current].find((s) => s?.closed && !s.rankClaimed?.[user.id] && wb.rankOf(s, user.id));
      if (!state) {
        return res.status(400).json({ error: 'Рейтинг ещё не закрыт или награда уже получена', code: 'WORLD_BOSS_RANK_UNAVAILABLE' });
      }
      const rank = wb.rankOf(state, user.id);
      const reward = wb.rankRewardFor(rank);
      state.rankClaimed = state.rankClaimed || {};
      state.rankClaimed[user.id] = true;
      // Журнал в KV ДО выдачи — та же схема, что у порогов личного урона.
      await saveWorld();

      user.resources = user.resources || {};
      if (reward.crystals) user.resources.crystals = (user.resources.crystals || 0) + reward.crystals;
      if (reward.shards) addMaterial(user, 'world_boss_shard', reward.shards);
      if (reward.frame) {
        user.ownedCosmetics = Array.isArray(user.ownedCosmetics) ? user.ownedCosmetics : [];
        if (!user.ownedCosmetics.includes(wb.CHAMPION_FRAME)) user.ownedCosmetics.push(wb.CHAMPION_FRAME);
        // Рамка временная: держится до закрытия следующего рейтинга.
        user.temporaryCosmetics = { ...(user.temporaryCosmetics || {}), [wb.CHAMPION_FRAME]: state.date };
      }

      await saveDataToDisk(user.id);
      res.json({
        rank,
        reward: { crystals: reward.crystals || 0, shards: reward.shards || 0, frame: reward.frame || null },
        worldBoss: wb.publicWorldBoss(world(), user.id, now, { teamPower: teamPowerOf(user), nameOf: await nameResolver() }),
        user: publicState(user),
      });
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  /**
   * Боевая копия босса: архетип из таблицы + HP, рассчитанный так, чтобы
   * отряд успевал бить весь бой, а не убивал цель за пару раундов. Урон босса
   * умеренный: событие про накопление урона, а не про вайп отряда.
   */
  function buildWorldBossTeam(state, playerTeam) {
    const boss = wb.WORLD_BOSSES.find((b) => b.id === state.bossId) || wb.WORLD_BOSSES[0];
    const level = Math.round(playerTeam.reduce((s, f) => s + (f.level || 1), 0) / Math.max(1, playerTeam.length));
    return [{
      templateId: boss.id,
      monsterId: boss.id,
      unitType: 'monster',
      name: boss.name,
      nameKey: `worldBoss.name.${boss.id}`,
      element: boss.element,
      rarity: 'mythic',
      // РОЛЬ обязана ехать в бой явно. Без неё движок выводил роль из статов
      // (prep: role || inferRole) и для ВСЕХ боссов получал «танка» — из-за
      // огромной выносливости. Последствия были два, и оба били по рейтингу:
      //   1. кольцо контр «маг бьёт танка» давало магам +18% по любому боссу,
      //      которого они бить не должны: замер по Морвелле +27%, по Таросу
      //      +18% незаработанного урона;
      //   2. у босса-мага (Морвелла) статы заданы через int, а урон движок
      //      считал от str — то есть сам босс бил слабее задуманного.
      // Отсюда и жалоба «кто-то наносит аномальный урон»: место в рейтинге
      // решал класс героев, а не сила отряда.
      role: boss.role,
      // Уровень берём у отряда только ради подписи на экране: на числа он не
      // влияет, статы ниже фиксированные.
      level,
      stats: {
        str: boss.role === 'mage' ? Math.round(BOSS_STAT_BASE * 0.4) : Math.round(BOSS_STAT_BASE * 0.8),
        int: boss.role === 'mage' ? Math.round(BOSS_STAT_BASE * 0.8) : Math.round(BOSS_STAT_BASE * 0.4),
        sta: BOSS_STAT_BASE * 6,
        agi: Math.round(BOSS_STAT_BASE * 0.5),
        acc: Math.round(BOSS_STAT_BASE * 0.5),
      },
      maxHp: BOSS_COPY_HP,
      hp: BOSS_COPY_HP,
      image: boss.image || null,
      weakTo: boss.weakTo,
      isBoss: true,
      // Кап DoT-тиков (combat-engine DOT_TICK_CAP_MULT): у копии фиксированные
      // 30M HP, иначе тик «% от maxHp цели» в сотни раз превосходит удар героя.
      // Только мировой босс: ежедневный (HP = 1.2× отряда — тик соразмерен
      // ударам), гильдейский (свой боевой кап 20% maxHp) и боссы подземелья
      // (HP этажа соразмерно ударам) флаг не получают — там аномалии нет.
      capDotTicks: true,
    }];
  }
}

module.exports = { registerWorldBossRoutes };
