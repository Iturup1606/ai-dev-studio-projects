import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import NavIcon from './NavIcon';
import { allianceIcon } from '../utils/allianceAssetsV3';
import './AllianceDevelopment.css';

/**
 * «Развитие» альянса по макету alliance-ui-pack-v1 (1.9.23).
 *
 * Макет: две внутренние вкладки (Здания / Технологии), блок уровня и опыта,
 * четыре карточки зданий на вертикальном пути улучшений. Раскрыта ОДНА
 * карточка — та, что выбрал игрок: на телефоне четыре развёрнутых карточки со
 * стоимостями не помещаются, и путь превращался в простыню.
 *
 * Стоимости считаются той же формулой, что на сервере (alliance-config
 * buildingUpgradeCost / techResourceCost): baseCost × costScale^level. Конфиг
 * приезжает с /api/alliance/config, чтобы формула не разъезжалась с бэкендом.
 */

// Иконки зданий — по карте пакета: совет, академия, казначейство, казармы.
const BUILDING_ART = {
  council_hall: 'building-council',
  barracks: 'building-barracks',
  treasury: 'building-treasury',
  academy: 'building-academy',
};

const COST_ORDER = ['glory', 'gold', 'wood', 'stone', 'iron'];

/** Краткая строка под названием свёрнутой карточки — как в макете. */
/** Категории дерева технологий — иконки пакета по карте размещения. */
/** Порядок категорий на экране «Технологии» — как в макете пакета. */
const TECH_CATEGORIES = ['combat', 'economy', 'support', 'boss'];

const TECH_ART = {
  combat: 'technology-combat',
  economy: 'technology-economy',
  support: 'technology-support',
  boss: 'technology-boss-siege',
};

function buildingSummary(id, guild, t) {
  switch (id) {
    case 'council_hall':
      return { label: t('alliance.dev.summaryMembers'), value: `${guild.memberCount || 0} / ${guild.maxMembers || 0}` };
    case 'academy': {
      const levels = Object.values(guild.tech || {}).reduce((s, v) => s + (Number(v) || 0), 0);
      return { label: t('alliance.dev.summaryTech'), value: String(levels) };
    }
    case 'treasury':
      return { label: t('alliance.dev.summaryCapacity'), value: `+${((guild.buildings?.treasury || 1) - 1) * 5}%` };
    case 'barracks':
      return { label: t('alliance.dev.summaryBonus'), value: `+${guild.combatBonusPct || 0}%` };
    default:
      return null;
  }
}

