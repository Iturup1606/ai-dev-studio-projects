/**
 * Мировой босс (1.9.2) — API. Логика события в backend/world-boss.js.
 *
 *   GET  /api/world-boss/state/:userId — босс, окно, общий HP, личный прогресс
 *   POST /api/world-boss/attack        — бой (battleResult + battleMeta)
 *   POST /api/world-boss/claim         — забрать порог личного урона
 *   POST /api/world-boss/claim-rank    — добрать награду рейтинга вручную
 *
 * Награды суточного рейтинга уезжают САМИ, почтой (world-boss-payout.js):
 * ручная кнопка была заперта навсегда, потому что клиент включал её по
 * `current.closed`, а этот флаг не бывает истиной ни в одну секунду суток.
 * Роут claim-rank оставлен добором — на случай, если рассылка не дошла.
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
const { payoutClosedRankings, payoutPending, markPaid } = require('../world-boss-payout');
const { deliverRewardMail } = require('../mail-system');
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
/**
 * 1.9.81. Множитель УДАРА босса (оборона не трогается).
 *
 * Жалоба «утром 2М, днём 800К, каждый день лотерея» подтвердилась замером:
 * один и тот же отряд против одного и того же босса, 300 прогонов, меняется
 * только сид — коридор p10–p90 был ×1,64, худший к лучшему ×3,5. При этом весь
 * выигрыш от прокачки «середняк → развитый» = ×1,85, то есть шум одного
 * порядка с прогрессом: игрок качается и не видит результата.
 *
 * Источник разброса — НЕ кубик урона и не криты сами по себе (заморозка каждого
 * по отдельности почти не сужала коридор), а ЛОТЕРЕЯ ВЫЖИВАНИЯ: босс успевал
 * выкосить отряд, и сколько героев доживёт до 24-го раунда, столько урона и
 * набежит. Замер с бессмертным отрядом: коридор падает до ×1,32, средний урон
 * растёт втрое — то есть почти весь разброс был «кого убили раньше».
 *
 * Подбор по сетке (доля боёв, где отряд дожил до конца / коридор p90/p10):
 *   ×1,0 — 0% / ×1,64      ×0,4 — 100% / ×1,41
 *   ×0,6 — 2% / ×1,50      ×0,25 — 100% / ×1,39
 * Колено на 0,4: дальше живучесть уже 100%, а коридор почти не сужается.
 *
 * Побочно это чинит и «раунды не идут до конца»: отряд доживает до предела
 * бюджета, а не обрывается посреди боя.
 *
 * Замысел «босс бьёт умеренно, иначе отряд гибнет на первой атаке и урон не
 * копится» был записан здесь с самого начала — он просто был промахнут числом.
 */
/**
 * 1.9.82: сила удара возвращена к полной (решение владельца).
 *
 * Прежние 0,45 держали отряд живым до последнего раунда — но смысл события в
 * том, чтобы НАНЕСТИ КАК МОЖНО БОЛЬШЕ, а не выстоять; доживать необязательно, и
 * сильный босс даёт цель, к которой тянуться. Разброс, которым за это раньше
 * платили, снят другим способом — ровным ударом босса (steadyDamage ниже), а не
 * ослаблением: замер при полной силе показал коридор ×1,78 с кубиком против
 * ×1,57 без него.
 */
