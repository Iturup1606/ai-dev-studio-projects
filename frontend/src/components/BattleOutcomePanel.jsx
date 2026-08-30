import React, { useState } from 'react';
import ResourceIcon from './ResourceIcon';
import {
  rewardEntries,
  computeBattleStats,
  computeHeroDamageStats,
  squadBattleTotals,
  buildLossHint,
  buildLossReasons,
  damageDealtPct,
  enemyHpLeftPct,
  combatSideMetricRows,
  teamPowerLayerRows,
} from '../utils/battleOutcome';
import {
  formatBattleLogEntry,
  battleLogRowClass,
  battleLogDamageText,
  buildBattleNameResolver,
} from '../utils/battleLog';
import { useI18n } from '../i18n';
import { assetUrl } from '../utils/imageAssets';
import './BattleOutcomePanel.css';

function classifyHitColor(entry) {
  if (entry.isCounter && entry.kind !== 'dodge' && entry.kind !== 'heal') return '#ff9d3d';
  if (entry.isUltimate) return '#ff3355';
  switch (entry.kind) {
    case 'dodge': return '#9aa3ad';
    case 'crit': return '#ff6b1a';
    case 'heal': case 'regen': return '#6fcf97';
    case 'dot': return entry.dotType === 'poison' ? '#6fcf97' : '#ff7a2a';
    case 'reflect': return '#c0c8d0';
    case 'aoe': return '#7b7bff';
    case 'ultimate': return '#ff3355';
    case 'power': return '#e0b040';
    default: return '#ff4444';
  }
}

