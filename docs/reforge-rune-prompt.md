# Руна перековки — промт на иконку материала (1.9.71)

Материал `reforge_rune` — валюта перековки снаряжения. Иконка живёт в трёх
местах: карточка материала в рюкзаке, счётчик в разделе перековки и лот в лавке
мирового босса. Показывается размерами от **20 px** (счётчик) до **64 px**
(карточка), исходник — **256 × 256**.

## Правила (как у остальных ассетов проекта)

* Размер строго **256 × 256**, формат **WebP**, фон **прозрачный** —
  иконка ложится на подложки карточек, своей рамки у неё быть не должно.
* **Никакого текста, букв, цифр, логотипов.** Все подписи ставит код, иначе их
  не перевести на три языка.
* Объект по центру, поля примерно 12 % с каждой стороны, ничего не обрезано.
* Читаемость важнее детализации: на 20 px должен опознаваться **силуэт**
  (шестигранная скрижаль) и **светящийся знак** на нём. Мелкая фактура на этом
  размере всё равно схлопнется.
* Свет — **холодный синий** (#5AB4FF … #A8D8FF). Это не прихоть: закалочное
  ядро (`temper_core`, валюта ковки) — раскалённо-оранжевое, и две валюты
  снаряжения обязаны различаться по цвету с одного взгляда.
* Стиль общий с проектом: тёмное готическое фэнтези, потемневшая сталь и
  камень, сколы и потёртости, приглушённый блеск. Как в Diablo IV / Raid.

## Промт

```
game item icon, single object centered on transparent background, 256x256,
a hexagonal slab of blackened stone bound with dark tarnished steel,
a deep carved rune glowing with cold blue inner light (#5AB4FF),
molten blue light leaking from hairline cracks across the stone,
faint blue embers rising from the surface,
chipped worn edges, subtle rim light along the top facet,
dark gothic fantasy, painterly game asset, high detail, flat front view,
NO text, NO letters, NO numbers, NO logos, NO background, NO frame, NO shadow plate
```

Отрицательный промт (если генератор его принимает):

```
text, letters, numbers, watermark, logo, frame, border, background, drop shadow,
hands, character, multiple objects, warm orange glow, fire, lava
```

## Что должно получиться

Скрижаль, а не медальон и не свиток: перековка «стирает память металла», и
предмет-носитель этого действия — камень с высеченным знаком. Знак горит
изнутри, как трещина в остывающем металле, а не лежит краской сверху.

Вариант, сделанный векторно в Figma, лежит в файле
«Age of Blood — Перековка (вкладка и руна)» и уже подключён как
`frontend/public/images/materials/reforge_rune.webp`. Он держит композицию и
палитру; если из промта выйдет живопись — она встаёт на то же место
без правок кода (тот же путь, тот же размер), нужно лишь поднять `ASSET_VER`
в `frontend/src/utils/imageAssets.js`, иначе Service Worker отдаст старый кэш.
