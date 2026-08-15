# Новость 2.0.9 — строители, сроки стройки и метка дублей

Отправляется письмом типа **`news`** через админ-панель («Экономика» → рассылка:
превью → отправка). Тип `news` намеренно **без наград** — сервер такое письмо
отклонит (`mail-system.js`). Новость появится карточкой в «Вестнике», раздел
«Обновления».

Ограничения формата: заголовок до 80 символов, тело до 2000, срок жизни
по умолчанию 14 дней.

Русский и английский — два отдельных письма: рассылка не переводит текст, язык
письма один для всех получателей. Если аудитория смешанная, отправляйте оба.

---

## RU — заголовок

```
Строители, короткие сроки стройки и метка дублей
```

## RU — текст

```
В замке открылась комната «Строители» — вкладка рядом с Витриной.

Раньше про строителей нигде не писали: игрок видел две очереди и не знал, что
их можно расширить. Теперь видно всех троих — кто свободен, кто чем занят и
сколько осталось. Первый работает с начала игры, второй приходит на 5 уровне
замка, третьего можно нанять за 3000 алмазов до конца сезона.

У строителей появились имена: Пепельный подмастерье, Мастер Красной Наковальни
и Наёмник Аметиста.

СРОКИ СТРОЙКИ СТАЛИ КОРОЧЕ
Верхние уровни строились дольше, чем длится сезон, — это исправлено. Здание
20 уровня: 5 дней 11 часов → 3 дня 5 часов. Замок 20 уровня: 27 дней →
16 дней, а весь путь замка с 1 до 20 теперь укладывается в 20 дней вместо 35.

УСКОРЕНИЕ ПОДЕШЕВЕЛО
Достроить верхний уровень замка стоило 15 583 алмаза — больше, чем самая
дорогая покупка в игре. Теперь самое дорогое ускорение — 2961 алмаз, а
короткие остались прежними.

ГЕРОИ: ВИДНО, КОМУ ХВАТАЕТ КАРТ
На карточке героя загорается звезда с числом дубликатов, если карт уже хватает
на новую звезду. Раньше это можно было узнать, только открыв каждого героя.

Что ещё поправили: разрушение карты честно показывает, сколько даст пыли (за
героев высокого тира её больше, чем обещала кнопка), в списке героев подписана
редкость, а в Лавке видно дневной предел кровавых рубинов — он общий для всех
источников, но считается по вашему аккаунту.
```

## EN — заголовок

```
Builders, faster construction and duplicate marks
```

## EN — текст

```
A new room opened in the castle — Builders, a tab next to the Showcase.

Builders were never explained anywhere: you saw two queues and had no idea they
could be expanded. Now all three are visible — who is free, who is busy and for
how long. The first works from the start, the second arrives at castle level 5,
and the third can be hired for 3000 diamonds until the end of the season.

They have names now: Ash Apprentice, Master of the Red Anvil, Amethyst Hireling.

CONSTRUCTION IS FASTER
Top levels took longer than a whole season — fixed. A level 20 building: 5d 11h
→ 3d 5h. A level 20 castle: 27 days → 16 days, and the full castle path from 1
to 20 now fits into 20 days instead of 35.

SPEED-UPS ARE CHEAPER
Finishing a top castle upgrade cost 15,583 diamonds — more than the most
expensive purchase in the game. The priciest speed-up is now 2,961 diamonds,
while short ones stayed the same.

HEROES: SEE WHO HAS ENOUGH CARDS
A star badge with the card count now lights up on a hero whenever duplicates are
enough for the next star. Before, you had to open every hero to find out.

Also fixed: destroying a card honestly shows how much dust it gives (high-tier
heroes give more than the button promised), hero rarity is spelled out in the
list, and the Trading post shows the daily blood ruby cap — it is shared across
all sources but counted per your own account.
```

---

## Чего в новости НЕТ и почему

* **Про баг с третьим строителем** («купил, но не даёт строить») — писать не
  стоит: он прожил меньше суток и его застали единицы. Упоминание в рассылке
  привлекло бы к нему больше внимания, чем сам баг успел причинить.
* **Про портреты строителей** — сейчас там временные эмблемы, настоящие арты
  ещё не сгенерированы (промты — `docs/builders-avatar-prompts.md`). Обещать
  картинки, которых пока нет, нельзя.
* **Про турнир** — разбор ещё считается, механика не согласована.
