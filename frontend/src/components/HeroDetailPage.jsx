import React from 'react';
import { useI18n } from '../i18n';
import StarRow from './StarRow';
import EquipSprite from './EquipSprite';
import { HEROES_CATALOG, heroBattleSpriteUrl, heroPortraitUrl } from '../data/heroesCatalog';
import { heroMaxHpDisplay, formatHeroHp, resolveCombatProfile, formatCombatStat } from '../utils/heroDisplay';
import { GEAR_SLOT_ICONS, HERO_RACE_UI, normalizeHeroRace, estimateHeroPower } from './HeroCard';
import { RARITY_STYLES, RES_ICON_PATHS, fmt } from '../app/gameUiShared';
import './HeroDetailPage.css';

// Слоты по бокам фигуры — как на референсе: слева 3, справа 2.
export const DETAIL_LEFT_SLOTS = ['weapon', 'helm', 'ring'];
export const DETAIL_RIGHT_SLOTS = ['armor', 'boots'];

/** Квадратный слот экипировки: пустой — «＋», заполненный — иконка в рамке редкости. */
function DetailGearSlot({ slot, item, busy, hint, onClick }) {
  const { t } = useI18n();
  const label = t(`gear.slot.${slot}`);
  return (
    <button
      type="button"
      className={[
        'hdp-slot',
        item ? 'hdp-slot--filled' : 'hdp-slot--empty',
        item ? `hdp-slot--rarity-${item.rarity || 'common'}` : '',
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
            <EquipSprite src={item.image} variant="backpack" className="hdp-slot__img" />
          ) : (
            <span className="hdp-slot__emoji" aria-hidden>{GEAR_SLOT_ICONS[slot]}</span>
          )}
          {item.power > 0 && <span className="hdp-slot__power">{fmt(item.power)}</span>}
        </>
      ) : (
        <span className="hdp-slot__plus" aria-hidden>{busy ? '…' : '＋'}</span>
      )}
      {hint && <span className="hdp-slot__dot" aria-hidden />}
    </button>
  );
}

/**
 * Полноэкранная страница героя (1.7.0, референс Apollo):
 * сверху стихия + раса и имя со звёздами, по центру огромная фигура
 * со свечением редкости, слоты экипировки по бокам, стрелки prev/next,
 * баннер мощи, строка статов, цена апгрейда, действия и нижняя навигация.
 */
