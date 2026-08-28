import React, { useState, useEffect } from 'react';
import { useI18n } from '../i18n';
import {
  territoryPendingAmount, territoryFillPct, TERRITORY_TYPES_UI, TERRITORY_GUARDS,
  territoryGuardHp, territoryRateUI, TERRITORY_CAP_HOURS_UI, recallPenaltyPctUI,
} from '../utils/territory';
import { fmt } from '../app/gameUiShared';
import ResourceIcon from '../components/ResourceIcon';
import IsoTerritoryMap, { TERRITORY_PLOTS } from '../components/IsoTerritoryMap';

/** Сколько осталось до полного заполнения шахты. */
function remainingLabel(state, t, rate = 0, bonusMult = 1, autoPct = 0) {
  const fill = territoryFillPct(state, rate, bonusMult, autoPct);
  if (fill >= 100) return t('territory.filled');
  let leftMs;
  if (Number.isFinite(state.lastAccrueAt) && rate > 0) {
    // Новая схема: остаток = (кап − накопленное) / ручная доля ставки.
    const capAmount = TERRITORY_CAP_HOURS_UI * rate * bonusMult;
    const pending = territoryPendingAmount(state, rate, bonusMult, autoPct);
    const perMs = (rate * bonusMult * (1 - autoPct)) / 3600000;
    leftMs = perMs > 0 ? Math.max(0, (capAmount - pending) / perMs) : 0;
  } else {
    leftMs = TERRITORY_CAP_HOURS_UI * 3600000 - (Date.now() - state.claimedAt);
  }
  const min = Math.max(1, Math.ceil(leftMs / 60000));
  return min >= 60
    ? `${Math.floor(min / 60)}${t('common.hShort')} ${min % 60}${t('common.mShort')}`
    : `${min}${t('common.mShort')}`;
}

