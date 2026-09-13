import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { heroDisplayName } from '../utils/heroName';
import StarRow from './StarRow';
import EquipSprite from './EquipSprite';
import SkillIcon from './SkillIcon';
import HeroSkillModal from './HeroSkillModal';
import {
  HEROES_CATALOG,
  heroBattleSpriteUrl,
  heroCardInsertSrc,
  heroPortraitUrl,
} from '../data/heroesCatalog';
import {
  COMBAT_STAT_META, formatCombatStat, formatHeroHp, resolveCombatProfile,
} from '../utils/heroDisplay';
import { EXPERTISE_STAT_ORDER } from '../utils/expertiseConfig';
import { GEAR_SLOT_ICONS, estimateHeroPower } from './HeroCard';
import { RARITY_STYLES, RES_ICON_PATHS, fmt, visibleHeroClass } from '../app/gameUiShared';
import HeroResetButton from './HeroResetButton';
import { assetUrl, uiAsset } from '../utils/imageAssets';
import { gearSetProgress } from '../utils/gearSets';
import './HeroDetailPage.css';

// Клетки статов в карточке показывают БОЕВЫЕ значения, а порядок берут от
// экспертизы (str/int/sta/agi/acc) — здесь перевод одного в другое.
// Точность показывается силой крита, а не шансом (2.0.11, решение владельца):
// шанс упирается в потолок уже к 20 уровню и всю игру стоит на месте.
const EXPERTISE_TO_COMBAT = { str: 'atk', int: 'int', sta: 'def', agi: 'spd', acc: 'critDmg' };

const HERO_DETAIL_BACKGROUND = assetUrl('/images/backgrounds/hero-detail-chamber-bg-v1.webp');

// 6 ячеек экипировки 3+3 как в референсе: слева weapon/helm/ring,
// справа armor/boots + закрытая заглушка под будущий 6-й тип предмета.
// TODO(gear): когда на бэке появится 6-й слот — заменить заглушку на реальный слот.
export const DETAIL_LEFT_SLOTS = ['weapon', 'helm', 'ring'];
export const DETAIL_RIGHT_SLOTS = ['armor', 'boots'];

/** Слот-карточка: иконка в рамке редкости + подпись имени предмета под ней. */
function DetailGearSlot({ slot, item, busy, hint, onClick }) {
  const { t } = useI18n();
  const label = t(`gear.slot.${slot}`);
  const caption = item ? (item.nameKey ? t(item.nameKey) : item.name) : label;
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

/** Закрытый слот-заглушка (будущий 6-й тип предмета): замок + «Скоро». */
function LockedGearSlot() {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="hdp-slot hdp-slot--locked"
      disabled
      aria-label={t('heroDetail.lockedSlot')}
      data-testid="gear-slot-locked"
    >
      <span className="hdp-slot__icon">
        <span className="hdp-slot__lock" aria-hidden>🔒</span>
      </span>
      <span className="hdp-slot__caption">{t('heroDetail.lockedSlot')}</span>
    </button>
  );
}

/** Иконка стата: путь ('/images/…') → <img>, иначе эмодзи. */
function StatIcon({ icon }) {
  if (!icon) return null;
  if (typeof icon === 'string' && icon.startsWith('/')) {
    return <img src={icon} alt="" className="hdp-stat__icon" />;
  }
  return <span className="hdp-stat__icon hdp-stat__icon--emoji" aria-hidden>{icon}</span>;
}

/**
 * Полноэкранная страница героя (1.7.0, референс «Fingers of Twilight»).
 * Нижние вкладки переключают страницы: «Герой» — фигура/слоты/мощь/статы/
 * навыки/кнопки; «Мастерство»/«Старс»/«Скилы» — соответствующие секции
 * (рендерятся из HeroesTab через проп pages).
 */
