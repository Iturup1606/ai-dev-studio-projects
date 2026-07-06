Сюда кладёшь PNG боевых портретов героев (полный рост, 3D CGI, прозрачный фон RGBA).

Имя файла = templateId героя из HEROES_CATALOG, например:
- bronislav.png
- rytsar_zari.png

Код автоматически подхватывает их в бою через import.meta.glob.
Если файла нет — используется обычный портрет из assets/heroes/.
