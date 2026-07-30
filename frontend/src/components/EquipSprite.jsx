import React from 'react';

/**
 * Снаряжение.
 *
 * 1.9.0: арт предметов заменён на комплектный (красный/золотой/фиолетовый) —
 * у каждой картинки СВОЙ фон-свечение, он часть внешнего вида. Раньше здесь
 * работал processSpriteRemoveBlack: он вырезал тёмные пиксели, а заодно съедал
 * тёмные части самого предмета (латы, чёрная броня) — вещи выглядели блёклыми,
 * будто залиты чёрным. Поэтому картинку показываем как есть.
 */
export default function EquipSprite({ src, alt = '', className = '', variant = 'default', onError }) {
  if (!src) return null;

  return (
    <img
      className={`equip-sprite equip-sprite--${variant} ${className}`.trim()}
      src={src}
      alt={alt}
      draggable={false}
      onError={onError}
    />
  );
}
