import React from 'react';
import TabTitleRow from '../components/TabTitleRow';
import { fmt } from '../utils/gameFormat';
import { TAB_ICONS } from '../constants/tabIcons';

const RES_META = {
  gold: { emoji: '🪙' },
  wood: { emoji: '🪵' },
  stone: { emoji: '🪨' },
  crystals: { emoji: '💎' },
  heroDust: { emoji: '🧪' },
};

function formatDailyQuestReward(reward) {
  if (!reward) return '';
  return Object.entries(reward).map(([k, v]) => {
    const meta = RES_META[k];
    return `${fmt(v)} ${meta?.emoji || (k === 'crystals' ? '💎' : k)}`;
  }).join(' · ');
}

export default function EventsTab({ quests, onClaim, claimingId }) {
  return (
    <div className="tab-content">
      <TabTitleRow titleImg={TAB_ICONS.events} title="Ежедневные задания" helpId="tabs.events" />
      <div className="quest-list">
        {quests.map((q) => (
          <div
            key={q.id}
            className={`quest-card ${q.claimed ? 'quest-done' : ''} ${q.claimable ? 'quest-claimable' : ''}`}
          >
            <span className="quest-icon" aria-hidden>{q.icon}</span>
            <div className="quest-info">
              <p className="quest-title">{q.title}</p>
              <div className="quest-progress">
                <div className="quest-progress__track">
                  <div
                    className="quest-progress__fill"
                    style={{ width: `${Math.min(100, Math.round((q.progress / q.target) * 100))}%` }}
                  />
                </div>
                <span className="quest-progress__text">{q.progress}/{q.target}</span>
              </div>
              <p className="quest-reward">Награда: {formatDailyQuestReward(q.reward)}</p>
            </div>
            <button
              type="button"
              className={`btn-tiny ${q.claimable ? 'btn-gold' : ''}`}
              disabled={!q.claimable || q.claimed || claimingId === q.id}
              onClick={() => onClaim(q.id)}
            >
              {q.claimed ? 'Получено' : q.claimable ? 'Забрать' : 'В процессе'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
