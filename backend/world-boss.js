/**
 * Мировой босс (1.9.2) — событие вместо «босса дня».
 *
 * Чем отличается от прежнего босса дня: там босс был ПЕРСОНАЛЬНЫЙ (у каждого
 * свой пул боёв и своя цель), здесь — ОБЩИЙ на весь сервер.
 *
 * Модель (спека владельца, world-boss-pack-v2):
 *  1. Одно окно на ВЕСЬ день: босс появляется в 00:00 UTC и доступен до конца
 *     суток (2.0.22, решение владельца «так удобнее» — не нужно ловить час;
 *     изначально по спеке было три часовых окна 06/12/18 UTC).
 *  2. Один запас HP на сутки. Урон всех игроков вычитается из общего запаса.
 *  3. Личный урон копится ЗА СУТКИ (сумма всех атак дня).
 *  4. Пороги 10/25/50/75/100% считаются от ЛИЧНОЙ дневной нормы игрока
 *     (worldBossDailyNorm) — от мощи отряда, а не от абсолютного урона:
 *     иначе слабый игрок не увидел бы ни одного порога.
 *  5. Суточный рейтинг закрывается ОДИН раз — в конце суток (00:00 UTC).
 *     Награды рейтинга не рассылаются пачкой, а забираются игроком при заходе
 *     (pull-модель): на serverless массовая доставка сотням офлайн-профилей
 *     ненадёжна, а журнал выдачи (ledger) гарантирует «ровно один раз».
 *  6. Награды события идут ОТДЕЛЬНЫМ каналом и не входят в дневные лимиты
 *     ресурсов/алмазов — за это отвечает вызывающий роут (не capRewardCrystals).
 *  7. Рамка чемпиона живёт у первого места до закрытия СЛЕДУЮЩЕГО рейтинга:
 *     при закрытии прошлый чемпион её теряет.
 *
 * Глобальное состояние едет внутри блоба гильдий (guilds._worldBoss) — тем же
 * маршрутом, что и мир альянсов: блоб уже под CAS-защитой и переживает
 * cold start, отдельного хранилища заводить не нужно.
 */

const { dayKey: utcDateKey } = require('./utils/date-key');

// 2.0.22 (решение владельца): босс появляется в 00:00 и виден ВЕСЬ день —
// одно окно на сутки вместо трёх часовых. «Так удобнее»: не нужно ловить час.
/**
 * Версия арта мировых боссов. Service worker кэширует /images/* стратегией
 * CacheFirst на 30 дней, поэтому без ?v= заменённая картинка до игроков просто
 * не доезжает — ровно это и случилось с прозрачными артами (в рамке продолжала
 * висеть старая версия с запечённой бежевой карточкой). Бампить при ЛЮБОЙ
 * замене файла в /images/monsters/world-boss/.
 */
const WORLD_BOSS_ART_VER = '2';

const WINDOW_HOURS_UTC = [0];
const WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Навыки боссов (2.0.5, просьба игроков «хочу знать, какие у него скиллы»).
 *
 * До этого у боевой копии не было навыков вообще: босс просто бил ровно и
 * много, и все четверо отличались только слабостью и цифрами. Теперь у каждого
 * свой почерк, который видно в досье до боя и по которому собирают отряд.
 *
 * Три правила, из которых собран этот набор:
 *
 * 1. НИКАКИХ станов, заморозок и молчания. Владелец убрал разброс из удара
 *    босса намеренно (BOSS_ATTACK_SCALE, 1.9.81): «лотерея выживания» решала
 *    место в рейтинге вместо прокачки. Пропуск хода — та же лотерея, только
 *    злее: один стан по лекарю на третьем раунде обваливает весь заход.
 *
 * 2. Только дебаффы с ПОСТОЯННОЙ силой (проклятие, ослепление, замедление,
 *    анти-хил) и ровный AoE-урон. Они снижают итог предсказуемо и одинаково
 *    для всех, а не «как повезёт».
 *
 * 3. Урон навыков умеренный. Их задача — задать характер боя, а не выкосить
 *    отряд. Числа подобраны замером: при 130–155% урон игроков по боссу падал
 *    на 19,5% — это сдвинуло бы и пороги наград, и рейтинг. AoE-ульта режется
 *    сильнее прочего: она бьёт по трём целям, то есть её процент утраивается.
 */
