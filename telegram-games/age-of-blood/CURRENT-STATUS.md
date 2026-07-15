# Age of Blood — Current Status

_Last updated: 2026-07-15 — версия **1.1.8**, магазин включён, каталог
`2026-07-15-commercial-v2`._

## ✅ Магазин · платежи · выдача — РАБОТАЕТ

**Состояние:** реальные покупки **включены** (`purchasesHalted: false`), mainnet-beta,
KV подключён, гейт с **3-го уровня Лорда**. Проверка live-состояния:
`GET /api/real-shop/version` (commit, halted, dryRun, minLordLevel, kv).

### Цены — единый источник `priceUsd`
Цена товара задаётся **только в USD**; SOL считается на backend по **живому курсу**
(CoinGecko→Binance, кэш 60с) в момент создания заказа, USDC — 1:1. Скидка применяется
**один раз** к `priceUsd`, после конвертации не пересчитывается. Котировка SOL
фиксируется на 3 минуты. Раньше SOL-цена была захардкожена под мёртвый курс ~$133/SOL,
из-за чего товар за $4 списывал ~$2.

### Выдача (гарантия «деньги → товар»)
`grantPersistVerify`: grant → **`await` сохранения в KV** → **повторное чтение профиля
из KV как доказательство** → только потом `fulfilled`. Раньше сохранение было
fire-and-forget: на serverless лямбда замерзала после ответа, запись профиля (награда
**и** уведомление живут в одном объекте) терялась, а заказ помечался `fulfilled`.
- Идемпотентность: `user.fulfilledOrderIds` — повторный проход не дублирует награду.
- **Авто-восстановление**: если кошелёк не вернул signature, платёж находится по
  **memo в истории treasury** и заказ до-начисляется без повторной оплаты.
- Snapshot заказа (`catalogVersion` + `rewardSnapshot`): старый заказ всегда выдаётся
  по награде, за которую заплатили — новые цены задним числом не применяются.

### Восстановление: лёгкое vs тяжёлое (важно!)
- **`/api/init` — только лёгкий путь**: чтение KV, максимум 3 уже оплаченных заказа,
  **никакого RPC**. Возвращает `shopRecoveryPending`. Ответ ~1с даже при 100 pending.
- **Тяжёлый путь** — `POST /api/real-shop/reconcile` (фоном после загрузки игры и при
  открытии магазина) + админ-эндпоинты. Бюджет: ≤3 заказа, **ровно один**
  `getSignaturesForAddress` (общий memo-индекс), ≤40 parsed tx, дедлайн 12с.
- Backoff в KV на заказ (1м → 5м → 30м) → `recoveryStatus=needs_review`: перестаёт
  перебираться автоматически, но **не потерян** — админ-восстановление игнорирует
  backoff, а найденный платёж выдаётся всегда.
- ⚠️ Не возвращать тяжёлый скан в `/api/init` — он ломал вход (до ~884 RPC на логин).

### Коммерческая балансировка (`2026-07-15-commercial-v2`)
- Алмазы: **1 000 / 2 200 / 7 500** за $10 / $18 / $42.5 → **100 / 122 / 176** за $1.
- Пропуска: стандарт **$10** (только premium-линейка) → elite **$18** (elite + 10
  уровней = **500 сезонных очков** + 500💎 + эпик сундук + рамка), **апгрейд $8**.
  `season_pass_elite` ($30) — **снят с продажи**, оставлен для старых заказов.
- Ресурсы: мелкий $4 = 3 000/$; большой $12 = **40 000 + 75💎** = 3 333/$ (был хуже мелкого).
- Стартовый оффер: $3 = 200💎 + 2 карты (был 500💎+3 — подрывал все алмазные паки).
- Карта призыва за золото — **всегда 50 000**, скидки запрещены
  (`NEVER_DISCOUNTED_PACKS` + guard в `applyPriceDiscount`). Прочие акции работают.

**Инварианты:** treasury `4Xqq…Kg2A`, mainnet-beta, BLOOD off, Devnet нет, KV целы,
Environment Variables не трогались.

**Хвосты:** нужен арт `season-elite-frame.webp` (рамка выдаётся, но без картинки —
`TODO(art)` в `shop-catalog.js`); рекомендуется ротация `ADMIN_API_KEY`.

