import React, { useState } from 'react';
import { useI18n } from '../i18n';
import StarRow from './StarRow';
import EquipSprite from './EquipSprite';
import SkillIcon from './SkillIcon';
import { HEROES_CATALOG, heroBattleSpriteUrl, heroPortraitUrl } from '../data/heroesCatalog';
import {
  heroMaxHpDisplay, formatHeroHp, resolveCombatProfile, COMBAT_STAT_META,
} from '../utils/heroDisplay';
import { GEAR_SLOT_ICONS, HERO_RACE_UI, normalizeHeroRace, estimateHeroPower } from './HeroCard';
import { RARITY_STYLES, RES_ICON_PATHS, fmt } from '../app/gameUiShared';
import './HeroDetailPage.css';

// Слоты вокруг фигуры (референс «Fingers of Twilight»): 2 слева, 2 справа
// + кольцо мелким под правой колонкой.
export const DETAIL_LEFT_SLOTS = ['weapon', 'helm'];
export const DETAIL_RIGHT_SLOTS = ['armor', 'boots'];
export const DETAIL_SMALL_SLOTS = ['ring'];

/** Слот-карточка: иконка в рамке редкости + подпись имени предмета под ней. */
function DetailGearSlot({ slot, item, busy, hint, small, onClick }) {
  const { t } = useI18n();
  const label = t(`gear.slot.${slot}`);
  const caption = item ? (item.nameKey ? t(item.nameKey) : item.name) : label;
  return (
    <button
      type="button"
      className={[
        'hdp-slot',
        small ? 'hdp-slot--sm' : '',
        item ? 'hdp-slot--filled' : 'hdp-slot--empty',
        item ? `hdp-slot--rarity-${item.rarity || 'common'}` : '',
      ].filter(Boolean).join(' ')}
      style={item?.rarityColor ? { '--slot-rarity-color': item.rarityColor, '--slot-rarity-glow': item.rarityGlow } : undefined}
      onClick={() => onClick?.(slot)}
      disabled={busy}
      aria-label={item ? `${label}: ${item.name}` : `${label}: ${t('gear.empty')}`}
      data-testid={`gear-slot-${slot}`}
    >
      <span className="hdp-slot__icon">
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
      </span>
      <span className="hdp-slot__caption">{caption}</span>
    </button>
  );
}

/**
 * Полноэкранная страница героя (1.7.0, референс «Fingers of Twilight»):
 * имя с эмблемой + Lock/Reborn, фигура со слотами-карточками по бокам,
 * огромная мощь, затем по порядку: шапка рейтинга → характеристики →
 * навыки → цена апгрейда → кнопки → нижняя навигация по разделам.
 */
