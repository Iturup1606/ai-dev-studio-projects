# Age of Blood — Agent Guide

Файл для AI-агентов, работающих с проектом **Age of Blood**. Проект — браузерная idle/RPG игра (ПК + мобильный браузер), рассчитанная на вход без Telegram через гостевой `localStorage`-id.

**Язык общения:** все ответы пользователю — только на русском языке (планы, отчёты, объяснения, результаты проверок, сообщения об ошибках). Код, команды, идентификаторы и названия файлов не переводятся.

---

## 1. Общая архитектура

- **Монорепозиторий** с двумя основными частями:
  - `frontend/` — React + Vite, PWA, SPA.
  - `backend/` — Node.js + Express (единый `server.js` + модули).
- **Vercel deployment**:
  - Frontend собирается в `frontend/dist`.
  - API маршрутизируются через `api/` (Vercel Functions) → бридж в `backend/server.js`.
  - `vercel.json` задаёт rewrites, кэширование статики и сборку.
- **Персистентность**:
  - На Vercel: **Vercel KV / Upstash Redis** (`@upstash/redis`).
  - Локально: `backend/game-data.json` (генерируется автоматически, в `.gitignore`).
  - Без KV на Vercel health возвращает `503` — деплой не считается готовым.
- **Web3/Solana**:
  - Отдельный BLOOD-токен (SPL) — **в настоящее время отключён**, код готов к Mainnet.
  - Real Shop — реальные покупки за USDC/SOL на Mainnet, в настоящее время в dry-run режиме.

---

## 2. Технологический стек

### Frontend
- **React 18** (JSX), `frontend/src/main.jsx` — точка входа.
- **Vite 5** + `@vitejs/plugin-react`.
- **Vite PWA** (`vite-plugin-pwa`) — service worker с CacheFirst для `/images/*` и shell-precache.
- **Vitest** + **jsdom** для компонентных/юнит-тестов (`*.test.{js,jsx}`).
- **Playwright** для e2e-тестов (`frontend/e2e/`).
- **@twa-dev/sdk** для Telegram Mini App (опционально).
- **@solana/web3.js** и **@solana/spl-token** для Web3-кошелька.

### Backend
- **Node.js** + **Express 4**.
- **@upstash/redis** для KV.
- **@solana/web3.js** + **@solana/spl-token** для Solana.
- **tweetnacl** для подписей Telegram / ed25519.
- **cors**, **bs58**.
- Тесты: встроенный `node:test` (`node --test`).

### Инфраструктура / DevOps
- **Vercel**: авто-деплой из git, serverless-функции.
- **Python-скрипты**: генерация/оптимизация ассетов ( heroes, битвы, эффекты, UI).
- **Node-скрипты**: аудит ассетов, smoke-тесты, симуляции экономики, проверки Solana.

---

## 3. Структура репозитория

```
├── api/                    # Vercel Functions entry points
│   ├── _bridge.js          # Нормализация URL и прокси в Express
│   ├── [...path].js        # Catch-all /api/*
│   ├── health.js           # GET /api/health (rewrite /health)
│   └── init.js             # POST /api/init (cold-start надёжность)
├── backend/                # Express backend
│   ├── server.js           # Главный файл приложения (~5.5k строк)
│   ├── storage.js          # KV / file абстракция
│   ├── load-env.js         # Загрузка .env для локальной разработки
│   ├── env-guard.js        # Production env checks
│   ├── auth/               # Telegram, session, accounts, admin-session
│   ├── routes/             # Отдельные route-файлы (health, battle, alliance, guild, territory, craft, quests, buildings, leaderboard, preregister, social)
│   ├── tests/              # Backend тесты (node:test)
│   └── *.js                # Модули игровой логики (economy, combat-engine, pve-monsters, shop-*, solana-*, etc.)
├── frontend/               # React + Vite SPA
│   ├── src/
│   │   ├── App.jsx         # Основной компонент приложения (~4.2k строк)
│   │   ├── main.jsx        # Точка входа
│   │   ├── tabs/           # Основные вкладки игры (Heroes, Battle, Castle, Shop, Wallet, Alliance, etc.)
│   │   ├── components/     # Переиспользуемые компоненты
│   │   ├── utils/          # Утилиты (api, imageAssets, heroDisplay, etc.)
│   │   ├── data/           # Каталоги (heroesCatalog, equipment.json, tooltips)
│   │   ├── i18n/           # Локализации EN/RU/ZH
│   │   └── constants/      # UI-константы
│   ├── public/images/      # Игровые ассеты (heroes, monsters, ui, etc.)
│   ├── e2e/                # Playwright e2e-тесты
│   ├── dist/               # Production-сборка (Vercel outputDirectory)
│   └── vite.config.js      # Vite + PWA конфигурация
├── scripts/                # Утилиты и проверки
│   ├── *.mjs               # Аудит ассетов, smoke-api, проверка Solana, генерация кадров
│   ├── *.py                # AI/процедурная генерация ассетов, оптимизация
│   ├── *.js                # Симуляции экономики, тесты ресурсов
│   └── all_skills_prompts.json
├── shared/
│   └── heroes-config.json  # Единый конфиг героев (backend + frontend)
├── docs/                   # Документация по этапам и балансу
├── .env.example            # Шаблон переменных окружения
├── vercel.json             # Vercel конфигурация
├── package.json            # Корневые скрипты (dev, build, smoke, simulate, audit)
└── AGENTS.md               # Этот файл
```

