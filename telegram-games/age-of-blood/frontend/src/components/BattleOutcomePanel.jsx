import React, { useState } from 'react';
import ResourceIcon from './ResourceIcon';
import {
  rewardEntries,
  computeBattleStats,
  outcomeModeLabel,
  computeHeroDamageStats,
  buildLossHint,
  damageDealtPct,
  enemyHpLeftPct,
  combatSideMetricRows,
  teamPowerLayerRows,
} from '../utils/battleOutcome';
import {
  formatBattleLogEntry,
  battleLogRowClass,
  battleLogDamageText,
} from '../utils/battleLog';
import './BattleOutcomePanel.css';

function classifyHitColor(entry) {
  if (entry.isCounter && entry.kind !== 'dodge' && entry.kind !== 'heal') return '#ff9d3d';
  switch (entry.kind) {
    case 'dodge': return '#9aa3ad';
    case 'crit': return '#ff6b1a';
    case 'heal': return '#6fcf97';
    case 'aoe': return '#7b7bff';
    case 'ultimate': return '#ff3355';
    case 'power': return '#e0b040';
    default: return '#ff4444';
  }
}

export function BattleRewardList({ rewards, fmt, title, variant = 'win' }) {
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
            <span className="battle-reward-row__label">{row.label}</span>
            <b className="battle-reward-row__val">+{fmt(row.amount)}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

function BattleHeroDamageTable({ rows, fmt }) {
  if (!rows?.length || rows.every((r) => r.damage <= 0)) return null;

  return (
    <div className="battle-damage-table" aria-label="Урон по героям">
      <p className="battle-damage-table__title">Урон отряда</p>
      <div className="battle-damage-table__rows">
        {rows.map((row) => (
          <div key={row.combatantId || row.name} className={`battle-damage-row ${row.isMvp ? 'battle-damage-row--mvp' : ''}`}>
            <span className="battle-damage-row__name">
              {row.isMvp && <span className="battle-damage-row__mvp" aria-label="MVP">⭐</span>}
              {row.name}
            </span>
            <span className="battle-damage-row__dmg">{fmt(row.damage)}</span>
            {row.crits > 0 && (
              <span className="battle-damage-row__crits">💥{row.crits}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function CombatReportBreakdown({ combatReport, teamSnapshot, fmt }) {
  const [open, setOpen] = useState(false);
  if (!combatReport?.contributions) return null;

  const ally = combatReport.contributions.A;
  const enemy = combatReport.contributions.B;
  const allyMetrics = combatSideMetricRows(ally, fmt);
  const powerLayers = teamPowerLayerRows(teamSnapshot);
  const topSkills = Object.entries(ally?.skillUses || {})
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
        📊 Отчёт боя
        <span className="battle-combat-report__chevron" aria-hidden>{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="battle-combat-report__body">
          <p
            className="battle-combat-report__section-title"
            title="Приблизительная оценка по характеристикам сторон. Не предсказывает исход боя."
          >
            Оценка силы (приблизительно)
          </p>
          <div className="battle-combat-report__power-row">
            <span>⚔️ ~{fmt(combatReport.powerA || 0)}</span>
            <span className="battle-combat-report__vs">vs</span>
            <span>🛡️ ~{fmt(combatReport.powerB || 0)}</span>
          </div>

          {powerLayers.length > 0 && (
            <div className="battle-combat-report__section">
              <p className="battle-combat-report__section-title">Мощь до боя</p>
              {powerLayers.map((row) => (
                <div key={row.key} className="battle-combat-report__metric">
                  <span>{row.label}</span>
                  <b>{fmt(row.value)}</b>
                </div>
              ))}
            </div>
          )}

          {allyMetrics.length > 0 && (
            <div className="battle-combat-report__section">
              <p className="battle-combat-report__section-title">Вклад отряда</p>
              {allyMetrics.map((row) => (
                <div key={row.key} className="battle-combat-report__metric">
                  <span>{row.icon} {row.label}</span>
                  <b>{row.display}</b>
                </div>
              ))}
              {ally?.estimatedCombatValue > 0 && (
                <div className="battle-combat-report__metric battle-combat-report__metric--total">
                  <span>Итоговая ценность</span>
                  <b>{fmt(ally.estimatedCombatValue)}</b>
                </div>
              )}
            </div>
          )}

          {topSkills.length > 0 && (
            <div className="battle-combat-report__section">
              <p className="battle-combat-report__section-title">Навыки</p>
              {topSkills.map(([name, count]) => (
                <div key={name} className="battle-combat-report__metric">
                  <span>{name}</span>
                  <b>×{count}</b>
                </div>
              ))}
            </div>
          )}

          {enemy?.directDamage > 0 && (
            <div className="battle-combat-report__section">
              <p className="battle-combat-report__section-title">Урон врага</p>
              <div className="battle-combat-report__metric">
                <span>⚔️ Нанесено</span>
                <b>{fmt(enemy.directDamage)}</b>
              </div>
              {enemy.crits > 0 && (
                <div className="battle-combat-report__metric">
                  <span>💥 Криты</span>
                  <b>{enemy.crits}</b>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function BattleStatsStrip({ stats, fmt, isWin, battleResult }) {
  if (!stats || stats.rounds < 1) return null;

  return (
    <div className="battle-stats-strip" aria-label="Статистика боя">
      <span className="battle-stats-strip__chip">🛡️ {stats.rounds} раунд{stats.rounds === 1 ? '' : stats.rounds < 5 ? 'а' : 'ов'}</span>
      {isWin && stats.damageDealt > 0 && (
        <span className="battle-stats-strip__chip">⚔️ {fmt(stats.damageDealt)} урона</span>
      )}
      {!isWin && battleResult && stats.damageDealt > 0 && (
        <span className="battle-stats-strip__chip">📉 {damageDealtPct(battleResult)}% по врагам</span>
      )}
      {!isWin && battleResult && enemyHpLeftPct(battleResult) > 0 && (
        <span className="battle-stats-strip__chip">🛡️ {enemyHpLeftPct(battleResult)}% HP врагов</span>
      )}
      {stats.crits > 0 && (
        <span className="battle-stats-strip__chip">💥 {stats.crits} крит.</span>
      )}
      <span className="battle-stats-strip__chip">
        ❤️ {stats.alliesAlive}/{stats.alliesTotal}
      </span>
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
  const [logOpen, setLogOpen] = useState(false);

  const isWin = battleResult?.winner === 'A';
  const isDraw = battleResult?.winner === 'draw';
  const ctx = context || {};
  const stats = computeBattleStats(battleResult);
  const heroDamage = computeHeroDamageStats(battleResult);
  const lossHint = buildLossHint(battleResult, ctx);
  const rewards = ctx.rewards;
  const showRewards = rewards && rewardEntries(rewards).length > 0;
  const rewardTitle = isWin
    ? 'Награда'
    : ctx.mode === 'pvp'
      ? 'Утешительная награда'
      : null;

  const fullLog = battleResult?.log || [];
  const modeLabel = outcomeModeLabel(ctx.mode, ctx.floor, ctx.isBoss, ctx);

  return (
    <>
      <VictorySparkles show={isWin} />

      <p className="battle-outcome-panel__mode">{modeLabel}</p>

      <BattleStatsStrip stats={stats} fmt={fmt} isWin={isWin} battleResult={battleResult} />

      <BattleHeroDamageTable rows={heroDamage} fmt={fmt} />

      <CombatReportBreakdown
        combatReport={ctx.combatReport}
        teamSnapshot={ctx.teamSnapshot}
        fmt={fmt}
      />

      {showRewards && (
        <BattleRewardList
          rewards={rewards}
          fmt={fmt}
          title={rewardTitle}
          variant={isWin ? 'win' : 'loss'}
        />
      )}

      {ctx.pvpOutcome && (
        <div className="battle-outcome-panel__pvp">
          <p className="battle-outcome-panel__pvp-rating">
            🏅 Рейтинг: {ctx.pvpOutcome.ratingBefore}
            {' → '}
            <b>{ctx.pvpOutcome.ratingAfter}</b>
            <span className={`battle-outcome-panel__pvp-delta ${ctx.pvpOutcome.ratingDelta >= 0 ? 'battle-outcome-panel__pvp-delta--up' : 'battle-outcome-panel__pvp-delta--down'}`}>
              {ctx.pvpOutcome.ratingDelta > 0 ? `+${ctx.pvpOutcome.ratingDelta}` : ctx.pvpOutcome.ratingDelta}
            </span>
          </p>
          <p className="battle-outcome-panel__pvp-points">
            Сезон: +{ctx.pvpOutcome.seasonPointsDelta} очк.
            {ctx.pvpOutcome.tierPromoted && (
              <span className="battle-outcome-panel__badge battle-outcome-panel__badge--new-floor">
                {' '}Новый тир сезона!
              </span>
            )}
          </p>
        </div>
      )}

      {(ctx.lordXp > 0 || ctx.heroDust > 0) && (
        <div className="battle-outcome-panel__extras">
          {ctx.lordXp > 0 && (
            <p className="battle-outcome-panel__extra">📜 +{ctx.lordXp} опыта Лорда</p>
          )}
          {ctx.heroDust > 0 && (
            <p className="battle-outcome-panel__extra">✨ +{ctx.heroDust} пыли героя</p>
          )}
        </div>
      )}

      {ctx.captured && isWin && (
        <p className="battle-outcome-panel__badge battle-outcome-panel__badge--new-floor">
          🏴 Участок захвачен! Начался добывающий цикл.
        </p>
      )}

      {ctx.isNewFloor && (
        <p className="battle-outcome-panel__badge battle-outcome-panel__badge--new-floor">
          ✨ Новый этаж покорён!
        </p>
      )}

      {ctx.chestDrop && (
        <p className="battle-outcome-panel__chest">
          🎁 {ctx.chestDrop.name}
          {ctx.chestDrop.count > 1 ? ` ×${ctx.chestDrop.count}` : ''}
          <span className="battle-outcome-panel__chest-hint"> — во вкладке «Сундук»</span>
        </p>
      )}

      {!isWin && !isDraw && lossHint && (
        <p className="battle-outcome-panel__loss-hint">
          {lossHint}
        </p>
      )}

      {isWin && fullLog.length > 0 && (
        <div className="battle-outcome-panel__log">
          <button
            type="button"
            className="battle-outcome-panel__log-toggle"
            onClick={() => setLogOpen((v) => !v)}
            aria-expanded={logOpen}
          >
            📋 Журнал боя ({fullLog.length})
            <span className="battle-outcome-panel__log-chevron" aria-hidden>{logOpen ? '▲' : '▼'}</span>
          </button>
          {logOpen && (
            <div className="battle-outcome-panel__log-body battle-log">
              {fullLog.slice(-80).map((e, i) => {
                const hi = classifyHitColor(e);
                return (
                  <div
                    key={`${i}-${e.round}-${e.attacker}-${e.target}`}
                    className={`battle-log-row ${battleLogRowClass(e)}`}
                  >
                    <span className="battle-log-row__text">{formatBattleLogEntry(e)}</span>
                    <span className="battle-log-row__dmg" style={{ color: hi }}>
                      {battleLogDamageText(e)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </>
  );
}