export default function HeroDetailPage({
  hero, local = {}, rarity = 'common', portrait,
  gear = {}, gearHints = {}, gearBusy = null, onGearSlot,
  skills = [], levelUp = null, destroy = null, unequipAll = null,
  onBack, onCodex, onPrev, onNext, onSection,
}) {
  const { t } = useI18n();
  const race = normalizeHeroRace(hero.race) || normalizeHeroRace(local.race);
  const raceMeta = race ? HERO_RACE_UI[race] : null;
  const power = estimateHeroPower(hero);
  const rarityStyle = RARITY_STYLES[rarity] || RARITY_STYLES.common;
  const catalogEntry = HEROES_CATALOG.find((c) => c.templateId === hero.templateId);
  const combat = resolveCombatProfile({ ...hero, combatProfile: { ...catalogEntry?.combatProfile, ...hero.combatProfile } });
  const maxLevel = hero.level >= 50;
  const gearBusySlot = gearBusy || null;
  const combatRole = hero.combatRole || catalogEntry?.combatRole || null;
  const roleLabel = combatRole ? t(`synergy.class.${combatRole}`) : (hero.role || local.role || '');
  // Активный раздел нижней навигации (подсветка текущего).
  const [activeSection, setActiveSection] = useState('hero');
  const goSection = (id) => {
    setActiveSection(id);
    onSection?.(id);
  };

  return (
    <div
      className={`hdp hdp--${rarity}`}
      id="hero-section-hero"
      style={{ '--hdp-rarity': rarityStyle.color, '--hdp-glow': rarityStyle.glow }}
    >
      {/* ── Верх: Lock слева, имя с эмблемой по центру, Reborn (кодекс) справа ── */}
      <header className="hdp-top">
        <div className="hdp-top-side">
          {/* Избранного пока нет — декоративная недоступная кнопка */}
          <button type="button" className="hdp-round" disabled title={t('heroDetail.favoriteSoon')} data-testid="hero-lock">🔒</button>
        </div>
        <h2 className="hdp-name"><span className="hdp-name__emblem" aria-hidden>🛡</span> {hero.name}</h2>
        <div className="hdp-top-side hdp-top-side--right">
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

      <div className="hdp-subrow">
        {local.element && (
          <span className="hdp-circle hdp-circle--sm" title={local.elementLabel}>{local.element}</span>
        )}
        <StarRow stars={hero.stars} maxStars={hero.maxStars} />
        {raceMeta && (
          <span className={`hdp-circle hdp-circle--sm hdp-circle--race-${race}`} title={t(raceMeta.labelKey)}>
            {raceMeta.icon}
          </span>
        )}
      </div>

      {/* ── Центр: слоты слева, фигура, слоты справа, круглые стрелки у краёв ── */}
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
          {DETAIL_SMALL_SLOTS.map((slot) => (
            <DetailGearSlot key={slot} slot={slot} item={gear[slot] || null} small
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

      {/* ── Мощь — огромная, по центру ── */}
      <p className="hdp-power" data-testid="hero-power-banner">
        ⚡ <b>{fmt(power)}</b>
      </p>

      {/* ── Нижняя панель: шапка → статы → навыки → цена → кнопки ── */}
      <div className="hdp-panel">
        {/* 1. Шапка: редкость/звёзды | уровень | роль */}
        <div className="hdp-meta" data-testid="hero-meta">
          <span className="hdp-meta__cell hdp-meta__rating" style={{ color: rarityStyle.color }}>
            {t(`ui.rarity.${rarity}`)} {hero.stars}★
          </span>
          <span className="hdp-meta__cell">{t('common.lvlShort', { n: hero.level })}</span>
          {roleLabel && <span className="hdp-meta__cell">{roleLabel}</span>}
        </div>

        {/* 2. Характеристики с иконками: ATK / DEF / SPD */}
        <div className="hdp-stats" data-testid="hero-stats">
          {['atk', 'def', 'spd'].map((k) => (
            <span key={k} className="hdp-stat">
              <img src={COMBAT_STAT_META[k].icon} alt="" className="hdp-stat__icon" />
              <b>{formatHeroHp(combat[k])}</b>
              <small>{COMBAT_STAT_META[k].label}</small>
            </span>
          ))}
        </div>

        {/* 3. Ряд навыков: 4 иконки с уровнями, «A» — ульта на первом */}
        {skills.length > 0 && (
          <div className="hdp-skills" data-testid="hero-skills">
            {skills.slice(0, 4).map((s, i) => (
              <span key={s.slot || i} className="hdp-skill">
                <SkillIcon skill={s} locked={hero.level < (s.unlockLevel || 1)}
                  size="md" showLevel={s.level ?? 0} />
                {i === 0 && <span className="hdp-skill__ult" aria-hidden>A</span>}
              </span>
            ))}
          </div>
        )}

        {/* 4. Цена апгрейда: текущее/нужно, красным при нехватке */}
        {levelUp && !maxLevel && levelUp.cost != null && (
          <p className="hdp-cost" data-testid="hero-upcost">
            <span className={(levelUp.have?.gold ?? 0) >= levelUp.cost ? '' : 'hdp-cost__lack'}>
              <img src={RES_ICON_PATHS.gold} alt="" className="hero-cost-icon" /> {fmt(levelUp.have?.gold ?? 0)}/{fmt(levelUp.cost)}
            </span>
            {levelUp.woodCost > 0 && (
              <span className={(levelUp.have?.wood ?? 0) >= levelUp.woodCost ? '' : 'hdp-cost__lack'}>
                <img src={RES_ICON_PATHS.wood} alt="" className="hero-cost-icon" /> {fmt(levelUp.have?.wood ?? 0)}/{fmt(levelUp.woodCost)}
              </span>
            )}
          </p>
        )}

        {/* 5. Кнопки: Обновление / Снять всё / Удалить */}
        <div className="hdp-actions">
          {levelUp && (
            <button
              type="button"
              data-testid="hero-levelup"
              className={`btn btn-gold hero-levelup-btn${!levelUp.canAfford ? ' hero-levelup-btn--poor' : ''}`}
              onClick={levelUp.onLevelUp}
              disabled={maxLevel || !levelUp.canAfford}
            >
              {maxLevel ? t('heroesUi.maxLevel') : t('heroDetail.upgrade')}
            </button>
          )}
          {unequipAll?.visible && (
            <button
              type="button"
              className="btn btn-small hdp-unequip-all"
              data-testid="hero-unequip-all"
              disabled={unequipAll.busy}
              onClick={unequipAll.onUnequipAll}
            >
              {unequipAll.busy ? '…' : t('heroDetail.unequipAll')}
            </button>
          )}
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
        </div>
      </div>

      {/* ── 6. Нижняя навигация: назад + разделы (текущий подсвечен) ── */}
      <nav className="hdp-nav">
        <button
          type="button"
          className="hdp-nav__btn hdp-nav__btn--back"
          onClick={onBack}
          data-testid="hero-back"
          aria-label={t('heroesUi.back')}
        >‹</button>
        {[
          { id: 'hero', icon: '🛡' },
          { id: 'expertise', icon: '🎓' },
          { id: 'stars', icon: '⭐' },
          { id: 'skills', icon: '✨' },
        ].map(({ id, icon }) => (
          <button
            key={id}
            type="button"
            className={`hdp-nav__btn${activeSection === id ? ' hdp-nav__btn--active' : ''}`}
            data-testid={`hero-nav-${id}`}
            aria-pressed={activeSection === id}
            onClick={() => goSection(id)}
          >
            <span aria-hidden>{icon}</span><small>{t(`heroDetail.nav.${id}`)}</small>
          </button>
        ))}
      </nav>
    </div>
  );
}