---

## 4. Команды разработки

### Установка
```bash
npm install
npm install --prefix frontend
npm install --prefix backend
```

### Локальный запуск
```bash
# Backend (http://127.0.0.1:3001)
npm run dev:backend

# Frontend (http://127.0.0.1:5173), проксирует /api → backend
npm run dev:frontend

# Оба одновременно
npm run dev:all
```

### Сборка
```bash
npm run build            # vite build в frontend/dist
```

### Тесты
```bash
# Backend тесты (node:test)
npm run test --prefix backend
# или из backend/: npm test

# Frontend юнит/компонентные тесты (vitest)
npm run test --prefix frontend
# или из frontend/: npm test

# E2E (Playwright) — запускает frontend и backend автоматически
npm run test:e2e --prefix frontend
npm run test:e2e:ui --prefix frontend
```

### Проверка перед деплоем
```bash
# Smoke API
npm run smoke:api
# или с доменом: API_URL=https://ageofblood.net npm run smoke:api

# Проверка сохранения прогресса
npm run test:persistence
# API_URL=https://ageofblood.net npm run test:persistence

# Проверка Solana
npm run verify:solana https://ageofblood.net

# Полный deploy-check
npm run check:deploy          # smoke + persistence

# Real Shop dry-run проверка
npm run check:real-shop
# API_URL=https://ageofblood.net npm run check:real-shop

# Аудит ассетов
npm run assets:audit
# или в frontend: npm run assets:audit
```

### Симуляции экономики
```bash
npm run simulate:first60      # первая сессия
npm run simulate:season30     # 30-дневная экономика
npm run simulate:all
```

---

## 5. Переменные окружения

Копируйте `.env.example` в `backend/.env` или `.env` в корне. Файл `.env.local` — для секретов и не коммитится.

### Обязательные для production
| Переменная | Назначение |
|------------|------------|
| `SESSION_SECRET` | Случайная строка ≥32 символов для подписи сессий |
| `KV_REST_API_URL` | URL Vercel KV / Upstash Redis |
| `KV_REST_API_TOKEN` | Токен Vercel KV / Upstash Redis |
| `AUTH_ALLOW_GUEST=1` | Включить гостевой вход (браузер) |
| `TELEGRAM_BOT_TOKEN` | Telegram-вход (опционально, альтернатива/дополнение гостю) |

### Real Shop (Mainnet USDC/SOL) — dry-run по умолчанию
| Переменная | Назначение |
|------------|------------|
| `REAL_SHOP_ENABLED=1` | Включить магазин |
| `REAL_SHOP_NETWORK=mainnet-beta` | Сеть |
| `REAL_SHOP_RPC_URL` | Mainnet RPC |
| `REAL_SHOP_TREASURY_ADDRESS` | Публичный pubkey казны (только pubkey, **не private key**) |
| `REAL_SHOP_USDC_MINT` | USDC mint |
| `REAL_SHOP_USDC_ENABLED=1` / `REAL_SHOP_SOL_ENABLED=1` | Валюты |
| `REAL_SHOP_DRY_RUN=1` | **Тестовый режим без реальных списаний** |

**Важно:** в production `REAL_SHOP_DRY_RUN` принудительно игнорируется кодом (`shop-config.js`), если казна настроена на mainnet — реальные оплаты будут проверяться on-chain. Не выключайте dry-run без явного подтверждения владельца. Дополнительно confirm-гейт (`shop-routes.js`) всегда отклоняет dry-run на сети mainnet-beta (код `DRY_RUN_ON_MAINNET`) — бесплатная выдача на денежном сервере невозможна by design.

