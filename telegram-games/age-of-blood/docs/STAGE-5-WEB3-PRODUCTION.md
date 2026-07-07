# Этап 5 — Web3 Production

Цель: безопасные SPL-выплаты на **devnet и mainnet**, мониторинг treasury, награды за сезон арены.

## Backend

### Конфигурация (`solana-config.js`)

| Переменная | Назначение |
|------------|------------|
| `SOLANA_NETWORK` | `devnet` или `mainnet-beta` |
| `SOLANA_RPC_URL` | RPC (Helius, QuickNode и т.д. на prod) |
| `SOLANA_TOKEN_MINT` | Адрес SPL mint |
| `SOLANA_TREASURY_SECRET_KEY` | Ключ treasury (base58 или JSON array) |
| `SOLANA_MAX_CLAIM_AMOUNT` | Лимит одной выплаты (по умолчанию 100) |
| `SOLANA_DAILY_CLAIM_CAP` | Дневной лимит на игрока |
| `SOLANA_MAINNET_ENABLED=1` | **Обязательно** для выплат на mainnet |

### API

| Endpoint | Назначение |
|----------|------------|
| `GET /api/solana/config` | Публичный конфиг + `productionReady` |
| `GET /api/solana/health` | Баланс treasury (token + SOL), без секретов |
| `GET /api/health` | Включает блок `solana` |
| `POST /api/token/claim` | SPL transfer после проверок |

### SPL-награды за сезон арены

При достижении очков сезона (в профиле → Web3):

| Награда | Очки сезона | BLOOD |
|---------|-------------|-------|
| Серебро | 120+ | 15 |
| Золото | 280+ | 35 |
| Платина | 520+ | 60 |
| Легенда | 900+ | 100 |

Одна claim на тир за сезон (`perSeason: true`).

### Безопасность

- Подпись кошелька ed25519 на backend
- Дневной cap, max per claim, idempotency через anti-cheat
- Mainnet заблокирован без `SOLANA_MAINNET_ENABLED=1`
- Treasury key только в env сервера

## Frontend

- **Web3TokenPanel** — группы наград (сезон / PvP / …), mainnet banner
- **WalletConnectChip** — Phantom / Backpack / Solflare
- **PvpSeasonPanel** — ссылка на SPL-награды в профиле

## Деплой mainnet (чеклист)

1. Создать mint и treasury на mainnet (отдельно от devnet)
2. Пополнить treasury: SPL + SOL для комиссий
3. Vercel env:
   ```
   SOLANA_NETWORK=mainnet-beta
   SOLANA_RPC_URL=https://...
   SOLANA_TOKEN_MINT=...
   SOLANA_TREASURY_SECRET_KEY=...
   SOLANA_MAINNET_ENABLED=1
   ```
4. `npm run verify:solana https://your-app.vercel.app`
5. `npm run smoke:api`

## Скрипты

```bash
# Devnet токен
node scripts/solana-create-devnet-token.js
# если faucet 429 — пополните payer вручную, затем:
node scripts/solana-create-devnet-token.js --skip-airdrop
npm run solana:payer-balance

# Проверка Solana после деплоя
npm run verify:solana https://your-domain.vercel.app
```

## Файлы

| Файл | Назначение |
|------|------------|
| `backend/solana-config.js` | Env + production readiness |
| `backend/solana-service.js` | Treasury status, transfers |
| `backend/token-economy.js` | Каталог наград + сезон |
| `backend/solana-routes.js` | Wallet + claim API |
| `scripts/verify-solana.mjs` | Ops-проверка |

## Этапы завершены

1. Foundation · 2. Progress UX · 3. Combat polish · 4. PvP seasons · **5. Web3 production**
