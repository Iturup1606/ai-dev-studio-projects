import React from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import EquipSprite from './EquipSprite';
import { equipImageSrc } from '../utils/backpackItems';
import { formatEquipPower, itemTitleWithGrade, resolveEquipRoll } from '../utils/equipRollDisplay';
import { RARITY_CRAFT } from '../constants/appChrome';

export default function EquipItemDetail({
  recipe,
  roll,
  onClose,
  onEquip,
  onUnequip,
  isEquipped = false,
  onSell,
  sellGold,
  equipBusy = false,
  sellBusy = false,
  showActions = true,
}) {
  const { t } = useI18n();
  if (!recipe) return null;
  const r = resolveEquipRoll(roll, recipe);
  const rarity = RARITY_CRAFT[recipe.rarity] || RARITY_CRAFT.common;
  const imgSrc = equipImageSrc(recipe);

  const panel = (
    <div className="equip-reveal" onClick={onClose}>
      <div
        className={`equip-reveal__panel equip-reveal__panel--${recipe.rarity || 'common'}`}
        style={{ '--eq-rarity-color': rarity.color, '--eq-rarity-glow': rarity.glow }}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="equip-reveal__close" onClick={onClose} aria-label={t('equipReveal.close')}>✕</button>

        <header className="equip-reveal__head">
          <h2 className="equip-reveal__title">{itemTitleWithGrade(recipe.name, r, recipe)}</h2>
          {r?.power > 0 && (
            <span className="equip-reveal__power">{formatEquipPower(r.power, t('equipReveal.powerSuffix'))}</span>
          )}
        </header>

        <div className="equip-reveal__art">
          <EquipSprite src={imgSrc} className="equip-reveal__img" />
          {r?.sharpen?.level > 0 && (
            <span className="equip-reveal__sharpen-badge">+{r.sharpen.level}</span>
          )}
        </div>

        {r?.sharpen && (
          <section className="equip-reveal__section">
            <h3 className="equip-reveal__section-title">{t('equipReveal.sharpenSection')}</h3>
            <div className="equip-reveal__row">
              <span className="equip-reveal__row-label">{t('equipReveal.sharpen')}</span>
              <span className="equip-reveal__row-val">+{r.sharpen.level}</span>
            </div>
            <div className="equip-reveal__row">
              <span className="equip-reveal__row-label">{r.sharpen.label}</span>
              <span className="equip-reveal__row-val equip-reveal__row-val--green">+{Math.round(r.sharpen.value)}</span>
            </div>
          </section>
        )}

        {r?.props?.length > 0 && (
          <section className="equip-reveal__section">
            <h3 className="equip-reveal__section-title">{t('equipReveal.propsSection')}</h3>
            {r.props.map((p) => (
              <div key={`${p.key}-${p.label}`} className="equip-reveal__row">
                <span className="equip-reveal__row-label">{p.label}</span>
                <span className="equip-reveal__row-val equip-reveal__row-val--green">{p.display}</span>
              </div>
            ))}
            {r.specialProp && (
              <div className="equip-reveal__row equip-reveal__row--special">
                <span className="equip-reveal__row-label">{r.specialProp.label}</span>
                <span className="equip-reveal__row-val equip-reveal__row-val--red">{r.specialProp.display}</span>
              </div>
            )}
          </section>
        )}

        {showActions && (
          <div className="equip-reveal__actions">
            {/* 1.7.0: без onEquip кнопку надевания не рисуем — комплект лорда
                упразднён, экипировка надевается в карточке героя. */}
            {(onEquip || isEquipped) && (
              <button
                type="button"
                className={`equip-reveal__btn ${isEquipped ? 'equip-reveal__btn--unequip' : 'equip-reveal__btn--equip'}`}
                disabled={equipBusy}
                onClick={() => (isEquipped ? onUnequip?.(recipe) : onEquip?.(recipe))}
              >
                {isEquipped ? t('equipReveal.unequip') : t('equipReveal.equip')}
              </button>
            )}
            <button
              type="button"
              className="equip-reveal__btn equip-reveal__btn--sell"
              disabled={sellBusy}
              onClick={() => onSell?.(recipe)}
            >
              {t('equipReveal.sell')}{sellGold ? ` · ${sellGold} 🪙` : ''}
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(panel, document.body);
}

export function EquipCraftReveal({ item, onClose, onEquip, onUnequip, isEquipped = false, onSell, sellGold, equipBusy, sellBusy }) {
  if (!item) return null;
  return (
    <EquipItemDetail
      recipe={item}
      roll={item.roll}
      onClose={onClose}
      onEquip={onEquip}
      onUnequip={onUnequip}
      isEquipped={isEquipped}
      onSell={onSell}
      sellGold={sellGold}
      equipBusy={equipBusy}
      sellBusy={sellBusy}
      showActions
    />
  );
}
