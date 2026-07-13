import React, { useCallback, useEffect, useState } from 'react';
import TabTitleRow from '../components/TabTitleRow';
import ResourceIcon from '../components/ResourceIcon';
import { api } from '../utils/api';
import { TALENT_ORDER } from '../utils/accountTalentsConfig';
import { masteryIcon } from '../utils/imageAssets';
import './ExpertiseTab.css';

export default function ExpertiseTab({ userId, onUserUpdate }) {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [upgradingId, setUpgradingId] = useState(null);
  const [flashId, setFlashId] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api(`/api/expertise?userId=${encodeURIComponent(userId)}`);
      setState(data);
    } catch (e) {
      setError(e?.message || 'Не удалось загрузить экспертизу');
    }
    setLoading(false);
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  async function handleUpgrade(talentId) {
    if (upgradingId) return;
    setUpgradingId(talentId);
    setError('');
    try {
      const data = await api('/api/expertise/upgrade', { userId, talentId });
      setState(data);
      if (data.user) onUserUpdate?.(data.user);
      setFlashId(talentId);
      window.setTimeout(() => setFlashId(null), 700);
    } catch (e) {
      setError(e?.message || 'Не удалось улучшить талант');
    }
    setUpgradingId(null);
  }

  if (loading && !state) {
    return (
      <div className="tab-content tab-content--expertise">
        <TabTitleRow title="Экспертиза" />
        <p className="expertise-tab__loading">Загрузка талантов…</p>
      </div>
    );
  }

  const rubies = state?.bloodRubies ?? 0;
  const talents = state?.talents || {};

  return (
    <div className="tab-content tab-content--expertise">
      <TabTitleRow title="Экспертиза" />

      <div className="expertise-tab__header">
        <div className="expertise-tab__rubies">
          <ResourceIcon type="bloodRubies" size="md" className="expertise-tab__rubies-icon" />
          <div className="expertise-tab__rubies-body">
            <span className="expertise-tab__rubies-label">Кровавые рубины</span>
            <span className="expertise-tab__rubies-val">{rubies}</span>
          </div>
        </div>
        <p className="expertise-tab__lead">
          Фармите рубины в боях, на карте мира, в сундуках и ежедневных заданиях — усиливайте аккаунт навсегда.
        </p>
      </div>

      {error && <p className="expertise-tab__error">{error}</p>}

      <div className="expertise-tab__grid">
        {TALENT_ORDER.map((id) => {
          const t = talents[id];
          if (!t) return null;
          const cost = t.upgradeCost;
          const canAfford = !t.maxed && rubies >= cost;
          const busy = upgradingId === id;
          return (
            <article
              key={id}
              className={`expertise-talent-card${t.maxed ? ' expertise-talent-card--maxed' : ''}${flashId === id ? ' expertise-talent-card--flash' : ''}`}
            >
              <div className="expertise-talent-card__top">
                <span className="expertise-talent-card__icon" aria-hidden>
                  {masteryIcon(id) ? (
                    <img
                      className="expertise-talent-card__icon-img"
                      src={masteryIcon(id)}
                      alt=""
                      onError={(e) => { e.currentTarget.replaceWith(document.createTextNode(t.icon)); }}
                    />
                  ) : t.icon}
                </span>
                <div className="expertise-talent-card__title-wrap">
                  <h3 className="expertise-talent-card__name">{t.name}</h3>
                  <p className="expertise-talent-card__desc">{t.description}</p>
                </div>
                <span className="expertise-talent-card__level">
                  Ур. {t.level}/{t.maxLevel}
                </span>
              </div>

              <div className="expertise-talent-card__stats">
                <div className="expertise-talent-card__stat">
                  <span className="expertise-talent-card__stat-label">Сейчас</span>
                  <span className="expertise-talent-card__stat-val">{t.bonus}</span>
                </div>
                {!t.maxed && (
                  <div className="expertise-talent-card__stat expertise-talent-card__stat--next">
                    <span className="expertise-talent-card__stat-label">След. ур.</span>
                    <span className="expertise-talent-card__stat-val">{t.nextBonus}</span>
                  </div>
                )}
              </div>

              {t.maxed ? (
                <p className="expertise-talent-card__maxed">Максимум</p>
              ) : (
                <button
                  type="button"
                  className="expertise-talent-card__btn"
                  disabled={!canAfford || busy}
                  onClick={() => handleUpgrade(id)}
                >
                  {busy ? '…' : canAfford ? (
                    <>
                      Улучшить · {cost}
                      <ResourceIcon type="bloodRubies" size="xs" />
                    </>
                  ) : 'Недостаточно рубинов'}
                </button>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