### BLOOD SPL-токен (отключён до задания Mainnet env)
| Переменная | Назначение |
|------------|------------|
| `SOLANA_NETWORK=mainnet-beta` | mainnet-only (devnet fallback удалён) |
| `SOLANA_RPC_URL` | Приватный Mainnet RPC |
| `SOLANA_TOKEN_MINT` | Mainnet BLOOD mint |
| `SOLANA_TREASURY_SECRET_KEY` | Backend treasury key для выплат (только backend env) |
| `SOLANA_MAX_CLAIM_AMOUNT` | Лимит на одну выплату (default 100) |
| `SOLANA_DAILY_CLAIM_CAP` | Дневной лимит на игрока |

Без `SOLANA_RPC_URL` + `SOLANA_TOKEN_MINT` BLOOD возвращает `WEB3_UNAVAILABLE`.

### Прочие
| Переменная | Назначение |
|------------|------------|
| `CORS_ORIGINS` | Запятыми разделённые origin для CORS |
| `ADMIN_API_KEY` | Доступ к `/api/admin/*` |
| `WHEEL_ENABLED=1` | Колесо фортуны (default off) |
| `RESEND_API_KEY`, `PREREG_*` | Preregister / landing через Resend |
| `SENTRY_DSN` | Опциональный мониторинг ошибок |

---

## 6. Режимы авторизации

- **Guest-only** (`AUTH_ALLOW_GUEST=1`, без Telegram): игрок получает `guest_*` id в `localStorage` и JWT после `/api/init`.
- **Telegram-only** (`TELEGRAM_BOT_TOKEN`): вход через Telegram initData.
- **Hybrid**: оба режима одновременно.
- В production без `AUTH_ALLOW_GUEST=1` и без `TELEGRAM_BOT_TOKEN` сервер не стартует (`env-guard.js`).
- Гостевой ID формируется как `guest_10000001+` через atomic incr в KV или локальный счётчик.
- Сессии подписываются JWT (`SESSION_SECRET`), middleware `auth/middleware.js` проверяет `Authorization: Bearer <token>`.
- **IDOR guard**: любой route-параметр `:userId` должен совпадать с аутентифицированным `userId`, иначе `403 FORBIDDEN_USER_MISMATCH`. Admin/debug/dev routes освобождены.

---

## 7. Хранение данных

- **KV mode** (`KV_REST_API_URL` + `KV_REST_API_TOKEN`):
  - Каждый игрок — отдельный ключ `aob:user:<id>` + `aob:user:<id>:ver` (optimistic concurrency).
  - Индекс `aob:user:index` для лидербордов. SADD идёт атомарно внутри Lua CAS-записи профиля; при пустом индексе `loadAllUsers` сам перестраивает его bounded SCAN-ом по `aob:user:*` (профили есть, индекса нет — наследие best-effort sadd и wipe-all).
  - Гильдии — `aob:guilds`, security — `aob:security`.
  - Shop-заказы — `aob:shop:order:<orderId>` + per-user индекс.
  - Tx signature → order index (`aob:shop:txsig:<sig>`) предотвращает двойную трату.
- **File mode** (локально): `backend/game-data.json`.
- **Memory-only** (Vercel без KV): данные теряются после cold start — `health` возвращает `503`.

### Конфликты версий
- `saveUserCas` использует Lua-скрипт с проверкой `_storageVersion`. При конфликте бросается `StorageConflictError` — **не переходить на новую версию автоматически**, чтобы не затирать прогресс.

---

### Сохранение перед ответом гарантирует persistMiddleware, а не `await`

Голый `saveDataToDisk()` без `await` в обработчике — **норма, а не баг**.
`persistMiddleware` (`backend/request-persist.js`) подменяет `res.json` и ждёт
`Promise.all(req._saveQueue)` ДО отправки ответа; сбой записи превращается в
честный 503 (`PERSISTENCE_FAILED` / `STORAGE_CONFLICT`). Лямбда не может
замёрзнуть до записи — она ещё не ответила. На 04.08 таких вызовов 106 против
86 с `await`, и это не 106 багов.

**Но зонтик действует только для ответов через `res.json`.** Обработчик,
который сохраняет и отвечает через `res.send`, `res.end`, `res.sendStatus` или
`res.redirect`, теряет запись по-настоящему: очередь никто не ждёт, ответ уходит
сразу, лямбда замерзает. Сейчас таких мест нет — проверено по всем файлам с
сохранением. Добавляешь новый ответ мимо `res.json` рядом с мутацией — либо
переводи на `res.json`, либо ставь явный `await`.

Не «чинить» голые вызовы массовой расстановкой `await`: половина обработчиков
синхронные, и такая правка превратит их в async без нужды.

---

### Снимок «до» перед правкой, меняющей числа у живых игроков (ОБЯЗАТЕЛЬНО)

