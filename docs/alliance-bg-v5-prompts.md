# Альянс — промты на недостающие картинки (стиль «только шапка», 1.9.35)

Владелец прислал четыре новых фона (развитие, технологии, участники, настройки).
У них общая идея: **нарисована только шапка, низ оставлен чёрным холстом**, а
рамки, подписи и иконки под ним добавляет код. Это оказалось сильно надёжнее
старого подхода «весь экран нарисован рамками»: текст физически не может встать
мимо рамки, потому что рамка рисуется по тексту.

Ниже — промты, чтобы догенерировать остальное **в том же стиле**.

## Общие правила для ВСЕХ промтов

* Размер строго **941 × 1672** (вертикаль 9:16), формат WebP.
* **Никакого текста, цифр, букв и логотипов** на картинке. Все подписи ставит
  код — иначе их не перевести на три языка и не подвинуть.
* Ниже шапки — **чистый чёрный холст** (почти #070505, лёгкая каменная фактура
  допустима, рамок нет).
* Стиль: тёмное готическое фэнтези, кованая бронза и потемневшее серебро,
  багровые прожилки лавы в камне, приглушённый блеск. Как в Diablo IV / Raid.
* Рамки только пустые: сверху планка ресурсов, ниже панель с щитом-гербом,
  ниже ряд из пяти вкладок. Активная вкладка подсвечена красным свечением.

Общий хвост промта (добавлять к каждому):

```
dark gothic fantasy mobile game UI background, 941x1672 vertical, aged bronze and
blackened silver frames, cracked black stone with faint crimson lava veins,
empty ornate frames only, NO text, NO letters, NO numbers, NO logos,
lower two thirds is plain black empty canvas with subtle stone texture,
high detail, game asset, flat front view
```

## 1. Обзор — `overview.webp`

```
Top resource bar as one long ornate frame with five empty slots.
Below it a wide header panel with a large empty heraldic shield in the centre,
carved thorn ornaments left and right.
Below the header a row of five equal empty tab plates, the FIRST plate glowing crimson.
Everything below the tabs is empty black canvas.
```

## 2. Битвы — `battles.webp`

То же самое, но подсвечена **третья** вкладка.

```
...same header, the THIRD tab plate glowing crimson, everything below empty black canvas.
```

## 3. Найти альянс — `find.webp`

```
Tall gothic gate arch framing the screen, crimson lava glow at the bottom.
Top: a small empty plate for a back button in the left corner.
Under the arch: one wide empty title frame, below it a row of THREE empty tab plates,
the FIRST glowing crimson. Below them one wide empty search field frame and one small
square frame to its right. Everything lower is empty black canvas.
```

## 4. Мои заявки — `applications.webp`

То же, что «Найти», но подсвечена **вторая** вкладка.

## 5. Создать альянс — `create.webp`

```
Same gothic gate arch. One wide empty title frame, a row of THREE empty tab plates
with the THIRD glowing crimson. Below: a large empty heraldic shield on a stone pedestal,
centred. Everything below the shield is empty black canvas.
```

Важно: гнёзда под выбор герба и кружки цветов **рисовать не надо** — их ставит
код сеткой 4×2, потому что гербов восемь, а не пять.

## 6. Две недостающие иконки

Формат: **256 × 256**, WebP, прозрачный фон, та же бронза с багровым свечением,
без текста.

* `activity.webp` — «активность альянса»: горящая жаровня или песочные часы с
  искрами, вид спереди, вписана в круг.
* `applications.webp` — «заявки»: свиток с сургучной печатью и пером.

Сейчас код вместо них подставляет `alliance-tasks` и `join-application` —
работает, но по смыслу это не то же самое.

---

**Не деплоить и не пушить без отдельного согласия владельца.**