export default function HeroDetailPage({
  hero, local = {}, rarity = 'common', portrait,
  gear = {}, gearHints = {}, gearBusy = null, onGearSlot,
  levelUp = null, destroy = null,
  onBack, onCodex, onPrev, onNext, onSection,
}) {
  const { t } = useI18n();
  const race = normalizeHeroRace(hero.race) || normalizeHeroRace(local.race);
  const raceMeta = race ? HERO_RACE_UI[race] : null;
  const power = estimateHeroPower(hero);
  const rarityStyle = RARITY_STYLES[rarity] || RARITY_STYLES.common;
  const catalogCp = HEROES_CATALOG.find((c) => c.templateId === hero.templateId)?.combatProfile;
  const combat = resolveCombatProfile({ ...hero, combatProfile: { ...catalogCp, ...hero.combatProfile } });
  const maxHp = heroMaxHpDisplay(hero);
  const maxLevel = hero.level >= 50;
  const gearBusySlot = gearBusy || null;

  return (
    <div
      className={`hdp hdp--${rarity}`}
      id="hero-section-hero"
      style={{ '--hdp-rarity': rarityStyle.color, '--hdp-glow': rarityStyle.glow }}
    >
      {/* ── Верх: стихия + раса по центру, действия справа ── */}
      <header className="hdp-top">
        <div className="hdp-circles">
          {local.element && (
            <span className="hdp-circle" title={local.elementLabel}>{local.element}</span>
          )}
          {raceMeta && (
            <span className={`hdp-circle hdp-circle--race-${race}`} title={t(raceMeta.labelKey)}>
              {raceMeta.icon}
            </span>
          )}
        </div>
        <div className="hdp-top-actions">
          {/* Избранного пока нет — декоративная недоступная кнопка */}
          <button type="button" className="hdp-round" disabled title={t('heroDetail.favoriteSoon')}>♥</button>
          <button
            type="button"
            className="hdp-round"
            title={t('heroDetail.codex')}
            aria-label={t('heroDetail.codex')}
            data-testid="hero-codex-open"
            onClick={onCodex}
          >📖</button>
        </div>
      </header>

      <h2 className="hdp-name">{hero.name}</h2>
      <div className="hdp-stars">
        <StarRow stars={hero.stars} maxStars={hero.maxStars} />
      </div>

      {/* ── Центр: слоты слева, фигура, слоты справа, стрелки по краям ── */}
      <div className="hdp-stage">
        {onPrev && (
          <button
            type="button"
            className="hdp-arrow hdp-arrow--prev"
            onClick={onPrev}
            aria-label={t('heroDetail.prevHero')}
            data-testid="hero-prev"
          >‹</button>
        )}
        <div className="hdp-slots hdp-slots--left">
          {DETAIL_LEFT_SLOTS.map((slot) => (
            <DetailGearSlot key={slot} slot={slot} item={gear[slot] || null}
              busy={gearBusySlot === slot} hint={!!gearHints[slot]} onClick={onGearSlot} />
          ))}
        </div>
        <div className="hdp-figure">
          <div className="hdp-figure__glow" aria-hidden />
          <img
            className="hdp-figure__img"
            src={heroBattleSpriteUrl(hero.templateId)}
            alt={hero.name}
            draggable={false}
            onError={(e) => {
              const img = e.target;
              if (img.dataset.fallback === '1') { img.src = '/images/heroes/placeholder.png'; return; }
              img.dataset.fallback = '1';
              img.src = portrait || heroPortraitUrl(hero.templateId);
            }}
          />
        </div>
        <div className="hdp-slots hdp-slots--right">
          {DETAIL_RIGHT_SLOTS.map((slot) => (
            <DetailGearSlot key={slot} slot={slot} item={gear[slot] || null}
              busy={gearBusySlot === slot} hint={!!gearHints[slot]} onClick={onGearSlot} />
          ))}
        </div>
        {onNext && (
          <button
            type="button"
            className="hdp-arrow hdp-arrow--next"
            onClick={onNext}
            aria-label={t('heroDetail.nextHero')}
            data-testid="hero-next"
          >›</button>
        )}
      </div>

      {/* ── Баннер мощи ── */}
      <p className="hdp-power" data-testid="hero-power-banner">
        ⚡ {t('heroCard.power')} <b>{fmt(power)}</b>
      </p>

      {/* ── Строка статов: уровень / HP / ATK / SPD ── */}
      <div className="hdp-stats">
        <span className="hdp-stat">
          <small>{t('heroDetail.statLevel')}</small>
          <b>{hero.level}</b>
        </span>
        <span className="hdp-stat">
          <small>HP</small>
          <b>{formatHeroHp(maxHp)}</b>
        </span>
        <span className="hdp-stat">
          <small>ATK</small>
          <b>{formatCombatStat('atk', combat.atk)}</b>
        </span>
        <span className="hdp-stat">
          <small>SPD</small>
          <b>{formatCombatStat('spd', combat.spd)}</b>
        </span>
      </div>

      {/* ── Цена апгрейда ── */}
      {levelUp && !maxLevel && levelUp.cost != null && (
        <p className={`hdp-cost${levelUp.canAfford ? '' : ' hdp-cost--poor'}`}>
          <img src={RES_ICON_PATHS.gold} alt="" className="hero-cost-icon" /> {fmt(levelUp.cost)}
          {levelUp.woodCost > 0 && (
            <>
              {' '}<img src={RES_ICON_PATHS.wood} alt="" className="hero-cost-icon" /> {fmt(levelUp.woodCost)}
            </>
          )}
        </p>
      )}

      {/* ── Действия: удалить + обновление ── */}
      <div className="hdp-actions">
        {destroy && (
          <button
            type="button"
            className="btn btn-small hdp-destroy"
            data-testid="hero-destroy"
            disabled={!destroy.canDestroy}
            title={destroy.title || undefined}
            onClick={destroy.onDestroy}
          >
            {t('heroDetail.destroy')}
          </button>
        )}
        {levelUp && (
          <button
            type="button"
            data-testid="hero-levelup"
            className={`btn btn-gold hero-levelup-btn${!levelUp.canAfford ? ' hero-levelup-btn--poor' : ''}`}
            onClick={levelUp.onLevelUp}
            disabled={maxLevel || !levelUp.canAfford}
          >
            {maxLevel ? (
              t('heroesUi.maxLevel')
            ) : (
              <>
                <span className="hero-levelup-btn__label">{t('heroDetail.upgrade')} · {hero.level} → {hero.level + 1}</span>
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
      </div>

      {/* ── Нижняя навигация: назад + разделы ── */}
      <nav className="hdp-nav">
        <button
          type="button"
          className="hdp-nav__btn hdp-nav__btn--back"
          onClick={onBack}
          data-testid="hero-back"
        >‹</button>
        <button type="button" className="hdp-nav__btn" onClick={() => onSection?.('hero')}>
          <span aria-hidden>🛡</span><small>{t('heroDetail.nav.hero')}</small>
        </button>
        <button type="button" className="hdp-nav__btn" onClick={() => onSection?.('skills')}>
          <span aria-hidden>✨</span><small>{t('heroDetail.nav.skills')}</small>
        </button>
        <button type="button" className="hdp-nav__btn" onClick={() => onSection?.('stars')}>
          <span aria-hidden>⭐</span><small>{t('heroDetail.nav.stars')}</small>
        </button>
        <button type="button" className="hdp-nav__btn" onClick={() => onSection?.('expertise')}>
          <span aria-hidden>📈</span><small>{t('heroDetail.nav.expertise')}</small>
        </button>
      </nav>
    </div>
  );
}