Правка меняет характеристики, формулу мощи, схему предметов, конвертацию или
экономику? **До выката** снимается агрегат по затронутой величине: распределение
(min / p10 / q1 / median / q3 / p90 / max), количество затронутых объектов и
игроков. Кладётся в отдельный KV-ключ с датой, версией и хэшем коммита. Средних
недостаточно — по ним не видно хвоста.

Без снимка любой последующий разбор превращается в рассуждение о том, чего мы
не знаем. Это не гипотеза, а уже случившееся:

- **Пересчёт v2→v3 необратим.** `migrateFlatRollToPercent` перезаписывает props
  новыми значениями; старые не сохраняются нигде. Детерминированность сида
  работает только вперёд — восстановить, чем предмет был, нельзя.
- **Размер обвала экипировки неизмерим.** Сравнить можно только v3 с v3, а
  обвал был сменой самой шкалы. Сравнение когорт меряет удачу ролла (10%
  разницы), а не пересчёт (в открытом случае предмет упал 9.1K → 1.1K).
- **Просадки мощи у 21 игрока неоценимы.** Мы знаем, кого затронуло, но не
  знаем на сколько — и потому не можем посчитать компенсацию. Линейки нет.
- **Отток после балансных правок не виден.** `lastActive` обновляется при любом
  чтении профиля, включая фоновое, поэтому даёт 100% активных в любой выборке.

Отдельно: о просадке узнали от двух игроков из 21 затронутого. Малая выборка не
пробивается через жалобы — если изменение не измерено до выката, оно останется
незамеченным, а не «незначительным».

---

## 8. Real Shop — важные детали

- **Единый источник цены** — `priceUsd` в `backend/shop-catalog.js`.
- SOL-цена считается по живому курсу (CoinGecko → Binance, кэш 60с) в момент создания заказа, фиксируется на 3 минуты.
- USDC — 1:1.
- Скидка применяется один раз к `priceUsd`, после конвертации не пересчитывается.
- **Выдача товара** (`grantPersistVerify`):
  1. grant награды в память,
  2. `await` сохранения в KV,
  3. повторное чтение профиля из KV как доказательство,
  4. только потом `fulfilled`.
- Идемпотентность через `user.fulfilledOrderIds`.
- **Восстановление**:
  - `/api/init` — только лёгкий путь (≤3 уже оплаченных заказа, без RPC), возвращает `shopRecoveryPending`.
  - `POST /api/real-shop/reconcile` — тяжёлый путь фоном (≤3 заказа, один `getSignaturesForAddress`, ≤40 parsed tx, дедлайн 12с).
  - Backoff в KV: 1м → 5м → 30м → `recoveryStatus=needs_review`.
- **Каталог** (`backend/shop-catalog.js`) версионируется (`CATALOG_VERSION`), старые заказы выдаются по `rewardSnapshot`.
- Проверка: `npm run check:real-shop` — сверяет конфиг (treasury `4Xqq...Kg2A`, mainnet-beta), что `payment.rpcUrl` не утекает клиенту, и что dry-run confirm на mainnet отклоняется (код `DRY_RUN_ON_MAINNET`). Полный dry-run прогон структурно невозможен: `createOrder` требует mainnet-beta, а гейт confirm запрещает dry-run на mainnet-beta.

### Общий платёжный путь — ОБЯЗАТЕЛЬНО для любого экрана покупки

**Хардкод валюты запрещён.** Новый экран, продающий за реальные деньги, обязан
брать выбор валюты из `usePaymentCurrency` + `CurrencyChoice` и проводить оплату
через `runRealShopPurchase` (параметр `currency` обязателен, дефолта нет).
Список валют — из ответа своего же роута (`currencies`, `usdcMint`,
`solUsdPrice`), источник истины — флаги `REAL_SHOP_USDC_ENABLED` /
`REAL_SHOP_SOL_ENABLED`.

Цена вопроса измерена: `LimitedOfferTab` полгода отправлял `currency: 'USDC'`
жёстко. У игрока с балансом в SOL заказ создавался, оплата в кошельке не
проходила, он уходил. **За всё время из лимит-оффера не было выдано ни одного
заказа** — при том что в pending лежат брошенные USDC-попытки трёх игроков
начиная с 25.07 (один пробовал 3 раза, другой 7). Захардкоженная валюта не
«снижала конверсию» — она обнуляла продажи целого экрана, и по агрегатам это
выглядело как отсутствие спроса.

### Мониторинг оплаты: нулевая конверсия при ненулевых pending

Если у экрана покупки **нет ни одного `fulfilled`-заказа, а pending-заказы
есть** — это симптом сломанной оплаты, а не отсутствия спроса. Проверять в
таком порядке:

