import React, { useCallback, useEffect, useState } from 'react';
import TabTitleRow from '../components/TabTitleRow';
import ResourceIcon from '../components/ResourceIcon';
import { api } from '../utils/api';
import { TALENT_ORDER } from '../utils/accountTalentsConfig';
import './ExpertiseTab.css';

const MASTERY_BRANCHES = [
  { id: 'assault', name: 'Натиск', icon: '⚔️', talents: ['power', 'critDamage', 'critChance'] },
  { id: 'guard', name: 'Стойкость', icon: '🛡️', talents: ['vitality', 'defense', 'agility'] },
  { id: 'fortune', name: 'Процветание', icon: '✦', talents: ['resourceGain', 'luck'] },
];

const TALENT_ICONS = {
  power: '/images/ui/mastery/mastery-power.webp',
  critDamage: '/images/ui/mastery/mastery-crit-damage.webp',
  critChance: '/images/ui/mastery/mastery-crit-chance.webp',
  vitality: '/images/ui/mastery/mastery-vitality.webp',
  defense: '/images/ui/mastery/mastery-defense.webp',
  agility: '/images/ui/mastery/mastery-agility.webp',
  resourceGain: '/images/ui/mastery/mastery-resource-gain.webp',
  luck: '/images/ui/mastery/mastery-luck.webp',
};

export default function ExpertiseTab({ userId, onUserUpdate }) {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [upgradingId, setUpgradingId] = useState(null);
  const [flashId, setFlashId] = useState(null);
  const [selectedId, setSelectedId] = useState('power');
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
        <TabTitleRow title="Древо мастерства" />
        <p className="expertise-tab__loading">Древо пробуждается…</p>
      </div>
    );
  }

  const rubies = state?.bloodRubies ?? 0;
  const talents = state?.talents || {};
  const selectedTalent = talents[selectedId];

  return (
    <div className="tab-content tab-content--expertise">
      <TabTitleRow title="Древо мастерства" />

      <div className="expertise-tab__header">
        <div className="expertise-tab__rubies">
          <ResourceIcon type="bloodRubies" size="md" className="expertise-tab__rubies-icon" />
          <div className="expertise-tab__rubies-body">
            <span className="expertise-tab__rubies-label">Кровавые рубины</span>
            <span className="expertise-tab__rubies-val">{rubies}</span>
          </div>
        </div>
        <p className="expertise-tab__lead">
          Выбирайте ветви и навсегда усиливайте весь отряд. Рубины добываются в боях, заданиях, сундуках и Season Pass.
        </p>
      </div>

      {error && <p className="expertise-tab__error">{error}</p>}

      {selectedTalent && (
        <section className="mastery-detail" aria-live="polite">
          <img src={TALENT_ICONS[selectedId]} alt="" className="mastery-detail__icon" />
          <div className="mastery-detail__body">
            <div className="mastery-detail__title">
              <h2>{selectedTalent.name}</h2>
              <span>Ур. {selectedTalent.level}/{selectedTalent.maxLevel}</span>
            </div>
            <p>{selectedTalent.description}</p>
            <div className="mastery-detail__bonus">
              Сейчас: <b>{selectedTalent.bonus}</b>
              {!selectedTalent.maxed && <span>Следующий: <b>{selectedTalent.nextBonus}</b></span>}
            </div>
          </div>
        </section>
      )}

      <div className="mastery-tree" aria-label="Ветви Древа мастерства">
        <div className="mastery-tree__crown" aria-hidden>♛</div>
        <div className="mastery-tree__trunk" aria-hidden />
        <div className="mastery-tree__branches">
          {MASTERY_BRANCHES.map((branch) => (
            <section key={branch.id} className={`mastery-branch mastery-branch--${branch.id}`}>
              <header className="mastery-branch__head">
                <span aria-hidden>{branch.icon}</span>
                <h2>{branch.name}</h2>
              </header>
              <div className="mastery-branch__nodes">
                {branch.talents.filter((id) => TALENT_ORDER.includes(id)).map((id) => {
                  const t = talents[id];
                  if (!t) return null;
                  const cost = t.upgradeCost;
                  const canAfford = !t.maxed && rubies >= cost;
                  const busy = upgradingId === id;
                  return (
                    <article key={id} className={`mastery-node${t.level > 0 ? ' mastery-node--active' : ''}${t.maxed ? ' mastery-node--maxed' : ''}${flashId === id ? ' mastery-node--flash' : ''}`}>
                      <div className="mastery-node__line" aria-hidden />
                      <button
                        type="button"
                        className={`mastery-node__orb${selectedId === id ? ' mastery-node__orb--selected' : ''}`}
                        onClick={() => setSelectedId(id)}
                        aria-label={`Подробнее: ${t.name}`}
                      >
                        <img src={TALENT_ICONS[id]} alt="" />
                      </button>
                      <div className="mastery-node__body">
                        <div className="mastery-node__title-row">
                          <h3>{t.name}</h3>
                          {branch.id !== 'fortune' && <span>ур. {t.level}/{t.maxLevel}</span>}
                        </div>
                        {t.maxed ? (
                          <span className="mastery-node__maxed">Изучено полностью</span>
                        ) : (
                          <button type="button" disabled={!canAfford || busy} onClick={() => handleUpgrade(id)}>
                            {busy ? '…' : <><span>Улучшить ·</span><b>{cost}</b><ResourceIcon type="bloodRubies" size="xs" /></>}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
