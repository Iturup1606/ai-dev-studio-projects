import React from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../utils/gameFormat';
import { allianceAsset } from '../utils/allianceAssets';
import './AllianceBattlesPanel.css';

/**
 * «Битвы» альянса по макету alliance-ui-pack-v1 (1.9.22).
 *
 * Экран — только ВХОД в уже работающие режимы: босс альянса, осада фортов и
 * война альянсов. Пакет требует этого прямым текстом: «существующая механика
 * войны не меняется, экран Битвы только ведёт в уже работающую войну».
 * Поэтому здесь нет ни правил, ни результатов — три карточки с состоянием и
 * кнопкой.
 */

function fmtCountdown(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const total = Math.floor(ms / 1000);
  const h = String(Math.floor(total / 3600)).padStart(2, '0');
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export default function AllianceBattlesPanel({ guild, onOpen }) {
  const { t } = useI18n();
  const boss = guild?.boss || null;
  const war = guild?.activeWar || null;
  const forts = guild?.ownedForts || [];
  const now = Date.now();

  const cards = [
    {
      id: 'boss',
      art: allianceAsset('battles/battle-world-boss'),
      title: t('alliance.battles.boss'),
      lines: [
        boss?.active
          ? { icon: '⌛', text: t('alliance.battles.bossEnds', { time: fmtCountdown((boss.endsAt || 0) - now) || '—' }) }
          : { icon: '⌛', text: t('alliance.battles.bossStarts', { time: fmtCountdown((boss?.nextStartsAt || 0) - now) || '—' }) },
        { icon: '⚔', text: `${boss?.attacksRemaining ?? 0} / ${boss?.dailyLimit ?? 0}` },
      ],
      cta: t('alliance.battles.open'),
    },
    {
      id: 'siege',
      art: allianceAsset('battles/battle-siege'),
      title: t('alliance.battles.siege'),
      lines: [
        { icon: '🏰', text: t('alliance.battles.fortsOwned', { n: forts.length }) },
      ],
      cta: t('alliance.battles.open'),
    },
    {
      id: 'war',
      art: allianceAsset('battles/battle-alliance-war'),
      title: t('alliance.battles.war'),
      lines: war
        ? [
          { icon: '🛡', text: t('alliance.battles.warActive') },
          { icon: '⌛', text: t('alliance.battles.warLeft', { time: fmtCountdown((war.endsAt || 0) - now) || '—' }) },
        ]
        : [
          { icon: '🛡', text: t('alliance.battles.warIdle') },
          { icon: '★', text: t('alliance.battles.warPoints', { n: fmt(guild?.ratingPoints || 0) }) },
        ],
      cta: war ? t('alliance.battles.continue') : t('alliance.battles.open'),
    },
  ];

  return (
    <div className="al-bt">
      {cards.map((card) => (
        <article key={card.id} className="al-bt__card">
          <div className="al-bt__art">
            <img src={card.art} alt="" className="al-bt__art-img" loading="lazy" />
          </div>
          <div className="al-bt__body">
            <h3 className="al-bt__title">{card.title}</h3>
            {card.lines.map((line, i) => (
              <p key={i} className="al-bt__line">
                <span className="al-bt__line-icon" aria-hidden>{line.icon}</span>
                {line.text}
              </p>
            ))}
            <button type="button" className="al-bt__cta" onClick={() => onOpen?.(card.id)}>
              {card.cta}
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}