1. `GET /api/admin/real-shop/orders-scan?status=pending` — есть ли `txSignature`
   и `confirmedAt`. Пусто у всех → до подписи в кошельке никто не доходит.
2. `GET /api/admin/real-shop/treasury-scan` — приходили ли платежи от этих
   игроков вообще. Нет прихода → деньги не списаны, чинить надо путь до оплаты,
   а не выдачу.
3. Одинаковая валюта во всех брошенных заказах экрана — почти наверняка она
   навязана кодом, а не выбрана игроком.

Повторные заказы одного игрока за короткий срок — это не абьюз, а человек,
который очень хотел заплатить и не смог.

---

## 9. Solana / BLOOD

- **Mainnet-only**: devnet fallback удалён. Код готов к mainnet, но BLOOD отключён до задания `SOLANA_RPC_URL` + `SOLANA_TOKEN_MINT`.
- **Кошелёк** в UI: Phantom / Backpack / Solflare (`@solana/wallet-adapter` через CDN или SDK — см. frontend-код).
- **Claim SPL**: `POST /api/token/claim` с проверками anti-cheat, idempotency, daily cap, max per claim.
- **Treasury secret** — только в backend env (`SOLANA_TREASURY_SECRET_KEY`), не в git.
- Проверка после деплоя: `npm run verify:solana https://your-domain.vercel.app`.

---

## 10. Стиль кода и соглашения

### Форматирование и линтинг
- **ESLint / Prettier не настроены**. Проект не использует автоформатирование.
- Следуйте стилю окружающего кода:
  - Отступы 2 пробела.
  - Одинарные кавычки в JS.
  - Комментарии и пользовательский текст — на русском, но кодовые идентификаторы и технические термины — на английском.
  - `const` / `let`, `function` declarations, `require()` в backend.
  - Frontend — ES modules (`import`/`export`).

### Модули
- Backend: один `server.js` импортирует десятки модулей. Логика разделена по доменам (`economy.js`, `combat-engine.js`, `shop-*.js`, `pvp-season.js`, `account-talents.js` и т.д.).
- Роуты частично вынесены в `backend/routes/`, частично регистрируются inline в `server.js`.
- Frontend: компоненты в `frontend/src/components/`, вкладки в `frontend/src/tabs/`, утилиты в `frontend/src/utils/`, константы в `frontend/src/constants/`.

### Именование
- API endpoints: `/api/<domain>/<action>`.
- Файлы: kebab-case (`shop-routes.js`, `pvp-season.js`).
- Компоненты React: PascalCase (`BattleScene.jsx`, `RealShopPanel.jsx`).
- Константы UPPER_SNAKE_CASE для игровых констант (`LORD_XP_PER_BATTLE`, `ARENA_ENERGY_MAX`).

### Ассеты
- Основной формат — **WebP** (`*.webp`).
- Герои в бою: `frontend/public/images/heroes/battle-stance/<id>.webp` (прозрачный фон, чистые стойки, не карточки).
- Единый визуальный каталог — `visual-catalog.json` + резолверы `frontend/src/utils/imageAssets.js`.
- При замене арта по тому же URL нужно менять имя файла (`_vN`) и бампить `ASSET_VER`, т.к. Service Worker кэширует `/images/*` CacheFirst на 30 дней.
- Аудит ассетов: `npm run assets:audit`.

### Тестовые соглашения
- Backend: `node --test tests/*.test.js`. Используется встроенный `node:test` + `node:assert/strict`.
- Тесты не должны зависеть от внешних сетевых вызовов (dry-run, mock-данные).
- Frontend: Vitest + jsdom + `@testing-library/react`.
- E2E: Playwright с проектами desktop/android/iphone/small.

---

## 11. Безопасность

- **Секреты не в git**: `.env`, `.env.local`, `backend/.env`, `backend/game-data.json`, `backend/prereg-data.json`, `backend/shop-orders-data.json` — в `.gitignore`.
- **SESSION_SECRET** ≥32 символов обязателен в production.
- **ADMIN_API_KEY** — для admin routes; не используйте слабые или дефолтные значения.
- **CORS**: в production без `CORS_ORIGINS` CORS отключен (`origin: false`).
- **Rate limiting**: `anti-cheat/rate-limiter.js` для auth и общих endpoint.
- **Anti-cheat**: `registerAntiCheat`, `createGameSecurityState`, лимиты ресурсов, ежедневные капы (`backend/economy-limits.js` — единый кап алмазов 500/день, реферальный потолок 150/день, лимит золотого алтаря 30/день, оффлайн-кап пассивки 12ч), security profile.
- **IDOR guard**: параметр `:userId` проверяется на совпадение с сессией.
- **Real Shop**:
  - Только pubkey казны в env, private key не нужен для приёма платежей.
  - Tx signature → order index в KV предотвращает двойную трату.
  - `dryRun` в production принудительно игнорируется кодом.
