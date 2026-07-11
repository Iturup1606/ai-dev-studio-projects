import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useBodyScrollLock } from './GameButton';
import { buildShopRewardSections } from '../utils/shopRewardText';
import './RealShopRewardPopover.css';

export default function RealShopRewardPopover({ product, onClose }) {
  const { lines, chestSections } = buildShopRewardSections(product?.reward);
  const hasChestTable = chestSections.length > 0;

  useBodyScrollLock(true);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="shop-reward-pop" onClick={onClose} role="presentation">
      <div
        className="shop-reward-pop__card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shop-reward-pop-title"
      >
        <h4 id="shop-reward-pop-title" className="shop-reward-pop__title">{product?.name}</h4>
        <p className="shop-reward-pop__lead">Вы получите:</p>
        {!hasChestTable && (
          <ul className="shop-reward-pop__list">
            {(lines.length ? lines : ['Награды не указаны']).map((line, i) => (
              <li key={`${line}-${i}`}>{line || '\u00A0'}</li>
            ))}
          </ul>
        )}
        {hasChestTable && (
          <div className="shop-reward-pop__chests">
            {lines.length > 0 && (
              <ul className="shop-reward-pop__list">
                {lines.map((line, i) => (
                  <li key={`${line}-${i}`}>{line}</li>
                ))}
              </ul>
            )}
            {chestSections.map((section) => (
              <div key={section.id} className="shop-reward-pop__chest-block">
                <p className="shop-reward-pop__chest-title">{section.title}</p>
                <table className="shop-reward-pop__loot-table">
                  <tbody>
                    <tr><th scope="row">Выпадение</th><td>{section.drops}</td></tr>
                    <tr><th scope="row">Шансы</th><td>{section.odds}</td></tr>
                    <tr><th scope="row">Обычные</th><td>{section.pools.common}</td></tr>
                    <tr><th scope="row">Редкие</th><td>{section.pools.rare}</td></tr>
                    <tr><th scope="row">Эпические</th><td>{section.pools.epic}</td></tr>
                  </tbody>
                </table>
                {section.hint && <p className="shop-reward-pop__chest-hint">{section.hint}</p>}
              </div>
            ))}
          </div>
        )}
        {product?.desc && <p className="shop-reward-pop__desc">{product.desc}</p>}
        <button type="button" className="shop-reward-pop__close" onClick={onClose}>Понятно</button>
      </div>
    </div>,
    document.body,
  );
}
