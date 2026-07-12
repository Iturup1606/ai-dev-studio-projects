# Age of Blood — Current Status

_Last updated: 2026-07-13 (checkpoint)_

## ✅ Что уже выполнено

### 1. Обновление из архива (`2222.zip`)
- Перенесены обновления игры (season pass, shop treasury, ассеты монстров,
  visual-catalog, backend/frontend изменения) — 321 файл.
- Не переносились: `.git`, `.vercel`, `.env*`, `node_modules`, `dist`, `backups`,
  `.solana-devnet`, ключи, `game-data.json`, `shop-orders-data.json`,
  `MERGE-FROM-1212.txt`, локальный `.gitignore`, файлы с битыми именами.

### 2. Установка и проверки
- `npm install` (root / frontend / backend) — OK.
- Backend tests: **197/197 pass**.
- Production build: **OK**.
- Asset audits (hero / battle-stance / equipment / misc / scene / visual-catalog): OK.
- smoke:api + persistence (check:deploy): OK.

### 3. Исправленные ошибки
- `scripts/smoke-api.mjs`: убран лишний guard `status !== 404`, который валил
  feature-flagged 404 (роут `wheel`); теперь source of truth — манифест `expectStatus`.
- 4 hero battle-stance файла (`blackwood_crossbowman`, `blood_candle_sister`,
  `alley_bloodknife`, `red_anvil_veteran`) архив прислал как PNG под `.webp` —
  восстановлены настоящие WebP из git HEAD.

### 4. Rebase поверх 8 production-хотфиксов
- `origin/main` ушёл вперёд на 8 хотфиксов (PvE preview locks/KV timeouts,
  monster portrait sprites). Выполнен rebase, 5 конфликтов разрешены **вручную по смыслу**:
  - `routes/battle.js` — сохранён хотфикс `saveDataToDisk(userId)`.
  - `BattleScene.jsx` / `pve-monsters.js` — cache-bust версии `8` / `7`.
  - `BattleTab.jsx` — сохранён хотфикс PvE-превью (dedup-ref, resilient start).
  - `pve-monsters.js` — `PVE_MONSTER_STANCES` (хотфикс) + `UNDEAD_MONSTER_IDS` (фича архива).
  - `server.js` — require-надмножество (hotfix + archive символы).
- PvE-хотфиксы и фичи архива сохранены. Force-push НЕ использовался.

### 5. Упрочнение Real Shop treasury (Mainnet)
- Удалён хардкод `DEFAULT_TREASURY_HINT`. Единственный источник правды —
  серверная env `REAL_SHOP_TREASURY_ADDRESS`. Без неё магазин `not ready`, реальные
  платежи отклоняются (fallback-кошелька нет).
- Добавлены явные аудит-поля заказа: `expectedAmount` (сервер считает из каталога,
  не с фронта), `receivedAmount` (из фактической Mainnet-tx), `treasuryAddress`,
  `transactionSignature` (+ `currency` / `network` / `status` / `confirmedAt`).
- `verifyMainnetPayment` возвращает `receivedRaw` (SOL + USDC) → пишется в заказ.
- Проверки: `check:real-shop` (dry-run) OK, catalog endpoint OK (без секретов),
  build/test/check:deploy OK, devnet-fallback в магазине отсутствует.

## ✅ Финансовая безопасность магазина — закрыто (по явному подтверждению)

### 1. Treasury-адрес на проде исправлен
- Было: Vercel Production `REAL_SHOP_TREASURY_ADDRESS` = `...Rfza9Kg2A` (заглавная K, опечатка).
- Стало: `4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9kg2A` (строчная k) — совпадает с
  инструкцией пользователя, репозиторием и тестами. Проверено на live: `treasuryAddressShort=4Xqq...kg2A`.

### 2. REAL_SHOP_DRY_RUN включён
- Задан `REAL_SHOP_DRY_RUN=1` в Vercel Production и активирован редеплоем.
- Live `/api/real-shop/catalog` → `dryRun:true` → **реальные SOL/USDC платежи ОТКЛЮЧЕНЫ**.

## ⚠️ Что осталось сделать

### 🟠 3. Миграция BLOOD-токена Devnet → Mainnet (отдельная задача, НЕ начата)
- BLOOD/Claim/кошелёк всё ещё жёстко на Devnet (`backend/solana-config.js`
  форсит `network='devnet'`, `isMainnet=false`, публичный devnet RPC fallback).
- Файлы к изменению: `solana-config.js`, `solana-routes.js`,
  `frontend/src/utils/solanaWallet.js` (explorer `?cluster=devnet`), `.env.example`.
- Env для Mainnet BLOOD: `SOLANA_NETWORK=mainnet-beta`, приватный `SOLANA_RPC_URL`
  (без публичного fallback), Mainnet `SOLANA_TOKEN_MINT` (создать вручную),
  `SOLANA_TREASURY_SECRET_KEY` (только backend).
- Real Shop (USDC/SOL) — уже Mainnet, к этой задаче не относится.

## 🧪 Результаты тестов (на момент checkpoint)
- Backend: `197 pass / 0 fail`.
- Build: `✓ built` (vite, ~3.2s).
- check:real-shop (dry-run, локально): полностью OK, реальных списаний нет.
- /api/real-shop/catalog: paymentsReady=true, network=mainnet-beta, USDC+SOL, без секретов.

## 🔖 Commit / деплой
- Ветка: `main`.
- Ключевые коммиты:
  - `cb3e35b` — Update Age of Blood from latest build (архив + rebase поверх хотфиксов).
  - `a35a9fe` — Harden Real Shop treasury to a single env source of truth.
  - + checkpoint-коммит с этим файлом.
- Push: обычный fast-forward, **без force**.
- Vercel: авто-деплой `oda5j3kyp` был `Ready`. `ageofblood.net` → HTTP 200,
  `/api/health` ok (KV ready, productionReady).

## 🌐 Состояние Mainnet
- **Real Shop (USDC/SOL): Mainnet-beta**, работает. Treasury `…kg2A` (верный),
  `dryRun:true` → реальные платежи отключены (безопасное состояние для тестов).
- **BLOOD token: всё ещё Devnet** (миграция не начата, задача #3).

## 🔐 Состояние переменных в Vercel (age-of-blood, Production)
| Переменная | Ожидание | Статус |
|-----------|----------|--------|
| `REAL_SHOP_TREASURY_ADDRESS` | `...9kg2A` (строчная k) | ✅ исправлено на `...9kg2A` |
| `REAL_SHOP_DRY_RUN` | `1` (пока тесты) | ✅ задан, dry-run ON (live) |
| `REAL_SHOP_NETWORK` | `mainnet-beta` | не задан (код по умолчанию mainnet-beta) |
| `REAL_SHOP_ENABLED` | `1` | ✅ задан |
| `REAL_SHOP_RPC_URL` | приватный Mainnet RPC | ✅ задан |
| `REAL_SHOP_USDC_MINT` | официальный USDC | не задан (код-дефолт корректен) |
| `SOLANA_NETWORK` | `mainnet-beta` (после BLOOD-миграции) | сейчас `devnet` |

## ▶️ С чего продолжить в следующий раз
1. Начать миграцию BLOOD Devnet → Mainnet (задача #3) по плану в этом файле.
2. Перед реальным запуском продаж: выключить `REAL_SHOP_DRY_RUN` (убрать/`=0`) — только
   после финального подтверждения адреса и живого теста на малую сумму.
3. Значения секретных Env не менять без явного подтверждения.
4. `age-of-blood-landing` не трогать.
