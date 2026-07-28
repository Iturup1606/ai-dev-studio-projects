import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import LazyImg from './LazyImg';
import SkillIcon from './SkillIcon';
import EquipSprite from './EquipSprite';
import { HERO_LOCAL, heroPortraitUrl, heroCardThumbSrc, heroMissingAssetWarning } from '../data/heroesCatalog';
import { formatHeroHp, heroMaxHpDisplay } from '../utils/heroDisplay';
import { EXPERTISE_STAT_ORDER, expertiseStatMeta } from '../utils/expertiseConfig';
import { RES_ICON_PATHS, fmt } from '../app/gameUiShared';
import { useI18n } from '../i18n';
import './HeroCard.css';

function StarRow({ stars, maxStars }) {
  const progress = Math.max(0, (stars || 1) - 1);
  const goldFilled = Math.min(progress, 5);
  const blueFilled = Math.min(Math.max(0, progress - 5), 5);
  const hasBlueTier = (maxStars || 5) > 5;
  return (
    <div className="star-row-wrap">
      <div className="star-row">
        {[1, 2, 3, 4, 5].map((i) => {
          if (i <= goldFilled) {
            return <span key={i} className="star star-filled">★</span>;
          }
          return <span key={i} className="star star-empty">★</span>;
        })}
      </div>
      {hasBlueTier && (
        <div className="star-row star-row-blue">
          {[1, 2, 3, 4, 5].map((i) => (
            <span key={i} className={`star star-blue ${i <= blueFilled ? 'star-filled' : 'star-empty'}`}>★</span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function HeroCard({ hero, onClick, selected, compact, codex, picker, disabled }) {
  const { t } = useI18n();
  const local = HERO_LOCAL[hero.templateId] || {};
  const portrait = local.portrait || null;
  const rarity = local.rarity || (hero.maxStars > 5 ? 'epic' : 'blue');
  const maxHp = heroMaxHpDisplay(hero);

  return (
    <div
      className={[
        'hero-card',
        `hero-card-${rarity}`,
        compact ? 'hero-card--compact' : '',
        picker ? 'hero-card--picker' : '',
        codex ? 'hero-card--codex' : '',
        selected ? 'hero-card-selected' : '',
        disabled ? 'hero-card--disabled' : '',
      ].filter(Boolean).join(' ')}
      onClick={() => !disabled && onClick && onClick(hero)}
    >
      <div className="hero-card-img">
        <LazyImg
          src={heroCardThumbSrc(hero)}
          alt={hero.name}
          rootMargin="280px"
          onError={(e) => {
            const img = e.target;
            if (img.dataset.fallback) return;
            img.dataset.fallback = '1';
            heroMissingAssetWarning(hero.templateId, 'thumb');
            img.src = portrait || hero.image || heroPortraitUrl(hero.templateId);
          }}
        />
        {local.element && (
          <span className="hero-card-element" title={local.elementLabel}>{local.element}</span>
        )}
        <span className="hero-level-badge">{t('common.lvlShort', { n: hero.level })}</span>
        {!picker && !codex && (
          <span className="hero-hp-badge" title={t('heroCard.hp')}>❤️ {formatHeroHp(maxHp)}</span>
        )}
      </div>

      <div className="hero-card-name">{hero.name}</div>

      {!picker && <StarRow stars={hero.stars} maxStars={hero.maxStars} />}
    </div>
  );
}

// ============================================================
//  Детальная карточка героя (1.7.0): фигура по центру, слоты
//  экипировки по бокам, бейдж расы, мощь, статы, навыки, действия.
// ============================================================

// Слоты — как в backend/hero-gear.js (слоты каталога кузницы). Значение
// hero.gear[slot] — recipeId (ключ ролла в user.equipmentRolls) | null.
export const HERO_GEAR_SLOTS = ['weapon', 'helm', 'armor', 'boots', 'ring'];

export const GEAR_SLOT_ICONS = { weapon: '⚔️', helm: '⛑️', armor: '🛡️', boots: '👢', ring: '💍' };

// Круг рас (камень-ножницы-бумага): humans > beasts > mages > humans, +10% урона.
export const HERO_RACE_UI = {
  humans: { icon: '🛡', labelKey: 'race.humans', strongVs: 'beasts' },
  beasts: { icon: '🐺', labelKey: 'race.beasts', strongVs: 'mages' },
  mages: { icon: '🔮', labelKey: 'race.mages', strongVs: 'humans' },
};

/** Нормализация расы: старые значения каталога (human/mage) → новые (humans/mages). */
export function normalizeHeroRace(race) {
  const r = String(race || '').toLowerCase();
  if (r === 'human' || r === 'humans') return 'humans';
  if (r === 'beast' || r === 'beasts') return 'beasts';
  if (r === 'mage' || r === 'mages') return 'mages';
  return null;
}

// Зеркало backend/hero-power.js: взвешенные статы + уровни статов. Клиентская
// оценка без талантов аккаунта; если сервер прислал hero.power — берём его.
const STAT_LEVEL_POWER_UI = { defense: 8, critChance: 12, critDamage: 6, attackSpeed: 10, health: 4 };
export function estimateHeroPower(hero) {
  if (!hero) return 0;
  const fromServer = Number(hero.power);
  if (Number.isFinite(fromServer) && fromServer > 0) return Math.round(fromServer);
  const s = hero.stats || hero.base || {};
  let p = (s.str || 0) * 2.2 + (s.int || 0) * 1.4 + (s.sta || 0) + (s.agi || 0) * 0.9 + (s.acc || 0);
  const lv = hero.statLevels || {};
  for (const [k, mult] of Object.entries(STAT_LEVEL_POWER_UI)) {
    p += Math.max(0, (lv[k] || 1) - 1) * mult;
  }
  return Math.round(p);
}

/** Бейдж расы с тултипом про круг (+10% против следующей расы). */
export function HeroRaceBadge({ race }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const norm = normalizeHeroRace(race);
  if (!norm) return null;
  const meta = HERO_RACE_UI[norm];
  return (
    <span className={`hdc-race hdc-race--${norm}`}>
      <button
        type="button"
        className="hdc-race__badge"
        aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
      >
        <span aria-hidden>{meta.icon}</span> {t(meta.labelKey)}
      </button>
      {open && (
        <span className="hdc-race__tip" role="tooltip">
          <b>{t('race.bonus', { race: t(`race.${meta.strongVs}`) })}</b>
          <small>{t('race.circleTip')}</small>
        </span>
      )}
    </span>
  );
}

/** Слот экипировки сбоку от фигуры: заполненный — иконка с рамкой редкости, пустой — «+». */
function HeroGearSlotButton({ slot, item, busy, onClick }) {
  const { t } = useI18n();
  const label = t(`gear.slot.${slot}`);
  return (
    <button
      type="button"
      className={[
        'hdc-slot',
        `hdc-slot--${slot}`,
        item ? 'hdc-slot--filled' : 'hdc-slot--empty',
        item ? `hdc-slot--rarity-${item.rarity || 'common'}` : '',
      ].filter(Boolean).join(' ')}
      style={item?.rarityColor ? { '--slot-rarity-color': item.rarityColor, '--slot-rarity-glow': item.rarityGlow } : undefined}
      onClick={() => onClick?.(slot)}
      disabled={busy}
      aria-label={item ? `${label}: ${item.name}` : `${label}: ${t('gear.empty')}`}
      data-testid={`gear-slot-${slot}`}
    >
      {item ? (
        <>
          {item.image ? (
            <EquipSprite src={item.image} variant="backpack" className="hdc-slot__img" />
          ) : (
            <span className="hdc-slot__emoji" aria-hidden>{GEAR_SLOT_ICONS[slot]}</span>
          )}
          {item.power > 0 && <span className="hdc-slot__power">{fmt(item.power)}</span>}
        </>
      ) : (
        <span className="hdc-slot__plus" aria-hidden>{busy ? '…' : '＋'}</span>
      )}
      <span className="hdc-slot__tag" aria-hidden>{GEAR_SLOT_ICONS[slot]}</span>
    </button>
  );
}

/** Шит выбора предмета из рюкзака: снять надетое / надеть другой предмет слота. */
export function HeroGearSheet({ slot, equipped, items = [], busy = false, error = '', onEquip, onUnequip, onClose }) {
  const { t } = useI18n();
  if (!slot) return null;
  return createPortal(
    <div className="gear-sheet-backdrop" onClick={onClose}>
      <div className="gear-sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <p className="gear-sheet__title">
          {GEAR_SLOT_ICONS[slot]} {t('gear.pickerTitle', { slot: t(`gear.slot.${slot}`) })}
        </p>
        {error && <p className="gear-sheet__error">{error}</p>}
        {equipped && (
          <div className="gear-sheet__equipped">
            <span className={`gear-sheet__item-icon gear-sheet__item-icon--rarity-${equipped.rarity || 'common'}`}>
              {equipped.image
                ? <EquipSprite src={equipped.image} variant="backpack" className="gear-sheet__img" />
                : <span aria-hidden>{GEAR_SLOT_ICONS[slot]}</span>}
            </span>
            <span className="gear-sheet__item-info">
              <b>{equipped.nameKey ? t(equipped.nameKey) : equipped.name}</b>
              {equipped.power > 0 && <small>⚡ {fmt(equipped.power)}</small>}
            </span>
            <button type="button" className="btn-tiny" disabled={busy} onClick={onUnequip}>
              {busy ? '…' : t('gear.unequip')}
            </button>
          </div>
        )}
        <div className="gear-sheet__list">
          {items.length === 0 && <p className="gear-sheet__empty">{t('gear.noItems')}</p>}
          {items.map((it) => (
            <button
              key={it.itemUid || it.id}
              type="button"
              className={`gear-sheet__item gear-sheet__item--rarity-${it.rarity || 'common'}`}
              style={it.rarityColor ? { '--slot-rarity-color': it.rarityColor, '--slot-rarity-glow': it.rarityGlow } : undefined}
              disabled={busy}
              onClick={() => onEquip?.(it)}
            >
              <span className="gear-sheet__item-icon">
                {it.image
                  ? <EquipSprite src={it.image} variant="backpack" className="gear-sheet__img" />
                  : <span aria-hidden>{it.slotIcon || '📦'}</span>}
              </span>
              <span className="gear-sheet__item-info">
                <b>{it.nameKey ? t(it.nameKey) : it.name}</b>
                {it.bonusText && <small>{it.bonusText}</small>}
              </span>
              {it.power > 0 && <span className="gear-sheet__item-power">⚡ {fmt(it.power)}</span>}
            </button>
          ))}
        </div>
        <button type="button" className="gear-sheet__close" onClick={onClose}>{t('common.close')}</button>
      </div>
    </div>,
    document.body
  );
}

/**
 * Детальная карточка героя: фигура по центру, 4 слота экипировки по бокам,
 * имя + звёзды + раса, мощь, статы, ряд навыков и кнопки действий.
 */
export function HeroDetailCard({
  hero, local = {}, rarity = 'common', portrait,
  gear = {}, gearBusy = null, onGearSlot,
  skills = [], levelUp = null, onSection,
}) {
  const { t } = useI18n();
  const race = normalizeHeroRace(hero.race) || normalizeHeroRace(local.race);
  const power = estimateHeroPower(hero);
  const stats = hero.stats || hero.base || {};
  const gearBusySlot = gearBusy || null;

  return (
    <div className={`hdc hdc-${rarity}`}>
      <div className="hdc-stage">
        <div className="hdc-gear-col">
          {HERO_GEAR_SLOTS.slice(0, 2).map((slot) => (
            <HeroGearSlotButton key={slot} slot={slot} item={gear[slot] || null}
              busy={gearBusySlot === slot} onClick={onGearSlot} />
          ))}
        </div>
        <div className="hdc-figure">
          <div className={`hdc-art hdc-art-${rarity}`}>
            <img
              src={portrait || heroPortraitUrl(hero.templateId)}
              alt={hero.name}
              onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }}
            />
          </div>
          <h3 className="hdc-name">{hero.name}</h3>
          <div className="hdc-title-row">
            <StarRow stars={hero.stars} maxStars={hero.maxStars} />
            <HeroRaceBadge race={race} />
          </div>
          <p className="hdc-lvl">{t('heroesUi.level', { level: hero.level })}</p>
        </div>
        <div className="hdc-gear-col">
          {HERO_GEAR_SLOTS.slice(2, 4).map((slot) => (
            <HeroGearSlotButton key={slot} slot={slot} item={gear[slot] || null}
              busy={gearBusySlot === slot} onClick={onGearSlot} />
          ))}
        </div>
      </div>

      <div className="hdc-power-row">
        <HeroGearSlotButton slot="ring" item={gear.ring || null}
          busy={gearBusySlot === 'ring'} onClick={onGearSlot} />
        <p className="hdc-power">⚡ {t('heroCard.power')} <b>{fmt(power)}</b></p>
      </div>

      <div className="hdc-stats">
        {EXPERTISE_STAT_ORDER.map((k) => {
          const meta = expertiseStatMeta(k);
          return (
            <span key={k} className="hdc-stat" title={meta?.labelKey ? t(meta.labelKey) : meta?.label}>
              {meta?.icon && <img src={meta.icon} alt="" className="hdc-stat__icon" />}
              <b>{Math.round(Number(stats[k]) || 0)}</b>
            </span>
          );
        })}
      </div>

      {skills.length > 0 && (
        <div className="hdc-skills">
          {skills.slice(0, 4).map((s, i) => (
            <SkillIcon key={s.slot || i} skill={s} locked={hero.level < (s.unlockLevel || 1)}
              size="md" showLevel={s.level ?? 0} />
          ))}
        </div>
      )}

      <div className="hdc-actions">
        {levelUp && (
          <button
            type="button"
            data-testid="hero-levelup"
            className={`btn btn-gold hero-levelup-btn${!levelUp.canAfford ? ' hero-levelup-btn--poor' : ''}`}
            onClick={levelUp.onLevelUp}
            disabled={hero.level >= 50 || !levelUp.canAfford}
          >
            {hero.level >= 50 ? (
              t('heroesUi.maxLevel')
            ) : (
              <>
                <span className="hero-levelup-btn__label">{t('heroesUi.levelUp', { from: hero.level, to: hero.level + 1 })}</span>
                {levelUp.cost != null && (
                  <span className="hero-levelup-btn__cost">
                    <img src={RES_ICON_PATHS.gold} alt="" className="hero-cost-icon" /> {fmt(levelUp.cost)}
                    {levelUp.woodCost > 0 && (
                      <>
                        {' '}<img src={RES_ICON_PATHS.wood} alt="" className="hero-cost-icon" /> {fmt(levelUp.woodCost)}
                      </>
                    )}
                  </span>
                )}
              </>
            )}
          </button>
        )}
        <button type="button" className="btn btn-small" onClick={() => onSection?.('stars')}>
          ⭐ {t('heroesUi.stars')}
        </button>
        <button type="button" className="btn btn-small" onClick={() => onSection?.('expertise')}>
          {t('heroes.expertiseTitle')}
        </button>
      </div>
    </div>
  );
}
