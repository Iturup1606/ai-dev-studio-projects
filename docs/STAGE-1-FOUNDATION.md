# Этап 1 — Техническая основа (Foundation)

Цель: игрок зашёл → сделал действие → обновил страницу → **прогресс не пропал**.

## Чеклист перед деплоем

- [ ] `npm run build` проходит без ошибок
- [ ] Vercel KV подключён (`KV_REST_API_URL`, `KV_REST_API_TOKEN`)
- [ ] `GET /api/health` → `"ok": true`, `"storage": { "mode": "kv", "ping": { "ok": true } }`
- [ ] `npm run smoke:api` — все маршруты ✅
- [ ] `npm run test:persistence` — прогресс сохраняется

## Хранилище

| Среда | Режим | Где данные |
|-------|--------|------------|
| **Vercel (prod)** | `kv` | Upstash Redis / Vercel KV |
| **Локально** | `file` | `backend/game-data.json` (в `.gitignore`) |
| Vercel без KV | `memory-only` | ❌ **данные теряются** — health вернёт `503` |

На Vercel **game-data.json не используется** (read-only FS).

### Подключение KV

1. [Vercel Dashboard](https://vercel.com/dashboard) → проект → **Storage** → **KV**
2. **Connect to Project**
3. Redeploy
4. Проверить: `curl https://YOUR_APP.vercel.app/api/health`

## Что сохраняется в снимке `age-of-blood:game-data`

- Профиль (`firstName`, `castleLevel`, …)
- **Уровень и XP лорда** (`lordLevel`, `lordXp`)
- Ресурсы (золото, кристаллы, дерево, камень, …)
- Энергия арены (`arenaEnergy`)
- Герои, рюкзак, снаряжение
- Прогресс кампании (`pveTier`, `towerFloor`)
- PvP (wins/losses, PvP-логи в `security`)
- Ежедневные награды (`dailyClaimedToday`, `loginStreak`)
- Solana claim history (`user.solana`)
- Anti-cheat журналы (`gameSecurity`, `user.security`)

## Команды проверки

```bash
# Локально (backend на :3001)
npm run dev:backend   # в отдельном терминале
npm run smoke:api
npm run test:persistence

# После деплоя на Vercel
API_URL=https://your-app.vercel.app npm run check:deploy
```

## API диагностика

| Endpoint | Назначение |
|----------|------------|
| `GET /api/health` | Статус API + storage + ping KV |
| `GET /api/health/routes` | Список критичных маршрутов для smoke-теста |
| `GET /health` | Alias (rewrite в vercel.json) |

## Следующие этапы (не в этом PR)

- Этап 2: UX прогресса и onboarding
- Этап 3: Бой и награды (polish)
- Этап 4: PvP и сезоны
- Этап 5: Web3 production

См. также [DEPLOY.md](./DEPLOY.md) — общая инструкция по Vercel.
