import React from 'react';
import { useI18n } from '../i18n';
import { territoryFillPct, territoryPendingAmount, territoryRateUI } from '../utils/territory';
import { fmt } from '../app/gameUiShared';
import ResourceIcon from './ResourceIcon';
import './IsoTerritoryMap.css';

// Восемь площадок изометрической карты (проценты холста 1024×1536 из пака).
// Пары идут сверху вниз: слева — простой участок, справа — улучшенный.
// y — линия земли: спрайт ставится основанием на неё (translate -50%, -100%).
export const TERRITORY_PLOTS = [
  { type: 'gold', index: 0, x: 27.5, y: 20.1, w: 16 },
  { type: 'gold', index: 1, x: 71.4, y: 26.5, w: 21 },
  { type: 'wood', index: 0, x: 19.7, y: 32.8, w: 16 },
  { type: 'wood', index: 1, x: 77.4, y: 41.7, w: 20 },
  { type: 'stone', index: 0, x: 25.3, y: 55.8, w: 16 },
  { type: 'stone', index: 1, x: 78.8, y: 60, w: 20 },
  { type: 'iron', index: 0, x: 34.4, y: 69.1, w: 16 },
  { type: 'iron', index: 1, x: 75.7, y: 75.6, w: 20 },
];

const SPRITE = (type, index) => `/images/territory/ter-${type}-${index + 1}.webp`;


export default function IsoTerritoryMap({
  territory,
  types,
  selectedKey,
  onSelect,
  onBackdrop,
  bonusMult = 1,
  autoCollectPct = 0,
}) {
  const { t } = useI18n();
  const typeById = Object.fromEntries(types.map((ty) => [ty.id, ty]));

  return (
    <div className="iso-ter">
      {/* Клик мимо шахты закрывает карточку — как на карте города. */}
      <div className="iso-ter__canvas" onClick={(e) => { if (e.target === e.currentTarget || e.target.classList.contains('iso-ter__bg')) onBackdrop?.(); }}>
        <img className="iso-ter__bg" src="/images/territory/territory-bg.webp" alt="" draggable={false} />
        {TERRITORY_PLOTS.map((plot) => {
          const ty = typeById[plot.type];
          if (!ty) return null;
          const key = `${plot.type}_${plot.index}`;
          const state = territory?.[key] || { claimed: false };
          const claimed = !!state.claimed;
          const fill = claimed ? territoryFillPct(state, territoryRateUI(plot.index), bonusMult, autoCollectPct / 100) : 0;
          const pending = claimed ? territoryPendingAmount(state, territoryRateUI(plot.index), bonusMult, autoCollectPct / 100) : 0;
          const isSel = selectedKey === key;
          return (
            <button
              key={key}
              type="button"
              className={[
                'iso-ter__plot',
                claimed ? 'iso-ter__plot--owned' : 'iso-ter__plot--free',
                fill >= 100 ? 'iso-ter__plot--full' : '',
                isSel ? 'iso-ter__plot--sel' : '',
              ].filter(Boolean).join(' ')}
              style={{ left: `${plot.x}%`, top: `${plot.y}%`, width: `${plot.w}%`, '--ter-color': ty.color }}
              onClick={() => onSelect(key, plot.type, plot.index)}
              aria-label={claimed
                ? t('territory.nodeOwnedAria', { n: plot.index + 1, pending })
                : t('territory.nodeFreeAria', { n: plot.index + 1, guard: t(`territory.types.${plot.type}.short`) })}
            >
              {/* Подпись над шахтой — как у зданий на карте города. */}
              <span className="iso-ter__label">
                {t(`territory.types.${plot.type}.short`)}
                <em>{t('territory.lvlShort', { n: Math.min(2, plot.index + 1) })}</em>
              </span>
              {claimed ? (
                <>
                  <img className="iso-ter__sprite" src={SPRITE(plot.type, plot.index)} alt="" draggable={false} />
                  {pending > 0 && (
                    <span className={`iso-ter__badge ${fill >= 100 ? 'iso-ter__badge--full' : ''}`}>
                      +{fmt(pending)}
                    </span>
                  )}
                  <span className="iso-ter__bar" aria-hidden>
                    <span className="iso-ter__bar-fill" style={{ width: `${fill}%` }} />
                  </span>
                </>
              ) : (
                /* Незахваченная шахта — тот же спрайт, но обесцвеченный:
                   сразу видно, что тут добывают, и что её сторожит страж. */
                <>
                  <img className="iso-ter__sprite iso-ter__sprite--free" src={SPRITE(plot.type, plot.index)} alt="" draggable={false} />
                  <span className="iso-ter__guard" aria-hidden>
                    <ResourceIcon type="sword" size="xs" />
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
