# Age of Blood — браузерная игра (ПК + телефон)

## Режим авторизации

Игра рассчитана на **браузер без Telegram**: каждый игрок получает стабильный `guest_*` id в `localStorage` и JWT-сессию после `/api/init`.

В **Vercel → Settings → Environment Variables** задайте:

| Переменная | Значение | Зачем |
|------------|----------|--------|
| `AUTH_ALLOW_GUEST` | `1` | Вход с сайта без Telegram |
| `SESSION_SECRET` | случайная строка **≥32 символов** (обязательно в production) | Подпись сессий; без неё сервер не стартует |
| `CRON_SECRET` | случайная строка, `openssl rand -hex 32` (обязательно в production) | Доступ к cron-роутам (`/api/cron/world-boss-day`); без неё сервер не стартует |
| `KV_REST_API_URL` | из Vercel KV | Персистентность |
| `KV_REST_API_TOKEN` | из Vercel KV | Персистентность |

`TELEGRAM_BOT_TOKEN` **не обязателен** для браузерной версии. Если задан — включится Telegram-вход.

В **production** guest-вход разрешён **только** при явном `AUTH_ALLOW_GUEST=1` (без этой переменной и без bot token сервер не стартует). Локально guest работает и без флага, если bot token не задан.

## Чеклист перед продом

- [ ] `SESSION_SECRET` ≥32 символов
- [ ] `CRON_SECRET` задан (`openssl rand -hex 32`) — иначе cron-роуты закрыты, а в production сервер не стартует
- [ ] `KV_REST_API_URL` + `KV_REST_API_TOKEN` (на Vercel обязательно)
- [ ] `AUTH_ALLOW_GUEST=1` и/или `TELEGRAM_BOT_TOKEN`
- [ ] `GET /api/health` → `ok: true`, `storage.ready: true`, `auth.mode` ≠ `none`
- [ ] (опционально) Solana treasury для SPL-выплат

Ожидаемый фрагмент health:

```json
{
  "ok": true,
  "storage": { "mode": "kv", "ready": true },
  "auth": { "mode": "guest", "guestAllowed": true, "productionReady": true }
}
```

`TELEGRAM_BOT_TOKEN` если задан — включится Telegram-вход; иначе guest по `AUTH_ALLOW_GUEST=1`.

## Real Shop (Mainnet USDC/SOL) + Preregister (Resend)

В **Vercel → Settings → Environment Variables → Production** добавьте и **Redeploy**:

### Real Shop — обязательно DRY RUN до явного подтверждения

| Переменная | Значение |
|------------|----------|
| `REAL_SHOP_ENABLED` | `1` |
| `REAL_SHOP_NETWORK` | `mainnet-beta` |
| `REAL_SHOP_RPC_URL` | `https://api.mainnet-beta.solana.com` |
| `REAL_SHOP_TREASURY_ADDRESS` | `4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9kg2A` |
| `REAL_SHOP_SOL_ENABLED` | `1` |
| `REAL_SHOP_USDC_ENABLED` | `1` |
| `REAL_SHOP_DRY_RUN` | `1` |

**Не задавайте** private key treasury — только публичный pubkey.  
Адрес **чувствителен к регистру** — сверьте с Phantom: `4Xqq` … `kg2A` (не `Kg2A`).  
**Не выключайте** `REAL_SHOP_DRY_RUN` без явного подтверждения владельца.

BLOOD token остаётся на Devnet (`SOLANA_NETWORK=devnet`) — не смешивать с Real Shop.

### Preregister (landing / Resend)

| Переменная | Значение |
|------------|----------|
| `RESEND_API_KEY` | `re_...` (Secret) |
| `PREREG_FROM_EMAIL` | `Age of Blood <noreply@mail.ageofblood.net>` |
| `PREREG_ADMIN_EMAIL` | `admin@ageofblood.net` |
| `PREREG_GAME_URL` | `https://ageofblood.net` |

Домен `mail.ageofblood.net` должен быть Verified (SPF + DKIM) в Resend.

### Проверка после redeploy

```bash
# Smoke API
API_URL=https://ageofblood.net npm run smoke:api

# Real Shop DRY RUN (catalog → order → confirm без on-chain)
API_URL=https://ageofblood.net npm run check:real-shop
```

Ожидаемо: `dryRun=true`, treasury `4Xqq...kg2A`, confirm с `dryRun: true` — **без реальных списаний**.

## Персистентное хранилище (обязательно)

На Vercel файловая система read-only, а serverless-функции не держат память между cold start.
Прогресс игроков сохраняется в **Vercel KV** (Upstash Redis).

### Шаги

1. Откройте [Vercel Dashboard](https://vercel.com/dashboard) → ваш проект.
2. **Storage** → **Create Database** → **KV** (или подключите существующий Upstash Redis).
3. **Connect to Project** — выберите этот репозиторий/проект.
4. Убедитесь, что в **Settings → Environment Variables** появились:
   - `KV_REST_API_URL`
   - `KV_REST_API_TOKEN`
5. Передеплойте проект (**Deployments → Redeploy**).

Без KV health вернёт **503** и `ok: false` — деплой считается неготовым к продакшену.

### Локальная разработка

KV не нужен. Backend автоматически пишет в `backend/game-data.json` (файл в `.gitignore`).

При желании можно подключить тот же Upstash для теста — задайте `UPSTASH_REDIS_REST_URL` и `UPSTASH_REDIS_REST_TOKEN` в `.env`.

## Сборка

```bash
npm install
npm run build
```

`vercel.json` уже настроен: фронт из `frontend/dist`, API через `api/[...path].js`.

## Этап 1 — проверка после деплоя

Подробный чеклист: [docs/STAGE-1-FOUNDATION.md](./docs/STAGE-1-FOUNDATION.md)

```bash
API_URL=https://your-app.vercel.app npm run check:deploy
```

Ожидаемый ответ health:

```json
{ "ok": true, "storage": { "mode": "kv", "ping": { "ok": true } } }
```
