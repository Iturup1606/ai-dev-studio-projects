import React, { useCallback, useEffect, useState } from 'react';
import TabTitleRow from '../components/TabTitleRow';
import ResourceIcon from '../components/ResourceIcon';
import { api } from '../utils/api';
import { TALENT_ORDER } from '../utils/accountTalentsConfig';
import { talentName, talentDesc } from '../utils/equipText';
import { useI18n } from '../i18n';
import './ExpertiseTab.css';

const MASTERY_BRANCHES = [
  { id: 'assault', icon: '⚔️', img: '/images/ui/misc/icon-sword.webp', talents: ['power', 'critDamage', 'critChance'] },
  { id: 'guard', icon: '🛡️', img: '/images/ui/misc/icon-shield.webp', talents: ['vitality', 'defense', 'agility'] },
  { id: 'fortune', icon: '✦', img: '/images/ui/misc/icon-clover.webp', talents: ['resourceGain', 'luck'] },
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
  const { t } = useI18n();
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
      setError(e?.message || t('expertise.err.load'));
    }
    setLoading(false);
  }, [userId, t]);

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
      setError(e?.message || t('expertise.err.upgrade'));
    }
    setUpgradingId(null);
  }

  if (loading && !state) {
    return (
      <div className="tab-content tab-content--expertise">
        <TabTitleRow title={t('expertise.title')} />
        <p className="expertise-tab__loading">{t('expertise.awakening')}</p>
      </div>
    );
  }

  const rubies = state?.bloodRubies ?? 0;
  const talents = state?.talents || {};
  const selectedTalent = talents[selectedId];

  return (
    <div className="tab-content tab-content--expertise">
      <TabTitleRow title={t('expertise.title')} />

      <div className="expertise-tab__header">
        <div className="expertise-tab__rubies">
          <ResourceIcon type="bloodRubies" size="md" className="expertise-tab__rubies-icon" />
          <div className="expertise-tab__rubies-body">
            <span className="expertise-tab__rubies-label">{t('expertise.rubies')}</span>
            <span className="expertise-tab__rubies-val">{rubies}</span>
          </div>
        </div>
        <p className="expertise-tab__lead">
          {t('expertise.lead')}
        </p>
      </div>

      {error && <p className="expertise-tab__error">{error}</p>}

      {selectedTalent && (
        <section className="mastery-detail" aria-live="polite">
          <img src={TALENT_ICONS[selectedId]} alt="" className="mastery-detail__icon" />
          <div className="mastery-detail__body">
            <div className="mastery-detail__title">
              <h2>{talentName(t, selectedTalent)}</h2>
              {selectedTalent.maxed && <span className="mastery-detail__maxbadge">{t('expertise.max')}</span>}
            </div>
            <p>{talentDesc(t, selectedTalent)}</p>
            <div className="mastery-detail__bonus">
              {t('expertise.now')} <b>{selectedTalent.bonus}</b>
              {!selectedTalent.maxed && <span>{t('expertise.next')} <b>{selectedTalent.nextBonus}</b></span>}
            </div>
          </div>
        </section>
      )}

      <div className="mastery-tree" aria-label={t('expertise.branchesAria')}>
        <div className="mastery-tree__crown" aria-hidden>♛</div>
        <div className="mastery-tree__trunk" aria-hidden />
        <div className="mastery-tree__branches">
          {MASTERY_BRANCHES.map((branch) => (
            <section key={branch.id} className={`mastery-branch mastery-branch--${branch.id}`}>
              <header className="mastery-branch__head">
                {branch.img
                  ? <img src={branch.img} alt="" aria-hidden className="mastery-branch__icon" />
                  : <span aria-hidden>{branch.icon}</span>}
                <h2>{t(`expertise.branch.${branch.id}`)}</h2>
              </header>
              <div className="mastery-branch__nodes">
                {branch.talents.filter((id) => TALENT_ORDER.includes(id)).map((id) => {
                  const node = talents[id];
                  if (!node) return null;
                  const cost = node.upgradeCost;
                  const canAfford = !node.maxed && rubies >= cost;
                  const busy = upgradingId === id;
                  return (
                    <article key={id} className={`mastery-node${node.level > 0 ? ' mastery-node--active' : ''}${node.maxed ? ' mastery-node--maxed' : ''}${flashId === id ? ' mastery-node--flash' : ''}`}>
                      <div className="mastery-node__line" aria-hidden />
                      <button
                        type="button"
                        className={`mastery-node__orb${selectedId === id ? ' mastery-node__orb--selected' : ''}`}
                        onClick={() => setSelectedId(id)}
                        aria-label={t('expertise.detailsAria', { name: talentName(t, node) })}
                      >
                        <img src={TALENT_ICONS[id]} alt="" />
                      </button>
                      <div className="mastery-node__body">
                        <div className="mastery-node__title-row">
                          <h3>{talentName(t, node)}</h3>
                          {node.maxed && <span className="mastery-node__maxbadge">{t('expertise.max')}</span>}
                        </div>
                        {node.maxed ? (
                          <span className="mastery-node__maxed">{t('expertise.fullyLearned')}</span>
                        ) : (
                          <button type="button" className="mastery-node__upgrade" disabled={!canAfford || busy} onClick={() => handleUpgrade(id)}>
                            {busy ? (
                              <span className="mastery-node__upgrade-busy">…</span>
                            ) : (
                              <>
                                <span className="mastery-node__upgrade-label">{t('expertise.upgrade')}</span>
                                <b className="mastery-node__upgrade-cost">{cost}</b>
                                <ResourceIcon type="bloodRubies" size="xs" className="mastery-node__upgrade-icon" />
                              </>
                            )}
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
