import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n';

/**
 * Счётчик боёв с таймером восполнения (1.9.39).
 *
 * Жалоба владельца: «надо в арене во все вкладки время восполнения боя возле
 * боёв». Таймер был только на вкладке PvP, а подземелье и башня показывали
 * голое «⚔ 3/12» — игрок не понимал, сколько ждать до следующей попытки, и
 * единственным очевидным выходом выглядела покупка.
 *
 * msUntilNext приходит с сервера снимком, поэтому дедлайн фиксируем в момент
 * получения и тикаем локально: иначе таймер стоял бы на месте до следующего
 * ответа API.
 */

export function formatLeft(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Живой обратный отсчёт от серверного снимка. `epoch` — любое значение,
 * меняющееся вместе со снимком (обычно текущий запас), чтобы дедлайн
 * пересчитался после боя или покупки.
 */
export function useCountdown(msFromServer, epoch = 0, stopped = false) {
  const [deadline, setDeadline] = useState(() => Date.now() + msFromServer);
  useEffect(() => { setDeadline(Date.now() + msFromServer); }, [msFromServer, epoch]);

  const [left, setLeft] = useState(() => msFromServer);
  useEffect(() => {
    if (stopped || msFromServer <= 0) { setLeft(0); return undefined; }
    const tick = () => setLeft(Math.max(0, deadline - Date.now()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [deadline, stopped, msFromServer]);

  return left;
}

export default function BattleEnergyBadge({ energy, onBuy, className = '' }) {
  const { t } = useI18n();
  const msFromServer = Number(energy?.msUntilNext) || 0;
  const current = Number(energy?.current) || 0;
  const max = Number(energy?.max) || 0;
  const full = current >= max;
  const left = useCountdown(msFromServer, current, full);

  if (!energy) return null;

  const showTimer = !full && left > 0;

  return (
    <span className={`battle-energy-badge${current <= 0 ? ' battle-energy-badge--empty' : ''}${className ? ` ${className}` : ''}`}>
      <span aria-hidden>⚔</span> {current}/{max}
      {showTimer && (
        <span
          className="battle-energy-badge__timer"
          title={energy.daily ? t('battle.energyResetTitle') : t('battle.energyNextTitle')}
        >
          {formatLeft(left)}
        </span>
      )}
      {onBuy && (
        <button type="button" className="battle-energy-badge__plus" onClick={onBuy} aria-label={t('battle.buyBattles')}>+</button>
      )}
    </span>
  );
}
