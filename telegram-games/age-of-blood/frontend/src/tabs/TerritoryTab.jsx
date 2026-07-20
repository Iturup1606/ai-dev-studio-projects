import React, { useState, useEffect } from 'react';
import { useI18n } from '../i18n';
import { territoryPendingAmount, territoryFillPct, TERRITORY_TYPES_UI, TERRITORY_GUARDS, territoryGuardHp, TERRITORY_MAX_SLOTS_UI, territoryExpandCostDisplay, TERRITORY_CAP_HOURS_UI } from '../utils/territory';
import { fmt } from '../app/gameUiShared';
import TabTitleRow from '../components/TabTitleRow';
import { TAB_ICONS } from '../constants/tabIcons';
import ResourceIcon from '../components/ResourceIcon';

function TerritoryTimer({ claimedAt, rate, bonusMult = 1 }) {
  const { t } = useI18n();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 10000);
    return () => clearInterval(t);
  }, []);
  const pending = territoryPendingAmount({ claimed: true, claimedAt }, rate, bonusMult);
  const fill = territoryFillPct({ claimed: true, claimedAt });
  const capped = fill >= 100;
  return (
    <div className="territory-timer">
      <div className="territory-timer__bar" aria-hidden>
        <span className={capped ? 'territory-timer__fill territory-timer__fill--full' : 'territory-timer__fill'} style={{ width: `${fill}%` }} />
      </div>
      <span className={`territory-timer__amt ${capped ? 'territory-timer__amt--full' : ''}`}>
        {fmt(pending)} {capped ? t('territory.full') : t('territory.accrued')}
      </span>
    </div>
  );
}