- **Solana**:
  - Treasury secret только в backend env.
  - Mainnet требует явного `SOLANA_RPC_URL` + `SOLANA_TOKEN_MINT`.

---

## 12. Важные ограничения и подводные камни

1. **Не возвращайте devnet / BLOOD fallback** — проект mainnet-only. Публичный devnet RPC удалён.
2. **Не убирайте защитную логику форс-отключения dry-run на mainnet** (`shop-config.js` игнорирует флаг `REAL_SHOP_DRY_RUN`, если казна настроена на mainnet; confirm-гейт в `shop-routes.js` отдельно отклоняет dry-run на сети `mainnet-beta`, код `DRY_RUN_ON_MAINNET`) без явного подтверждения владельца проекта и живого теста на малую сумму.
3. **Не изменяйте секретные env** (`SOLANA_TREASURY_SECRET_KEY`, `ADMIN_API_KEY`, `SESSION_SECRET`) без подтверждения.
4. **Не делайте force-push** в `main` (см. §16.5).
5. **Vercel KV обязателен** для production; без него прогресс игроков теряется.
6. **Service Worker** кэширует `/images/*` агрессивно — заменяя арт, меняйте имя файла или бампите `ASSET_VER`.
7. **Тяжёлый on-chain scan** не должен выполняться в `/api/init` (см. §8, раздел «Восстановление»).
8. **Backend `server.js` огромен** — новую игровую логику лучше выносить в отдельные модули и импортировать, а не добавлять в `server.js`.
9. **Stars-цена в Mini App витрине = `priceUsd × 77`** — единая формула конвертации, не пересчитывайте иначе.
10. **Solana-упоминания (кошелёк, mainnet, RPC, treasury, любые Web3-термины) не должны попадать в код/тексты Telegram Mini App**, видимые модераторам Telegram.

---

## 13. Быстрый старт для агента

```bash
# 1. Установка зависимостей
npm install && npm install --prefix frontend && npm install --prefix backend

# 2. Скопировать env (локально guest-вход работает без KV)
cp .env.example backend/.env
# Отредактируйте SESSION_SECRET, остальное можно оставить пустым

# 3. Запуск backend (http://127.0.0.1:3001)
npm run dev:backend

# 4. В другом терминале — frontend (http://127.0.0.1:5173)
npm run dev:frontend

# 5. Проверка
npm run smoke:api
npm run test:persistence

# 6. Перед коммитом
npm run build
npm run assets:audit
npm test --prefix backend
npm test --prefix frontend
```

---

## 14. Полезные ссылки внутри проекта

- `DEPLOY.md` — полная инструкция по деплою на Vercel.
- `CURRENT-STATUS.md` — текущее состояние релиза, баланс, хвосты, чекпоинты.
- `docs/ECONOMY-BALANCE.md` — целевые метрики F2P, формулы, стоки.
- `docs/STAGE-1-FOUNDATION.md` — фундамент (хранилище, health, smoke).
- `docs/STAGE-5-WEB3-PRODUCTION.md` — Web3/Solana production.
- `backend/shop-config.js` — конфиг Real Shop.
- `backend/shop-catalog.js` — каталог товаров и цены.
- `backend/storage.js` — абстракция хранилища.
- `frontend/vite.config.js` — Vite + PWA.
- `vercel.json` — деплой-конфигурация.

---

## 15. Синхронизация кода (ОБЯЗАТЕЛЬНО)

1. ПЕРЕД началом любой работы: выполни `git pull`, чтобы локальные файлы совпадали с последней версией на GitHub. Если есть незакоммиченные изменения — сначала спроси меня, что с ними делать.
   **Не один раз за сессию, а перед КАЖДОЙ новой задачей**: в проекте два разработчика, main двигается в течение дня. Работа, начатая от устаревшего `main`, кончается конфликтом в `server.js` (см. §16).

2. ПОСЛЕ завершения работы: все изменения должны быть закоммичены и запушены (git add → git commit → git push). Запрещено оставлять изменения только локально или только на проде.

3. ПОСЛЕ каждого деплоя: убедись, что локальная папка, GitHub (main) и прод на Vercel — это ОДНА И ТА ЖЕ версия. Проверка: git status должен показывать "nothing to commit, working tree clean" и "Your branch is up to date with origin/main".

4. В конце каждой сессии выводи мне статус:
   ✅ Локально = GitHub = Прод (версия X.X.X)
   или предупреждение, если что-то разошлось.

