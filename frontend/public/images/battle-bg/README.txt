Фоны арены/боя.
Базовый арт: blood-arena.webp
Биомы с отдельным webp: forest, desert, winter, ruins, pvp-castle, pvp-desert.
Hub/map cards берут bg из constants/worlds.js (не blood-arena fallback).
pickBattleBg выбирает webp по theme slug; CSS-тема + battleArenaLayouts дают crop под 3v3.
Watermark zone на пластинах приглушён (mid-right soft darken).
