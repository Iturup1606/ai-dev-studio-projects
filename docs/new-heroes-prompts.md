# Промты на двух новых легендарок (2.0.10)

У героя в игре ТРИ разных арта, и путать их нельзя — они живут в разных местах
и отличаются ракурсом и фоном:

| Что | Куда кладётся | Ракурс | Фон |
|---|---|---|---|
| Карточка в каталоге | `images/heroes/<heroId>.webp` | портрет по грудь, анфас | чёрный |
| Герой на своей странице | `images/heroes/card-inserts/<heroId>_v1.webp` | в полный рост, боком вправо | чёрный |
| Бой | `images/heroes/battle-stance/<heroId>.webp` | в полный рост, строго боком вправо, стойка | **белый** |

Готовые арты прогнать через `frontend/scripts/hero-portrait-pipeline.py`
(rembg + обрезка по альфе), затем сохранить в WebP.


---

## Морозная Вдова (лёд, лучник) — `hoarfrost_widowshot`

### 1. Карточка в каталоге

```
Hoarfrost widow archer, frost longbow and icicle arrows, pale widow's veil over dark furs, 2D dark fantasy mobile RPG hero portrait, premium hand-painted card art style, intricate costume details, dramatic fantasy lighting. High readability on phone, clean silhouette, character-centric composition. Dark armor/leather base with blood-red and gold accents. Pure black background for clean cutout. NO 3D render, NO CGI, NO photorealism, NO anime, NO cartoon, NO chibi, NO pixel art, NO text, NO watermark
```

### 2. Герой на странице (вкладка «Герои»)

```
Hoarfrost widow archer, frost longbow and icicle arrows, pale widow's veil over dark furs, 2D dark fantasy mobile RPG battle art, premium hand-painted illustration with dynamic action pose, strict right-facing side profile, full body visible from head to feet, weapon silhouette clear. Detailed cloth and armor, elegant but gritty fantasy finish, high contrast and rim light for mobile readability. Keep class identity and weapon dominance. Pure black background for clean cutout. NO 3D render, NO CGI, NO photorealism, NO anime, NO cartoon, NO pixel art, NO frontal pose, NO text, NO watermark
```

### 3. Боевая стойка

```
Side-view FULL BODY battle sprite for mobile fantasy RPG (Summoners War style).
Hoarfrost widow archer, frost longbow and icicle arrows, pale widow's veil over dark furs
STRICT: character stands perfectly UPRIGHT, vertical posture, feet flat (or horse hooves flat), NO lean, NO tilt, NO lunge.
Side profile facing RIGHT. Weapon held ready. Combat-ready guard stance.
Head to toe visible (include full horse if mounted — rider ON horse, not separate).
Stylized 2D game art, dark Slavic medieval fantasy.
Isolated on solid flat pure WHITE background. No ground shadow. No text. No frame.
```

---

## Грозовой Клык (молния, ассасин) — `levinfang_stalker`

### 1. Карточка в каталоге

```
Levinfang storm assassin, twin lightning fangs, sparking dark leathers and hooded cloak, 2D dark fantasy mobile RPG hero portrait, premium hand-painted card art style, intricate costume details, dramatic fantasy lighting. High readability on phone, clean silhouette, character-centric composition. Dark armor/leather base with blood-red and gold accents. Pure black background for clean cutout. NO 3D render, NO CGI, NO photorealism, NO anime, NO cartoon, NO chibi, NO pixel art, NO text, NO watermark
```

### 2. Герой на странице (вкладка «Герои»)

```
Levinfang storm assassin, twin lightning fangs, sparking dark leathers and hooded cloak, 2D dark fantasy mobile RPG battle art, premium hand-painted illustration with dynamic action pose, strict right-facing side profile, full body visible from head to feet, weapon silhouette clear. Detailed cloth and armor, elegant but gritty fantasy finish, high contrast and rim light for mobile readability. Keep class identity and weapon dominance. Pure black background for clean cutout. NO 3D render, NO CGI, NO photorealism, NO anime, NO cartoon, NO pixel art, NO frontal pose, NO text, NO watermark
```

### 3. Боевая стойка

```
Side-view FULL BODY battle sprite for mobile fantasy RPG (Summoners War style).
Levinfang storm assassin, twin lightning fangs, sparking dark leathers and hooded cloak
STRICT: character stands perfectly UPRIGHT, vertical posture, feet flat (or horse hooves flat), NO lean, NO tilt, NO lunge.
Side profile facing RIGHT. Weapon held ready. Combat-ready guard stance.
Head to toe visible (include full horse if mounted — rider ON horse, not separate).
Stylized 2D game art, dark Slavic medieval fantasy.
Isolated on solid flat pure WHITE background. No ground shadow. No text. No frame.
```