5. Никогда не редактируй файлы напрямую на GitHub через веб — только через локальную папку с последующим push.

---

## 16. Работа вдвоём в одном main

Нас двое, ветка одна, бета идёт с живыми игроками и реальными платежами. Правила ниже — только про то, что уже трижды ломалось.

1. **`git pull` перед каждой задачей.** Не «раз в день», а перед началом работы над каждой задачей — см. §15.1.

2. **Объявляй крупное ДО начала, а не после.** Реструктуризация репозитория, переезд файлов/папок, распил большого модуля, смена версии, массовый рефактор — сначала сообщение в чат («беру X, распиливаю на Y»), потом код. Полдня работы напротив чужого переезда файлов не сливается никаким rebase.

3. **Версию бампит тот, кто закрывает релиз** — и объявляет об этом. Молчаливый бамп посреди чужой работы ломает lock-файлы и `dataVersion` у всех трёх `package.json`. Не свой релиз — версию не трогаешь.

4. **Горячие файлы бери с объявлением.** `backend/server.js` (~5k строк), `backend/storage.js`, `frontend/src/App.jsx`, `frontend/src/index.css`, локали `i18n/locales/*.js` — правятся обеими сторонами чаще всего. Пишешь «беру server.js, роуты арены» — и работаешь. Если файл уже занят: либо ждёшь, либо договариваешься о границах (разные участки файла), либо выносишь свою часть в новый модуль.

5. **Конфликт разруливается rebase поверх, force-push запрещён.**
   ```bash
   git pull --rebase origin main     # свои коммиты встают поверх чужих
   # конфликты → правишь руками, git add, git rebase --continue
   ```
   `git push --force` / `--force-with-lease` в `main` — нет. Никогда. Чужой коммит, стёртый force-push, восстанавливать некому.

6. **После слияния убедись, что целы ОБА набора правок**, а не только свои: `git log --oneline -5`, затем grep своих ключевых символов и чужих — оба на месте. Потом **полный прогон тестов** (backend + frontend), а не только своего файла: чужая правка могла поменять контракт, на который опирается твой код.

7. **Падающий тест не «лечится» удалением проверки.** Ни удалением ассерта, ни ослаблением коридора, ни `skip`. Разбираешься в причине: это регрессия (чинишь код), осознанное изменение поведения (обновляешь тест и пишешь в коммите, что и почему), или тест зависит от календаря/среды (чинишь тест, фиксируя время). Если причина непонятна — пишешь в чат, а не отключаешь проверку.

---

## 17. Изменение схемы данных в KV (ОБЯЗАТЕЛЬНО)

Данные в KV переживают деплой. Новый код почти всегда сначала встречает **старые записи**, и это отдельный класс аварий: тесты сравнивают новый код с новыми данными и такую дырку не видят.

Уже случилось: гидрацию лидербордов перевели на индекс карточек игрока, добавив в карточку поля и маркер формы. В KV лежали карточки прежней схемы — без маркера. Читатель принял их за профиль, число героев вышло 0, фильтр членства выбросил почти всех, и рейтинги на живом проде отдавали **1 запись вместо 50**.

Правила для любой производной структуры в KV (карточки игроков, ZSET-борта, индексы, кеши, блобы):

1. **Версия в самой записи.** Константа `*_VERSION` в коде + поле `version`/`cardVersion` в записи. Меняешь набор полей — поднимаешь версию, без исключений.

2. **Запись чужой версии = записи НЕТ.** Читатель не пытается её «понять» и не подставляет дефолты: он игнорирует её и идёт в авторитетный источник (профиль игрока), а индекс перезаписывается свежей схемой. Молча считать чужую запись годной — это как раз путь к «1 запись вместо 50».

3. **Самозалечивание, а не миграционный скрипт.** Индекс производный: заметил отставание/непригодность — перезаписал из авторитетного источника (см. `healPlayerCards`). Ручные миграции на живой бете не нужны.

4. **Тест на СТАРУЮ схему обязателен.** Не только «новый код на новых данных» (паритетный тест этого не ловит), а именно: в индексе лежат записи прежнего формата → результат корректный, читатель ушёл в профили. Без такого теста регрессия повторится.

5. **Проверять на проде после деплоя, а не только в тестах.** Первым делом смотреть, что данные не схлопнулись: количество записей в ответе (`50/48/50/40/4`, а не 1), теги вида `[player-cards][incomplete]`, строку перезаписи индекса в логах. «HTTP 200» ничего не доказывает — сравнивай ЧИСЛА до и после.

### Что кладём в карточку игрока, а что нет

Профиль игрока — 85-300 КБ, карточка (`player-cards.js`) — под килобайт. Чтобы карточка не выросла обратно в профиль, правило одно:

