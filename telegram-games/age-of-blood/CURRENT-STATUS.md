# Age of Blood — Current Status

_Last updated: 2026-07-13 (features + Mainnet-prep checkpoint)_

## ✅ Что уже выполнено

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

### ⏭️ Этапы 1-3 (магазин/ассеты/полировка) — НЕ начаты
- Этап 1: магазин — обновить `SECTION_ORDER`/labels под новый каталог (добавить
  special_offers/hero_packs, убрать «за алмазы»), экран статуса заказа, UI истории покупок.
- Этап 2: подключить 59 новых ассетов (mastery/season-pass/alliance/wallet/shop UI) через `uiAsset()`.
- Этап 3: QR-код, `100vw→100%`, тач-таргеты ≥44px, per-tab ErrorBoundary,
  скрыть dev-инструкции (App.jsx:3057), доделать `--app-vh`.
- Детали и P0/P1/P2 — в истории переписки (аудит выполнен).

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
1. **UI-этапы 1-3** (магазин: категории/статус заказа/история покупок; подключение
   59 ассетов mastery/season-pass/alliance/wallet/shop; мобильная полировка, QR,
   ErrorBoundary, dev-текст). Аудит и P0/P1/P2-план уже сделаны в переписке.
2. При готовности Mainnet BLOOD: задать `SOLANA_RPC_URL` + `SOLANA_TOKEN_MINT` +
   `SOLANA_TREASURY_SECRET_KEY` → включится сам (код готов).
3. Перед реальными продажами: выключить `REAL_SHOP_DRY_RUN` после живого теста.
4. Ещё герой-карточка в бою → заменить арт по схеме (новое имя `_vN`, убрать белый фон, прозрачный WebP).
5. Секретные Env не менять без подтверждения; `age-of-blood-landing` не трогать; без force-push.

## ✅ Прод сейчас (чекпоинт)
- HEAD `9968612`, ветка `main` синхронизирована, рабочее дерево чисто.
- Real Shop: dry-run ON, treasury `4Xqq…kg2A`, mainnet-beta. BLOOD отключён (безопасно).
- Боевая сцена: чистые боевые стойки, карточек нет (пиксельно проверено на проде).