const BOSS_SKILLS = {
  varkhan_world_devourer: [
    // Пожиратель: тянет из отряда живучесть и режет лечение.
    { slot: 1, name: 'Всепоглощающий укус', nameKey: 'worldBoss.skill.varkhan_bite',
      desc: 'Тяжёлый удар по одному бойцу, поглощает его защиту.',
      damagePct: 100, cooldown: 3, durationTurns: 1, behavior: { curse: true } },
    { slot: 2, name: 'Печать пустоты', nameKey: 'worldBoss.skill.varkhan_seal',
      desc: 'Проклятие всему отряду: исцеление почти не помогает.',
      damagePct: 0, cooldown: 6, durationTurns: 1, behavior: { antiHeal: true, aoe: true } },
  ],
  morvella_blood_eclipse: [
    // Затмение: слепит отряд, чтобы удары уходили в пустоту.
    { slot: 1, name: 'Кровавый серп', nameKey: 'worldBoss.skill.morvella_scythe',
      desc: 'Рассекающий удар, оставляет кровоточащую рану.',
      damagePct: 100, cooldown: 3, durationTurns: 1, behavior: { curse: true } },
    { slot: 2, name: 'Затмение', nameKey: 'worldBoss.skill.morvella_eclipse',
      desc: 'Тьма застилает глаза всему отряду — удары уходят мимо.',
      damagePct: 0, cooldown: 6, durationTurns: 1, behavior: { blind: true, aoe: true } },
    // СУПЕР: чумное затмение — площадной удар с ослеплением и подавлением лечения.
    // damagePct умеренный: урон площадной (х3 цели), КД длинный — см. баланс-заметку выше.
    { slot: 3, name: 'Чумное Затмение', nameKey: 'worldBoss.skill.morvella_plague', ult: true,
      desc: 'Волна чумной тьмы по всему отряду: урон, слепота и подавленное лечение.',
      damagePct: 70, cooldown: 8, durationTurns: 2, behavior: { aoe: true, blind: true, antiHeal: true } },
  ],
  tharos_abyssal_leviathan: [
    // Левиафан: сковывает холодом — отряд ходит реже.
    { slot: 1, name: 'Ледяной таран', nameKey: 'worldBoss.skill.tharos_ram',
      desc: 'Таранный удар, сковывающий движения.',
      damagePct: 100, cooldown: 3, durationTurns: 1, behavior: { slow: true } },
    { slot: 2, name: 'Дыхание бездны', nameKey: 'worldBoss.skill.tharos_breath',
      desc: 'Холод сковывает весь отряд.',
      damagePct: 0, cooldown: 6, durationTurns: 1, behavior: { slow: true, aoe: true } },
    // СУПЕР: ледниковый катаклизм — обрушивает лёд на весь отряд, урон + глубокая заморозка темпа.
    { slot: 3, name: 'Ледниковый Катаклизм', nameKey: 'worldBoss.skill.tharos_cataclysm', ult: true,
      desc: 'Ледяная буря по всему отряду: тяжёлый урон и сильное замедление.',
      damagePct: 70, cooldown: 8, durationTurns: 2, behavior: { aoe: true, slow: true } },
  ],
  gravemaw_colossus_prime: [
    // Колосс: закрывается камнем и давит массой.
    { slot: 1, name: 'Удар молота', nameKey: 'worldBoss.skill.gravemaw_hammer',
      desc: 'Тяжёлый удар, ломающий доспех.',
      damagePct: 100, cooldown: 3, durationTurns: 1, behavior: { curse: true } },
    { slot: 2, name: 'Каменная кожа', nameKey: 'worldBoss.skill.gravemaw_skin',
      desc: 'Колосс закрывается камнем и держит удар.',
      damagePct: 0, cooldown: 5, durationTurns: 2, behavior: { shield: true } },
    // СУПЕР: тектонический раскол — обрушивает молот в землю, площадной удар с проломом брони.
    { slot: 3, name: 'Тектонический Раскол', nameKey: 'worldBoss.skill.gravemaw_rift', ult: true,
      desc: 'Раскол земли под всем отрядом: тяжёлый урон и пролом брони.',
      damagePct: 70, cooldown: 8, durationTurns: 2, behavior: { aoe: true, curse: true } },
  ],
};

/** Порядок ротации боссов по дню года (одинаков для всех игроков). */
// 2.0.x: три мировых босса (новый арт — двуногие, под спрайты AutoSprite).
// Varkhan выведен из ротации (можно вернуть отдельным двуногим артом). Роли/
// стихии/слабости сохранены, чтобы не двигать кольцо контр и пороги рейтинга —
// у каждого добавлен только СУПЕР (slot 3, см. BOSS_SKILLS).
const WORLD_BOSSES = [
  // 2.1.x: роли и слабости — только из четырёх классов игры (танк/атакер/маг/
  // поддержка). «Уязвим к лучникам» срабатывало от одного героя из 54, а
  // конницы как класса в игре нет. Слабость = контр-роль по треугольнику.
  { id: 'morvella_blood_eclipse', name: 'Морвелла, Кровавое Затмение', role: 'mage', element: 'blood', weakTo: 'attacker' },
  { id: 'tharos_abyssal_leviathan', name: 'Тарос, Левиафан Бездны', role: 'attacker', element: 'ice', weakTo: 'tank' },
  { id: 'gravemaw_colossus_prime', name: 'Первородный Колосс Могильной Пасти', role: 'tank', element: 'earth', weakTo: 'mage' },
].map((b) => ({ ...b, skills: BOSS_SKILLS[b.id] || [] }));

/**
 * Атаки за сутки: 3 бесплатные + до 2 покупных за алмазы (2.0.22, решение
 * владельца). Окно теперь одно на день, поэтому ATTACKS_PER_WINDOW — это и есть
 * дневная норма.
 */
const ATTACKS_PER_WINDOW = 3;
const PURCHASABLE_ATTACKS = 2;
const ATTACK_PURCHASE_COST = 300; // алмазов за одну доп. попытку
/** Сколько строк рейтинга отдаём наружу (своя строка добавляется сверх лимита). */
const WORLD_BOSS_RANK_VISIBLE = 50;
/** Норма личного урона за сутки = мощь отряда × это число. */
// 1.9.63: 26 → 15. Мощь с 1.9.61 учитывает наборы навыков и выросла в среднем
// в 1.7 раза; норма суточного урона считается ОТ МОЩИ, поэтому цель для порогов
// подскочила на столько же. Делитель возвращает её на прежний уровень.
// Кап DoT (ветка fix/boss-dot-cap): 15 → 7. До капа норму добирали 100%
// участников — но у половины через burn-лотерею. Прогноз на реальных отрядах
// (docs/boss-baseline-2026-08-04.json): постфикс-отношение урона к норме
// p25 = 0.47 → k = 15 × 0.47 ≈ 7, добирают ~75% активных. ПРЕДВАРИТЕЛЬНО:
// подтверждается замером normReach в день +1/+2 (docs/BOSS-DOT-CAP-RELEASE.md).
const DAILY_NORM_PER_POWER = 7;
/**
 * 1.9.83 (вариант A). Норма растёт ПО ТОЙ ЖЕ КРИВОЙ, что и урон.
 *
 * Баг. Норма была линейна по мощи (`мощь × 7`), а урон по боссу растёт как
 * мощь^1.52 — сильный отряд и бьёт больнее, и дольше живёт, эти два эффекта
 * перемножаются. Из-за этого «процент своей нормы» полз вместе с силой:
 *
 *   мощь  17K → 220K урона против нормы 119K = 184%
 *   мощь  45K → 789K против 318K = 248%
 *   мощь 142K → 5,5M против 995K = 550%
 *
 * То есть шкала, задуманная как «от своей нормы» — то есть одинаково честная
 * для всех, — на деле давала киту втрое больший запас, чем новичку.
 *
 * Показатель 1.52 снят замером на боевом движке при текущем боссе (сетка из
 * шести отрядов, 200 прогонов на каждый). Коэффициент подобран так, чтобы
 * СЛАБЕЙШИЙ игрок сохранил ровно сегодняшний запас (184%): никто не теряет
 * наград, которые получает сейчас, — выравнивание идёт только сверху вниз.
 *
 * Если понадобится оживить лестницу порогов (сейчас её верхние 100% перекрывает
 * даже слабейший вдвое), это делается ОДНИМ числом — поднять коэффициент.
 * Кривую при этом трогать не нужно, она уже верная.
 */
