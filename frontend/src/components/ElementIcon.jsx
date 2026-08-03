import React from 'react';
import { uiAsset } from '../utils/imageAssets';

/**
 * Значок стихии героя (1.9.44).
 *
 * Стихий ровно три, и на бой они влияют одним способом: отряд из трёх героев
 * ОДНОЙ стихии получает прибавку к урону и здоровью (кольца
 * камень-ножницы-бумага нет — владелец его убрал). Значит игрок обязан видеть
 * стихию прямо на карточке, иначе повторится история со строем: механика
 * работает, а узнать о ней неоткуда.
 *
 * ВАЖНО: это МЕХАНИЧЕСКАЯ стихия (backendElement), а не лор. Лорные подписи
 * («Кровь», «Смерть», «Дракон») остаются на карточке как были.
 */

export const ELEMENT_KEYS = ['fire', 'ice', 'lightning'];

/** Свечение под цвет стихии — чтобы значок не терялся на тёмном портрете. */
export const ELEMENT_COLORS = {
  fire: '#ff7a3c',
  ice: '#5ec8ff',
  lightning: '#ffd24a',
};

const SRC = {
  fire: '/images/ui/elements/fire.webp',
  ice: '/images/ui/elements/ice.webp',
  lightning: '/images/ui/elements/lightning.webp',
};

/**
 * @param element — 'fire' | 'ice' | 'lightning' (backendElement героя)
 * @param size — сторона значка в px
 * @param title — если задан, значок читается скринридером; иначе декоративный
 */
export default function ElementIcon({ element, size = 18, title, className = '' }) {
  const key = String(element || '').toLowerCase();
  if (!ELEMENT_KEYS.includes(key)) return null;
  return (
    <img
      className={`element-icon element-icon--${key} ${className}`.trim()}
      src={uiAsset(SRC[key])}
      width={size}
      height={size}
      // Размер идёт переменной: у .cdx-card-img есть правило «img на всю
      // карточку», и одних атрибутов width/height не хватает — оно перебивает.
      style={{ '--element-icon-size': `${size}px` }}
      alt={title || ''}
      aria-hidden={title ? undefined : true}
      loading="lazy"
      decoding="async"
      draggable={false}
    />
  );
}

/** Значок в кружке — для угла карточки героя. */
export function ElementBadge({ element, size = 20, title, className = '' }) {
  const key = String(element || '').toLowerCase();
  if (!ELEMENT_KEYS.includes(key)) return null;
  return (
    <span className={`element-badge element-badge--${key} ${className}`.trim()} title={title || undefined}>
      <ElementIcon element={key} size={size} title={title} />
    </span>
  );
}