export function BattleRewardList({ rewards, fmt, title, variant = 'win' }) {
  const { t } = useI18n();
  const entries = rewardEntries(rewards);
  if (!entries.length) return null;

  return (
    <div className={`battle-reward-list battle-reward-list--${variant}`}>
      {title && <p className="battle-reward-list__title">{title}</p>}
      <div className="battle-reward-list__grid">
        {entries.map((row, i) => (
          <div
            key={row.key}
            className="battle-reward-row"
            style={{ '--reveal-delay': `${i * 0.07}s` }}
          >
            <span className="battle-reward-row__icon" aria-hidden>
              <ResourceIcon type={row.key} size="md" />
            </span>
            <span className="battle-reward-row__label">{t(row.labelKey)}</span>
            <b className="battle-reward-row__val">+{fmt(row.amount)}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Счётчик боя: вклад каждого героя (1.9.50, просьба игрока).
 *
 * Считается из УЖЕ имеющегося лога — ни сервера, ни хранилища не трогает.
 *
 * Метрик три, и это принципиально. Чистый счётчик урона всегда показывает
 * танка и лекаря балластом, и игроки начинают их выбрасывать — хотя танк
 * ценен тем, сколько ПРИНЯЛ, а лекарь тем, сколько вернул. Поэтому сортировка
 * переключается, а полоски рисуются относительно лучшего в выбранной метрике.
 */
const METER_MODES = [
  { key: 'damage', labelKey: 'battleReport.meterDamage' },
  { key: 'taken', labelKey: 'battleReport.meterTaken' },
  { key: 'healed', labelKey: 'battleReport.meterHealed' },
];

function BattleHeroDamageTable({ rows, fmt }) {
  const { t } = useI18n();
  const [mode, setMode] = useState('damage');
  if (!rows?.length || rows.every((r) => r.damage <= 0 && r.taken <= 0 && r.healed <= 0)) return null;

  const totals = squadBattleTotals(rows);
  const sorted = [...rows].sort((a, b) => (b[mode] || 0) - (a[mode] || 0));
  // Шкала — от лучшего в ЭТОЙ метрике: полоски сравнивают героев между собой.
  const best = Math.max(1, ...sorted.map((r) => r[mode] || 0));

  return (
    <div className="battle-damage-table" aria-label={t('battleReport.heroDamageAria')}>
      <p className="battle-damage-table__title">{t('battleReport.heroDamageTitle')}</p>

      <p className="battle-damage-table__totals">
        {t('battleReport.meterDamage')}: <b>{fmt(totals.damage)}</b>
        {' · '}{t('battleReport.meterHealed')}: <b>{fmt(totals.healed)}</b>
      </p>

      <div className="battle-damage-table__modes" role="tablist">
        {METER_MODES.map((m) => (
          <button
            key={m.key}
            type="button"
            role="tab"
            aria-selected={mode === m.key}
            className={`battle-damage-mode${mode === m.key ? ' battle-damage-mode--on' : ''}`}
            onClick={() => setMode(m.key)}
          >
            {t(m.labelKey)}
          </button>
        ))}
      </div>

      <div className="battle-damage-table__rows">
        {sorted.map((row) => {
          const value = row[mode] || 0;
          const pct = Math.round((value / best) * 100);
          return (
            <div key={row.combatantId || row.name} className={`battle-damage-row ${row.isMvp ? 'battle-damage-row--mvp' : ''}`}>
              <span className="battle-damage-row__name">
                {row.isMvp && <span className="battle-damage-row__mvp" aria-label="MVP">⭐</span>}
                {row.name}
              </span>
              <span className={`battle-damage-row__bar battle-damage-row__bar--${mode}`} aria-hidden>
                <i style={{ width: `${pct}%` }} />
              </span>
              <span className="battle-damage-row__dmg">{fmt(value)}</span>
              {mode === 'damage' && (
                <span className="battle-damage-row__share">{row.damagePct}%</span>
              )}
              {mode === 'damage' && row.crits > 0 && (
                <span className="battle-damage-row__crits">💥{row.crits}</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CombatReportBreakdown({ combatReport, teamSnapshot, fmt }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  /**
   * Сторона, которую читаем (2.0.20, заказ владельца: «вкладка урона вражеского
   * отряда и индикатор стороны, чтобы отчёт читался легко»).
   *
   * Раньше по врагу показывали две строки в самом низу — урон и криты, — и
   * понять, почему бой сложился именно так, было нельзя: своя сторона разобрана
   * подробно, чужая почти никак. Теперь обе стороны читаются одним и тем же
   * набором метрик, а какую смотришь — видно и по подсветке вкладки, и по
   * цветной кромке блока.
   */
  const [side, setSide] = useState('ally');
  // Хуки — строго до любого early return (rules-of-hooks), иначе краш
  // «Rendered fewer hooks than expected» при появлении/исчезновении отчёта.
  if (!combatReport?.contributions) return null;

  const ally = combatReport.contributions.A;
  const enemy = combatReport.contributions.B;
  const powerLayers = teamPowerLayerRows(teamSnapshot);
  const isEnemy = side === 'enemy';
  const current = isEnemy ? enemy : ally;
  const metrics = combatSideMetricRows(current, fmt);
  const topSkills = Object.entries(current?.skillUses || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);

  return (
    <div className="battle-combat-report">
      <button
        type="button"
        className="battle-combat-report__toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        📊 {t('battleReport.summaryTitle')}
        <span className="battle-combat-report__chevron" aria-hidden>{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="battle-combat-report__body">
          <p
            className="battle-combat-report__section-title"
            title={t('battleReport.powerEstimateHint')}
          >
            {/* PvP: числа боевой шкалы (с бонусом арены у обеих сторон) — помечаем,
                чтобы не путали с паспортной мощью из превью арены и с главной. */}
            {t(teamSnapshot?.isPvp ? 'battleReport.powerEstimatePvp' : 'battleReport.powerEstimate')}
          </p>
          <div className="battle-combat-report__power-row">
            <span>⚔️ ~{fmt(combatReport.powerA || 0)}</span>
            <span className="battle-combat-report__vs">vs</span>
            <span>🛡️ ~{fmt(combatReport.powerB || 0)}</span>
          </div>

          {powerLayers.length > 0 && (
            <div className="battle-combat-report__section">
              <p className="battle-combat-report__section-title">{t('battleReport.powerBeforeBattle')}</p>
              {powerLayers.map((row) => (
                <div key={row.key} className="battle-combat-report__metric">
                  <span>{t(row.labelKey)}</span>
                  <b>{fmt(row.value)}</b>
                </div>
              ))}
              {teamSnapshot?.isPvp && (teamSnapshot?.bonuses?.buildings?.arenaAtkPct || 0) > 0 && (
                <div className="battle-combat-report__metric">
                  <span>{t('battleReport.layerArena')}</span>
                  <b>+{teamSnapshot.bonuses.buildings.arenaAtkPct}%</b>
                </div>
              )}
            </div>
          )}

          {/* Переключатель сторон. Подпись у каждой — чей это отряд, а не
              абстрактные «A» и «B»: игрок читает отчёт про свой бой. */}
          <div className="report-sides" role="tablist" aria-label={t('battleReport.sideSwitchLabel')}>
            <button
              type="button"
              role="tab"
              aria-selected={!isEnemy}
              className={`report-sides__tab report-sides__tab--ally${!isEnemy ? ' is-on' : ''}`}
              onClick={() => setSide('ally')}
            >
              <span className="report-sides__dot" aria-hidden />
              {t('battleReport.sideAlly')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isEnemy}
              className={`report-sides__tab report-sides__tab--enemy${isEnemy ? ' is-on' : ''}`}
              onClick={() => setSide('enemy')}
            >
              <span className="report-sides__dot" aria-hidden />
              {t('battleReport.sideEnemy')}
            </button>
          </div>

          {metrics.length > 0 && (
            <div className={`battle-combat-report__section report-side-block${isEnemy ? ' report-side-block--enemy' : ''}`}>
              <p className="battle-combat-report__section-title">
                {t(isEnemy ? 'battleReport.enemyContribution' : 'battleReport.teamContribution')}
              </p>
              {metrics.map((row) => (
                <div key={row.key} className="battle-combat-report__metric">
                  <span>{row.icon} {t(row.labelKey)}</span>
                  <b>{row.display}</b>
                </div>
              ))}
              {current?.estimatedCombatValue > 0 && (
                <div className="battle-combat-report__metric battle-combat-report__metric--total">
                  <span>{t('battleReport.totalValue')}</span>
                  <b>{fmt(current.estimatedCombatValue)}</b>
                </div>
              )}
            </div>
          )}

          {topSkills.length > 0 && (
            <div className={`battle-combat-report__section report-side-block${isEnemy ? ' report-side-block--enemy' : ''}`}>
              <p className="battle-combat-report__section-title">{t('battleReport.skills')}</p>
              {topSkills.map(([name, count]) => (
                <div key={name} className="battle-combat-report__metric">
                  <span>{name}</span>
                  <b>×{count}</b>
                </div>
              ))}
            </div>
          )}

        </div>
      )}
    </div>
  );
}

function BattleStatsStrip({ stats, fmt, isWin, battleResult }) {
  const { t } = useI18n();
  if (!stats || stats.rounds < 1) return null;

  const roundWord = stats.rounds === 1
    ? t('battleReport.roundOne')
    : stats.rounds < 5
      ? t('battleReport.roundFew')
      : t('battleReport.roundMany');

  return (
    <div className="battle-stats-strip" aria-label={t('battleReport.statsAria')}>
      <span className="battle-stats-strip__chip">🛡️ {stats.rounds} {roundWord}</span>
      {isWin && stats.damageDealt > 0 && (
        <span className="battle-stats-strip__chip">⚔️ {t('battleReport.damageDealt', { n: fmt(stats.damageDealt) })}</span>
      )}
      {!isWin && battleResult && stats.damageDealt > 0 && (
        <span className="battle-stats-strip__chip">📉 {t('battleReport.damagePct', { pct: damageDealtPct(battleResult) })}</span>
      )}
      {!isWin && battleResult && enemyHpLeftPct(battleResult) > 0 && (
        <span className="battle-stats-strip__chip">🛡️ {t('battleReport.enemyHpLeft', { pct: enemyHpLeftPct(battleResult) })}</span>
      )}
      {stats.crits > 0 && (
        <span className="battle-stats-strip__chip">💥 {t('battleReport.critsShort', { n: stats.crits })}</span>
      )}
      <span className="battle-stats-strip__chip">
        ❤️ {stats.alliesAlive}/{stats.alliesTotal}
      </span>
    </div>
  );
}

/**
 * Разбор поражения: три конкретные причины вместо одной общей фразы.
 * Если разобрать бой не удалось (короткий лог, нет combatReport) — падаем на
 * старую одну строку, чтобы экран не оставался вовсе без подсказки.
 */
function LossReasons({ reasons, fallback }) {
  const { t } = useI18n();
  if (!reasons?.length) {
    return fallback ? <p className="battle-outcome-panel__loss-hint">{fallback}</p> : null;
  }

  return (
    <div className="battle-loss-reasons">
      <p className="battle-loss-reasons__title">{t('battleReport.reasonsTitle')}</p>
      {reasons.map((r) => (
        <div key={r.key} className="battle-loss-reason">
          <span className="battle-loss-reason__icon" aria-hidden>{r.icon}</span>
          <span className="battle-loss-reason__text">
            <b className="battle-loss-reason__head">{r.head}</b>
            <span className="battle-loss-reason__body">{r.body}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Лучший в бою — отдельной карточкой, а не звёздочкой в строке таблицы.
 * Победа должна кем-то запоминаться; звезда в списке из трёх строк этого не
 * делает. Показываем только при победе и только когда лидер действительно
 * есть (в бою был нанесён урон).
 */
function BattleMvpCard({ rows, fmt }) {
  const { t } = useI18n();
  const mvp = (rows || []).find((r) => r.isMvp);
  if (!mvp || mvp.damage <= 0) return null;

  return (
    <div className="battle-mvp-card">
      <span className="battle-mvp-card__medal" aria-hidden>🏅</span>
      <span className="battle-mvp-card__body">
        <span className="battle-mvp-card__head">
          <b className="battle-mvp-card__badge">MVP</b>
          <b className="battle-mvp-card__name">{mvp.name}</b>
        </span>
        <span className="battle-mvp-card__line">
          {t('battleReport.mvpLine', { dmg: fmt(mvp.damage), pct: mvp.damagePct })}
          {mvp.crits > 0 && ` · ${t('battleReport.mvpCrits', { n: mvp.crits })}`}
        </span>
      </span>
    </div>
  );
}

/**
 * Итог атаки по мировому боссу.
 *
 * Победить босса нельзя — смысл боя в том, СКОЛЬКО с него снято. Поэтому
 * обычная лента «Победа/Поражение» тут ничего не значит, а значат четыре
 * числа: снято за этот заход, личный рекорд, сколько накопилось за сутки и
 * какая это доля личной нормы (от неё считаются пороги наград).
 */
function BossDamageBlock({ boss, fmt }) {
  const { t } = useI18n();
  if (!boss || !(boss.dealt > 0 || boss.dayDamage > 0)) return null;

  return (
    <div className="battle-boss-damage">
      <p className="battle-boss-damage__title">{t('battleReport.bossDamageTitle')}</p>
      <div className="battle-boss-damage__hero">
        <b>{fmt(boss.dealt)}</b>
        {boss.isBest && <span className="battle-boss-damage__best">{t('battleReport.bossNewBest')}</span>}
      </div>
      <div className="battle-boss-damage__rows">
        <span className="battle-boss-damage__row">
          <small>{t('battleReport.bossBest')}</small><b>{fmt(boss.best)}</b>
        </span>
        <span className="battle-boss-damage__row">
          <small>{t('battleReport.bossDay')}</small><b>{fmt(boss.dayDamage)}</b>
        </span>
        <span className="battle-boss-damage__row">
          <small>{t('battleReport.bossNorm')}</small><b>{Math.round(boss.normPct || 0)}%</b>
        </span>
        {boss.rank > 0 && (
          <span className="battle-boss-damage__row">
            <small>{t('battleReport.bossRank')}</small><b>#{boss.rank}</b>
          </span>
        )}
      </div>
    </div>
  );
}

function VictorySparkles({ show }) {
  if (!show) return null;
  return (
    <div className="battle-victory-sparkles" aria-hidden>
      {Array.from({ length: 12 }, (_, i) => (
        <span key={i} className="battle-victory-sparkles__dot" style={{ '--i': i }} />
      ))}
    </div>
  );
}

/**
 * @param {object} props
 * @param {object} props.battleResult
 * @param {object} [props.context] — rewards, lordXp, chestDrop, mode, floor, isBoss, isNewFloor
 * @param {(n: number) => string} props.fmt
 */
export default function BattleOutcomePanel({ battleResult, context, fmt }) {
  const { t } = useI18n();
  const [logOpen, setLogOpen] = useState(false);

  const isWin = battleResult?.winner === 'A';
  const isDraw = battleResult?.winner === 'draw';
  const ctx = context || {};
  const stats = computeBattleStats(battleResult);
  const heroDamage = computeHeroDamageStats(battleResult);
  const lossHint = buildLossHint(battleResult, ctx, t);
  const lossReasons = buildLossReasons(battleResult, ctx, t, fmt);
  const rewards = ctx.rewards;
  const showRewards = rewards && rewardEntries(rewards).length > 0;
  // Утешительная награда подписывается в ЛЮБОМ проигранном бою, а не только в
  // PvP: без заголовка добыча за поражение читалась как награда за победу.
  const rewardTitle = isWin ? t('common.reward') : t('battleReport.consolationReward');

  const fullLog = battleResult?.log || [];
  // Имена юнитов в строках лога (монстры/боссы/стражи) — по nameKey с бэка.
  const resolveBattleName = buildBattleNameResolver(battleResult, t);

  return (
    <>
      <VictorySparkles show={isWin} />

      {/* ДОБЫЧА ПЕРВОЙ (2.0.21, заказ владельца: «после победы награды должны
          показываться, а потом уже всё остальное — сворачиваемое, чтоб не
          отвлекало»). Раньше награда лежала под таблицей урона и разбором боя:
          игрок закрывал экран, не досмотрев до того единственного, ради чего
          бой и затевался. Разбор никуда не делся — он ниже, под раскрывашкой. */}
      {showRewards && (
        <BattleRewardList
          rewards={rewards}
          fmt={fmt}
          title={rewardTitle}
          variant={isWin ? 'win' : 'loss'}
        />
      )}

      <BossDamageBlock boss={ctx.bossDamage} fmt={fmt} />

      {/* Разбор поражения остаётся НАВЕРХУ и раскрытым: при проигрыше это и
          есть главное, ради чего экран открывают, — прятать его под кнопку
          значило бы оставить игрока без ответа «почему не хватило». */}
      {!isWin && !isDraw && ctx.mode !== 'worldBoss' && (
        <LossReasons reasons={lossReasons} fallback={lossHint} />
      )}

      <details className="battle-outcome-details">
        <summary className="battle-outcome-details__summary">
          <span>{t('battleReport.detailsToggle')}</span>
          <span className="battle-outcome-details__chevron" aria-hidden>▾</span>
        </summary>
        <div className="battle-outcome-details__body">
          <BattleStatsStrip stats={stats} fmt={fmt} isWin={isWin} battleResult={battleResult} />

          {isWin && <BattleMvpCard rows={heroDamage} fmt={fmt} />}

          <BattleHeroDamageTable rows={heroDamage} fmt={fmt} />

          <CombatReportBreakdown
            combatReport={ctx.combatReport}
            teamSnapshot={ctx.teamSnapshot}
            fmt={fmt}
          />
        </div>
      </details>

      {ctx.pvpOutcome && (
        <div className="battle-outcome-panel__pvp">
          <p className="battle-outcome-panel__pvp-rating">
            🏅 {t('battleReport.ratingLabel')} {ctx.pvpOutcome.ratingBefore}
            {' → '}
            <b>{ctx.pvpOutcome.ratingAfter}</b>
            <span className={`battle-outcome-panel__pvp-delta ${ctx.pvpOutcome.ratingDelta >= 0 ? 'battle-outcome-panel__pvp-delta--up' : 'battle-outcome-panel__pvp-delta--down'}`}>
              {ctx.pvpOutcome.ratingDelta > 0 ? `+${ctx.pvpOutcome.ratingDelta}` : ctx.pvpOutcome.ratingDelta}
            </span>
          </p>
          {/* Серия побед — крючок, ради которого делают ещё один бой. Со второй
              победы: «серия из 1» смысла не несёт. */}
          {isWin && ctx.pvpOutcome.winStreak >= 2 && (
            <p className="battle-outcome-panel__streak">
              🔥 {t('battleReport.winStreak', { n: ctx.pvpOutcome.winStreak })}
            </p>
          )}
          {ctx.pvpOutcome.gloryGained > 0 && (
            <p className="battle-outcome-panel__pvp-glory">
              <img src={assetUrl('/images/alliance/v4/icons/glory.webp')} alt="" aria-hidden />
              +{ctx.pvpOutcome.gloryGained} {t('battleReport.gloryLabel')}
            </p>
          )}
          <p className="battle-outcome-panel__pvp-points">
            {/* Знак ставим здесь, а не в строке перевода: при минусе получалось
                «Сезон: +-4 очк.». */}
            {t('battleReport.seasonPointsDelta', {
              n: ctx.pvpOutcome.seasonPointsDelta > 0
                ? `+${ctx.pvpOutcome.seasonPointsDelta}`
                : ctx.pvpOutcome.seasonPointsDelta,
            })}
            {ctx.pvpOutcome.tierPromoted && (
              <span className="battle-outcome-panel__badge battle-outcome-panel__badge--new-floor">
                {' '}{t('battleReport.newSeasonTier')}
              </span>
            )}
          </p>
        </div>
      )}

      {(ctx.lordXp > 0 || ctx.heroDust > 0) && (
        <div className="battle-outcome-panel__extras">
          {ctx.lordXp > 0 && (
            <p className="battle-outcome-panel__extra">📜 {t('battleReport.lordXp', { n: ctx.lordXp })}</p>
          )}
          {ctx.heroDust > 0 && (
            <p className="battle-outcome-panel__extra">✨ {t('battleReport.heroDust', { n: ctx.heroDust })}</p>
          )}
        </div>
      )}

      {ctx.captured && isWin && (
        <p className="battle-outcome-panel__badge battle-outcome-panel__badge--new-floor">
          🏴 {t('battleReport.territoryCaptured')}
        </p>
      )}

      {ctx.isNewFloor && (
        <p className="battle-outcome-panel__badge battle-outcome-panel__badge--new-floor">
          ✨ {t('battleReport.newFloorConquered')}
        </p>
      )}

      {ctx.chestDrop && (
        <p className="battle-outcome-panel__chest">
          🎁 {ctx.chestDrop.id && t(`chest.name.${ctx.chestDrop.id}`) !== `chest.name.${ctx.chestDrop.id}` ? t(`chest.name.${ctx.chestDrop.id}`) : ctx.chestDrop.name}
          {ctx.chestDrop.count > 1 ? ` ×${ctx.chestDrop.count}` : ''}
          <span className="battle-outcome-panel__chest-hint"> {t('battleReport.chestHint')}</span>
        </p>
      )}

      {fullLog.length > 0 && (
        <div className="battle-outcome-panel__log">
          <button
            type="button"
            className="battle-outcome-panel__log-toggle"
            onClick={() => setLogOpen((v) => !v)}
            aria-expanded={logOpen}
          >
            📋 {t('battleReport.reportTitle')} ({fullLog.length})
            <span className="battle-outcome-panel__log-chevron" aria-hidden>{logOpen ? '▲' : '▼'}</span>
          </button>
          {logOpen && (
            <div className="battle-outcome-panel__log-body battle-log">
              {groupLogByRound(fullLog).map((grp) => (
                <div key={grp.round} className="battle-log-round">
                  <div className="battle-log-round__head">⚔️ {t('battleScene.round', { n: grp.round })}</div>
                  {grp.entries.map((e, i) => (
                    <div
                      key={`${i}-${e.attacker}-${e.target}`}
                      className={`battle-log-row ${battleLogRowClass(e)}`}
                    >
                      <span className="battle-log-row__text">{formatLineNoRound(e, t, resolveBattleName)}</span>
                      <span className="battle-log-row__dmg" style={{ color: classifyHitColor(e) }}>
                        {battleLogDamageText(e, t)}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** Группировка записей боя по раундам (сохраняя порядок). */
function groupLogByRound(log) {
  const map = new Map();
  for (const e of log) {
    const r = Number(e.round) || 1;
    if (!map.has(r)) map.set(r, []);
    map.get(r).push(e);
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([round, entries]) => ({ round, entries }));
}

/** Строка лога без префикса «[Раунд N]» — раунд показан заголовком группы. */
function formatLineNoRound(entry, t, resolveName) {
  const tNoRound = (key, opts) => (key === 'battleLog.round' ? '' : t(key, opts));
  return formatBattleLogEntry(entry, tNoRound, resolveName).trim();
}