const DAILY_NORM_POWER_EXPONENT = 1.52;
const DAILY_NORM_COEFFICIENT = 0.0441;
/**
 * Общий запас HP босса на сутки — от числа тех, кто РЕАЛЬНО его бил вчера.
 *
 * Как было и почему сломалось. Считали `40M + 900K × активных`, где «активные» —
 * карта профилей В ПАМЯТИ ИНСТАНСА: холодная лямбда открывала сутки боссом на
 * 40M, тёплая с тридцатью профилями — на 67M. Сложность была лотереей (замер
 * 01.08: 49M = ровно 10 профилей в памяти).
 *
 * Почему не «активные за сутки». Их 137 (01.08), а по боссу ударил 21 человек:
 * событие масштабировалось бы на людей, которые в нём не участвуют, и HP вышел
 * бы 163M против суточной способности 51,7M — босса не убили бы никогда.
 *
 * Почему пропорционально, а не «база + надбавка». Способность игроков растёт
 * ЛИНЕЙНО от числа бьющих: замер 01.08 — 2,46M урона на участника в сутки.
 * Модель «40M + 300K × N» совпадает с этой прямой ровно в одной точке: на 21
 * участнике запас 12%, на 40 — уже +89% (босс тривиален), на 5 — −70% (не убить
 * никогда). Поэтому HP пропорционален числу участников с тем же наклоном.
 *
 * ВАЖНО про смысл числа. Убийство босса НЕ является целью события: награды —
 * это личные пороги (от своей нормы) и место в суточном рейтинге, за добивание
 * не даётся ничего. Поэтому maxHp — не «сложность, которую надо преодолеть», а
 * ВНУТРЕННИЙ ПОТОЛОК, до которого сервер в норме не доезжает. Раньше упор в
 * ноль просто обрывал событие: атаки отбивались 409, опоздавшие теряли попытки.
 *
 * Отсюда запас 175% от суточной способности (2,46M урона на участника, замер
 * 01.08): потолок терпит почти двукратный всплеск явки. Нижней границы «чтобы
 * добивали» и потолка по вчерашнему урону больше нет — они решали задачу
 * «сделать проходимым», которой не существует. Остались только абсолютные
 * предохранители от абсурда.
 */
// 1.9.81: потолок упирался в ноль на реальной явке — а он задуман как предел,
// до которого сервер В НОРМЕ НЕ ДОЕЗЖАЕТ (см. «ВАЖНО про смысл числа» выше).
// Упор в ноль ломает событие ровно так, как описано ниже: событие перестаёт
// показывать прогресс, а личные пороги считаются от нормы, которой уже нет.
// Прогноз 962K/участника был снят ДО роста отрядов; поднимаем множитель с 1,75
// до ~4,2 от него, то есть запас более чем двукратный к нынешней способности.
// Опускать обратно безопасно в любой момент: HP только потолок, награды за
// добивание в игре нет.
// Второй подъём той же правки: вместе с ослаблением удара босса
// (BOSS_ATTACK_SCALE в routes/world-boss.js) отряды доживают до конца боя и
// снимают вдвое больше за атаку — замер 117K → 239K за бой. Поэтому потолок
// поднят ещё втрое от 4M: событие не должно упираться в ноль, иначе опоздавшие
// не могут ударить вовсе (жалоба «некоторые не могут напасть»).
const HP_PER_PARTICIPANT = 12_000_000;
// Кап DoT (ветка fix/boss-dot-cap): 4 307 168 → 1 700 000. Прежняя способность
// 2,46M/участника была замерена 01.08 С работающим burn-эксплоитом (тик 1,2% от
// 30M HP босса = 360K). Прогноз на реальных отрядах 35 участников 04.08 через
// simulateBattle с капом (scripts/boss-pool-forecast.js, снимок
// docs/boss-baseline-2026-08-04.json): 33,7M/сутки против 90,9M до капа.
// 1 683 563 округлено вверх до 1,7M — запас под занижение прогноза (сборка без
// зданий/синергий). ПРЕДВАРИТЕЛЬНО: подтверждается hpLeft в день +1/+2.
// Нижний предохранитель поднят вместе с множителем: в тихий день (мало вчерашних
// участников) прежние 10M снимались одним развитым отрядом за вечер.
const HP_MIN = 80_000_000;
// Абсолютный предохранитель от абсурда. Поднят вместе с коэффициентом: при
// 12M на участника прежние 500M срезали расчёт уже с 42 человек — то есть в
// многолюдный день потолок снова становился достижимым, ровно та проблема,
// от которой уходим.
const HP_MAX = 2_000_000_000;
/** Первый день события / нет данных за вчера — считаем день типичным. */
const DEFAULT_PARTICIPANTS = 20;

