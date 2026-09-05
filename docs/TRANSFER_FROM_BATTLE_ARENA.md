# Перенос героев и боевого движка: battle-arena → age-of-blood

**Источник:** `~/Desktop/battle-arena` (standalone, vanilla JS, canvas-бой)
**Цель:** `~/Desktop/age-of-blood` (React+Vite frontend + Node backend)
**Дата пакета:** 2026-09-04. Обновляет `age-of-blood/docs/battle-arena-migration-plan.md` под текущее состояние.
**Деплой не выполняется до отдельного решения владельца.**

Переносим ВСЁ, что связано с героями и боем: ростер, навыки, статусы, боевой движок,
анимированные спрайты, VFX/эффекты, рамки редкостей, фоны боя.

---

## 0. TL;DR что именно тащим

| Слой | Файл(ы) источника | Строк/шт |
|---|---|---|
| Данные героев | `heroes.js` (ROSTER, HERO_CLASS, VFX-реестр) | 907 |
| Боевой движок + рендер + UI ростера | `engine.js` | 3674 |
| CSS карточек/рамок/боя + бут | `index.html` | 1002 |
| Статик-сервер (референс) | `backend/server.js` | 180 |
| Спрайты героев | `assets/norm/` | 145 webp, 42 МБ |
| Карточный арт | `assets/card/` | 67 png, 125 МБ |
| Портреты (cut) | `assets/cut/` | 21 |
| Иконки навыков | `assets/skills/` | 192 webp, 1.8 МБ |
| VFX-листы эффектов | `assets/vfx/` | 25, 3.2 МБ |
| Рамки/маски редкостей + UI | `assets/ui/` | 26, 6.2 МБ |
| Фоны боя | `assets/bg/` | 2 (desert, forest) |

**Ростер: 54 героя.** Редкости: **mythic 5, legendary 22, epic 16, rare 9, common 2.**
**49 героев** имеют анимированные листы idle/attack/super. **5 мификов
(dragonlord, tempestgod, chaos, phoenix, gaia) спрайтов НЕ имеют** — их надо
прогнать через AutoSprite-пайплайн (см. `scratchpad/reference_autosprite_pipeline` /
`normalize_epic.py`) до или после переноса; в бою пока рисуется статичная карта.
Проверка целостности: **0 битых ссылок** — все прописанные `sheets.src` существуют.

---

## 1. Схема данных героя (`heroes.js`)

```js
{
  id, name,
  side: 'left'|'right',              // сторона по умолчанию
  role: 'melee'|'caster',            // тип анимации/подхода
  rarity: 'mythic'|'legendary'|'epic'|'rare'|'common',  // нет поля => legendary
  bench: true,                       // «скамейка» (доп. ростер) — опционально
  hp, atk, spd,                      // базовые статы
  portrait, card,                    // пути к арту
  passive: { id, icon, name, desc }, // пассивка (id может иметь реализацию, см. §3)
  abilities: [ activeA, activeB, ult ],
  sheets: {                          // анимированные листы (5×5=25 кадров)
    idle:   { src, cols:5, rows:5, frames:25, fps:12 },
    attack: { src, cols:5, rows:5, frames:25, fps:30, hit:13 },  // hit=кадр урона
    super:  { src, cols:5, rows:5, frames:25, fps:28, hit:14 },
  },
}
```

**Схема способности:**
```js
{
  id, name, icon,
  cd,                                 // кулдаун в раундах
  anim: 'attack'|'super',             // какой лист проигрывать
  ult: true,                          // ульт (гейтится: не раньше 2-го раунда)
  target: 'one'|'two'|'all'|'lowest'  // враги: один/двое/все/самый слабый по HP
        | 'self'|'allyAll'|'allyLow'|'allyTwo', // союзники
  mult,                               // множитель урона (0 => чисто саппорт)
  vfx: 'melee'|'proj'|'shards'|'wave'|'meteors'|'buff'|'heal'|'storm'|'firewhirl',
  onHit: [ { st, n, amt?, chance?, self? } ],  // накладываемые статусы
  heal, shield,                       // доля max HP (лечение / щит)
  cleanse: true,                      // снять дебаффы с союзников
  dispel: true,                       // снять баффы с врагов
  revive: 0.45,                       // воскресить павшего союзника (доля HP)
  execute: 0.25,                      // добивание цели ниже X% HP (×2.4)
}
```
Тултип способности (`abilityDesc` в engine.js) автоматически собирает строку из
всех этих полей — переносить эту функцию, чтобы «2 функции на скилл» отображались.

---

## 2. Статусы (16 базовых + poison)

