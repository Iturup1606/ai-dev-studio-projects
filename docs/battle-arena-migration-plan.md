# Миграция героев и боёвки из battle-arena в Age of Blood (план, 04.09.2026)

Источник: `~/Desktop/battle-arena` (standalone web-игра владельца, vanilla JS).
Перенос: герои, боевые механики, навыки, статусы, VFX, спрайты, рамки UI.
**Деплой не выполняется до отдельного решения владельца.**

## 1. Что есть в battle-arena (инвентаризация)

**Ростер: 49 героев** (21 основной + 28 bench), у всех — кит из 4 способностей
(2 активные + ульт + пассивка) и анимированные листы.

Формат героя (`heroes.js`):
```
id, name, side(left/right), role(melee/caster), hp/atk/spd,
passive { id, name, desc },
abilities[3]: { id, name, cd, anim('attack'|'super'), target
  ('one'|'lowest'|'two'|'all'|'allyLow'|'allyTwo'|'allyAll'|'self'),
  mult, vfx('melee'|'proj'|'shards'|'wave'|'meteors'|'buff'|'storm'|'heal'),
  onHit[{st, n, chance?, self?}], heal, shield, cleanse, dispel }
sheets: { idle|attack|super: { src, cols, rows, frames, fps, hit } }
```

**Статусы (16):** burn, curse, slow, frozen, stun, bleed, wither, shield,
buff, regen, vamp, rage, taunt, fortify, expose, immune. Каждый с иконкой,
цветом, тултипом, длительностью в раундах.

**Движок (engine.js, 3668 строк):** ходы по скорости, approach/attack/return
анимации, крит/уклонение, щиты, хил, таунт, счётчики, смерть, супер-баннер
(SKILL_NAME), HIT_COLOR, SLASH_THEME/WAVE_THEME, meteor-вызовы.

**Ассеты (178 МБ + 4 ГБ raw):**
- `assets/norm/` — 145 webp-листов (idle/attack/super, сетки 5×5 кадров или
  1 кадр), 42 МБ;
- `assets/cut/` — 21 портрет;
- `assets/card/` — 62 карточки;
- `assets/skills/` — 140 иконок навыков;
- `assets/ui/` — рамки `frame_{blue,gold,gray,red}{,_wide}.png`, кнопки,
  стрелки, маски (4.9 МБ).

## 2. Пересечение ростеров (важно для замены 1:1)

Точных совпадений по имени всего **5**:
`helena→velvet_hellblade`, `frostmourne→frostmourne_empress`,
`malachar→grave_king_malachar`, `infernal→infernal_war_god`,
`chronarch→chronarch_of_the_void`.

- 44 героя battle-arena БЕЗ пары в AoB (новые персонажи);
- 51 герой AoB БЕЗ пары в battle-arena (текущий ростер).

**Вывод: чистой замены 1:1 по идентичности не существует.** Варианты
(решение владельца — см. п.6): (а) ручная таблица соответствия по
тематике/роли для 51 старого → 44 новых + 5 совпавших; (б) полная замена
ростера на 49 battle-arena с обнулением непокрытых (НЕ приемлемо —
прогресс); (в) гибрид: 5 совпавших меняются 1:1, остальные AoB-герои
остаются, battle-arena добавляется новым ярусом.

## 3. Боевой зазор (что донести в наш движок)

Наш `combat-engine.js` уже умеет: burn, slow, mark, curse, freeze, stun,
taunt, shield, thorns, silence, blind, regen, haste, rage, cleanse, evasion.

Отсутствует у нас (есть в battle-arena):
| Статус | Эффект в battle-arena | Предложение реализации |
|---|---|---|
| bleed | −3% HP/раунд | вариант burn с другим цветом/иконкой |
| wither | −60% исцеления | модификатор входящего хила |
| vamp | хил от нанесённого урона | статус-флаг в applyHit |
| fortify | −X% входящего урона (amt) | модификатор в митигацию |
| expose | +X% входящего урона (amt) | анти-fortify |
| immune | нельзя stun/frozen | флаг перед наложением контроля |

Плюс механики: dispel (снятие баффов), allyTwo-таргет, lowest-таргет
(по минимальному HP), супер-баннер с именем ульта, HIT_COLOR.

## 4. Спрайты и визуал

Наш бой сейчас — СТАТИЧНЫЕ стойки (battle-stance webp). У battle-arena —
анимированные листы 5×5 с fps и hit-кадром. Нужна поддержка
sprite-sheet-анимации в `BattleScene.jsx`:
- состояния unit: idle (цикл), attack (one-shot до hit-кадра → урон →
  return), super (one-shot + баннер SKILL_NAME), dead;
- формат листа: webp-сетка cols×rows, кадр = W/cols × H/rows, fps из данных;
- подложка/слоты/стороны остаются нашими; рамки карточек battle-arena
  (`assets/ui/frame_*`) — для карточек героев (редкость по цвету:
  gray/blue/red/gold ↔ common/rare/epic/legendary).

Service Worker: файлы новые (каталог `battle-arena/`), конфликтов кэша нет;
ASSET_VER бампим при выкате.

## 5. План по фазам (работа локально, деплой отдельным решением)

**Фаза 0 (сейчас):** инвентаризация ✓; конвертер
`scripts/import-battle-arena.mjs` — battle-arena ROSTER → черновые записи
heroes-config + копирование ассетов в staging
(`outputs/battle-arena-import/`), без касания живого конфига;
отчёт-таблица «AoB id ↔ battle-arena id» для заполнения владельцем.

**Фаза 1 (данные):** финальная таблица соответствия (владелец) →
heroes-config: новые герои с kits (маппинг abilities → наша система
навыков: target/mult/statuses), статусы-новички в combat-engine
(6 шт., таблица выше). Тесты: бой каждого нового героя симулируется,
инвариант-замена зелёная.

**Фаза 2 (бой-визуал):** sprite-sheet анимация в BattleScene
(idle/attack/super/dead + hit-кадр + баннер), рамки карточек.

**Фаза 3 (замена 1:1):** по runbook'у
`docs/hero-replacement-progress-plan.md`: снимок → dry-run → включение.
Контрольная сверка сумм прогресса (уровни 11061 / звёзды 5805 /
навыки 324 — снимок от 04.09 в `backups/hero-swap-2026-09-04/`).

## 6. Вопросы владельцу (блокируют фазы 1–3)

1. **Таблица соответствия.** Кем из battle-arena заменяем 51 текущего
   героя без пары? (жду список/принцип: по роли? по тематике? часть
   оставить как есть?)
2. **Сколько героев импортируем:** 21 основной или все 49 (bench тоже —
   у всех есть листы)?
3. **Редкости** новых героев: назначить по аналогии (предложение —
   в конвертере) или владелец раздаст?
4. **Пул призыва:** новые герои в пул сразу или после замены (флаг
   `summonable` из плана)?
5. **Рамки/карточки battle-arena** — заменить дизайн карточек героев
   целиком или только боевую часть?