// Легаси-константы прежней модели: на них ещё ссылаются старые тесты и данные
// (maxHp уже созданных суток). Расчёт их больше не использует.
const BASE_BOSS_HP = 40_000_000;
const HP_PER_ACTIVE_PLAYER = 900_000;

/** Пороги личного урона: доля нормы → награда. */
// 2.0.22 (решение владельца): эпический материал из наград порогов убран —
// эпик добывается только целенаправленно (обменник по 500 / именной трофей),
// а не капает попутно за проценты урона.
// 28.08 (жалобы «3 сердца за 3 дня»): +1 boss_heart на порогах 50% и 100%.
// Случайный дроп (30% × 3 попытки) давал пустые дни у половины игроков;
// детерминированная база убирает «3 дня подряд ноль», не раздувая средний темп.
const MILESTONES = [
  { pct: 10, gold: 20_000, materials: { common: 8 } },
  { pct: 25, gold: 35_000, materials: { rare: 5 } },
  { pct: 50, gold: 50_000, crystals: 20, materials: { rare: 8 }, hearts: 1 },
  { pct: 75, gold: 75_000, crystals: 30, summonCards: 1 },
  { pct: 100, gold: 100_000, crystals: 50, summonCards: 1, shards: 10, hearts: 1 },
];

/**
 * Награды суточного рейтинга по месту (2.0.21, ТЗ владельца).
 *
 * Три правки разом:
 *  • РЕСУРСЫ. Место в рейтинге теперь кормит город: первое даёт по 500 000
 *    каждого из четырёх ресурсов — два миллиона одним заходом, — и дальше вниз
 *    по лестнице до 50 000 у всех остальных. Число `res` — это количество
 *    КАЖДОГО ресурса, а не сумма: раскладку по золоту, дереву, камню и железу
 *    делает выдача (см. routes/world-boss.js).
 *  • МАТЕРИАЛЫ. Осколки подняты втрое-вчетверо: они валюта обменника события, и
 *    прежние 3–50 за сутки не окупали захода на босса.
 *  • РАМКА УБРАНА. Косметика жила ровно до следующего рейтинга и исчезала —
 *    награда, которую нельзя удержать, читается как насмешка.
 */
const RANK_REWARDS = [
  { max: 1, crystals: 300, shards: 200, res: 500_000 },
  { max: 2, crystals: 200, shards: 150, res: 400_000 },
  { max: 3, crystals: 100, shards: 120, res: 300_000 },
  { max: 10, crystals: 60, shards: 80, res: 200_000 },
  { max: 20, crystals: 40, shards: 50, res: 150_000 },
  { max: 30, crystals: 25, shards: 35, res: 100_000 },
  { max: Infinity, shards: 15, res: 50_000 },
];

const CHAMPION_FRAME = 'world_boss_champion_frame';

/**
 * Досье босса — что о нём можно узнать ДО боя (просьба игроков 2.0.4).
 *
 * Числа не выдуманы для экрана, а взяты из боевых констант: слабость даёт
 * ×1.35 (MONSTER_WEAKNESS_BONUS), кольцо контр ×1.18 (ROLE_COUNTER_BONUS),
 * защита копии 65% (BOSS_DEFENSE_PCT). Если правите бой — правьте и здесь,
 * иначе экран будет обещать одно, а бой считать другое.
 *
 * Навыки боссам выдали в 2.0.5 (BOSS_SKILLS): до этого копия собиралась без
 * списка умений и просто била ровно и много. Сейчас досье показывает реальный
 * набор из боевой копии — меняешь BOSS_SKILLS, правь и текст досье при
 * необходимости. Особенности копии (ровный урон, кап DoT, неубиваемость)
 * остаются в силе и перечислены ниже.
 */
const BOSS_WEAKNESS_BONUS_PCT = 35;
const BOSS_COUNTER_BONUS_PCT = 18;
const BOSS_DEFENSE_PCT = 65;
/** Роль, которая контрит цель по кольцу контр: кто «бьёт» эту роль. */
// То же, что ROLE_COUNTER движка (треугольник по семействам ролей, 2.1.x).
const ROLE_COUNTER_RING = require('./combat-engine').ROLE_COUNTER;

function bossDossier(boss) {
  if (!boss) return null;
  const counteredBy = Object.keys(ROLE_COUNTER_RING)
    .find((attacker) => ROLE_COUNTER_RING[attacker] === boss.role) || null;
  return {
    // Кого брать в отряд: слабость сильнее кольца, поэтому идёт первой.
    weakTo: boss.weakTo,
    weakToBonusPct: BOSS_WEAKNESS_BONUS_PCT,
    // Кольцо контр — вторая по силе подсказка (и часто это другая роль).
    counteredBy: counteredBy && counteredBy !== boss.weakTo ? counteredBy : null,
    counterBonusPct: BOSS_COUNTER_BONUS_PCT,
    // Кого босс бьёт больнее сам: он тоже пользуется кольцом контр.
    strongAgainst: ROLE_COUNTER_RING[boss.role] || null,
    role: boss.role,
    element: boss.element,
    defensePct: BOSS_DEFENSE_PCT,
    // Навыки боссы получили в 2.0.5 — до этого досье честно писало «их нет».
    skills: (boss.skills || []).map((sk) => ({
      name: sk.name,
      nameKey: sk.nameKey || null,
      desc: sk.desc,
      damagePct: sk.damagePct || 0,
      cooldown: sk.cooldown || 0,
      // Что именно навык делает отряду: по этому игрок и решает, кого брать.
      tags: Object.keys(sk.behavior || {}).filter((k) => sk.behavior[k]),
    })),
    // Особенности боевой копии — по ним и строится тактика.
    traits: [
      // Урон босса без разброса: отряд гибнет на предсказуемом раунде.
      'steadyDamage',
      // Тики яда/ожога срезаются капом: билд «сжечь босса» не работает.
      'dotCapped',
      // Убить нельзя — только снять как можно больше за отведённые раунды.
      'unkillable',
    ],
  };
}