`burn, bleed, curse, wither, slow, frozen, stun, rage, buff, regen, shield,
fortify, expose, taunt, vamp, immune` (+ `poison` в onHit).

Эффекты (из `STATUS_DESC`):
- **burn/bleed/poison** — DoT (−% HP/раунд), разные цвет/иконка.
- **wither** — получает −60% исцеления. **vamp** — хил от нанесённого урона.
- **regen** — +3% HP/раунд («самовосстановление»). **rage/buff** — +40%/+35% урона.
- **fortify** (amt) — −X% входящего урона. **expose** (amt) — +X% входящего урона.
- **slow** — −30% урона. **frozen/stun** — пропуск хода. **taunt** — тянет атаки на себя.
- **immune** — нельзя stun/frozen (авто-выдаётся после снятия контроля — анти перма-лок).
- **shield** — поглощает часть урона.

У AoB `combat-engine.js` уже есть: burn, slow, mark, curse, freeze, stun, taunt,
shield, thorns, silence, blind, regen, haste, rage, cleanse, evasion.
**Донести:** bleed, wither, vamp, fortify(amt), expose(amt), immune, poison,
а также механики: `dispel`, `revive`, `execute`, таргеты `lowest`/`allyTwo`,
супер-баннер с именем ульта, `HIT_COLOR`.

---

## 3. Боевой движок (`engine.js`) — что портировать

**Карты/реестры (engine.js):**
- `HIT_COLOR[id]` — цвет вспышки урона героя.
- `SKILL_NAME[id]` — ИМЯ УЛЬТА для супер-баннера (UPPERCASE).
- `SUPER_THEME[id]` — стихия ульта (17 тем: fire/ice/void/holy/nature/blood/
  lightning/sand/moon/star/poison/shadow/water/quake/bone/wind/time).
- `SUPER_PAL[theme]` — палитры супер-эффекта (ядро/цвет/тень/кольцо/глиф).
- `HERO_FX[id]` — персональный супер-лист эффекта `{ b:'fx_*', t:'#tint' }`
  (приоритет над темой; напр. grimhorn→fx_nuke, dragonlord→fx_flame tint).
- `HERO_CLASS[id]` — 1–2 роли (tank/dps/aoe/control/support/healer/assassin) для тегов.
- Реализованные ПАССИВКИ (эффект по `passive.id`): `aegisward`/`dawnward` (−дмг команде),
  `warbanner`/`warcry` (+дмг команде), `naturebond`/`starblessing`/`valor` (хил команде/слабому),
  `berserk` (+дмг <50% HP), `thorns`, `chill`, `ironshell`. Прочие id — только текст.

**Системы боя:** ходы по скорости; approach→attack→return для melee; проджектайлы;
крит/уклонение; щиты; лечение; **taunt** (перенаправление одиночных атак на провокатора);
кулдауны; смерть; **revive** (`reviveUnit`); гейт ультов (`round<2`).

**Супер-VFX:** `superNovae`/`spawnSuperNova`/`drawSuperNovae` (кольца+частицы-глифы);
`THEME_SHEET`/`getThemeSheet`/`buildTintCanvas` (берёт настоящий craftpix-лист и при
надобности перекрашивает в цвет стихии, blend 'color'); `getSuperSheet(id,theme)`.
**Ауры саппорта:** `auras`/`spawnAura`/`drawAuras` — heal→fx_heal, shield→fx_buffaura(в цвет
барьера), atk-buff→fx_strength, fortify→fx_mana, revive→fx_revive, expose(враг)→fx_debuffaura.
`SHIELD_COLOR`/`getTintedShield`/`getTintedAura` — перекраска пузыря/ауры по теме.

**Спрайт-анимация:** `drawSheetFrame` умеет `sheet.img`(canvas) ИЛИ `sheet.src`;
состояния юнита: idle (луп), attack (one-shot до кадра `hit` → урон → возврат), super
(до `hit` → эффект). Именно этого нет в текущем статичном бою AoB — **ключевой перенос.**

**Рендер экранного размера:** `HERO_SCALE[id]` — множитель отдельного героя (без порчи спрайта).

---

## 4. VFX-листы (`assets/vfx/`, 25 шт) + реестр `VFX` в heroes.js

Файлы: `fx_fire, fx_flame, fx_burst, fx_nuke, fx_spark, fx_water, fx_wind, fx_dust,
fx_quake, fx_poison, fx_nature, fx_slash, fx_slashx, fx_heal, fx_mana, fx_strength,
fx_buffaura, fx_debuffaura, fx_revive, fireball, heal, heal_tree, ice, shield, shield_bubble`.
Все — сетки-webp (кадр 256), пакуются из craftpix-паков (`scratchpad/fx/build_fx.py`).
Реестр путей/сеток — объект `VFX` в heroes.js (перенести целиком).

