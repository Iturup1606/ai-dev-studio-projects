import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { heroStarCount } from '../utils/heroStars';
import { createPortal } from 'react-dom';
import ElementIcon, { ElementBadge } from '../components/ElementIcon';
import { useI18n } from '../i18n';
import HeroFusionSheet from '../components/HeroFusionSheet';
import { api } from '../utils/api.js';
import { sceneBackgroundStyle } from '../constants/sceneBackgrounds';
import { assetUrl, uiAsset, buildingAsset, materialAsset, amuletAsset } from '../utils/imageAssets';
import { TAB_ICONS } from '../constants/tabIcons';
import NavIcon from '../components/NavIcon';
import ScrollRow from '../components/ScrollRow';
import SkillIcon from '../components/SkillIcon';
import ResourceIcon from '../components/ResourceIcon';
import EquipSprite from '../components/EquipSprite';
import GameButton from '../components/GameButton';
import LazyImg from '../components/LazyImg';
import StarRow from '../components/StarRow';
import ArenaHeroCard from '../components/ArenaHeroCard';
import { HelpButton, InfoTip, useInfo } from '../components/InfoTooltip';
import BattleTeamPowerPanel from '../components/BattleTeamPowerPanel';
import { HeroGearSheet, HERO_GEAR_SLOTS } from '../components/HeroCard';
import HeroDetailPage from '../components/HeroDetailPage';
import PvpSeasonPanel from '../components/PvpSeasonPanel';
import DisabledCtaHint, {
  pveFightDisabledReason,
  pvpFightDisabledReason,
  towerFightDisabledReason,
} from '../components/DisabledCtaHint';
import { resolveBackpackItemDisplay, legacyBackpackFromItems, CHEST_META, equipImageSrc } from '../utils/backpackItems';
import {
  HEROES_CATALOG, HERO_LOCAL, heroThumbSrc, heroCodexPortraitSrc, heroCardThumbSrc, heroArenaStanceSrc,
  heroCodexPortraitStyle, heroCodexFrameClass, catalogCodexFrameClass, normalizeHeroRarity, rarityFrameClass,
  resolveLordAvatar, resolveLordAvatarTemplateId, heroMissingAssetWarning, CLASS_SYNERGY,
} from '../data/heroesCatalog';
import {
  formatHeroHp, heroMaxHpDisplay, resolveCombatProfile, formatCombatStat, COMBAT_STAT_ORDER, COMBAT_STAT_META,
} from '../utils/heroDisplay';
import {
  skillStatChips, formatSkillStatsLine, skillNextLevelHint, skillTaxonomy,
  SKILL_MAX_LEVEL, SKILL_COOLDOWN_LEVEL, SKILL_SPLASH_LEVEL, SKILL_COOLDOWN2_LEVEL, SKILL_SPLASH2_LEVEL,
  skillDeadPerkCount, DEAD_PERK_DAMAGE_BONUS,
} from '../utils/skillStats';
import { heroSkillText } from '../utils/heroSkillText';
import { heroDisplayName } from '../utils/heroName';
import { gearCombatBonusForHero, combatBonusToStatDelta } from '../utils/gearBonus';
import WalletConnectChip from '../components/WalletConnectChip';
import BackpackModal from '../components/BackpackModal';
import HeroResetButton from '../components/HeroResetButton';
import PromoFreeResetButton from '../components/PromoFreeResetButton';
import {
  fmt,
  fmtIncPerSec,
  buildResourceRows,
  bossImageForFloor,
  floorPreviewImage,
  isLockedFloor,
  heroMatchesCodexFilter,
  WORLDS,
  PATH_POSITIONS,
  TOWER_VISIBLE_RANGE,
  PVE_FLOOR_VISIBLE,
  BOSS_FLOOR_IMAGES,
  CASTLE_BUILDINGS,
  MAP_W,
  MAP_H,
  CASTLE_ROOMS,
  SUMMON_COST,
  SUMMON_PITY_MAX,
  STAT_MAX,
  STAT_COLOR,
  HERO_CODEX_FILTERS,
  RARITY_STYLES,
  RARITY_LABEL,
  CDX_STAT_MAX,
  CDX_STAT_CLR,
  CDX_STAT_ICON,
  CDX_STAT_NAME,
  CASTLE_UPGRADES,
  DISPLAY_SLOTS,
  TREE_POSITIONS,
  layeredSceneBgStyle,
  RES_ICON_PATHS,
  RES_COST_LABELS,
  CODEX_FILTERS,
  CODEX_FILTER_GROUPS,
  ROLE_LABEL,
  findMissingSpendableResource,
  ownedHeroForCodex,
  RARITY_STARS,
  commanderUidOfSquad,
} from '../app/gameUiShared';

const BattleScene = lazy(() => import('../components/BattleScene'));

