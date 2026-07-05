# Деплой на Vercel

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

Без этих переменных сервер запустится, но в логах будет ошибка:
`Vercel: не заданы KV_REST_API_URL и KV_REST_API_TOKEN` — прогресс не сохранится.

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
