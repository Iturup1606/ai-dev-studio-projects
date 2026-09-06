# Вертикальные карты боя — аудит и промты (v2)

## Что показал аудит

Замеры текущего боя на экране 375×812 против горизонтального 16:9:

| | 16:9 (выглядит правильно) | вертикаль |
|---|---|---|
| высота героя от высоты кадра | **73 %** | 22 % → после правки **26 %** |
| видимая часть карты | 1158×535 из 1280×720 | 728×1576 — центральные **57 %** ширины |
| «пустой» плоской земли на карте | **24 %** | 44 % (лес), 63 % (пустыня) |
| деталь у краёв / в центре ниже горизонта | 12.5 / 6.4 | 11.5 / 6.0 |

Вывод: в 16:9 герои занимают три четверти кадра, фон работает подложкой. В
вертикали, чтобы 6 героев встали в два столбца, кадр приходится отдалять — герои
физически не могут быть больше ~30 % высоты (два героя рядом упираются в ширину
экрана). Поэтому «красиво» здесь делает не размер героев, а **композиция карты**.

Главная проблема нынешних карт: обрамление (деревья, знамёна) только у самых
краёв и вверху, а мы показываем центральные 57 % ширины — в кадр попадает почти
одна плоская земля. У 16:9-карты деревья и знамёна стоят вплотную к бойцам,
поэтому кадр «собран».

## Что должно быть на новой карте

Рисуем сразу под экран телефона — **1080×2340** (то, что реально видно, без
обрезки). Ключевое:

- **Обрамление по обеим сторонам на всю высоту**: деревья/скалы/колонны,
  вплотную к краям, шириной примерно по 15 % кадра с каждой стороны. Не только
  вверху — именно сверху донизу.
- **Боевой коридор** — открытая земля в середине, ~60 % ширины. Он должен
  сужаться кверху (перспектива), а не идти прямой полосой.
- **Передний план** в нижних углах: трава, камни, ветки — тёмным силуэтом, чуть
  размыто. Это «рамка» снизу.
- **Фактура земли**: тропа, пятна, мелкие камни, трава — чтобы центр не был
  однотонной заливкой. Но без крупных объектов.
- **Три плана глубины**: дальний лес у горизонта, средние деревья, ближний
  передний план. Горизонт — на 22–28 % сверху.
- Свет и палитра — как у текущей `forest.webp` (тёплое дневное солнце, сочная
  зелень, песочная земля).

### Места, которые обязаны остаться чистыми (там стоят герои)

По вертикали ряды на **36 %, 59 %, 83 %** высоты; по горизонтали столбцы на
**21–27 %** и **73–79 %** ширины. В этих зонах — только земля и тень, никаких
камней, кустов и брёвен.

## Промт: лес (ближний план)

Камера стоит близко к полю боя: дальний пейзаж сжат в верхнюю пятую часть,
фактура земли крупная, стволы деревьев подходят вплотную к краям и обрезаются
кадром. Именно это делает кадр «собранным», как в 16:9.

```
Vertical mobile game battle arena background, 2D painted fantasy art, close ground-level view of a forest clearing, camera low and near the battlefield, open patch of sunlit earth filling most of the frame with large-scale ground detail — worn dirt path, cracked soil, tufts of grass, stones and fallen leaves rendered big and crisp, massive tree trunks and mossy roots pressed against the left and right edges and cropped by the frame, hanging war banners on the trunks, dark foreground grass and rocks along the bottom edge, distant misty forest compressed into the top fifth of the image, warm afternoon sunlight and soft god rays, painterly semi-realistic mobile RPG style, center kept clear of obstacles, portrait 1080x2340
```

## Промт: пустыня (ближний план)

```
Vertical mobile game battle arena background, 2D painted fantasy art, close ground-level view of a desert arena, camera low and near the battlefield, open patch of sand and cracked stone slabs filling most of the frame with large-scale detail — sand drifts, pebbles, broken tiles rendered big and crisp, massive weathered sandstone pillars and ruined walls pressed against the left and right edges and cropped by the frame, hanging cloth banners on the pillars, dark foreground rocks and dry brush along the bottom edge, distant dunes and hazy ruins compressed into the top fifth of the image, warm hazy sun, painterly semi-realistic mobile RPG style, center kept clear of obstacles, portrait 1080x2340
```

## Негативный промт

```
characters, people, creatures, text, watermark, logo, UI, health bars, objects in the center, empty flat ground, plain background, dark vignette frame, blurred ground, tilt-shift
```

## Куда класть

```
frontend/public/arena/assets/bg/forest_portrait.webp
frontend/public/arena/assets/bg/desert_portrait.webp
```

png тоже подойдёт — сконвертирую (текущие: лес 177 КБ, пустыня 105 КБ).

## Что подкрутить в коде после новых карт

Всё в `SCENES.port` (`frontend/public/arena/engine.js`):
- `w`/`h` — мировой размер под новую пропорцию (сейчас 1280×2274 под карту 941×1672);
- `safe` — видимое окно (сейчас 276…1004 по X, 800…1950 по Y);
- `left`/`right` — три ряда с перспективой, `sprite` — размер героев, `depth` — разница ближний/дальний.