/**
 * Расписание боссов вперёд: ротация жёсткая (день года % 4), поэтому кто
 * выйдет завтра, известно уже сегодня. Игрок успевает собрать отряд заранее —
 * ровно то, ради чего досье и просили.
 */
function upcomingBosses(now = Date.now(), days = 3) {
  return Array.from({ length: Math.max(0, days) }, (_, i) => {
    const at = now + (i + 1) * 86400000;
    const boss = bossForDate(at);
    return {
      date: utcDateKey(at),
      id: boss.id,
      name: boss.name,
      nameKey: `worldBoss.name.${boss.id}`,
      art: `/images/monsters/world-boss/${boss.id}.webp?v=${WORLD_BOSS_ART_VER}`,
      weakTo: boss.weakTo,
      role: boss.role,
      element: boss.element,
    };
  });
}

function dayOfYear(now = Date.now()) {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - start) / 86400000);
}

function bossForDate(now = Date.now()) {
  return WORLD_BOSSES[dayOfYear(now) % WORLD_BOSSES.length];
}

/** Границы всех окон суток по UTC-дате now. */
function windowsForDay(now = Date.now()) {
  const d = new Date(now);
  return WINDOW_HOURS_UTC.map((hour, index) => {
    const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour);
    return { index, start, end: start + WINDOW_MS };
  });
}

/** Текущее окно (или null) и время до следующего. */
function windowState(now = Date.now()) {
  const windows = windowsForDay(now);
  const active = windows.find((w) => now >= w.start && now < w.end) || null;
  const next = windows.find((w) => w.start > now)
    // после последнего окна суток следующее — первое окно завтрашних суток
    || { index: 0, start: windowsForDay(now + 86400000)[0].start, end: 0 };
  return {
    active,
    activeIndex: active ? active.index : -1,
    msLeft: active ? active.end - now : 0,
    msUntilNext: active ? 0 : Math.max(0, next.start - now),
    windowsTotal: WINDOW_HOURS_UTC.length,
    lastWindowEnd: windows[windows.length - 1].end,
  };
}

/** Сколько человек реально били босса в этих сутках (QA-аккаунты не в счёт). */
function participantsOf(state, isQa = () => false) {
  if (!state) return null;
  const ids = Array.isArray(state.ranking) && state.ranking.length
    ? state.ranking.map((r) => r.userId)
    : Object.keys(state.damage || {});
  const real = ids.filter((id) => id && !isQa(id));
  return real.length || null;
}

/** Сколько урона реально сняли за те сутки. */
function damageDealtOf(state) {
  if (!state) return 0;
  return Math.max(0, (Number(state.maxHp) || 0) - (Number(state.hp) || 0));
}

/**
 * Запас HP на новые сутки — по ВЧЕРАШНИМ участникам, с границами и потолком.
 * @param {object|null} previous — закрытое состояние прошлых суток
 * @param {(id: string) => boolean} [isQa]
 */
function plannedMaxHp(previous, isQa = () => false) {
  const participants = participantsOf(previous, isQa) ?? DEFAULT_PARTICIPANTS;
  const raw = HP_PER_PARTICIPANT * participants;
  return Math.max(HP_MIN, Math.min(HP_MAX, Math.round(raw)));
}

function emptyState(now = Date.now(), maxHpOrLegacy = null) {
  const boss = bossForDate(now);
  // Число вторым аргументом — легаси-вызов прежней модели (activePlayers).
  // Новый путь передаёт готовый запас HP, посчитанный plannedMaxHp.
  const maxHp = Number.isFinite(maxHpOrLegacy) && maxHpOrLegacy > 0
    ? Math.round(maxHpOrLegacy)
    : HP_PER_PARTICIPANT * DEFAULT_PARTICIPANTS;
  return {
    date: utcDateKey(now),
    bossId: boss.id,
    maxHp,
    hp: maxHp,
    damage: {},        // userId → суммарный урон за сутки
    best: {},          // userId → лучший удар
    attacks: {},       // userId → { [windowIndex]: сколько атак потрачено }
    claimed: {},       // userId → [пороги]
    closed: false,
    ranking: null,     // финальный список после закрытия
    rankClaimed: {},   // userId → true
    championId: null,
    // Наблюдаемость капа DoT за сутки: «кап применился N раз» одним запросом.
    dotTicksCapped: 0,
    dotTicksTotal: 0,
    updatedAt: now,
  };
}

/** Накопить счётчики капа DoT за бой (CAS-путь; Lua-путь делает это атомарно). */
function addDotTickCounters(state, { capped = 0, total = 0 } = {}) {
  if (!state || typeof state !== 'object') return;
  state.dotTicksCapped = (Number(state.dotTicksCapped) || 0) + Math.max(0, Math.round(Number(capped) || 0));
  state.dotTicksTotal = (Number(state.dotTicksTotal) || 0) + Math.max(0, Math.round(Number(total) || 0));
}

/**
 * Состояние на «сейчас». Смена UTC-даты = новый босс и новый запас HP;
 * прошлые сутки перед сбросом закрываются (фиксируем рейтинг), чтобы игроки
 * успели забрать награды за вчера — они хранятся в previous.
 */