export default function HeroDetailPage({
  hero, local = {}, rarity = 'common', portrait,
  gear = {}, gearHints = {}, gearBusy = null, onGearSlot,
  skills = [], levelUp = null, unequipAll = null, gearStats = null, heroReset = null,
  onSkillUp = null, resources = null,
  pages = null,
  onBack, onCodex, onPrev, onNext,
}) {
  const { t } = useI18n();
  const [openSkillSlot, setOpenSkillSlot] = useState(null);
  // gearAdd объявлен ниже — считаем мощь после него (см. ниже по функции).
  const rarityStyle = RARITY_STYLES[rarity] || RARITY_STYLES.common;
  const catalogEntry = HEROES_CATALOG.find((c) => c.templateId === hero.templateId);
  const maxLevel = hero.level >= 50;
  const gearBusySlot = gearBusy || null;
  const combatRole = hero.combatRole || catalogEntry?.combatRole || null;
  // Показываем КЛАСС игры (танк/атакер/маг/поддержка), а не внутренний стиль
  // атакера: иначе в шапке стояло «Конница» или «Лучник», которых в игре нет.
  const visibleClass = visibleHeroClass({ combatRole, role: hero.role });
  const roleLabel = visibleClass ? t(`synergy.class.${visibleClass}`) : (hero.role || local.role || '');
  // Ключ стихии для иконки-бейджа (fire/ice/lightning/neutral).
  const rawElementKey = local.elementKey || catalogEntry?.elementKey || null;
  const elementKey = ['fire', 'ice', 'lightning', 'neutral'].includes(rawElementKey) ? rawElementKey : null;
  // Отображаемые боевые статы: приоритет у СЕРВЕРНОГО combatProfile (он считается
  // от реальных статов героя — уровень, звёзды, экспертиза, прокачка), каталог —
  // фолбэк для полей, которых сервер не прислал. Экипировка докидывается дельтой.
  const stats = hero.stats || hero.base || {};
  const gearAdd = gearStats || { str: 0, int: 0, sta: 0, agi: 0, acc: 0, hp: 0 };
  // Комплекты по цвету надетого: показываем и активные, и «до бонуса не хватает».
  const gearSetRows = gearSetProgress(Object.values(gear || {}).filter(Boolean));
  // Мощь = герой + вклад надетой экипировки (иначе цифра не реагировала на вещи).
  const power = estimateHeroPower(hero, gearAdd);
  // Порядок важен: СЕРВЕРНЫЙ профиль перекрывает каталожный, а не наоборот.
  // Каталог статичен, поэтому при обратном порядке уровни, звёзды, экспертиза и
  // прокачка характеристик не меняли показанные ATK/DEF/SPD — игрок вкладывался,
  // а цифры стояли. Каталог остаётся фолбэком для полей, которых нет у сервера.
  const mergedCp = { ...catalogEntry?.combatProfile, ...hero.combatProfile };
  const combat = resolveCombatProfile({
    ...hero,
    // resolveCombatProfile берёт hero.maxHp раньше cp.hp — отдаём ему HP каталога.
    maxHp: mergedCp.hp ?? hero.maxHp,
    combatProfile: mergedCp,
  });
  const heroRole = String(hero.role || '').toLowerCase();
  const magePrimary = heroRole === 'mage' || heroRole === 'support'
    || ((Number(stats.int) || 0) + gearAdd.int) > ((Number(stats.str) || 0) + gearAdd.str) * 1.05;
  const combatStats = {
    str: combat.atk + Math.round(magePrimary ? gearAdd.int * 1.8 + gearAdd.str * 1.1 : gearAdd.str * 1.8 + gearAdd.int * 1.1),
    int: combat.int + gearAdd.int,
    // Защита = стойкость один к одному (2.0.21): вещь пишет «+N защиты», кладёт
    // их в стойкость — и ровно N видно в клетке. Смесь с точностью убрана и
    // здесь, иначе карточка снова разошлась бы с сервером.
    sta: combat.def + gearAdd.sta,
    agi: combat.spd + gearAdd.agi,
    // Сила крита приходит с сервера готовой (combatProfile.critDmg) — своей
    // копии формулы здесь нет намеренно, расхождение витрины и боя уже дважды
    // оборачивалось жалобами «купленные проценты ничего не дают».
    acc: combat.critDmg,
  };
  const displayMaxHp = combat.hp + (gearAdd.hp || 0);
  // Активная вкладка-страница нижней навигации.
  const [activeSection, setActiveSection] = useState('hero');

  const NAV_TABS = [
    { id: 'hero', img: uiAsset('/images/ui/hero-tab-hero.webp') },
    { id: 'expertise', img: uiAsset('/images/ui/hero-tab-expertise.webp') },
    { id: 'stars', img: uiAsset('/images/ui/hero-tab-stars.webp') },
    { id: 'skills', img: uiAsset('/images/ui/hero-tab-skills.webp') },
  ];

  return (
    <div
      className={`hdp hdp--${rarity}`}
      id="hero-section-hero"
      style={{
        '--hdp-rarity': rarityStyle.color,
        '--hdp-glow': rarityStyle.glow,
        '--hdp-stage-bg': `url("${HERO_DETAIL_BACKGROUND}")`,
      }}
    >
      {activeSection === 'hero' ? (
        <>
          {/* ── Верх: Lock слева, имя с эмблемой по центру, Reborn (кодекс) справа ── */}
          <header className="hdp-top">
            <div className="hdp-top-side">
              {/* Избранного пока нет — декоративная недоступная кнопка */}
              <button type="button" className="hdp-round" disabled title={t('heroDetail.favoriteSoon')} data-testid="hero-lock">
                <img src={uiAsset('/images/ui/hero-lock.webp')} alt="" aria-hidden className="hdp-round__img" />
              </button>
            </div>
            <h2 className="hdp-name">{heroDisplayName(t, hero)}</h2>
            <div className="hdp-top-side hdp-top-side--right">
              <button
                type="button"
                className="hdp-round"
                title={t('heroDetail.codex')}
                aria-label={t('heroDetail.codex')}
                data-testid="hero-codex-open"
                onClick={onCodex}
              >
                <img src={uiAsset('/images/ui/hero-codex.webp')} alt="" aria-hidden className="hdp-round__img" />
              </button>
            </div>
          </header>

          <div className="hdp-subrow">
            <div className="hdp-stars-lg">
              <StarRow stars={hero.stars} maxStars={hero.maxStars} />
            </div>
            {elementKey && (
              <span className="hdp-elem-badge" title={local.elementLabel}>
                <img
                  src={uiAsset(`/images/ui/element-${elementKey}.webp`)}
                  alt={local.elementLabel || elementKey}
                  className="hdp-elem-badge__img"
                />
              </span>
            )}
          </div>

          {/* ── Центр: 3 слота слева, фигура, 2 слота + закрытая ячейка справа ── */}
          <div className="hdp-stage">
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
                src={heroCardInsertSrc(hero)}
                alt={heroDisplayName(t, hero)}
                draggable={false}
                data-testid="hero-card-insert"
                onError={(e) => {
                  const img = e.target;
                  if (!img.dataset.fallback) {
                    img.dataset.fallback = 'battle';
                    img.src = heroBattleSpriteUrl(hero.templateId);
                    return;
                  }
                  if (img.dataset.fallback === 'battle') {
                    img.dataset.fallback = 'portrait';
                    img.src = portrait || heroPortraitUrl(hero.templateId);
                    return;
                  }
                  img.src = '/images/heroes/placeholder.png';
                }}
              />
            </div>
            <div className="hdp-slots hdp-slots--right">
              {DETAIL_RIGHT_SLOTS.map((slot) => (
                <DetailGearSlot key={slot} slot={slot} item={gear[slot] || null}
                  busy={gearBusySlot === slot} hint={!!gearHints[slot]} onClick={onGearSlot} />
              ))}
              <LockedGearSlot />
            </div>
          </div>

          {/* ── Мощь: стрелки prev/next по бокам бейджа ── */}
          <div className="hdp-power-row">
            {onPrev ? (
              <button
                type="button"
                className="hdp-arrow"
                onClick={onPrev}
                aria-label={t('heroDetail.prevHero')}
                data-testid="hero-prev"
              >‹</button>
            ) : <span className="hdp-arrow hdp-arrow--ghost" aria-hidden />}
            <p className="hdp-power" data-testid="hero-power-banner">
              <i className="hdp-power__corner hdp-power__corner--tl" aria-hidden />
              <i className="hdp-power__corner hdp-power__corner--tr" aria-hidden />
              <i className="hdp-power__corner hdp-power__corner--bl" aria-hidden />
              <i className="hdp-power__corner hdp-power__corner--br" aria-hidden />
              <span className="hdp-power__medal" aria-hidden>⚡</span>
              <b>{fmt(power)}</b>
            </p>
            {onNext ? (
              <button
                type="button"
                className="hdp-arrow"
                onClick={onNext}
                aria-label={t('heroDetail.nextHero')}
                data-testid="hero-next"
              >›</button>
            ) : <span className="hdp-arrow hdp-arrow--ghost" aria-hidden />}
          </div>

          {/* ── Панель: шапка → все статы → навыки → цена → кнопки ── */}
          <div className="hdp-panel">
            {/* 1. Шапка: редкость/звёзды | уровень | роль */}
            <div className="hdp-meta" data-testid="hero-meta">
              <span className="hdp-meta__cell hdp-meta__rating" style={{ color: rarityStyle.color }}>
                {t(`ui.rarity.${rarity}`)} {hero.stars}★
              </span>
              <span className="hdp-meta__cell">{t('common.lvlShort', { n: hero.level })}</span>
              {roleLabel && <span className="hdp-meta__cell">{roleLabel}</span>}
            </div>

            {/* 2. Боевые характеристики как в кодексе: ATK/INT/DEF/SPD/CRIT + HP.
                2.0.20 (жалоба владельца «не видно крит-шанса, только крит-урон»):
                шанс и сила крита — РАЗНЫЕ вещи, и качаются они по-разному.
                Раньше клетка была одна, и игрок не мог понять, что именно у него
                выросло. Шанс добавлен отдельной клеткой рядом. */}
            <div className="hdp-stats" data-testid="hero-stats">
              <span className="hdp-stat">
                <StatIcon icon={COMBAT_STAT_META.crit?.icon} />
                <b>{formatCombatStat('crit', combat.crit)}</b>
                <small>{COMBAT_STAT_META.crit?.label}</small>
              </span>
              {EXPERTISE_STAT_ORDER.map((k) => {
                // Значения тут БОЕВЫЕ (atk/int/def/spd/crit), поэтому и подписи
                // боевые. Раньше брались подписи экспертизы, и клетка «Защита»
                // выходила под ярлыком «Здоровье» — в карточке было два HP.
                const combatKey = EXPERTISE_TO_COMBAT[k];
                const meta = COMBAT_STAT_META[combatKey];
                return (
                  <span key={k} className="hdp-stat">
                    <StatIcon icon={meta?.icon} />
                    {/* Формат берём по БОЕВОМУ ключу: DEF рисуется как «−24%»
                        снижения урона, крит — силой удара в процентах. */}
                    <b>{formatCombatStat(combatKey, combatStats[k])}</b>
                    <small>{meta?.label}</small>
                  </span>
                );
              })}
              <span className="hdp-stat hdp-stat--hp">
                {/* Сердечко, а не ic_heal — у STA та же иконка, иначе дубль */}
                <StatIcon icon="❤️" />
                <b>{formatHeroHp(displayMaxHp)}</b>
                <small>{COMBAT_STAT_META.hp.label}</small>
              </span>
            </div>

            {/* 2а. Скорость атаки, точность, уклонение (2.1.x, просьба игроков).
                Числа — с сервера и уже со снаряжением (combatProfile). Уклонение
                зависит от точности врага: это шанс против среднего героя той же
                редкости и уровня. */}
            {(combat.atkSpd != null || combat.acc != null || combat.dodge != null) && (
              <div className="hdp-stats hdp-stats--extra" data-testid="hero-stats-extra">
                {['atkSpd', 'acc', 'dodge'].map((k) => (
                  <span key={k} className="hdp-stat">
                    <StatIcon icon={COMBAT_STAT_META[k].icon} />
                    <b>{formatCombatStat(k, combat[k])}</b>
                    <small>{COMBAT_STAT_META[k].label}</small>
                  </span>
                ))}
              </div>
            )}

            {/* 2б. Комплекты по цвету: 2+ предмета одного цвета и редкости
                   усиливают «свои» статы цвета (см. utils/gearSets). */}
            {gearSetRows.length > 0 && (
              <div className="hdp-sets" data-testid="hero-gear-sets">
                {gearSetRows.map((s) => (
                  <span
                    key={`${s.color}-${s.rarity}`}
                    className={`hdp-set hdp-set--${s.color} ${s.pct > 0 ? 'is-active' : ''}`}
                  >
                    <i className="hdp-set__dot" aria-hidden />
                    <b>{t(`gearSet.${s.color}`)} {s.pieces}/5</b>
                    {s.pct > 0
                      ? <small>+{s.pct}% {s.stats.map((k) => t(`gearSet.stat.${k}`)).join(' / ')}</small>
                      : <small>{t('gearSet.needMore', { pct: s.nextPct })}</small>}
                  </span>
                ))}
              </div>
            )}

            {/* 3. Ряд навыков: 4 иконки с уровнями, «A» — на суперударе. Супер —
                слот 3 (бой открывает его с 4-го раунда, combat/actions.js
                SUPER_SLOT); раньше значок висел на первом навыке (аудит). */}
            {skills.length > 0 && (
              <div className="hdp-skills" data-testid="hero-skills">
                {skills.slice(0, 4).map((s, i) => (
                  // Нажатие открывает сам навык (заказ владельца 2026-09-13) —
                  // то же окно, что в разделе «Навыки».
                  <button key={s.slot || i} type="button" className="hdp-skill"
                    onClick={() => setOpenSkillSlot(s.slot)} aria-label={t('skillModal.open')}>
                    <SkillIcon skill={s} locked={hero.level < (s.unlockLevel || 1)}
                      size="md" showLevel={s.level ?? 0} />
                    {s.slot === 3 && <span className="hdp-skill__ult" aria-hidden>A</span>}
                  </button>
                ))}
              </div>
            )}
            {openSkillSlot != null && (
              <HeroSkillModal
                hero={hero}
                skill={skills.find((s) => s.slot === openSkillSlot)}
                onSkillUp={onSkillUp}
                resources={resources}
                onClose={() => setOpenSkillSlot(null)}
              />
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

            {/* 5. Кнопки: Обновление — главная; Снять всё — вторичная */}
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
              {heroReset && (
                // Сброс уровней — рядом с прокачкой: игрок откатывает там же,
                // где вкладывал. Возврат считает сервер (hero.reset).
                <HeroResetButton
                  what="level"
                  refund={heroReset.refund}
                  onReset={heroReset.onReset}
                />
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
            </div>
          </div>
        </>
      ) : (
        /* ── Страницы вкладок: Мастерство / Старс / Скилы ── */
        <div className="hdp-page" data-testid={`hero-page-${activeSection}`}>
          <div className="hdp-page__head">
            <span className="hdp-page__name">{heroDisplayName(t, hero)}</span>
            <h3 className="hdp-page__title">{t(`heroDetail.nav.${activeSection}`)}</h3>
          </div>
          {pages?.[activeSection] || null}
        </div>
      )}

      {/* ── Нижняя навигация: назад + вкладки-страницы ── */}
      <nav className="hdp-nav">
        <button
          type="button"
          className="hdp-nav__btn hdp-nav__btn--back"
          onClick={onBack}
          data-testid="hero-back"
          aria-label={t('heroesUi.back')}
        >‹</button>
        {NAV_TABS.map(({ id, img }) => (
          <button
            key={id}
            type="button"
            className={`hdp-nav__btn${activeSection === id ? ' hdp-nav__btn--active' : ''}`}
            data-testid={`hero-nav-${id}`}
            aria-pressed={activeSection === id}
            onClick={() => setActiveSection(id)}
          >
            <img src={img} alt="" aria-hidden className="hdp-nav__img" />
            <small>{t(`heroDetail.nav.${id}`)}</small>
          </button>
        ))}
      </nav>
    </div>
  );
}
