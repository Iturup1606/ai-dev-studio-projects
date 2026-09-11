import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { rarityOf } from '../app/gameUiShared';
import { heroCodexPortraitSrc } from '../data/heroesCatalog';
import { heroDisplayName } from '../utils/heroName';

// ── modals/WelcomeTicketsModal.jsx ──
export default function WelcomeTicketsModal({ pulls, onDone }) {
  const { t } = useI18n();
  const [opened, setOpened] = useState([false, false, false]);
  const [leaderUid, setLeaderUid] = useState(null);
  const allOpened = opened.every(Boolean);

  function openTicket(i) {
    if (opened[i]) return;
    setOpened(prev => { const next = [...prev]; next[i] = true; return next; });
    if (navigator.vibrate) navigator.vibrate(40);
  }

  return (
    <div className="help-modal-overlay">
      <div className="welcome-tickets-sheet">
        <h2 className="welcome-tickets-title">🎁 {t('welcome.title')}</h2>
        <p className="sheet-desc">{t('welcome.hint')}</p>

        <div className="welcome-tickets-row">
          {pulls.map((hero, i) => {
            const rarity = rarityOf(hero);
            const portrait = heroCodexPortraitSrc(hero);
            const name = heroDisplayName(t, hero);
            return (
              <button
                key={i}
                className={`welcome-ticket ${opened[i] ? 'welcome-ticket-opened' : ''} ${leaderUid === hero.uid ? 'welcome-ticket-selected' : ''}`}
                style={{ '--rarity-color': rarity.color, '--rarity-glow': rarity.glow }}
                onClick={() => (opened[i] ? setLeaderUid(hero.uid) : openTicket(i))}
              >
                {!opened[i] ? (
                  <>
                    <span className="welcome-ticket-icon">⚜️</span>
                    <span className="welcome-ticket-label">{t('welcome.open')}</span>
                  </>
                ) : (
                  <>
                    <div className="welcome-ticket-portrait">
                      <img src={portrait} alt={name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
                    </div>
                    <p className="welcome-ticket-name">{name}</p>
                  </>
                )}
              </button>
            );
          })}
        </div>

        {allOpened && (
          <>
            <p className="sheet-desc">{t('welcome.choose')}</p>
            <button
              className="btn btn-gold"
              style={{marginTop:16}}
              disabled={!leaderUid}
              onClick={() => onDone(leaderUid)}
            >
              {t('onboarding.startAction')} ⚔️
            </button>
          </>
        )}
      </div>
    </div>
  );
}