function ensureWorldBossState(world, now = Date.now(), { isQa = () => false } = {}) {
  const w = world && typeof world === 'object' ? world : {};
  const today = utcDateKey(now);
  if (!w.current || w.current.date !== today) {
    if (w.current) {
      closeRanking(w.current, now);
      w.previous = w.current;
    }
    w.current = emptyState(now, plannedMaxHp(w.previous, isQa));
    w.championId = w.previous?.ranking?.[0]?.userId || w.championId || null;
  } else {
    // Сутки уже открыты, но потолок мог быть посчитан старой формулой (или
    // прежним деплоем). Поднимаем его до расчётного, добавляя разницу и к
    // остатку: нанесённый урон не трогаем, событие не обрывается на середине.
    // Опускать НЕ умеем — это отняло бы у игроков уже открытый запас.
    const planned = plannedMaxHp(w.previous, isQa);
    if (planned > (Number(w.current.maxHp) || 0)) {
      const delta = planned - w.current.maxHp;
      w.current.maxHp = planned;
      w.current.hp = Math.max(0, (Number(w.current.hp) || 0) + delta);
      w.current.hpRaisedAt = now;
    }
  }
  // Внутри суток рейтинг закрывается сразу после конца последнего окна дня.
  const { lastWindowEnd } = windowState(now);
  if (!w.current.closed && now >= lastWindowEnd) closeRanking(w.current, now);
  return w;
}

/** Сортировка рейтинга: урон по убыванию, при ничьей — по userId (детерминизм). */
function byDamageRank(a, b) {
  const d = Number(b[1]) - Number(a[1]);
  return d !== 0 ? d : String(a[0]).localeCompare(String(b[0]));
}

/** Фиксация суточного рейтинга — ровно один раз (идемпотентно по closed). */
function closeRanking(state, now = Date.now()) {
  if (!state || state.closed) return state;
  state.ranking = Object.entries(state.damage || {})
    .filter(([, dmg]) => Number(dmg) > 0)
    // Тай-брейк по userId: порядок вставки ключей у инстансов разный, и без
    // детерминированного тай-брейка равные по урону строки тасовались #5↔#6
    // между устройствами и после merge (аудит 03.09 «рейтинг меняется»).
    .sort(byDamageRank)
    .map(([userId, damage], i) => ({ userId, damage, rank: i + 1 }));
  state.closed = true;
  state.closedAt = now;
  state.championId = state.ranking[0]?.userId || null;
  return state;
}

function rankRewardFor(rank) {
  return RANK_REWARDS.find((r) => rank <= r.max) || RANK_REWARDS[RANK_REWARDS.length - 1];
}

/** Личная дневная норма урона — от мощи боевого отряда игрока. */
function worldBossDailyNorm(teamPower) {
  const p = Math.max(0, Number(teamPower) || 0);
  if (p <= 0) return 1;
  return Math.max(1, Math.round(DAILY_NORM_COEFFICIENT * p ** DAILY_NORM_POWER_EXPONENT));
}

/** Сколько атак осталось игроку в ТЕКУЩЕМ окне. */
/** Сколько доп. попыток игрок купил сегодня (0..PURCHASABLE_ATTACKS). */
function purchasedAttacks(state, userId) {
  return Math.max(0, Math.min(PURCHASABLE_ATTACKS, Number(state?.purchased?.[userId]) || 0));
}

/** Дневной лимит попыток игрока: база + купленные. */
function attackCap(state, userId) {
  return ATTACKS_PER_WINDOW + purchasedAttacks(state, userId);
}

function attacksLeft(state, userId, now = Date.now()) {
  const { activeIndex } = windowState(now);
  if (activeIndex < 0) return 0;
  const spent = state?.attacks?.[userId]?.[activeIndex] || 0;
  return Math.max(0, attackCap(state, userId) - spent);
}

function spendAttack(state, userId, now = Date.now()) {
  const { activeIndex } = windowState(now);
  if (activeIndex < 0) return false;
  state.attacks = state.attacks || {};
  state.attacks[userId] = state.attacks[userId] || {};
  const spent = state.attacks[userId][activeIndex] || 0;
  if (spent >= attackCap(state, userId)) return false;
  state.attacks[userId][activeIndex] = spent + 1;
  return true;
}

/**
 * Отметить купленную попытку. Возвращает false, если лимит покупок исчерпан
 * (списывать алмазы в этом случае нельзя). Счётчик живёт в суточном состоянии
 * босса и обнуляется вместе с ним при смене даты.
 */
function grantPurchasedAttack(state, userId) {
  const have = purchasedAttacks(state, userId);
  if (have >= PURCHASABLE_ATTACKS) return false;
  state.purchased = state.purchased || {};
  state.purchased[userId] = have + 1;
  return true;
}

/** Записать урон игрока в общий запас. Возвращает фактически снятый урон. */
/**
 * Урон по боссу. Запас босса и ЛИЧНЫЙ прогресс — разные числа.
 *
 * Было: `Math.min(rawDamage, state.hp)` — урон обрезался целиком, и игрок,
 * нанёсший 2 млн по боссу с остатком 300 тысяч, получал в свой счёт 300 тысяч.
 * Молча, без объяснения, вместе с местом в рейтинге. Та же обрезка стояла и в
 * Lua-скрипте атаки (storage.js) — то есть на боевом пути прода.
 *
 * Теперь клампится ТОЛЬКО общий запас; личный счёт, лучший удар и рейтинг
 * получают полный урон. Общий урон сервера считается как сумма личных (см.
 * publicWorldBoss), поэтому после упора в ноль он продолжает расти честно.
 */
function applyDamage(state, userId, rawDamage, now = Date.now()) {
  const dealt = Math.max(0, Math.round(Number(rawDamage) || 0));
  const applied = Math.min(dealt, Math.max(0, Number(state.hp) || 0));
  state.hp = Math.max(0, state.hp - applied);
  state.damage[userId] = (state.damage[userId] || 0) + dealt;
  state.best[userId] = Math.max(state.best[userId] || 0, dealt);
  state.updatedAt = now;
  return dealt;
}

