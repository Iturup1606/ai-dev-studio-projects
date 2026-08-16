import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api';
import { normalizeAppError } from '../utils/gameFormat';
import { materialAsset } from '../utils/imageAssets';

/**
 * Раздел «Камни» (2.0.16).
 *
 * Камни заточки не выбиваются напрямую — их собирают из материалов, которые и
 * так падают с боссов и глубоких этажей. Поэтому вкладка стоит рядом с самой
 * заточкой: игрок видит, чего не хватает, и идёт добывать конкретную вещь, а
 * не «что-нибудь».
 *
 * Нехватку показываем по каждому материалу отдельно — общее «не хватает
 * материалов» не говорит, что именно фармить.
 */
export default function StoneCraftSection({ userId, materials, craftConfig, onUserUpdate }) {
  const { t } = useI18n();
  const [busyId, setBusyId] = useState(null);
  const [msg, setMsg] = useState(null);

  const recipes = craftConfig?.stoneRecipes || [];
  const catalog = craftConfig?.materials || {};
  const have = (id) => Number(materials?.[id] || 0);

  async function craft(recipe) {
    setBusyId(recipe.id);
    setMsg(null);
    try {
      const data = await api('/api/craft/stone', { userId, stoneId: recipe.id });
      onUserUpdate?.(data.user);
      setMsg({ ok: true, text: t('forge.stones.done', { name: t(recipe.nameKey) }) });
    } catch (e) {
      setMsg({ ok: false, text: normalizeAppError(e, t) });
    }
    setBusyId(null);
  }

  if (!recipes.length) {
    return <p className="stone-craft__empty">{t('forge.stones.empty')}</p>;
  }

  return (
    <div className="stone-craft">
      <p className="stone-craft__hint">{t('forge.stones.hint')}</p>
      {msg && <p className={`stone-craft__msg${msg.ok ? ' is-ok' : ' is-fail'}`}>{msg.text}</p>}

      <div className="stone-craft__list">
        {recipes.map((recipe) => {
          const enough = Object.entries(recipe.cost).every(([mat, need]) => have(mat) >= need);
          return (
            <article key={recipe.id} className={`stone-card stone-card--${recipe.rarity}`}>
              <header className="stone-card__head">
                <img src={materialAsset(recipe.output)} alt="" className="stone-card__icon" />
                <div className="stone-card__title">
                  <b className="stone-card__name">{t(recipe.nameKey)}</b>
                  <span className="stone-card__owned">{t('forge.stones.owned', { n: have(recipe.output) })}</span>
                </div>
              </header>

              <p className="stone-card__desc">{t(recipe.descKey)}</p>

              <div className="stone-card__cost">
                {Object.entries(recipe.cost).map(([mat, need]) => {
                  const own = have(mat);
                  const meta = catalog[mat] || {};
                  return (
                    <span
                      key={mat}
                      className={`stone-cost${own >= need ? ' is-ok' : ' is-low'}`}
                      title={meta.nameKey ? t(meta.nameKey) : (meta.name || mat)}
                    >
                      <img src={materialAsset(mat)} alt="" className="stone-cost__icon" />
                      <b>{own}</b>/{need}
                    </span>
                  );
                })}
              </div>

              <button
                type="button"
                className="btn btn-gold stone-card__go"
                disabled={!enough || busyId === recipe.id}
                onClick={() => craft(recipe)}
              >
                {busyId === recipe.id ? '…' : t('forge.stones.craft')}
              </button>
            </article>
          );
        })}
      </div>
    </div>
  );
}
