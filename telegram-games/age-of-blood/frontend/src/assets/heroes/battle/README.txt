Боевые портреты героев — 3D CGI, полный рост, прозрачный PNG (RGBA).

Имя файла = templateId из HEROES_CATALOG (например bronislav.png).
Код подхватывает автоматически через import.meta.glob в App.jsx.

Перегенерация:
1. Положить исходники в scripts/incoming-heroes/
2. python3 scripts/hero-portrait-pipeline.py --batch scripts/incoming-heroes/