/** Сколько урона сервер нанёс за сутки суммарно (сумма личных счётчиков). */
function totalDealtOf(state) {
  const values = Object.values(state?.damage || {});
  if (values.length) return values.reduce((sum, v) => sum + (Number(v) || 0), 0);
  // Старые сутки без карты урона — прежняя формула.
  return Math.max(0, (Number(state?.maxHp) || 0) - (Number(state?.hp) || 0));
}

/** Пороги, доступные к получению: пройдены по урону и ещё не забраны. */
function pendingMilestones(state, userId, norm) {
  const damage = state?.damage?.[userId] || 0;
  const claimed = new Set(state?.claimed?.[userId] || []);
  const pct = norm > 0 ? (damage / norm) * 100 : 0;
  return MILESTONES.filter((m) => pct >= m.pct && !claimed.has(m.pct));
}

function markMilestoneClaimed(state, userId, pct) {
  state.claimed = state.claimed || {};
  const list = state.claimed[userId] || [];
  if (list.includes(pct)) return false;
  list.push(pct);
  state.claimed[userId] = list;
  return true;
}

function rankOf(state, userId) {
  if (state?.ranking) {
    const row = state.ranking.find((r) => r.userId === userId);
    return row ? row.rank : null;
  }
  // Место — из ТОГО ЖЕ списка, что видит игрок (rankingPreview): прежняя
  // формула «сколько строго больше + 1» давала при ничьей ОДИНАКОВОЕ место
  // обоим, а список — разные последовательные. Игрок видел «Место #5»
  // над списком, где он был #6 (аудит «рейтинг меняется», 03.09).
  const row = rankingPreview(state).find((r) => r.userId === userId);
  return row ? row.rank : null;
}

/** Публичное состояние для клиента. */
/**
 * @param {(userId: string) => string|null} [nameOf] резолвер имени лорда для
 *   таблицы рейтинга. Без него строки останутся без имён — маршрут передаёт
 *   резолвер по карточкам игроков (см. routes/world-boss.js).
 */
function publicWorldBoss(world, userId, now = Date.now(), { teamPower = 0, nameOf = () => null } = {}) {
  const state = world?.current || emptyState(now);
  const boss = WORLD_BOSSES.find((b) => b.id === state.bossId) || WORLD_BOSSES[0];
  const win = windowState(now);
  const norm = worldBossDailyNorm(teamPower);
  const damage = state.damage?.[userId] || 0;
  const claimed = state.claimed?.[userId] || [];
  return {
    boss: {
      id: boss.id,
      // Дата суток события: клиент сбрасывает локальные append-only кэши
      // (дельта места, max-merge урона) при смене дня.
      date: state.date,
      name: boss.name,
      nameKey: `worldBoss.name.${boss.id}`,
      role: boss.role,
      element: boss.element,
      weakTo: boss.weakTo,
      art: `/images/monsters/world-boss/${boss.id}.webp?v=${WORLD_BOSS_ART_VER}`,
      stance: `/images/monsters/battle-stance/${boss.id}.webp`,
      // Досье: слабости, защита и особенности копии — видно ДО боя.
      dossier: bossDossier(boss),
    },
    // Кто выйдет в следующие дни: ротация жёсткая, отряд можно собрать заранее.
    upcoming: upcomingBosses(now),
    hp: state.hp,
    maxHp: state.maxHp,
    hpPct: state.maxHp > 0 ? Math.round((state.hp / state.maxHp) * 1000) / 10 : 0,
    // Экран показывает НАНЕСЁННЫЙ урон всего сервера и прогресс по нему —
    // так игрок видит вклад толпы, а не «сколько ещё осталось».
    // Сумма личных счётчиков, а не (maxHp − hp): после упора в ноль урон
    // продолжает засчитываться, и общий итог обязан расти вместе с ним.
    totalDamage: totalDealtOf(state),
    progressPct: state.maxHp > 0
      ? Math.round((totalDealtOf(state) / state.maxHp) * 1000) / 10
      : 0,
    // Коллективная победа: запас снят до нуля. Бои при этом ПРОДОЛЖАЮТСЯ —
    // это баннер-достижение, а не конец события (раньше атаки отбивались 409,
    // и опоздавшие теряли попытки, рейтинг и прогресс к порогам).
    defeated: Number(state.hp) <= 0,
    // Наблюдаемость капа DoT: срабатываний тик-капа за сутки / всего DoT-тиков.
    // Ноль целый день при живых burn-отрядах = кап на бое не доезжает.
    dotTicksCapped: Number(state.dotTicksCapped) || 0,
    dotTicksTotal: Number(state.dotTicksTotal) || 0,
    window: {
      active: !!win.active,
      index: win.activeIndex,
      total: win.windowsTotal,
      msLeft: win.msLeft,
      msUntilNext: win.msUntilNext,
      attacksLeft: attacksLeft(state, userId, now),
      attacksPerWindow: ATTACKS_PER_WINDOW,
      // Покупка доп. попыток за алмазы (2.0.22): клиент рисует кнопку по этим полям.
      attacksPurchased: purchasedAttacks(state, userId),
      attacksPurchasable: Math.max(0, PURCHASABLE_ATTACKS - purchasedAttacks(state, userId)),
      attackPurchaseCost: ATTACK_PURCHASE_COST,
    },
    personal: {
      damage,
      best: state.best?.[userId] || 0,
      norm,
      pct: norm > 0 ? Math.round((damage / norm) * 1000) / 10 : 0,
      rank: rankOf(state, userId),
      // Участников — с тем же фильтром >0, что и строки рейтинга: атака в
      // полный промах создаёт запись с damage 0, и «34 участника» против 33
      // строк в списке выглядело как расхождение рейтинга.
      participants: Object.values(state.damage || {}).filter((v) => Number(v) > 0).length,
    },
    milestones: MILESTONES.map((m) => ({
      pct: m.pct,
      gold: m.gold || 0,
      crystals: m.crystals || 0,
      summonCards: m.summonCards || 0,
      shards: m.shards || 0,
      materials: m.materials || null,
      hearts: m.hearts || 0,
      reached: norm > 0 && damage >= (norm * m.pct) / 100,
      claimed: claimed.includes(m.pct),
    })),
    ranking: {
      closed: !!state.closed,
      // Наружу отдаём ИМЯ, а не id: внутренний идентификатор аккаунта — не то,
      // что должны видеть другие игроки. Своя строка помечается флагом, чтобы
      // клиенту не требовался чужой id для подсветки «Вы».
      // Свою строку показываем ВСЕГДА, даже если игрок ниже двадцатого места.
      // Раньше список просто обрезался, и человек за пределами топа не видел
      // ни себя, ни своего места — со стороны это выглядит как «рейтинг
      // показывает не всех».
      top: (() => {
        const full = state.ranking || rankingPreview(state);
        const rows = full.slice(0, WORLD_BOSS_RANK_VISIBLE);
        const mineIdx = full.findIndex((r) => r.userId === userId);
        if (mineIdx >= WORLD_BOSS_RANK_VISIBLE) rows.push(full[mineIdx]);
        return rows.map((row) => ({
          rank: row.rank,
          damage: row.damage,
          name: nameOf(row.userId) || null,
          isMe: row.userId === userId,
        }));
      })(),
      // Сколько всего участников — чтобы игрок понимал, из скольких он N-й.
      total: (state.ranking || rankingPreview(state)).length,
      rewardClaimed: !!state.rankClaimed?.[userId],
      champion: world?.championId || state.championId || null,
      // Таблица наград за место — иначе экран рейтинга не отвечает на главный
      // вопрос «за что бороться». Infinity в JSON не переживает, поэтому хвост
      // отдаём как null.
      rewards: RANK_REWARDS.map((r, i) => ({
        from: i === 0 ? 1 : RANK_REWARDS[i - 1].max + 1,
        to: Number.isFinite(r.max) ? r.max : null,
        crystals: r.crystals || 0,
        shards: r.shards || 0,
        // Рамка из наград убрана (2.0.21): она держалась лишь до следующего
        // рейтинга, и «награда на сутки» читалась как насмешка.
        res: r.res || 0,
      })),
    },
    // Итоги ПРОШЛЫХ суток (аудит «рейтинг меняется», 03.09): финал игрок до
    // сих пор видел только в тексте письма и не мог сверить его с экраном —
    // отсюда вывод «рейтинг сломан». Отдаём дату, своё финальное место/урон
    // и топ-10 прошлых суток.
    previous: (() => {
      const prev = world?.previous;
      if (!prev || !prev.date) return null;
      const full = prev.ranking || rankingPreview(prev);
      const mineIdx = full.findIndex((r) => r.userId === userId);
      const rows = full.slice(0, 10);
      if (mineIdx >= 10) rows.push(full[mineIdx]);
      return {
        date: prev.date,
        closed: !!prev.closed,
        myRank: mineIdx >= 0 ? full[mineIdx].rank : null,
        myDamage: Number(prev.damage?.[userId]) || 0,
        participants: full.length,
        top: rows.map((row) => ({
          rank: row.rank,
          damage: row.damage,
          name: nameOf(row.userId) || null,
          isMe: row.userId === userId,
        })),
      };
    })(),
  };
}