export default function TerritoryTab({
  territory,
  territorySlots,
  territoryStats,
  castleLevel,
  onAttack,
  onCollect,
  onCollectAll,
  onRelease,
  onExpand,
  resources,
  lordLevel,
  bonusMult = 1,
  attackBusy = false,
}) {
  const { t } = useI18n();
  const [resFilter, setResFilter] = useState('gold');
  const [selectedKey, setSelectedKey] = useState(null);
  const [collectAllBusy, setCollectAllBusy] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

  const allSlots = TERRITORY_TYPES_UI.flatMap((type) => {
    const slotCount = territorySlots?.[type.id] || 2;
    return Array.from({ length: slotCount }, (_, i) => {
      const key = `${type.id}_${i}`;
      const state = territory?.[key] || { claimed: false };
      return { key, type, state, guardName: t(TERRITORY_GUARDS[i % TERRITORY_GUARDS.length]), index: i };
    });
  });

  const stats = territoryStats || {};
  const autoPct = stats.autoCollectPct ?? 0;
  const manualBonusPct = stats.manualBonusPct ?? 15;
  const passivePerHour = stats.passivePerHour || {};
  const passiveTotalHour = Object.values(passivePerHour).reduce((s, v) => s + (v || 0), 0);
  const fullSlots = stats.fullSlots ?? 0;
  const nextUnlock = stats.nextAutoUnlock;

  const ownedSlots = allSlots.filter((s) => s.state.claimed);
  const grossHourly = stats.grossPerHour ?? ownedSlots.reduce((sum, s) => sum + s.type.rate, 0);
  const hourlyIncome = grossHourly;
  const pendingTotal = stats.pendingManual ?? ownedSlots.reduce(
    (sum, s) => sum + territoryPendingAmount(s.state, s.type.rate, bonusMult),
    0,
  );
  const hasCollectable = pendingTotal > 0;

  const activeType = TERRITORY_TYPES_UI.find((t) => t.id === resFilter) || TERRITORY_TYPES_UI[0];
  const slotCount = territorySlots?.[activeType.id] || 2;
  const typeSlots = Array.from({ length: slotCount }, (_, i) => {
    const key = `${activeType.id}_${i}`;
    const state = territory?.[key] || { claimed: false };
    return {
      key,
      state,
      guardName: t(TERRITORY_GUARDS[i % TERRITORY_GUARDS.length]),
      index: i,
      guardHp: territoryGuardHp(activeType, i, lordLevel),
    };
  });
  const claimedCount = typeSlots.filter((s) => s.state.claimed).length;
  const canExpand = slotCount < TERRITORY_MAX_SLOTS_UI;
  const expandCost = territoryExpandCostDisplay(slotCount);
  const selected = selectedKey ? typeSlots.find((s) => s.key === selectedKey) : null;

  async function handleCollectAll() {
    if (!hasCollectable || collectAllBusy) return;
    setCollectAllBusy(true);
    try {
      await onCollectAll?.();
    } finally {
      setCollectAllBusy(false);
    }
  }

  return (
    <div className="territory-tab">
      <div className="territory-tab__vault">
        <header className="territory-tab__header">
          <TabTitleRow titleImg={TAB_ICONS.mines} title={t('hub.mines')} helpId="tabs.territory" />
          <p className="territory-tab__desc">
            {t('territory.desc', { pct: manualBonusPct })}
          </p>
        </header>

        <div className={`territory-auto-card ${autoPct > 0 ? 'territory-auto-card--active' : 'territory-auto-card--locked'}`}>
          <div className="territory-auto-card__ring" style={{ '--auto-pct': autoPct }}>
            <span className="territory-auto-card__pct">{autoPct}%</span>
          </div>
          <div className="territory-auto-card__info">
            <h3 className="territory-auto-card__title">
              {autoPct > 0 ? (
                <span className="territory-auto-card__title-row">
                  <ResourceIcon type="gears" size="sm" /> {t('territory.autoActive')}
                </span>
              ) : (
                <span className="territory-auto-card__title-row">
                  <ResourceIcon type="locked" size="sm" /> {t('territory.autoLocked')}
                </span>
              )}
            </h3>
            {autoPct > 0 ? (
              <>
                <p className="territory-auto-card__sub">
                  {t('territory.passivePrefix')} <b>+{fmt(passiveTotalHour)}{t('common.perHourShort')}</b> {t('territory.passiveSuffix')}
                </p>
                <div className="territory-auto-card__chips">
                  {TERRITORY_TYPES_UI.map((ty) => (passivePerHour[ty.id] > 0 ? (
                    <span key={ty.id} className="territory-auto-chip" style={{ '--ter-color': ty.color }}>
                      <ResourceIcon type={ty.id} size="xs" />
                      +{fmt(passivePerHour[ty.id])}{t('common.perHourShort')}
                    </span>
                  ) : null))}
                </div>
              </>
            ) : (
              <p className="territory-auto-card__sub">
                {t('territory.autoUnlockPre')} <b>{t('territory.autoUnlockLvl')}</b> {t('territory.autoUnlockPost', { pct: nextUnlock ? `${nextUnlock.pct}%` : '22%' })}
                {castleLevel != null && <span> {t('territory.autoNow', { n: castleLevel })}</span>}
              </p>
            )}
            {autoPct > 0 && nextUnlock && (
              <p className="territory-auto-card__next">
                {t('territory.autoNext', { level: nextUnlock.castleLevel, pct: nextUnlock.pct })}
              </p>
            )}
          </div>
        </div>

        {fullSlots > 0 && (
          <div className="territory-alert territory-alert--full" role="status">
            {t('territory.fullAlert', { n: fullSlots, hours: TERRITORY_CAP_HOURS_UI, pct: manualBonusPct })}
          </div>
        )}

        <div className="territory-dashboard">
          <div className="territory-dashboard__stat">
            <span className="territory-dashboard__label">{t('territory.dashPotential')}</span>
            <b className="territory-dashboard__val">+{fmt(hourlyIncome)}</b>
          </div>
          <div className="territory-dashboard__stat">
            <span className="territory-dashboard__label">{t('territory.dashPlots')}</span>
            <b className="territory-dashboard__val">{ownedSlots.length}</b>
          </div>
          <div className="territory-dashboard__stat territory-dashboard__stat--pending">
            <span className="territory-dashboard__label">{t('territory.dashManual')}</span>
            <b className="territory-dashboard__val">{fmt(pendingTotal)}</b>
          </div>
          <button
            type="button"
            className="btn-tiny territory-dashboard__collect-all"
            disabled={!hasCollectable || collectAllBusy}
            onClick={handleCollectAll}
          >
            {collectAllBusy ? '…' : (
              <span className="territory-collect-btn">
                <ResourceIcon type="pickaxe" size="sm" /> {t('territory.collect', { pct: manualBonusPct })}
              </span>
            )}
          </button>
        </div>

        <div className="territory-res-tabs" role="tablist" aria-label={t('territory.resTypeAria')}>
          {TERRITORY_TYPES_UI.map((type) => {
            const count = territorySlots?.[type.id] || 2;
            const owned = Object.entries(territory || {}).filter(
              ([k, s]) => s?.claimed && k.startsWith(`${type.id}_`),
            ).length;
            return (
              <button
                key={type.id}
                type="button"
                role="tab"
                aria-selected={resFilter === type.id}
                className={`territory-res-tab ${resFilter === type.id ? 'territory-res-tab--active' : ''}`}
                style={{ '--ter-color': type.color }}
                onClick={() => { setResFilter(type.id); setSelectedKey(null); }}
              >
                <span className="territory-res-tab__icon">
                  <ResourceIcon type={type.id} size="sm" />
                </span>
                <span className="territory-res-tab__name">{t(`territory.types.${type.id}.short`)}</span>
                <span className="territory-res-tab__count">{owned}/{count}</span>
              </button>
            );
          })}
        </div>

        <div className="territory-zone">
          <div className="territory-zone__head">
            <h3 className="territory-zone__title" style={{ color: activeType.color }}>
              <ResourceIcon type={activeType.facilityIcon || activeType.id} size="sm" />
              {t(`territory.types.${activeType.id}.name`)}
            </h3>
            <span className="territory-zone__meta">+{activeType.rate}{t('common.perHourShort')} · {claimedCount}/{slotCount}</span>
          </div>

          <div className="territory-map-grid" role="list" aria-label={t('territory.plotsAria', { name: t(`territory.types.${activeType.id}.name`) })}>
            {typeSlots.map(({ key, state, guardName, index, guardHp }) => {
              const isSel = selectedKey === key;
              const fill = state.claimed ? territoryFillPct(state) : 0;
              const pending = state.claimed ? territoryPendingAmount(state, activeType.rate, bonusMult) : 0;
              return (
                <button
                  key={key}
                  type="button"
                  role="listitem"
                  className={[
                    'territory-node',
                    state.claimed ? 'territory-node--owned' : 'territory-node--free',
                    fill >= 100 ? 'territory-node--full' : '',
                    autoPct > 0 && state.claimed ? 'territory-node--auto' : '',
                    isSel ? 'territory-node--sel' : '',
                  ].filter(Boolean).join(' ')}
                  style={{ '--ter-color': activeType.color }}
                  onClick={() => setSelectedKey(isSel ? null : key)}
                  aria-label={state.claimed ? t('territory.nodeOwnedAria', { n: index + 1, pending }) : t('territory.nodeFreeAria', { n: index + 1, guard: guardName })}
                >
                  <span className="territory-node__pin" aria-hidden />
                  <span className="territory-node__icon">
                    {state.claimed
                      ? <ResourceIcon type={activeType.id} size="sm" />
                      : <ResourceIcon type="sword" size="sm" />}
                  </span>
                  <span className="territory-node__num">#{index + 1}</span>
                  {state.claimed && (
                    <span className="territory-node__fill" style={{ height: `${fill}%` }} aria-hidden />
                  )}
                  {state.claimed && pending > 0 && (
                    <span className="territory-node__badge">{fmt(pending)}</span>
                  )}
                </button>
              );
            })}
          </div>

          {selected && (
            <div className="territory-slot-panel" style={{ '--ter-color': activeType.color }}>
              <div className="territory-slot-panel__head">
                <h4 className="territory-slot-panel__title">
                  {t(`territory.types.${activeType.id}.short`)} #{selected.index + 1}
                </h4>
                <button type="button" className="territory-slot-panel__close" onClick={() => setSelectedKey(null)} aria-label={t('common.close')}>×</button>
              </div>
              {selected.state.claimed ? (
                <>
                  <p className="territory-slot-panel__rate">
                    {t('territory.income')} <b>+{activeType.rate}{t('common.perHourShort')}</b>
                    {autoPct > 0 && <span className="territory-slot-panel__auto"> {t('territory.autoSuffix', { pct: autoPct })}</span>}
                  </p>
                  <TerritoryTimer claimedAt={selected.state.claimedAt} rate={activeType.rate} bonusMult={bonusMult} />
                  <p className="territory-slot-panel__bonus-hint">{t('territory.manualHint', { pct: manualBonusPct })}</p>
                  <div className="territory-slot-panel__actions">
                    <button
                      type="button"
                      className="btn-tiny territory-slot-panel__collect"
                      disabled={territoryPendingAmount(selected.state, activeType.rate, bonusMult) <= 0}
                      onClick={() => onCollect(selected.key)}
                    >
                      <span className="territory-collect-btn">
                        <ResourceIcon type="pickaxe" size="xs" /> {t('territory.collectPlus', { pct: manualBonusPct })}
                      </span>
                    </button>
                    <button type="button" className="btn-tiny territory-slot-panel__release" onClick={() => { onRelease(selected.key); setSelectedKey(null); }}>
                      {t('territory.release')}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="territory-slot-panel__guard">{t('territory.guardLabel')} <b>{selected.guardName}</b></p>
                  <p className="territory-slot-panel__hp">{t('territory.guardHp', { hp: fmt(selected.guardHp) })}</p>
                  <p className="territory-slot-panel__hint">{t('territory.guardHint')}</p>
                  <button
                    type="button"
                    className="btn-tiny territory-slot-panel__attack"
                    disabled={attackBusy}
                    onClick={() => onAttack(selected.key, activeType.id, selected.index)}
                  >
                    {attackBusy ? t('territory.fighting') : t('territory.attack')}
                  </button>
                </>
              )}
            </div>
          )}

          {canExpand && (
            <button
              type="button"
              className="territory-expand-btn"
              disabled={(resources.gold || 0) < expandCost}
              onClick={() => onExpand(activeType.id)}
            >
              {t('territory.openPlot', { n: slotCount + 1 })} — <ResourceIcon type="gold" size="xs" /> {fmt(expandCost)}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