## ✅ Версия 1.1.6 — объединена в main
Источник: ветка `origin/release/1.1.6` (PR #1–#4 второго разработчика, PR #4 MERGED).
`origin/main` уже был на 1.1.6; довнесён последний QA-коммит `853fffe`
(скрыть тест/smoke-аккаунты из рейтинга и админки, показывать имя лорда).

**Что содержит 1.1.6:**
- полный frontend/backend/API, все игровые механики;
- **здания-добытчики** (gold_mine/sawmill/quarry/iron_mine) + их баланс;
- магазин (USDC/SOL, dry-run), Battle Pass, Альянс, профиль, древо мастерства, PvE;
- герои, карточные и боевые изображения (стойки без рамок — только в бою);
- новые тесты (**226/226**), документация.

**Сохранены production-инварианты (проверено):**
- Mainnet-only (`solana-config` mainnet-beta, без devnet-fallback);
- treasury `4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9Kg2A` (env, единый источник);
- BLOOD выключен, Devnet отсутствует; KV и сохранения игроков — не тронуты.

**⚠️ Платежи Real Shop:** 1.1.6 намеренно force-выключает dry-run в production
([shop-config.js:29](backend/shop-config.js) — dry-run в проде считается эксплойтом
«бесплатные товары»). Env `REAL_SHOP_DRY_RUN=1` в проде **игнорируется кодом** →
**реальные USDC/SOL-платежи на treasury Kg2A ВКЛЮЧЕНЫ.** Решением пользователя
оставлено как есть (принят дизайн 1.1.6). Env не менялся.

**Дочищено при мерже (Devnet не возвращать):** `.env.example` вернули на
`mainnet-beta`, убраны висячие devnet-энтри в `package.json`, devnet-ссылки в
`docs/STAGE-5`. Рабочая папка унифицирована с монорепо (убран лишний вложенный `.git`).

**Экономика 1.1.6:** building-based (day1 gold 400/ч … day30 gold 10 000/ч) —
баланс официального релиза 1.1.6 (не менялся мной; прод уже на нём).

---

## ✅ Что уже выполнено (ранее)

### 5. Real Shop treasury — исправлен верный on-curve адрес — ГОТОВО
- Прод-адрес был строчный `4Xqq...kg2A` — **off-curve** (битый, платежи безвозвратны).
  Пользователь подтвердил верный `4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9Kg2A`
  (заглавная **K**, `4Xqq...Kg2A`) — валиден **on-curve** (настоящий кошелёк).
- Обновил `REAL_SHOP_TREASURY_ADDRESS` в Vercel Production (единый источник истины,
  публичный адрес, без secret key). Редеплой, проверено на проде.
- `/api/mainnet/readiness`: `treasuryConfigured` теперь из shop-конфига +
  `treasuryAddressShort: "4Xqq...Kg2A"` (только булевы/короткий адрес, без RPC/секретов).
- Guard в `createOrder`: перед заказом проверка `network===mainnet-beta` + валидный
  treasury (из `cfg`, без хардкода). Тест-фикстуры на верный адрес. Тесты 207/207.
- Commit `cff4bf4`. dry-run=1 не менял, BLOOD выключен, devnet не возвращал.
- ⚠️ Перед отключением dry-run ещё раз подтвердить адрес `4Xqq...Kg2A`.
- BLOOD `rpc_not_mainnet` (SOLANA_RPC_URL=devnet) — не трогал, BLOOD намеренно выключен.
  Осталось (из аудита, ждёт подтверждения): переписать readiness с `rpcMainnetConfirmed`+
  `walletProvidersEnabled` и заменить «техническое сообщение» BLOOD-панели на контекстные.

### 4c. Остаточный перенос из 11111/4444 (полный аудит) — ГОТОВО
Полное сравнение архивов (11111 == 4444, один исходник за 12 июля) против прода:
новых файлов нет, дельта = 62 файла; прод новее по Mainnet/shop/solana/тестам/
хотфиксам. Перенесено то, что реально пропущено (не регрессируя прод):
- **17 арт-картинок**: 12 материалов + рубин/пыль + 3 сундука босса были
  заглушками (~2-3КБ), заменены на настоящий арт (11-36КБ). ASSET_VER 16→17.
  Материалы в рюкзаке теперь рендерят webp (был эмодзи). Commit `564290c`, `c5924a1`.
- **Древо мастерства** (ExpertiseTab): корона/ствол/3 ветви/орб-узлы/панель
  деталей/пульс + 150 строк CSS. Иконки оставлены из каталога `masteryIcon()`.
  Модель данных не тронута. Commit `153d65f`.
- **Косметика профиля**: арт-корона (была эмодзи), рамка-оверлей, строка
  бонусов «+3% урон / +5% защита». Бейджи Founder/Pass сохранены. Commit `c5924a1`.
- **Косметик-бонусы в бою**: `heroToBattler` применяет arena_crown +3% урона,
  founder_frame +5% защиты — теперь профильные бонусы честные. Commit `350fceb`.
- **Товар «Эксклюзивная рамка»** (founder_frame) вернули в каталог по крипто-цене
  USDC 8 / SOL 0.06. Фон базара магазина восстановлен. Commit `350fceb`, `c5924a1`.
- Проверки: build ✓, тесты 207/207, все аудиты ✓.

**НЕ перенесено (регресс/дизайн-решение, по правилу «не откатывать прод»):**
- Циклический Вархан с недельным окном активности (`GUILD_BOSS_INACTIVE` 409):
  после 16.07 закрыл бы босса на 3 дня, текущий фронт этого не обрабатывает →
  регресс доступности + уменьшил бы разнообразие боссов. Ревард гильд-босса в
  проде уже новее (grantBossChestDrop/guildBossStats/ECON_SCALE/анти-абуз).
- ×10 масштаб валют, смена модели мастерства (+2 фикс), удаление заточки экип.,
  переработка главного экрана — балансовые/архитектурные изменения прода.

### 0. Боевая сцена — масштаб, ориентация, чистые спрайты (Этап 0) — ГОТОВО
- Единый масштаб героев (убрано role/mount-масштабирование); босс крупнее
  (160% vs hero 128%), monster 118%; симметричный строй врагов (1→центр,
  2→края, 3→строй). Commit `09ee330`.
- `getStrictBattleSprite`: в бою только `/battle-stance/`, никаких
  портретов/карточек; прозрачный placeholder + URL-аудит. Commit `8d432f7`.
- **Карточки в пикселях**: 4 файла (blood_candle_sister, alley_bloodknife,
  blackwood_crossbowman, red_anvil_veteran) в `/battle-stance/` были рамочными
  карточками. Заменены на чистые стойки из арта пользователя (белый фон удалён
  flood-fill, прозрачный WebP, имена `_v3`, ASSET_VER 15→16 для сброса
  SW-CacheFirst). Пиксельно проверено на проде. Commits `71d2fad`, `9dbbf88`, `9968612`.
- Content-audit `scripts/audit-battle-stance-content.mjs` (sharp, soft-skip):
  ловит карточки по прозрачности/непрозрачным краям. Включён в assets:audit.
- Причина кэша: [vite.config.js] SW кэширует `/images/*` как CacheFirst 30 дней —
  замена по тому же URL не помогала; нужны новые имена файлов + бамп ASSET_VER.

### Этап 2 — Подключение 59 новых ассетов — ГОТОВО (59/59)
- Единый источник `visual-catalog.json` (секции mastery/seasonPass/alliance/shop/
  cosmetics/hub/wallet/altar) + резолверы в `imageAssets.js` (cache-bust).
- Подключено во всех разделах: Мастерство (8), Season Pass (баннер/треки/награды 8),
  Магазин (тайлы 12 + косметика 2 + промо-баннеры 4), Альянс (вкладки 5 + здания 4 +
  технологии 5 + босс-арт+навыки 5 + казна/сундуки/помочь 3), Кошелёк (1), Hub (1), Алтарь (1).
- `audit-visual-catalog.js` расширен (существование/пустота/дубли). Все 59 → 200 на проде.
- Commits `bae70d5`, `5e96ba5`, `2b692af`. Эмодзи оставлены как fallback (не удалялись).
- Финальная проверка пройдена: build ✓, все аудиты ✓, тесты 206/206, инварианты безопасны.

### ⏭️ Осталось (UI-этапы 1 и 3) — НЕ начаты
- Этап 1: магазин — `SECTION_ORDER`/labels под новый каталог (special_offers/hero_packs,
  убрать «за алмазы»), экран статуса заказа, UI истории покупок.
- Этап 3: QR-код, `100vw→100%`, тач-таргеты ≥44px, per-tab ErrorBoundary,
  скрыть dev-инструкции (App.jsx), доделать `--app-vh`.
- Ждёт визуальной проверки пользователем подключённых ассетов (Этап 2).

### 1. Обновления игры (из архивов) + rebase
- Перенесены обновления (season pass, shop treasury, ассеты монстров, backend/frontend).
- Rebase поверх 8 production-хотфиксов (PvE preview locks/KV timeouts, monster sprites) —
  5 конфликтов разрешены вручную, PvE-хотфиксы и фичи сохранены. Force-push не использовался.
- Исправлено: smoke-api guard (feature-flagged 404), 4 hero battle-stance (PNG→настоящий WebP).

### 2. Real Shop treasury (Solana Mainnet) — упрочнён
- Единственный источник правды — env `REAL_SHOP_TREASURY_ADDRESS`; хардкод удалён.
  Без env магазин `not ready` и отклоняет платежи (fallback-кошелька нет).
- Явные аудит-поля заказа: `expectedAmount` (сервер, из каталога), `receivedAmount`
  (из фактической Mainnet-tx), `treasuryAddress`, `transactionSignature`.
- Прод: treasury `4Xqq…kg2A` (верный), `REAL_SHOP_DRY_RUN=1` → реальные платежи ОТКЛЮЧЕНЫ.

### 3. Миграция BLOOD Solana Devnet → Mainnet (код-рефактор, вариант А)
- `solana-config.js`: сеть/RPC/mint только из env; дефолт `SOLANA_NETWORK=mainnet-beta`;
  **убран публичный devnet RPC fallback**; добавлены `isMainnet`, `configured`,
  `payoutsEnabled`, `unavailableReason`.
- Safe-disable: без Mainnet mint+RPC(+treasury для выплат) Web3/BLOOD «временно недоступен»
  (без краха); оба claim-эндпоинта возвращают `WEB3_UNAVAILABLE`.
- Frontend: explorer-ссылки Mainnet по умолчанию; Web3-панель показывает недоступность.
- Devnet RPC-константа вынесена в devnet-only скрипты; `.env.example`, тесты, логи — под Mainnet.

### 4b. Микро-мерж фич из 4444 (перенос «и то и то») — ГОТОВО
- **Сундуки в рюкзаке**: `backpackItems.js` — chest-wood/gold/iron.webp
  подключены в `CHEST_META` через `uiAsset`. Commit `18dca11`.
- **Дневной лимит этапов карты**: `battle-context.js` — `mapDailyAttempts
  {dayKey, completed[]}`, `validateMapSelection` возвращает
  `MAP_STAGE_DAILY_COMPLETED`; `routes/battle.js` помечает этап при победе.
  Микро-мерж: 8 PvE-хотфиксов сохранены (только +1 import, +1 вызов).
  Регресс-тест добавлен, 207/207. Commit `a6a49d3`.
- **Босс альянса**: `publicAlliance` отдаёт skills (name/icon/desc),
  превью наград (gold/crystals/bloodRubies+chest) и топ-10 damage-leaderboard
  из `boss.damageLog`. Frontend `AllianceBossPanel` рендерит тултипы навыков,
  строку наград и лидерборд (+CSS). Мёртвые поля расписания отброшены.
  Commit `724ccb1`.
- Проверки: build ✓, все статические аудиты ✓ (visual-catalog, sprite-urls,
  assets), тесты 207/207. Мерж чисто additive; хотфиксы/Mainnet/shop не тронуты.

### 4. Новые ассеты (обновление 4444) — перенесены
- **59 новых WebP** (все валидные RIFF): `alliance/` (22), `ui/` mastery+shop+cosmetics+chest+hub (28),
  `season-pass/` (8), `wallet/` (1). Чисто additive, перезаписей нет.
- НЕ перенесены (старая база, откатили бы прод): 43 конфликтных код-файла,
  4 PNG-подделки hero-webp, 32 фича-файла на старой базе. См. «осталось».

## ⚠️ Что осталось сделать

### 🟠 Активация Mainnet BLOOD (нужны данные от владельца)
Код готов. Для включения задать в Vercel Production (env я без подтверждения не меняю):
`SOLANA_NETWORK=mainnet-beta`, приватный `SOLANA_RPC_URL` (без публичного fallback),
`SOLANA_TOKEN_MINT` (Mainnet BLOOD — создать вручную), `SOLANA_TREASURY_SECRET_KEY` (backend).
Пока не заданы — BLOOD «временно недоступен», выплаты выключены. Токен/treasury не создаются авто.

### 🟠 Новые фичи из апдейта 4444 (mastery, alliance UI, season-pass UI, wallet-таб)
- Апдейт 4444 собран на СТАРОЙ базе — его код-файлы откатили бы Mainnet/real-shop/хотфиксы.
- Перенесены только ассеты. Чтобы получить сами фичи без регресса — **пересобрать апдейт
  на текущей git-базе** и перенести чисто.

### 🟠 Real Shop — перед реальными продажами
Выключить `REAL_SHOP_DRY_RUN` только после финального подтверждения адреса и живого
теста на малую сумму.

## 🧪 Результаты тестов (текущий checkpoint)
- Backend: `199 pass / 0 fail`.
- Build: `✓ built` (vite ~3.6s) + asset audit OK (hero 50/50, equipment 60/60, scene 15).
- check:deploy: smoke + persistence OK (сохранение игроков цело).
- check:real-shop (dry-run): OK — mainnet-beta, treasury `4Xqq…kg2A`, реальных списаний нет.
- /api/solana/config: BLOOD disabled, `rpcUrl:null`, devnet-fallback отсутствует.

## 🔖 Commit / деплой
- Ветка `main`. Push — обычный fast-forward, **без force**.
- Ключевые коммиты: `b58d614` (BLOOD Mainnet refactor), `a35a9fe` (real-shop hardening),
  `cb3e35b` (архив+хотфиксы), + текущий «Update … latest features and Mainnet preparation».
- Vercel: авто-деплой из git, проверяется до статуса Ready. `ageofblood.net` HTTP 200, health ok.

## 🌐 Состояние Mainnet
- **Real Shop (USDC/SOL): Mainnet-beta**, treasury `4Xqq…kg2A`, dry-run ON (безопасно).
- **BLOOD token: код Mainnet-ready, но отключён** (prod env ещё `SOLANA_NETWORK=devnet` +
  нет Mainnet mint) → Web3 «временно недоступен». Devnet в продакшене не используется.

## ▶️ С чего продолжить в следующий раз
1. **Визуальная проверка Этапа 2** пользователем (59 ассетов подключены и на проде).
2. **UI-этап 1** (магазин): `SECTION_ORDER`/labels под новый каталог (special_offers/
   hero_packs, убрать «за алмазы»), экран статуса заказа, UI истории покупок.
3. **UI-этап 3**: QR-код, `100vw→100%`, тач-таргеты ≥44px, per-tab ErrorBoundary,
   скрыть dev-инструкции (App.jsx), доделать `--app-vh`.
4. При готовности Mainnet BLOOD: задать `SOLANA_RPC_URL` + `SOLANA_TOKEN_MINT` +
   `SOLANA_TREASURY_SECRET_KEY` → включится сам (код готов).
5. Перед реальными продажами: выключить `REAL_SHOP_DRY_RUN` после живого теста.
6. Ещё герой-карточка в бою → заменить арт по схеме (новое имя `_vN`, убрать белый фон, прозрачный WebP).
7. Секретные Env не менять без подтверждения; `age-of-blood-landing` не трогать; без force-push.

## ✅ Прод сейчас (чекпоинт)
- HEAD `2b692af`, ветка `main` синхронизирована, рабочее дерево чисто.
- Real Shop: dry-run ON, treasury `4Xqq…kg2A`, mainnet-beta. BLOOD отключён (безопасно).
- Боевая сцена: чистые боевые стойки, карточек нет.
- **59/59 новых ассетов подключены** (visual-catalog единый источник) и отдаются 200 на проде.
- Финальная проверка: build ✓, все аудиты ✓, тесты 206/206, инварианты безопасны, логи чистые.
