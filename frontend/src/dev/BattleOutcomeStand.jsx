import React, { useState } from 'react';
import BattleOutcomePanel from '../components/BattleOutcomePanel';
import { outcomeModeLabel } from '../utils/battleOutcome';
import { I18nProvider, useI18n } from '../i18n';
import '../index.css';

/**
 * Стенд экрана итога боя (только dev, /?stand=outcome).
 *
 * Живьём проверить оба исхода дорого: подземелье открывается по этажам, арена —
 * с 6 уровня Лорда, а проигрыш нужного вида (пал лекарь, разрыв в силе,
 * «почти победа») ещё надо подгадать. Здесь оба кадра переключаются кнопкой.
 *
 * ВАЖНО: стенд подставляет только ДАННЫЕ боя — разметку и стили он берёт
 * настоящие, из BattleOutcomePanel. Если правите вид итога — правьте панель,
 * стенд не должен заводить свою вёрстку.
 */
const ALLIES = [
  { name: 'Candle Acolyte', combatantId: 'A-0', role: 'dps', hpLeft: 620, maxHp: 900 },
  { name: 'Ash Village Archer', combatantId: 'A-1', role: 'dps', hpLeft: 240, maxHp: 700 },
  { name: 'Grove Medic', combatantId: 'A-2', role: 'healer', hpLeft: 310, maxHp: 600 },
];

const FOES = (hpLeft) => [
  { name: 'Mawborn', combatantId: 'B-0', hpLeft, maxHp: 1400 },
  { name: 'Bone Scorpion', combatantId: 'B-1', hpLeft: 0, maxHp: 900 },
];

/** Лог, из которого панель считает вклад героев, криты и раунды. */
function mkLog({ rounds, healerDeadRound = null }) {
  const log = [];
  for (let round = 1; round <= rounds; round += 1) {
    log.push({
      round, attacker: 'Candle Acolyte', attackerId: 'A-0', attackerSide: 'A',
      target: 'Mawborn', targetId: 'B-0', targetSide: 'B',
      damage: round % 6 === 0 ? 620 : 270, kind: round % 6 === 0 ? 'crit' : 'attack',
    });
    log.push({
      round, attacker: 'Ash Village Archer', attackerId: 'A-1', attackerSide: 'A',
      target: 'Mawborn', targetId: 'B-0', targetSide: 'B',
      damage: 160, kind: 'attack',
    });
    log.push({
      round, attacker: 'Mawborn', attackerId: 'B-0', attackerSide: 'B',
      target: 'Ash Village Archer', targetId: 'A-1', targetSide: 'A',
      damage: 190, targetHpLeft: Math.max(0, 700 - round * 190), kind: 'attack',
    });
    if (healerDeadRound && round === healerDeadRound) {
      log.push({
        round, attacker: 'Mawborn', attackerId: 'B-0', attackerSide: 'B',
        target: 'Grove Medic', targetId: 'A-2', targetSide: 'A',
        damage: 400, targetHpLeft: 0, kind: 'crit',
      });
    }
  }
  return log;
}

const WIN_PVP_OUTCOME = {
  ratingBefore: 287, ratingAfter: 312, ratingDelta: 25,
  gloryGained: 40, seasonPointsDelta: 6, winStreak: 4,
};

const WIN = {
  battleResult: {
    winner: 'A',
    log: mkLog({ rounds: 14 }),
    teamAResult: ALLIES,
    teamBResult: FOES(0),
    powerA: 11800,
    powerB: 9400,
  },
  context: {
    mode: 'pve',
    floor: 21,
    rewards: { gold: 4200, heroDust: 15, summonCards: 2 },
    lordXp: 25,
    isNewFloor: true,
    combatReport: {
      powerA: 11800, powerB: 9400,
      contributions: {
        A: { directDamage: 12800, dotDamage: 0, healing: 7200, crits: 5, dodges: 2, statusTicks: 4, skillUses: { 'Свеча гнева': 3 }, estimatedCombatValue: 20000 },
        B: { directDamage: 5400, crits: 2, skillUses: {} },
      },
    },
    pvpOutcome: WIN_PVP_OUTCOME,
  },
};

const LOSS = {
  battleResult: {
    winner: 'B',
    log: mkLog({ rounds: 12, healerDeadRound: 4 }),
    teamAResult: ALLIES.map((h) => ({ ...h, hpLeft: 0 })),
    teamBResult: FOES(430),
    powerA: 8400,
    powerB: 11200,
  },
  context: {
    mode: 'pvp',
    rewards: { gold: 180 },
    combatReport: {
      powerA: 8400, powerB: 11200,
      contributions: {
        A: { directDamage: 7400, dotDamage: 0, healing: 3100, crits: 2, dodges: 1, statusTicks: 2, skillUses: {}, estimatedCombatValue: 10500 },
        B: { directDamage: 12100, crits: 6, skillUses: {} },
      },
    },
    pvpOutcome: { ratingBefore: 287, ratingAfter: 305, ratingDelta: -18, gloryGained: 0, seasonPointsDelta: -4 },
  },
};

const fmt = (n) => new Intl.NumberFormat('ru-RU').format(Math.round(Number(n) || 0));

function Screen({ data, isWin }) {
  const { t } = useI18n();
  const ctx = data.context;
  return (
    <div className={`battle-banner-wrap battle-banner-wrap--${isWin ? 'win' : 'lose'}`}>
      <div className="battle-ribbon">
        <h3 className={`battle-banner ${isWin ? 'win-text' : 'lose-text'}`}>
          {isWin ? t('battleScene.win') : t('battleScene.lose')}
        </h3>
        <p className="battle-ribbon__mode">
          {outcomeModeLabel(ctx.mode, ctx.floor, ctx.isBoss, ctx, t)}
        </p>
      </div>
      <BattleOutcomePanel battleResult={data.battleResult} context={ctx} fmt={fmt} />
    </div>
  );
}

export default function BattleOutcomeStand() {
  return (
    <I18nProvider initialLocale="ru">
      <StandBody />
    </I18nProvider>
  );
}

function StandBody() {
  const [win, setWin] = useState(true);
  return (
    <div style={{ minHeight: '100vh', background: '#120c08', padding: '12px 14px 32px' }}>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <button type="button" className="btn btn-gold" style={{ flex: 1 }} onClick={() => setWin(true)}>Победа</button>
        <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setWin(false)}>Поражение</button>
      </div>
      <Screen data={win ? WIN : LOSS} isWin={win} />
      <div className="battle-result-actions">
        <button type="button" className="btn btn-ghost battle-result-actions__back">🏟 На арену</button>
        {win
          ? <button type="button" className="btn btn-gold battle-result-actions__next">➡️ Следующий — этаж 22</button>
          : <button type="button" className="btn battle-result-actions__upgrade">⚔ Усилить отряд</button>}
      </div>
    </div>
  );
}
