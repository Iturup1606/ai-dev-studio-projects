# Age of Blood — Current Status

_Last updated: 2026-07-13 (features + Mainnet-prep checkpoint)_

## ✅ Что уже выполнено

### 0. Боевая сцена — масштаб и ориентация (Этап 0)
- Боевая сцена уже использует единый `BattleSprite` с чистыми battle-stance (без
  рамок/карточек/портретов/звёзд/уровня) — подтверждено аудитом.
- Исправлено: единый масштаб героев (убрано role/mount-масштабирование), босс
  заметно крупнее (160% vs hero 128% — ~+25%, monster 118%), симметричный строй
  врагов (1→центр, 2→края, 3→полный строй).
- Ассеты: 50/50 hero battle-stance + 8 PNG + 9 undead WebP — все на месте.
- Требует визуальной проверки: масштаб босса (клиппинг), ориентация новых undead.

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
1. Пересобрать апдейт 4444 на текущей git-базе → перенести новые фичи (mastery/alliance/season-pass/wallet).
2. При готовности Mainnet BLOOD: задать 4 env-переменные (см. выше) → активация.
3. Перед продажами: выключить dry-run после живого теста.
4. Секретные Env не менять без подтверждения; `age-of-blood-landing` не трогать; без force-push.
