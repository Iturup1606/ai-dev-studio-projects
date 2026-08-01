import React from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../utils/gameFormat';
import { allianceIcon } from '../utils/allianceAssetsV3';
import { ALLIANCE_LAYOUT, box } from './allianceLayoutV3';
import { useStageBox } from './useStageEditor';
import './AllianceStage.css';
import './AllianceBattlesPanel.css';

/**
 * «Битвы» альянса — раскладка по фону battles-fullscreen (V3, 1.9.31).
 *
 * Координаты сняты с самого фона (шаг сетки 5%): три карточки лежат в
 * нарисованных рамках, арт — в левом окне, круглый медальон режима, две
 * строки состояния и красная кнопка — в правой колонке. Своих рамок панель
 * не рисует: они уже есть на фоне, вторая окантовка выглядела бы грязно.
 *
 * Экран — только ВХОД в уже работающие режимы: босс альянса, осада фортов и
 * война. Пакет требует этого прямым текстом: «существующая механика войны не
 * меняется, экран Битвы только ведёт в уже работающую войну».
 */

// Координаты карточек — в общей карте раскладки (allianceLayout.js).

function fmtCountdown(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const total = Math.floor(ms / 1000);
  const h = String(Math.floor(total / 3600)).padStart(2, '0');
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export default function AllianceBattlesPanel({ guild, onOpen }) {
  const L = ALLIANCE_LAYOUT.BATTLES;
  const { at: editAt, tab } = useStageBox();
  const { t } = useI18n();
  const boss = guild?.boss || null;
  const war = guild?.activeWar || null;
  const forts = guild?.ownedForts || [];
  const now = Date.now();

  const cards = [
    {
      id: 'boss',
      art: allianceIcon('world-boss'),
      title: t('alliance.battles.boss'),
      lines: [
        boss?.active
          ? { img: 'timer-hourglass', text: t('alliance.battles.bossEnds', { time: fmtCountdown((boss.endsAt || 0) - now) || '—' }) }
          : { img: 'timer-hourglass', text: t('alliance.battles.bossStarts', { time: fmtCountdown((boss?.nextStartsAt || 0) - now) || '—' }) },
        { img: 'technology-combat', text: `${boss?.attacksRemaining ?? 0} / ${boss?.dailyLimit ?? 0}` },
      ],
      cta: t('alliance.battles.open'),
    },
    {
      id: 'siege',
      art: allianceIcon('fortress-siege'),
      title: t('alliance.battles.siege'),
      lines: [{ img: 'fortress-siege', text: t('alliance.battles.fortsOwned', { n: forts.length }) }],
      cta: t('alliance.battles.open'),
    },
    {
      id: 'war',
      art: allianceIcon('alliance-war-banners'),
      title: t('alliance.battles.war'),
      lines: war
        ? [
          { img: 'alliance-war', text: t('alliance.battles.warActive') },
          { img: 'timer-hourglass', text: t('alliance.battles.warLeft', { time: fmtCountdown((war.endsAt || 0) - now) || '—' }) },
        ]
        : [
          { img: 'alliance-war', text: t('alliance.battles.warIdle') },
          { img: 'glory', text: t('alliance.battles.warPoints', { n: fmt(guild?.ratingPoints || 0) }) },
        ],
      cta: war ? t('alliance.battles.continue') : t('alliance.battles.open'),
    },
  ];

  return (
    <>
      {cards.map((card, i) => {
        const base = L.cardTops[i];
        const at = (key, rect) => editAt(`${key}${i}`, { ...rect, top: base + rect.top });
        return (
          <React.Fragment key={card.id}>
            <div className="al-stage__box al-battles__art" data-edit-key={`${tab}.art${i}`} style={at('art', L.art)}>
              <img src={card.art} alt="" className="al-stage__art" loading="lazy" />
            </div>

            <div className="al-stage__box al-battles__title" data-edit-key={`${tab}.title${i}`} style={at('title', L.title)}>{card.title}</div>

            {card.lines.map((line, k) => (
              <div
                key={k}
                className="al-stage__box al-stage__line al-battles__line"
                data-edit-key={`${tab}.line${k}${i}`}
                style={at(`line${k}`, k === 0 ? L.line1 : L.line2)}
              >
                {line.img
                  ? <img src={allianceIcon(line.img)} alt="" aria-hidden className="al-battles__line-icon" />
                  : <span aria-hidden>{line.icon}</span>}
                {line.text}
              </div>
            ))}

            <button
              type="button"
              className="al-stage__box al-stage__hit al-stage__cta al-battles__cta"
              data-edit-key={`${tab}.cta${i}`}
              style={at('cta', L.cta)}
              onClick={() => onOpen?.(card.id)}
            >
              {card.cta}
            </button>
          </React.Fragment>
        );
      })}
    </>
  );
}
