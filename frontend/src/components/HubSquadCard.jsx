import React from 'react';
import { heroThumbSrc } from '../data/heroesCatalog';
import { useI18n } from '../i18n';

export default function HubSquadCard({ hero, status, onClick }) {
  const { t } = useI18n();
  const img = hero ? heroThumbSrc(hero.templateId) : null;
  return (
    <button
      type="button"
      className={`hub-squad-card ${hero ? 'hub-squad-card--filled' : ''}`}
      onClick={onClick}
    >
      <div className="hub-squad-card__frame">
        {hero ? (
          <img
            className="hub-squad-card__avatar"
            src={img}
            alt=""
            onError={(e) => {
              e.target.src = '/images/heroes/placeholder.png';
            }}
          />
        ) : (
          <span className="hub-squad-card__empty">＋</span>
        )}
      </div>
      {hero ? (
        <>
          <span className="hub-squad-card__lvl">{t('common.lvlShort', { n: hero.level })}</span>
          <span className="hub-squad-card__status">
            <span className="hub-squad-card__status-icon">📍</span>
            {status}
          </span>
        </>
      ) : (
        <span className="hub-squad-card__placeholder">{t('hub.slotEmpty')}</span>
      )}
    </button>
  );
}
