import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../utils/gameFormat';
import { allianceIcon } from '../utils/allianceAssetsV3';
import './alliance-theme.css';
import './AllianceBattlesPanel.css';

// Таймер босса — прежний формат (перенесён из старой витрины без изменений).
function fmtCountdown(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const total = Math.floor(ms / 1000);
  const h = String(Math.floor(total / 3600)).padStart(2, '0');
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

/**
 * «Битвы» — витрина режимов (Босс / Осада / Война) — рестайл по эталону
 * mockups/battles.html и references/Битвы.png.
 *
 * Вместо нарисованной готической сцены с массивными серебряными рамками —
 * стандартные панели темы: круглый медальон с мягким срезом слева, справа
 * заголовок золотом, строки состояния и кнопка «Открыть» (outline). Между
 * карточками — ромбы-разделители. Данные и обработчики прежние: таймер
 * босса, счётчики и setBattleView(id) не менялись.
 */
export default function AllianceBattlesPanel({ guild, onOpen }) {
  const { t } = useI18n();
  const boss = guild?.boss || null;
  const war = guild?.activeWar || null;
  const forts = guild?.ownedForts || [];
  // Тикающие часы, как в WarRoom: раньше now считался один раз на рендер,
  // и «Осталось 07:12:44» не менялось никогда — таймер выглядел сломанным.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(clock);
  }, []);

  const cards = [
    {
      id: 'boss',
      art: allianceIcon('world-boss'),
      title: t('alliance.battles.boss'),
      lines: [
        boss?.active
          ? { img: 'timer-hourglass', text: t('alliance.battles.bossEnds', { time: fmtCountdown((boss.endsAt || 0) - now) || '—' }) }
          : { img: 'timer-hourglass', text: t('alliance.battles.bossStarts', { time: fmtCountdown((boss?.nextStartsAt || 0) - now) || '—' }) },
        // Подписанная строка: голое «3 / 5» с иконкой технологии не читалось
        // как остаток атак.
        { img: 'technology-combat', text: t('alliance.battles.bossAttempts', { n: boss?.attacksRemaining ?? 0, max: boss?.dailyLimit ?? 0 }) },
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
    <div className="al-battles">
      {cards.map((card, i) => (
        <React.Fragment key={card.id}>
          {i > 0 && <div className="alt-diamond" aria-hidden />}
          <section className="al-battles__card alt-panel">
            <img className="al-battles__medal" src={card.art} alt={card.title} />
            <div className="al-battles__body">
              <h2 className="al-battles__title">{card.title}</h2>
              {card.lines.map((line, k) => (
                <div key={k} className="al-battles__line">
                  {line.img
                    ? <img src={allianceIcon(line.img)} alt="" aria-hidden className="al-battles__line-icon" />
                    : <span aria-hidden>{line.icon}</span>}
                  {line.text}
                </div>
              ))}
              <button
                type="button"
                className="al-battles__cta alt-btn alt-btn--outline"
                onClick={() => onOpen?.(card.id)}
              >
                {card.cta}
              </button>
            </div>
          </section>
        </React.Fragment>
      ))}
    </div>
  );
}