---

## 5. Редкости и рамки (UI)

`FRAME_MAP = { mythic:'frame_mythic', legendary:'frame_red', epic:'frame_gold',
rare:'frame_blue', common:'frame_gray' }`. Ранг сортировки `RARITY_RANK` — **mythic=-1**
(выше легендарки). Лейбл `Mythic`. У каждой рамки есть маска силуэта:
`mask_{red,gold,blue,mythic}.png` (+`_wide`). Карточка = `.pic`(маска редкости) +
`.frame`(поверх, object-fit:fill). `.card--mythic` — фиолетовый glow.
Файлы: `assets/ui/frame_*.png`, `assets/ui/mask_*.png` (+ `frame_mythic`/`mask_mythic` — мои новые).

**Важно (посадка рамки):** рамка должна идти край-в-край (bbox 0→1), маска арта —
почти полный прямоугольник (~100%), иначе по углам «торчит фон». Толщина border
мифика подогнана под легендарку (~5.2% ширины).

---

## 6. Ассеты — что и куда копировать

| Источник (battle-arena) | Назначение (age-of-blood) | Примечание |
|---|---|---|
| `assets/norm/*.webp` | `frontend/public/images/heroes/sheets/` (или dist-эквивалент) | анимлисты; ключ по `<id>_<anim>` |
| `assets/card/*.png` | `frontend/public/images/heroes/cards/` | карточный арт (крупный — прунить/сжать) |
| `assets/cut/*.webp` | `frontend/public/images/heroes/portraits/` | портреты |
| `assets/skills/*.webp` | `frontend/public/images/skills/` | иконки навыков (192) |
| `assets/vfx/*.webp` | `frontend/public/images/battle-fx/sheets/` | эффект-листы (25) |
| `assets/ui/frame_*.png`, `mask_*.png` | `frontend/public/images/ui/frames/` | рамки+маски (вкл. mythic) |
| `assets/bg/*.webp` | `frontend/public/images/battle-bg/` | фоны боя (пока только desert, forest — мало) |

AoB уже имеет `frontend/dist/images/{heroes,skills,battle-fx,backgrounds,battle-arena}` —
согласовать точные пути с существующим `battleVfxMap.js` и загрузчиком.

---

## 7. Пересечение ростеров и стратегия слияния (РЕШЕНИЕ ВЛАДЕЛЬЦА)

Точных совпадений по имени — **5**: helena→Velvet Hellblade, frostmourne→Frostmourne Empress,
malachar→Grave King Malachar, infernal→Infernal War God, chronarch→Chronarch of the Void.
44 героя battle-arena — новые для AoB; ~51 герой AoB — без пары. **Чистой замены 1:1 нет.**

Варианты (см. миграционный план AoB, §6):
- **(рекоменд.) Гибрид/новый ярус:** 5 совпавших мапятся 1:1; остальные battle-arena-герои
  добавляются как новый контент; прогресс старых AoB-героев не теряется. Mythic — верхний тир.
- (b) Полная замена ростера на 54 battle-arena — НЕприемлемо (потеря прогресса).
- (a) Ручная тематическая таблица соответствия 51→49 — трудоёмко, но «чистый» ростер.

Нужно решение до кодинга миграции (влияет на маппинг сохранений/экономику AoB).

---

## 8. Открытые задачи (перед/во время переноса)

1. **Спрайты 5 мификам** (dragonlord/tempestgod/chaos/phoenix/gaia) — AutoSprite → `normalize_epic.py`.
2. **Фоны боя** — сейчас только 2 (desert/forest); AoB нужно больше (у него есть `battle-bg`/`backgrounds`).
3. Согласовать **пути ассетов** с существующим лоадером AoB (`battleVfxMap.js`, dist/images).
4. Решить **стратегию слияния ростеров** (§7) — влияет на сейвы/баланс/экономику.
5. Перенести **`abilityDesc`/статус-тултипы** (иначе «2 функции на скилл» не покажутся в UI AoB).
6. Баланс: статы battle-arena (hp ~13–24k, atk ~360–900) отличаются от шкалы AoB — прогнать через `hero-balance.js`/`combat-scale.js`.

---

## 9. ГОТОВЫЙ ПРОМТ ДЛЯ ПЕРЕНОСА

> Скопировать агенту, работающему в `~/Desktop/age-of-blood`:

```
Контекст: переносим геройский и боевой слой из ~/Desktop/battle-arena (vanilla-JS,
canvas-бой) в этот проект age-of-blood (React+Vite frontend + Node backend). Полный
манифест источника: ~/Desktop/battle-arena/TRANSFER_TO_AOB.md. Уже есть частичный план
docs/battle-arena-migration-plan.md и заготовки (BattleScene.jsx, HeroCard.jsx,
battleVfxMap.js, backend/combat-engine.js). ДЕПЛОЙ НЕ ДЕЛАТЬ.

Задача (по шагам, с моими подтверждениями между этапами):

1) РАЗБОР ИСТОЧНИКА. Прочитай ~/Desktop/battle-arena/heroes.js (ROSTER=54 героя,
   HERO_CLASS, VFX) и engine.js (карты HIT_COLOR/SKILL_NAME/SUPER_THEME/SUPER_PAL/
   HERO_FX/FRAME_MAP; системы: спрайт-анимация idle/attack/super с fps+hit-кадром,
   супер-новы, ауры саппорта, taunt, revive, статусы, abilityDesc). Сверь со схемой
   в TRANSFER_TO_AOB.md §1–§5.

2) ДАННЫЕ ГЕРОЕВ. Преобразуй 54 героя (mythic 5 / legendary 22 / epic 16 / rare 9 /
   common 2) в формат age-of-blood (shared/heroes-config.json / frontend/src/data),
   сохранив: пассивку, 3 способности с полями (target, mult, vfx, onHit[{st,n,amt,
   chance,self}], heal, shield, cleanse, dispel, revive, execute, cd, ult), rarity
   (добавь тир 'mythic' выше legendary), ссылки на спрайты/иконки/арт. НЕ ломай
   существующие сейвы/прогресс героев AoB — предложи стратегию слияния ростеров
   (§7: рекомендую гибрид — 5 совпадений 1:1 + battle-arena новым контентом, mythic
   верхним ярусом) и жди подтверждения.

3) БОЕВОЙ ДВИЖОК. В backend/combat-engine.js + battle-effects.js добавь недостающие
   статусы/механики (bleed, wither, vamp, fortify(amt), expose(amt), immune, poison,
   dispel, revive, execute, таргеты lowest/allyTwo, гейт ультов round<2, супер-имя
   ульта). Сохрани server-authoritative расчёт AoB; battle-arena engine.js — только
   как эталон правил, не копируй его канвас-рендер на сервер.

4) ВИЗУАЛ БОЯ. В frontend BattleScene.jsx реализуй спрайт-лист-анимацию юнитов
   (idle-луп; attack/super — one-shot до кадра hit → урон/эффект → возврат), VFX-листы
   из assets/vfx (реестр VFX + battleVfxMap), супер-новы и ауры саппорта, супер-баннер
   с именем ульта (SKILL_NAME), HIT_COLOR-вспышки. Порти abilityDesc/статус-тултипы,
   чтобы в карточке показывались все функции скилла.

5) АССЕТЫ. Скопируй по таблице TRANSFER_TO_AOB.md §6 (norm→heroes/sheets, card→cards,
   cut→portraits, skills→skills, vfx→battle-fx/sheets, ui frame_*/mask_* incl mythic→
   ui/frames, bg→battle-bg). Согласуй пути с существующим лоадером AoB. Крупный
   card-арт (125МБ) — прогони через прунинг/сжатие (scripts/prune-*).

6) РЕДКОСТИ/РАМКИ. Заведи тир 'mythic' в UI (frame_mythic + mask_mythic, ранг выше
   legendary, фиолетовый glow); рамка край-в-край, маска арта ~полный прямоугольник
   (иначе по углам торчит фон), толщина border мифика ≈ как у легендарки.

7) БАЛАНС/ПРОВЕРКА. Прогони статы battle-arena через hero-balance.js/combat-scale.js
   под шкалу AoB. Запусти assets:audit и bbox-аудит. Ничего не деплой.

Между шагами показывай diff/скриншот и жди «ок». Отсутствующие спрайты 5 мификов
(dragonlord/tempestgod/chaos/phoenix/gaia) — отметь как TODO (AutoSprite), в бою
временно статичная карточка.
```

---

## 10. Быстрые команды

```bash
# запустить источник и посмотреть эталонный бой:
cd ~/Desktop/battle-arena && npm start   # localhost:3000

# размеры ассетов источника:
du -sh ~/Desktop/battle-arena/assets/{norm,card,skills,vfx,ui,bg}

# список героев без спрайтов:
cd ~/Desktop/battle-arena && node --input-type=module -e \
 'import {ROSTER} from "./heroes.js";console.log(ROSTER.filter(h=>!Object.keys(h.sheets||{}).length).map(h=>h.id))'
```