> **В карточку идёт то, что нужно ЧАСТО и сводится к ЧИСЛУ (или к готовой короткой строке). Сырьё для редких отчётов остаётся в профилях.**

- **Да:** счётчики, суммы, флаги, уже посчитанные производные (`mapStages` вместо `mapProgress`, `prosperity` вместо `buildings`, `power` вместо `heroes`), топ-3 чего-либо.
- **Нет:** массивы переменной длины без жёсткого потолка, тексты (обращения, письма), история покупок построчно, телеметрия по каждому ресурсу, инвентарь.
- Списки в карточке — только с явным потолком (напр. 3 элемента) и рядом ТОЧНЫЙ счётчик, если потребителю важно полное число.
- У карточки есть **бюджет размера**, закреплённый тестом. Не влезаешь — значит потребителю нужны профили, а не расширение карточки.
- Редкий ручной админ-отчёт — не горячий путь: 400+ профилей раз в день через чанкованное чтение дешевле, чем распухшая карточка на каждом сохранении.

## 18. Чужой профиль — только через findUser/loadUser (ОБЯЗАТЕЛЬНО)

Serverless-инстанс держит в `users` только те профили, что успел загрузить сам. Поэтому чтение чужого профиля как `users[someId]` (без фолбэка в KV) — латентный баг: на холодном инстансе цели там нет, и код молча идёт по ложному пути.

За один день (2026-07-31) этот паттерн всплыл **шесть раз с разными симптомами**: реф-комиссия 5% не начислялась, кик офлайн-игрока отвечал 404, приём заявки терял саму заявку, реф-связь при email-регистрации не привязывалась, помощь соклановцу не засчитывалась, офлайн-член вставал в гарнизон с мощью 0. **Седьмой раз** (позже) — `shop-routes.js` читал чужой профиль из клиентского запроса вместо `findUser`/server memory.

Правила:

1. **Чужой профиль читаем через `findUser(id)`** (кэширует в `users` и мигрирует) или `storage.loadUser(id)` — никогда голым `users[id]`, если это не профиль автора запроса.
2. **Сохранение чужого профиля — через `saveSecondaryUser(id, reapply)`**: CAS-конфликт перечитывает свежую копию и накладывает `reapply` заново. Plain `saveDataToDisk(otherId)` со stale-копии откатывает чужой прогресс.
3. **`reapply` обязан быть идемпотентным** — он выполняется повторно при конфликте. Счётчики инкрементируй только с маркером (образец: `applyReferralCommission` с журналом по orderId).
4. **Ошибка загрузки цели не должна ронять основное действие** (комиссия — best-effort), но и не должна молча подменять результат (кик → честный 404 только если цель реально не существует и в KV).
5. **Тест на прод-сценарий обязателен**: «целевой профиль только в KV, память инстанса пустая» (образцы: `cold-target-routes.test.js`, `help-and-defense-cold.test.js`, `referral-commission.test.js`).
6. Новый код, мутирующий два профиля, без такого теста — не принимаем.

## 19. Per-instance состояние не живёт в KV-объектах (ОБЯЗАТЕЛЬНО)

Всё, что сериализуется в KV (guild blob, профили игроков, security blob), раздаётся ВСЕМ инстансам. Поэтому поле, задуманное как локальное для процесса (троттлинг, кэш, отметка «уже загружал», флаг «уже считал»), попав в такой объект, становится **глобальным** — и начинает действовать на инстансы, для которых оно не предназначалось.

Реальный случай (2026-07-31): timestamp `_membersLoadedAt` (троттлинг догрузки состава, 45с) хранился на объекте гильдии и уезжал в blob. Холодный инстанс с пустой памятью видел свежий timestamp, пропускал догрузку профилей и показывал неполный состав клана — баг «состав отображается не полностью» пережил два предыдущих фикса именно из-за этого.

Правила:

1. **Per-instance состояние — в module-level структурах** (Map/переменные модуля), никогда на объектах, уходящих в KV. Пример: `membersLoadedAtByGuild` вместо `guild._membersLoadedAt`.
2. **Перед добавлением `_`-поля на KV-объект спроси: это игровое состояние (должно пережить cold start) или служебное для ЭТОГО процесса?** Игровое (`_fortIncomeLastTick`, `_allianceV2`) — можно; служебное — нельзя.
3. **Легаси-поля вымывать при касании** (`delete guild._badField` на горячем пути) — из blob они исчезнут при ближайшем сохранении, отдельная миграция не нужна.
4. **Тест**: холодный инстанс (пустая in-memory карта) + blob со служебными полями → поведение корректное, как у тёплого инстанса.