/** Предпросмотр рейтинга до закрытия суток (не сохраняется в состоянии). */
/**
 * Живой рейтинг во время суток. Строится ТАК ЖЕ, как итоговый в closeRanking —
 * с тем же отбором: иначе игрок с нулевым уроном виднелся в списке днём и
 * пропадал после закрытия, а места у всех сдвигались.
 */
function rankingPreview(state) {
  return Object.entries(state?.damage || {})
    .filter(([, dmg]) => Number(dmg) > 0)
    .sort(byDamageRank)
    .map(([userId, damage], i) => ({ userId, damage: Number(damage) || 0, rank: i + 1 }));
}

module.exports = {
  WORLD_BOSSES,
  // Из чего складывается запас HP события: база + вклад каждого активного
  // игрока. Экспортируем, чтобы роуты и тесты не дублировали эти числа.
  BASE_BOSS_HP,
  HP_PER_ACTIVE_PLAYER,
  WINDOW_HOURS_UTC,
  WINDOW_MS,
  ATTACKS_PER_WINDOW,
  PURCHASABLE_ATTACKS,
  ATTACK_PURCHASE_COST,
  purchasedAttacks,
  attackCap,
  grantPurchasedAttack,
  WORLD_BOSS_RANK_VISIBLE,
  DAILY_NORM_PER_POWER,
  DAILY_NORM_POWER_EXPONENT,
  DAILY_NORM_COEFFICIENT,
  MILESTONES,
  RANK_REWARDS,
  CHAMPION_FRAME,
  utcDateKey,
  bossForDate,
  bossDossier,
  upcomingBosses,
  windowsForDay,
  windowState,
  ensureWorldBossState,
  closeRanking,
  rankRewardFor,
  worldBossDailyNorm,
  attacksLeft,
  spendAttack,
  applyDamage,
  pendingMilestones,
  markMilestoneClaimed,
  rankOf,
  publicWorldBoss,
  byDamageRank,
  rankingPreview,
  emptyState,
  // Расчёт суточного потолка: участники вчерашних суток → запас HP.
  participantsOf,
  damageDealtOf,
  totalDealtOf,
  plannedMaxHp,
  addDotTickCounters,
  HP_PER_PARTICIPANT,
  HP_MIN,
  HP_MAX,
  DEFAULT_PARTICIPANTS,
};