const BOSS_ATTACK_SCALE = 1;
/**
 * Собственная митигация босса — рычаг ЕГО СИЛЫ (просьба владельца «подними
 * силу босса»).
 *
 * Почему не атакой. Атака упирается в обрыв: ×0,45 — отряд доживает до конца в
 * 97% боёв, ×0,5 — уже в 66%, ×0,55 — в 21%, и вместе с живучестью обратно
 * возвращается лотерея (коридор p90/p10 ползёт с ×1,44 к ×1,51). То есть выше
 * 0,45 «сила» покупается ровно тем разбросом, который мы только что убрали.
 *
 * Митигация так себя не ведёт: урон по боссу падает пропорционально, а
 * живучесть отряда и коридор не двигаются вовсе. Замер (300 прогонов, атака
 * ×0,45): 0% → 222K урона, 20% → 178K, 30% → 155K, 50% → 111K; коридор во всех
 * случаях ×1,44, отряд доживает в 97%.
 *
 * 2.0.x (просьба владельца «босс должен быть сильнее» — рейтинг по нанесённому
 * урону, босс должен быть крепким мешком): поднято 0,30 → 0,65. Босс заметно
 * толще (урон по нему падает пропорционально: замерная модель ×0,30→155K,
 * ×0,50→111K, дальше по той же прямой), но по устройству митигации это НЕ
 * трогает ни коридор p90/p10 (стабильный ×1,44), ни живучесть отряда — раунды
 * идут до конца, лотереи нет. То есть рейтинг остаётся честным «кто сильнее —
 * тот снял больше», просто числа стали весомее. Атаку для «силы» не трогаем:
 * выше ×0,45 она обрывает живучесть и возвращает разброс (см. выше).
 *
 * Урон по цели в движке НЕ зависит от её выносливости — снижение идёт только
 * через пул митигации (absorb + щит + defensePct, общий кап 0,80). Поэтому
 * поднимать боссу sta бессмысленно: это не сделало бы его крепче. 0,65 ещё
 * оставляет запас до капа под самобаф-щит босса (Каменная кожа).
 */