export function CodexDetail({ hero, onClose, owned = true }) {
  const { t } = useI18n();
  const rarity     = rarityFrameClass(hero.rarity || 'common');
  const starCount  = RARITY_STARS[rarity] || 3;
  const isMythic = rarity === 'mythic';
  const isLegendary = rarity === 'legendary' || isMythic;

  // Фазы анимации для легендарных / мифических:
  // 0=shake  1=flash  2=reveal  3=done
  const [phase, setPhase] = useState(isLegendary ? 0 : 3);

  useEffect(() => {
    if (!isLegendary) return;
    // вибрация устройства
    if (navigator.vibrate) navigator.vibrate(isMythic ? [100, 40, 100, 40, 160] : [80, 40, 80, 40, 120]);

    const t1 = setTimeout(() => setPhase(1), 600);   // shake → flash
    const t2 = setTimeout(() => setPhase(2), 1100);  // flash → reveal
    const t3 = setTimeout(() => setPhase(3), 1650);  // reveal → done
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [isLegendary, isMythic]);

  return (
    <div
      className={`codex-overlay ${isLegendary && phase < 3 ? 'codex-overlay-anim' : ''}`}
      onClick={phase >= 3 ? onClose : undefined}
    >
      {/* ── Легендарная / мифическая анимация: вспышка / частицы ── */}
      {isLegendary && phase === 1 && <div className={`legend-flash${isMythic ? ' legend-flash--mythic' : ''}`} />}
      {isLegendary && phase >= 1 && phase < 3 && (
        <div className={`legend-particles${isMythic ? ' legend-particles--mythic' : ''}`}>
          {Array.from({ length: isMythic ? 24 : 18 }, (_, i) => (
            <span key={i} className="legend-particle"
              style={{ '--angle': `${i * (360 / (isMythic ? 24 : 18))}deg`, '--delay': `${(i % 6) * 0.06}s` }} />
          ))}
        </div>
      )}

      <div
        className={[
          `codex-detail codex-detail-${rarity}`,
          isLegendary && phase === 0 ? 'codex-shake' : '',
          isLegendary && phase === 1 ? 'codex-whitein' : '',
          isLegendary && phase === 2 ? 'codex-emerge' : '',
        ].filter(Boolean).join(' ')}
        onClick={e => e.stopPropagation()}
      >
        <button className="codex-close" onClick={onClose}>✕</button>
        {phase >= 3 && (
          <div className="codex-help-anchor">
            <HelpButton helpId="hero.class_synergy" title={t('heroes.synergyTitle', { name: heroDisplayName(t, hero) })}>
              {(() => {
                const syn = CLASS_SYNERGY[hero.class] || null;
                if (!syn) return <p>{t('heroes.synergyEmpty')}</p>;
                return (
                  <>
                    {/* Одна роль — класс игры. Раньше рядом стояли «(Attacker)» и
                        «Боевая роль: Конница/Лучник» — внутренний стиль атакера,
                        которого игрок как класса не видит нигде. */}
                    <p><b>{t('heroes.synClass')}</b> {syn.classKey ? t(syn.classKey) : hero.class}</p>
                    <p><b>{t('heroes.synStrength')}</b> {syn.strengthKey ? t(syn.strengthKey) : syn.strength}</p>
                    {(syn.pairKeys || syn.pairsWith || []).length > 0 && (
                      <p><b>{t('heroes.synPairs')}</b> {(syn.pairKeys ? syn.pairKeys.map((k) => t(`synergy.class.${k}`)) : syn.pairsWith).join(', ')}</p>
                    )}
                    <p><b>{t('heroes.synTip')}</b> {syn.tipKey ? t(syn.tipKey) : syn.tip}</p>
                  </>
                );
              })()}
            </HelpButton>
          </div>
        )}

        {/* Полоса редкости */}
        {isLegendary && phase >= 2 && (
          <div className={`legend-tag${isMythic ? ' legend-tag--mythic' : ''}`}>
            <span>{isMythic ? '💎' : '⚡'}</span> {isMythic ? t('heroes.mythic') : t('heroes.legendary')} <span>{isMythic ? '💎' : '⚡'}</span>
          </div>
        )}

        <div className={`codex-dheader ${isLegendary && phase < 3 ? 'opacity-0' : ''}`}>
          <h3 className="codex-dname">{heroDisplayName(t, hero)}</h3>
          {!owned && phase >= 3 && (
            <p className="codex-unowned-hint">{t('heroes.notOwnedHint')}</p>
          )}
          <div className="codex-dstars">
            {(() => {
              // Правило общее с карточкой героя — см. utils/heroStars.js.
              const filledStars = owned ? heroStarCount(hero.stars) : 0;
              return [1, 2, 3, 4, 5].map((i) => (
                <span
                  key={i}
                  className={i <= filledStars ? 'cdx-star cdx-star-on' : 'cdx-star cdx-star-off'}
                  style={isLegendary && phase >= 3 ? { animationDelay: `${i * 0.1}s` } : {}}
                >★</span>
              ));
            })()}
          </div>
        </div>

        <div className="codex-portrait-row">
          <div style={{ width: 150, flex: '0 0 150px' }}>
            <ArenaHeroCard
              name={heroDisplayName(t, hero)}
              rarity={hero.rarity}
              portrait={`/images/battle-arena/heroes/${hero.templateId}/card.webp`}
              fallbackPortrait={heroCodexPortraitSrc(hero)}
              classLabel={(hero.classes && ROLE_LABEL[hero.classes[0]]) || hero.class}
              passiveIcon={hero.passive && hero.passive.icon}
              stars={hero.stars}
            />
          </div>
          <div className="codex-badges">
            {(hero.classes || []).map((r) => (
              <span key={r} className="cdx-badge cdx-badge-class">{ROLE_LABEL[r] || r}</span>
            ))}
            <span className={`cdx-badge cdx-rarity-${rarity}`}>✦ {t(`ui.rarity.${rarity}`)}</span>
          </div>
        </div>

        <div className="codex-stats">
          {(() => {
            const catalogCp = HEROES_CATALOG.find((c) => c.templateId === hero.templateId)?.combatProfile;
            const combat = resolveCombatProfile({ ...hero, combatProfile: { ...catalogCp, ...hero.combatProfile } });
            return COMBAT_STAT_ORDER.map((k) => {
              const meta = COMBAT_STAT_META[k];
              const v = combat[k] || 0;
              return (
                <div key={k} className={`cdx-stat-row${k === 'hp' ? ' cdx-stat-row--hp' : ''}`}>
                  <StatGlyph icon={meta.icon} className="cdx-stat-icon" />
                  <span className="cdx-stat-name">{meta.label}</span>
                  <div className="cdx-stat-track">
                    <div
                      className="cdx-stat-fill"
                      style={{
                        width: `${Math.min(100, Math.round((v / meta.max) * 100))}%`,
                        background: meta.color,
                      }}
                    />
                  </div>
                  <span className="cdx-stat-val" style={{ color: meta.color }}>
                    {formatCombatStat(k, v)}
                    {/* Рядом с числом защиты — сколько урона она реально
                        снимает: само число теперь работает в бою, но игроку
                        полезно видеть результат в процентах. */}
                    {k === 'def' && combat.mitigationPct > 0 && (
                      <small style={{ opacity: 0.75, marginLeft: 4 }}>−{combat.mitigationPct}%</small>
                    )}
                  </span>
                </div>
              );
            });
          })()}
        </div>

        <div className="codex-skill-desc">
          <p className="cdx-section">{t('heroes.skills')}</p>
          {(hero.skills || []).map((s,i) => (
            <div key={i} className={`cdx-sdesc-row ${s.unlockLevel>1?'cdx-sdesc-locked':''}`}>
              <SkillIcon skill={s} locked={s.unlockLevel > 1} size="md" className="cdx-sdesc-icon-wrap" />
              <div>
                <p className="cdx-sdesc-name">
                  {heroSkillText(s, 'name', t)}
                  {s.unlockLevel>1 && <span className="cdx-unlock"> {t('heroes.unlockLevelShort', { n: s.unlockLevel })}</span>}
                </p>
                <p className="cdx-sdesc-text">{heroSkillText(s, 'desc', t)}</p>
                <div className="skill-stat-chips" aria-label={t('heroes.skillParams')}>
                  {skillStatChips(s).map((chip) => (
                    <span
                      key={chip.key}
                      className={`skill-stat-chip skill-stat-chip--${chip.key}${chip.dim ? ' skill-stat-chip--dim' : ''}`}
                    >
                      <span aria-hidden>{chip.icon}</span> {chip.labelKey ? t(chip.labelKey, chip.labelParams) : chip.label}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ))}
          {(() => {
            const mythicTrait = hero.mythicTrait
              || HEROES_CATALOG.find((c) => c.templateId === hero.templateId)?.mythicTrait;
            if (!mythicTrait) return null;
            return (
            <div className="cdx-sdesc-row cdx-sdesc-row--mythic-trait">
              <span className="cdx-sdesc-icon-wrap" aria-hidden>💎</span>
              <div>
                <p className="cdx-sdesc-name">{t('heroes.mythicTrait', { name: mythicTrait.name })}</p>
                <p className="cdx-sdesc-text">{mythicTrait.desc}</p>
                {/* Правило редкости сменилось в 1.9.56: мифик равен легендарке
                    по характеристикам, а выделяется навыками — и глушит другого
                    мифика в том же отряде. Игрок обязан прочитать это там же,
                    где читает про черту, иначе правило выглядит как поломка. */}
                <p className="cdx-sdesc-text cdx-sdesc-text--rule">{t('heroes.mythicRule')}</p>
              </div>
            </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}

export function CodexCard({ hero, onClick, locked = false, selected = false, disabled = false, level }) {
  // Карточка героя — точь-в-точь battle-arena (рамка по редкости, карт-арт, тег
  // класса, иконка навыка, имя, звёзды). Данные — из каталога/инстанса игрока.
  const { t } = useI18n();
  return (
    <ArenaHeroCard
      name={heroDisplayName(t, hero)}
      rarity={hero.rarity}
      portrait={`/images/battle-arena/heroes/${hero.templateId}/card.webp`}
      fallbackPortrait={heroCodexPortraitSrc(hero)}
      classLabel={(hero.classes && ROLE_LABEL[hero.classes[0]]) || hero.class || hero.combatRole}
      passiveIcon={hero.passive && hero.passive.icon}
      level={level != null ? level : undefined}
      stars={hero.stars}
      selected={selected}
      locked={locked}
      onClick={() => { if (!disabled) onClick && onClick(hero); }}
    />
  );
}

// eslint-disable-next-line no-unused-vars
function CodexCardLegacy({ hero, onClick, locked = false, selected = false, disabled = false, level }) {
  const { t } = useI18n();
  const rarity    = rarityFrameClass(hero.rarity || 'common');
  const starCount = RARITY_STARS[rarity] || RARITY_STARS[normalizeHeroRarity(hero.rarity)] || 3;
  const portrait  = heroCodexPortraitSrc(hero);
  const portraitStyle = heroCodexPortraitStyle(hero.templateId);
  const isOwned = !locked && level != null;
  return (
    <button
      type="button"
      className={[
        `cdx-card cdx-card-${rarity} cdx-card--${hero.templateId}`,
        locked ? 'cdx-card--locked' : '',
        selected ? 'cdx-card--selected' : '',
        disabled ? 'cdx-card--disabled' : '',
      ].filter(Boolean).join(' ')}
      onClick={() => { if (!disabled) onClick?.(hero); }}
      disabled={disabled}
      aria-label={locked ? t('heroes.notOpenAria', { name: hero.name }) : hero.name}
    >
      <div className="cdx-card-img">
        {portrait ? (
          <LazyImg
            className={locked ? 'cdx-card-img__photo--locked' : ''}
            src={heroCardThumbSrc(hero)}
            alt={hero.name}
            style={portraitStyle}
            rootMargin="320px"
            onError={(e) => {
              const img = e.target;
              if (img.dataset.fallback) return;
              img.dataset.fallback = '1';
              heroMissingAssetWarning(hero.templateId, 'thumb');
              img.src = portrait || '/images/heroes/placeholder.png';
            }}
          />
        ) : (
          <span className="cdx-card-ph">{hero.element || '⚔️'}</span>
        )}
        {locked && <span className="cdx-card-locked-overlay" aria-hidden>🔒</span>}
        {/* Стихия — квадратиком справа сверху (1.9.44), чтобы её было видно в
            списке и не приходилось открывать карточку ради одного значка. */}
        <ElementBadge element={hero.elementKey} size={15} className="cdx-card-elem" />
        {/*
          Редкость СЛОВОМ (2.0.8). Раньше её кодировали только цвет рамки и
          число звёзд, и, набирая отряд, игрок должен был помнить наизусть, что
          фиолетовый — редкий, а красный — легендарный. Цвет остаётся, лента его
          расшифровывает; лежит поверх низа портрета, чтобы не растить карточку.
        */}
        <span className={`cdx-card-rarity cdx-card-rarity--${rarity}`}>
          {t(`ui.rarity.${normalizeHeroRarity(hero.rarity || 'common')}`)}
        </span>
      </div>
      <div className="cdx-card-foot">
        <p className="cdx-card-name">{hero.name}</p>
        <div className="cdx-card-stars">
          {isOwned ? (
            <StarRow stars={hero.stars} maxStars={hero.maxStars} />
          ) : (
            [1,2,3,4,5].map(i => <span key={i} className={i<=starCount?'cstar cstar-on':'cstar cstar-off'}>★</span>)
          )}
        </div>
        {level != null ? (
          <p className="cdx-card-role">{t('heroes.cardLevel', { level })} · ❤️ {formatHeroHp(heroMaxHpDisplay(hero))}</p>
        ) : locked ? (
          <p className="cdx-card-role cdx-card-role--locked">{t('heroes.notOpen')}</p>
        ) : (() => {
          const combat = resolveCombatProfile(hero);
          return (
            <p className="cdx-card-role">
              ❤️{formatCombatStat('hp', combat.hp)} · ⚔️{combat.atk} · 💥{formatCombatStat('critDmg', combat.critDmg)}
            </p>
          );
        })()}
      </div>
    </button>
  );
}

export function HeroCodex({ ownedTemplateIds = new Set() }) {
  const { t } = useI18n();
  const [filter, setFilter]     = useState('all');
  const [selected, setSelected] = useState(null);
  const list = HEROES_CATALOG.filter((h) => heroMatchesCodexFilter(h, filter));
  const ownedCount = HEROES_CATALOG.filter((h) => ownedTemplateIds.has(h.templateId)).length;
  return (
    <div className="codex-wrap">
      <div className="codex-title-row">
        <p className="codex-count" style={{margin:0}}>{t('heroes.codexCount', { owned: ownedCount, total: HEROES_CATALOG.length })}</p>
        <HelpButton helpId="tabs.codex" title={t('heroes.codexTitle')} />
      </div>
      {/* Ряды вместо одной длинной ленты (1.9.44): редкость и боевой класс
          (WIP 04.09: ряд стихий убран, классы — роли battle-arena). Раньше
          17 кнопок стояли подряд и до нужной надо было листать половину ряда. */}
      {CODEX_FILTER_GROUPS.map(({ group, labelKey }) => (
        <ScrollRow key={group} className="codex-filter-row codex-filter-row--grouped">
          <span className="codex-filter-row__label">{t(labelKey)}</span>
          {CODEX_FILTERS.filter((f) => f.group === group).map((f) => (
            <button
              key={f.key}
              type="button"
              className={`cdx-filter-btn ${filter === f.key ? 'cdx-filter-active' : ''}`}
              onClick={() => setFilter(f.key)}
            >
              {f.img && <NavIcon src={f.img} alt="" className="cdx-filter-icon" />}
              {f.element && <ElementIcon element={f.element} size={14} className="cdx-filter-icon" />}
              {f.labelKey ? t(f.labelKey) : f.label}
            </button>
          ))}
        </ScrollRow>
      ))}
      <div className="codex-grid">
        {list.map(h => (
          <CodexCard
            key={h.id}
            hero={h}
            locked={!ownedTemplateIds.has(h.templateId)}
            onClick={setSelected}
          />
        ))}
      </div>
      {selected && createPortal(
        <CodexDetail
          hero={selected}
          owned={ownedTemplateIds.has(selected.templateId)}
          onClose={() => setSelected(null)}
        />,
        document.body
      )}
    </div>
  );
}
// Рендер иконки стата: путь ('/images/…') → <img>, иначе эмодзи-текст.
export function StatGlyph({ icon, className = '' }) {
  if (!icon) return null;
  if (typeof icon === 'string' && icon.startsWith('/')) {
    return <img src={icon} alt="" aria-hidden className={`stat-glyph-img ${className}`} />;
  }
  return <span className={className} aria-hidden>{icon}</span>;
}

export function StatBar({ label, value, max, color, statKey, showHelp = true, displayValue, icon }) {
  const num = typeof value === 'number' ? value : parseFloat(value) || 0;
  const pct = Math.min(100, Math.round((num / max) * 100));
  return (
    <div className="stat-bar-row">
      {icon && <StatGlyph icon={icon} className="stat-bar-icon" />}
      <span className="stat-bar-label">{label}</span>
      {showHelp && statKey && <InfoTip helpId={`hero.stat.${statKey}`} title={label} size="sm" className="stat-bar-info" />}
      <div className="stat-bar-track">
        <div className="stat-bar-fill" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span className="stat-bar-value" style={{ color }}>{displayValue != null ? displayValue : value}</span>
    </div>
  );
}

/**
 * Раздел «Звёзды» карточки героя.
 *
 * 2.0.21: старая панель со слотами карт убрана — звезда теперь стоит и карт, и
 * живых героев, а выбирать жертв в узкой полоске слотов невозможно. Кнопка
 * открывает полноценное окно (HeroFusionSheet), где видно и то, и другое.
 */
export function StarUpSection({ hero, heroDust, crystals = 0, onStarUp, backpackCount, userId, onUserUpdate }) {
  const { t } = useI18n();

  // Хуков ниже нет — ранний return на максимуме звёзд безопасен. Раньше тут
  // жили мёртвые fusionOpen/confirm: состояние нигде не рендерилось, а его
  // useEffect стоял ПОСЛЕ этого return и ронял вкладку с «Rendered fewer
  // hooks than expected» при достижении maxStars.
  if (hero.stars >= hero.maxStars) {
    return <p className="empty-text" style={{margin:'0 0 14px'}}>{t('heroes.maxStars')}</p>;
  }
  const isCommonOrRare = hero.maxStars <= 5;
  // Карты нужны и в новой системе — их число показывает строка над кнопкой.
  // Сколько именно и кого ещё отдать, считает и проверяет сервер: в окне
  // слияния эти правила живут в одном месте, а не дублируются здесь.
  const needCards = hero.stars;
  const haveCards = backpackCount || 0;
  const canFuse = haveCards >= needCards;

  return (
    <div className="star-up-wrap">
      {/* 2.0.21: содержимое слияния показывается СРАЗУ — игрок открыл вкладку
          «Звёзды» именно за этим, и лишнее нажатие «Слияние» его только
          задерживало. Строка над окном оставлена как краткая сводка. */}
      <div className="star-up-card">
        <div className="star-up-left">
          <span className="star-up-icon">🧩</span>
          <div>
            <p className="star-up-title">{t('heroes.fusionTitle', { have: haveCards, need: needCards })}</p>
            <p className="star-up-sub">{t('heroes.fusionNext', { from: hero.stars, to: hero.stars + 1 })}</p>
          </div>
        </div>
      </div>
      <HeroFusionSheet
        inline
        userId={userId}
        hero={hero}
        onUserUpdate={onUserUpdate}
      />
    </div>
  );
}

export function HeroSkillsSection({ hero, skills, onSkillUp, resources, onHeroReset }) {
  const { t } = useI18n();
  const [expandedSlot, setExpandedSlot] = useState(null);
  const skillCosts = hero.progression?.skillCosts || {};

  return (
    <div className="skills-list">
      {skills.map((s) => {
        const locked = hero.level < s.unlockLevel;
        const expanded = expandedSlot === s.slot;
        const heroRole = String(hero.combatRole || hero.role || '').toLowerCase();
        const chips = skillStatChips(s, { role: heroRole });
        // Текст навыка — через i18n (nameKey/descKey из конфига), иконка и
        // поведение по-прежнему считаются от английских s.name/s.desc.
        const descText = heroSkillText(s, 'desc', t);
        const preview = locked
          ? t('heroes.skillUnlockAt', { n: s.unlockLevel })
          : descText.length > 72 && !expanded
            ? `${descText.slice(0, 72)}…`
            : descText;

        return (
          <div
            key={s.slot}
            className={`skill-card ${locked ? 'skill-card-locked' : ''} ${expanded ? 'skill-card--expanded' : ''}`}
          >
            <button
              type="button"
              className="skill-card__main"
              onClick={() => setExpandedSlot((prev) => (prev === s.slot ? null : s.slot))}
              aria-expanded={expanded}
            >
              <SkillIcon skill={s} locked={locked} size="lg" className="skill-card-icon-wrap" />
              <div className="skill-card-info">
                <p className="skill-name">{heroSkillText(s, 'name', t)}</p>
                {/* Паспорт навыка: тип · школа · цель. Без него умения читались
                    одинаково — «Наносит N% урона», и только число разное
                    (жалоба «все навыки как будто одинаковые»). */}
                {(() => {
                  const tax = skillTaxonomy(s, { role: heroRole });
                  return (
                    <div className="skill-tax" aria-label={t('heroes.skillPassport')}>
                      <span className={`skill-tax__badge skill-tax__badge--${tax.type}`}>{t(`skillTax.type.${tax.type}`)}</span>
                      <span className={`skill-tax__badge skill-tax__badge--school skill-tax__badge--${tax.school}`}>{t(`skillTax.school.${tax.school}`)}</span>
                      <span className="skill-tax__badge skill-tax__badge--target">{t(`skillTax.target.${tax.target}`)}</span>
                    </div>
                  );
                })()}
                <p className={`skill-sub ${expanded ? 'skill-sub--full' : ''}`}>
                  {expanded && !locked ? descText : preview}
                </p>
                {!locked && (
                  <div className="skill-stat-chips skill-stat-chips--compact" aria-label={t('heroes.skillParams')}>
                    {chips.map((chip) => (
                      <span
                        key={chip.key}
                        className={`skill-stat-chip skill-stat-chip--${chip.key}${chip.dim ? ' skill-stat-chip--dim' : ''}`}
                      >
                        <span aria-hidden>{chip.icon}</span> {chip.labelKey ? t(chip.labelKey, chip.labelParams) : chip.label}
                      </span>
                    ))}
                  </div>
                )}
                {expanded && !locked && (() => {
                  // Превью роста навыка: что даст каждый уровень 1–5 ДО апгрейда.
                  // Числа считает skillStatChips с подменённым level — формулы
                  // здесь не дублируются. Перки 3 (КД −1) и 5 (вторая цель) —
                  // константы из skillStats.js, зеркала боевого движка.
                  const curLevel = Math.max(0, Number(s.level) || 0);
                  const maxed = curLevel >= SKILL_MAX_LEVEL;
                  return (
                    <div className="skill-levels" aria-label={t('heroes.skillLevelsTitle')}>
                      <p className="skill-levels__title">{t('heroes.skillLevelsTitle')}</p>
                      {Array.from({ length: SKILL_MAX_LEVEL }, (_, i) => i + 1).map((lv) => {
                        const lvChips = skillStatChips({ ...s, level: lv }, { role: heroRole, perLevel: true });
                        const isCurrent = curLevel === lv;
                        const isNext = !maxed && lv === curLevel + 1;
                        // Перк этого уровня не может сработать на навыке (КД уже 2 или
                        // навык и так бьёт всех) — уровень платит +10% урона (2.1.x).
                        const deadHere = skillDeadPerkCount({ ...s, level: lv }) > skillDeadPerkCount({ ...s, level: lv - 1 });
                        return (
                          <div
                            key={lv}
                            className={`skill-levels__row${isCurrent ? ' skill-levels__row--current' : ''}${isNext ? ' skill-levels__row--next' : ''}`}
                          >
                            <div className="skill-levels__head">
                              <span className="skill-levels__lvl">{t('heroes.skillLevelRow', { n: lv })}</span>
                              {deadHere && (
                                <span className="skill-levels__badge skill-levels__badge--perk">
                                  {t('heroes.skillPerkDmgBonus', { n: Math.round(DEAD_PERK_DAMAGE_BONUS * 100) })}
                                </span>
                              )}
                              {!deadHere && lv === SKILL_COOLDOWN_LEVEL && (() => {
                                // Бейдж согласован с чипом КД: показываем базовый КД → КД после
                                // перка (−1 ход в боевом движке), а не голую дельту.
                                const baseCd = Math.max(0, Math.round(Number(s.cooldown) || 0));
                                return (
                                  <span className="skill-levels__badge skill-levels__badge--perk">
                                    {t('heroes.skillPerkCooldown', { from: baseCd, to: Math.max(0, baseCd - 1) })}
                                  </span>
                                );
                              })()}
                              {!deadHere && lv === SKILL_SPLASH_LEVEL && (
                                <span className="skill-levels__badge skill-levels__badge--perk">{t('heroes.skillPerkSplash')}</span>
                              )}
                              {!deadHere && lv === SKILL_COOLDOWN2_LEVEL && (() => {
                                // Второе укорочение КД: движок режет ещё ход, но не ниже 2 раундов.
                                const baseCd = Math.max(0, Math.round(Number(s.cooldown) || 0));
                                return (
                                  <span className="skill-levels__badge skill-levels__badge--perk">
                                    {t('heroes.skillPerkCooldown', { from: Math.max(2, baseCd - 1), to: Math.max(2, baseCd - 2) })}
                                  </span>
                                );
                              })()}
                              {!deadHere && lv === SKILL_SPLASH2_LEVEL && (
                                <span className="skill-levels__badge skill-levels__badge--perk">{t('heroes.skillPerkThirdTarget')}</span>
                              )}
                              {isCurrent && (
                                <span className="skill-levels__badge skill-levels__badge--current">{t('heroes.skillLevelCurrent')}</span>
                              )}
                              {isNext && (
                                <span className="skill-levels__badge skill-levels__badge--next">{t('heroes.skillLevelNext')}</span>
                              )}
                            </div>
                            <div className="skill-stat-chips skill-stat-chips--compact skill-levels__chips">
                              {lvChips.map((chip) => (
                                <span
                                  key={chip.key}
                                  className={`skill-stat-chip skill-stat-chip--${chip.key}${chip.dim ? ' skill-stat-chip--dim' : ''}`}
                                >
                                  <span aria-hidden>{chip.icon}</span> {chip.labelKey ? t(chip.labelKey, chip.labelParams) : chip.label}
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                      {maxed && (
                        <p className="skill-levels__maxed">{t('heroes.skillLevelsMaxed')}</p>
                      )}
                    </div>
                  );
                })()}
                {!locked && descText.length > 72 && (
                  <span className="skill-card__hint">{expanded ? t('heroes.collapse') : t('heroes.expandHint')}</span>
                )}
              </div>
            </button>
            {!locked && (() => {
              const opt = skillCosts[s.slot] || {};
              // Потолок берём из SKILL_MAX_LEVEL, а не числом (2.1.x, жалоба
              // владельца «навыки прокачиваются только до 5 уровня»): здесь
              // стояла пятёрка, оставшаяся от старой шкалы. Сервер и шкала
              // урона давно считают до десяти (economy MAX_SKILL_LEVEL = 10,
              // ступени 6/8/10 добавлены вместе с подъёмом потолка), а кнопка
              // гасла на пятом — купленные ступени были недостижимы.
              const maxed = opt.maxed || (s.level ?? 0) >= SKILL_MAX_LEVEL;
              const cost = opt.crystals ?? null;
              const canAfford = cost == null || (resources?.crystals ?? 0) >= cost;
              return (
                <button
                  type="button"
                  className={`btn btn-small skill-card__upgrade${maxed ? ' skill-card__upgrade--max' : (!canAfford ? ' skill-card__upgrade--poor' : '')}`}
                  onClick={(e) => { e.stopPropagation(); if (!maxed && canAfford) onSkillUp(hero.uid, s.slot); }}
                  disabled={maxed || !canAfford}
                >
                  <span className="skill-card__upgrade-lvl">
                    {maxed ? `${t('common.max')} · ${s.level ?? SKILL_MAX_LEVEL}` : t('heroes.skillLevelArrow', { n: s.level ?? 0 })}
                  </span>
                  {/* Что именно даст следующий уровень — иначе игрок платит
                      алмазы вслепую и не видит, за что. Для чистого контроля
                      длительности (стан/молчание) — прирост в ходах, а не
                      процент силы, которого у такого навыка нет (1.9.60). */}
                  {!maxed && (() => {
                    // 1.9.73 (жалоба игрока: «прокачал навыки за 60К, разницы
                    // не видно»): сначала показываем КОНКРЕТНЫЕ числа урона
                    // или лечения — их считает сервер (effDamagePct /
                    // nextDamagePct). Абстрактное «+8%» остаётся фолбэком для
                    // навыков без урона и хила — контроля.
                    const from = Number(s.effDamagePct) || Number(s.effHealPct) || 0;
                    const to = Number(s.nextDamagePct) || Number(s.nextHealPct) || 0;
                    if (from > 0 && to > from) {
                      return (
                        <span className="skill-card__upgrade-gain">
                          {t('heroes.skillGainValue', { from, to })}
                        </span>
                      );
                    }
                    const hint = skillNextLevelHint(s);
                    if (!hint) return null;
                    return (
                      <span className="skill-card__upgrade-gain">
                        {hint.kind === 'turns'
                          ? t('heroes.skillGainTurns', { n: hint.n })
                          : t('heroes.skillGain', { n: hint.n })}
                      </span>
                    );
                  })()}
                  {!maxed && cost != null && (
                    <span className="skill-card__upgrade-cost">
                      <img src={RES_ICON_PATHS.crystals} alt="" className="hero-cost-icon" /> {fmt(cost)}
                    </span>
                  )}
                </button>
              );
            })()}
          </div>
        );
      })}
      {onHeroReset && (
        // Сброс навыков: возвращает 75% алмазов. Нужен, чтобы прокачанного
        // героя можно было привести к «чистому» виду и выставить на рынок.
        <HeroResetButton
          what="skills"
          refund={hero.reset?.skills?.refund}
          onReset={(what) => onHeroReset(hero.uid, what)}
        />
      )}
    </div>
  );
}

// Прокачка характеристик (statLevels) — метаданные синхронно с backend/hero-stats.js:
// сервер отдаёт уровни/бонусы/цены в hero.statUpgrades, здесь только иконки и тип бонуса.
// 1.9.16: экспертиза (Атака/Интеллект/Здоровье/Скорость/Крит) слита сюда —
// в списке больше нет двух строк про одно и то же. Порядок = backend STAT_KEYS.
const STAT_UPGRADE_ORDER = ['attack', 'health', 'defense', 'intellect', 'attackSpeed', 'critChance', 'critDamage'];
const STAT_UPGRADE_MAX = 50;
// 1.9.16: вместо эмодзи — игровые иконки статусов (те же, что в бою), эмодзи
// на разных телефонах рисовались по-своему и выглядели чужеродно в списке.
const STAT_UPGRADE_META = {
  attack: { icon: '/images/vfx/effects/ic_atk_up.webp', pct: false },
  health: { icon: '/images/ui/misc/icon-heart.webp', pct: false },
  defense: { icon: '/images/vfx/effects/ic_def_up.webp', pct: true },
  intellect: { icon: '/images/materials/magic_essence.webp', pct: false },
  attackSpeed: { icon: '/images/vfx/effects/ic_spd_up.webp', pct: true },
  critChance: { icon: '/images/vfx/effects/ic_crit_up.webp', pct: true },
  critDamage: { icon: '/images/vfx/effects/fx_crit.webp', pct: true },
};

/**
 * Характеристики героя — ОДИН список (1.9.16).
 *
 * Раньше здесь было две лестницы: «экспертиза» (0/10, за золото и ресурсы) и
 * «характеристики» (1/50), причём Атака, Здоровье, Скорость и Крит качались в
 * обеих. Осталась одна; очки экспертизы перенесены сервером (одно очко = два
 * уровня), поэтому ничего не потеряно.
 */
export function ExpertiseSection({ hero, resources, onStatUpgrade, onHeroReset, promoReset }) {
  const { t } = useI18n();
  const [statMsg, setStatMsg] = useState('');
  const [statBusy, setStatBusy] = useState(null);

  async function handleStatUpgrade(stat) {
    if (!onStatUpgrade) return;
    setStatBusy(stat);
    setStatMsg('');
    try {
      await onStatUpgrade(hero.uid, stat);
    } catch (e) {
      const missing = e.meta?.missing;
      if (missing) {
        const parts = Object.entries(missing).map(([k, v]) => `${Math.ceil(v)} ${RES_COST_LABELS[k] ? t(`resCost.${k}`) : k}`);
        setStatMsg(t('heroes.notEnough', { parts: parts.join(', ') }));
      } else {
        setStatMsg(e.message || t('heroes.upgradeFailed'));
      }
      setTimeout(() => setStatMsg(''), 2800);
    } finally {
      setStatBusy(null);
    }
  }

  // Список приходит с сервером (statUpgrades). Пока его нет — показываем рамку
  // с подписью, а не пустоту: иначе вкладка выглядит сломанной.
  if (!hero.statUpgrades) {
    return (
      <div className="expertise-wrap">
        <p className="expertise-intro">{t('heroes.statUpgradesIntro', { max: STAT_UPGRADE_MAX })}</p>
        <p className="expertise-wrap__warn">{t('common.loading')}</p>
      </div>
    );
  }

  return (
    <div className="expertise-wrap">
      <p className="expertise-intro">{t('heroes.statUpgradesIntro', { max: STAT_UPGRADE_MAX })}</p>
      {statMsg && <p className="expertise-wrap__warn">{statMsg}</p>}
      <div className="hero-stat-upgrades" data-testid="hero-stat-upgrades">
        <div className="expertise-grid">
          {STAT_UPGRADE_ORDER.map((key) => {
            const meta = STAT_UPGRADE_META[key];
            const up = hero.statUpgrades[key];
            if (!up || !meta) return null;
            const maxed = !!up.maxed;
            const cost = maxed ? null : up.upgradeCost;
            const missing = cost ? findMissingSpendableResource(resources, cost) : null;
            const canAfford = cost && !missing;
            const bonusText = (v) => `+${v}${meta.pct ? '%' : ''}`;
            return (
              <div key={key} className={`expertise-row ${maxed ? 'expertise-row--maxed' : ''}`} data-testid={`stat-upgrade-${key}`}>
                <StatGlyph icon={meta.icon} className="expertise-icon" />
                <div className="expertise-row__body">
                  <span className="expertise-label">{t(`statUpgrade.${key}`)}</span>
                  <span className="expertise-points">
                    {up.level}/{STAT_UPGRADE_MAX} · {bonusText(up.bonus)}{up.nextBonus != null ? ` → ${bonusText(up.nextBonus)}` : ''}
                  </span>
                  {!maxed && cost && (
                    <span className={`expertise-cost ${canAfford ? '' : 'expertise-cost--low'}`}>
                      {Object.entries(cost).map(([k, v]) => (
                        <span key={k} className="expertise-cost__item">
                          <ResourceIcon type={k} size="xs" className="expertise-cost__icon" />
                          {fmt(v)}
                        </span>
                      ))}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="expertise-plus"
                  disabled={maxed || !canAfford || statBusy === key}
                  onClick={() => handleStatUpgrade(key)}
                  data-testid={`stat-upgrade-btn-${key}`}
                >
                  {maxed ? 'MAX' : statBusy === key ? '…' : '＋'}
                </button>
              </div>
            );
          })}
        </div>
        {onHeroReset && (
          // Сброс улучшений: 75% алмазов обратно. Легаси-экспертиза обнуляется
          // вместе с ними — иначе сервер влил бы её обратно при чтении профиля.
          <HeroResetButton
            what="stats"
            refund={hero.reset?.statLevels?.refund}
            onReset={(what) => onHeroReset(hero.uid, what)}
          />
        )}
        {promoReset?.promo?.active && promoReset.promo.left > 0 && (
          // Акция: бесплатный сброс навыков И экспертизы с полным возвратом 💎.
          // Попытки — на игрока (user.promos), не на героя; после окна акции
          // кнопка скрыта, остаток сгорает.
          <PromoFreeResetButton
            left={promoReset.promo.left}
            disabled={!(hero.skills || []).some((s) => Number(s?.level) > 0)
              && Object.values(hero.statLevels || {}).every((v) => !v || v <= 1)}
            onReset={() => promoReset.onReset(hero.uid)}
          />
        )}
      </div>
    </div>
  );
}

export function CodexHeroSlotLocked({ hero }) {
  const { t } = useI18n();
  const frameClass = catalogCodexFrameClass(hero);
  return (
    <div className={`codex-hero-slot codex-hero-slot--locked codex-hero-slot--${frameClass}`} aria-hidden>
      <div className="codex-hero-slot__frame-wrap">
        <div className="codex-hero-slot__tab codex-hero-slot__tab--top" aria-hidden />
        <div className="codex-hero-slot__portrait codex-hero-slot__portrait--silhouette">
          <span className="codex-hero-slot__unknown">???</span>
        </div>
        <div className="codex-hero-slot__tab codex-hero-slot__tab--bottom" aria-hidden />
      </div>
      <div className="codex-hero-slot__footer">
        <span className="codex-hero-slot__name">{t('heroes.notOpen')}</span>
      </div>
    </div>
  );
}

export function CodexHeroSlot({ hero, onClick, selected, disabled }) {
  // Слот выбора отряда — карточка с рамкой точь-в-точь battle-arena.
  const { t } = useI18n();
  const cat = HEROES_CATALOG.find((c) => c.templateId === hero.templateId) || {};
  return (
    <div className={disabled ? 'codex-hero-slot--disabled' : ''} style={disabled ? { opacity: 0.5, pointerEvents: 'none' } : undefined}>
      <ArenaHeroCard
        name={heroDisplayName(t, hero)}
        rarity={hero.rarity || cat.rarity}
        portrait={`/images/battle-arena/heroes/${hero.templateId}/card.webp`}
        fallbackPortrait={heroCodexPortraitSrc(hero)}
        classLabel={cat.class || cat.combatRole}
        passiveIcon={cat.passive && cat.passive.icon}
        level={hero.level}
        stars={hero.stars}
        selected={selected}
        onClick={disabled ? undefined : onClick}
      />
    </div>
  );
}

/** Порядок редкостей в списке героев: от самых редких к обычным. */
const RARITY_RANK = { mythic: 0, legendary: 1, epic: 2, rare: 3, uncommon: 4, common: 5 };

export default function HeroesTab({
  heroes: heroesProp, onLevelUp, onSkillUp, onStatUpgrade, onHeroReset, onPromoFreeReset, promos,
  heroDust, onStarUp, backpack, backpackItems, onFuse, onDestroy, resources,
  battleTeam, onTeamToggle, squads: squadsProp, onSquadsUpdate, squadPowers, research,
  userId, equipmentCatalog, equipmentRolls, forgeLevels, onUserUpdate,
}) {
  const { t } = useI18n();
  const heroes = heroesProp || [];
  const teamSet = useMemo(() => new Set(battleTeam || []), [battleTeam]);
  const teamFull = (battleTeam || []).length >= 3;
  // Три отряда по 3. Отряд 1 — боевой; герой стоит только в одном отряде.
  /**
   * Отряды как ТРИ СЛОТА (1.9.88), а не списки.
   *
   * Позиция значит строй: слот 0 — передний, он принимает удары. Пустое место
   * хранится как null и остаётся на месте, иначе снятие танка двигало мага под
   * удар. Форму нормализуем один раз здесь, чтобы ниже не проверять длину.
   */
  const squads = useMemo(() => {
    const pad = (list) => {
      const out = [];
      for (let i = 0; i < 3; i += 1) out.push((Array.isArray(list) ? list[i] : null) || null);
      return out;
    };
    if (Array.isArray(squadsProp) && squadsProp.length === 3) return squadsProp.map(pad);
    return [pad(battleTeam), pad([]), pad([])];
  }, [squadsProp, battleTeam]);
  /** Сколько героев в отряде — дырки не считаются. */
  const squadCount = (i) => (squads[i] || []).filter(Boolean).length;
  // Роль героя по uid (combatRole из профиля или каталога) — для метки командира.
  const roleByUid = useCallback((uid) => {
    const hero = heroes.find((x) => x.uid === uid);
    if (!hero) return '';
    const cat = HEROES_CATALOG.find((c) => c.templateId === hero.templateId) || {};
    return String(hero.combatRole || cat.combatRole || hero.role || '').toLowerCase();
  }, [heroes]);
  /** uid командира отряда (зеркало backend/commander.js). */
  const squadCommanderUid = useCallback((slots) => commanderUidOfSquad(slots, roleByUid), [roleByUid]);
  const [selSquad, setSelSquad] = useState(0);          // в какой отряд ставим героев
  const [activateBusy, setActivateBusy] = useState(false);
  const [activateError, setActivateError] = useState('');

  // Сделать выбранный отряд боевым. Сервер меняет отряды местами и сам
  // проверяет шахту: состав, который копает, переключать нельзя.
  const activateSelectedSquad = useCallback(async () => {
    if (activateBusy || selSquad === 0) return;
    setActivateBusy(true);
    setActivateError('');
    try {
      const data = await api('/api/hero/squads/activate', { userId, index: selSquad });
      if (data?.user) onUserUpdate?.(data.user);
      setSelSquad(0);
    } catch (e) {
      // Частый и ожидаемый отказ — отряд на шахте; сервер объясняет причину.
      setActivateError(e?.message || t('heroes.activateError'));
    }
    setActivateBusy(false);
  }, [activateBusy, selSquad, userId, onUserUpdate, t]);
  const [squadsCollapsed, setSquadsCollapsed] = useState(true); // по умолчанию свёрнуто
  const squadOf = (uid) => squads.findIndex((sq) => (sq || []).includes(uid));
  /** Общая стихия отряда i — есть, только если все трое одной стихии. */
  const squadElementOf = (i) => {
    const uids = squads[i] || [];
    if (uids.length < 3) return null;
    const els = uids.map((uid) => heroes.find((h) => h.uid === uid)?.elementKey).filter(Boolean);
    return els.length === 3 && els.every((e) => e === els[0]) ? els[0] : null;
  };
  // Слот, в который ставим героя из окна выбора: {squad, slot}. Клик по
  // конкретному пустому месту должен ставить именно туда, а не «куда влезет».
  const [pickerFor, setPickerFor] = useState(null);
  /** Убрать героя отовсюду, НЕ сдвигая соседей: его слот становится дыркой. */
  const withoutHero = (uid) => squads.map((sq) => sq.map((id) => (id === uid ? null : id)));
  const assignHeroToSlot = (uid, target, slot = null) => {
    if (!onSquadsUpdate) return;
    const next = withoutHero(uid);
    // Слот не указан (кнопка «В отряд N» на карточке) — берём первый свободный.
    const at = slot != null && !next[target][slot] ? slot : next[target].findIndex((x) => !x);
    if (at < 0) return; // все три места заняты
    next[target][at] = uid;
    onSquadsUpdate(next);
  };
  const assignHero = (uid) => {
    if (!onSquadsUpdate) { onTeamToggle(uid); return; }
    if (squadOf(uid) >= 0) { onSquadsUpdate(withoutHero(uid)); return; }
    assignHeroToSlot(uid, selSquad);
  };

  const [active, setActive] = useState(null);
  const [previewHero, setPreviewHero] = useState(null);
  const [showBackpack, setShowBackpack] = useState(false);
  const [filter, setFilter] = useState('all');
  const [showFullCollection, setShowFullCollection] = useState(false);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('default'); // default | level | stars | name
  const ownedByTemplate = useMemo(() => {
    const map = new Map();
    (heroes || []).forEach((h) => map.set(h.templateId, h));
    return map;
  }, [heroes]);
  const cardBackpack = backpack || legacyBackpackFromItems(backpackItems);
  const cardSlotsUsed = Object.values(cardBackpack || {}).filter((c) => c > 0).length;
  const teamOrder = useMemo(() => {
    const map = new Map();
    (battleTeam || []).forEach((uid, idx) => map.set(uid, idx));
    return map;
  }, [battleTeam]);
  const squadHeroes = useMemo(
    () => (battleTeam || []).map((uid) => heroes.find((h) => h.uid === uid)).filter(Boolean),
    [battleTeam, heroes],
  );
  // "Можно улучшить" — у героя хватает золота на левелап (быстрый ориентир для метки).
  const canUpgrade = (owned) => {
    if (!owned || owned.level >= 50) return false;
    const cost = owned.progression?.levelUpCost;
    return cost != null && (resources?.gold ?? 0) >= cost;
  };

  /**
   * «Есть дубли на звезду» (2.0.9, просьба игрока: «было бы здорово видеть в
   * списке героев, к которым из них есть повторные карты и можно улучшить
   * звёзды»).
   *
   * Карты копятся в рюкзаке молча, и узнать, на кого их уже хватает, можно было
   * только открыв каждого героя по очереди — а героев в списке полсотни.
   *
   * Считаем ровно то же, что проверит сервер при слиянии: нужно stars+1 карт
   * того же шаблона (fusionCardsNeeded в backend/server.js:3381), и звёзды не
   * должны быть на максимуме. Пыль для эпиков+ здесь НЕ учитываем намеренно:
   * метка отвечает на вопрос «есть ли дубли», а не «хватит ли всего сразу», —
   * иначе она гасла бы при пустой пыли и игрок не знал бы, что карты уже есть.
   */
  const starCardsReady = (owned) => {
    if (!owned || owned.stars >= owned.maxStars) return false;
    const have = Number(cardBackpack?.[owned.templateId] || 0);
    return have >= owned.stars + 1;
  };
  const searchQuery = search.trim().toLowerCase();
  const catalogList = HEROES_CATALOG.filter((catalogHero) => (
    heroMatchesCodexFilter(catalogHero, filter)
    && (showFullCollection || ownedByTemplate.has(catalogHero.templateId))
    // Поиск — и по имени на языке игрока, и по каноническому английскому.
    && (!searchQuery
      || String(catalogHero.name || '').toLowerCase().includes(searchQuery)
      || heroDisplayName(t, catalogHero).toLowerCase().includes(searchQuery))
  )).slice().sort((a, b) => {
    const ownedA = ownedByTemplate.get(a.templateId);
    const ownedB = ownedByTemplate.get(b.templateId);
    if (sortBy === 'name') return heroDisplayName(t, a).localeCompare(heroDisplayName(t, b));
    if (sortBy === 'level') return (ownedB?.level || 0) - (ownedA?.level || 0);
    if (sortBy === 'stars') return (ownedB?.stars || 0) - (ownedA?.stars || 0);
    // default: selected squad heroes pinned to the top in their battleTeam slot order;
    // everyone else — по редкости, от мификов к обычным.
    const orderA = ownedA && teamOrder.has(ownedA.uid) ? teamOrder.get(ownedA.uid) : Infinity;
    const orderB = ownedB && teamOrder.has(ownedB.uid) ? teamOrder.get(ownedB.uid) : Infinity;
    if (orderA !== orderB) return orderA - orderB;
    // 2.0.20 (жалоба игрока: «легендарный Sanguine стоит в ряду эпиков»).
    // Раньше вне отряда порядок был «как в каталоге», а там редкости идут
    // вперемешку — список выглядел несортированным, и найти легендарку среди
    // трёх десятков карточек можно было только глазами.
    const rankA = RARITY_RANK[String(a.rarity || '').toLowerCase()] ?? 99;
    const rankB = RARITY_RANK[String(b.rarity || '').toLowerCase()] ?? 99;
    if (rankA !== rankB) return rankA - rankB;
    // Внутри одной редкости — сначала свои, потом остальные по каталогу.
    return (ownedB ? 1 : 0) - (ownedA ? 1 : 0);
  });
  const hero = heroes.find(h => h.uid === active);
  const local = hero ? (HERO_LOCAL[hero.templateId] || {}) : {};
  const portrait = hero ? heroCodexPortraitSrc(hero) : null;
  const skills = local.skills || (hero ? hero.skills : []);
  const starRarity2 = { 5:'legendary', 4:'epic', 3:'rare', 2:'common' };
  const rarity = hero ? (local.rarity || starRarity2[hero.maxStars] || 'common') : 'common';

  // ── Экипировка героя (1.7.0) ──────────────────────────────
  // hero.gear = { weapon, helm, armor, boots, ring } — recipeId (ключ ролла
  // в equipmentRolls) | null, см. backend/hero-gear.js. Предмет остаётся
  // в рюкзаке; бэкенд — источник истины, UI лишь резолвит отображение.
  const [gearSlot, setGearSlot] = useState(null);   // открытый слот в шите выбора
  const [gearBusy, setGearBusy] = useState(null);   // слот, по которому идёт запрос
  const [gearError, setGearError] = useState('');
  const equipDisplayCtx = useMemo(
    () => ({ heroesCatalog: HEROES_CATALOG, heroLocal: HERO_LOCAL, equipmentCatalog, equipmentRolls }),
    [equipmentCatalog, equipmentRolls],
  );
  // Значение слота по контракту — recipeId; на всякий случай принимаем и itemUid ролла.
  const resolveGearRecipeId = useCallback((val) => {
    if (!val) return null;
    if (equipmentRolls && equipmentRolls[val]) return val;
    const hit = Object.entries(equipmentRolls || {}).find(([, r]) => r?.itemUid === val);
    return hit ? hit[0] : null;
  }, [equipmentRolls]);
  const gearDisplays = useMemo(() => {
    const out = {};
    for (const slot of HERO_GEAR_SLOTS) {
      const recipeId = resolveGearRecipeId(hero?.gear?.[slot]);
      if (!recipeId) { out[slot] = null; continue; }
      const display = resolveBackpackItemDisplay({ type: 'equip', id: recipeId, count: 1 }, equipDisplayCtx);
      out[slot] = display ? { ...display, itemUid: recipeId } : null;
    }
    return out;
  }, [hero?.gear, resolveGearRecipeId, equipDisplayCtx]);
  // Предметы, надетые на ДРУГИХ героев, не предлагаем (бэкенд отклонит GEAR_ITEM_ON_OTHER_HERO).
  const gearTakenElsewhere = useMemo(() => {
    const set = new Set();
    (heroes || []).forEach((h) => {
      if (!h || h.uid === active) return;
      for (const slot of HERO_GEAR_SLOTS) {
        const v = h.gear?.[slot];
        if (!v) continue;
        set.add(v);
        const rid = resolveGearRecipeId(v);
        if (rid) set.add(rid);
      }
    });
    return set;
  }, [heroes, active, resolveGearRecipeId]);
  const gearCandidates = useMemo(() => {
    if (!gearSlot) return [];
    const out = [];
    for (const [key, count] of Object.entries(backpackItems || {})) {
      if (!key.startsWith('equip:') || !(count > 0)) continue;
      const recipeId = key.slice('equip:'.length);
      const display = resolveBackpackItemDisplay({ type: 'equip', id: recipeId, count }, equipDisplayCtx);
      if (!display?.recipe || display.recipe.slot !== gearSlot) continue;
      if (gearTakenElsewhere.has(recipeId)) continue;
      out.push({ ...display, itemUid: recipeId });
    }
    return out.sort((a, b) => (b.power || 0) - (a.power || 0));
  }, [gearSlot, backpackItems, equipDisplayCtx, gearTakenElsewhere]);
  // Красная точка на слоте: в рюкзаке есть предмет этого слота, доступный
  // (не надет на другого героя) и лучше надетого / слот пуст.
  const gearHints = useMemo(() => {
    const out = {};
    if (!hero) return out;
    const bestBySlot = {};
    for (const [key, count] of Object.entries(backpackItems || {})) {
      if (!key.startsWith('equip:') || !(count > 0)) continue;
      const recipeId = key.slice('equip:'.length);
      if (gearTakenElsewhere.has(recipeId)) continue;
      const display = resolveBackpackItemDisplay({ type: 'equip', id: recipeId, count }, equipDisplayCtx);
      if (!display?.recipe || !HERO_GEAR_SLOTS.includes(display.recipe.slot)) continue;
      const slot = display.recipe.slot;
      if (!bestBySlot[slot] || (display.power || 0) > (bestBySlot[slot].power || 0)) bestBySlot[slot] = display;
    }
    for (const slot of HERO_GEAR_SLOTS) {
      const best = bestBySlot[slot];
      const equipped = gearDisplays[slot];
      out[slot] = !!best && (!equipped || (best.power || 0) > (equipped.power || 0));
    }
    return out;
  }, [hero, backpackItems, equipDisplayCtx, gearTakenElsewhere, gearDisplays]);
  // Добавка экипировки к боевым статам страницы героя: сервер отдаёт
  // hero.stats без шмота, а бой докидывает бонусы предметов тем же пересчётом
  // (gearBonusForWearer + combatBonusToFighterMods, backend/equipment-roll.js)
  // — зеркалим на клиенте (utils/gearBonus.js), включая форджд-множитель
  // (applyForgeToBonus, backend/gear-forging.js) — иначе заковка предмета
  // визуально ничего не меняла на этой карточке, хотя бой/мощь/combat-summary
  // уже её учитывали (тот же класс бага, что и ниже про Chaos Axe).
  // 1.9.1: роллы v3 хранят ПРОЦЕНТНЫЕ props и пустой bonus — чтение
  // roll.bonus давало нули, и экипировка не меняла ни мощь, ни статы на
  // странице героя (жалоба владельца: Chaos Axe надет, а POWER тот же).
  const gearBattleStats = useMemo(() => {
    if (!hero?.gear) return { str: 0, int: 0, sta: 0, agi: 0, acc: 0, hp: 0 };
    // База носителя БЕЗ шмота — серверный combatProfile (считается из
    // statsAtLevel до экипировки, как heroCombatBase на бэке). Каталог — фолбэк.
    const catalogCp = HEROES_CATALOG.find((c) => c.templateId === hero.templateId)?.combatProfile;
    const cp = { ...catalogCp, ...hero.combatProfile };
    // Проценты снаряжения считаются от НАЧАЛЬНЫХ параметров героя (уровень,
    // звёзды, редкость) — эту базу присылает сервер в combatProfile.gearBase,
    // чтобы предпросмотр и бой считали от одного числа. Старые профили без
    // поля падают на полные статы, как было раньше.
    const gb = cp.gearBase || {};
    const wearer = {
      hp: Number(hero.maxHp ?? cp.hp) || 0,
      atk: Number(gb.atk ?? cp.atk) || 0,
      def: Number(gb.def ?? cp.def) || 0,
      spd: Number(gb.spd ?? cp.spd) || 0,
      int: Number(gb.int ?? cp.int) || 0,
      // Крит носителя, а не ноль: проценты снаряжения считаются ОТ собственного
      // стата, и при нуле свойство «крит-шанс» пропадало — предмет надевался, а
      // прибавки не было ни здесь, ни в бою (зеркало heroCombatBase на бэке).
      crit: Number(cp.crit) || 0,
    };
    const bonus = gearCombatBonusForHero(hero, equipmentRolls, resolveGearRecipeId, wearer, forgeLevels);
    return combatBonusToStatDelta(bonus);
  }, [hero, resolveGearRecipeId, equipmentRolls, forgeLevels]);
  // Кодекс героя, открываемый по кнопке 📖 на детальной странице.
  const [detailCodexOpen, setDetailCodexOpen] = useState(false);

  const handleGearSlotClick = (slot) => {
    if (!userId || !onUserUpdate || gearBusy) return; // без привязки к пользователю слоты — только обзор
    setGearError('');
    setGearSlot(slot);
  };

  async function handleGearEquip(item) {
    if (!userId || !onUserUpdate || !hero || !gearSlot || gearBusy) return;
    setGearBusy(gearSlot);
    setGearError('');
    try {
      const data = await api('/api/hero/gear/equip', { userId, heroUid: hero.uid, itemUid: item.itemUid });
      if (data?.user) onUserUpdate(data.user);
      setGearSlot(null);
    } catch (e) {
      setGearError(e?.message || t('gear.error'));
    } finally {
      setGearBusy(null);
    }
  }

  async function handleGearUnequip() {
    if (!userId || !onUserUpdate || !hero || !gearSlot || gearBusy) return;
    setGearBusy(gearSlot);
    setGearError('');
    try {
      const data = await api('/api/hero/gear/unequip', { userId, heroUid: hero.uid, slot: gearSlot });
      if (data?.user) onUserUpdate(data.user);
      setGearSlot(null);
    } catch (e) {
      setGearError(e?.message || t('gear.error'));
    } finally {
      setGearBusy(null);
    }
  }

  // «Снять всё»: последовательно снимаем все надетые предметы героя.
  const [unequipAllBusy, setUnequipAllBusy] = useState(false);
  async function handleUnequipAll() {
    if (!userId || !onUserUpdate || !hero || unequipAllBusy || gearBusy) return;
    setUnequipAllBusy(true);
    setGearError('');
    try {
      for (const slot of HERO_GEAR_SLOTS) {
        if (!hero.gear?.[slot]) continue;
        const data = await api('/api/hero/gear/unequip', { userId, heroUid: hero.uid, slot });
        if (data?.user) onUserUpdate(data.user);
      }
    } catch (e) {
      setGearError(e?.message || t('gear.error'));
    } finally {
      setUnequipAllBusy(false);
    }
  }

  if (hero) {
    // Порядок prev/next — текущий список кодекса (фильтр/поиск/сортировка), только owned.
    const detailOrder = catalogList.map((c) => ownedByTemplate.get(c.templateId)).filter(Boolean);
    const detailIdx = detailOrder.findIndex((h) => h.uid === active);
    const prevHero = detailOrder.length > 1 && detailIdx >= 0
      ? detailOrder[(detailIdx - 1 + detailOrder.length) % detailOrder.length] : null;
    const nextHero = detailOrder.length > 1 && detailIdx >= 0
      ? detailOrder[(detailIdx + 1) % detailOrder.length] : null;
    const switchHero = (next) => { setGearSlot(null); setGearError(''); setActive(next.uid); };
    const dupCards = (cardBackpack && cardBackpack[hero.templateId]) || 0;
    return (
      <div className="tab-content tab-content--hero-detail">
        <div className="hero-detail">
          {(() => {
            const levelCost = hero.progression?.levelUpCost ?? null;
            const woodCost = hero.progression?.levelUpWoodCost ?? 0;
            const canAfford = levelCost == null
              || ((resources?.gold ?? 0) >= levelCost && (resources?.wood ?? 0) >= woodCost);
            return (
              <HeroDetailPage
                hero={hero}
                local={local}
                rarity={rarity}
                portrait={portrait}
                gear={gearDisplays}
                gearHints={gearHints}
                gearBusy={gearBusy}
                onGearSlot={handleGearSlotClick}
                skills={skills}
                levelUp={{
                  cost: levelCost,
                  woodCost,
                  canAfford,
                  have: { gold: resources?.gold ?? 0, wood: resources?.wood ?? 0 },
                  onLevelUp: () => onLevelUp(hero.uid),
                }}
                heroReset={onHeroReset ? {
                  refund: hero.reset?.level?.refund,
                  onReset: (what) => onHeroReset(hero.uid, what),
                } : null}
                unequipAll={{
                  visible: !!userId && !!onUserUpdate && HERO_GEAR_SLOTS.some((s) => !!hero.gear?.[s]),
                  busy: unequipAllBusy,
                  onUnequipAll: handleUnequipAll,
                }}
                gearStats={gearBattleStats}
                onBack={() => setActive(null)}
                onCodex={() => setDetailCodexOpen(true)}
                onPrev={prevHero ? () => switchHero(prevHero) : null}
                onNext={nextHero ? () => switchHero(nextHero) : null}
                pages={{
                  stars: (
                    <StarUpSection hero={hero} heroDust={heroDust} crystals={resources?.crystals || 0} onStarUp={onStarUp}
                      backpackCount={dupCards} userId={userId} onUserUpdate={onUserUpdate} />
                  ),
                  skills: (
                    <HeroSkillsSection hero={hero} skills={skills} onSkillUp={onSkillUp} resources={resources}
                      onHeroReset={onHeroReset} />
                  ),
                  expertise: (
                    <ExpertiseSection
                      hero={hero}
                      resources={resources}
                      onStatUpgrade={onStatUpgrade}
                      onHeroReset={onHeroReset}
                      promoReset={onPromoFreeReset
                        ? { promo: promos?.freeSkillReset || null, onReset: onPromoFreeReset }
                        : null}
                    />
                  ),
                }}
              />
            );
          })()}

          {detailCodexOpen && createPortal(
            <CodexDetail
              hero={HEROES_CATALOG.find((c) => c.templateId === hero.templateId) || hero}
              owned
              onClose={() => setDetailCodexOpen(false)}
            />,
            document.body
          )}

          <HeroGearSheet
            slot={gearSlot}
            equipped={gearSlot ? gearDisplays[gearSlot] : null}
            items={gearCandidates}
            busy={!!gearBusy}
            error={gearError}
            onEquip={handleGearEquip}
            onUnequip={handleGearUnequip}
            onClose={() => setGearSlot(null)}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="heroes-codex-screen codex-wrap">
      <div className="codex-title-row">
        <p className="codex-count" style={{ margin: 0 }}>
          {t('heroes.heroesSquad', { count: heroes.length, total: HEROES_CATALOG.length, squad: battleTeam?.length || 0 })}
        </p>
        <div className="heroes-codex-screen__actions">
          <button
            type="button"
            className="heroes-codex-screen__backpack"
            onClick={() => setShowBackpack(true)}
          >
            🃏 {cardSlotsUsed}
          </button>
          <HelpButton helpId="tabs.heroes" title={t('heroes.trainTitle')} />
        </div>
      </div>
      {showBackpack && (
        <BackpackModal
          backpack={cardBackpack}
          onClose={() => setShowBackpack(false)}
          onDestroy={onDestroy}
        />
      )}

      <div className="squads-panel">
        <div className="squads-panel__head">
          <div className="squads-panel__tabs">
            {[0, 1, 2].map((i) => (
              (!squadsCollapsed || i === selSquad) && (
                <button
                  key={i}
                  type="button"
                  className={`squads-panel__tab${selSquad === i ? ' squads-panel__tab--active' : ''}`}
                  onClick={() => setSelSquad(i)}
                >
                  {t('heroes.squadTab', { n: i + 1 })}
                  {i === 0 && <em className="squads-panel__battle-mark">⚔</em>}
                  <span className="squads-panel__count">{squadCount(i)}/3</span>
                </button>
              )
            ))}
          </div>
          {/* 1.9.40: три отряда были ХРАНИЛИЩЕМ — боевым всегда оставался
              первый, и под каждый режим состав перекладывался вручную. Кнопка
              делает выбранный отряд боевым (сервер меняет их местами). */}
          {selSquad !== 0 && squadCount(selSquad) > 0 && (
            <button
              type="button"
              className="squads-panel__activate"
              disabled={activateBusy}
              onClick={activateSelectedSquad}
            >
              {activateBusy ? '…' : t('heroes.makeBattleSquad')}
            </button>
          )}
          {activateError && <span className="squads-panel__error">{activateError}</span>}
          <button
            type="button"
            className="squads-panel__collapse"
            onClick={() => setSquadsCollapsed((v) => !v)}
          >
            {squadsCollapsed ? t('heroes.showSquads') : t('heroes.hideSquads')}
          </button>
        </div>
        {(squadsCollapsed ? [selSquad] : [0, 1, 2]).map((i) => (
          <div key={i} className={`squads-panel__row${selSquad === i ? ' squads-panel__row--active' : ''}`} onClick={() => setSelSquad(i)}>
            <span className="squads-panel__row-side">
              <b>{i + 1}</b>
              <em>⚔️{fmt(squadPowers?.[i] || 0)}</em>
              {/* Синергия стихии (1.9.44) — единственное, на что стихия влияет
                  в бою. Без пометки прямо на отряде игрок о ней не узнает,
                  ровно как было со строем. */}
              {squadElementOf(i) && (
                <span className="squads-panel__synergy" title={t('heroes.squadSynergyHint')}>
                  <ElementIcon element={squadElementOf(i)} size={12} />
                  +12%
                </span>
              )}
            </span>
            {[0, 1, 2].map((slot) => {
              const uid = (squads[i] || [])[slot];
              const h = uid ? heroes.find((x) => x.uid === uid) : null;
              const commanderUid = squadCommanderUid(squads[i]);
              // 1.9.40: слот 0 — передний, он принимает удары. Подпись
              // обязательна: без неё игрок не догадается, что расстановка вообще
              // на что-то влияет, и строй снова станет декорацией.
              const slotBadge = (
                <span className={`squad-card__line squad-card__line--${slot === 0 ? 'front' : 'back'}`}>
                  {t(slot === 0 ? 'heroes.line.front' : 'heroes.line.back')}
                </span>
              );
              if (!h) {
                return (
                  <button key={slot} type="button" className="squad-card squad-card--empty"
                    onClick={(e) => { e.stopPropagation(); setSelSquad(i); setPickerFor({ squad: i, slot }); }}>
                    {slotBadge}
                    <span className="squad-card__q">?</span>
                    <span className="squad-card__unknown">{t('heroes.emptySlot')}</span>
                  </button>
                );
              }
              const local = HERO_LOCAL[h.templateId] || {};
              const cat = HEROES_CATALOG.find((c) => c.templateId === h.templateId) || {};
              const skills = (local.skills || h.skills || cat.skills || []).slice(0, 4);
              return (
                <div key={slot} className={`squad-card squad-card--${slot === 0 ? 'front' : 'back'} squad-card--arena`} role="button" tabIndex={0}
                  onClick={(e) => { e.stopPropagation(); setActive(h.uid); }}>
                  {slotBadge}
                  <button
                    type="button"
                    className="squad-card__remove"
                    title={t('heroes.removeFromSquad')}
                    onClick={(e) => { e.stopPropagation(); assignHero(h.uid); }}
                  >✕</button>
                  <ArenaHeroCard
                    name={heroDisplayName(t, h)}
                    rarity={h.rarity || cat.rarity}
                    portrait={`/images/battle-arena/heroes/${h.templateId}/card.webp`}
                    fallbackPortrait={heroCodexPortraitSrc(h)}
                    classLabel={(cat.classes && ROLE_LABEL[cat.classes[0]]) || cat.class || cat.combatRole}
                    passiveIcon={cat.passive && cat.passive.icon}
                    level={h.level}
                    stars={h.stars}
                    isCommander={h.uid === commanderUid}
                    commanderLabel={t('heroes.commander')}
                  />
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div className="heroes-search-row">
        <input
          className="heroes-search-input"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('heroes.searchPlaceholder')}
        />
        <select className="heroes-sort-select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
          <option value="default">{t('heroes.sortDefault')}</option>
          <option value="level">{t('heroes.sortLevel')}</option>
          <option value="stars">{t('heroes.sortStars')}</option>
          <option value="name">{t('heroes.sortName')}</option>
        </select>
      </div>

      <ScrollRow className="codex-filter-row">
        <button
          type="button"
          className={`cdx-filter-btn ${!showFullCollection ? 'cdx-filter-active' : ''}`}
          onClick={() => setShowFullCollection(false)}
        >
          {t('heroes.myHeroes')}
        </button>
        <button
          type="button"
          className={`cdx-filter-btn ${showFullCollection ? 'cdx-filter-active' : ''}`}
          onClick={() => setShowFullCollection(true)}
        >
          {t('heroes.allCollection')}
        </button>
      </ScrollRow>
      {showFullCollection && (
        <p className="heroes-codex-screen__empty">{t('heroes.lockedGoal')}</p>
      )}
      {/* Ряды вместо одной длинной ленты (1.9.44): редкость и боевой класс
          (WIP 04.09: ряд стихий убран, классы — роли battle-arena). Раньше
          17 кнопок стояли подряд и до нужной надо было листать половину ряда. */}
      {CODEX_FILTER_GROUPS.map(({ group, labelKey }) => (
        <ScrollRow key={group} className="codex-filter-row codex-filter-row--grouped">
          <span className="codex-filter-row__label">{t(labelKey)}</span>
          {CODEX_FILTERS.filter((f) => f.group === group).map((f) => (
            <button
              key={f.key}
              type="button"
              className={`cdx-filter-btn ${filter === f.key ? 'cdx-filter-active' : ''}`}
              onClick={() => setFilter(f.key)}
            >
              {f.img && <NavIcon src={f.img} alt="" className="cdx-filter-icon" />}
              {f.element && <ElementIcon element={f.element} size={14} className="cdx-filter-icon" />}
              {f.labelKey ? t(f.labelKey) : f.label}
            </button>
          ))}
        </ScrollRow>
      ))}
      <div className="codex-grid heroes-codex-screen__grid">
        {heroes.length === 0 && (
          <p className="heroes-codex-screen__empty">{t('heroes.summonHint')}</p>
        )}
        {catalogList.map((catalogHero) => {
          const owned = ownedByTemplate.get(catalogHero.templateId);
          const inTeam = owned ? teamSet.has(owned.uid) : false;
          const displayHero = owned ? ownedHeroForCodex(owned) : catalogHero;
          return (
            <div
              key={catalogHero.templateId}
              className={[
                'heroes-codex-card-wrap',
                inTeam ? 'heroes-codex-card-wrap--in-team' : '',
              ].filter(Boolean).join(' ')}
            >
              {owned && squadOf(owned.uid) >= 0 && (
                <span className="heroes-team-badge">{t('heroes.inSquadN', { n: squadOf(owned.uid) + 1 })}</span>
              )}
              {canUpgrade(owned) && (
                <span className="heroes-upgrade-badge" title={t('heroes.canUpgrade')}>⬆</span>
              )}
              {starCardsReady(owned) && (
                <span
                  className="heroes-star-badge"
                  title={t('heroes.starCardsReady', { n: owned.stars + 1 })}
                >
                  ★{cardBackpack[owned.templateId]}
                </span>
              )}
              <CodexCard
                hero={displayHero}
                locked={!owned}
                selected={inTeam}
                level={owned?.level}
                onClick={() => {
                  if (owned) setActive(owned.uid);
                  else setPreviewHero(catalogHero);
                }}
              />
              {owned && (() => {
                const sqIdx = squadOf(owned.uid);
                const inAny = sqIdx >= 0;
                const targetFull = squadCount(selSquad) >= 3;
                return (
                  <GameButton
                    type="button"
                    className={`btn btn-small heroes-team-btn${inAny ? ' heroes-team-btn--active' : ''}`}
                    disabled={!inAny && targetFull}
                    debounceMs={400}
                    data-testid={inAny ? `hero-team-remove-${owned.uid}` : `hero-team-add-${owned.uid}`}
                    onClick={() => assignHero(owned.uid)}
                  >
                    {inAny ? t('heroes.removeFromSquad') : t('heroes.addToSquadN', { n: selSquad + 1 })}
                  </GameButton>
                );
              })()}
            </div>
          );
        })}
      </div>
      {pickerFor != null && createPortal(
        <div className="squad-picker-backdrop" onClick={() => setPickerFor(null)}>
          <div className="squad-picker" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <p className="squad-picker__title">{t('heroes.pickerTitle', { n: pickerFor.squad + 1 })}</p>
            <div className="squad-picker__grid">
              {heroes.map((h) => {
                const idx = squadOf(h.uid);
                const busy = idx >= 0;
                const cat = HEROES_CATALOG.find((c) => c.templateId === h.templateId) || {};
                return (
                  <div key={h.uid} className={`squad-picker__hero squad-picker__hero--arena${busy ? ' squad-picker__hero--busy' : ''}`}
                    style={busy ? { opacity: 0.55, pointerEvents: 'none' } : undefined}>
                    <ArenaHeroCard
                      name={heroDisplayName(t, h)}
                      rarity={h.rarity || cat.rarity}
                      portrait={`/images/battle-arena/heroes/${h.templateId}/card.webp`}
                      fallbackPortrait={heroCodexPortraitSrc(h)}
                      classLabel={cat.class || cat.combatRole}
                      passiveIcon={cat.passive && cat.passive.icon}
                      level={h.level}
                      stars={h.stars}
                      onClick={busy ? undefined : () => { assignHeroToSlot(h.uid, pickerFor.squad, pickerFor.slot); setPickerFor(null); }}
                    />
                    {busy && <span className="squad-picker__busy">{t('heroes.inSquadN', { n: idx + 1 })}</span>}
                  </div>
                );
              })}
            </div>
            <button type="button" className="squad-picker__close" onClick={() => setPickerFor(null)}>{t('common.close')}</button>
          </div>
        </div>,
        document.body
      )}
      {previewHero && createPortal(
        <CodexDetail hero={previewHero} owned={false} onClose={() => setPreviewHero(null)} />,
        document.body
      )}
    </div>
  );
}