export default function AllianceDevelopment({
  guild,
  config,
  canManage,
  busy,
  onUpgradeBuilding,
  onUpgradeTech,
  inner: innerProp,
  onInner,
}) {
  const { t } = useI18n();
  // Подвкладка управляется снаружи: у «Зданий» и «Технологий» РАЗНЫЕ фоны, и
  // выбор должен доехать до сцены (пакет запрещает один фон на два экрана).
  const [innerLocal, setInnerLocal] = useState('buildings');
  const inner = innerProp || innerLocal;
  const setInner = onInner || setInnerLocal;
  const [openId, setOpenId] = useState('council_hall');

  const buildings = Object.values(config?.buildings || {});
  const techTree = config?.techTree || [];
  const xpPct = guild.gloryXpNext
    ? Math.min(100, Math.round(((guild.gloryXp || 0) / guild.gloryXpNext) * 100))
    : 100;

  return (
    <div className="al-dev">
      <div className="al-dev__inner-tabs">
        {['buildings', 'tech'].map((id) => (
          <button
            key={id}
            type="button"
            className={`al-dev__inner-tab${inner === id ? ' is-active' : ''}`}
            onClick={() => setInner(id)}
          >
            {t(`alliance.dev.${id}`)}
          </button>
        ))}
      </div>

      {/* Медальон уровня — только на «Зданиях»: на фоне технологий такой рамки
          нет, там слева нарисованы круги категорий. */}
      {inner === 'buildings' && (
      <div className="al-dev__level">
        <span className="al-dev__level-badge">{guild.level}</span>
        <div className="al-dev__level-body">
          <p className="al-dev__level-title">{t('alliance.dev.xp')}</p>
          <div className="al-dev__xp-bar">
            <i style={{ width: `${xpPct}%` }} />
          </div>
        </div>
        <span className="al-dev__level-num">{fmt(guild.gloryXp || 0)} / {fmt(guild.gloryXpNext || 0)}</span>
      </div>
      )}

      {inner === 'buildings' && (
        <div className="al-dev__path">
          {buildings.map((b) => {
            const lvl = guild.buildings?.[b.id] || 1;
            const maxed = lvl >= b.maxLevel;
            const scale = Math.pow(b.costScale || 1.4, lvl);
            const cost = maxed ? null : Object.fromEntries(
              Object.entries(b.baseCost || {}).map(([k, v]) => [k, Math.round(v * scale)]),
            );
            const open = openId === b.id;
            const summary = buildingSummary(b.id, guild, t);
            return (
              <article key={b.id} className={`al-dev__card${open ? ' is-open' : ''}`}>
                <span className="al-dev__node" aria-hidden />
                <button
                  type="button"
                  className="al-dev__card-head"
                  aria-expanded={open}
                  onClick={() => setOpenId(open ? null : b.id)}
                >
                  <NavIcon src={allianceIcon(BUILDING_ART[b.id] || 'building-council')} alt="" className="al-dev__card-art" />
                  <span className="al-dev__card-title">
                    <b>{b.nameKey ? t(b.nameKey) : b.name}</b>
                    <em>{t('alliance.dev.lvl', { n: lvl })}</em>
                  </span>
                  {summary && (
                    <span className="al-dev__card-summary">
                      <em>{summary.label}</em>
                      <b>{summary.value}</b>
                    </span>
                  )}
                  <span className="al-dev__chevron" aria-hidden>{open ? '⌃' : '⌄'}</span>
                </button>

                {open && (
                  <div className="al-dev__card-body">
                    {(b.descKey || b.desc) && (
                      <p className="al-dev__card-desc">{b.descKey ? t(b.descKey) : b.desc}</p>
                    )}
                    {maxed ? (
                      <p className="al-dev__maxed">{t('alliance.hq.maxLevel')}</p>
                    ) : (
                      <>
                        <p className="al-dev__next">{t('alliance.dev.nextLevel', { n: lvl + 1 })}</p>
                        <div className="al-dev__costs">
                          {COST_ORDER.filter((k) => cost?.[k] > 0).map((k) => (
                            <span key={k} className="al-dev__cost">
                              {k === 'glory' ? <span className="al-dev__cost-glory" aria-hidden>🏅</span> : <ResourceIcon type={k} size="sm" />}
                              <b>{fmt(cost[k])}</b>
                            </span>
                          ))}
                        </div>
                        {canManage && (
                          <button
                            type="button"
                            className="al-dev__upgrade"
                            disabled={busy}
                            onClick={() => onUpgradeBuilding(b.id)}
                          >
                            {t('alliance.hq.upgrade')}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {inner === 'tech' && (
        <div className="al-dev__tech">
          {TECH_CATEGORIES.map((cat) => {
          const catTechs = techTree.filter((x) => (x.category || 'combat') === cat);
          if (!catTechs.length) return null;
          return (
          <React.Fragment key={cat}>
          {/* Категория пакета: бой, экономика, поддержка, босс и осада —
              у каждой свой значок из карты ассетов. */}
          <div className="al-dev__tech-cat">
            <NavIcon src={allianceIcon(TECH_ART[cat])} alt="" className="al-dev__tech-cat-icon" />
            <b>{t(`alliance.dev.tech_${cat}`)}</b>
          </div>
          {catTechs.map((tech) => {
            const lvl = guild.tech?.[tech.id] || 0;
            const maxed = lvl >= tech.maxLevel;
            const unit = tech.unit || '%';
            const cur = lvl * (tech.perLevel || 0);
            const cost = maxed ? null : Math.round((tech.baseCost || 0) * Math.pow(tech.costScale || 1.5, lvl));
            const resScale = Math.pow(tech.costScale || 1.5, lvl);
            const resCost = maxed ? {} : Object.fromEntries(
              Object.entries(tech.resCost || {}).map(([k, v]) => [k, Math.round(v * resScale)]),
            );
            const academyLvl = guild.buildings?.academy || 0;
            const locked = (tech.requiresAcademy || 0) > academyLvl;
            return (
              <div key={tech.id} className={`al-dev__tech-row${locked ? ' is-locked' : ''}`}>
                <div className="al-dev__tech-head">
                  <b>{tech.nameKey ? t(tech.nameKey) : tech.name}</b>
                  <em>{lvl} / {tech.maxLevel}</em>
                </div>
                <p className="al-dev__tech-desc">
                  {tech.descKey ? t(tech.descKey) : tech.desc} · +{cur}{unit}
                  {!maxed && <span className="al-dev__tech-next"> → +{cur + (tech.perLevel || 0)}{unit}</span>}
                </p>
                {locked && <p className="al-dev__tech-lock">{t('alliance.hq.techRequiresAcademy', { n: tech.requiresAcademy })}</p>}
                {!maxed && !locked && (
                  <div className="al-dev__tech-foot">
                    <span className="al-dev__costs">
                      <span className="al-dev__cost"><span className="al-dev__cost-glory" aria-hidden>🏅</span><b>{fmt(cost)}</b></span>
                      {['gold', 'wood', 'stone', 'iron'].filter((k) => resCost[k] > 0).map((k) => (
                        <span key={k} className="al-dev__cost"><ResourceIcon type={k} size="sm" /><b>{fmt(resCost[k])}</b></span>
                      ))}
                    </span>
                    {canManage && (
                      <button type="button" className="al-dev__upgrade al-dev__upgrade--sm" disabled={busy} onClick={() => onUpgradeTech(tech.id)}>
                        {t('alliance.hq.upgrade')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          </React.Fragment>
          );
          })}
        </div>
      )}
    </div>
  );
}