const BOSS_DEFENSE_PCT = 0.65;
/** Уровень босса — общий для всех. Подпись на экране, на бой не влияет. */
const BOSS_LEVEL = 60;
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
    // 1.9.81: заряды баффов должен тратить и босс. Раньше не тратил вовсе —
    // купленный бафф висел сутками и работал по боссу бесконечно (жалоба
    // «получаешь 2 баффа выносливости и они держатся 2–3 дня»).
    consumeCraftBuffBattle,
    applyPassiveIncome,
    addMaterial,
    // Разбор боя и снимок мощи — для экрана итога: игрок должен видеть, КТО и
    // сколько внёс, иначе учиться на бое не на чем (просьба игроков 2.0.4).
    buildCombatReport = () => null,
    buildBattleTeamSnapshot = () => null,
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
   * Купленные за алмазы попытки — АВТОРИТЕТНЫЙ счётчик в ПРОФИЛЕ игрока
   * (user.worldBossPurchased = { date, count }), а не в world blob (аудит 3-4).
   *
   * Почему переехали. Списание алмазов живёт в профиле, а счётчик жил в blob —
   * два хранилища, два коммита. При CAS-retry тела op они расходились в обе
   * стороны: blob закоммичен, профиль откатился — попытка доставалась
   * бесплатно; профиль задедупил списание (claim жив), а blob откатился —
   * игрок заплатил и не получил ничего. Маркер requestId в blob (как
   * markGuildProcessed в гильд-мире) здесь НЕ работает: mergeWorldBossDay
   * собирает результат из remote-копии и неизвестные локальные поля роняет —
   * маркер терялся бы ровно на том конфликте, для которого нужен. Профиль же
   * коммитится ОДНИМ saveDataToDisk вместе со списанием и replay-записью.
   *
   * Счётчик в blob (state.purchased) остаётся ЗЕРКАЛОМ: его читают attackCap
   * (лимит в атомарном Lua-пути), attacksLeft и витрина. Чужая дата в записи
   * профиля = 0: счётчик обнуляется сменой суток естественно, как и blob.
   */
  function profilePurchased(user, date) {
    const rec = user?.worldBossPurchased;
    if (!rec || typeof rec !== 'object' || rec.date !== date) return 0;
    return Math.max(0, Math.min(wb.PURCHASABLE_ATTACKS, Number(rec.count) || 0));
  }

  function setProfilePurchased(user, date, count) {
    user.worldBossPurchased = { date, count };
  }

  /**
   * Поднять зеркало purchased в живой копии blob до профильного значения —
   * ТОЛЬКО в памяти, без saveWorld (вызывающий решает, коммитить ли).
   * Зеркало могло отстать (тихий CAS-конфликт записи blob), и тогда оплаченная
   * попытка отбивалась бы лимитом: Lua-путь получает кап числом из живой
   * копии, CAS-фолбэк атаки сохранит состояние вместе с уроном.
   */
  function healPurchasedMirror(state, user) {
    const have = profilePurchased(user, state?.date);
    while (wb.purchasedAttacks(state, user.id) < have) {
      if (!wb.grantPurchasedAttack(state, user.id)) break;
    }
  }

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

  /**
   * Профиль игрока для мирового босса — ВСЕГДА свежий (2.0.20).
   *
   * Жалоба Estelar: «куда делась моя утренняя атака на мирового босса, никакой
   * информации по ней и награду не забрать». Здесь стояло users[userId] —
   * снимок из памяти инстанса. Атака это мутация: она уходит в хранилище с
   * одного инстанса, а экран босса открывается на другом, где в памяти лежит
   * профиль ДО атаки. Игрок видел нетронутый счётчик попыток, пустой урон и
   * недоступную награду — при том что в хранилище всё записано.
   *
   * Состояние САМОГО босса тут синхронизируется (syncWorld), а профиль игрока
   * не синхронизировался — экран собирался из двух источников разной свежести.
   * Тем же лечили заточку и разбор боя.
   */
  async function loadUser(userId) {
    if (findUser) return await findUser(userId, { fresh: true });
    return users[userId] || null;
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

  /**
   * Разбор закрытых суток: награды за места уезжают почтой сами.
   *
   * Ленивый запуск — по первому обращению к событию после полуночи, как и
   * сброс сезона в этом проекте. Проверка payoutPending дешёвая (обход уже
   * готового списка мест), поэтому её не жалко звать на каждом запросе.
   *
   * Рассылка НЕ должна ронять экран: игрок пришёл смотреть босса, а не
   * получать пятисотку из-за чужого профиля. Ошибки логируем, следующий заход
   * попробует снова — отметка «выдано» ставится только после успеха.
   */
  async function settleRanking(now) {
    stateFor(now);
    if (!payoutPending(world())) return null;
    try {
      const result = await payoutClosedRankings(world(), {
        loadUser,
        saveUser: (id) => saveDataToDisk(id),
        deliverRewardMail,
        now,
        log: (...a) => console.log(...a),
      });
      // Сохраняем всегда: помимо выдач персистятся rankClaimed и метка
      // orphanSweepDone (иначе sweep гонялся бы на каждом заходе).
      if (result) await saveWorld();
      return result;
    } catch (e) {
      console.error('[world-boss][rank-payout-failed]', e.message);
      return null;
    }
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

  /**
   * ── GET /api/cron/world-boss-day — смена суток по расписанию ──
   *
   * Просьба владельца: «рейтинг за день отправляется сразу после обновы дня и
   * появления нового боса». Раньше разбор был ленивым: он ждал, пока кто-то
   * откроет экран события. При живой игре это секунды, но «секунды» и «сразу
   * в полночь» — не одно и то же, а в тихую ночь могли выйти и часы.
   *
   * Своим таймером тут не обойтись: приложение живёт на serverless, между
   * запросами процесса попросту нет, и setInterval умирает вместе с ним.
   * Поэтому будильник внешний — Vercel Cron, 00:00 UTC (см. vercel.json).
   *
   * Один вызов делает ровно то же, что первый игрок после полуночи: закрывает
   * вчерашний рейтинг, открывает нового босса и рассылает награды. Ленивый
   * разбор на экране события НЕ убран — он остаётся страховкой на случай,
   * если расписание не сработало.
   *
   * ДОСТУП. Роут в PUBLIC_API_PATHS: игровой сессии у планировщика нет и быть
   * не может. Защита — строго по CRON_SECRET: Vercel шлёт его заголовком
   * Authorization. Без секрета роут ЗАКРЫТ (503): в production env-guard
   * вообще не даст серверу стартовать без CRON_SECRET (см. env-guard.js),
   * а локально закрытый роут честнее молча открытого.
   *
   * Раньше без секрета роут пускал с «окном тишины» — троттлингом в памяти
   * инстанса. Окно убрано: per-instance состояние между лямбдами бесполезно
   * (каждый холодный инстанс начинает с нуля), а защищать было нечего —
   * обработчик не принимает от вызывающего НИКАКИХ данных и делает ровно то
   * же, что любой запрос игрока к событию; повторные вызовы идемпотентны по
   * отметке в профиле игрока.
   */
  app.get('/api/cron/world-boss-day', async (req, res) => {
    const secret = String(process.env.CRON_SECRET || '');
    if (!secret) {
      return res.status(503).json({ error: 'CRON_SECRET не задан', code: 'CRON_NOT_CONFIGURED' });
    }
    if (String(req.headers.authorization || '') !== `Bearer ${secret}`) {
      return res.status(401).json({ error: 'unauthorized', code: 'CRON_UNAUTHORIZED' });
    }
    try {
      await syncWorld();
      const now = Date.now();
      const before = world()?.current?.date || null;
      const result = await settleRanking(now);
      const state = world()?.current || {};
      // Состояние сохраняем и тогда, когда раздавать было нечего: смена суток
      // сама по себе мутация (новый босс, новый запас HP).
      if (!result) await saveWorld();
      const out = {
        ok: true,
        date: state.date || null,
        bossId: state.bossId || null,
        dayOpened: before !== (state.date || null),
        payout: result
          ? { paid: result.paid.length, skipped: result.skipped.length, failed: result.failed.length, deferred: result.truncated, orphanRepaid: result.orphanRepaid.length }
          : { paid: 0, skipped: 0, failed: 0, deferred: 0, orphanRepaid: 0 },
      };
      console.log('[world-boss][cron]', JSON.stringify(out));
      res.json(out);
    } catch (e) {
      console.error('[world-boss][cron-failed]', e.message);
      res.status(500).json({ error: 'cron failed', code: 'CRON_FAILED' });
    }
  });

  // ── GET /api/world-boss/state/:userId ──
  app.get('/api/world-boss/state/:userId', async (req, res) => {
    try {
      await syncWorld();
      const user = await loadUser(req.params.userId);
      if (!user) return res.status(404).json({ error: 'not found' });
      const now = Date.now();
      // Разбор вчерашнего рейтинга: делаем ЗДЕСЬ, а не в атаке. Экран события
      // открывают все и первым делом, а атака идёт под идемпотентностью и со
      // своим сохранением профиля — подмешивать в неё рассылку писем другим
      // игрокам значило бы гонять два разных сохранения одного запроса.
      // НЕ ждём разбор в ответе: на полном рейтинге это сотни чтений/записей
      // профилей — пользовательский GET превращался в таймаут-бомбу (аудит 1-7).
      // Запускаем фоном; обрыв лямбды безопасен — checkpoint в KV
      // (aob:world-boss:payout-checkpoint:<date>) + cron /api/cron/world-boss-day
      // доведут рассылку до конца, выдачи идемпотентны по отметкам в профилях.
      settleRanking(now).catch((e) => console.error('[world-boss] фоновый settleRanking:', e));
      // Витрина читает purchased из blob-зеркала; поднимаем его из профиля,
      // чтобы оплаченная попытка отображалась сразу (см. buy-attempt).
      healPurchasedMirror(stateFor(now), user);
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
    // Оплаченные попытки обязаны быть доступны: зеркало purchased в blob
    // могло отстать от авторитетного счётчика в профиле. Поднимаем кап в
    // живой копии — проверка attacksLeft и кап для Lua-пути читают её.
    healPurchasedMirror(state, user);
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
    // Атака по боссу — такой же бой: заряд баффа за неё сгорает.
    if (consumeCraftBuffBattle) consumeCraftBuffBattle(user);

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
      // Кап ПЕРСОНАЛЬНЫЙ (база + купленные): жёсткая база превращала покупку
      // попытки в потерю алмазов — Lua отбивал WB_NO_ATTACKS на третьей атаке.
      attacksPerWindow: wb.attackCap(state, user.id),
      dotTicksCapped: result.dotTicksCapped || 0,
      dotTicksTotal: result.dotTicksTotal || 0,
      // Дедуп атаки в world-ключе: повтор attackOp (конфликт профиля,
      // авторетрай на 503) с тем же requestId вернёт записанный урон БЕЗ
      // второго инкремента spent/damage (аудит 04.09).
      requestId,
    });
    // Рекорд ДО удара: applyDamage сразу поднимает best, и сравнение с ним
    // после вызова всегда давало бы «личный рекорд» на каждой атаке.
    const bestBefore = state.best?.[user.id] || 0;
    let dealt;
    if (applied.ok) {
      dealt = applied.dealt;
    } else if (applied.reason === 'no_attacks') {
      // Форс-свежесть перед отказом: holder мог отстать от KV (атака игрока
      // прошла на другом инстансе секунды назад, троттл refresh'а ещё не
      // дал перечитать). Экран обязан сойтись с KV сразу, а не через полл.
      if (refreshWorldBoss) await refreshWorldBoss({ force: true });
      return {
        status: 429,
        body: { error: 'Атаки в этом окне закончились', code: 'WORLD_BOSS_NO_ATTACKS', msUntilNext: win.msLeft },
      };
    } else {
      // Откат на прежний путь: файловый режим, отсутствующее состояние в KV
      // (первая атака после переезда ключа) или недоступный скрипт.
      // Состояние перечитываем ЖИВЫМ, а не используем захваченную выше копию:
      // пока шёл Lua-вызов (десятки мс), соседний запрос на этом инстансе мог
      // принять свежее состояние через adoptWorldBoss — ref.current подменяется,
      // и запись урона в старую копию ушла бы в осиротевший объект: игрок видел
      // урон в ответе, а в KV его не было («урон откатился»).
      const live = stateFor(Date.now());
      // Снапшот до мутаций: если saveWorld упадёт, фантомные попытка/урон не
      // должны жить в памяти инстанса — они доезжали бы до KV ЛЮБЫМ поздним
      // сейвом, давая «урон всплыл сам» (аудит 04.09).
      //
      // Копия ВСЕГО мира, а не одних суток: persistWorldBoss на конфликте
      // подменяет объект состояния в держателе (worldBossHolder.set), и
      // ссылка `live` после этого висит в воздухе — восстановление «на месте»
      // чинило бы отцепленный объект, а в памяти инстанса оставался бы
      // фантом.
      const backup = JSON.parse(JSON.stringify(live));
      const worldBackup = JSON.parse(JSON.stringify(world()));
      const restoreWorld = () => {
        if (adoptWorldBoss) adoptWorldBoss(worldBackup);
        else { for (const k of Object.keys(live)) delete live[k]; Object.assign(live, backup); }
      };
      if (!wb.spendAttack(live, user.id, now)) {
        return {
          status: 429,
          body: { error: 'Атаки в этом окне закончились', code: 'WORLD_BOSS_NO_ATTACKS', msUntilNext: win.msLeft },
        };
      }
      dealt = wb.applyDamage(live, user.id, rawDamage, now);
      wb.addDotTickCounters(live, {
        capped: result.dotTicksCapped || 0,
        total: result.dotTicksTotal || 0,
      });
      // Запись ДО ответа: не прошла — честный 503 и повтор, а не урон,
      // которого нет в общем запасе.
      //
      // ЖАЛОБА, из-за которой появилась проверка res.ok (2.1.x): «бьём босса,
      // потом попытки возвращаются, а урона нет; у одного зачлась одна атака,
      // остальные откатились». CAS-запись НЕ бросает исключение, когда
      // кончились повторы — она возвращает { ok: false, conflict: true }.
      // Прежний код смотрел только на исключение, отвечал игроку 200 с уроном
      // и оставлял в памяти инстанса состояние, которого в KV нет. Ближайший
      // refresh перечитывал KV — и попытка с уроном исчезали разом. Под
      // параллельными атаками (окно события) шесть повторов кончаются легко,
      // поэтому «зачлась только первая».
      let saved;
      try {
        saved = await saveWorld();
      } catch (e) {
        restoreWorld();
        throw e;
      }
      if (saved && saved.ok === false) {
        restoreWorld();
        return {
          status: 503,
          body: {
            error: 'Не удалось записать урон — попробуйте ещё раз',
            code: 'WORLD_BOSS_SAVE_CONFLICT',
          },
        };
      }
    }

    /**
     * Сердце босса выпадает ТОЛЬКО с боя мирового босса — 30% за попытку, ровно
     * одно. С обычных боёв убрано совсем. Так единственный источник материала —
     * само событие: попыток мало (3+2), и снаряжение нельзя нафармить в
     * подземелье по кругу.
     * 28.08 (жалобы «3 сердца за 3 дня»): было 20% — при 3 бросках/день это
     * 0.6 сердца/день и P(пустой день) 51% — эпик ковался ~11.5 дней против
     * дизайн-недели. 30% + сердца в порогах урона (MILESTONES) дают ~1.4–2.6
     * сердца/день и убирают пустые дни.
     */
    let heartDrop = null;
    if (Math.random() < 0.30) {
      addMaterial(user, 'boss_heart', 1); // addMaterial сам создаёт user.materials
      heartDrop = { materialId: 'boss_heart', count: 1, name: 'Сердце босса' };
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
        // Разбор боя — то же, что видит игрок после арены и подземелья.
        combatReport: buildCombatReport(result),
        teamSnapshot: buildBattleTeamSnapshot(user, { isPvp: false }),
        // Сколько урона зачлось боссу и как это легло в личный прогресс:
        // «сколько снял» и «сколько это от моей нормы» — разные числа, и без
        // второго игрок не понимает, приблизился ли он к порогам.
        bossDamage: {
          dealt,
          best: Math.max(bestBefore, dealt),
          isBest: dealt > bestBefore,
          rounds: (result.log || []).reduce((max, e) => Math.max(max, e.round || 0), 0),
        },
        worldBoss: wb.publicWorldBoss(world(), user.id, now, { teamPower: teamPowerSum(built.team), nameOf: names }),
        materialDrop: heartDrop,
        user: publicState(user),
      },
    };
    markResult(response);
    await saveDataToDisk(user.id);
    return response;
  }

  /**
   * Купить доп. попытку боя с мировым боссом за алмазы (2.0.22). Лимит покупок
   * на сутки — PURCHASABLE_ATTACKS; авторитетный счётчик — в профиле (см.
   * profilePurchased), обнуляется сменой суток по дате записи. Списываем
   * алмазы ТОЛЬКО после проверки лимита — иначе на упёртом лимите игрок
   * платил бы за воздух.
   */
  app.post('/api/world-boss/buy-attempt', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(
        req.body?.userId,
        req.securityContext?.requestId,
        async (user, markResult) => {
          if (!user) return { status: 404, body: { error: 'not found' } };
          await syncWorld();
          const now = Date.now();
          const state = stateFor(now);
          // Выравнивание ДО проверок. max с blob — приём ЛЕГАСИ-покупок: до
          // переезда счётчик жил только в blob, и старый код поднимал его
          // лишь после успешного списания — такие записи оплачены. Новый код
          // трогает blob только ПОСЛЕ коммита профиля, поэтому «бесплатного»
          // blob, который max мог бы увековечить, больше не возникает.
          const count = Math.max(profilePurchased(user, state.date), wb.purchasedAttacks(state, user.id));
          if (profilePurchased(user, state.date) !== count) setProfilePurchased(user, state.date, count);
          // Зеркало обязано покрывать оплаченные попытки, иначе купленная
          // атака отобьётся лимитом («купил попытку, а атаковать не даёт»).
          const mirrorBefore = wb.purchasedAttacks(state, user.id);
          healPurchasedMirror(state, user);
          if (wb.purchasedAttacks(state, user.id) !== mirrorBefore) await saveWorld();
          if (count >= wb.PURCHASABLE_ATTACKS) {
            return {
              status: 400,
              body: { error: 'Больше попыток на сегодня купить нельзя', code: 'WORLD_BOSS_BUY_LIMIT' },
            };
          }
          const cost = wb.ATTACK_PURCHASE_COST;
          const charge = ac.chargeResources(user, { crystals: cost }, {
            actionType: 'world_boss_buy_attempt',
            requestId: req.securityContext?.requestId,
            meta: { date: state.date },
          });
          if (!charge.ok) return { status: 400, body: { error: charge.error, code: 'NOT_ENOUGH_CRYSTALS' } };
          // Повтор requestId при вытесненном replay-кэше: живой claim ⇔ профиль
          // закоммичен ⇔ счётчик УЖЕ включает ту покупку (они в одном
          // сохранении) — повторно не выдаём и не списываем.
          if (charge.idempotentReplay) {
            return {
              status: 200,
              body: {
                ok: true,
                attacksLeft: wb.attacksLeft(state, user.id, now),
                purchased: count,
                cost,
                user: publicState(user),
                idempotentReplay: true,
              },
            };
          }
          // Счётчик — в профиль ДО сохранения: коммитится одним CAS вместе со
          // списанием и replay-записью. Blob здесь НЕ трогаем: его in-memory
          // инкремент переживает неудачный CAS профиля (refresh мержит живую
          // копию с KV) и на retry превращался бы в бесплатную попытку.
          const purchased = count + 1;
          setProfilePurchased(user, state.date, purchased);
          const win = wb.windowState(now);
          const result = {
            status: 200,
            body: {
              ok: true,
              // Зеркало ещё не поднято (инкремент ниже, после коммита) —
              // считаем ответ от будущего значения.
              attacksLeft: win.activeIndex < 0 ? 0 : wb.attacksLeft(state, user.id, now) + 1,
              purchased,
              cost,
              user: publicState(user),
            },
          };
          markResult(result);
          await saveDataToDisk(user.id);
          // Профиль закоммичен — зеркалим в blob (attackCap/attacksLeft/
          // витрина читают оттуда). Потеря этой записи лечится выравниванием
          // выше и in-memory подъёмом капа в атаке и на экране.
          wb.grantPurchasedAttack(state, user.id);
          await saveWorld();
          return result;
        },
      );
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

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
        // Детерминированные сердца порогов 50%/100% (28.08): идут явным полем,
        // а не через пул — boss_heart по дизайну не входит в пулы материалов.
        for (let i = 0; i < (m.hearts || 0); i++) {
          addMaterial(user, 'boss_heart', 1);
          granted.materials.push('boss_heart');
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
      // 2.0.21 (аудит): алмазы и карты шли прямой записью в профиль, мимо
      // леджера. Обход дневного капа тут намеренный (награда события), а вот
      // потеря записи в журнале — нет: эмиссия алматов из мирового босса не
      // попадала ни в отчёты, ни в поле зрения анти-чита. Кап обходим явным
      // флагом, журнал ведём как везде.
      if (granted.crystals || granted.summonCards) {
        ac.applyResourceChange(user, {
          ...(granted.crystals ? { crystals: granted.crystals } : {}),
          ...(granted.summonCards ? { summonCards: granted.summonCards } : {}),
        }, {
          actionType: 'world_boss_milestone',
          requestId: req.securityContext?.requestId,
          meta: { date: state.date, bypassDailyCap: true },
        });
      }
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
      // Профильный журнал — та же отметка, что у авто-выдачи: иначе claim-rank
      // производил «сирот» (state-флаг есть, профильной отметки нет), и
      // добор payout платил бы такому игроку второй раз.
      markPaid(user, state.date);
      // Журнал в KV ДО выдачи — та же схема, что у порогов личного урона.
      await saveWorld();

      user.resources = user.resources || {};
      // Ресурсы за место (2.0.21): `res` — количество КАЖДОГО из четырёх, то
      // есть у первого места 500 000 × 4 = два миллиона. Идут через леджер, как
      // и всё остальное: событие обходит дневной кап алмазов, но не учёт.
      const rankRes = Number(reward.res) || 0;
      if (reward.crystals || rankRes) {
        ac.applyResourceChange(user, {
          ...(reward.crystals ? { crystals: reward.crystals } : {}),
          ...(rankRes ? { gold: rankRes, wood: rankRes, stone: rankRes, iron: rankRes } : {}),
        }, {
          actionType: 'world_boss_rank',
          requestId: req.securityContext?.requestId,
          meta: { date: state.date, rank, bypassDailyCap: true },
        });
      }
      if (reward.shards) addMaterial(user, 'world_boss_shard', reward.shards);

      await saveDataToDisk(user.id);
      res.json({
        rank,
        // Состав награды в ответе — тем же набором, что и выдача: игрок должен
        // видеть ресурсы, которые ему пришли (2.0.21).
        reward: {
          crystals: reward.crystals || 0,
          shards: reward.shards || 0,
          res: rankRes,
          gold: rankRes, wood: rankRes, stone: rankRes, iron: rankRes,
        },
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
  function buildWorldBossTeam(state) {
    const boss = wb.WORLD_BOSSES.find((b) => b.id === state.bossId) || wb.WORLD_BOSSES[0];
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
      // 1.9.82: уровень ФИКСИРОВАННЫЙ, а не средний по отряду игрока.
      //
      // Раньше он считался от отряда «только ради подписи на экране». Проверка
      // показала, что на бой он и правда не влияет (74K урона при уровне босса
      // 1, 20, 26 и 50 — одинаково): тогда у босса не было навыков, а уровень в
      // движке гейтит только их разблокировку. Навыки боссу выдали позже (2.0.5,
      // BOSS_SKILLS), но набор у него фиксированный и от уровня не зависит —
      // вывод замера стоит. То есть от игрока бралось число, не значащее
      // ничего, и при этом каждый видел СВОЕГО босса на экране.
      //
      // Босс один и тот же для всех — значит и подпись у него одна. Разница в
      // уроне должна идти от того, что игрок прокачал: героев, снаряжение,
      // здания, исследования, — а не от того, каким ему нарисовали противника.
      level: BOSS_LEVEL,
      // Навыки боссу выданы в 2.0.5: до этого копия дралась голыми статами, и
      // все четверо отличались только слабостью. Набор сознательно без станов
      // и заморозок — см. BOSS_SKILLS в world-boss.js.
      skills: boss.skills || [],
      stats: {
        // 1.9.81: удар босса ослаблен в 2,5 раза (BOSS_ATTACK_SCALE) — см.
        // обоснование у константы. Оборонительная часть (sta) не тронута:
        // босс остаётся мешком HP, он просто перестал выкашивать отряд.
        str: Math.round(BOSS_STAT_BASE * (boss.role === 'mage' ? 0.4 : 0.8) * BOSS_ATTACK_SCALE),
        int: Math.round(BOSS_STAT_BASE * (boss.role === 'mage' ? 0.8 : 0.4) * BOSS_ATTACK_SCALE),
        sta: BOSS_STAT_BASE * 6,
        agi: Math.round(BOSS_STAT_BASE * 0.5),
        acc: Math.round(BOSS_STAT_BASE * 0.5),
      },
      maxHp: BOSS_COPY_HP,
      hp: BOSS_COPY_HP,
      statBonuses: { defensePct: BOSS_DEFENSE_PCT },
      // Босс бьёт РОВНО (combat-engine, steadyDamage): сила у него полная и
      // отряд гибнет, но гибнет на предсказуемом раунде — иначе итог за сутки
      // снова превращается в бросок костей.
      steadyDamage: true,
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
