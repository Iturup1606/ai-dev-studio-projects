import React from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import EquipSprite from './EquipSprite';
import { equipImageSrc } from '../utils/backpackItems';
import { formatEquipPower, itemTitleWithGrade, resolveEquipRoll } from '../utils/equipRollDisplay';
import { RARITY_CRAFT } from '../constants/appChrome';
import { COLOR_META } from '../utils/gearSets';
import { forgeGain } from '../utils/forgeStats';

/**
 * Имя характеристики предмета на языке игрока (1.9.40).
 *
 * Жалоба игрока: в английском интерфейсе статы на карточке были по-русски —
 * «Атака», «Интеллект», «Защита», «Здоровье». Причина: label приходит с
 * сервера готовой РУССКОЙ строкой (equipment-roll.js), и клиент печатал её как
 * есть. Локализуем по ключу стата, а серверная строка остаётся фолбэком для
 * ключей, которых ещё нет в словаре.
 */
function statLabel(t, prop) {
  const key = prop?.key ? `gearStat.${prop.key}` : null;
  if (key) {
    const translated = t(key);
    if (translated && translated !== key) return translated;
  }
  return prop?.label || '';
}

export default function EquipItemDetail({
  recipe,
  roll,
  // Уровень заточки приходит отдельно от ролла: он живёт в профиле игрока
  // (user.forgeLevels), а не в самом предмете.
  forgeLevel = 0,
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
  const ranges = recipe.rollRanges || null;
  // Прибавка от заточки считается по той же формуле, что и на сервере
  // (utils/forgeStats — зеркало backend/gear-forging.js).
  const forgeGains = forgeGain(recipe.rarity, forgeLevel, recipe.slot, r?.affinity || recipe.affinity);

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
          {/* Цвет предмета = комплект: красный бьёт, золотой держит, фиолетовый колдует. */}
          {recipe.color && COLOR_META[recipe.color] && (
            <span className={`equip-reveal__color equip-reveal__color--${recipe.color}`}>
              {t(COLOR_META[recipe.color].labelKey)} · {t(`gearSet.role.${COLOR_META[recipe.color].role}`)}
            </span>
          )}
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
              <span className="equip-reveal__row-label">{statLabel(t, r.sharpen)}</span>
              <span className="equip-reveal__row-val equip-reveal__row-val--green">+{Math.round(r.sharpen.value)}</span>
            </div>
          </section>
        )}

        {r?.props?.length > 0 && (
          <section className="equip-reveal__section">
            <h3 className="equip-reveal__section-title">{t('equipReveal.propsSection')}</h3>
            {r.props.map((p) => (
              <div key={`${p.key}-${p.label}`} className="equip-reveal__row">
                <span className="equip-reveal__row-label">{statLabel(t, p)}</span>
                {/* Цвет значения = насколько удачно выпало внутри диапазона:
                    жёлтый — низ, зелёный — середина, красный — верх. */}
                <span className={`equip-reveal__row-val equip-roll-q equip-roll-q--${p.quality || 'none'}`}>
                  {p.display}
                  {p.min != null && p.max != null && (
                    <small className="equip-roll-q__range">{p.min}–{p.max}{p.isPercent ? '%' : ''}</small>
                  )}
                </span>
              </div>
            ))}
            {r.specialProp && (
              <div className="equip-reveal__row equip-reveal__row--special">
                <span className="equip-reveal__row-label">{statLabel(t, r.specialProp)}</span>
                <span className="equip-reveal__row-val equip-reveal__row-val--red">{r.specialProp.display}</span>
              </div>
            )}
          </section>
        )}

        {/* 2.0.20 (заказ владельца): прибавка от ЗАТОЧКИ отдельным блоком и
            ниже свойств самого предмета. Раньше её не было видно нигде, кроме
            панели ковки, и игрок не мог понять, сколько из показанного дала
            вещь, а сколько — вложенные в неё ядра. */}
        {forgeGains.length > 0 && (
          <section className="equip-reveal__section equip-reveal__section--forge">
            <h3 className="equip-reveal__section-title">
              {t('equipReveal.forgeSection', { n: forgeLevel })}
            </h3>
            {forgeGains.map((g) => (
              <div key={`forge-${g.stat}`} className="equip-reveal__row">
                <span className="equip-reveal__row-label">{t(`gearSet.stat.${g.stat}`)}</span>
                <span className="equip-reveal__row-val equip-reveal__row-val--green">+{g.value}</span>
              </div>
            ))}
            <p className="equip-reveal__hint">{t('equipReveal.forgeHint')}</p>
          </section>
        )}

        {/* Что может выпасть: показываем до крафта (и как справку после него).
            Диапазоны приходят с сервера — та же формула, что и у самого ролла. */}
        {ranges?.list?.length > 0 && (
          <section className="equip-reveal__section">
            <h3 className="equip-reveal__section-title">{t('equipReveal.rangesSection')}</h3>
            <p className="equip-reveal__hint">
              {t('equipReveal.rangesHint', { n: ranges.count })}
              {/* 2.0.18: свойства в значениях — приписка про «проценты от
                  характеристик героя» осталась бы прямой неправдой. */}
              {ranges.percent ? ` · ${t('equipReveal.rangesPercent')}` : ` · ${t('equipReveal.rangesFlat')}`}
            </p>
            {/* 2.0.19: редкие исходы называем вслух. Пятое свойство перестало
                быть гарантией легендарки, а показатель теперь может выпасть
                дважды — без подписи и то и другое читалось бы как сбой. */}
            {(ranges.fifthChance > 0 || ranges.dupChance > 0) && (
              <p className="equip-reveal__hint equip-reveal__hint--luck">
                {ranges.fifthChance > 0 && t('equipReveal.fifthChance', { pct: Math.round(ranges.fifthChance * 100) })}
                {ranges.fifthChance > 0 && ranges.dupChance > 0 && ' · '}
                {ranges.dupChance > 0 && t('equipReveal.dupChance')}
              </p>
            )}
            {ranges.list.map((p) => (
              <div key={`rng-${p.key}`} className="equip-reveal__row">
                <span className="equip-reveal__row-label">
                  {t(`gearSet.stat.${p.key}`)}
                  {/* «Всегда» — только у гарантированного свойства. Верхний
                      диапазон получают два первых выпавших, и обещать их
                      поимённо нельзя: какие именно — решает ролл. */}
                  {p.guaranteed && <b className="equip-reveal__primary"> · {t('equipReveal.guaranteed')}</b>}
                  {!p.guaranteed && p.primary && <b className="equip-reveal__primary"> · {t('equipReveal.topRange')}</b>}
                </span>
                <span className="equip-reveal__row-val equip-reveal__range-val">
                  <i className="equip-roll-q--low">{p.min}{ranges.percent ? '%' : ''}</i>
                  <em>–</em>
                  <i className="equip-roll-q--high">{p.max}{ranges.percent ? '%' : ''}</i>
                </span>
              </div>
            ))}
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

export function EquipCraftReveal({ item, forgeLevel = 0, onClose, onEquip, onUnequip, isEquipped = false, onSell, sellGold, equipBusy, sellBusy }) {
  if (!item) return null;
  return (
    <EquipItemDetail
      recipe={item}
      roll={item.roll}
      forgeLevel={forgeLevel}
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