export default function TerritoryTab({
  territory,
  territoryStats,
  territorySquads,
  freeSquads,
  squadPowers,
  onAttack,
  onCollect,
  onCollectAll,
  onRelease,
  lordLevel,
  bonusMult = 1,
  attackBusy = false,
}) {
  const { t } = useI18n();
  const [selectedKey, setSelectedKey] = useState(null);
  // 1.9.36: экран территорий не показывал ОТКАЗЫ сервера вообще — игрок жал
  // «Собрать», упирался в дневной лимит и видел, что кнопка просто не работает.
  const [notice, setNotice] = useState('');
  const [pickSquad, setPickSquad] = useState(null);
  const [collectAllBusy, setCollectAllBusy] = useState(false);
  const [, setTick] = useState(0);

  // Карта живая: полоски накопления и таймеры пересчитываются сами.
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 15000);
    return () => clearInterval(id);
  }, []);

  const stats = territoryStats || {};
  const collectsToday = stats.collectsToday ?? 0;
  const collectMax = stats.collectDailyMax ?? 0;
  const collectCapped = collectMax > 0 && collectsToday >= collectMax;
  // Доля автосбора (0..1) — нужна локальной проекции ручного пула между опросами.
  const autoPct01 = (stats.autoCollectPct || 0) / 100;

  async function runAction(fn, ...args) {
    setNotice('');
    try {
      const res = await fn?.(...args);
      // Хук возвращает текст ошибки, если сервер отказал.
      if (typeof res === 'string' && res) setNotice(res);
    } catch (e) {
      setNotice(e?.message || String(e));
    }
  }
  const ownedCount = TERRITORY_PLOTS.filter((p) => territory?.[`${p.type}_${p.index}`]?.claimed).length;
  const pendingTotal = stats.pendingManual ?? TERRITORY_PLOTS.reduce((sum, p) => {
    const state = territory?.[`${p.type}_${p.index}`];
    return sum + (state?.claimed ? territoryPendingAmount(state, territoryRateUI(p.index), bonusMult, autoPct01) : 0);
  }, 0);
  const hasCollectable = pendingTotal > 0;

  const plot = selectedKey ? TERRITORY_PLOTS.find((p) => `${p.type}_${p.index}` === selectedKey) : null;
  const type = plot ? TERRITORY_TYPES_UI.find((ty) => ty.id === plot.type) : null;
  const state = plot ? (territory?.[selectedKey] || { claimed: false }) : null;
  const tierYield = plot ? territoryRateUI(plot.index) * TERRITORY_CAP_HOURS_UI : 0;

  // Отряды: занятый работает на шахте, пустой нельзя отправить вовсе.
  const squadBusySlot = (i) => territorySquads?.[i] || null;
  const squadHasHeroes = (i) => (squadPowers?.[i] || 0) > 0 || (freeSquads || []).includes(i);
  const freeList = (freeSquads || []).filter((i) => squadHasHeroes(i));
  const chosenSquad = pickSquad != null && freeList.includes(pickSquad) ? pickSquad : (freeList[0] ?? null);
  const occupyingSquad = state?.claimed ? territory?.[selectedKey]?.squadIndex : null;
  // Сколько накопила выбранная шахта и сколько сгорит при досрочном отзыве.
  const plotRate = plot ? territoryRateUI(plot.index) : 0;
  const pendingHere = state?.claimed ? territoryPendingAmount(state, plotRate, bonusMult, autoPct01) : 0;
  const fillHere = state?.claimed ? territoryFillPct(state, plotRate, bonusMult, autoPct01) : 0;
  const lostHere = state?.claimed ? Math.floor(state.lostAmount || 0) : 0;
  const recallPenalty = state?.claimed ? recallPenaltyPctUI(state) : 0;

  // 1.5.8: заметный статус на уровне глаз (центр экрана) — раньше инфо была только
  // в HUD сверху и в карточке шахты, игроки не замечали, что отряды заняты/боёв нет.
  const allMinesOwned = ownedCount >= TERRITORY_PLOTS.length;
  const eyeNotice = allMinesOwned
    ? t('territory.notice.allOwned')
    : (freeList.length === 0 ? t('territory.notice.noFreeSquads') : null);

  async function handleCollectAll() {
    if (!hasCollectable || collectAllBusy || collectCapped) return;
    setCollectAllBusy(true);
    try {
      await runAction(onCollectAll);
    } finally {
      setCollectAllBusy(false);
    }
  }

  return (
    <div className="ter-screen">
      {/* Полоса состояния поверх карты: сколько шахт и сколько накоплено */}
      <div className="ter-screen__hud">
        <span className="ter-hud__stat">
          <ResourceIcon type="pickaxe" size="xs" />
          <b>{ownedCount}</b>/{TERRITORY_PLOTS.length}
        </span>
        <span className="ter-hud__stat ter-hud__stat--pending">
          <b>{fmt(pendingTotal)}</b>
        </span>
        <button
          type="button"
          className="ter-hud__collect"
          disabled={!hasCollectable || collectAllBusy || collectCapped}
          title={collectCapped ? t('territory.collectCapped', { n: collectMax }) : undefined}
          onClick={handleCollectAll}
        >
          {collectAllBusy ? '…' : t('territory.collectAllShort')}
        </button>
      </div>

      {/* Статус автосбора: раньше не показывался вовсе, и потерю добычи
          на замке 1 ур. было не от чего отличить от «шахта не работает». */}
      <div className={`ter-auto${stats.autoUnlocked ? ' ter-auto--on' : ''}`} role="status">
        {stats.autoUnlocked
          ? `${t('territory.autoActive')} · ${stats.autoCollectPct ?? 0}%`
          : t('territory.autoUnlockHint', { level: stats.nextAutoUnlock?.castleLevel ?? 2 })}
      </div>

      {/* Отказ сервера виден прямо здесь: раньше экран молчал, и «Собрать»
          выглядела сломанной. */}
      {notice && (
        <div className="ter-error" role="alert" onClick={() => setNotice('')}>{notice}</div>
      )}
      {!notice && collectCapped && (
        <div className="ter-error ter-error--soft" role="status">
          {t('territory.collectCapped', { n: collectMax })}
        </div>
      )}

      {eyeNotice && !plot && !notice && (
        <div className="ter-eye-notice" role="status">{eyeNotice}</div>
      )}

      <IsoTerritoryMap
        territory={territory}
        types={TERRITORY_TYPES_UI}
        selectedKey={selectedKey}
        bonusMult={bonusMult}
        autoCollectPct={stats.autoCollectPct || 0}
        onSelect={(key) => setSelectedKey((prev) => (prev === key ? null : key))}
        onBackdrop={() => setSelectedKey(null)}
      />

      {/* Карточка выбранной шахты — всплывает над картой */}
      {plot && type && (
        <div className="ter-sheet" style={{ '--ter-color': type.color }}>
          <button type="button" className="ter-sheet__close" onClick={() => setSelectedKey(null)} aria-label={t('common.close')}>×</button>
          <div className="ter-sheet__head">
            <ResourceIcon type={type.id} size="sm" />
            <div className="ter-sheet__title">
              <b>{t(`territory.types.${type.id}.short`)}</b>
              <em>{t('territory.mineLevel', { n: Math.min(2, plot.index + 1) })}</em>
            </div>
            <span className="ter-sheet__yield">
              +{fmt(tierYield)}
              <em>/{TERRITORY_CAP_HOURS_UI}{t('common.hShort')}</em>
            </span>
          </div>

          {state.claimed ? (
            <>
              <div className="ter-sheet__bar">
                <span style={{ width: `${fillHere}%` }} />
              </div>
              <p className="ter-sheet__line">
                {t('territory.accrued')}: <b>{fmt(pendingHere)}</b>
                <span className="ter-sheet__left">{remainingLabel(state, t, plotRate, bonusMult, autoPct01)}</span>
              </p>
              {fillHere >= 100 && (
                <p className="ter-warn">⚠ {t('territory.overflowWarn')}</p>
              )}
              {lostHere > 0 && (
                <p className="ter-sheet__line ter-sheet__line--lost">
                  {t('territory.burned')}: <b>{fmt(lostHere)}</b>
                </p>
              )}
              {occupyingSquad != null && (
                <p className="ter-sheet__line ter-sheet__line--squad">
                  {t('territory.working')} <b>{t('territory.squadN', { n: occupyingSquad + 1 })}</b>
                  <span className="ter-sheet__left">{fmt(squadPowers?.[occupyingSquad] || 0)}</span>
                </p>
              )}
              {recallPenalty > 0 && (
                <p className="ter-warn">
                  ⚠ {t('territory.recallWarn', { pct: Math.round(recallPenalty * 100) })}
                </p>
              )}
              <div className="ter-sheet__actions">
                <button
                  type="button"
                  className="ter-btn ter-btn--primary"
                  disabled={collectCapped || pendingHere <= 0}
                  title={collectCapped ? t('territory.collectCapped', { n: collectMax }) : undefined}
                  onClick={() => runAction(onCollect, selectedKey)}
                >
                  <ResourceIcon type="pickaxe" size="xs" /> {t('territory.collectShort')}
                </button>
                <button
                  type="button"
                  className="ter-btn"
                  onClick={() => {
                    const warn = recallPenalty > 0
                      ? {
                        penaltyPct: Math.round(recallPenalty * 100),
                        lost: fmt(Math.floor(pendingHere * recallPenalty)),
                        keep: fmt(Math.floor(pendingHere * (1 - recallPenalty))),
                      }
                      : null;
                    runAction(onRelease, selectedKey, warn);
                    setSelectedKey(null);
                  }}
                >
                  {t('territory.recall')}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="ter-sheet__line">
                {t('territory.guardLabel')} <b>{t(TERRITORY_GUARDS[plot.index % TERRITORY_GUARDS.length])}</b>
                <span className={`ter-sheet__tier ter-sheet__tier--${plot.index === 0 ? 'mid' : 'hard'}`}>
                  {t(plot.index === 0 ? 'territory.denMedium' : 'territory.denStrong')}
                </span>
                <span className="ter-sheet__left">{fmt(territoryGuardHp(type, plot.index, lordLevel))} HP</span>
              </p>
              {/* Отряд, который пойдёт в шахту и останется там добывать. */}
              <div className="ter-squads">
                {[0, 1, 2].map((i) => {
                  const busySlot = squadBusySlot(i);
                  const disabled = !!busySlot || !squadHasHeroes(i);
                  return (
                    <button
                      key={i}
                      type="button"
                      className={`ter-squad ${chosenSquad === i ? 'ter-squad--on' : ''}`}
                      disabled={disabled}
                      title={busySlot ? t('territory.squadBusy') : undefined}
                      onClick={() => setPickSquad(i)}
                    >
                      <b>{t('territory.squadN', { n: i + 1 })}</b>
                      <em>{busySlot ? t('territory.squadBusy') : fmt(squadPowers?.[i] || 0)}</em>
                    </button>
                  );
                })}
              </div>
              <div className="ter-sheet__actions">
                <button
                  type="button"
                  className="ter-btn ter-btn--attack"
                  disabled={attackBusy || chosenSquad == null}
                  onClick={() => onAttack(selectedKey, plot.type, plot.index, chosenSquad)}
                >
                  {attackBusy ? t('territory.fighting') : t('territory.attack')}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
